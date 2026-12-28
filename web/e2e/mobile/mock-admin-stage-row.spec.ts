import { mkdirSync } from "node:fs";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { ev, reveal, setupMock } from "./admin-stage-helpers";

// #1392: the tournament admin home shows one row of buttons per stage. This is
// the sweep the card asks for: stage picker and every All tools group on all five
// stages at eight window sizes (no sideways scroll, menu on screen, every control
// 44px, nothing overlapping), a one-pixel-step-style sweep from 320 to 1800 wide,
// and the keyboard path. Set STAGE_SHOTS_DIR to also write the review screenshots.

const URL_ = "/admin/demo/tournaments/winter-open";
const STAGES = ["build", "signups", "setup", "run", "wrapup"] as const;
const SIZES: [number, number][] = [
  [320, 568], [360, 640], [390, 664], [430, 932], [768, 1024], [1024, 768], [1440, 900], [1920, 1080],
];

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

type Box = { name: string; x: number; y: number; w: number; h: number };
async function boxes(scope: Locator, sel = "a[href], button"): Promise<Box[]> {
  return scope.evaluate((root, selector) =>
    Array.from(root.querySelectorAll<HTMLElement>(selector))
      .filter((e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed")
      .map((e) => {
        const r = e.getBoundingClientRect();
        return { name: (e.textContent || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 40), x: r.x, y: r.y, w: r.width, h: r.height };
      })
      .filter((b) => b.w > 0 && b.h > 0),
  sel);
}

function checkBoxes(label: string, list: Box[], vw: number) {
  for (const b of list) {
    expect(b.h, `${label}: "${b.name}" is at least 44px high`).toBeGreaterThanOrEqual(43.5);
    expect(b.w, `${label}: "${b.name}" is at least 44px wide`).toBeGreaterThanOrEqual(43.5);
    expect(b.x, `${label}: "${b.name}" starts on screen`).toBeGreaterThanOrEqual(-1);
    expect(b.x + b.w, `${label}: "${b.name}" ends on screen`).toBeLessThanOrEqual(vw + 1);
  }
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      expect(ox > 1.5 && oy > 1.5, `${label}: "${a.name}" and "${b.name}" overlap`).toBe(false);
    }
}

async function panelOnScreen(page: Page, panel: Locator, label: string) {
  const r = await panel.boundingBox();
  const vp = page.viewportSize()!;
  expect(r, `${label}: panel has a box`).not.toBeNull();
  expect(r!.x, `${label}: panel left`).toBeGreaterThanOrEqual(-1);
  expect(r!.x + r!.width, `${label}: panel right`).toBeLessThanOrEqual(vp.width + 1);
  if (vp.width < 768) {
    // A long list scrolls inside its own box on a phone.
    expect(r!.y + Math.min(r!.height, 0), `${label}: panel top`).toBeGreaterThanOrEqual(-1);
    expect(r!.y + r!.height, `${label}: panel bottom`).toBeLessThanOrEqual(vp.height + 1);
  }
}

for (const [w, h] of SIZES) {
  test(`stage picker and All tools on every stage at ${w}x${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await setupMock(page);
    for (const stage of STAGES) {
      await page.goto(`${URL_}?stage=${stage}`);
      await expect(page.getByRole("heading", { name: "Winter Open", level: 1 })).toBeVisible();
      const bar = page.locator("#stage-home");
      const label = `${stage}@${w}`;
      expect(await sideways(page), `${label}: row, no sideways scroll`).toBeLessThanOrEqual(1);
      checkBoxes(`${label} row`, await boxes(bar.locator(".td-row"), ":scope > a, :scope > button"), w);

      // Stage picker
      await bar.getByRole("button", { name: /Stage:/ }).click();
      const picker = page.locator("#stage-picker");
      await expect(picker).toBeVisible();
      await expect(picker.getByRole("button")).toHaveCount(5);
      await expect(picker.getByText("Now")).toHaveCount(1);
      await panelOnScreen(page, picker, `${label} picker`);
      expect(await sideways(page), `${label}: picker, no sideways scroll`).toBeLessThanOrEqual(1);
      checkBoxes(`${label} picker`, await boxes(picker), w);
      await page.keyboard.press("Escape");
      await expect(picker).toHaveCount(0);

      // All tools: every group
      await bar.getByRole("button", { name: /All tools/ }).click();
      const menu = page.locator("#stage-all-tools");
      await expect(menu).toBeVisible();
      const heads = await menu.locator(".td-gh").count();
      expect(heads).toBe(5);
      const wide = (await menu.locator(".td-gh").first().isVisible()) === false;
      for (let g = 0; g < heads; g++) {
        if (!wide) await menu.locator(".td-gh").nth(g).evaluate((e) => (e.getAttribute("aria-expanded") === "false" ? (e as HTMLElement).click() : undefined));
        await panelOnScreen(page, menu, `${label} all tools g${g}`);
        expect(await sideways(page), `${label}: all tools g${g}, no sideways scroll`).toBeLessThanOrEqual(1);
        const shown = await boxes(menu);
        checkBoxes(`${label} all tools g${g}`, shown, w);
        if (wide) break;
      }
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
    }
  });
}

test("window stepped from 320 to 1800 wide never scrolls sideways", async ({ page }) => {
  await setupMock(page);
  await page.setViewportSize({ width: 320, height: 800 });
  for (const stage of ["build", "run"] as const) {
    await page.goto(`${URL_}?stage=${stage}`);
    await expect(page.getByRole("heading", { name: "Winter Open", level: 1 })).toBeVisible();
    for (const open of ["#stage-all-tools", "#stage-picker"]) {
      await page.locator("#stage-home").getByRole("button", { name: open === "#stage-picker" ? /Stage:/ : /All tools/ }).click();
      for (let w = 320; w <= 1800; w += 20) {
        await page.setViewportSize({ width: w, height: 800 });
        const o = await sideways(page);
        expect(o, `${stage} ${open} at ${w}px`).toBeLessThanOrEqual(1);
      }
      await page.setViewportSize({ width: 320, height: 800 });
      await page.keyboard.press("Escape");
    }
  }
});

test("both menus work by keyboard: open, move, Escape closes and focus returns", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setupMock(page);
  await page.goto(`${URL_}?stage=signups`);
  const bar = page.locator("#stage-home");
  for (const [btn, panel] of [[/Stage:/, "#stage-picker"], [/All tools/, "#stage-all-tools"]] as const) {
    const trigger = bar.getByRole("button", { name: btn });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => page.evaluate((sel) => !!document.querySelector(sel)?.contains(document.activeElement), panel)).toBe(true);
    const first = await page.evaluate(() => document.activeElement?.textContent);
    await page.keyboard.press("ArrowDown");
    const second = await page.evaluate(() => document.activeElement?.textContent);
    expect(second).not.toBe(first);
    await page.keyboard.press("Escape");
    await expect(page.locator(panel)).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  }
  // a tap outside closes
  await bar.getByRole("button", { name: /All tools/ }).click();
  await page.getByRole("heading", { name: "Winter Open", level: 1 }).click();
  await expect(page.locator("#stage-all-tools")).toHaveCount(0);
});

test("stage picker only changes the view: Now stays on the real stage", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupMock(page);
  await page.goto(URL_);
  const bar = page.locator("#stage-home");
  await expect(bar.getByRole("button", { name: /Stage: Run/ })).toBeVisible();
  await bar.getByRole("button", { name: /Stage:/ }).click();
  await page.locator("#stage-picker").getByRole("button", { name: /Build/ }).click();
  await expect(page).toHaveURL(/stage=build/);
  await bar.getByRole("button", { name: /Stage: Build/ }).click();
  const picker = page.locator("#stage-picker");
  await expect(picker.getByRole("button", { name: /Run/ })).toContainText("Now");
  await expect(picker.getByRole("button", { name: /Build/ })).toContainText("Viewing");
  await expect(page.getByRole("heading", { level: 1 }).locator("xpath=following-sibling::p")).toContainText("Published");
});

test("rows by stage: main tool first, then All tools and the stage picker last; sign-ups has no court or start buttons", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupMock(page);
  const want: Record<string, string[]> = {
    build: ["Edit details", "New event", "Contacts"],
    signups: ["Attendees", "Waitlist", "Coupons"],
    setup: ["Schedule", "Check-in", "Player briefing"],
    run: ["Court manager", "Check-in", "Schedule"],
    wrapup: ["Summary", "Attendees", "Thank-you note"],
  };
  for (const [stage, labels] of Object.entries(want)) {
    await page.goto(`${URL_}?stage=${stage}`);
    await expect(page.locator("#stage-home .td-row > :first-child")).toBeVisible();
    const row = page.locator("#stage-home .td-row > *");
    const texts = (await row.allTextContents()).map((t) => t.replace(/^\d+/, "").trim());
    expect(texts.slice(0, 3), `${stage}: ${JSON.stringify(texts)}`).toEqual(labels);
    expect(texts[3]).toBe("All tools");
    await expect(row.last()).toHaveClass(/\bst\b/);
    if (stage === "signups") {
      await expect(page.getByRole("button", { name: /^Courts \(/ })).toHaveCount(0);
      await expect(page.getByText("Set up & start")).toHaveCount(0);
    }
  }
  await page.goto(`${URL_}?stage=run`);
  await expect(page.getByRole("button", { name: /^Courts \(/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Open live event" })).toBeVisible();
});

test("draft: Add venue, then Review & publish; one tap never publishes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let published = false;
  await setupMock(page, { status: "draft", tournament: { location_id: null, locations: null }, events: [] });
  await page.route("**/rest/v1/tournaments*", (r) => { if (r.request().method() === "PATCH") published = true; return r.fallback(); });
  await page.goto(`${URL_}?stage=build`);
  await expect(page.locator("#stage-home .td-row > :first-child")).toContainText("Add venue");
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
  await expect(page.getByText("+ New event")).toBeVisible();
  await page.unroute("**/rest/v1/**");
  await setupMock(page, { status: "draft", events: [ev("e-1", "Mixed Doubles 3.5", "draft")] });
  await page.goto(`${URL_}?stage=build`);
  const main = page.locator("#stage-home .td-row > :first-child");
  await expect(main).toContainText("Review & publish");
  await main.click();
  await expect(page).toHaveURL(/wizard\/review/);
  expect(published).toBe(false);
});

test("cancelled says so on every stage; staff see no button they cannot use", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setupMock(page, { status: "cancelled" });
  for (const stage of STAGES) {
    await page.goto(`${URL_}?stage=${stage}`);
    await expect(page.getByRole("heading", { name: "This tournament is cancelled" })).toBeVisible();
    await expect(page.getByText("Reactivate it to work on it again.")).toBeVisible();
    await expect(page.getByText("Add at least 2 teams first.")).toHaveCount(0);
  }
  await page.unroute("**/rest/v1/**");
  await setupMock(page, { role: "staff" });
  for (const stage of STAGES) {
    await page.goto(`${URL_}?stage=${stage}`);
    await expect(page.getByRole("heading", { name: "Winter Open", level: 1 })).toBeVisible();
    for (const gone of ["Edit details", "Coupons", "Court manager", "Review & publish", "Reactivate"])
      await expect(page.locator("#stage-home .td-row").getByText(gone, { exact: true })).toHaveCount(0);
  }
});

const shots = process.env.STAGE_SHOTS_DIR;
test("review screenshots: five stages and both menus at 390 and 1440", async ({ page }) => {
  test.skip(!shots, "set STAGE_SHOTS_DIR to write the review screenshots");
  mkdirSync(shots!, { recursive: true });
  await setupMock(page);
  for (const [w, h] of [[390, 844], [1440, 900]] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const stage of STAGES) {
      await page.goto(`${URL_}?stage=${stage}`);
      await expect(page.getByRole("heading", { name: "Winter Open", level: 1 })).toBeVisible();
      await page.screenshot({ path: `${shots}/${stage}-${w}.png`, fullPage: true });
      const bar = page.locator("#stage-home");
      await bar.getByRole("button", { name: /Stage:/ }).click();
      await page.screenshot({ path: `${shots}/${stage}-${w}-stage-picker.png` });
      await page.keyboard.press("Escape");
      await bar.getByRole("button", { name: /All tools/ }).click();
      await page.screenshot({ path: `${shots}/${stage}-${w}-all-tools.png` });
      await page.keyboard.press("Escape");
    }
  }
  void reveal;
});

test("on a computer the stage list opens under its own button", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await setupMock(page);
  await page.goto(`${URL_}?stage=signups`);
  const btn = page.locator("#stage-home .st");
  await btn.click();
  const [b, list] = [await btn.boundingBox(), await page.locator("#stage-picker").boundingBox()];
  // The list hangs under its own button. The stage button is the last in the row, so the list
  // may shift left to stay inside the bar; the button must still sit inside the list's width.
  expect(b!.x).toBeGreaterThanOrEqual(list!.x - 3);
  expect(b!.x + b!.width).toBeLessThanOrEqual(list!.x + list!.width + 3);
  expect(list!.y).toBeGreaterThanOrEqual(b!.y + b!.height - 3);
});

for (const w of [390, 1280]) {
  test(`every row button is white; only the open page has the line at ${w}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 900 });
    await setupMock(page);
    // Someone on the waitlist: that button used to turn yellow.
    await page.route("**/rest/v1/event_registrations*", (r) =>
      r.request().method() === "GET" && !r.request().url().includes("withdrawal_requested_at")
        ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ id: "r-1", player_id: "p-1", event_id: "e-1", status: "waitlisted", events: { tournament_id: "t-1" } }]) })
        : r.fallback(),
    );
    const looks = () =>
      page.locator("#stage-home .td-row > *").evaluateAll((els) =>
        els.map((e) => {
          const s = getComputedStyle(e);
          return { look: `${s.backgroundColor} ${s.color} ${s.borderTopColor}`, line: s.boxShadow !== "none" };
        }),
      );
    for (const stage of STAGES) {
      await page.goto(`${URL_}?stage=${stage}`);
      await expect(page.locator("#stage-home")).toBeVisible();
      const home = await looks();
      expect(new Set(home.map((b) => b.look)).size, stage).toBe(1);
      expect(home[0].look).toMatch(/^rgb\(255, 255, 255\)/);
      expect(home.some((b) => b.line)).toBe(false);
    }
    await page.goto(`${URL_}?stage=signups`);
    await page.locator("#stage-home").getByRole("link", { name: /Waitlist/ }).click();
    await expect(page.locator('#stage-home [aria-current="page"]')).toContainText("Waitlist");
    await expect(page.locator('#stage-home [aria-current="page"]')).toContainText("1");
    const open = await looks();
    expect(new Set(open.map((b) => b.look)).size).toBe(1);
    expect(open.map((b) => b.line)).toEqual([false, true, false, false, false]);
  });
}
