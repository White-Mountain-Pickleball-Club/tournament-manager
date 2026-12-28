-- 20261228230000_players_organizations_policies.sql
--
-- Name the roles on two policies from the init schema.
--
--   * players: the select policy names its role. Public pages read brackets,
--     rosters and results through their own functions (event_roster,
--     event_waitlist, public_tournament_results), not from this table.
--   * organizations: rows are created by the create-organization function,
--     which uses the service role. No screen inserts one directly.

set search_path = public;

drop policy if exists "players read public" on players;
create policy "players read signed in" on players
  for select to authenticated using (deleted_at is null);

drop policy if exists "orgs insert authenticated" on organizations;
