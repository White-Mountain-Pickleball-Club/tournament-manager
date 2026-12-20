import { test, expect, type Page } from "@playwright/test";

// Phone check for waitlist management: reorder, a waiting doubles pair shown
// as one row, an offered spot with "Take back offer", and the open-spot banner.
// Supabase is mocked at the network layer (placeholder URL, no database) and
// every write is captured so the test can assert what would be sent.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const player = (id: string, first: string, last: string) => ({
  id, first_name: first, last_name: last, email: `${id}@example.com`, phone: null,
});
const reg = (
  id: string, pid: string, pos: number | null, status: string,
  partnerStatus: string, partnerReg: string | null, first: string, last: string,
) => ({
  id, event_id: "e-1", player_id: pid, status, partner_status: partnerStatus,
  partner_registration_id: partnerReg, event_fee_cents: 0, waitlist_position: pos,
  registered_at: T0, players: player(pid, first, last), events: { tournament_id: "t-1" },
});
const REGS = [
  reg("r-o", "p-o", null, "waitlisted_pending_payment", "seeking", null, "Olive", "Offered"),
  reg("r-1", "p-1", 1, "waitlisted", "seeking", null, "Ada", "First"),
  reg("r-2", "p-2", 2, "waitlisted", "confirmed", "r-3", "Ben", "Pair"),
  reg("r-3", "p-3", 2, "waitlisted", "confirmed", "r-2", "Cara", "Pair"),
  reg("r-4", "p-4", 3, "waitlisted", "seeking", null, "Dee", "Last"),
];

type Write = { method: string; url: string; body: unknown };

async function mock(page: Page, opts: { full: boolean; regs?: unknown[] }) {
  const writes: Write[] = [];
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  const storageKey = `sb-${host.split(".")[0]}-auth-token`;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [storageKey, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const u = req.url();
    if (req.method() !== "GET" && req.method() !== "HEAD" && !u.includes("/rpc/")) {
      writes.push({ method: req.method(), url: decodeURIComponent(u), body: req.postDataJSON() });
      return route.fulfill(json([]));
    }
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/rpc/is_event_full")) return route.fulfill(json(opts.full));
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/tournaments")) return pick([{ id: "t-1", name: "Winter Open", slug: "winter-open" }]);
    if (u.includes("/event_registrations")) return pick(opts.regs ?? REGS);
    if (u.includes("/payment_line_items")) return pick([]);
    if (u.includes("/events")) return pick([{ id: "e-1", name: "Mixed Doubles 3.5", format: "doubles", max_teams: 4, scheduled_start_at: null }]);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  return writes;
}

test("pair is one row, reorder renumbers the line, no overflow at 390px", async ({ page }) => {
  const writes = await mock(page, { full: true });
  await page.goto("/admin/demo/tournaments/winter-open/waitlist");

  await expect(page.getByText("Ben Pair & Cara Pair")).toBeVisible();
  await expect(page.getByText("Spot offered · unpaid")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Take back offer" })).toHaveCount(1);
  // Full event → no open-spot banner.
  await expect(page.getByText(/A spot is open/)).toHaveCount(0);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
  await page.screenshot({ path: "test-results/waitlist-manage-390.png", fullPage: true });

  // Move the last player to the top: Dee → 1, Ada → 2, the pair → 3 (both rows).
  await page.getByRole("button", { name: "Move Dee Last to the top" }).click();
  await expect(page.getByText(/Dee Last is now #1/)).toBeVisible();
  const patches = writes.filter((w) => w.method === "PATCH");
  const byPos = (n: number) => patches.filter((w) => (w.body as { waitlist_position?: number }).waitlist_position === n);
  expect(byPos(1).some((w) => w.url.includes("r-4"))).toBe(true);
  expect(byPos(2).some((w) => w.url.includes("r-1"))).toBe(true);
  expect(byPos(3).some((w) => w.url.includes("r-2") && w.url.includes("r-3"))).toBe(true);
});

test("open spot shows a banner offering it to first in line", async ({ page }) => {
  await mock(page, { full: false, regs: REGS.filter((r) => r.status === "waitlisted") });
  await page.goto("/admin/demo/tournaments/winter-open/waitlist");
  const banner = page.getByText(/A spot is open/);
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Ada First");
  await page.screenshot({ path: "test-results/waitlist-open-spot-390.png", fullPage: true });
});

test("take back offer puts them first and renumbers", async ({ page }) => {
  const writes = await mock(page, { full: true });
  await page.goto("/admin/demo/tournaments/winter-open/waitlist");
  await page.getByRole("button", { name: "Take back offer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Take back offer" }).click();
  await expect(page.getByText(/Offer taken back/)).toBeVisible();
  const patches = writes.filter((w) => w.method === "PATCH");
  expect(patches.some((w) => (w.body as { status?: string }).status === "waitlisted" && w.url.includes("r-o"))).toBe(true);
  expect(patches.some((w) => (w.body as { waitlist_position?: number }).waitlist_position === 1 && w.url.includes("r-o"))).toBe(true);
});
