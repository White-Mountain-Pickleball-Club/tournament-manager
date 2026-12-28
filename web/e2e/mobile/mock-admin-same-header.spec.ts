import { ev, reveal, setupMock, TOURN } from "./admin-stage-helpers";
import { test, expect, type Page } from "@playwright/test";

// #1396: the tournament's header (title strip + row of buttons) is the same on
// every page of the tournament. Clicks from page to page, which is what the
// earlier checks never did, and compares the header before and after.

const base = "/admin/demo/tournaments/winter-open";
const STAGES = ["build", "signups", "setup", "run", "wrapup"] as const;
const PAGES = [
  "", "/edit", "/wizard/basics", "/wizard/contacts", "/wizard/coupons", "/wizard/review", "/courts", "/attendees", "/import-pb",
  "/contacts", "/coupons", "/donations", "/change-requests", "/schedule", "/checkin", "/briefing", "/summary", "/waitlist", "/registration-status",
  "/offline-field", "/events/merge", "/events/edit", "/events/new", "/events/e-1", "/events/e-1/edit", "/events/e-1/courts",
  "/events/e-1/scorecards", "/events/e-1/pool-sheets", "/events/e-1/pair-teams",
];

/** Words, order and place of everything in the header. */
async function header(page: Page) {
  await expect(page.locator("#stage-home")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const top = document.querySelector(".td-top")!;
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      const s = getComputedStyle(e);
      return [r.x, r.y + window.scrollY, r.width, r.height].map(Math.round).join(",") + ` ${s.backgroundColor} ${s.color}`;
    };
    return {
      count: document.querySelectorAll(".td-top").length,
      name: top.querySelector(".td-name")!.textContent + box(top.querySelector(".td-name")!),
      row: [...top.querySelectorAll(".td-row > *")].map((e) => `${e.textContent} ${box(e)}`),
    };
  });
}
const noSideScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

for (const [w, h] of [[390, 844], [1280, 900]] as const) {
  for (const stage of STAGES) {
    test(`${stage} at ${w}: every row button and All tools link keeps the header`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: w, height: h });
      await setupMock(page);
      await page.goto(`${base}?stage=${stage}`);
      const want = await header(page);

      const labels = await page.locator("#stage-home .td-row > a").allInnerTexts();
      expect(labels.length).toBeGreaterThan(0);
      for (let i = 0; i < labels.length; i++) {
        await page.locator("#stage-home .td-row > a").nth(i).click();
        await expect(page.locator('#stage-home .td-row > [aria-current="page"]')).toHaveCount(1);
        expect(await header(page), labels[i]).toEqual(want);
        await page.locator(".td-sub a").click(); // the arrow goes home, same stage
        await expect(page.locator("h1.td-name")).toBeVisible();
        expect(new URL(page.url()).searchParams.get("stage")).toBe(stage);
        expect(await header(page), `home after ${labels[i]}`).toEqual(want);
      }

      // Tool to tool, without going home in between.
      const all = page.getByRole("region", { name: "All tools" });
      const open = () => page.locator("#stage-home").getByRole("button", { name: "All tools" }).click();
      await open();
      const tools = await all.locator(`a.td-t[href^="${base}"]`).allTextContents();
      expect(tools.length).toBeGreaterThan(12);
      await page.keyboard.press("Escape");
      for (const t of tools) {
        await open();
        await (await reveal(all, t)).click();
        await expect(all).toHaveCount(0);
        await expect(page).not.toHaveURL(new RegExp(`${base}(\\?|$)`));
        expect(await header(page), t).toEqual(want);
        await noSideScroll(page);
      }
    });
  }
}

for (const w of [320, 360, 390, 430, 768, 1280]) {
  test(`every page has the one header, one h1 and no sideways scroll at ${w}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: w, height: 844 });
    // Paired roles, so the pair-teams page has something to show.
    const roles = { is_paired_roles: true, side_a_label: "Pro", side_b_label: "Amateur" };
    await setupMock(page, { events: [ev("e-1", "Mixed Doubles 3.5", "draft", roles), ev("e-2", "Open Doubles 4.0", "active")] });
    await page.goto(`${base}?stage=signups`);
    const want = await header(page);
    for (const p of PAGES) {
      await page.goto(`${base}${p}${p ? "" : "?stage=signups"}`);
      expect(await header(page), p).toEqual(want);
      await noSideScroll(page);
      // These two show a printed sheet, which has a title of its own.
      await expect(page.locator("h1"), p).toHaveCount(["/summary", "/registration-status"].includes(p) ? 2 : 1);
    }
  });
}

test("the stage holds through reload, Back and choosing another from an inner page", async ({ page }) => {
  await setupMock(page);
  await page.goto(`${base}?stage=run`);
  await page.locator("#stage-home").getByRole("link", { name: "Check-in" }).click(); // listed under Set up
  const stage = page.locator("#stage-home .td-b.st");
  await expect(stage).toContainText("Run");
  await page.reload();
  await expect(stage).toContainText("Run");
  await page.goBack();
  await expect(page).toHaveURL(/stage=run/);
  await expect(stage).toContainText("Run");
  await page.goForward();
  await stage.click();
  await page.locator("#stage-picker").getByRole("button", { name: /Wrap up/ }).click();
  await expect(page).toHaveURL(/winter-open\?stage=wrapup$/);
  await expect(stage).toContainText("Wrap up");
});

test("a status button pressed on another page runs on the home, once", async ({ page }) => {
  await setupMock(page);
  const patches: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH" && r.url().includes("/tournaments")) patches.push(r.postData() ?? "");
  });
  await page.goto(`${base}/waitlist`);
  await page.locator("#stage-home").getByRole("button", { name: "All tools" }).click();
  await (await reveal(page.getByRole("region", { name: "All tools" }), "Close registration")).click();
  await expect(page.locator("h1.td-name")).toBeVisible();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0]).toContain("closed");
  await page.reload();
  await expect(page.locator("#stage-home")).toBeVisible();
  await page.goBack();
  await page.goForward();
  await expect(page.locator("h1.td-name")).toBeVisible();
  await page.waitForTimeout(500);
  expect(patches.length).toBe(1);
});

test("Cancel tournament from another page still asks first", async ({ page }) => {
  await setupMock(page);
  await page.goto(`${base}/schedule`);
  await page.locator("#stage-home").getByRole("button", { name: "All tools" }).click();
  await page.getByRole("button", { name: "Cancel tournament" }).click();
  await expect(page.getByRole("dialog").or(page.getByText(/reason/i)).first()).toBeVisible();
});

test("the page still shows when the header can't load, and Try again brings it back", async ({ page }) => {
  await setupMock(page);
  let broken = true;
  await page.route(/rest\/v1\/tournaments\?.*accepts_donations/, (r) =>
    broken ? r.fulfill({ status: 500, contentType: "application/json", body: '{"message":"down"}' }) : r.fallback(),
  );
  await page.goto(`${base}/waitlist`);
  await expect(page.getByRole("heading", { name: "Waitlist" })).toBeVisible();
  await expect(page.getByText("Couldn't load the tournament buttons.")).toBeVisible();
  broken = false;
  await page.getByRole("button", { name: /Try again/ }).click();
  await expect(page.locator("#stage-home")).toBeVisible();
});

test("the header is left off paper", async ({ page }) => {
  await setupMock(page);
  await page.goto(`${base}/summary`);
  await expect(page.locator("#stage-home")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".td-top")).toBeHidden();
});

test("setup on a phone: the form is in view, the section list opens and closes", async ({ page }) => {
  await setupMock(page);
  await page.goto(`${base}/wizard/contacts`);
  await expect(page.getByRole("heading", { name: "Tournament Contacts" })).toBeInViewport();
  const fold = page.getByRole("button", { name: /Section: Tournament contacts/ });
  await expect(page.locator("#wiz-sections")).toBeHidden();
  await expect(page.getByRole("button", { name: "Save & exit" })).toBeVisible();
  await fold.click();
  await page.locator("#wiz-sections").getByRole("button", { name: /^.?\s*FAQs/ }).click();
  await expect(page).toHaveURL(/wizard\/faqs/);
  await expect(page.locator("#wiz-sections")).toBeHidden();
});

test("a new tournament: Save & continue moves on to its own next step", async ({ page }) => {
  await setupMock(page, { status: "draft" });
  await page.route("**/rest/v1/tournaments*", (r) =>
    r.request().method() === "POST"
      ? r.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "t-1", slug: "winter-open", name: "Winter Open", status: "draft" }) })
      : r.fallback(),
  );
  await page.goto("/admin/demo/tournaments/new/basics");
  await page.locator('input[type="text"]').first().fill("Winter Open");
  const dates = page.locator('input[type="date"]');
  await dates.nth(0).fill("2027-01-10");
  await dates.nth(1).fill("2027-01-10");
  await page.getByRole("button", { name: /Save & continue/ }).first().click();
  await expect(page).toHaveURL(/winter-open\/wizard\/events/);
  await expect(page.locator("#stage-home")).toBeVisible();
});

test("a status button is forgotten if you leave before the home has loaded", async ({ page }) => {
  await setupMock(page);
  const patches: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH" && r.url().includes("/tournaments")) patches.push(r.url());
  });
  await page.goto(`${base}/waitlist`);
  await expect(page.locator("#stage-home")).toBeVisible();
  // Hold the home's own read of the tournament.
  let hold = true;
  await page.route(/rest\/v1\/tournaments\?.*court_count/, async (r) => {
    while (hold) await new Promise((f) => setTimeout(f, 50));
    await r.fallback().catch(() => {});
  });
  await page.locator("#stage-home").getByRole("button", { name: "All tools" }).click();
  await (await reveal(page.getByRole("region", { name: "All tools" }), "Close registration")).click();
  await expect(page.locator("h1.td-name")).toBeVisible();
  await page.locator("#stage-home").getByRole("link", { name: "Check-in" }).click();
  await expect(page.getByRole("heading", { name: "Check-in" })).toBeVisible();
  hold = false;
  await page.goBack();
  await expect(page.getByRole("heading", { name: /^Events/ })).toBeVisible();
  await page.waitForTimeout(500);
  expect(patches).toEqual([]);
});

test("a status button says so when the home could not load, and does nothing later", async ({ page }) => {
  await setupMock(page);
  const patches: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PATCH" && r.url().includes("/tournaments")) patches.push(r.url());
  });
  await page.goto(`${base}/waitlist`);
  await expect(page.locator("#stage-home")).toBeVisible();
  let broken = true;
  await page.route(/rest\/v1\/tournaments\?.*court_count/, (r) =>
    broken ? r.fulfill({ status: 500, contentType: "application/json", body: '{"message":"down"}' }) : r.fallback(),
  );
  await page.locator("#stage-home").getByRole("button", { name: "All tools" }).click();
  await (await reveal(page.getByRole("region", { name: "All tools" }), "Close registration")).click();
  await expect(page.getByText(/"Close registration" wasn't done/)).toBeVisible();
  // Pressing it again while the page is still down is refused too, not held.
  await page.locator("#stage-home").getByRole("button", { name: "All tools" }).click();
  await (await reveal(page.getByRole("region", { name: "All tools" }), "Close registration")).click();
  await expect(page.getByText(/"Close registration" wasn't done/)).toBeVisible();
  broken = false;
  await page.getByRole("button", { name: /Try again/ }).click();
  await expect(page.getByRole("heading", { name: /^Events/ })).toBeVisible();
  await page.waitForTimeout(300);
  expect(patches).toEqual([]);
  // What the message says to do works.
  await page.locator("#stage-home").getByRole("button", { name: "All tools" }).click();
  await (await reveal(page.getByRole("region", { name: "All tools" }), "Close registration")).click();
  await expect.poll(() => patches.length).toBe(1);
  await expect(page.getByText(/wasn't done/)).toHaveCount(0);
});

test("the stage holds through a visit to a player's page", async ({ page }) => {
  await setupMock(page);
  await page.goto(`${base}?stage=wrapup`);
  await page.locator("#stage-home").getByRole("link", { name: "Attendees" }).click();
  await expect(page.locator("#stage-home .st")).toContainText("Wrap up");
  // Leave for a page outside the tournament and come back by a link, not Back.
  const go = (to: string) =>
    page.evaluate((u) => {
      history.pushState({ key: "x", idx: 9 }, "", u);
      dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    }, to);
  await go("/admin/players/p-1");
  await expect(page.locator("#stage-home")).toHaveCount(0);
  await go(`${base}/attendees`);
  await expect(page.locator("#stage-home .st")).toContainText("Wrap up");
});

test("the bar's numbers follow a change made on the page", async ({ page }) => {
  await setupMock(page);
  let open = 2;
  await page.route("**/rest/v1/tournament_change_requests*", (r) => {
    const m = r.request().method();
    if (m === "PATCH") {
      open = 1;
      // The page asks for the saved row back (.select("*")) and treats an empty
      // reply as "nothing changed", so answer with it.
      return r.fulfill({
        status: 200, contentType: "application/json",
        body: JSON.stringify([{ id: "c-1", tournament_id: "t-1", status: "approved", request_type: "other", payload: { note: "Swap" }, created_at: "2026-12-14T00:00:00Z" }]),
      });
    }
    if (m === "HEAD") return r.fulfill({ status: 200, headers: { "content-range": `0-0/${open}`, "access-control-allow-origin": "*", "access-control-expose-headers": "content-range" }, body: "" });
    return r.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify([{ id: "c-1", tournament_id: "t-1", status: open === 2 ? "open" : "approved", request_type: "other", payload: { note: "Swap" }, created_at: "2026-12-14T00:00:00Z", player: { first_name: "Al", last_name: "Wolf", email: null } }]),
    });
  });
  await page.goto(`${base}/change-requests`);
  const all = page.getByRole("region", { name: "All tools" });
  const btn = page.locator("#stage-home").getByRole("button", { name: "All tools" });
  await btn.click();
  await reveal(all, "Change requests (2)");
  await page.keyboard.press("Escape");
  // Make the change the way an organizer does, on the page itself (no dev-only
  // module import, so this also runs against a built, deployed site).
  await page.getByRole("button", { name: "Respond" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Respond" })).toHaveCount(0);
  await btn.click();
  await reveal(all, "Change requests (1)");
});

test("page titles stay smaller than the tournament's name on a computer", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await setupMock(page);
  for (const p of ["/waitlist", "/checkin", "/import-pb", "/wizard/contacts", "/events/merge"]) {
    await page.goto(`${base}${p}`);
    await expect(page.locator("h1").first(), p).toHaveCSS("font-size", "22px");
  }
});

test("setup that can't load its tournament says so and offers nothing to save", async ({ page }) => {
  await setupMock(page);
  const created: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && /rest\/v1\/tournaments(\?|$)/.test(r.url())) created.push(r.url());
  });
  let down = true;
  await page.route(/rest\/v1\/tournaments\?select=\*&/, (r) =>
    !down ? r.fallback() : r.fulfill({ status: 500, contentType: "application/json", body: '{"message":"down"}' }),
  );
  await page.goto(`${base}/wizard/basics`);
  await expect(page.getByText("Couldn't load this tournament's setup.")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  const save = page.getByRole("button", { name: /^Save/ });
  if (await save.count()) {
    // What the form used to allow: fill it in and save.
    await page.locator('input[type="text"]').first().fill("Second Open");
    await page.locator('input[type="date"]').nth(0).fill("2027-01-10");
    await page.locator('input[type="date"]').nth(1).fill("2027-01-10");
    await save.first().click();
    await page.waitForTimeout(500);
  }
  expect(created).toEqual([]);
  await expect(save).toHaveCount(0);
  down = false;
  await page.getByRole("button", { name: /Try again/ }).click();
  await expect(page.locator('input[type="text"]').first()).toHaveValue("Winter Open");
});

test("the stage follows the tournament when it moves on, and a pick holds until then", async ({ page }) => {
  // Nothing live, so closing registration moves it from Sign-ups to Set up.
  let status = "published";
  await setupMock(page, { events: [ev("e-1", "Mixed Doubles 3.5", "draft")] });
  await page.route("**/rest/v1/tournaments*", async (r) => {
    const m = r.request().method();
    if (m === "PATCH") {
      status = JSON.parse(r.request().postData() ?? "{}").status ?? status;
      return r.fulfill({ status: 200, contentType: "application/json", body: '[{"id":"t-1"}]' });
    }
    const single = (r.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const row = { ...TOURN, status };
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(single ? row : [row]) });
  });
  const stage = page.locator("#stage-home .td-b.st");
  const pick = async (name: RegExp) => {
    await stage.click();
    await page.locator("#stage-picker").getByRole("button", { name }).click();
  };
  await page.goto(base);
  await expect(stage).toContainText("Sign-ups");
  // A pick holds from page to page and through a reload.
  await pick(/Build/);
  await expect(page).toHaveURL(/stage=build/);
  await page.locator("#stage-home").getByRole("link", { name: /Contacts/ }).click();
  await page.reload();
  await expect(stage).toContainText("Build");
  // Registration closes: the bar follows the tournament.
  await page.locator("#stage-home").getByRole("button", { name: "All tools" }).click();
  await (await reveal(page.getByRole("region", { name: "All tools" }), "Close registration")).click();
  await expect(stage).toContainText("Set up");
  await expect(page).not.toHaveURL(/stage=/);
  await page.reload();
  await expect(stage).toContainText("Set up");
  // Choosing the stage tagged Now goes back to following.
  await pick(/Wrap up/);
  await expect(page).toHaveURL(/stage=wrapup/);
  await pick(/Set up/);
  await expect(stage).toContainText("Set up");
  await expect(page).not.toHaveURL(/stage=/);
});

test("the row and the page agree when registration closes while the page is open", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-20T15:00:00Z") });
  await setupMock(page, {
    events: [ev("e-1", "Mixed Doubles 3.5", "draft")],
    tournament: { registration_closes_at: "2026-12-20T15:10:00Z" },
  });
  const stage = page.locator("#stage-home .td-b.st");
  const pick = async (name: RegExp) => {
    await stage.click();
    await page.locator("#stage-picker").getByRole("button", { name }).click();
  };
  await page.goto(base);
  await expect(stage).toContainText("Sign-ups");
  await page.clock.setSystemTime(new Date("2026-12-20T15:20:00Z"));
  await pick(/Build/);
  await pick(/Sign-ups/);
  await expect(stage).toContainText("Sign-ups");
  await expect(page.getByText("Get ready to play")).toHaveCount(0);
  // Looking at the tab again reads the time again, for both.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(stage).toContainText("Set up");
  await expect(page.getByText("Get ready to play")).toBeVisible();
  await expect(page.getByText(/Registration is still open/)).toHaveCount(0);
});
