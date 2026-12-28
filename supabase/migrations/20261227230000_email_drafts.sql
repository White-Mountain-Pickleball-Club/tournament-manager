-- 20261227230000_email_drafts.sql
--
-- Saved drafts for the organizer Email page. Until now an unsent email lived
-- only in the browser tab, so a refresh lost it.
--
-- Drafts are the club's, not one person's: any org member can open, edit, send
-- or delete one. They are kept apart from contact_broadcasts, which is the
-- history of what was sent.
--
-- Hard delete on purpose: a draft is working text, and sending one removes it
-- (the sent copy is in contact_broadcasts).
--
-- Not stored: attached files (only their names, so the page can say which to
-- attach again) and the "I have permission" tick, given for each send.

set search_path = public;

create table email_drafts (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references organizations(id) on delete cascade,
  subject             text not null default '',
  body                text not null default '',
  body_is_html        boolean not null default false,
  reply_to            text not null default '',
  -- Who the email goes to is worked out when it is opened: the filters below,
  -- minus these people. No foreign key is possible on an array; an id that no
  -- longer matches anyone excludes no one, and merge_players re-points merged ids.
  excluded_player_ids uuid[] not null default '{}',
  -- Everyone who could be emailed when it was saved. Someone on the list now but
  -- not in here joined since, and the page asks about them instead of adding them
  -- unseen. Null: the contact list wasn't loaded at the time.
  known_player_ids    uuid[],
  -- { source, addedSince, search }. Without them, a draft written for a filtered
  -- list would reopen addressed to every contact.
  recipient_filters   jsonb not null default '{}'::jsonb
                        check (jsonb_typeof(recipient_filters) = 'object'),
  attachment_names    text[] not null default '{}',
  -- Set just before the email goes out and cleared if it is known that nothing
  -- was sent. Still set later = it may have gone out, so the page warns first.
  send_started_at     timestamptz,
  created_by          uuid default auth.uid(),   -- auth.users id, like contact_broadcasts.sent_by
  created_at          timestamptz not null default now(),
  -- Also the version check: a save, delete or send names the updated_at it
  -- loaded, so two people can't overwrite each other or send one draft twice.
  updated_at          timestamptz not null default now()
);

create index email_drafts_org_idx on email_drafts (organization_id, updated_at desc);

create trigger email_drafts_updated_at
  before update on email_drafts
  for each row execute function public.set_updated_at();

-- ── RLS: org members only, for every operation ──────────────────────
alter table email_drafts enable row level security;

create policy "email_drafts read by org members" on email_drafts
  for select to authenticated using (is_org_member(organization_id));
create policy "email_drafts insert by org members" on email_drafts
  for insert to authenticated with check (is_org_member(organization_id));
create policy "email_drafts update by org members" on email_drafts
  for update to authenticated
  using (is_org_member(organization_id))
  with check (is_org_member(organization_id));
create policy "email_drafts delete by org members" on email_drafts
  for delete to authenticated using (is_org_member(organization_id));

revoke all on email_drafts from anon, authenticated;
grant select, insert, update, delete on email_drafts to authenticated;
grant all on email_drafts to service_role;

-- ── merge_players: same function as 20260803180000, plus email_drafts ─
-- Without this, someone removed from a draft would be emailed after their
-- duplicate record was merged. `create or replace` keeps the existing grants
-- (service_role only).
create or replace function merge_players(p_winner uuid, p_loser uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_winner players%rowtype;
  v_loser  players%rowtype;
  v_lr      record;
  v_moved   jsonb;
  v_dropped_event_regs int := 0;
begin
  if p_winner = p_loser then
    raise exception 'winner and loser must differ';
  end if;
  -- Lock both rows for the duration of the transaction.
  select * into v_winner from players where id = p_winner for update;
  if not found then raise exception 'winner not found'; end if;
  select * into v_loser  from players where id = p_loser for update;
  if not found then raise exception 'loser not found'; end if;
  if v_loser.deleted_at is not null then
    raise exception 'loser is already deleted';
  end if;

  -- ── event_registrations: re-point where no active collision; else drop
  --    the loser's dup and unpair its partner. Handle non-active rows too. ──
  for v_lr in
    select * from event_registrations where player_id = p_loser
  loop
    if v_lr.deleted_at is null
       and v_lr.status in ('pending_payment','paid')
       and exists (
         select 1 from event_registrations wr
         where wr.player_id = p_winner and wr.event_id = v_lr.event_id
           and wr.deleted_at is null and wr.status in ('pending_payment','paid')
       )
    then
      -- Collision: keep the winner's, drop the loser's dup. First unpair the
      -- loser's partner (if any) so no reg is left pointing at a dead row.
      if v_lr.partner_registration_id is not null then
        update event_registrations
          set partner_registration_id = null, partner_status = 'seeking', updated_at = now()
          where id = v_lr.partner_registration_id;
      end if;
      update event_registrations
        set deleted_at = now(), partner_registration_id = null, updated_at = now()
        where id = v_lr.id;
      v_dropped_event_regs := v_dropped_event_regs + 1;
    else
      -- Safe to re-point. If this reg is partnered with the WINNER'S own reg
      -- (the two were partners with each other), break the pairing instead of
      -- letting the winner become their own partner.
      if v_lr.partner_registration_id is not null
         and exists (select 1 from event_registrations wr
                     where wr.id = v_lr.partner_registration_id and wr.player_id = p_winner)
      then
        update event_registrations
          set partner_registration_id = null, partner_status = 'seeking', updated_at = now()
          where id = v_lr.partner_registration_id;
        update event_registrations
          set player_id = p_winner, partner_registration_id = null, partner_status = 'seeking', updated_at = now()
          where id = v_lr.id;
      else
        update event_registrations
          set player_id = p_winner, updated_at = now()
          where id = v_lr.id;
      end if;
    end if;
  end loop;

  -- ── registrations (tournament-level, vestigial; FULL unique): re-point,
  --    dropping the loser's row where the winner already has one. ──
  delete from registrations lr
    where lr.player_id = p_loser
      and exists (select 1 from registrations wr where wr.player_id = p_winner and wr.tournament_id = lr.tournament_id);
  update registrations set player_id = p_winner, updated_at = now() where player_id = p_loser;

  -- ── organization_contacts (PK org,player): keep winner's link on collision. ──
  delete from organization_contacts lc
    where lc.player_id = p_loser
      and exists (select 1 from organization_contacts wc where wc.player_id = p_winner and wc.organization_id = lc.organization_id);
  update organization_contacts set player_id = p_winner, updated_at = now() where player_id = p_loser;

  -- ── partner_invites: delete invites between the two (CHECK inviter<>invitee),
  --    then re-point the rest. ──
  delete from partner_invites
    where (inviter_player_id = p_loser and invitee_player_id = p_winner)
       or (inviter_player_id = p_winner and invitee_player_id = p_loser);
  update partner_invites set inviter_player_id = p_winner where inviter_player_id = p_loser;
  update partner_invites set invitee_player_id = p_winner where invitee_player_id = p_loser;

  -- ── Straight re-points (no unique collisions). ──
  update player_ratings                set player_id = p_winner where player_id = p_loser;
  update payments                      set player_id = p_winner where player_id = p_loser;
  update manual_payments               set player_id = p_winner where player_id = p_loser;
  update tournament_change_requests    set player_id = p_winner where player_id = p_loser;
  update contact_broadcast_recipients  set player_id = p_winner where player_id = p_loser;

  -- ── email_drafts: someone removed from a draft stays removed after a merge. ──
  update email_drafts
    set excluded_player_ids =
          array_append(array_remove(array_remove(excluded_player_ids, p_loser), p_winner), p_winner)
    where p_loser = any (excluded_player_ids);

  -- ── Identity: move the login only if the winner has none; always detach the
  --    loser's (auth_user_id UNIQUE is not freed by soft-delete, and
  --    current_player_id() ignores deleted_at). ──
  if v_winner.auth_user_id is null and v_loser.auth_user_id is not null then
    update players set auth_user_id = null where id = p_loser;      -- free the unique slot first
    update players set auth_user_id = v_loser.auth_user_id, updated_at = now() where id = p_winner;
  else
    update players set auth_user_id = null where id = p_loser;
  end if;

  -- ── Backfill the winner's BLANK fields from the loser (never overwrite). ──
  update players w set
    email                = coalesce(w.email, v_loser.email),
    phone                = coalesce(w.phone, v_loser.phone),
    dob                  = coalesce(w.dob, v_loser.dob),
    gender               = coalesce(w.gender, v_loser.gender),
    city                 = coalesce(w.city, v_loser.city),
    state                = coalesce(w.state, v_loser.state),
    self_rating_doubles  = coalesce(w.self_rating_doubles, v_loser.self_rating_doubles),
    self_rating_mixed    = coalesce(w.self_rating_mixed, v_loser.self_rating_mixed),
    self_rating_singles  = coalesce(w.self_rating_singles, v_loser.self_rating_singles),
    avatar_path          = coalesce(w.avatar_path, v_loser.avatar_path),
    updated_at           = now()
  where w.id = p_winner;

  -- ── Soft-delete the loser. ──
  update players set deleted_at = now(), updated_at = now() where id = p_loser;

  v_moved := jsonb_build_object(
    'winner_id', p_winner,
    'loser_id', p_loser,
    'dropped_duplicate_event_registrations', v_dropped_event_regs
  );
  return v_moved;
end;
$$;
