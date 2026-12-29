import { test, expect, type Page } from "@playwright/test";

// The Teams tab says why a doubles row has no partner (#1425): who was invited,
// or that they are looking. Supabase is mocked at the network layer.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const LONG = "Wolfeschlegelsteinhausenbergerdorff";
const P: Record<string, [string, string]> = {
  a: ["Leslie", "Bateman"], b: ["Dana", "Unpaid"], c: ["Aaron", "Seeker"],
  d: ["Andy", "Full"], e: ["Charlie", "Full"], f: ["Olive", "Offered"], g: ["Megan", "Waiting"],
};
const player = (id: string) => ({ id, first_name: P[id][0], last_name: P[id][1], email: `${id}@example.com`, phone: null });
const reg = (id: string, status: string, partner: string, partnerReg: string | null = null) => ({
  id: `r-${id}`, event_id: "e-1", player_id: id, status, partner_status: partner,
  partner_registration_id: partnerReg, event_fee_cents: 0, waitlist_position: status === "waitlisted" ? 1 : null,
  registered_at: T0, seed: null, pool_index: null, players: player(id),
});
const REGS = [
  reg("a", "paid", "pending"), reg("b", "pending_payment", "pending"), reg("c", "paid", "seeking"),
  reg("d", "paid", "confirmed", "r-e"), reg("e", "paid", "confirmed", "r-d"),
  reg("f", "waitlisted_pending_payment", "pending"), reg("g", "waitlisted", "pending"),
];
const invite = (from: string, first: string, last: string, last_sent_at: string | null = null) => ({
  event_id: "e-1", last_sent_at, inviter_player_id: from, invitee_email: null, invitee: { first_name: first, last_name: last, email: null },
});
const INVITES = [
  invite("a", "Rob", "Bateman", T0), invite("b", "Bartholomew", LONG),
  invite("f", "Nora", "New"), invite("g", "Chris", "Brinzey"),
];

async function open(page: Page, opts: { invitesFail?: () => boolean; regsFail?: () => boolean; path?: string; delay?: () => number; format?: string; poolCount?: number } = {}) {
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  const t = { ...ORG, id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", status: "published" };
  await page.route("**/rest/v1/**", async (route) => {
    const u = decodeURIComponent(route.request().url());
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/rpc/is_event_full")) return route.fulfill(json(true));
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/tournaments")) return pick([t]);
    if (u.includes("/partner_invites")) {
      await new Promise((r) => setTimeout(r, opts.delay?.() ?? 0));
      return opts.invitesFail?.() ? route.fulfill(json({ message: "boom" }, 400)) : pick(INVITES);
    }
    if (u.includes("/event_registrations")) {
      // The teams query asks for spot holders only; the waitlist asks for all.
      const waitlistQuery = /status=in\.\([^)]*\bwaitlisted\b(?!_)/.test(u);
      if (waitlistQuery && opts.regsFail?.()) return route.fulfill(json({ message: "boom" }, 400));
      return pick(waitlistQuery ? REGS : REGS.filter((r) => r.status !== "waitlisted"));
    }
    if (u.includes("/players")) return pick(Object.keys(P).map(player));
    if (u.includes("/events")) {
      return pick([{
        id: "e-1", tournament_id: "t-1", name: "Social Doubles", format: opts.format ?? "doubles", max_teams: 7,
        bracket_type: "round_robin", gender: "open", pool_count: opts.poolCount ?? 1, status: "draft", scheduled_start_at: null, tournaments: t,
      }]);
    }
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  await page.goto(`/admin/demo/tournaments/winter-open/${opts.path ?? "events/e-1?tab=teams"}`);
}

const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

for (const width of [320, 390, 1280]) {
  test(`each partnerless row says why, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, { poolCount: 2 });
    await expect(row(page, "Leslie Bateman")).toContainText("Invited Rob Bateman · hasn't accepted yet");
    await expect(row(page, "Dana Unpaid")).toContainText(`Invite to Bartholomew ${LONG} goes out when Dana pays`);
    await expect(row(page, "Aaron Seeker")).toContainText("Looking for a partner");
    await expect(row(page, "Olive Offered")).toContainText("Invite to Nora New goes out when Olive pays");
    await expect(row(page, "Olive Offered")).toContainText("Spot offered");
    await expect(row(page, "Andy Full")).not.toContainText(/partner|Invite/);
    await expect(page.getByText("Invite to Chris Brinzey goes out when Megan pays")).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, "no sideways scroll").toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/team-partner-${width}.png`, fullPage: true });
  });
}

test("a failed invite lookup never reads as looking, and can be retried", async ({ page }) => {
  let fail = true;
  await open(page, { invitesFail: () => fail });
  await expect(page.getByText("Couldn't load partner invites.")).toBeVisible();
  await expect(row(page, "Leslie Bateman")).toContainText("Invited a partner · couldn't load who");
  await expect(row(page, "Aaron Seeker")).toContainText("Couldn't check for invites");
  await expect(page.getByText("Looking for a partner")).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(row(page, "Leslie Bateman")).toContainText("Invited Rob Bateman");
  await expect(page.getByText("Couldn't load partner invites.")).toHaveCount(0);
});

test("Try again shows it was pressed, and a second failure says so", async ({ page }) => {
  let delay = 0;
  await open(page, { invitesFail: () => true, delay: () => delay });
  const again = page.getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  delay = 1500;
  await again.click();
  await expect(page.getByRole("button", { name: "Trying again…" })).toHaveAttribute("aria-disabled", "true");
  await expect(again).toBeVisible();
});

test("a failed waitlist load is explained above the teams", async ({ page }) => {
  let fail = true;
  await open(page, { regsFail: () => fail });
  await expect(page.getByText("Couldn't load partner invites or waitlist offers.")).toBeVisible();
  await expect(page.getByText("Couldn't load the waitlist.")).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Try again" }).first().click();
  await expect(row(page, "Leslie Bateman")).toContainText("Invited Rob Bateman");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the Waitlist page explains a failed invite lookup too", async ({ page }) => {
  let fail = true;
  await open(page, { invitesFail: () => fail, path: "waitlist" });
  await expect(page.getByText("Couldn't load partner invites.")).toBeVisible();
  await page.screenshot({ path: "test-results/waitlist-invites-failed.png", fullPage: true });
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Invite to Chris Brinzey goes out when Megan pays")).toBeVisible();
  await expect(page.getByText("Couldn't load partner invites.")).toHaveCount(0);
});

test("singles rows say nothing about partners", async ({ page }) => {
  await open(page, { format: "singles" });
  await expect(row(page, "Aaron Seeker")).toBeVisible();
  await expect(page.getByText(/Looking for a partner|Invited|No partner/)).toHaveCount(0);
});
