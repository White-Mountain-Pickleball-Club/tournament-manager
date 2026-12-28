import { test, expect, type Page } from "@playwright/test";

// Change requests can be marked done, undone and reopened (#1426). Supabase is
// mocked at the network layer; PATCHes change the mock rows.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const req = (id: string, first: string, last: string, status: string, note: string) => ({
  id, tournament_id: "t-1", player_id: `p-${id}`, event_registration_id: null, kind: "other", status,
  payload: { note }, organizer_resolution: null as string | null, resolved_by: null, resolved_at: null, created_at: T0, updated_at: T0,
  player: { first_name: first, last_name: last, email: `${first.toLowerCase()}@example.com` },
});

type Patch = Record<string, unknown>;
async function open(page: Page, opts: { patch?: "ok" | "none" | "taken"; delay?: number } = {}) {
  const rows = [
    req("1", "Marlo", "O'Donnell", "open", "Kate and I would like to switch to Social bracket!"),
    req("2", "Bartholomew", "Wolfeschlegelsteinhausenbergerdorff", "open", "Late arrival"),
    req("3", "Ann", "Closed", "approved", "Done already"),
    req("4", "Cal", "Celled", "cancelled", "Never mind"),
  ];
  const patches: Patch[] = [];
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  const t = { ...ORG, id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", status: "published" };
  await page.route("**/rest/v1/**", async (route) => {
    const u = new URL(route.request().url());
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (r: unknown[]) => route.fulfill(json(single ? (r[0] ?? null) : r));
    const table = u.pathname.split("/").pop();
    if (table === "organizations") return pick([ORG]);
    if (table === "organization_members") return pick([{ role: "owner" }]);
    if (table === "tournaments") return pick([t]);
    if (table === "tournament_change_requests") {
      if (route.request().method() === "PATCH") {
        await new Promise((r) => setTimeout(r, opts.delay ?? 0));
        if (opts.patch === "none") return pick([]);
        if (opts.patch === "taken") {
          Object.assign(rows[0], { status: "denied", organizer_resolution: "Too late" });
          return pick([]);
        }
        const body = route.request().postDataJSON() as Patch;
        patches.push(body);
        const row = rows.find((r) => `eq.${r.id}` === u.searchParams.get("id"))!;
        Object.assign(row, body);
        const saved = { ...row, player: undefined };
        return pick([saved]);
      }
      const id = u.searchParams.get("id");
      return pick(id ? rows.filter((r) => `eq.${r.id}` === id) : rows);
    }
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  await page.goto("/admin/demo/tournaments/winter-open/change-requests");
  return patches;
}

for (const width of [320, 390, 1280]) {
  test(`mark as done, then undo, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const patches = await open(page);
    await expect(page.getByText("Marlo O'Donnell")).toBeVisible();
    await page.screenshot({ path: `test-results/change-requests-${width}.png`, fullPage: true });
    const done = page.getByRole("button", { name: "Mark as done" });
    await expect(done).toHaveCount(2);
    expect((await done.first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await done.first().click();
    const strip = page.getByRole("status").filter({ hasText: "Marked Marlo O'Donnell's request as done." });
    await expect(strip).toBeVisible();
    await expect(strip).toBeFocused();
    expect(patches[0]).toMatchObject({ status: "approved", resolved_by: "u-1" });
    expect(patches[0]).not.toHaveProperty("organizer_resolution");
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, "no sideways scroll").toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/change-requests-done-${width}.png`, fullPage: true });
    await strip.getByRole("button", { name: "Undo" }).click();
    await expect(done).toHaveCount(2);
    await expect(done.first()).toBeFocused();
    expect(patches[1]).toMatchObject({ status: "open", resolved_by: null, resolved_at: null });
  });
}

test("closed requests can be reopened from All, cancelled ones can't", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /^All \(/ }).click();
  await expect(page.getByText("Done", { exact: true })).toBeVisible();
  const reopen = page.getByRole("button", { name: "Reopen" });
  await expect(reopen).toHaveCount(1);
  await reopen.click();
  await expect(page.getByRole("button", { name: "Mark as done" })).toHaveCount(3);
});

test("a note is saved with the request", async ({ page }) => {
  const patches = await open(page);
  await page.getByRole("button", { name: "Respond" }).first().click();
  await page.getByLabel("Note (optional)").fill("Moved them to Social");
  await expect(page.getByText("The player isn't emailed.")).toBeVisible();
  await page.screenshot({ path: "test-results/change-requests-respond.png", fullPage: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Marked Marlo O'Donnell's request as done.")).toBeVisible();
  expect(patches[0]).toMatchObject({ status: "approved", organizer_resolution: "Moved them to Social" });
});

test("closing one request keeps the note being typed on another", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Respond" }).nth(1).click();
  await page.getByLabel("Note (optional)").fill("Will be 20 min late");
  await page.getByRole("button", { name: "Mark as done" }).first().click();
  await expect(page.getByText("Marked Marlo O'Donnell's request as done.")).toBeVisible();
  await expect(page.getByLabel("Note (optional)")).toHaveValue("Will be 20 min late");
});

test("two requests can be saved at once, then none are left open", async ({ page }) => {
  const patches = await open(page, { delay: 800 });
  await page.getByRole("button", { name: "Mark as done" }).first().click();
  await expect(page.getByRole("button", { name: "Saving…" })).toBeDisabled();
  await page.getByRole("button", { name: "Mark as done" }).click();
  await expect(page.getByText(/^Marked .* request as done\.$/)).toHaveCount(2);
  expect(patches).toHaveLength(2);
  await expect(page.getByText("No open requests.")).toBeVisible();
});

test("a save that changed nothing says so", async ({ page }) => {
  await open(page, { patch: "none" });
  await page.getByRole("button", { name: "Mark as done" }).first().click();
  await expect(page.getByRole("alert")).toHaveText("Couldn't mark this as done. It's still open. Try again.");
  await expect(page.getByRole("button", { name: "Mark as done" })).toHaveCount(2);
});

test("a request someone else closed first keeps their decision", async ({ page }) => {
  await open(page, { patch: "taken" });
  await page.getByRole("button", { name: "Mark as done" }).first().click();
  await expect(page.getByRole("alert")).toHaveText("Someone else already changed this request, so yours wasn't saved.");
  await expect(page.getByText("Too late")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/change-requests-taken.png", fullPage: true });
});

test("two saves that both fail each say so", async ({ page }) => {
  await open(page, { patch: "none", delay: 300 });
  await page.getByRole("button", { name: "Mark as done" }).first().click();
  await page.getByRole("button", { name: "Mark as done" }).click();
  await expect(page.getByRole("alert")).toHaveCount(2);
});

test("switching to All during a save shows the card, not the Undo line", async ({ page }) => {
  await open(page, { delay: 800 });
  await page.getByRole("button", { name: "Mark as done" }).first().click();
  await page.getByRole("button", { name: /^All \(/ }).click();
  await expect(page.getByRole("button", { name: "Reopen" })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
});
