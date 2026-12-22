import { test, expect, type Page } from "@playwright/test";

// Phone check for the tournament home (#1347): it opens on the stage the
// tournament is at, shows one filled button, fits 390px, and the All tools
// menu still reaches the last group. Same network mock as the waitlist spec.

const DAY = 86_400_000;
const at = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", stripe_account_status: "not_connected", stripe_account_id: null, created_at: T0, updated_at: T0, deleted_at: null };

const mockEvent = (id: string, status: string) => ({
  id, name: `Mixed Doubles 3.5 and over ${id}`, format: "doubles", gender: "mixed", bracket_type: "round_robin",
  status, max_teams: 8, scheduled_start_at: null,
  created_at: T0, pool_count: 1, play_each_team_times: 1, points_to_win: 11, win_by: 2,
  teams_advancing_to_playoff: 4, playoff_rounds: 1, medal_match_format: "single",
});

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
    if (route.request().method() !== "GET") return route.fulfill({ status: 204 });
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
      return pick(["e-1", "e-2"].map((id) => mockEvent(id, eventStatus)));
    }
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  await page.goto(`/admin/demo/tournaments/winter-open${query}`);
  await expect(page.getByRole("tablist", { name: "Tournament stage" })).toBeVisible();
}

// Saved rows with long text, so a list is measured as it really looks.
const LONG_EMAIL = "tournament.registration.desk@whitemountain.example.org";
const couponStart = at(-5);
async function savedRows(page: Page, count = 2, orders?: number[]) {
  const contact = (id: string, sort_order: number) => ({
    id, sort_order, tournament_id: "t-1", name: `Tournament Director ${sort_order + 1}`, role: "Registration and on-site contact",
    phone: "(555) 123-4567", email: LONG_EMAIL, is_public: false, receives_form_messages: true,
  });
  const coupon = (id: string, code: string) => ({
    id, code, tournament_id: "t-1", discount_type: "percent", discount_value: 20, max_uses: 50, uses_count: 3,
    starts_at: couponStart, expires_at: at(10), active: true,
  });
  const rows: Record<string, unknown[]> = {
    tournament_contacts: Array.from({ length: count }, (_, i) => ({ ...contact(`c-${i + 1}`, orders?.[i] ?? i), name: `Tournament Director ${i + 1}` })),
    coupons: [coupon("k-1", "EARLYBIRDREGISTRATIONDISCOUNT2026"), coupon("k-2", "CLUB20"), ...Array.from({ length: Math.max(0, count - 2) }, (_, i) => coupon(`k-${i + 3}`, `EXTRA${i + 3}`))],
  };
  for (const [table, list] of Object.entries(rows)) {
    await page.route(`**/rest/v1/${table}**`, (route) =>
      route.request().method() === "GET" || route.request().method() === "HEAD"
        ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(list) })
        : route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Server said no" }) }),
    );
  }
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

// A save that works: later reads return the new status.
async function saveSticks(page: Page, start = "closed") {
  let status = start;
  await page.route("**/rest/v1/tournaments**", async (route) => {
    if (route.request().method() === "PATCH") {
      status = route.request().postDataJSON().status;
      return route.fulfill({ status: 204 });
    }
    const row = {
      id: "t-1", name: "Winter Open", slug: "winter-open", status, locations: null, location_name: "Demo Courts",
      starts_at: at(20), ends_at: at(21), registration_opens_at: at(-5), registration_closes_at: at(10),
    };
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(single ? row : [row]) });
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
    await open(page, { status }, status === "completed" ? "active" : "draft");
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

// After a save the page may switch stage; what changed has to stay on screen.
test("Mark complete switches stage and keeps the status in view", async ({ page }) => {
  await open(page, { status: "closed" }, "active");
  await saveSticks(page);
  await page.getByRole("link", { name: /Change it/ }).click();
  await page.locator("#tournament-status").getByRole("button", { name: "Mark complete" }).click();
  await expect(page.getByRole("tab", { name: "Wrap up", selected: true })).toHaveCount(1);
  await expect(page.getByText("Completed. 2 events aren't marked finished.")).toBeInViewport({ ratio: 1 });
});

for (const drag of [0, 100, 1500]) test(`a cancelled tournament's refund result lands on screen after a ${drag}px scroll`, async ({ page }) => {
  await open(page, { status: "published" }, "draft");
  await page.route("**/functions/v1/cancel-tournament", async (r) => {
    if (r.request().method() === "POST") await new Promise((done) => setTimeout(done, 1000));
    await r.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      body: JSON.stringify({ players_refunded: 3, total_refunded_cents: 6000, failures: [{ error: "x" }] }),
    });
  });
  await page.route("**/rest/v1/tournaments**", async (route) => {
    const res = { id: "t-1", name: "Winter Open", slug: "winter-open", status: "cancelled", starts_at: at(20), ends_at: at(21), locations: null };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([res]) });
  });
  await page.getByRole("button", { name: "Cancel tournament" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("Weather");
  await dialog.getByRole("button", { name: /cancel tournament|refund/i }).last().click();
  await page.mouse.move(180, 60);
  if (drag) await page.mouse.wheel(0, drag);
  await expect(page.getByText("1 refund failed.")).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Retry failed refunds" })).toBeInViewport({ ratio: 1 });
  await page.getByRole("link", { name: /Change it/ }).click();
  await expect(page.getByRole("button", { name: "Reactivate" })).toBeInViewport({ ratio: 1 });
});

test("a saved status shows even when the refresh after it fails", async ({ page }) => {
  await open(page, { status: "draft" }, "draft");
  await page.route("**/rest/v1/tournaments**", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 204 })
      : route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Offline" }) }),
  );
  await page.getByRole("link", { name: /Change it/ }).click();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Saved, but this page couldn't refresh.")).toBeInViewport({ ratio: 1 });
  await expect(page.getByText(/^Published\. Players can see it/)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toHaveCount(0);
  await page.unroute("**/rest/v1/tournaments**");
  await saveSticks(page, "published");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Saved, but this page couldn't refresh.")).toHaveCount(0);
});

test("a status change that would be undone is explained, not offered", async ({ page }) => {
  await open(page, { status: "closed", registration_closes_at: at(-1) }, "draft");
  await expect(page.getByRole("button", { name: "Reopen registration" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Move the deadline" })).toHaveAttribute("href", /\/wizard\/basics#registration-closes$/);
  await open(page, { status: "completed" }, "verified");
  await expect(page.getByText("unverify an event, then reopen it")).toBeVisible();
  await expect(page.locator("#tournament-status").getByRole("button")).toHaveCount(0);
});

// Build's and Set up's main buttons open these, so they have to fit a phone
// with every form and fold-out open.
for (const path of [
  "wizard/basics", "wizard/events", "wizard/pricing", "wizard/coupons", "wizard/contacts", "wizard/cancellation",
  "wizard/sponsors", "wizard/content", "wizard/faqs", "wizard/payment", "wizard/review", "coupons", "contacts", "schedule",
]) {
  test(`${path} fits a phone with everything open`, async ({ page }) => {
    const locations = { name: "Demo Courts", address: null, court_count: 4 };
    await open(page, { status: "draft", locations }, "draft");
    await savedRows(page);
    for (const width of [390, 360, 820]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/admin/demo/tournaments/winter-open/${path}`);
      const main = page.locator(".admin-main");
      await expect(main.locator(".tm-taps").first()).toBeVisible();
      for (const opener of [/^\+ (New|Add)/, /^Details & setup/]) {
        const button = main.getByRole("button", { name: opener }).first();
        if (await button.count()) await button.click();
      }
      await main.locator("summary").evaluateAll((all) => all.forEach((s) => ((s.parentElement as HTMLDetailsElement).open = true)));
      const problems = await main.evaluate((root) => {
        const found: string[] = [];
        const name = (e: Element) => `${e.tagName} ${e.textContent?.trim().slice(0, 30)}`;
        for (const e of root.querySelectorAll<HTMLElement>("*")) {
          const box = e.getBoundingClientRect();
          if (box.width && box.right > window.innerWidth + 1) found.push(`cut off: ${name(e)}`);
          // Text can spill out of a box that itself fits.
          for (const node of e.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim() || !box.width) continue;
            let block: HTMLElement = e;
            while (getComputedStyle(block).display === "inline" && block.parentElement) block = block.parentElement;
            const range = document.createRange();
            range.selectNodeContents(node);
            if (e.tagName !== "OPTION" && range.getBoundingClientRect().right > block.getBoundingClientRect().right + 1) {
              found.push(`text spills: ${name(e)}`);
            }
            // A button that is too narrow breaks inside a word.
            if (!e.closest("button")) continue;
            for (const word of node.textContent.matchAll(/\S+/g)) {
              range.setStart(node, word.index);
              range.setEnd(node, word.index + word[0].length);
              if (new Set([...range.getClientRects()].map((c) => Math.round(c.top))).size > 1) found.push(`broken word: ${word[0]}`);
            }
          }
        }
        for (const e of root.querySelectorAll<HTMLElement>("button, a, select, summary, input")) {
          const tick = e instanceof HTMLInputElement && ["checkbox", "radio"].includes(e.type);
          const target = tick ? (e.closest("label") ?? e) : e;
          const box = target.getBoundingClientRect();
          if (e.tagName === "BUTTON" && box.width && box.width < 43.5) found.push(`${Math.round(box.width)}px wide: ${name(target)}`);
          if (box.height && box.height < 43.5) found.push(`${Math.round(box.height)}px tall: ${name(target)}`);
        }
        return found;
      });
      expect(problems, `at ${width}px`).toEqual([]);
    }
  });
}

// Every save on the two lists, refused: the reason has to be on screen.
for (const { path, act } of [
  { path: "coupons", act: ["+ New coupon", "Create coupon"] },
  { path: "coupons", act: ["Edit", "Save"] },
  { path: "coupons", act: ["Deactivate"] },
  { path: "coupons", act: ["Delete", "Delete coupon"] },
  { path: "contacts", act: ["+ Add contact", "Save contact"] },
  { path: "contacts", act: ["Edit", "Save"] },
  { path: "contacts", act: ["Move down"] },
  { path: "contacts", act: ["Remove", "Remove contact"] },
]) {
  test(`${path}: a refused ${act.join(", then ")} says why on screen`, async ({ page }) => {
    await open(page, { status: "draft" }, "draft");
    await savedRows(page);
    await page.goto(`/admin/demo/tournaments/winter-open/${path}`);
    await page.getByRole("button", { name: act[0], exact: true }).first().click();
    if (act[0].startsWith("+")) {
      await page.getByLabel(path === "coupons" ? "Code *" : "Name *").fill("TEST");
      if (path === "coupons") await page.getByLabel("% off *").fill("20");
    }
    if (act[1]) {
      const button = page.getByRole("button", { name: act[1], exact: true });
      await button.evaluate((b) => b.scrollIntoView({ block: "center" }));
      await button.click();
    }
    await expect(page.getByRole("alert").filter({ hasText: "Server said no" })).toBeInViewport({ ratio: 1 });
  });
}

test("a row's error goes away once the coupon is edited", async ({ page }) => {
  await open(page, { status: "draft" }, "draft");
  await savedRows(page);
  await page.goto("/admin/demo/tournaments/winter-open/coupons");
  await page.getByRole("button", { name: "Deactivate" }).first().click();
  await expect(page.getByText(/Couldn't deactivate/)).toBeVisible();
  await page.getByRole("button", { name: "Edit" }).first().click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/Couldn't deactivate/)).toHaveCount(0);
});

test("a refused move says why on a short screen, from any row", async ({ page }) => {
  await open(page, { status: "draft" }, "draft");
  await savedRows(page, 5);
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/admin/demo/tournaments/winter-open/contacts");
  for (let row = 0; row < 4; row++) {
    const button = page.getByRole("button", { name: "Move down" }).nth(row);
    await button.evaluate((b) => b.scrollIntoView({ block: "end" }));
    await button.click();
    await expect(page.getByRole("alert").filter({ hasText: `Couldn't move Tournament Director ${row + 1}.` })).toBeInViewport({ ratio: 1 });
  }
});

// A lost connection is retried for several seconds before it is reported.
const GIVES_UP = 15_000;

// Saved, but the refresh after it fails: say so, and show the saved change.
for (const { path, act, shows, hides } of [
  { path: "coupons", act: ["+ New coupon", "Create coupon"], shows: "ZEBRA9" },
  { path: "coupons", act: ["Edit", "Save"], shows: "ZEBRA9", hides: "EARLYBIRDREGISTRATIONDISCOUNT2026" },
  { path: "coupons", act: ["Deactivate"], shows: "Inactive" },
  { path: "coupons", act: ["Delete", "Delete coupon"], shows: "CLUB20", hides: "EARLYBIRDREGISTRATIONDISCOUNT2026" },
  { path: "contacts", act: ["+ Add contact", "Save contact"], shows: "ZEBRA9" },
  { path: "contacts", act: ["Edit", "Save"], shows: "ZEBRA9" },
  { path: "contacts", act: ["Move down"], shows: "Tournament Director 1" },
  { path: "contacts", act: ["Remove", "Remove contact"], shows: "Tournament Director 2", hides: "Tournament Director 1" },
]) {
  test(`${path}: ${act.join(", then ")} shows as saved when the refresh fails`, async ({ page }) => {
    await open(page, { status: "draft" }, "draft");
    await savedRows(page, 5);
    await page.goto(`/admin/demo/tournaments/winter-open/${path}`);
    const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
    await expect(button(act[0])).toBeVisible();
    await page.route(`**/rest/v1/${path === "coupons" ? "coupons" : "tournament_contacts"}**`, (route) =>
      route.request().method() === "GET" ? route.abort() : route.fulfill({ status: 204 }),
    );
    await button(act[0]).click();
    if (shows === "ZEBRA9") await page.getByLabel(path === "coupons" ? "Code *" : "Name *").fill(shows);
    if (act[0] === "+ New coupon") await page.getByLabel("% off *").fill("20");
    if (act[1]) await button(act[1]).click();
    const note = page.getByRole("alert").filter({ hasText: "Saved, but this list couldn't refresh. Check your connection." });
    await expect(note).toBeInViewport({ ratio: 1, timeout: GIVES_UP });
    await expect(button("Try again")).toBeVisible();
    await expect(page.getByText(shows, { exact: true })).toBeVisible();
    if (hides) await expect(page.getByText(hides, { exact: true })).toHaveCount(0);
    if (act[0] === "Move down") {
      await expect(page.getByText(/^Tournament Director \d$/)).toHaveText([2, 1, 3, 4, 5].map((n) => `Tournament Director ${n}`));
    }
  });
}

test("offline, a refused move keeps its reason in view", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, { status: "draft" }, "draft");
  await savedRows(page, 5);
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto("/admin/demo/tournaments/winter-open/contacts");
  await expect(page.getByRole("button", { name: "Move down" }).first()).toBeVisible();
  await page.route("**/rest/v1/**", (route) => route.abort());
  for (let row = 0; row < 4; row++) {
    await page.getByRole("button", { name: "Move down" }).nth(row).click();
    // Each row keeps its own reason.
    const alert = page.getByRole("alert").filter({ hasText: `Couldn't move Tournament Director ${row + 1}.` });
    await expect(alert).toContainText("Check your connection.");
    await expect(alert).toBeInViewport({ ratio: 1 });
    await expect(alert).toContainText("The order shown may be out of date.", { timeout: GIVES_UP });
    await expect(alert).toHaveCount(1);
    await expect(alert).toBeInViewport({ ratio: 1 });
  }
});

for (const path of ["coupons", "contacts"]) {
  test(`${path}: a failed first load never says there are none`, async ({ page }) => {
    await open(page, { status: "draft" }, "draft");
    await page.route(`**/rest/v1/${path === "coupons" ? "coupons" : "tournament_contacts"}**`, (route) => route.abort());
    await page.goto(`/admin/demo/tournaments/winter-open/${path}`);
    await expect(page.getByRole("alert")).toHaveText(`Couldn't load your ${path}. Check your connection.`, { timeout: GIVES_UP });
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(page.getByText(/^No (coupons|contacts)/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^\+/ })).toHaveCount(0);
  });
}

// Two things in a row on a bad connection. The first one's refresh gives up
// seconds later, by when the organizer is on the second.
const saysSaved = /^Saved, but this (list|page) couldn't refresh/;
for (const { path, first, second } of [
  { path: "coupons", first: "Deactivate", second: "Deactivate" },
  { path: "coupons", first: "Deactivate", second: "Edit" },
  { path: "contacts", first: "Move down", second: "Move up" },
  { path: "contacts", first: "Move down", second: "Edit" },
]) {
  test(`${path}: ${first}, then ${second}: the late refresh failure moves nothing`, async ({ page }) => {
    await open(page, { status: "draft" }, "draft");
    await savedRows(page, 6);
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto(`/admin/demo/tournaments/winter-open/${path}`);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await expect(button(first).first()).toBeVisible();
    let online = true;
    await page.route(`**/rest/v1/${path === "coupons" ? "coupons" : "tournament_contacts"}**`, (route) =>
      route.request().method() === "GET" || !online ? route.abort() : route.fulfill({ status: 204 }),
    );
    await button(first).first().click();
    // The save has landed once the row shows it.
    await expect(path === "coupons" ? page.getByText("Inactive", { exact: true }) : page.getByText(/^Tournament Director \d$/).first()).toHaveText(
      path === "coupons" ? "Inactive" : "Tournament Director 2",
    );
    online = false;
    await button(second).last().click();
    const own = second === "Edit" ? page.getByLabel(path === "coupons" ? "Code *" : "Name *") : page.getByRole("alert").filter({ hasText: /^Couldn't/ });
    await expect(own).toBeInViewport({ ratio: 1 });
    const before = await own.boundingBox();
    await expect(page.getByRole("alert").filter({ hasText: saysSaved })).toHaveCount(second === "Move up" ? 0 : 1, { timeout: GIVES_UP });
    if (second === "Move up") await expect(own).toContainText("may be out of date", { timeout: GIVES_UP });
    await expect(own).toBeInViewport({ ratio: 1 });
    if (second === "Edit") expect((await own.boundingBox())!.y).toBe(before!.y);
  });
}

for (const [saved, refused] of [["e-1", "e-2"], ["e-2", "e-1"]]) {
  test(`home: ${saved} saves, ${refused} is refused, and the refusal stays on screen`, async ({ page }) => {
    await open(page, { status: "closed" }, "complete");
    const card = (id: string) => page.locator(`#event-${id}`);
    await expect(card(saved)).toBeVisible();
    await page.route("**/rest/v1/tournaments**", (route) => route.abort());
    await page.route("**/rest/v1/events**", (route) =>
      route.request().method() === "PATCH" && route.request().url().includes(saved) ? route.fulfill({ status: 204 }) : route.abort(),
    );
    await card(saved).getByRole("button", { name: "Verify" }).click();
    await expect(card(saved).getByRole("button", { name: "Verify", exact: true })).toHaveCount(0);
    await card(refused).getByRole("button", { name: "Verify" }).click();
    const reason = card(refused).getByRole("alert");
    await expect(reason).toHaveText(`Couldn't change Mixed Doubles 3.5 and over ${refused}. Check your connection.`);
    await expect(page.getByRole("alert").filter({ hasText: saysSaved })).toHaveCount(1, { timeout: GIVES_UP });
    await expect(reason).toBeInViewport({ ratio: 1 });
  });
}

test("home: a slow older refresh can't undo a newer save", async ({ page }) => {
  await open(page, { status: "closed" }, "complete");
  const status: Record<string, string> = { "e-1": "complete", "e-2": "complete" };
  let reads = 0;
  await page.route("**/rest/v1/events**", async (route) => {
    const req = route.request();
    if (req.method() === "PATCH") {
      status[req.url().includes("e-1") ? "e-1" : "e-2"] = "verified";
      return route.fulfill({ status: 204 });
    }
    // What the server held when it was asked; the first answer arrives late.
    const body = JSON.stringify(["e-1", "e-2"].map((id) => ({ id, name: id, format: "doubles", gender: "mixed", status: status[id], created_at: T0 })));
    if (++reads === 1) await new Promise((done) => setTimeout(done, 2500));
    await route.fulfill({ status: 200, contentType: "application/json", body });
  });
  const verify = (id: string) => page.locator(`#event-${id}`).getByRole("button", { name: "Verify", exact: true });
  await verify("e-1").click();
  await expect.poll(() => reads).toBe(1);
  await verify("e-2").click();
  await expect.poll(() => reads).toBe(2);
  await page.waitForTimeout(3000);
  await expect(verify("e-1")).toHaveCount(0);
  await expect(verify("e-2")).toHaveCount(0);
});

// The reply can take seconds. Whatever the organizer does meanwhile, the page
// stays put, and a refusal still reaches them.
const SLOW = 1500;
for (const { path, press } of [
  { path: "", press: "Verify" },
  { path: "/coupons", press: "Deactivate" },
  { path: "/contacts", press: "Move down" },
]) {
  for (const refused of [true, false]) {
    test(`${path || "home"}: scrolling during a slow ${refused ? "refused" : "good"} save keeps the page still`, async ({ page }) => {
      await open(page, { status: "closed" }, "complete");
      if (path) await savedRows(page, 6);
      else {
        const events = [1, 2, 3, 4, 5, 6].map((n) => ({ id: `e-${n}`, name: `Event ${n}`, format: "doubles", gender: "mixed", bracket_type: "round_robin", max_teams: 8, scheduled_start_at: null, status: "complete", created_at: T0 }));
        await page.route("**/rest/v1/events?**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(events) }));
      }
      await page.setViewportSize({ width: 390, height: 420 });
      await page.goto(`/admin/demo/tournaments/winter-open${path}`);
      const button = page.getByRole("button", { name: press, exact: true }).first();
      await expect(button).toBeVisible();
      await page.route(/\/rest\/v1\/(events|coupons|tournament_contacts)\?/, async (route) => {
        if (route.request().method() === "GET") return route.fallback();
        await new Promise((done) => setTimeout(done, SLOW));
        await route.fulfill(refused ? { status: 500, contentType: "application/json", body: JSON.stringify({ message: "Server said no" }) } : { status: 204 });
      });
      await button.click();
      await page.mouse.move(195, 400);
      await page.mouse.wheel(0, 2000);
      await page.waitForTimeout(400);
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
      // Where something the organizer is looking at sits: a message added
      // further up must not move it.
      const last = path ? page.locator(".admin-main button").last() : page.locator("#tournament-status-h");
      const place = async () => Math.round((await last.boundingBox())!.y);
      const before = await place();
      const late = page.locator(".off-screen-notice");
      if (refused) {
        await expect(late).toBeInViewport({ ratio: 1 });
        await expect(late).toContainText("Server said no");
        expect(await place()).toBe(before);
        await late.getByRole("button", { name: "Show" }).click();
        await expect(page.getByRole("alert").filter({ hasText: "Server said no" })).toBeInViewport({ ratio: 1 });
      } else {
        await expect(late).toBeInViewport({ ratio: 1 });
        await page.waitForTimeout(1000);
        expect(await place()).toBe(before);
        await late.getByRole("button", { name: "Dismiss" }).click();
      }
      await expect(late).toHaveCount(0);
    });
  }
}

// A small drag while the save is out, then the page switches stage or re-sorts:
// what changed stays where the organizer was looking at it.
for (const { from, event, press, on } of [
  { from: "closed", event: "active", press: "Mark complete", on: "status" },
  { from: "draft", event: "draft", press: "Publish", on: "status" },
  { from: "published", event: "draft", press: "Close registration", on: "status" },
  { from: "completed", event: "active", press: "Reopen", on: "status" },
  { from: "cancelled", event: "draft", press: "Reactivate", on: "status" },
  { from: "closed", event: "active", press: "Mark complete", on: "event" },
]) {
  test(`${on}: a small drag during ${press} from ${from} keeps the result on screen`, async ({ page }) => {
    await open(page, { status: from }, event);
    let tournament = from;
    const statuses: Record<string, string> = Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`e-${n}`, event]));
    const wait = () => new Promise((done) => setTimeout(done, 600));
    await page.route("**/rest/v1/tournaments?**", async (route) => {
      if (route.request().method() === "PATCH") {
        await wait();
        tournament = (route.request().postDataJSON() as { status: string }).status;
        return route.fulfill({ status: 204 });
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{ id: "t-1", name: "Winter Open", slug: "winter-open", status: tournament, locations: null, location_name: "Demo Courts", starts_at: at(20), ends_at: at(21), registration_opens_at: at(-5), registration_closes_at: at(10), accepts_donations: true }]),
      });
    });
    await page.route("**/rest/v1/events?**", async (route) => {
      const req = route.request();
      if (req.method() === "PATCH") {
        await wait();
        statuses[/id=eq\.(e-\d)/.exec(req.url())![1]] = (req.postDataJSON() as { status: string }).status;
        return route.fulfill({ status: 204 });
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(Object.entries(statuses).map(([id, status]) => mockEvent(id, status))),
      });
    });
    for (const size of [{ width: 390, height: 844 }, { width: 360, height: 664 }]) {
      tournament = from;
      for (const id of Object.keys(statuses)) statuses[id] = event;
      await page.setViewportSize(size);
      await page.goto("/admin/demo/tournaments/winter-open");
      const place = on === "status" ? page.locator("#cancelled-panel, #tournament-status").first() : page.locator("#event-e-1");
      await expect(page.locator("#event-e-1")).toBeVisible();
      if (on === "event") await place.getByRole("button", { name: /^More/ }).click();
      const button = place.getByRole("button", { name: press, exact: true });
      await button.evaluate((b) => b.scrollIntoView({ block: "center" }));
      await button.click();
      await page.mouse.move(180, 300);
      await page.mouse.wheel(0, -60);
      await expect(button).toHaveCount(0);
      await page.waitForTimeout(800);
      const result = on === "status" ? page.locator("#cancelled-panel, #tournament-status p[role=status]").first() : place.getByRole("heading").first();
      await expect(result, `${size.width}px`).toBeInViewport({ ratio: 1 });
    }
  });
}

for (const drag of [0, 20, 60]) {
  test(`a copied event is on screen or said at the foot after a ${drag}px scroll`, async ({ page }) => {
    await open(page, { status: "published" }, "draft");
    const list = [1, 2, 3, 4, 5, 6].map((n) => mockEvent(`e-${n}`, "draft"));
    await page.route("**/rest/v1/events?**", async (route) => {
      const one = /[?&]id=eq\./.test(route.request().url());
      if (route.request().method() === "POST") {
        await new Promise((done) => setTimeout(done, 800));
        const copy = { ...mockEvent("e-7", "draft"), name: "Copy of Mixed Doubles" };
        list.push(copy);
        return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify(copy) });
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(one ? list[0] : list) });
    });
    await page.goto("/admin/demo/tournaments/winter-open");
    const card = page.locator("#event-e-1");
    await card.getByRole("button", { name: /^More/ }).click();
    await card.getByRole("button", { name: "Copy", exact: true }).click();
    await page.mouse.move(180, 300);
    if (drag) await page.mouse.wheel(0, drag);
    const made = page.locator("#event-e-7");
    await expect(made).toHaveCount(1);
    if (drag) {
      const notice = page.locator(".off-screen-notice");
      await expect(notice).toContainText("Copied. Copy of Mixed Doubles is a new draft.");
      await expect(notice).toBeInViewport({ ratio: 1 });
      await notice.getByRole("button", { name: "Show" }).click();
      await expect(notice).toHaveCount(0);
    }
    await expect(made.getByRole("heading").first()).toBeInViewport({ ratio: 1 });
  });
}

test("a contact added to a long list is brought into view", async ({ page }) => {
  await open(page, { status: "draft" }, "draft");
  await savedRows(page, 8);
  await page.goto("/admin/demo/tournaments/winter-open/contacts");
  await page.getByRole("button", { name: /add contact/i }).first().click();
  await page.getByLabel("Name *").fill("New Person");
  let added: Record<string, unknown> | null = null;
  await page.route("**/rest/v1/tournament_contacts**", async (route) => {
    if (route.request().method() === "POST") {
      added = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({ status: 201 });
    }
    return added ? route.abort() : route.fallback();
  });
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByText("New Person", { exact: true })).toBeInViewport({ ratio: 1 });
});

test("a slow refusal is still there after the next row is opened", async ({ page }) => {
  await open(page, { status: "draft" }, "draft");
  await savedRows(page, 6);
  await page.goto("/admin/demo/tournaments/winter-open/contacts");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(button("Edit").last()).toBeVisible();
  await page.route("**/rest/v1/tournament_contacts?**", async (route) => {
    if (route.request().method() === "GET") return route.fallback();
    await new Promise((done) => setTimeout(done, SLOW));
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Server said no" }) });
  });
  await button("Move down").first().click();
  await button("Edit").last().click();
  const field = page.getByLabel("Name *");
  await expect(field).toBeInViewport({ ratio: 1 });
  const y = (await field.boundingBox())!.y;
  await expect(page.locator(".off-screen-notice")).toContainText("Couldn't move Tournament Director 1. Server said no");
  expect((await field.boundingBox())!.y).toBeCloseTo(y, 0);
});

for (const press of ["Approve", "Deny"]) {
  test(`${press} on the only refund request says what happened`, async ({ page }) => {
    await open(page, { status: "closed" }, "complete");
    let left = [{
      id: "r-1", player_id: "p-1", withdrawal_requested_at: at(-1), withdrawal_reason: null, entitled_refund_cents: 2000,
      players: { first_name: "Sam", last_name: "Lee" }, events: { name: "Mixed", event_fee_cents: 2000 },
    }];
    await page.route(/event_registrations\?.*withdrawal_requested_at/, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(left) }),
    );
    await page.route("**/functions/v1/stripe-refund", async (route) => {
      if (route.request().method() === "POST") left = [];
      await route.fulfill({
        status: 200, contentType: "application/json", body: "{}",
        headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      });
    });
    await page.reload();
    await page.getByRole("button", { name: new RegExp(`^${press}`) }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: new RegExp(press, "i") }).last().click();
    const said = press === "Approve" ? "Refund of $20.00 approved for Sam Lee." : "Refund denied for Sam Lee.";
    await expect(page.getByText(said)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("heading", { name: "Needs you" })).toHaveCount(0);
  });
}

test("deleting an event says so", async ({ page }) => {
  await open(page, { status: "draft" }, "draft");
  await page.route("**/rest/v1/events?**", (route) =>
    route.request().method() === "PATCH" ? route.fulfill({ status: 204 }) : route.fallback(),
  );
  const card = page.locator("#events").getByRole("button", { name: /^More/ }).first();
  await card.click();
  await page.locator("#events").getByRole("button", { name: "Delete", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: /delete/i }).last().click();
  await expect(page.locator(".off-screen-notice")).toContainText(/^Deleted Mixed Doubles/);
  await expect(page.locator(".off-screen-notice")).toBeInViewport({ ratio: 1 });
});

async function asStaff(page: Page) {
  await page.route("**/rest/v1/organization_members**", (route) => {
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const row = { role: "staff" };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(single ? row : [row]) });
  });
}

test("staff see the page without controls the database would refuse", async ({ page }) => {
  await open(page, { status: "closed" }, "complete");
  await savedRows(page);
  await asStaff(page);
  for (const stage of ["build", "signups", "setup", "run", "wrapup"]) {
    await page.goto(`/admin/demo/tournaments/winter-open?stage=${stage}`);
    await expect(page.getByText(/^Only owners and admins can change/).first()).toBeVisible();
    const main = page.locator(".admin-main");
    await expect(main.getByRole("link", { name: "Open →" }).first()).toBeVisible();
    await expect(main.getByRole("link", { name: "2 events: open", exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: /^(More|Courts|Verify|Mark complete|Reopen|Cancel tournament|Delete|Copy$)/ })).toHaveCount(0);
    await expect(main.getByRole("link", { name: /Edit|New event|setup|Merge/i })).toHaveCount(0);
  }
  await page.goto("/admin/demo/tournaments/winter-open/contacts");
  await expect(page.getByText("Only owners and admins can change contacts.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Add contact|Edit|Remove|Move/ })).toHaveCount(0);
});

test("staff are never sent to a page that only saves refused changes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, { status: "closed", location_name: null }, "active");
  await asStaff(page);
  const home = "/admin/demo/tournaments/winter-open";
  await page.goto(`${home}?stage=build`);
  await expect(page.getByText("No venue", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "All tools" }).click();
  await expect(page.locator(".admin-main").locator('a[href*="/wizard"], a[href*="/locations"], a[href$="/tournaments/winter-open/courts"], a[href*="/edit"], a[href*="/merge"], a[href$="/events/new"]')).toHaveCount(0);
  await page.goto(`${home}?stage=run`);
  await expect(page.locator(".stage-primary")).toHaveText("Check-in");
  for (const path of ["wizard", "wizard/faqs", "edit", "courts", "events/new", "events/edit", "events/merge", "events/e-1/edit", "events/e-1/courts"]) {
    await page.goto(`${home}/${path}`);
    await expect(page.getByText("Only owners and admins can use this page."), path).toBeVisible();
  }
  await page.goto(`${home}/schedule`);
  await expect(page.getByText("Only owners and admins can add it.")).toBeVisible();
  await expect(page.locator(".admin-main").getByRole("link")).toHaveText(["← Winter Open"]);
  await expect(page.getByRole("heading", { name: "Schedule" })).toBeVisible();
  await page.goto("/admin/demo/tournaments/new");
  await expect(page.getByText("Only owners and admins can use this page.")).toBeVisible();
  await open(page, { status: "closed", locations: { name: "Demo Courts", address: null, court_count: 4 } }, "active");
  await asStaff(page);
  await page.goto(`${home}/schedule`);
  await expect(page.getByText("Only owners and admins can change the schedule.")).toBeVisible();
  await page.getByRole("button", { name: "Details ▾" }).first().click();
  const main = page.locator(".admin-main");
  await expect(main.getByRole("button", { name: "Hide details ▴" })).toBeVisible();
  await expect(main.locator("select, input:not([type=checkbox])")).toHaveCount(0);
  await expect(main.getByRole("button", { name: /schedule$|Move|pin|court \d/i }).filter({ hasNotText: "Print schedule" })).toHaveCount(0);
  await expect(main.getByRole("link", { name: /Setup/ })).toHaveCount(0);
  await expect(main.getByText(/auto-schedule|drag|unlock/i)).toHaveCount(0);
  await page.goto(`${home}/schedule?view=calendar`);
  await expect(main.getByText("Nothing is scheduled yet.", { exact: true })).toBeVisible();
  await page.goto("/admin/demo/tournaments");
  await expect(main.getByRole("link", { name: "Winter Open" })).toBeVisible();
  await expect(main.getByRole("button", { name: /Archive$|Delete/ })).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
  // Errors are read before this page: the sign-in this test seeds can't run in its sandboxed email preview.
  await page.route("**/functions/v1/send-tournament-briefing", (route) => route.fulfill({
    status: 200, contentType: "application/json",
    headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
    body: JSON.stringify({ recipientCount: 8, missingEmail: 0, eventsMissingStart: ["Event 1"], subject: "Hello", html: "<p>Hi</p>", sampleFor: null }),
  }));
  await page.goto(`${home}/briefing`);
  await expect(page.getByText(/An owner or admin can set start times/)).toBeVisible();
  await expect(main.locator('a[href$="/schedule"]')).toHaveCount(0);
});

for (const reply of ["refusal", "success"] as const) {
  test(`the tournaments list never moves an organizer who scrolled on: ${reply}`, async ({ page }) => {
    await open(page, { status: "closed" }, "active");
    const rows = Array.from({ length: 30 }, (_, n) => ({
      id: `t-${n}`, name: `Open ${n}`, slug: `open-${n}`, status: "closed", starts_at: at(20), ends_at: at(21), archived_at: null,
    }));
    await page.route("**/rest/v1/tournaments?**", async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) });
      await new Promise((done) => setTimeout(done, SLOW));
      await route.fulfill({ status: 200, contentType: "application/json", body: reply === "refusal" ? "[]" : JSON.stringify([{ id: "t-0" }]) });
    });
    await page.goto("/admin/demo/tournaments");
    const main = page.locator(".admin-main");
    await main.getByRole("button", { name: "Archive", exact: true }).first().click();
    await page.mouse.move(150, 400);
    await page.mouse.wheel(0, 700);
    await page.waitForTimeout(300);
    const row = main.getByRole("link", { name: "Open 20", exact: true });
    const before = (await row.boundingBox())!.y;
    const notice = page.locator(".off-screen-notice");
    await expect(notice).toContainText(reply === "refusal" ? "Couldn't archive Open 0. Nothing was changed" : "Archived Open 0.");
    await page.waitForTimeout(300);
    expect(Math.abs((await row.boundingBox())!.y - before)).toBeLessThanOrEqual(1);
    await expect(main.locator("tbody tr").first().getByRole("button", { name: "Archive", exact: true })).toHaveCount(reply === "refusal" ? 1 : 0);
  });
}

test("the tournaments list on a phone: successes clear once seen, refusals stay until dismissed", async ({ page }) => {
  await open(page, { status: "closed" }, "active");
  const rows = Array.from({ length: 6 }, (_, n) => ({
    id: `t-${n}`, name: `Open ${n}`, slug: `open-${n}`, status: "closed", starts_at: at(20), ends_at: at(21), archived_at: null,
  }));
  await page.route("**/rest/v1/tournaments?**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(rows) });
    if (/id=eq\.t-0/.test(route.request().url())) return route.abort("internetdisconnected");
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ id: "x" }]) });
  });
  await page.goto("/admin/demo/tournaments");
  const archive = page.locator(".admin-main").getByRole("button", { name: "Archive", exact: true });
  await archive.first().click();
  const refusal = page.getByRole("alert");
  await expect(refusal).toContainText("Couldn't archive Open 0. Check your connection.");
  for (let n = 0; n < 4; n++) await archive.nth(1).click();
  await expect(archive).toHaveCount(2);
  await expect(refusal).toHaveCount(1);
  await expect(page.locator(".off-screen-notice")).toHaveCount(1);
  await refusal.getByRole("button", { name: "Dismiss" }).click();
  await expect(refusal).toHaveCount(0);
});

test("a late reply never adds a row to the tournaments list that is open now", async ({ page }) => {
  await open(page, { status: "closed" }, "active");
  let loads = 0;
  await page.route("**/rest/v1/tournaments?**", async (route) => {
    if (route.request().method() === "GET") { loads += 1; return route.fallback(); }
    await new Promise((done) => setTimeout(done, SLOW));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ id: "t-1" }]) });
  });
  await page.goto("/admin/demo/tournaments");
  await page.locator(".admin-main").getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("tab", { name: "Archived" }).click();
  await expect(page.getByRole("button", { name: "Unarchive" })).toBeVisible();
  const before = loads;
  await expect(page.locator(".off-screen-notice")).toContainText("Archived Winter Open. Open this list again to see it.");
  await page.waitForTimeout(500);
  expect(loads).toBe(before);
});

test("a refused delete on the tournaments list gives its reason", async ({ page }) => {
  await open(page, { status: "closed" }, "active");
  await page.route("**/rest/v1/tournaments?**", (route) => route.request().method() === "PATCH"
    ? route.fulfill({ status: 200, contentType: "application/json", body: "[]" }) : route.fallback());
  await page.goto("/admin/demo/tournaments");
  const main = page.locator(".admin-main");
  await main.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Delete/ }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't delete Winter Open. Nothing was changed");
  await expect(page.getByRole("alert")).toBeInViewport();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Winter Open" })).toBeVisible();
});

test("deleting says when paid registrations couldn't be counted", async ({ page }) => {
  await open(page, { status: "closed" }, "active");
  await page.route("**/rest/v1/registrations?**", (route) => route.fulfill({ status: 400 }));
  await page.goto("/admin/demo/tournaments");
  await page.locator(".admin-main").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Couldn't check for paid registrations.");
  await expect(page.getByRole("button", { name: "Delete anyway" })).toBeVisible();
});

test("a tournaments list that can't load says so and tries again", async ({ page }) => {
  await open(page, { status: "closed" }, "active");
  let down = true;
  await page.route("**/rest/v1/tournaments?**", (route) => down
    ? route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ message: "Server said no" }) }) : route.fallback());
  await page.goto("/admin/demo/tournaments");
  await expect(page.getByText("Couldn't load your tournaments. Server said no")).toBeVisible();
  await expect(page.locator(".admin-main").getByText("Loading…")).toHaveCount(0);
  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("link", { name: "Winter Open" })).toBeVisible();
});

// The database refuses by changing no rows, with no error.
test("a save that changed nothing is never called done", async ({ page }) => {
  await open(page, { status: "published" }, "active");
  await savedRows(page);
  await page.route(/\/rest\/v1\/(events|tournaments|coupons|tournament_contacts)\?/, (route) =>
    route.request().method() === "GET" ? route.fallback() : route.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  const refused = page.getByRole("alert").filter({ hasText: "Nothing was changed." });
  const claimed = page.locator(".off-screen-notice").filter({ hasText: /Deleted|Removed|closed|Deactivated|Moved/ });
  const events = page.locator("#events");
  await events.getByRole("button", { name: /^More/ }).first().click();
  await events.getByRole("button", { name: "Delete", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: /delete/i }).last().click();
  await expect(refused).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Close registration" }).click();
  await expect(refused.filter({ hasText: "tournament's status" })).toBeInViewport({ ratio: 1 });
  await expect(claimed).toHaveCount(0);
  for (const [path, press, confirm] of [["coupons", "Deactivate"], ["coupons", "Delete", "Delete"], ["contacts", "Move down"], ["contacts", "Remove", "Remove"]]) {
    await page.goto(`/admin/demo/tournaments/winter-open/${path}`);
    await page.getByRole("button", { name: press, exact: true }).first().click();
    if (confirm) await page.getByRole("dialog").getByRole("button", { name: new RegExp(confirm) }).last().click();
    await expect(refused, `${path} ${press}`).toBeInViewport({ ratio: 1 });
    await expect(claimed).toHaveCount(0);
  }
});

test("the page doesn't slide when a notice goes away", async ({ page }) => {
  await open(page, { status: "draft" }, "draft");
  await page.route("**/rest/v1/events?**", (route) =>
    route.request().method() === "PATCH" ? route.fulfill({ status: 204 }) : route.fallback(),
  );
  const events = page.locator("#events");
  await events.getByRole("button", { name: /^More/ }).last().click();
  await events.getByRole("button", { name: "Delete", exact: true }).last().click();
  await page.getByRole("dialog").getByRole("button", { name: /delete/i }).last().click();
  const notice = page.locator(".off-screen-notice");
  await expect(notice).toBeVisible();
  await page.mouse.move(180, 300);
  await page.mouse.wheel(0, 9000);
  await page.waitForTimeout(400);
  const y = await page.evaluate(() => window.scrollY);
  // At the very end, nothing sits under the notice.
  const end = (await page.getByRole("button", { name: "Cancel tournament" }).boundingBox())!;
  expect(end.y + end.height).toBeLessThanOrEqual((await notice.boundingBox())!.y);
  await expect(notice).toHaveCount(0, { timeout: 12_000 });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
});

test("a refresh that fails partway doesn't empty the refund requests", async ({ page }) => {
  await open(page, { status: "closed" }, "complete");
  const request = {
    id: "r-1", player_id: "p-1", withdrawal_requested_at: at(-1), withdrawal_reason: null, entitled_refund_cents: 2000,
    players: { first_name: "Sam", last_name: "Lee" }, events: { name: "Mixed", event_fee_cents: 2000 },
  };
  let down = false;
  await page.route(/event_registrations\?.*withdrawal_requested_at/, (route) =>
    down ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([request]) }),
  );
  await page.reload();
  await expect(page.getByText("Sam Lee")).toBeVisible();
  down = true;
  await page.getByRole("button", { name: "Verify", exact: true }).first().click();
  await expect(page.getByText(saysSaved)).toBeInViewport({ ratio: 1, timeout: GIVES_UP });
  await expect(page.getByText("Sam Lee")).toBeVisible();
});

test("a tournament that can't load says so plainly and offers a way back", async ({ page }) => {
  await open(page, { status: "closed" }, "complete");
  await page.route("**/rest/v1/tournaments**", (route) => route.abort());
  await page.reload();
  await expect(page.getByRole("alert")).toHaveText("Couldn't load this tournament. Check your connection.", { timeout: GIVES_UP });
  await expect(page.getByRole("link", { name: "← Tournaments" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("contacts left on one number by a half-saved move can still be moved", async ({ page }) => {
  await open(page, { status: "draft" }, "draft");
  await savedRows(page, 3, [0, 0, 1]);
  await page.goto("/admin/demo/tournaments/winter-open/contacts");
  await expect(page.getByRole("button", { name: "Move up" }).nth(1)).toBeVisible();
  await page.route("**/rest/v1/tournament_contacts**", (route) =>
    route.request().method() === "GET" ? route.abort() : route.fulfill({ status: 204 }),
  );
  await page.getByRole("button", { name: "Move up" }).nth(1).click();
  await expect(page.getByText(/^Tournament Director \d$/)).toHaveText([2, 1, 3].map((n) => `Tournament Director ${n}`));
});

test.describe("away from UTC", () => {
  test.use({ timezoneId: "America/New_York" });
  test("saving a coupon unchanged keeps its dates", async ({ page }) => {
    await open(page, { status: "draft" }, "draft");
    await savedRows(page);
    await page.goto("/admin/demo/tournaments/winter-open/coupons");
    await page.getByRole("button", { name: "Edit" }).first().click();
    const [request] = await Promise.all([
      page.waitForRequest((req) => req.method() === "PATCH" && req.url().includes("/coupons")),
      page.getByRole("button", { name: "Save", exact: true }).click(),
    ]);
    const sent = request.postDataJSON() as { starts_at: string };
    // The field holds whole minutes.
    expect(sent.starts_at.slice(0, 16)).toBe(couponStart.slice(0, 16));
  });
});

test("the deadline link lands on the deadline field", async ({ page }) => {
  await open(page, { status: "closed", registration_closes_at: at(-1) }, "draft");
  await page.getByRole("link", { name: "Move the deadline" }).click();
  await expect(page.getByLabel("Registration closes")).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel("Registration closes")).toBeFocused();
});

test("on a phone the setup sections fold into one button", async ({ page }) => {
  await open(page, { status: "draft" }, "draft");
  await page.goto("/admin/demo/tournaments/winter-open/wizard/basics");
  const toggle = page.getByRole("button", { name: /1 of 11/ });
  await expect(page.locator("#wizard-sections")).toBeHidden();
  await toggle.click();
  await page.locator("#wizard-sections").getByRole("button", { name: /Pricing/ }).click();
  await expect(page).toHaveURL(/wizard\/pricing$/);
  await expect(page.locator("#wizard-sections")).toBeHidden();
});

test("copying an event brings the copy into view", async ({ page }) => {
  await open(page, { status: "draft" }, "draft");
  const row = (id: string, name: string) => ({
    id, name, format: "doubles", gender: "mixed", bracket_type: "round_robin", status: "draft", max_teams: 8, scheduled_start_at: null,
  });
  const rows = ["e-1", "e-2", "e-3", "e-4", "e-5", "e-6"].map((id) => row(id, `Event ${id}`));
  await page.route("**/rest/v1/events**", async (route) => {
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    if (route.request().method() === "POST") rows.push(row("copy", "Copy of Event e-1"));
    const body = route.request().method() === "POST" ? rows.at(-1) : single ? rows[0] : rows;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.reload();
  const first = page.locator("#event-e-1");
  await first.getByRole("button", { name: /^More:/ }).click();
  await first.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.locator("#event-copy")).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#event-copy")).toBeFocused();
});
