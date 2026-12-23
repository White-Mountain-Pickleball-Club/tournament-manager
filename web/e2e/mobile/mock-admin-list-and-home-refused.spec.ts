import { test, expect, type Page } from "@playwright/test";

// #1378 phone check (D-0047): tournaments list and tournament home, staff view and refused changes.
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
  max_teams: 8, scheduled_start_at: null, event_fee_cents: 2500, created_at: T0, deleted_at: null,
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
    // A refused change: the database answers 200 and changes no rows.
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



const base = "/admin/demo/tournaments/winter-open";
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const width of [390, 1280]) {
  test(`staff see no change controls on the tournaments list (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await setup(page, "staff");
    await page.goto("/admin/demo/tournaments");
    await expect(page.getByRole("link", { name: "Winter Open" })).toBeVisible();
    await expect(page.getByText("Owners and admins can change this.")).toBeVisible();
    for (const name of [/New tournament/, "Archive", "Delete"]) await expect(page.getByRole(name === "Archive" || name === "Delete" ? "button" : "link", { name })).toHaveCount(0);
    expect(await noSideways(page)).toBe(true);
  });

  test(`staff see no change controls on the tournament home (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await setup(page, "staff");
    await page.goto(`${base}?stage=signups`);
    await expect(page.getByRole("heading", { name: "Winter Open" })).toBeVisible();
    await expect(page.getByText("Owners and admins can change this.")).toBeVisible();
    await page.getByRole("button", { name: /All tools/ }).click();
    const menu = page.getByRole("region", { name: "All tools" });
    for (const gone of ["Edit details", "+ New event", "Edit all events", "Continue setup", "Close registration", "Cancel tournament", "Court manager", "Coupons"])
      await expect(menu.getByText(gone, { exact: true })).toHaveCount(0);
    for (const kept of ["Attendees", "Waitlist", "Import from PickleballBrackets", "Check-in", "Player briefing", "Offline field"])
      await expect(menu.getByText(kept, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /^(Edit all|Merge|\+ New event)$/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /More|Resume|Verify/ })).toHaveCount(0);
    expect(await noSideways(page)).toBe(true);
  });
}

test("owners keep every tool in All tools (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "owner");
  await page.goto(base);
  await page.getByRole("button", { name: /All tools/ }).click();
  const menu = page.getByRole("region", { name: "All tools" });
  for (const kept of ["Edit details", "+ New event", "Edit all events", "Close registration", "Cancel tournament", "Court manager", "Coupons", "Attendees", "Check-in", "Offline field"])
    await expect(menu.getByText(kept, { exact: true })).toBeVisible();
});

test("a refused archive says so on the row and the tournament stays (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "owner");
  await page.goto("/admin/demo/tournaments");
  const archive = page.getByRole("button", { name: "Archive" });
  expect((await archive.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await archive.click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't archive Winter Open" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Winter Open" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Archive" })).toBeEnabled();
});

test("a refused delete says so on the row and the tournament stays (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "owner");
  await page.goto("/admin/demo/tournaments");
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: /^Delete( anyway)?$/ }).last().click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't delete Winter Open" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Winter Open" })).toBeVisible();
});

test("a refused tournament status change shows its reason and the page stays (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "owner");
  await page.goto(`${base}?stage=signups`);
  await page.getByRole("button", { name: /All tools/ }).click();
  await page.getByRole("region", { name: "All tools" }).getByRole("button", { name: "Close registration" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't change the tournament's status" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Winter Open" })).toBeVisible();
  expect(await noSideways(page)).toBe(true);
});

test("a refused event delete says why on that event and the event stays (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "owner");
  await page.goto(`${base}?stage=build`);
  const card = page.locator("#event-e-1");
  await card.getByRole("button", { name: /More/ }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete event" }).click();
  await expect(card.getByRole("alert")).toContainText("Couldn't delete Mixed Doubles 3.5");
  await expect(page.getByRole("heading", { name: "Mixed Doubles 3.5" })).toBeVisible();
});

test("a failed refresh keeps the page and offers Try again (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "owner");
  await page.goto(base);
  await expect(page.getByRole("heading", { name: "Winter Open" })).toBeVisible();
  // The change goes through, then the reload that follows it fails.
  await page.route("**/rest/v1/tournaments*", (r) => (r.request().method() === "PATCH" ? r.fulfill({ status: 200, contentType: "application/json", body: '[{"id":"t-1"}]' }) : r.fallback()));
  await page.route("**/rest/v1/events*", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "boom" }) }));
  await page.getByRole("button", { name: /All tools/ }).click();
  await page.getByRole("region", { name: "All tools" }).getByRole("button", { name: "Close registration" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "boom" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Winter Open" })).toBeVisible();
  expect(await noSideways(page)).toBe(true);
});
