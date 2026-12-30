import { test, expect, type Page } from "@playwright/test";

// #1510 phone check: the Player briefing page's preview-failure and
// send-failure states. Supabase is mocked at the network layer.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", contact_email: null, created_at: T0, updated_at: T0, deleted_at: null };
const TOURN = { id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", status: "published" };

async function setup(page: Page, fn: (mode: string, n: number) => { status: number; body: unknown }) {
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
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
  const counts: Record<string, number> = {};
  await page.route("**/functions/v1/send-tournament-briefing", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    counts[body.mode] = (counts[body.mode] ?? 0) + 1;
    const r = fn(body.mode, counts[body.mode]);
    return route.fulfill(json(r.body, r.status));
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
}

const OK_PREVIEW = { recipientCount: 3, missingEmail: 0, eventsMissingStart: [], subject: "s", html: "<p>hi</p>", sampleFor: "A B" };
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

test("briefing: failed preview shows a message and Try again recovers (phone)", async ({ page }) => {
  await setup(page, (mode, n) =>
    mode === "preview"
      ? n === 1 ? { status: 500, body: { error: "Preview service is down." } } : { status: 200, body: OK_PREVIEW }
      : { status: 200, body: {} });
  await page.goto("/admin/demo/tournaments/winter-open/briefing");
  const alert = page.getByRole("alert").filter({ hasText: "Couldn't build the preview" });
  await expect(alert).toBeVisible();
  await expect(page.getByText("Building the preview…")).toHaveCount(0);
  await noOverflow(page);
  await alert.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator('iframe[title="Email preview"]')).toBeVisible();
  await expect(alert).toHaveCount(0);
});

test("briefing: failed send is shown plainly and can be retried (phone)", async ({ page }) => {
  await setup(page, (mode, n) =>
    mode === "preview" ? { status: 200, body: OK_PREVIEW }
    : n === 1 ? { status: 500, body: { error: "Mail service is down." } }
    : { status: 200, body: { sent: 3 } });
  await page.goto("/admin/demo/tournaments/winter-open/briefing");
  await expect(page.locator('iframe[title="Email preview"]')).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Send to 3 players" }).click();
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Mail service is down" })).toBeVisible();
  await noOverflow(page);
  await page.getByRole("button", { name: "Try sending again" }).click();
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(page.getByRole("status").filter({ hasText: "on its way to 3 players" })).toBeVisible();
});

test("briefing: partial send failure un-ticks consent; Send explains why it is off (phone)", async ({ page }) => {
  await setup(page, (mode) =>
    mode === "preview" ? { status: 200, body: OK_PREVIEW }
    : mode === "test" ? { status: 500, body: { error: "Test mail failed." } }
    : { status: 200, body: { sent: 2, failed: 1, detail: "bounced" } });
  await page.goto("/admin/demo/tournaments/winter-open/briefing");
  await expect(page.locator('iframe[title="Email preview"]')).toBeVisible();
  await expect(page.getByText("Tick the box above to send.")).toBeVisible();
  await page.getByRole("button", { name: /Send me a test/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Test email failed" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send to 3 players" })).toBeDisabled();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Send to 3 players" }).click();
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "1 could not be reached" })).toBeVisible();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await expect(page.getByRole("button", { name: /Send to 3 players/ })).toBeDisabled();
});
