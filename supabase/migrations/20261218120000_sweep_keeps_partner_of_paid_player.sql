-- The 30-minute unpaid sweep no longer drops a partner who joined a player
-- who has already paid.
--
-- Bug (Loon Race Team, Dec 2026 — three pairs, plus one fixed by hand on
-- 2026-12-13): A registers and pays alone, invites B. B accepts, which inserts
-- B's own pending_payment registration linked to A. B doesn't finish paying
-- within 30 minutes, so sweep_stale_pending_regs soft-deleted B's registration
-- and put A back to "seeking". Nobody was told: A believes they are signed up
-- with B, B believes the same. Tova Kaplan / Matthew Harrington (swept
-- 2026-11-22), Maddie Miller / Finley Brown (2026-12-15), Sophie Sunshine /
-- Casey Weston (2026-12-17).
--
-- Why the hold doesn't apply to them: the 30-minute hold exists to free a
-- capacity slot held by someone who isn't paying. A partner joining a paid
-- player takes no slot — the paid player's registration already holds the
-- team's place (is_event_full counts teams). Sweeping B frees nothing; it only
-- breaks the pair. (It also triggered the 8-of-7 waitlist promotion fixed in
-- 20261217120000.)
--
-- Fix: skip a pending_payment row whose live partner registration is paid or
-- is itself an organizer-held invoice. The row stays pending; B owes their fee
-- at checkout and the organizer sees the pair as confirmed-but-unpaid on the
-- roster. Solo pending rows and pairs where neither has paid are swept as
-- before. Body is otherwise identical to 20260914200000.

set search_path = public;

create or replace function public.sweep_stale_pending_regs(p_hold_minutes integer default 30)
returns table (
  cancelled_regs    integer,
  cancelled_invites integer,
  unpaired_partners integer,
  promoted          integer,
  promoted_reg_ids  uuid[]
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_minutes  integer := greatest(coalesce(p_hold_minutes, 30), 1);
  v_cutoff   timestamptz := now() - make_interval(mins => v_minutes);
  v_regs     integer := 0;
  v_invites  integer := 0;
  v_unpaired integer := 0;
  v_promoted uuid[] := '{}';
  v_promo    uuid;
  v_n        integer;
  r          record;
begin
  for r in
    select er.id, er.event_id, er.player_id, er.partner_registration_id
      from event_registrations er
     where er.status = 'pending_payment'
       and er.deleted_at is null
       -- Admin "register-with-balance" invoices are intentional; they persist
       -- until the player pays online (20260803000000). Never sweep them.
       and er.admin_invoiced_at is null
       -- updated_at, not registered_at: a row touched recently (checkout
       -- opened, partner edited) gets a fresh window.
       and er.updated_at < v_cutoff
       -- A partner who joined a player who has already paid (or holds an
       -- organizer invoice) takes no capacity slot — keep the pair intact.
       and not exists (
         select 1
           from event_registrations p
          where p.id = er.partner_registration_id
            and p.deleted_at is null
            and (p.status = 'paid' or p.admin_invoiced_at is not null)
       )
     order by er.updated_at
       for update skip locked
  loop
    -- Soft-delete (same semantic the edge function used: status stays
    -- pending_payment, deleted_at set). Drop the partner link on our side.
    update event_registrations
       set deleted_at              = now(),
           partner_registration_id = null
     where id = r.id
       and deleted_at is null;
    if not found then continue; end if;
    v_regs := v_regs + 1;

    -- Unpair the partner (mirrors withdraw_self): they keep their spot and
    -- go back to seeking, instead of pointing at a deleted registration.
    update event_registrations
       set partner_registration_id = null,
           partner_status          = 'seeking',
           updated_at              = now()
     where partner_registration_id = r.id
       and deleted_at is null;
    get diagnostics v_n = row_count;
    v_unpaired := v_unpaired + v_n;

    -- Orphaned outbound invites confuse the invitee — cancel them.
    update partner_invites
       set status = 'cancelled'
     where event_id          = r.event_id
       and inviter_player_id = r.player_id
       and status            = 'pending';
    get diagnostics v_n = row_count;
    v_invites := v_invites + v_n;

    -- The freed spot goes to the next waitlisted player (no-op if nobody is
    -- waiting). promote_from_waitlist carries a confirmed partner along.
    v_promo := null;
    select p.promoted_reg_id into v_promo from promote_from_waitlist(r.event_id) p;
    if v_promo is not null then
      v_promoted := v_promoted || v_promo;
    end if;
  end loop;

  cancelled_regs    := v_regs;
  cancelled_invites := v_invites;
  unpaired_partners := v_unpaired;
  promoted          := coalesce(array_length(v_promoted, 1), 0);
  promoted_reg_ids  := v_promoted;
  return next;
end;
$$;

comment on function public.sweep_stale_pending_regs(integer) is
  'Soft-deletes pending_payment registrations untouched for p_hold_minutes, '
  'unpairs their partner, cancels their pending outbound invites, and promotes '
  'the waitlist into any freed spot. Never sweeps an organizer invoice, nor a '
  'partner linked to a paid (or invoiced) registration — that partner holds no '
  'slot of its own. Idempotent. SECURITY DEFINER, service_role/postgres only.';
