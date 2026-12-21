-- #1331 — the campaign row holds its recap address, and both report
-- functions return it so the Marketing dashboard can link to the recap.
--
-- Schema only: NO data is written here. The live Leaf Peeper value is set
-- separately by the Chief of Staff once this column is live.
-- Additive and reversible: one nullable column; the two functions keep their
-- signatures (so grants to campaign_reporter carry over) and only gain a key.

set search_path = public;

alter table public.campaigns add column if not exists recap_url text;

comment on column public.campaigns.recap_url is
  'Public recap page address for this campaign, returned by campaign_report / campaign_report_list as recap_url so the Marketing dashboard can link to it. Null when none.';

create or replace function public.campaign_report(p_campaign text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'campaign',           c.slug,
    'display_name',       c.display_name,
    'report_state',       c.report_state,
    'recap_url',          c.recap_url,
    'starts_at',          c.starts_at,
    'ends_at',            c.ends_at,
    'recap_views',        (select count(*) from campaign_events e
                            where e.campaign = c.slug and e.kind = 'recap_view'),
    'visitors',           (select count(distinct e.visitor_id) from campaign_events e
                            where e.campaign = c.slug and e.kind = 'recap_view'),
    'signups',            (select count(*) from campaign_events e
                            where e.campaign = c.slug and e.kind = 'signup'),
    'credits_granted',    (select count(*) from campaign_grant_rollup r where r.campaign = c.slug),
    'granted_cents',      (select coalesce(sum(r.granted_cents), 0) from campaign_grant_rollup r
                            where r.campaign = c.slug),
    'redeemed_cents',     (select coalesce(sum(r.redeemed_cents), 0) from campaign_grant_rollup r
                            where r.campaign = c.slug),
    'outstanding_cents',  (select coalesce(sum(r.remaining_cents), 0) from campaign_grant_rollup r
                            where r.campaign = c.slug and not r.expired),
    'first_seen',         (select min(e.created_at) from campaign_events e where e.campaign = c.slug),
    'last_seen',          (select max(e.created_at) from campaign_events e where e.campaign = c.slug)
  )
  from campaigns c
  where c.slug = p_campaign;
$$;

create or replace function public.campaign_report_list(p_include_deleted boolean default false)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(row_to_json(t)::jsonb order by t.created_at desc), '[]'::jsonb)
  from (
    select c.slug,
           c.display_name,
           c.report_state,
           c.recap_url,
           c.created_at,
           (select count(*) from campaign_events e
             where e.campaign = c.slug and e.kind = 'recap_view') as recap_views,
           (select count(*) from campaign_events e
             where e.campaign = c.slug and e.kind = 'signup')     as signups,
           (select coalesce(sum(r.granted_cents), 0) from campaign_grant_rollup r
             where r.campaign = c.slug)                           as granted_cents,
           (select coalesce(sum(r.remaining_cents), 0) from campaign_grant_rollup r
             where r.campaign = c.slug and not r.expired)         as outstanding_cents
    from campaigns c
    where p_include_deleted or c.report_state <> 'deleted'
  ) t;
$$;
