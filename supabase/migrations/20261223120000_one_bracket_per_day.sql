-- #1369 — per-tournament setting: a player may enter only one bracket per day.
--
-- Additive + reversible: one boolean column (default false, so every existing
-- tournament behaves exactly as before) and one BEFORE trigger on
-- event_registrations. No data is written or backfilled.
--
-- Enforcing in the database means every way of entering a bracket (self
-- sign-up, partner add, director add via the edge function, moving a
-- registration) is covered by one rule. The "day" of a bracket is the calendar
-- day of events.scheduled_start_at in the club's timezone (America/New_York —
-- there is no per-tournament timezone column). A bracket with no scheduled
-- start has no day yet, so it never conflicts.
--
-- Registrations that come from the bracket-site import (source_system is set)
-- are NOT refused here — the player already paid there. The import edge
-- function flags them in its summary instead.

set search_path = public;

alter table public.tournaments
  add column if not exists one_bracket_per_day boolean not null default false;

comment on column public.tournaments.one_bracket_per_day is
  'When true, a player may hold only one active bracket entry per tournament day (America/New_York calendar day of events.scheduled_start_at). Enforced by event_registrations trigger enforce_one_bracket_per_day.';

create or replace function public.enforce_one_bracket_per_day()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tournament_id uuid;
  v_start timestamptz;
  v_on boolean;
  v_other_name text;
begin
  -- Imported entries are flagged by the import, never refused.
  if new.source_system is not null then
    return new;
  end if;
  if new.deleted_at is not null or new.status not in ('pending_payment', 'paid') then
    return new;
  end if;

  select e.tournament_id, e.scheduled_start_at, t.one_bracket_per_day
    into v_tournament_id, v_start, v_on
    from events e
    join tournaments t on t.id = e.tournament_id
   where e.id = new.event_id;

  if not coalesce(v_on, false) or v_start is null then
    return new;
  end if;

  select e2.name
    into v_other_name
    from event_registrations r
    join events e2 on e2.id = r.event_id
   where r.player_id = new.player_id
     and r.id is distinct from new.id
     and r.event_id <> new.event_id
     and r.deleted_at is null
     and r.status in ('pending_payment', 'paid')
     and e2.deleted_at is null
     and e2.tournament_id = v_tournament_id
     and e2.scheduled_start_at is not null
     and (e2.scheduled_start_at at time zone 'America/New_York')::date
         = (v_start at time zone 'America/New_York')::date
   limit 1;

  if v_other_name is not null then
    raise exception 'This tournament allows one bracket per day, and you are already entered in "%" that day.', v_other_name
      using errcode = 'P0001', hint = 'one_bracket_per_day';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_one_bracket_per_day_trigger on public.event_registrations;
create trigger enforce_one_bracket_per_day_trigger
  before insert or update of event_id, status, deleted_at on public.event_registrations
  for each row execute function public.enforce_one_bracket_per_day();
