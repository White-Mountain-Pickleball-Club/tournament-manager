import { test, expect, type Page } from "@playwright/test";

// #1393 phone check (D-0047): inside an org's admin a phone has exactly ONE
// menu button (beside the logo). It lists the org's pages (current marked),
// then the account links. Supabase is mocked at the network layer.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };

async function setup(page: Page, role = "owner", platformAdmin = false) {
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
    if (u.includes("/platform_admins")) return pick(platformAdmin ? [{ user_id: "u-1" }] : []);
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role, organization_id: "org-1" }]);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
}

for (const [w, h] of [[320, 568], [390, 664], [430, 932]]) {
  test(`org admin has one phone menu at ${w}x${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await setup(page);
    await page.goto("/admin/demo/tournaments");
    await expect(page.locator(".admin-mobile-orgname")).toHaveText("Demo Club");
    // Exactly one menu button; the old second bar and drawer are gone.
    await expect(page.getByRole("button", { name: /menu/i })).toHaveCount(1);
    const btn = page.getByRole("button", { name: "Open menu" });
    await btn.click();
    for (const label of ["Tournaments", "Venues", "Contacts", "Email", "Users and Roles", "Stripe Connect", "Your account", "Sign out"]) {
      await expect(page.locator("#site-menu").getByText(label, { exact: true })).toBeVisible();
    }
    await expect(page.locator("#site-menu").getByRole("link", { name: "Tournaments", exact: true })).toHaveAttribute("aria-current", "page");
    const noSideways = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(noSideways).toBe(true);
    for (const el of await page.locator("#site-menu a, #site-menu button").all()) {
      const box = await el.boundingBox();
      if (box && box.width > 0) expect(box.height).toBeGreaterThanOrEqual(43.5);
    }
    // Escape closes and returns focus to the button.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
    // Picking a page closes the menu.
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.locator("#site-menu").getByRole("link", { name: "Venues" }).click();
    await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
    await expect(page).toHaveURL(/\/locations/);
  });
}

test("staff do not see Users and Roles in the phone menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await setup(page, "staff");
  await page.goto("/admin/demo/tournaments");
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.locator("#site-menu").getByText("Stripe Connect", { exact: true })).toBeVisible();
  await expect(page.locator("#site-menu").getByText("Users and Roles", { exact: true })).toHaveCount(0);
});

test("768 wide keeps the sidebar and no phone org menu", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 900 });
  await setup(page);
  await page.goto("/admin/demo/tournaments");
  await expect(page.locator("aside.admin-sidebar")).toBeVisible();
  await expect(page.getByRole("button", { name: /menu/i })).toHaveCount(0);
});

test("platform admin can switch org from the phone menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await setup(page, "owner", true);
  await page.goto("/admin/demo/tournaments");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.locator("#site-menu").getByRole("button", { name: /Switch org/ }).click();
  await expect(page.locator("#site-menu").getByRole("link", { name: /Demo Club/ })).toBeVisible();
  await expect(page.locator("#site-menu").getByRole("link", { name: "+ Create organization" })).toBeVisible();
});

test("screenshots: phone menu closed and open", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  await page.goto("/admin/demo/tournaments");
  await expect(page.locator(".admin-mobile-orgname")).toBeVisible();
  if (process.env.SHOT_DIR) {
    await page.screenshot({ path: `${process.env.SHOT_DIR}/closed.png` });
    await page.getByRole("button", { name: "Open menu" }).click();
    await page.screenshot({ path: `${process.env.SHOT_DIR}/open.png` });
  }
});
