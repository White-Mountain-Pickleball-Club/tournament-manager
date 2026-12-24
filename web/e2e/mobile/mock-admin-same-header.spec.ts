import { ev, reveal, setupMock } from "./admin-stage-helpers";
import { test, expect, type Page } from "@playwright/test";

// #1396: the tournament's header (title strip + row of buttons) is the same on
// every page of the tournament. Clicks from page to page, which is what the
// earlier checks never did, and compares the header before and after.

const base = "/admin/demo/tournaments/winter-open";
const STAGES = ["build", "signups", "setup", "run", "wrapup"] as const;
const PAGES = [
  "", "/edit", "/wizard/basics", "/wizard/contacts", "/wizard/coupons", "/wizard/review", "/courts", "/attendees", "/import-pb",
  "/contacts", "/coupons", "/donations", "/change-requests", "/schedule", "/checkin", "/briefing", "/summary", "/waitlist",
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
      // The summary shows the client's printed report, which has a title of its own.
      await expect(page.locator("h1"), p).toHaveCount(p === "/summary" ? 2 : 1);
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
