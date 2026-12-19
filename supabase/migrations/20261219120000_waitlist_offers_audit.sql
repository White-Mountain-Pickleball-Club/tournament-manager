-- Audit trail for waitlist offers (issue #1309).
-- One row per call to the offer-waitlist-spot edge function, whether the
-- caller was a signed-in organizer ('staff') or the club computer acting on an
-- approval an organizer already gave ('fleet'). Additive only.
--
-- RLS is enabled with NO policies: only service_role (edge functions) can
-- read or write it.

create table if not exists waitlist_offers (
  id                      uuid primary key default gen_random_uuid(),
  registration_id         uuid not null references event_registrations(id) on delete cascade,
  offered_via             text not null check (offered_via in ('staff', 'fleet')),
  offered_by_user_id      uuid,
  approval_id             uuid,
  approved_by             text,
  was_fresh_offer         boolean not null,
  emailed                 boolean not null,
  partner_registration_id uuid references event_registrations(id) on delete set null,
  created_at              timestamptz not null default now()
);

create index if not exists waitlist_offers_registration_idx
  on waitlist_offers (registration_id, created_at desc);

alter table waitlist_offers enable row level security;
