import { test, expect, type Page } from "@playwright/test";

// TV standings board (#1291), with the results feed mocked. On a TV nothing
// can scroll, so every state must fit the screen at a readable size; on a
// phone the same page stacks and scrolls. SHOTS=<dir> also saves screenshots.

const LONG = [
  "Christopher Montgomery", "Alexandria Vanderbilt", "Jo Li", "Sam Ray", "Bartholomew Featherstone",
  "Maximilian Abernathy", "Katherine O'Shaughnessy", "Guadalupe Hernandez-Ruiz", "Pat Kim", "Dana Fox",
];
type M = Record<string, unknown>;
type Opts = { pools: number; perPool: number; played?: number; live?: number; playoff?: "semis" | "gold" | "done"; events?: number; undrawn?: boolean; noSurname?: boolean };

function feed({ pools, perPool, played = 0, live = 0, playoff, events = 1, undrawn, noSurname }: Opts) {
  const n = pools * perPool;
  const players: M[] = [];
  const registrations: M[] = [];
  for (let t = 0; t < n; t++) {
    for (const k of [0, 1]) {
      const [first, ...rest] = LONG[(t * 2 + k) % LONG.length].split(" ");
      const id = `${t}-${k}`;
      players.push({ id: `p${id}`, first_name: first, last_name: noSurname && t === 1 ? (k ? "" : "C") : rest.join(" ") });
      registrations.push({
        id: `r${id}`, event_id: "ev0", player_id: `p${id}`, partner_registration_id: `r${t}-${1 - k}`,
        pool_index: pools > 1 ? (t % pools) + 1 : null, seed: t + 1, registered_at: "2026-12-16T10:00:00Z", status: "paid",
      });
    }
  }
  const matches: M[] = [];
  const add = (stage: string, round: number, position: number, a: number | null, b: number | null, status: string, court: string | null) =>
    matches.push({
      id: `m${matches.length}`, event_id: "ev0", stage, round, position, status, court, label: null, bracket: null, if_necessary: false,
      team_a_reg_id: a == null ? null : `r${a}-0`, team_b_reg_id: b == null ? null : `r${b}-0`,
      team_a_score: status === "completed" ? 11 : null, team_b_score: status === "completed" ? (position * 3) % 10 : null,
      winner_reg_id: status === "completed" ? `r${a}-0` : null,
    });
  if (!undrawn) {
    let i = 0;
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) {
        if (a % pools !== b % pools) continue;
        const status = playoff || i < played ? "completed" : i < played + live ? "in_progress" : "pending";
        add("round_robin", 1 + Math.floor(i / 4), i, a, b, status, status === "in_progress" ? `Court ${(i % 4) + 1}` : null);
        i++;
      }
  }
  if (playoff) {
    const semis = playoff === "semis";
    add("playoff", 1, 0, 0, 3, "completed", null);
    add("playoff", 1, 1, 1, 2, semis ? "in_progress" : "completed", semis ? "Court 2" : null);
    add("playoff", 2, 0, 0, semis ? null : 1, semis ? "pending" : "completed", null);
    add("playoff", 2, 1, 3, semis ? null : 2, playoff === "done" ? "completed" : "pending", null);
  }
  return {
    tournament: { name: "Holiday Party", slug: "party", starts_at: "2026-12-16T05:00:00Z", ends_at: "2026-12-16T05:00:00Z", status: "closed" },
    events: Array.from({ length: events }, (_, i) => ({
      id: `ev${i}`, name: i ? `Bracket ${i + 1}` : "Doubles", format: "doubles", gender: "open", bracket_type: "round_robin", pool_count: pools,
      teams_advancing_to_playoff: 4, playoff_rounds: 2, double_elim_final: "crossover", status: "active", scheduled_start_at: null, schedule_order: i,
    })),
    registrations, players, matches,
  };
}

async function mock(page: Page, get: () => unknown) {
  await page.route("**/rest/v1/rpc/public_tournament_results", (r) => {
    const body = get();
    return body === "fail" ? r.abort() : r.fulfill({ json: body });
  });
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};

// Nothing cut off: every box that clips shows all of its content.
async function expectFits(page: Page) {
  const bad = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main, main *")]
      .filter((e) => e.clientWidth > 1 && (getComputedStyle(e).overflow === "hidden" || e.hasAttribute("data-fit")))
      .filter((e) => e.scrollWidth > e.clientWidth + 2 || (!e.hasAttribute("data-fit") && e.scrollHeight > e.clientHeight + 2))
      .map((e) => `${e.tagName} ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`),
  );
  expect(bad).toEqual([]);
}

const STATES: Record<string, Opts> = {
  "two-pools-mid": { pools: 2, perPool: 5, played: 12, live: 4 },
  "no-surname-live": { pools: 2, perPool: 5, played: 12, live: 4, noSurname: true },
  "no-surname-results": { pools: 2, perPool: 5, played: 20, noSurname: true },
  "no-surname-semifinals": { pools: 2, perPool: 5, playoff: "semis", noSurname: true },
  "two-pools-ready": { pools: 2, perPool: 5 },
  "two-pools-teams": { pools: 2, perPool: 5, undrawn: true },
  "two-pools-results": { pools: 2, perPool: 5, played: 20 },
  "one-pool-12": { pools: 1, perPool: 12, played: 30, live: 4 },
  "four-pools": { pools: 4, perPool: 4, played: 8, live: 3 },
  "semifinals": { pools: 2, perPool: 5, playoff: "semis" },
  "gold-decided": { pools: 2, perPool: 5, playoff: "gold" },
  "finished": { pools: 2, perPool: 5, playoff: "done" },
};

for (const [w, h] of [[1920, 1080], [1280, 720], [960, 540], [3840, 2160]]) {
  test(`every state fits a ${w}x${h} TV and stays readable`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    for (const [name, opts] of Object.entries(STATES)) {
      await page.unrouteAll();
      await mock(page, () => feed(opts));
      await page.goto("/t/wmpc/party/tv");
      await expect(page.getByRole("heading", { name: "Doubles" })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
      await shot(page, `${name}-${w}`);
      await expectFits(page);
      // Team names at least 3% of screen height (about 32px on a 1080p TV).
      const cell = page.locator("tbody td:nth-child(2)").first();
      if (await cell.count()) {
        const px = await cell.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
        console.log(`${name} ${w}: names ${((px / h) * 100).toFixed(1)}% of height`);
        expect(px / h).toBeGreaterThanOrEqual(0.03);
      }
      // The bottom strip is secondary, but still has to read: 1.8% of height.
      const strip = page.locator('section[aria-label="On court now"] [data-fit], section[aria-label="Results"] [data-fit]').first();
      if (await strip.count()) {
        const px = await strip.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
        expect(px / h).toBeGreaterThanOrEqual(0.018);
      }
      await expect(page.getByRole("link", { name: "Sign in" })).toHaveCount(0);
    }
  });
}

test("a new score appears by itself, and a dropped connection keeps the board up", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.clock.install();
  let body: unknown = feed({ pools: 2, perPool: 5, played: 3 });
  await mock(page, () => body);
  await page.goto("/t/wmpc/party/tv");
  await expect(page.getByText("3 of 20 games played")).toBeVisible();
  body = feed({ pools: 2, perPool: 5, played: 4 });
  await page.clock.runFor(16_000);
  await expect(page.getByText("4 of 20 games played")).toBeVisible();
  body = "fail";
  for (let i = 0; i < 4; i++) {
    await page.clock.runFor(15_000);
    await page.waitForTimeout(200);
  }
  await expect(page.getByText(/Not updating\. Last update/)).toBeVisible();
  await expect(page.getByText("4 of 20 games played")).toBeVisible();
  await expectFits(page);
  await shot(page, "stale-1920");
  body = feed({ pools: 2, perPool: 5, played: 5 });
  await page.clock.runFor(16_000);
  await expect(page.getByText("5 of 20 games played")).toBeVisible();
  await expect(page.getByText(/Not updating/)).toHaveCount(0);
});

test("a tournament with several brackets offers a choice, and a number works too", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await mock(page, () => feed({ pools: 2, perPool: 5, played: 3, events: 3 }));
  await page.goto("/t/wmpc/party/tv");
  await shot(page, "picker-1920");
  await page.getByRole("link", { name: "Doubles" }).click();
  await expect(page.getByText("3 of 20 games played")).toBeVisible();
  await page.goto("/t/wmpc/party/tv/2");
  await expect(page.getByRole("heading", { name: "Bracket 2" })).toBeVisible();
});

test("phone: stacks, scrolls down but never sideways, and has a way back", async ({ page }) => {
  for (const [name, opts] of Object.entries(STATES)) {
    await page.unrouteAll();
    await mock(page, () => feed(opts));
    await page.goto("/t/wmpc/party/tv");
    await expect(page.getByRole("heading", { name: "Doubles" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectFits(page);
    const back = await page.getByRole("link", { name: /Back to live results/ }).boundingBox();
    expect(back!.height).toBeGreaterThanOrEqual(44);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-390.png`, fullPage: true });
  }
});

test("live results links each bracket to its TV board", async ({ page }) => {
  await mock(page, () => feed({ pools: 2, perPool: 5, played: 3 }));
  await page.goto("/t/wmpc/party/results");
  const link = page.getByRole("link", { name: "Show Doubles on TV" });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await shot(page, "results-390");
  await link.click();
  await expect(page).toHaveURL(/\/tv\/ev0$/);
});
