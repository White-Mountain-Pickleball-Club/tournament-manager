-- Partner invites: the server fills in the address, and the invite page's
-- context says who sent it and whether it is addressed to the reader.

set search_path = public;

-- The address an invite goes to comes from the invited player's record, not
-- from whatever the page had on screen. Without one on the record, what the
-- caller sent is kept.
create or replace function public.set_partner_invite_address()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.invitee_email := coalesce(
    (select p.email from public.players p where p.id = new.invitee_player_id),
    new.invitee_email
  );
  return new;
end;
$$;

revoke execute on function public.set_partner_invite_address() from public, anon, authenticated;

drop trigger if exists set_partner_invite_address on public.partner_invites;
create trigger set_partner_invite_address
  before insert on public.partner_invites
  for each row execute function public.set_partner_invite_address();

-- The return columns change, so the function has to be dropped first.
--   inviter_player_id  the page names the inviter through player-directory
--   addressed_to_me    the invite went to the caller's sign-in email
drop function if exists public.get_invite_context(text);

create function public.get_invite_context(p_token text)
returns table (
  invite_id           uuid,
  invite_status       partner_invite_status,
  addressed_to_me     boolean,
  inviter_player_id   uuid,
  inviter_first_name  text,
  inviter_last_name   text,
  inviter_reg_status  registration_status,
  event_id            uuid,
  event_name          text,
  event_format        event_format,
  event_fee_cents     integer,
  tournament_id       uuid,
  tournament_name     text,
  tournament_slug     text,
  org_slug            text
)
language sql
security definer
set search_path = public
as $$
  select
    pi.id,
    pi.status,
    coalesce(
      lower(pi.invitee_email::text) =
        (select lower(u.email::text) from auth.users u where u.id = auth.uid()),
      false
    ),
    pi.inviter_player_id,
    inviter.first_name,
    inviter.last_name,
    (
      select er.status
        from public.event_registrations er
       where er.player_id  = pi.inviter_player_id
         and er.event_id   = pi.event_id
         and er.deleted_at is null
         and er.status not in ('cancelled', 'withdrawn', 'refunded')
       order by er.registered_at desc
       limit 1
    ),
    e.id,
    e.name,
    e.format,
    e.event_fee_cents,
    t.id,
    t.name,
    t.slug,
    o.slug
  from public.partner_invites pi
  join public.players inviter on inviter.id = pi.inviter_player_id
  join public.events e on e.id = pi.event_id
  join public.tournaments t on t.id = e.tournament_id
  join public.organizations o on o.id = t.organization_id
  where pi.token = p_token
    and t.deleted_at is null
    and e.deleted_at is null;
$$;

comment on function public.get_invite_context(text) is
  'Context for the partner invite page, looked up by the invite link token.';

grant execute on function public.get_invite_context(text) to anon, authenticated;
