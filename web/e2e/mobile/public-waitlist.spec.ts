import { test, expect } from "@playwright/test";

// Phone check for the public waitlist section (issue #1302, D-0047). Populated
// state: a doubles division with a full roster, a long-named waitlisted pair
// and a waitlisted single. Supabase is mocked at the network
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

const LONG_A = "Bartholomew-Featherstonehaugh Wolfeschlegelsteinhausenbergerdorff";
const WAITLIST = [
  { event_id: "e-1", registration_id: "w-1", partner_registration_id: "w-2", partner_status: "confirmed", first_name: "Alexandria", last_name: LONG_A, waitlist_position: 1, registered_at: T0 },
  { event_id: "e-1", registration_id: "w-2", partner_registration_id: "w-1", partner_status: "confirmed", first_name: "Maximilian", last_name: "Montgomery-Livingstone-Smythe", waitlist_position: 2, registered_at: T0 },
  { event_id: "e-1", registration_id: "w-3", partner_registration_id: null, partner_status: null, first_name: "Solo", last_name: "Player", waitlist_position: 3, registered_at: T0 },
];

test.beforeEach(async ({ page }) => {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/rest/v1/**", async (route) => {
    const u = route.request().url();
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/rpc/event_waitlist")) return route.fulfill(json(WAITLIST));
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/tournaments")) return pick([TOURNAMENT]);
    if (u.includes("/events")) return pick([EVENT("e-1", "Mixed Doubles 3.5", 0)]);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ data: { session: null }, session: null, user: null })));
});

test("waitlist count line and section wrap at 390px, no overflow", async ({ page }, ti) => {
  await page.goto("/t/demo/winter-open?tab=register");
  await expect(page.getByText(/· 2 on waitlist/)).toBeVisible();
  await page.getByRole("button", { name: /show roster/i }).first().click();
  const heading = page.getByText("Waitlist", { exact: true });
  await expect(heading).toBeVisible();
  const pair = page.getByText(new RegExp(`Alexandria ${LONG_A} & Maximilian`));
  await expect(pair).toBeVisible();
  await expect(page.getByRole("button", { name: /partner up/i })).toHaveCount(0);
  // Count line matches the list: a pair is one entry, plus the single = 2.
  await expect(page.getByText(/^Solo Player$/)).toBeVisible();

  const vw = page.viewportSize()!.width;
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
  for (const loc of [heading, pair, page.getByText(/· 2 on waitlist/)]) {
    const box = (await loc.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(Math.round(box.x + box.width)).toBeLessThanOrEqual(vw);
  }
  // The long pair wraps onto several lines instead of scrolling sideways.
  expect((await pair.boundingBox())!.height, "long pair wraps").toBeGreaterThan(30);
  await ti.attach("public-waitlist", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
});
