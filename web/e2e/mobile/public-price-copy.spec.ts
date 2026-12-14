import { test, expect } from "@playwright/test";

// Phone check for the public tournament page's price / deadline / refund copy
// (issue #1265, D-0047). Populated state: a tournament with two pricing tiers
// and a bracket that has its own flat price. Supabase is mocked at the network
// layer so it needs no seeded DB — run with playwright.mock.config.ts.

const T0 = "2026-12-14T00:00:00Z";
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();
const ORG = { id: "org-1", name: "Demo Club", slug: "demo" };
const TOURNAMENT = {
  id: "t-1", organization_id: "org-1", slug: "winter-open", name: "Winter Open",
  status: "published", pricing_pattern: "early_bird", description: "A demo tournament.",
  starts_at: day(40), ends_at: day(41), registration_opens_at: day(-5),
  registration_closes_at: day(30), court_count: 6, created_at: T0, updated_at: T0,
  deleted_at: null, accepts_donations: false, inter_event_buffer_minutes: 0,
  location_id: null, location_name: "Demo Courts", location_address: null,
  locations: null, refund_policy_md: null, platform_fee_bps: null,
  platform_fee_fixed_cents: null, additional_info_md: null, archived_at: null,
  donation_prompt: null, facility_info_md: null, faqs_md: null, pickleball_type: null,
  schedule_locked_at: null, sponsors_md: null, weather_md: null,
};
const EVENT = (id: string, name: string, fee: number) => ({
  id, tournament_id: "t-1", name, event_fee_cents: fee, format: "doubles",
  gender: "mixed", bracket_type: "round_robin", status: "active", created_at: T0,
  updated_at: T0, deleted_at: null, max_teams: 16, min_rating: null, max_rating: null,
  min_age: null, max_age: null, rating_source: null, schedule_order: 0,
  scheduled_pinned: false, scheduled_start_at: null, source_division_label: null,
  source_division_meta: null, source_system: null, is_paired_roles: false,
  side_a_label: "A", side_b_label: "B", pool_count: 1, points_to_win: 11, win_by: 2,
  playoff_rounds: 0, play_each_team_times: 1, teams_advancing_to_playoff: 0,
  timeouts_per_game: 0, double_elim_final: "single", medal_match_format: "single_game",
  semifinal_match_format: "single_game", playoff_seeding: "pool_rank",
  medal_minutes_per_game: 20, medal_points_to_win: 11, medal_win_by: 2,
  pool_minutes_per_game: 20, semifinal_minutes_per_game: 20,
  semifinal_points_to_win: 11, semifinal_win_by: 2,
});
const TIER = (id: string, label: string, order: number, fee: number, ends: string | null) => ({
  id, tournament_id: "t-1", label, sort_order: order, first_event_fee_cents: fee,
  additional_event_fee_cents: fee, first_events_included: 1, starts_at: null,
  ends_at: ends, created_at: T0, updated_at: T0,
});

// Set SHOT_DIR (and SHOT_PREFIX, e.g. before/after) to also write PNGs to disk.
async function shot(page: import("@playwright/test").Page, name: string) {
  const dir = process.env.SHOT_DIR;
  if (dir) await page.screenshot({ path: `${dir}/${process.env.SHOT_PREFIX ?? "after"}-${name}.png`, fullPage: true });
}

test.beforeEach(async ({ page }) => {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/rest/v1/**", async (route) => {
    const u = route.request().url();
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/rpc/")) return route.fulfill(json(u.includes("tournament_reg_counts") ? [] : []));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/tournaments")) return pick([TOURNAMENT]);
    if (u.includes("/events")) return pick([EVENT("e-1", "Mixed Doubles 3.5", 0), EVENT("e-2", "Skills Clinic Add-on", 3500)]);
    if (u.includes("/tournament_pricing_tiers"))
      return pick([TIER("p-1", "Early bird", 0, 4500, day(6)), TIER("p-2", "Regular", 1, 5500, null)]);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ data: { session: null }, session: null, user: null })));
});

test("price tier line, deadline and bracket pill fit at 390px", async ({ page }, ti) => {
  await page.goto("/t/demo/winter-open");
  await expect(page.getByText(/\$45 now, then \$55 from/)).toBeVisible();
  await expect(page.getByText(/Closes .+ at \d{1,2}:\d{2}/)).toBeVisible();
  await shot(page, "390-details");
  await page.goto("/t/demo/winter-open?tab=register");
  const pill = page.getByText(/priced separately from the registration fee/i);
  await expect(pill).toBeVisible();

  const vw = page.viewportSize()!.width;
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
  const box = (await pill.boundingBox())!;
  expect(box.x, "pill left edge on-screen").toBeGreaterThanOrEqual(0);
  expect(Math.round(box.x + box.width), "pill right edge inside viewport").toBeLessThanOrEqual(vw);

  await shot(page, "390-events");
  await ti.attach("public-tournament", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await shot(page, "1280-events");
});
