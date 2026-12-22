import { test, expect, loginAs, SEED } from "../fixtures";
import type { Page } from "@playwright/test";

// #1349 — the tournament setup wizard and Schedule fit a phone (390px).
// Runs on the iphone/pixel projects via the mobile/ testMatch. Populated state:
// the seeded organizer's tournament has events.

async function noOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${label}: no horizontal overflow`).toBeLessThanOrEqual(1);
}

test("wizard: section list stacks above the form, no overflow (phone)", async ({ page }) => {
  await loginAs(page, SEED.organizerEmail);
  await page.goto(`/admin/${SEED.orgSlug}/tournaments/${SEED.tournamentSlug}/wizard`);
  const rail = page.locator(".wiz-rail").first();
  await expect(rail).toBeVisible();
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await noOverflow(page, "wizard");
  const shell = page.locator(".wiz-shell").first();
  const railBox = (await rail.boundingBox())!;
  const formBox = (await shell.locator(":scope > :not(.wiz-rail)").first().boundingBox())!;
  expect(railBox.y + railBox.height, "rail sits above the form").toBeLessThanOrEqual(formBox.y + 1);
  const vw = page.viewportSize()!.width;
  expect(Math.round(railBox.x + railBox.width), "rail within viewport").toBeLessThanOrEqual(vw + 1);
});

test("schedule: events stack, controls are ≥44px, no overflow (phone)", async ({ page }) => {
  await loginAs(page, SEED.organizerEmail);
  await page.goto(`/admin/${SEED.orgSlug}/tournaments/${SEED.tournamentSlug}/schedule`);
  const table = page.locator(".sched-table").first();
  await expect(table).toBeVisible();
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await noOverflow(page, "schedule");
  const rows = table.locator("tbody tr");
  expect(await rows.count(), "populated: at least one event row").toBeGreaterThan(0);
  const short = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>(".sched-table td button, .sched-table td a"))
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .map((e) => ({ t: (e.textContent || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 30), h: e.getBoundingClientRect().height }))
      .filter((x) => x.h < 43.5),
  );
  expect(short, "Schedule buttons/links shorter than 44px").toEqual([]);
});
