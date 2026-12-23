import { test, expect, type Page } from "@playwright/test";

// #1378 phone check (D-0047): Schedule for staff, and a refused pin said on its event.
// Setup copied from the all-tools spec. Populated state: a published tournament with one live event and one
// draft event, a pending refund request and an open change request. Supabase
// is mocked at the network layer (same approach as mock-admin-waitlist).

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const TOURN = {
  id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", description: "A long description for the phone check.",
  status: "published", starts_at: "2027-01-10T14:00:00Z", ends_at: "2027-01-10T22:00:00Z", registration_closes_at: null,
  location_id: "l-1", accepts_donations: true, created_at: T0, deleted_at: null,
  locations: { name: "Main Gym", address: "1 Court St", court_count: 6 },
};
const ev = (id: string, name: string, status: string) => ({
  id, tournament_id: "t-1", name, status, format: "doubles", gender: "mixed", bracket_type: "round_robin",
  max_teams: 8, scheduled_start_at: "2027-01-10T14:00:00Z", scheduled_pinned: false, schedule_order: 1, pool_count: 1, play_each_team_times: 1, teams_advancing_to_playoff: 0, playoff_rounds: 0, points_to_win: 11, win_by: 2, medal_match_format: "single", event_fee_cents: 2500, created_at: T0, deleted_at: null,
});
const EVENTS = [ev("e-1", "Mixed Doubles 3.5", "draft"), ev("e-2", "Open Doubles 4.0", "active")];
const WITHDRAW = [{
  id: "w-1", player_id: "p-1", withdrawal_requested_at: T0, withdrawal_reason: "Injury", entitled_refund_cents: 1000,
  players: { first_name: "Alexandria", last_name: "Wolfeschlegelsteinhausenbergerdorff" }, events: { name: "Mixed Doubles 3.5", event_fee_cents: 2500, tournament_id: "t-1" },
}];

async function setup(page: Page, role = "staff", status = "published") {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const u = req.url();
    const accept = req.headers()["accept"] ?? "";
    const single = accept.includes("vnd.pgrst.object");
    const head = req.method() === "HEAD";
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (req.method() !== "GET" && !head) return route.fulfill(json([]));
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role }]);
    if (u.includes("/tournament_change_requests")) return route.fulfill({ status: 200, contentType: "application/json", headers: { "content-range": "0-0/2" }, body: head ? "" : "[]" });
    if (u.includes("withdrawal_requested_at")) return pick(WITHDRAW);
    if (u.includes("/tournaments")) return pick([{ ...TOURN, status }]);
    if (u.includes("/event_registrations")) return pick([]);
    if (u.includes("/event_courts")) return pick([]);
    if (u.includes("/events")) return pick(EVENTS);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
}


const url = "/admin/demo/tournaments/winter-open/schedule";

for (const width of [390, 1280]) {
  test(`staff see the schedule read-only with one line, no pin or move, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await setup(page, "staff");
    await page.goto(url);
    await expect(page.getByRole("heading", { name: "Schedule" })).toBeVisible();
    await expect(page.getByText("Owners and admins can change this.")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Lock schedule|Auto-schedule|Clear schedule/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Move .* (up|down)/ })).toHaveCount(0);
    await expect(page.locator('input[type="datetime-local"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Print schedule" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("a pin the database refuses is said on its event and the page stays (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "admin");
  await page.goto(url);
  await expect(page.getByText("Owners and admins can change this.")).toHaveCount(0);
  const pin = page.getByRole("button", { name: "📌" }).first();
  await pin.scrollIntoViewIfNeeded();
  await pin.click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't pin this event" }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Schedule" })).toBeVisible();
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
