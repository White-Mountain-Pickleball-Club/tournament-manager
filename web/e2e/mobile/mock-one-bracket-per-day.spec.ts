import { test, expect, type Page } from "@playwright/test";

// #1369 / #1372 phone check (D-0047): the wizard Events-step "One bracket per
// day" card and the Register page same-day conflict alert, both populated, at
// ~390px. Supabase is mocked at the network layer (same approach as
// mock-admin-all-tools).

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const TOURN = {
  id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", description: "Phone check.",
  status: "published", starts_at: "2027-01-10T14:00:00Z", ends_at: "2027-01-10T22:00:00Z",
  registration_opens_at: null, registration_closes_at: null, location_id: null, accepts_donations: false,
  one_bracket_per_day: true, pricing_pattern: "standard", created_at: T0, deleted_at: null,
};
const ev = (id: string, name: string, at: string) => ({
  id, tournament_id: "t-1", name, status: "registration_open", format: "singles", gender: "mixed",
  bracket_type: "round_robin", max_teams: 16, scheduled_start_at: at, event_fee_cents: 2500,
  created_at: T0, deleted_at: null,
});
const EVENTS = [
  ev("e-1", "Mixed Singles 3.5", "2027-01-10T14:00:00Z"),
  ev("e-2", "Open Singles 4.0", "2027-01-10T18:00:00Z"),
];
const ME = { id: "p-1", auth_user_id: "u-1", first_name: "Alex", last_name: "Rivera", email: "org@example.com", phone: null, gender: null, deleted_at: null };
const TIER = { id: "tier-1", tournament_id: "t-1", name: "Standard", sort_order: 0, first_event_fee_cents: 2500, additional_event_fee_cents: 2500, first_events_included: 1, starts_at: null, ends_at: null };

async function setup(page: Page) {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const u = req.url();
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (req.method() !== "GET" && req.method() !== "HEAD") return route.fulfill({ status: 204, body: "" });
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/tournament_pricing_tiers")) return pick([TIER]);
    if (u.includes("/tournaments")) return pick([TOURN]);
    if (u.includes("/players")) return pick([ME]);
    if (u.includes("/events")) return pick(EVENTS);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
}

const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

test("wizard Events step: One bracket per day card fits, checkbox tappable (phone)", async ({ page }) => {
  await setup(page);
  await page.goto("/admin/demo/tournaments/winter-open/wizard/events");
  const card = page.getByRole("heading", { name: "One bracket per day" });
  await card.scrollIntoViewIfNeeded();
  await expect(card).toBeVisible();
  const box = page.getByRole("checkbox", { name: /only one bracket per day/i });
  await expect(box).toBeInViewport();
  await expect(box).toBeChecked();
  const label = page.locator("label", { has: box });
  const b = (await label.boundingBox())!;
  expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  expect(b.height).toBeGreaterThanOrEqual(44);
  await noSideways(page);
});

test("register: same-day conflict alert shows, Confirm disabled, nothing clipped (phone)", async ({ page }) => {
  await setup(page);
  await page.goto("/t/demo/winter-open/register");
  const regs = page.getByRole("button", { name: /^\+ Register$/ });
  await expect(regs.first()).toBeVisible();
  await regs.first().click();
  await regs.first().click();
  const alert = page.getByRole("alert").filter({ hasText: "one bracket per day" });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("Mixed Singles 3.5");
  await expect(alert).toContainText("Open Singles 4.0");
  const ab = (await alert.boundingBox())!;
  expect(ab.x + ab.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  const confirm = page.getByRole("button", { name: /confirm/i }).last();
  await confirm.scrollIntoViewIfNeeded();
  await expect(confirm).toBeInViewport();
  await expect(confirm).toBeDisabled();
  const cb = (await confirm.boundingBox())!;
  expect(cb.x + cb.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  expect(cb.height).toBeGreaterThanOrEqual(44);
  await noSideways(page);
});
