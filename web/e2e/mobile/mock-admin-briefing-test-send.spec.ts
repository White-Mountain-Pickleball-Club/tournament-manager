import { test, expect, type Page } from "@playwright/test";

// #1501 phone check: the Player briefing "Send test" control offers me / all
// admins / a typed address, validates the typed address, and only ever calls
// the briefing function in test mode (the mail sink is the mocked function).
// Supabase is mocked at the network layer.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", contact_email: null, created_at: T0, updated_at: T0, deleted_at: null };
const TOURN = { id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", status: "published" };

async function setup(page: Page, calls: Record<string, unknown>[]) {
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
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/tournaments")) return pick([TOURN]);
    return pick([]);
  });
  await page.route("**/functions/v1/send-tournament-briefing", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    if (body.mode === "preview") {
      return route.fulfill(json({ recipientCount: 3, missingEmail: 0, eventsMissingStart: [], subject: "s", html: "<p>hi</p>", sampleFor: "A B" }));
    }
    calls.push(body);
    return route.fulfill(json({ sentTo: "x@example.com", sentToAll: ["x@example.com"] }));
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
}

test("briefing: send test to me, all admins, or a typed address (phone)", async ({ page }) => {
  const calls: Record<string, unknown>[] = [];
  await setup(page, calls);
  await page.goto("/admin/demo/tournaments/winter-open/briefing");
  const sendTest = page.getByRole("button", { name: "Send test" });
  await expect(sendTest).toBeEnabled();

  await sendTest.click();
  await expect(page.getByRole("status").filter({ hasText: "No players were emailed" })).toBeVisible();
  expect(calls[0]).toMatchObject({ mode: "test", testTarget: "me" });

  await page.getByLabel(/^All admins/).check();
  await sendTest.click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1]).toMatchObject({ mode: "test", testTarget: "admins" });

  await page.getByLabel("Another email address").check();
  await expect(sendTest).toBeDisabled();
  await page.getByLabel("Test email address").fill("nope");
  await expect(page.getByText("Enter a valid email address.").last()).toBeVisible();
  await expect(sendTest).toBeDisabled();
  await page.getByLabel("Test email address").fill("qa@example.com");
  await sendTest.click();
  await expect.poll(() => calls.length).toBe(3);
  expect(calls[2]).toMatchObject({ mode: "test", testTarget: "address", testEmail: "qa@example.com" });

  // the real send still needs its own consent + confirmation
  await expect(page.getByRole("button", { name: /Send to 3 players/ })).toBeDisabled();
  const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(o).toBeLessThanOrEqual(1);
});
