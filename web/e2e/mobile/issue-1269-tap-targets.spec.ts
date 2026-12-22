import { test, expect } from "../fixtures";
import type { Page } from "@playwright/test";

// #1269 — darker control outlines + fingertip-sized (≥44px) tap targets on the
// public pages. Runs on the iphone/pixel projects (~390px) via the mobile/
// testMatch. No login needed.

async function noOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(1);
}

// Every visible text-like input / select must be ≥44px tall.
async function assertFieldsTall(page: Page) {
  const short = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("input, select, textarea"))
      .filter((e) => {
        const t = (e as HTMLInputElement).type;
        if (["checkbox", "radio", "range", "color", "file", "hidden"].includes(t)) return false;
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden";
      })
      .map((e) => ({ id: e.id || (e as HTMLInputElement).name || e.tagName, h: e.getBoundingClientRect().height }))
      .filter((x) => x.h < 43.5),
  );
  expect(short, "visible inputs/selects shorter than 44px").toEqual([]);
}

async function assertTall(page: Page, name: RegExp, role: "button" | "link" | "radio") {
  const el = page.getByRole(role, { name }).first();
  await expect(el, `${name} visible`).toBeVisible();
  const box = (await el.boundingBox())!;
  expect(box.height, `${name} is a ≥44px tap target`).toBeGreaterThanOrEqual(43.5);
}

test("/login: fields and sign-in controls are ≥44px, no overflow (phone)", async ({ page }) => {
  await page.goto("/login");
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await noOverflow(page);
  await assertFieldsTall(page);
  await assertTall(page, /^create account$/i, "radio");
  await assertTall(page, /^sign in$/i, "radio");
  const submit = page.locator("form button[type=submit]").first();
  expect((await submit.boundingBox())!.height, "primary submit ≥44px").toBeGreaterThanOrEqual(43.5);
  await assertTall(page, /continue with google/i, "button");

  await page.getByRole("radio", { name: /^sign in$/i }).click();
  await expect(page.getByRole("button", { name: /forgot password/i })).toBeVisible();
  await assertFieldsTall(page);
  await assertTall(page, /forgot password/i, "button");
  const signInSubmit = page.locator("form button[type=submit]").first();
  expect((await signInSubmit.boundingBox())!.height, "Sign in submit ≥44px").toBeGreaterThanOrEqual(43.5);
  await noOverflow(page);
});

test("/: public home has no overflow and ≥44px fields (phone)", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await noOverflow(page);
  await assertFieldsTall(page);
});
