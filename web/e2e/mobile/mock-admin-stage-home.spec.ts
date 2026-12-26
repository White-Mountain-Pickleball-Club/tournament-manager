import { test, expect, type Page } from "@playwright/test";
import { reveal } from "./admin-stage-helpers";

// #1347 phone check (D-0047): the tournament admin home shows one stage at a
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

const URL_ = "/admin/demo/tournaments/winter-open";

async function noOverflow(page: Page, label: string) {
  const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(o, `${label}: no horizontal overflow`).toBeLessThanOrEqual(1);
}

test("stage home: live event opens Run, main tool first, targets >=44px (phone)", async ({ page }) => {
  await setup(page);
  await page.goto(URL_);
  const bar = page.locator("#stage-home");
  await expect(bar.getByRole("button", { name: /Stage: Run/ })).toBeVisible();
  await bar.getByRole("button", { name: /Stage:/ }).click();
  await expect(page.locator("#stage-picker").getByRole("button", { name: /Run/ })).toContainText("Now");
  await page.keyboard.press("Escape");
  await expect(bar.getByRole("link", { name: "Court manager" })).toBeVisible();
  await expect(page.locator("#stage-home .td-row > :first-child")).toContainText("Court manager");
  await expect(page.getByRole("region", { name: "Needs you" })).toBeVisible();
  await noOverflow(page, "stage home");
  // live event is listed first
  const names = await page.locator("h3").allTextContents();
  expect(names[0]).toContain("Open Doubles 4.0");
  const short = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("main button, main a, button, a"))
      .filter((e) => {
        const r = e.getBoundingClientRect();
        const inScope = !e.closest("header, nav, footer") && !e.closest("[data-feedback]");
        return inScope && r.width > 0 && r.height > 0 && r.top < 4000;
      })
      .map((e) => ({ t: (e.textContent || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) }))
      .filter((x) => x.h < 43.5),
  );
  expect(short, "no control under 44px high").toEqual([]);
});

test("stage choice persists in the URL; All tools and More menu work (phone)", async ({ page }) => {
  await setup(page);
  await page.goto(URL_);
  const bar = page.locator("#stage-home");
  await bar.getByRole("button", { name: /Stage:/ }).click();
  await page.locator("#stage-picker").getByRole("button", { name: /Build/ }).click();
  await expect(page).toHaveURL(/stage=build/);
  await page.reload();
  await expect(bar.getByRole("button", { name: /Stage: Build/ })).toBeVisible();
  await bar.getByRole("button", { name: /All tools/ }).click();
  const all = page.getByRole("region", { name: "All tools" });
  for (const l of ["Schedule", "Check-in", "Player briefing", "Summary report", "Offline field", "Court manager", "Coupons", "Donations", "Close registration", "Cancel tournament"])
    await reveal(all, l);
  await noOverflow(page, "all tools open");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /More/ }).first().click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  for (const l of ["Open event", "Edit", "Copy", "Delete"]) await expect(menu.getByRole("menuitem", { name: l })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await bar.getByRole("button", { name: /Stage:/ }).click();
  await page.locator("#stage-picker").getByRole("button", { name: /Set up/ }).click();
  await page.getByRole("button", { name: /Courts \(/ }).first().click();
  await noOverflow(page, "courts open");
});

test("default stage per status", async ({ page }) => {
  await setup(page, "draft");
  await page.goto(URL_);
  // draft + an active event in the mock still opens Run (live play wins)
  await expect(page.getByRole("button", { name: /Stage: Run/ })).toBeVisible();
});
