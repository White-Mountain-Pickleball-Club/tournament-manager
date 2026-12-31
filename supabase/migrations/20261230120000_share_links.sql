-- 20261230120000_share_links.sql
--
-- Share shortcuts (#1502): an admin makes a short link /s/<name> for a page of
-- a tournament (home, sign-up, bracket, results) and shares THAT on social
-- media. The destination is stored, so it can be repointed after a post is out
-- and every old post follows it.
--
-- target_path is an in-app path under /t/<org>/<tournament>/..., never a full
-- URL, so a shortcut can't be turned into an open redirect to another site.
-- Additive only: one new table, one RLS-checked read/write for org members, and
-- one function the public click goes through (it also counts the click).

set search_path = public;

create table share_links (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  tournament_id   uuid not null references tournaments(id) on delete cascade,
  slug            text not null
                    check (slug ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  label           text not null default '',
  target_path     text not null
                    check (target_path ~ '^/t/[a-z0-9-]+/[a-z0-9-]+(/[A-Za-z0-9._~/-]*)?$'
                           and target_path !~ '//.*//'
                           and target_path !~ '\.\.'),
  active          boolean not null default true,
  click_count     integer not null default 0 check (click_count >= 0),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- The short name is global: /s/<name> carries no org.
create unique index share_links_slug_key on share_links (slug);
create index share_links_tournament_idx on share_links (tournament_id, created_at desc);

create trigger share_links_updated_at
  before update on share_links
  for each row execute function public.set_updated_at();

alter table share_links enable row level security;

create policy "share_links read by org members" on share_links
  for select to authenticated using (is_org_member(organization_id));
create policy "share_links insert by org members" on share_links
  for insert to authenticated with check (is_org_member(organization_id));
create policy "share_links update by org members" on share_links
  for update to authenticated
  using (is_org_member(organization_id))
  with check (is_org_member(organization_id));
create policy "share_links delete by org members" on share_links
  for delete to authenticated using (is_org_member(organization_id));

revoke all on share_links from anon, authenticated;
grant select, insert, update, delete on share_links to authenticated;
grant all on share_links to service_role;

-- Counts the click and returns where to send the visitor. A turned-off
-- shortcut lands on its tournament's home page, never an error. An unknown
-- name returns null (the page then goes to the site home).
create or replace function follow_share_link(p_slug text)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_link share_links%rowtype;
  v_org_slug text;
  v_t_slug text;
begin
  select * into v_link from share_links where slug = lower(p_slug) for update;
  if not found then
    return null;
  end if;

  update share_links set click_count = click_count + 1 where id = v_link.id;

  if v_link.active then
    return v_link.target_path;
  end if;

  select o.slug, t.slug into v_org_slug, v_t_slug
    from tournaments t join organizations o on o.id = t.organization_id
   where t.id = v_link.tournament_id;
  return '/t/' || v_org_slug || '/' || v_t_slug;
end;
$$;

revoke all on function follow_share_link(text) from public;
grant execute on function follow_share_link(text) to anon, authenticated, service_role;
