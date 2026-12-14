import { test, expect } from "../fixtures";

// #1270 — while the tournament loads, the public page shows its own shape
// (role=status skeleton), fits a phone, and is replaced once data arrives.
// Runs on the iphone/pixel projects (~390px) via the mobile/ testMatch.
const PATH = "/t/e2e-test/loon-preview";

test("tournament page: skeleton shows while loading, fits the phone, then is replaced", async ({ page }) => {
  // Hold every Supabase data request until we release it.
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/rest/v1/**", async (route) => {
    await gate;
    await route.continue();
  });

  await page.goto(PATH, { waitUntil: "domcontentloaded" });
  const status = page.getByRole("status").filter({ hasText: "Loading tournament" });
  await expect(status, "skeleton is announced and visible").toBeVisible();
  await expect(page.getByRole("tablist"), "no real tabs yet").toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal overflow while loading").toBeLessThanOrEqual(1);

  // Tab-track footprint of the skeleton (first child box with 3 segments).
  const skelTop = await status.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);

  release();
  const tabs = page.getByRole("tablist").first();
  await expect(tabs, "real tabs replace the skeleton").toBeVisible({ timeout: 15000 });
  await expect(status, "skeleton is gone").toHaveCount(0);

  const loadedTop = await tabs.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  expect(loadedTop, "tab bar sits below the header band, as the skeleton's does").toBeGreaterThan(skelTop);
  const overflowAfter = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflowAfter, "no horizontal overflow once loaded").toBeLessThanOrEqual(1);
});
