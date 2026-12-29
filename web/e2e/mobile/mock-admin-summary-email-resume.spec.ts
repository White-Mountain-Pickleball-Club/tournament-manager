import { test, expect, type Page } from "@playwright/test";

// #1461 phone checks: the summary email dialog carries on a send that stopped, names who
// was missed, and confirms inside the one dialog. Supabase is mocked at the network layer.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const TOURN = {
  id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", description: null,
  status: "completed", starts_at: "2027-01-10T14:00:00Z", ends_at: "2027-01-10T22:00:00Z", registration_closes_at: null,
  location_id: null, accepts_donations: false, created_at: T0, deleted_at: null,
};
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const PREVIEW = { mode: "preview", total: 40, missingEmail: 0, sample: ["a@x.com"], fromAddress: "Demo <d@x.com>" };

async function setup(page: Page, onFn: (body: Record<string, unknown>) => ReturnType<typeof json>) {
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const u = req.url();
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (req.method() !== "GET" && req.method() !== "HEAD") return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/tournaments")) return pick([TOURN]);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  await page.route("**/functions/v1/send-tournament-summary", (r) => r.fulfill(onFn(r.request().postDataJSON())));
}

const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const open = async (page: Page) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin/demo/tournaments/winter-open/summary");
  await page.getByRole("button", { name: "Email to attendees" }).click();
};

test("a stopped send offers to finish, and confirms inside the one dialog (phone)", async ({ page }) => {
  let sendBody: Record<string, unknown> | null = null;
  await setup(page, (b) => {
    if (b.mode === "preview") {
      return json({ ...PREVIEW, resume: b.broadcastId ? { broadcastId: b.broadcastId, subject: "Sent subject", message: "Sent message", sent: 25, pending: 15 } : null });
    }
    sendBody = b;
    return json({ mode: "send", total: 40, sent: 15, failed: 0, failedEmails: [], alreadySent: 40, remaining: 0, nextCursor: null, broadcastId: b.broadcastId });
  });
  await page.addInitScript(() => localStorage.setItem("summary-send:t-1", "11111111-1111-4111-8111-111111111111"));
  await open(page);
  const finish = page.getByRole("button", { name: "Finish sending — 15 left" });
  await expect(finish).toBeVisible();
  await expect(page.getByLabel("Subject")).toHaveValue("Sent subject");
  await expect(page.getByLabel("Subject")).toBeDisabled();
  await page.getByRole("checkbox").check();
  await finish.click();
  await expect(page.getByText("Send the summary?")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  expect(await noSideways(page)).toBe(true);
  const go = page.getByRole("button", { name: "Send now" });
  expect((await go.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await go.click();
  await expect(page.getByText(/on its way to 40 attendees/)).toBeVisible();
  expect(sendBody).toMatchObject({ mode: "send", broadcastId: "11111111-1111-4111-8111-111111111111" });
});

test("emails that fail are named, with a button to send to just them (phone)", async ({ page }) => {
  await setup(page, (b) => {
    if (b.mode === "preview") return json({ ...PREVIEW, resume: null });
    return json({ mode: "send", total: 40, sent: 38, failed: 2, failedEmails: ["bad1@x.com", "bad2@x.com"], alreadySent: 38, remaining: 0, nextCursor: null, broadcastId: b.broadcastId });
  });
  await open(page);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Send to 40 attendees" }).click();
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(page.getByText("2 emails were not delivered")).toBeVisible();
  await expect(page.getByText("bad1@x.com")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send to just the 2 missed" })).toBeVisible();
  expect(await noSideways(page)).toBe(true);
});
