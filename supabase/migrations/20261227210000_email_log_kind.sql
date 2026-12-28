-- 20261227210000_email_log_kind.sql
--
-- Email → History lists every email sent for a club, not only contact-list
-- sends (issue #1427). contact_broadcasts already has the send, the recipients,
-- the delivery tracking and the org-only read policy, so other emails are
-- recorded in it too, told apart by `kind`. Additive: nothing existing changes
-- meaning, and code that doesn't know the column keeps working.

set search_path = public;

alter table contact_broadcasts
  add column if not exists kind text not null default 'broadcast';

comment on column contact_broadcasts.kind is
  'What the email was: broadcast (contact list), briefing, summary, partner_invite, partner_change, partner_withdrawal, registration_change, waitlist_offer, tournament_cancelled, contact_form, sign_in_link, welcome. No check constraint: an unknown kind still shows in the history.';

create index if not exists contact_broadcasts_org_kind_idx
  on contact_broadcasts (organization_id, kind, sent_at desc);

-- Briefings and summaries were already recorded here, unlabelled. Each stores a
-- fixed opening line as its body.
update contact_broadcasts set kind = 'briefing'
 where kind = 'broadcast' and body like 'Player briefing for %: each player''s events and start times (%';

-- Partner invites sent before this change, from the time each was last sent.
-- Earlier sends of the same invite were never kept, nor was delivery, so these
-- stay at "sent". Rows where last_sent_at equals created_at are skipped: that
-- value was filled in by 20260911150000 without knowing whether anything went.
with sent as (
  select gen_random_uuid() as broadcast_id,
         t.organization_id,
         i.last_sent_at,
         i.invitee_player_id,
         coalesce(nullif(trim(i.invitee_email), ''), inv.email) as email,
         trim(concat_ws(' ', p.first_name, p.last_name))
           || ' wants you as their partner for ' || e.name as subject
    from partner_invites i
    join events e      on e.id = i.event_id
    join tournaments t on t.id = e.tournament_id
    join players p     on p.id = i.inviter_player_id
    join players inv   on inv.id = i.invitee_player_id
   where i.last_sent_at is not null
     and i.last_sent_at <> i.created_at
     and coalesce(nullif(trim(i.invitee_email), ''), inv.email) is not null
), logged as (
  insert into contact_broadcasts
    (id, organization_id, kind, subject, body, recipient_count, sent_at)
  select broadcast_id, organization_id, 'partner_invite', subject, '', 1, last_sent_at
    from sent
)
insert into contact_broadcast_recipients (broadcast_id, player_id, email, sent_at)
select broadcast_id, invitee_player_id, email, last_sent_at from sent;
