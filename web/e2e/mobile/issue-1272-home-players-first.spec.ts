import { test, expect } from "../fixtures";

// #1272 — home page leads with the tournaments (players first); the organizer
// CTA sits lower. Public page, no login. Runs on the iphone/pixel projects (~390px).
test("home: tournaments lead the first screen, organizer CTA is tappable (phone)", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  const vh = page.viewportSize()!.height;

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(1);

  const h1 = page.getByRole("heading", { level: 1, name: "Upcoming Tournaments" });
  await expect(h1).toHaveCount(1);
  const hb = (await h1.boundingBox())!;
  expect(hb.y + hb.height, "h1 in first viewport").toBeLessThanOrEqual(vh);

  const card = page.locator('main a[href^="/t/"]').first();
  await expect(card, "a tournament card renders").toBeVisible();
  const cb = (await card.boundingBox())!;
  expect(cb.y, "first card starts in first viewport").toBeLessThan(vh);

  const cta = page.getByRole("link", { name: "For organizers" }).first();
  await cta.scrollIntoViewIfNeeded();
  const ob = (await cta.boundingBox())!;
  expect(ob.height, "organizer CTA ≥44px tap target").toBeGreaterThanOrEqual(44);
  expect(ob.x + ob.width, "CTA on-screen").toBeLessThanOrEqual(page.viewportSize()!.width + 1);
});
