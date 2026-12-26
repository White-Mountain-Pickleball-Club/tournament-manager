import { test, expect, type Page } from "@playwright/test";

// Phone check (#1350): the court manager's "Simulate round" button is shown to
// platform admins only. Supabase is mocked at the network layer (no database).

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const TOURNAMENT = {
  id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open",
  deleted_at: null, locations: { court_count: 4 },
};

async function mock(page: Page, opts: { platformAdmin: boolean }) {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  const storageKey = `sb-${host.split(".")[0]}-auth-token`;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [storageKey, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const u = req.url();
    if (req.method() !== "GET" && req.method() !== "HEAD") return route.fulfill(json([]));
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/platform_admins")) return pick(opts.platformAdmin ? [{ user_id: "u-1" }] : []);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/tournaments")) return pick([TOURNAMENT]);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
}

const ROUTE = "/admin/demo/tournaments/winter-open/courts";

for (const admin of [false, true]) {
  test(`Simulate round is ${admin ? "shown to" : "hidden from"} ${admin ? "platform admins" : "organizers"}; no overflow at 390px`, async ({ page }) => {
    await mock(page, { platformAdmin: admin });
    await page.goto(ROUTE);
    await expect(page.getByRole("heading", { name: /court manager/i }).first()).toBeVisible();
    const btn = page.getByRole("button", { name: "Simulate round" });
    if (admin) await expect(btn).toBeVisible();
    else {
      await page.waitForLoadState("networkidle");
      await expect(btn).toHaveCount(0);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: `test-results/court-manager-${admin ? "admin" : "organizer"}-1280.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `test-results/court-manager-${admin ? "admin" : "organizer"}-390.png`, fullPage: true });
  });
}
