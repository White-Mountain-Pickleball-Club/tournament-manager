import { test, expect, type Page } from "@playwright/test";

// Phone check for the tournament home (#1347): it opens on the stage the
// tournament is at, shows one filled button, fits 390px, and the All tools
// menu still reaches the last group. Same network mock as the waitlist spec.

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };

async function open(page: Page, tournament: object, eventStatus: string, query = "") {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const u = route.request().url();
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/tournaments")) {
      return pick([{
        id: "t-1", name: "Winter Open", slug: "winter-open", location_name: "Demo Courts", locations: null,
        starts_at: at(20), ends_at: at(21), registration_opens_at: at(-5), registration_closes_at: at(10),
        accepts_donations: true, ...tournament,
      }]);
    }
    if (u.includes("/events")) {
      return pick(["e-1", "e-2"].map((id) => ({
        id, name: `Mixed Doubles ${id}`, format: "doubles", gender: "mixed", bracket_type: "round_robin",
        status: eventStatus, max_teams: 8, scheduled_start_at: null,
      })));
    }
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  await page.goto(`/admin/demo/tournaments/winter-open${query}`);
  await expect(page.getByRole("tablist", { name: "Tournament stage" })).toBeVisible();
}

const CASES = [
  { stage: "Build", tournament: { status: "draft" }, event: "draft", main: "Review & publish" },
  { stage: "Sign-ups", tournament: { status: "published" }, event: "draft", main: "Attendees" },
  { stage: "Set up", tournament: { status: "closed" }, event: "draft", main: "Schedule" },
  { stage: "Run", tournament: { status: "closed" }, event: "active", main: "Court manager" },
  { stage: "Wrap up", tournament: { status: "completed" }, event: "verified", main: "Summary report" },
] as const;

for (const c of CASES) {
  test(`opens on ${c.stage} with ${c.main} as the one filled button`, async ({ page }) => {
    await open(page, c.tournament, c.event);
    await expect(page.getByRole("tab", { name: c.stage, selected: true })).toBeVisible();
    const filled = await page.locator(".admin-main").evaluate((main) =>
      [...main.querySelectorAll("a, button")]
        .filter((e) => e.getAttribute("role") !== "tab" && getComputedStyle(e).backgroundColor === "rgb(20, 24, 31)")
        .map((e) => e.textContent?.trim()),
    );
    expect(filled).toEqual([c.main]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
  });
}

test("a chosen stage survives reload, and All tools reaches the last tool", async ({ page }) => {
  await open(page, { status: "closed" }, "active");
  await page.getByRole("tab", { name: "Build" }).click();
  await page.reload();
  await expect(page.getByRole("tab", { name: "Build", selected: true })).toBeVisible();

  await page.getByRole("button", { name: "All tools" }).click();
  const menu = page.getByRole("navigation", { name: "Tournament tools" });
  await menu.getByRole("link", { name: "Summary report" }).scrollIntoViewIfNeeded();
  await expect(menu.getByRole("link", { name: "Summary report" })).toBeInViewport();
  expect(await menu.evaluate((n) => n.scrollWidth - n.clientWidth), "menu never scrolls sideways").toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
});

for (const { event, stage, line } of [
  { event: "active", stage: "run", line: "2 events: open" },
  { event: "on_hold", stage: "run", line: "2 events: resume or open" },
  { event: "complete", stage: "wrapup", line: "2 events: verify or open" },
  { event: "verified", stage: "wrapup", line: "2 events: open" },
  { event: "draft", stage: "setup", line: "2 events: open" },
  { event: "draft", stage: "build", line: "2 events: edit or open" },
]) {
  test(`the events line names only buttons the card shows: ${event} at ${stage}`, async ({ page }) => {
    await open(page, { status: "closed" }, event, `?stage=${stage}`);
    await expect(page.getByRole("link", { name: line, exact: true })).toBeVisible();
    const cards = page.locator("#events");
    for (const word of line.replace("2 events: ", "").split(" or ")) {
      await expect(cards.locator("a, button").filter({ hasText: new RegExp(`^${word}( →)?$`, "i"), visible: true })).toHaveCount(2);
    }
  });
}

// A save that takes a moment and then fails: the pressed button says so, and
// the reason lands on screen.
async function failSlowly(page: Page, table: string) {
  await page.route(`**/rest/v1/${table}**`, async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    await new Promise((done) => setTimeout(done, 700));
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Server said no" }) });
  });
}

for (const { status, label, busy } of [
  { status: "draft", label: "Publish", busy: "Publishing…" },
  { status: "published", label: "Close registration", busy: "Closing registration…" },
  { status: "closed", label: "Reopen registration", busy: "Reopening registration…" },
  { status: "closed", label: "Mark complete", busy: "Marking complete…" },
  { status: "completed", label: "Reopen", busy: "Reopening…" },
  { status: "cancelled", label: "Reactivate", busy: "Reactivating…" },
]) {
  test(`${label} on a ${status} tournament shows it is working, and why it failed`, async ({ page }) => {
    await open(page, { status }, status === "completed" ? "verified" : "draft");
    await failSlowly(page, "tournaments");
    if (status !== "cancelled") await page.getByRole("link", { name: /Change it/ }).click();
    await page.getByRole("button", { name: label, exact: true }).click();
    await expect(page.getByRole("button", { name: busy, exact: true })).toBeDisabled();
    await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: label, exact: true })).toBeEnabled();
  });
}

for (const { event, label, busy } of [
  { event: "active", label: "Pause", busy: "Pausing…" },
  { event: "active", label: "Mark complete", busy: "Marking complete…" },
  { event: "on_hold", label: "Resume", busy: "Resuming…" },
  { event: "complete", label: "Verify", busy: "Verifying…" },
  { event: "complete", label: "Reopen", busy: "Reopening…" },
  { event: "verified", label: "Unverify", busy: "Unverifying…" },
]) {
  test(`${label} on an event shows it is working, and why it failed`, async ({ page }) => {
    await open(page, { status: "closed" }, event, "?stage=run");
    await failSlowly(page, "events");
    if (!["Resume", "Verify"].includes(label)) await page.locator("#events").getByRole("button", { name: /^More:/ }).first().click();
    await page.locator("#events").getByRole("button", { name: label, exact: true }).first().click();
    await expect(page.getByRole("button", { name: busy, exact: true })).toBeDisabled();
    await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
  });
}

test("hints only point at controls that are on the page", async ({ page }) => {
  await open(page, { status: "draft" }, "draft", "?stage=signups");
  await expect(page.getByText("Publish the tournament first")).toBeVisible();
  await expect(page.getByText("Copy the public page link above")).toHaveCount(0);
  await page.getByRole("tab", { name: "Run" }).click();
  await expect(page.getByText("Nothing is live.", { exact: true })).toBeVisible();
  await expect(page.getByText("Start an event below")).toHaveCount(0);
});
