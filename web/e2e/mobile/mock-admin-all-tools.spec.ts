import { reveal } from "./admin-stage-helpers";
import { test, expect, type Page } from "@playwright/test";

// (setup copied from the stage-home spec) #1347 phone check (D-0047): the tournament admin home shows one stage at a
// time. Populated state: a published tournament with one live event and one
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
  max_teams: 8, scheduled_start_at: null, event_fee_cents: 2500, created_at: T0, deleted_at: null,
});
const EVENTS = [ev("e-1", "Mixed Doubles 3.5", "draft"), ev("e-2", "Open Doubles 4.0", "active")];
const WITHDRAW = [{
  id: "w-1", player_id: "p-1", withdrawal_requested_at: T0, withdrawal_reason: "Injury", entitled_refund_cents: 1000,
  players: { first_name: "Alexandria", last_name: "Wolfeschlegelsteinhausenbergerdorff" }, events: { name: "Mixed Doubles 3.5", event_fee_cents: 2500, tournament_id: "t-1" },
}];

async function setup(page: Page, status = "published") {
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
    if (req.method() !== "GET" && !head) return route.fulfill({ status: 204, body: "" });
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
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

const base = "/admin/demo/tournaments/winter-open";

// #1348 phone check (D-0047): the All tools menu sits beside the back link on
// other tournament pages; the page you are on is marked and nothing scrolls sideways.
for (const [path, label] of [["checkin", "Check-in"], ["courts", "Court manager"]] as const) {
  test(`All tools on ${path}: opens, marks current page, no sideways scroll (phone)`, async ({ page }) => {
    await setup(page);
    await page.goto(`${base}/${path}`);
    const btn = page.getByRole("button", { name: /All tools/ });
    await expect(btn).toBeVisible();
    await expect(page.getByRole("link", { name: /Winter Open/ }).first()).toBeVisible();
    await btn.click();
    const all = page.getByRole("region", { name: "All tools" });
    await expect(all).toBeVisible();
    const current = all.locator('[aria-current="page"]');
    await expect(current).toHaveText(label);
    await expect(all.getByRole("link", { name: label, exact: true })).toHaveCount(0);
    await reveal(all, "Schedule");
    // status changes stay on the tournament home
    await expect(all.getByText("Cancel tournament")).toHaveCount(0);
    await expect(all.getByText("Close registration")).toHaveCount(0);
    const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(o).toBeLessThanOrEqual(1);
  });
}
