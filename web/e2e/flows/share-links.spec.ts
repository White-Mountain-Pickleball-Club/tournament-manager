/**
 * share-links.spec.ts (#1502) — create a share shortcut, repoint it, and prove
 * a click lands on the NEW target; a turned-off shortcut lands on the
 * tournament page. Desktop only. Needs the share_links migration applied.
 */
import { test, expect, admin, loginAs, SEED } from "../fixtures";

const slug = `e2e-share-${Date.now().toString(36)}`;
const base = `/t/${SEED.orgSlug}/${SEED.tournamentSlug}`;
const db = () => admin();

test.afterAll(async () => {
  await db().from("share_links").delete().eq("slug", slug);
});

test("create → repoint → click lands on the new target; off → tournament page", async ({ page }) => {
  await loginAs(page, SEED.organizerEmail);
  await page.goto(`/admin/${SEED.orgSlug}/tournaments/${SEED.tournamentSlug}/share`);

  await page.getByRole("button", { name: "+ New shortcut" }).click();
  await page.getByLabel(/Name \(the web address\)/).fill(slug);
  await page.getByLabel("Where it goes").selectOption({ label: "Sign-up" });
  await page.getByRole("button", { name: "Create shortcut" }).click();
  await expect(page.getByText(`/s/${slug}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy link" }).first()).toBeVisible();

  // Click → lands on sign-up, and counts.
  await page.goto(`/s/${slug}`);
  await page.waitForURL(`**${base}/register`);

  // Repoint to Results; the same short link now follows.
  await page.goto(`/admin/${SEED.orgSlug}/tournaments/${SEED.tournamentSlug}/share`);
  await page.getByRole("button", { name: "Manage" }).first().click();
  await page.getByRole("menuitem", { name: "Change destination" }).click();
  await page.getByLabel("Where it goes").selectOption({ label: "Brackets & results" });
  await page.getByRole("button", { name: "Save destination" }).click();
  // Wait for the save to land; navigating away first cancels the in-flight update.
  await expect(page.getByText(/Destination changed/)).toBeVisible();
  await page.goto(`/s/${slug}`);
  await page.waitForURL(`**${base}/results`);

  // Turn off → tournament home, never an error.
  await page.goto(`/admin/${SEED.orgSlug}/tournaments/${SEED.tournamentSlug}/share`);
  await page.getByRole("button", { name: "Manage" }).first().click();
  await page.getByRole("menuitem", { name: "Turn off" }).click();
  await expect(page.getByText("Off", { exact: true })).toBeVisible();
  await page.goto(`/s/${slug}`);
  await page.waitForURL((u) => u.pathname === base);

  const { data } = await db().from("share_links").select("click_count").eq("slug", slug).single();
  expect(data?.click_count).toBe(3);
});
