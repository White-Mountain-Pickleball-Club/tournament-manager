import { test, expect, type Page } from "@playwright/test";

// #1378 phone checks: coupons and contacts hide changes from staff, and say so when the
// database refuses a change (a PATCH that returns no rows). Supabase is mocked at the network layer.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const TOURN = {
  id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", description: null,
  status: "published", starts_at: "2027-01-10T14:00:00Z", ends_at: "2027-01-10T22:00:00Z", registration_closes_at: null,
  location_id: null, accepts_donations: false, created_at: T0, deleted_at: null,
};
const COUPONS = [
  { id: "c-1", tournament_id: "t-1", code: "SUMMER20", discount_type: "percent", discount_value: 20, max_uses: 50, uses_count: 3, starts_at: null, expires_at: null, active: true, created_at: T0, updated_at: T0, deleted_at: null },
];
const CONTACTS = [
  { id: "k-1", tournament_id: "t-1", name: "Alexandria Wolfeschlegelstein", role: "Director", phone: "555-0100", email: "director.with.a.long.address@example.com", is_public: true, receives_form_messages: true, sort_order: 0, created_at: T0, updated_at: T0, deleted_at: null },
  { id: "k-2", tournament_id: "t-1", name: "Sam Registrar", role: "Registration", phone: null, email: null, is_public: false, receives_form_messages: false, sort_order: 1, created_at: T0, updated_at: T0, deleted_at: null },
];

async function setup(page: Page, role: string) {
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
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    // A refusal: the database changes nothing and reports no error.
    if (req.method() === "PATCH" || req.method() === "DELETE") return route.fulfill(json([]));
    if (req.method() !== "GET" && req.method() !== "HEAD") return route.fulfill(json([]));
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role }]);
    if (u.includes("/tournament_contacts")) return pick(CONTACTS);
    if (u.includes("/coupons")) return pick(COUPONS);
    if (u.includes("/tournaments")) return pick([TOURN]);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
}

const base = "/admin/demo/tournaments/winter-open";
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

for (const [name, path, mark] of [["coupons", "coupons", "SUMMER20"], ["contacts", "contacts", "Sam Registrar"]] as const) {
  test(`staff see ${name} with no change controls and one line (phone)`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setup(page, "staff");
    await page.goto(`${base}/${path}`);
    await expect(page.getByText(mark)).toBeVisible();
    await expect(page.getByText("Owners and admins can change this.")).toBeVisible();
    await expect(page.getByRole("button", { name: /^(\+ |edit|remove|delete|deactivate|activate|move)/i })).toHaveCount(0);
    expect(await noSideways(page)).toBe(true);
  });
}

test("a refused coupon save, deactivate and delete each say why on the coupon (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "owner");
  await page.goto(`${base}/coupons`);
  await page.getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "was not deactivated" })).toBeVisible();
  await expect(page.getByText("SUMMER20").first()).toBeVisible();

  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was changed" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Edit coupon" })).toBeVisible();
  expect((await page.getByRole("button", { name: "Save", exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete coupon" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "was not deleted" })).toBeVisible();
  await expect(page.getByText("SUMMER20").first()).toBeVisible();
  expect(await noSideways(page)).toBe(true);
});

test("a refused contact save, remove and reorder each say why on the contact (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page, "owner");
  await page.goto(`${base}/contacts`);
  await page.getByRole("button", { name: "Move down" }).first().click();
  await expect(page.getByRole("alert").filter({ hasText: "was not moved" })).toBeVisible();

  await page.getByRole("button", { name: "Edit" }).first().click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was changed" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Remove" }).nth(1).click();
  await page.getByRole("button", { name: "Remove contact" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "was not removed" })).toBeVisible();
  await expect(page.getByText("Sam Registrar").first()).toBeVisible();
  expect(await noSideways(page)).toBe(true);
});
