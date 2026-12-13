-- #1258 — an invited doubles partner could not complete the pairing.
--
-- PROD 2026-12-13, two shapes of the same failure:
--
--   (a) The inviter picked an older, login-less duplicate player record for
--       her partner (different email). The partner opened the emailed invite
--       link signed in on his real account, which matched the invite by
--       neither player id nor email, so accept_partner_invite refused him
--       ("caller is not the invitee"). The event was full, so all he could do
--       was join the waitlist — behind the team slot his partner's paid
--       registration was already holding.
--
--   (b) Kids 18 & Under: children have no login. A parent registers the child
--       and the invite is child -> child. accept_partner_invite only ever
--       paired the CALLER's own player, so a child's invite could never be
--       accepted by anyone. A parent pressing Accept had a registration
--       created for THEMSELVES in the kids event (blocked by the age rule).
--
-- accept_partner_invite is rebuilt from the LIVE body (identical on TEST and
-- PROD, md5 11d09510e5f6b60b670872fd582395ea — the paired-roles version from
-- 20260615140000). The paired-roles block and the link/flip block are verbatim.
-- What changes — and note that 1 and 2 DELIBERATELY WIDEN who may accept:
--
--   1. ACCEPT BY LINK (new optional p_token). A signed-in caller who presents
--      the invite's secret token may accept even when they match neither the
--      invitee id nor the invitee email — but ONLY while the invited player
--      record is unclaimed (no login). The token is only ever sent to the
--      invitee's email, and an unclaimed record has no owner who could be
--      displaced. An invite addressed to a CLAIMED record still requires that
--      account (or its email).
--
--   2. A PARENT ACCEPTS FOR A CHILD (new optional p_for_player). When set, the
--      caller must be is_guardian_of(p_for_player) and the function acts for
--      that child: the child's registration is the one paired, and the invite
--      is re-pointed at the child. Authorized when the invite is addressed to
--      that child, or — only while the invited record is unclaimed — when the
--      invite's email is the caller's or the caller holds the link. An invite
--      addressed to someone else's claimed account can never be taken for a
--      child.
--
--   3. THE REGISTRATION IS CREATED HERE when the accepting player has none,
--      after authorization and in the same transaction. Before, each screen
--      inserted a registration and THEN called this function, so a refusal
--      left a stray registration behind (shape (a) is exactly that). The new
--      row matches what the screens inserted: 'waitlisted' beside a
--      still-waitlisted inviter, otherwise 'pending_payment'; fee 0 (checkout
--      computes the amount); registered_by_player_id = the parent when acting
--      for a child. enforce_event_eligibility() still runs on the insert with
--      the caller's JWT, so the age/rating/gender rules bind exactly as before.
--      Screens that still insert first keep working — the existing row is used.
--
--   4. LIFT OFF THE WAITLIST. If the accepting player's registration is a free
--      'waitlisted' entry and the inviter's registration holds a spot
--      (paid / pending_payment / waitlisted_pending_payment), it moves to
--      'pending_payment' and its waitlist position is cleared — the state a
--      fresh invitee lands in. The team slot was already counted via the
--      inviter, so the event's team count does not change. A still-waitlisted
--      inviter's partner stays waitlisted, as today.
--
--   5. An explicit guard: the inviter cannot accept their own invite
--      (previously only the inviter<>invitee CHECK stopped it, as a raw
--      constraint error).
--
-- The signature changes (new defaulted arguments), so the old one is dropped
-- first — leaving both would make a call with only p_invite_id ambiguous.
-- Existing callers that pass only p_invite_id keep working unchanged.

set search_path = public;

drop function if exists public.accept_partner_invite(uuid);
drop function if exists public.accept_partner_invite(uuid, text);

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
    select (p.auth_user_id is not null) into v_invitee_claimed
      from public.players p
     where p.id = v_invite.invitee_player_id;
    v_invitee_claimed := coalesce(v_invitee_claimed, true);

    v_email_match := v_invite.invitee_email is not null
                 and v_self_email is not null
                 and lower(v_invite.invitee_email::text) = lower(v_self_email);
    v_token_match := p_token is not null and p_token = v_invite.token;

    if v_for_child then
      if v_invitee_claimed or not (v_email_match or v_token_match) then
        raise exception 'caller is not the invitee';
      end if;
    else
      if not (v_email_match or (v_token_match and not v_invitee_claimed)) then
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
