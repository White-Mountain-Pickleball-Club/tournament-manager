import { test, expect } from "../fixtures";

// #1268 — one "Need help?" button, never covering page content, and a feedback
// sheet that fits a phone. Public page, populated tournament, no login needed.
// Runs on the iphone/pixel projects (~390px) via the mobile/ testMatch.
const PATH = "/t/e2e-test/loon-preview";

test("tournament page: single help button clears the last content (phone)", async ({ page }) => {
  await page.goto(PATH);
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  const help = page.getByRole("button", { name: /need help\?/i });
  await expect(help, "exactly one Need help? button").toHaveCount(1);
  await expect(page.getByRole("button", { name: "Send feedback" }), "no second launcher").toHaveCount(0);

  const vw = page.viewportSize()!.width;
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(1);

  // Scroll to the very bottom: the last line of content must sit above the button.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const hb = (await help.boundingBox())!;
  expect(hb.x + hb.width, "button right edge on-screen").toBeLessThanOrEqual(vw + 1);
  expect(hb.height, "button is a ≥44px tap target").toBeGreaterThanOrEqual(44);
  const lastBottom = await page.evaluate(() => {
    const main = document.querySelector("main")!;
    const kids = Array.from(main.querySelectorAll("*")).filter(
      (e) => (e as HTMLElement).innerText?.trim() && e.children.length === 0,
    );
    return Math.max(...kids.map((e) => e.getBoundingClientRect().bottom));
  });
  expect(lastBottom, "last content line clears the help button").toBeLessThanOrEqual(hb.y);
});

test("feedback sheet fits the phone and its controls are tappable", async ({ page }) => {
  await page.goto(PATH);
  await page.getByRole("button", { name: /need help\?/i }).click();
  await page.getByRole("button", { name: /send feedback/i }).click();
  const close = page.getByRole("button", { name: "Close feedback" });
  await expect(close).toBeVisible();
  const vw = page.viewportSize()!.width;
  const vh = page.viewportSize()!.height;
  const cb = (await close.boundingBox())!;
  expect(cb.width, "close ≥44px").toBeGreaterThanOrEqual(44);
  expect(cb.height, "close ≥44px").toBeGreaterThanOrEqual(44);
  expect(cb.x + cb.width, "close on-screen").toBeLessThanOrEqual(vw + 1);
  expect(cb.y + cb.height, "close within viewport").toBeLessThanOrEqual(vh + 1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
