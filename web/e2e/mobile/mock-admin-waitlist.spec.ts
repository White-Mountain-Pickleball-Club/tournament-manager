import { test, expect } from "@playwright/test";

// Phone check for the admin waitlist page (issue #1312, D-0047): a held-invite
// row ("Invite to … goes out when … pays") beside a seeking row and a plain row,
// with a long name. Supabase is mocked at the network layer and a fake session
// is seeded into localStorage under the key for E2E_SUPABASE_URL (the nightly
// run hits the deployed app, whose key is not the local "sb-127" one) — runs under
// playwright.mock.config.ts and the nightly playwright.config.ts alike.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const LONG = "Bartholomew-Featherstonehaugh Wolfeschlegelsteinhausenbergerdorff";
const player = (id: string, first: string, last: string) => ({
  id, first_name: first, last_name: last, email: `${id}@example.com`, phone: null,
});
const reg = (id: string, pid: string, pos: number, partner: string, p: ReturnType<typeof player>) => ({
  id, event_id: "e-1", player_id: pid, status: "waitlisted", partner_status: partner,
  waitlist_position: pos, registered_at: T0, players: p, events: { tournament_id: "t-1" },
});
const REGS = [
  reg("r-1", "p-1", 1, "seeking", player("p-1", "Alexandria", LONG)),
  reg("r-2", "p-2", 2, "seeking", player("p-2", "Sam", "Seeker")),
  reg("r-3", "p-3", 3, "none", player("p-3", "Pat", "Plain")),
];

test.beforeEach(async ({ page }) => {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  // supabase-js keys the stored session by the first label of the project host
  // ("127" locally, the project ref on the deployed app the nightly run hits).
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  const storageKey = `sb-${host.split(".")[0]}-auth-token`;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [storageKey, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const u = route.request().url();
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/tournaments")) return pick([{ id: "t-1", name: "Winter Open", slug: "winter-open" }]);
    if (u.includes("/event_registrations")) return pick(REGS);
    if (u.includes("/partner_invites")) return pick([{ event_id: "e-1", inviter_player_id: "p-1", invitee_email: null, invitee: player("p-9", "Christopher", LONG) }]);
    if (u.includes("/events")) return pick([{ id: "e-1", name: "Mixed Doubles 3.5", format: "doubles", max_teams: 2, scheduled_start_at: null }]);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
});

test("held-invite row wraps at 390px, no overflow", async ({ page }) => {
  await page.goto("/admin/demo/tournaments/winter-open/waitlist");
  const held = page.getByText(/Invite to Christopher .* goes out when Alexandria pays/);
  await expect(held).toHaveCount(1);
  await expect(held).toBeVisible();
  await expect(page.getByText("Looking for a partner")).toHaveCount(1);

  const vw = page.viewportSize()!.width;
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);
  const box = (await held.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(Math.round(box.x + box.width)).toBeLessThanOrEqual(vw);
});
