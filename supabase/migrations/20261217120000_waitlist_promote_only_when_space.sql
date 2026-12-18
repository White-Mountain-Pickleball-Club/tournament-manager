-- Waitlist promotion only when there is actually room, plus a public read of
-- the waitlist so the tournament page can show it.
--
-- Bug (2026-12-17, Kids 18 & Under Doubles, Loon Race): Casey Weston joined
-- Sophie Sunshine as her partner but never paid. The stale-pending sweeper
-- removed Casey's reg and called promote_from_waitlist, assuming a spot had
-- freed. It hadn't: Sophie stayed in the event as a paid seeker, which still
-- holds a team's place, so the division was still at 7 of 7. Caroline McDevitt
-- was promoted anyway → "8 of 7 teams" and shown as registered.
--
-- Fix: promote_from_waitlist is a no-op while is_event_full() is true. Every
-- caller (sweep_stale_pending_regs, withdraw_self, cancel_registration, the
-- refund path) runs it AFTER the reg leaves, so the check sees the freed state.
-- The organizer's manual "offer a spot" path (offer-waitlist-spot edge
-- function) does not use this function and is unchanged — that stays a
-- deliberate override.

set search_path = public;

create or replace function public.promote_from_waitlist(p_event_id uuid)
returns table (
  promoted_reg_id    uuid,
  promoted_player_id uuid
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reg     uuid;
  v_player  uuid;
  v_partner uuid;
begin
  -- No room → nobody moves up. A departure that does not free a team's
  -- place (e.g. an unpaid joiner swept from a paid seeker) must not promote.
  if public.is_event_full(p_event_id) then
    return;
  end if;

  select id, player_id, partner_registration_id
    into v_reg, v_player, v_partner
    from event_registrations
   where event_id = p_event_id
     and status = 'waitlisted'
     and deleted_at is null
   order by waitlist_position asc nulls last, registered_at asc
   limit 1;

  if not found then return; end if;

  update event_registrations
     set status            = 'waitlisted_pending_payment',
         waitlist_position = null,
         updated_at        = now()
   where id = v_reg
     and status = 'waitlisted';

  if not found then return; end if;  -- concurrent promote already ran

  -- Carry the confirmed partner along (no-op when the partner is not waitlisted).
  if v_partner is not null then
    update event_registrations
       set status            = 'waitlisted_pending_payment',
           waitlist_position = null,
           updated_at        = now()
     where id = v_partner
       and event_id = p_event_id
       and status = 'waitlisted'
       and deleted_at is null;
  end if;

  promoted_reg_id    := v_reg;
  promoted_player_id := v_player;
  return next;
end;
$$;

-- ── event_waitlist: who is waiting, in order ─────────────────────────────────
-- Public read (same exposure as event_roster: names only, for events the
-- caller can already see). Separate from event_roster so nothing that counts
-- the roster starts counting waiting players.

create or replace function public.event_waitlist(p_event_ids uuid[])
returns table (
  event_id                uuid,
  registration_id         uuid,
  partner_registration_id uuid,
  partner_status          partner_status,
  first_name              text,
  last_name               text,
  waitlist_position       integer,
  registered_at           timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    er.event_id,
    er.id,
    er.partner_registration_id,
    er.partner_status,
    p.first_name,
    p.last_name,
    er.waitlist_position::integer,
    er.registered_at
  from public.event_registrations er
  join public.players p on p.id = er.player_id
  join public.events e on e.id = er.event_id
  join public.tournaments t on t.id = e.tournament_id
  where er.event_id = any(p_event_ids)
    and er.status = 'waitlisted'
    and er.deleted_at is null
    and p.deleted_at is null
    and e.deleted_at is null
    and t.deleted_at is null
  order by er.event_id, er.waitlist_position asc nulls last, er.registered_at asc;
$$;

grant execute on function public.event_waitlist(uuid[]) to anon, authenticated;
