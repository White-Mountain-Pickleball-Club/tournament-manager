import { test, expect, type Page } from "@playwright/test";

// A team offered a spot from the waitlist is shown once: with the bracket's
// teams, where the offer is resent or taken back, and not in the waitlist
// below. Supabase is mocked at the network layer; writes are captured.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const NAMES: Record<string, [string, string]> = {
  a: ["Andy", "Paid"], b: ["Beth", "Paid"], o: ["Olive", "Offered"], q: ["Quinn", "Offered"],
  h: ["Hal", "Half"], i: ["Ida", "Half"], w: ["Wes", "Waiting"],
};
const player = (id: string) => ({ id, first_name: NAMES[id][0], last_name: NAMES[id][1], email: `${id}@example.com`, phone: null });
const reg = (id: string, status: string, partnerReg: string | null) => ({
  id: `r-${id}`, event_id: "e-1", player_id: id, status, partner_status: partnerReg ? "confirmed" : "seeking",
  partner_registration_id: partnerReg, event_fee_cents: 0, waitlist_position: status === "waitlisted" ? 1 : null,
  registered_at: T0, seed: null, pool_index: null, players: player(id),
});
const OFFERED = "waitlisted_pending_payment";
const REGS = [
  reg("a", "paid", "r-b"), reg("b", "paid", "r-a"),
  reg("o", OFFERED, "r-q"), reg("q", OFFERED, "r-o"),
  reg("h", "paid", "r-i"), reg("i", OFFERED, "r-h"),
  reg("w", "waitlisted", null),
];
const MATCH = {
  id: "m-1", event_id: "e-1", stage: "round_robin", round: 1, position: 0, status: "pending",
  team_a_reg_id: "r-a", team_b_reg_id: "r-o", team_a_score: null, team_b_score: null, winner_reg_id: null, court: null,
};

type Call = { method: string; url: string; body: Record<string, unknown> };

async function open(page: Page, opts: { matches?: unknown[]; offerFails?: boolean | (() => boolean); noEmail?: boolean; paidSince?: string[]; hasPayment?: boolean; pairWaiting?: boolean; offerDelay?: number; waitlistDelay?: number; waitlistFails?: () => boolean; extraWaiting?: number; path?: string } = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  const t = { ...ORG, id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", status: "published" };
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const u = decodeURIComponent(req.url());
    if (req.method() !== "GET" && req.method() !== "HEAD" && !u.includes("/rpc/")) {
      calls.push({ method: req.method(), url: u, body: req.postDataJSON() });
      if (opts.hasPayment && req.method() === "DELETE" && u.includes("/event_registrations")) {
        return route.fulfill(json({ code: "23503", message: "violates foreign key constraint" }, 409));
      }
      if (u.includes("/matches")) return route.fulfill(json([{ id: "m-1" }]));
      // An update answers with the rows it changed.
      const ids = (u.match(/r-\w+/g) ?? []).filter((id) => !opts.paidSince?.includes(id));
      return route.fulfill(json(ids.map((id) => ({ id }))));
    }
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/rpc/is_event_full")) return route.fulfill(json(true));
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/tournaments")) return pick([t]);
    if (u.includes("/event_registrations")) {
      const byId = /[?&]id=in\.\(([^)]*)\)/.exec(u)?.[1].split(",");
      if (byId) return pick(REGS.filter((r) => byId.includes(r.id)));
      // The teams query asks for spot holders only; the waitlist asks for all.
      const all = /status=in\.\([^)]*\bwaitlisted\b(?!_)/.test(u);
      if (all && opts.waitlistDelay) await new Promise((r) => setTimeout(r, opts.waitlistDelay));
      if (all && opts.waitlistFails?.()) return route.fulfill(json({ message: "boom" }, 400));
      const more = Array.from({ length: opts.extraWaiting ?? 0 }, (_, n) => ({
        ...reg("w", "waitlisted", null), id: `r-x${n}`, player_id: `x${n}`, waitlist_position: n + 2,
        players: { ...player("w"), id: `x${n}`, first_name: "Extra", last_name: `Person${n}` },
      }));
      if (opts.pairWaiting) {
        more.push({ ...reg("w", "waitlisted", "r-z2"), id: "r-z1", player_id: "z1", waitlist_position: 5, players: { ...player("w"), first_name: "Zed" } });
        more.push({ ...reg("w", "waitlisted", "r-z1"), id: "r-z2", player_id: "z2", waitlist_position: 5, players: { ...player("w"), first_name: "Yan" } });
      }
      return pick(all ? [...REGS, ...more] : REGS.filter((r) => r.status !== "waitlisted"));
    }
    if (u.includes("/matches")) return pick(opts.matches ?? []);
    if (u.includes("/players")) return pick(Object.keys(NAMES).map(player));
    if (u.includes("/events")) {
      return pick([{
        id: "e-1", tournament_id: "t-1", name: "Social Doubles", format: "doubles", max_teams: 3,
        bracket_type: "round_robin", gender: "open", pool_count: 2, status: "draft", scheduled_start_at: null, tournaments: t,
      }]);
    }
    return pick([]);
  });
  await page.route("**/functions/v1/offer-waitlist-spot", async (route) => {
    if (route.request().method() === "OPTIONS") {
      return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    }
    calls.push({ method: "OFFER", url: route.request().url(), body: route.request().postDataJSON() });
    if (opts.offerDelay) await new Promise((r) => setTimeout(r, opts.offerDelay));
    return route.fulfill({
      ...((typeof opts.offerFails === "function" ? opts.offerFails() : opts.offerFails) ? json({ error: "not_on_waitlist" }, 409) : json(opts.noEmail ? { emailed: false, detail: "player has no email address" } : { emailed: true, email: "o@example.com" })),
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  await page.goto(`/admin/demo/tournaments/winter-open/${opts.path ?? "events/e-1?tab=teams"}`);
  return calls;
}

const row = (page: Page, name: string) => page.getByRole("row").filter({ hasText: name });

for (const width of [320, 390, 1280]) {
  test(`an offered team is with the teams and not in the waitlist, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page);
    await expect(page.getByRole("heading", { name: "Waitlist (1)" })).toBeVisible();
    await expect(row(page, "Olive Offered")).toContainText("Spot offered · unpaid");
    const waitlist = page.locator("#waitlist");
    await expect(waitlist).toContainText("Wes Waiting");
    await expect(waitlist).not.toContainText("Offered");
    await expect(waitlist).not.toContainText(/spots? offered/i);
    for (const name of ["Resend offer", "Take back offer"]) {
      const b = row(page, "Olive Offered").getByRole("button", { name });
      await b.scrollIntoViewIfNeeded();
      const box = (await b.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(Math.round(box.x + box.width), `${name} fits`).toBeLessThanOrEqual(width);
    }
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, "no sideways scroll").toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/offered-team-${width}.png`, fullPage: true });
  });
}

test("the offer is resent from the team's row", async ({ page }) => {
  const calls = await open(page);
  await row(page, "Olive Offered").getByRole("button", { name: "Resend offer" }).click();
  await expect(page.getByText("Offer resent to Olive Offered & Quinn Offered — emailed o@example.com.")).toBeInViewport();
  expect(calls.filter((c) => c.method === "OFFER").map((c) => c.body)).toEqual([{ registrationId: "r-o" }]);
});

test("a failed resend says so above the teams", async ({ page }) => {
  await open(page, { offerFails: true });
  await row(page, "Olive Offered").getByRole("button", { name: "Resend offer" }).click();
  await expect(page.getByRole("alert")).toBeInViewport();
  await expect(page.getByRole("alert")).toContainText("Couldn't resend the Social Doubles offer to Olive Offered & Quinn Offered. They no longer have a place");
});

test("taking an offer back puts the pair first in line", async ({ page }) => {
  const calls = await open(page);
  await row(page, "Olive Offered").getByRole("button", { name: "Take back offer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Take back offer" }).click();
  await expect(page.getByText(/Offer taken back/)).toBeInViewport();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent ?? "")).toMatch(/Offer taken back/);
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("DIV");
  const patches = calls.filter((c) => c.method === "PATCH" && c.url.includes("r-o") && c.url.includes("r-q"));
  expect(patches.some((c) => c.body.status === "waitlisted")).toBe(true);
  expect(patches.some((c) => c.body.waitlist_position === 1)).toBe(true);
});

test("a team with one offered player keeps its own actions beside the offer's", async ({ page }) => {
  const calls = await open(page);
  const half = row(page, "Hal Half");
  await expect(half).toContainText("Spot offered to Ida · unpaid");
  for (const name of ["Resend offer", "Take back offer", "Edit", "Remove"]) {
    await expect(half.getByRole("button", { name })).toBeVisible();
  }
  await half.getByRole("button", { name: "Resend offer" }).click();
  await expect(page.getByText(/Offer resent to Ida Half — emailed/)).toBeVisible();
  expect(calls.find((c) => c.method === "OFFER")?.body).toEqual({ registrationId: "r-i" });
});

test("once games exist the offer can still be resent", async ({ page }) => {
  await open(page, { matches: [MATCH] });
  const r = row(page, "Olive Offered").first();
  await expect(r.getByRole("button", { name: "Resend offer" })).toBeVisible();
  await expect(r.getByRole("button", { name: "Remove" })).toBeVisible();
  await expect(r.getByRole("button", { name: "Take back offer" })).toHaveCount(0);
  await expect(r).toContainText("Has games, so the offer can't be taken back. Remove deletes the team and its games.");
});

test("while the waitlist loads the row already has its buttons, waiting", async ({ page }) => {
  await open(page, { waitlistDelay: 1500 });
  const olive = row(page, "Olive Offered");
  await expect(olive.getByRole("button", { name: "Resend offer" })).toBeDisabled();
  await expect(olive.getByRole("button", { name: "Edit" })).toHaveCount(0);
  const before = (await olive.boundingBox())!.height;
  await expect(olive.getByRole("button", { name: "Resend offer" })).toBeEnabled();
  expect((await olive.boundingBox())!.height).toBe(before);
});

test("a failed waitlist load says the offers are missing, and can be retried", async ({ page }) => {
  let fail = true;
  await open(page, { waitlistFails: () => fail });
  await expect(page.getByText("Couldn't load partner invites or waitlist offers.")).toBeVisible();
  await expect(row(page, "Olive Offered").getByRole("button", { name: "Resend offer" })).toBeDisabled();
  fail = false;
  await page.getByRole("button", { name: "Try again" }).first().click();
  await expect(row(page, "Olive Offered").getByRole("button", { name: "Resend offer" })).toBeEnabled();
});

test("one offer at a time", async ({ page }) => {
  await open(page, { offerDelay: 1200 });
  await row(page, "Olive Offered").getByRole("button", { name: "Resend offer" }).click();
  await expect(row(page, "Olive Offered").getByRole("button", { name: "Working…" })).toBeDisabled();
  await expect(row(page, "Hal Half").getByRole("button", { name: "Resend offer" })).toBeDisabled();
  await expect(row(page, "Hal Half").getByRole("button", { name: "Resend offer" })).toBeEnabled();
});

test("a resend that fails after leaving the tab says whose, until the retry works", async ({ page }) => {
  let fail = true;
  await open(page, { offerDelay: 800, offerFails: () => fail });
  const resend = row(page, "Olive Offered").getByRole("button", { name: "Resend offer" });
  await resend.click();
  await page.getByRole("button", { name: "Games", exact: true }).click();
  const late = page.locator(".off-screen-notice");
  await expect(late).toBeInViewport();
  await expect(late).toContainText("Couldn't resend the Social Doubles offer to Olive Offered & Quinn Offered.");
  await expect(late).not.toContainText("not_on_waitlist");
  fail = false;
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await resend.click();
  await expect(late).toHaveCount(0);
  await expect(page.getByText(/^Offer resent to Olive/)).toBeVisible();
});

test("coming back mid-resend keeps the buttons waiting, so it goes out once", async ({ page }) => {
  const calls = await open(page, { offerDelay: 2500 });
  await row(page, "Olive Offered").getByRole("button", { name: "Resend offer" }).click();
  await page.getByRole("button", { name: "Games", exact: true }).click();
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await expect(row(page, "Olive Offered").getByRole("button", { name: "Working…" })).toBeDisabled();
  await expect(row(page, "Olive Offered").getByRole("button", { name: "Resend offer" })).toBeEnabled();
  await expect(page.getByText(/^Offer resent to Olive/)).toBeInViewport();
  expect(calls.filter((c) => c.method === "OFFER")).toHaveLength(1);
});

test("an offer that couldn't be emailed is said on whatever page is open", async ({ page }) => {
  await open(page, { offerDelay: 1000, noEmail: true, path: "waitlist" });
  await page.getByRole("button", { name: "Offer spot" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Offer anyway" }).click();
  await page.evaluate(() => {
    history.pushState({}, "", "/privacy");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.getByRole("alert")).toContainText("Spot reserved for Wes Waiting, but no email went out: there's no email address for them.");
  await expect(page.getByRole("alert")).toBeInViewport();
});

const takeBack = async (page: Page) => {
  await row(page, "Olive Offered").getByRole("button", { name: "Take back offer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Take back offer" }).click();
};

test("take back never claims it when they have paid since", async ({ page }) => {
  await open(page, { paidSince: ["r-o", "r-q"] });
  await takeBack(page);
  await expect(page.getByRole("alert")).toContainText("Nothing was changed. They may have just paid");
  await expect(page.getByText(/Offer taken back/)).toHaveCount(0);
});

test("take back says when one of the pair kept the spot", async ({ page }) => {
  await open(page, { paidSince: ["r-q"] });
  await takeBack(page);
  await expect(page.getByText(/Olive Offered is #1 .* again\. Quinn Offered kept the spot/)).toBeInViewport();
});

test("a removal the database skips is not called done", async ({ page }) => {
  await open(page, { paidSince: ["r-w"] });
  const wes = page.getByRole("listitem").filter({ hasText: "Wes Waiting" });
  await wes.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("alert").first()).toContainText("Couldn't remove Wes Waiting from the Social Doubles waitlist. Nothing was changed.");
});

test("removing half a waiting pair says who is still there", async ({ page }) => {
  await open(page, { pairWaiting: true, paidSince: ["r-z2"] });
  await page.getByRole("listitem").filter({ hasText: "Zed Waiting" }).getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText(/^Zed Waiting removed from the Social Doubles waitlist, but Yan Waiting wasn't\./).first()).toBeVisible();
});

test("removing a team with a payment withdraws it, then deletes its games", async ({ page }) => {
  const calls = await open(page, { matches: [MATCH], hasPayment: true });
  await row(page, "Hal Half").getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove team" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const wrote = calls.map((c) => [c.method, c.url.split("/").pop()!.split("?")[0], c.body?.status]);
  expect(wrote).toEqual([
    ["DELETE", "event_registrations", undefined],
    ["PATCH", "event_registrations", "withdrawn"],
    ["PATCH", "event_registrations", "cancelled"],
    ["DELETE", "matches", undefined],
  ]);
});

test("a refused team removal leaves the games and says so on screen", async ({ page }) => {
  const calls = await open(page, { matches: [MATCH], paidSince: ["r-h", "r-i"] });
  await row(page, "Hal Half").getByRole("button", { name: "Remove" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove team" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/Couldn't finish removing Hal Half.* Nothing was removed\./).last()).toBeInViewport();
  expect(calls.some((c) => c.url.includes("/matches"))).toBe(false);
});

test("when only one of a paid pair can be taken out, the games still go", async ({ page }) => {
  const calls = await open(page, { matches: [MATCH], hasPayment: true, paidSince: ["r-i"] });
  await row(page, "Hal Half").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("dialog")).toContainText("If anyone on the team has a payment on record, the whole team is marked withdrawn, and none of them can be added to this event again.");
  await page.getByRole("dialog").getByRole("button", { name: "Remove team" }).click();
  await expect(page.getByText(/One of the two players was taken out and the team's games were deleted, but the other is still here/).first()).toBeVisible();
  expect(calls.filter((c) => c.method === "DELETE" && c.url.includes("/matches"))).toHaveLength(1);
});

for (const path of ["waitlist", "events/e-1?tab=teams"]) {
  test(`an offer made far down the list says so on screen (${path})`, async ({ page }) => {
    await open(page, { extraWaiting: 12, path });
    const last = page.getByRole("listitem").filter({ hasText: "Extra Person11" });
    await last.getByRole("button", { name: "Offer spot" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Offer anyway" }).click();
    const said = page.locator(".off-screen-notice");
    await expect(said).toContainText("Spot offered to Extra Person11 — emailed o@example.com. Now with the Social Doubles teams.");
    await expect(said).toBeInViewport();
    await page.screenshot({ path: `test-results/offer-far-down-${path.slice(0, 6)}.png` });
    if (path === "waitlist") {
      await expect(page.getByRole("link", { name: "Social Doubles" })).toHaveAttribute("href", /events\/e-1\?tab=teams$/);
    }
  });
}
