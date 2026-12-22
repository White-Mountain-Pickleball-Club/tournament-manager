-- #1258 / #1260 follow-up — close a gap the TEST scenario run found in
-- 20261213120000.
--
-- That migration let the holder of an invite link accept while the invited
-- player record was "unclaimed", defined as having no login. A CHILD record on
-- a family has no login either — so a parent holding the link to an invite
-- addressed to their own child could accept it AS THEMSELVES (on an event with
-- no age limit nothing else stopped it), and the holder of a link addressed to
-- another family's child could take it.
--
-- Fix: for the link/email widening, a record also counts as claimed when it is
-- a dependent on an active guardian link. Such an invite is accepted only for
-- that child (p_for_player, by its guardian) — exactly the by-id path. That
-- includes the older email rule: a parent's email is often the one typed on a
-- child's invite, and an email match must not pair the PARENT.
--
-- The function is re-created from 20261213120000's body with the authorize
-- block changed (and one declared variable); nothing else differs. Same signature, so no drop is needed.

set search_path = public;

create or replace function public.accept_partner_invite(
  p_invite_id  uuid,
  p_token      text default null,
  p_for_player uuid default null
)
returns void
language plpgsql
security definer
set search_path to 'public', 'auth'
as $function$
declare
  v_uid              uuid := auth.uid();
  v_self_email       text;
  v_self_player      uuid;
  v_actor            uuid;     -- the player being paired: the caller, or their child
  v_for_child        boolean := false;
  v_invite           partner_invites%rowtype;
  v_invitee_reg      uuid;
  v_inviter_reg      uuid;
  v_is_paired_roles  boolean;
  v_inviter_side     text;
  v_invitee_side     text;
  v_auto_side        text;
  v_invitee_claimed  boolean;
  v_invitee_dependent boolean;
  v_email_match      boolean;
  v_token_match      boolean;
  v_invitee_status   registration_status;
  v_inviter_status   registration_status;
begin
  if v_uid is null then
    raise exception 'must be authenticated';
  end if;

  select email into v_self_email from auth.users where id = v_uid;
  select id into v_self_player
    from public.players
   where auth_user_id = v_uid
     and deleted_at is null
   limit 1;
  if v_self_player is null then
    raise exception 'no player record for caller';
  end if;

  -- Acting for a child (#1258): the caller must be that child's guardian.
  v_actor := v_self_player;
  if p_for_player is not null and p_for_player <> v_self_player then
    if not public.is_guardian_of(p_for_player) then
      raise exception 'caller is not a guardian of that player';
    end if;
    v_actor := p_for_player;
    v_for_child := true;
  end if;

  select * into v_invite from public.partner_invites where id = p_invite_id;
  if not found then
    raise exception 'invite not found';
  end if;
  if v_invite.status <> 'pending' then
    raise exception 'invite is not pending';
  end if;

  -- ── Authorize ─────────────────────────────────────────────────────
  -- Addressed to the accepting player by id: always allowed. Otherwise:
  --   * for oneself, the invite's email is the caller's sign-in email
  --     (unchanged), or the caller holds the link while the invited record
  --     is unclaimed;
  --   * for a child, ONLY while the invited record is unclaimed, and the
  --     invite's email is the caller's or the caller holds the link.
  if v_invite.invitee_player_id <> v_actor then
    -- "Claimed" = the invited record has an owner who could be displaced:
    -- it has a login, OR it is a child on someone's family (an active
    -- guardian link). Only a record with neither may be taken by link/email.
    select p.auth_user_id is not null,
           exists (
             select 1 from public.player_guardians g
              where g.dependent_player_id = p.id
                and g.deleted_at is null
           )
      into v_invitee_claimed, v_invitee_dependent
      from public.players p
     where p.id = v_invite.invitee_player_id;
    v_invitee_dependent := coalesce(v_invitee_dependent, false);
    v_invitee_claimed   := coalesce(v_invitee_claimed, true) or v_invitee_dependent;

    v_email_match := v_invite.invitee_email is not null
                 and v_self_email is not null
                 and lower(v_invite.invitee_email::text) = lower(v_self_email);
    v_token_match := p_token is not null and p_token = v_invite.token;

    if v_for_child then
      if v_invitee_claimed or not (v_email_match or v_token_match) then
        raise exception 'caller is not the invitee';
      end if;
    else
      -- A child's invite is never accepted as oneself, even on an email match
      -- (a parent's email is often the one on a child's invite).
      if v_invitee_dependent
         or not (v_email_match or (v_token_match and not v_invitee_claimed)) then
        raise exception 'caller is not the invitee';
      end if;
    end if;
  end if;

  if v_invite.inviter_player_id = v_actor then
    raise exception 'caller is the inviter';
  end if;

  select id, status into v_inviter_reg, v_inviter_status
    from public.event_registrations
   where event_id = v_invite.event_id
     and player_id = v_invite.inviter_player_id
     and deleted_at is null
   limit 1;
  if v_inviter_reg is null then
    raise exception 'inviter has no registration for this event';
  end if;

  select id, status into v_invitee_reg, v_invitee_status
    from public.event_registrations
   where event_id = v_invite.event_id
     and player_id = v_actor
     and deleted_at is null
   limit 1;

  -- ── Create the accepting player's registration if they have none ──
  -- After authorization, in this transaction, so a refusal leaves nothing
  -- behind. Lands beside the inviter: free 'waitlisted' next to a still-
  -- waitlisted inviter, otherwise 'pending_payment' (pays at checkout).
  if v_invitee_reg is null then
    v_invitee_status := case when v_inviter_status = 'waitlisted'
                             then 'waitlisted'::registration_status
                             else 'pending_payment'::registration_status end;
    insert into public.event_registrations (
      event_id, player_id, event_fee_cents, status, partner_status,
      registered_by_player_id
    ) values (
      v_invite.event_id, v_actor, 0, v_invitee_status, 'solo',
      case when v_for_child then v_self_player else null end
    )
    returning id into v_invitee_reg;
  end if;

  -- ── Paired-roles: resolve sides before linking ────────────────────
  select e.is_paired_roles into v_is_paired_roles
    from public.events e
   where e.id = v_invite.event_id;

  if coalesce(v_is_paired_roles, false) then
    select registration_side into v_inviter_side
      from public.event_registrations where id = v_inviter_reg;

    if v_inviter_side is null then
      raise exception
        'inviter has no side set — they must choose a side when registering for a paired-roles event';
    end if;

    select registration_side into v_invitee_side
      from public.event_registrations where id = v_invitee_reg;

    if v_invitee_side is null then
      -- Auto-assign: invitee gets the opposite of the inviter's side.
      v_auto_side := case when v_inviter_side = 'a' then 'b' else 'a' end;
    elsif v_invitee_side = v_inviter_side then
      raise exception
        'paired-roles mismatch: you and the inviter have both chosen the same side — '
        'one of you must switch sides before pairing';
    else
      v_auto_side := v_invitee_side;
    end if;
  end if;

  -- ── Lift a free waitlist entry onto the inviter's held spot ───────
  -- The inviter's registration already counts as this team's slot, so the
  -- invitee must not sit in the queue behind it.
  if v_invitee_status = 'waitlisted'
     and v_inviter_status in ('paid', 'pending_payment', 'waitlisted_pending_payment')
  then
    update public.event_registrations
       set status            = 'pending_payment',
           waitlist_position = null
     where id = v_invitee_reg
       and status = 'waitlisted';
  end if;

  -- ── Link both directions + flip statuses ─────────────────────────
  -- Inviter first: setting partner_registration_id triggers the
  -- check_paired_roles_sides trigger; invitee's side may still be
  -- null in the DB at this point, which the trigger tolerates (skips
  -- the check when partner's side is null).
  update public.event_registrations
     set partner_registration_id = v_invitee_reg,
         partner_status = 'confirmed'
   where id = v_inviter_reg;

  -- Invitee second: set registration_side and partner_registration_id
  -- atomically. Trigger fires and validates sides are different.
  update public.event_registrations
     set partner_registration_id = v_inviter_reg,
         partner_status = 'confirmed',
         registration_side = coalesce(v_auto_side, registration_side)
   where id = v_invitee_reg;

  -- Mark invite accepted and re-point invitee_player_id to the player
  -- who actually accepted (the caller, or the child they accepted for).
  update public.partner_invites
     set status = 'accepted',
         responded_at = now(),
         invitee_player_id = v_actor
   where id = p_invite_id;
end;
$function$;

-- Same grants the previous signature carried.
grant execute on function public.accept_partner_invite(uuid, text, uuid)
  to anon, authenticated, service_role;
