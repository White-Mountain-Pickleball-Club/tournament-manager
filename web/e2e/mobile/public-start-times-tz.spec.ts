import { test, expect } from "@playwright/test";

// Start times render in the venue's zone (Eastern), not the device's (#1271,
// D-0047). The browser is forced to Los Angeles; Supabase is mocked at the
// network layer — run with playwright.mock.config.ts.
test.use({ timezoneId: "America/Los_Angeles" });

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo" };
const TOURNAMENT = {
  id: "t-1", organization_id: "org-1", slug: "winter-open", name: "Winter Open",
  status: "published", starts_at: "2026-08-08T12:00:00Z", ends_at: "2026-08-09T12:00:00Z",
  location_name: "Demo Courts", location_address: null, locations: null,
  created_at: T0, updated_at: T0, deleted_at: null,
};
const EV = (id: string, name: string, at: string | null) => ({
  id, name, format: "doubles", gender: "mixed", scheduled_start_at: at,
});

async function shot(page: import("@playwright/test").Page, name: string) {
  const dir = process.env.SHOT_DIR;
  if (dir) await page.screenshot({ path: `${dir}/${process.env.SHOT_PREFIX ?? "after"}-${name}.png`, fullPage: true });
}

test("start times show Eastern time on a non-Eastern device (390px)", async ({ page }) => {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/rest/v1/**", async (route) => {
    const u = route.request().url();
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/tournaments")) return pick([TOURNAMENT]);
    if (u.includes("/events"))
      return pick([
        EV("e-1", "Morning Mixed", "2026-08-08T12:00:00Z"), // 8:00 AM Eastern, 5:00 AM Pacific
        EV("e-2", "Late Night Open", "2026-08-09T03:30:00Z"), // 11:30 PM Aug 8 Eastern, 8:30 PM Pacific
      ]);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ data: { session: null }, session: null, user: null })));

  await page.goto("/t/demo/winter-open/start-times");
  await expect(page.getByText("Morning Mixed")).toBeVisible();
  await shot(page, "390-start-times");
  await expect(page.getByText(/All times are Eastern time/)).toBeVisible();
  await expect(page.getByText("8:00 AM")).toBeVisible();
  await expect(page.getByText("11:30 PM")).toBeVisible();
  await expect(page.getByText("Saturday, August 8").first()).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);

  await page.setViewportSize({ width: 1280, height: 900 });
  await shot(page, "1280-start-times");
});
