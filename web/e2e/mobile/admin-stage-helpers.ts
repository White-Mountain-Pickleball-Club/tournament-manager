import { expect, type Locator, type Page } from "@playwright/test";

// On a phone, All tools is an accordion: only the current stage's group shows its
// tools. Open the group a tool lives in (if it is closed) and return the tool.
export async function reveal(menu: Locator, text: string | RegExp): Promise<Locator> {
  const by = (l: Locator | Page) => (typeof text === "string" ? l.getByText(text, { exact: true }) : l.getByText(text));
  const tool = by(menu).first();
  await expect(tool).toBeAttached();
  if (!(await tool.isVisible())) {
    await menu.locator(".td-g").filter({ has: by(menu.page()) }).locator(".td-gh").click();
  }
  await expect(tool).toBeVisible();
  return tool;
}


// Supabase mocked at the network layer (same approach as mock-admin-stage-home).
const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
export const TOURN = {
  id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", description: "A long description for the phone check.",
  status: "published", starts_at: "2027-01-10T14:00:00Z", ends_at: "2027-01-10T22:00:00Z", registration_closes_at: null,
  location_id: "l-1", accepts_donations: true, created_at: T0, deleted_at: null,
  locations: { name: "Main Gym", address: "1 Court St", court_count: 6 },
};
export const ev = (id: string, name: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, tournament_id: "t-1", name, status, format: "doubles", gender: "mixed", bracket_type: "round_robin",
  max_teams: 8, scheduled_start_at: null, event_fee_cents: 2500, created_at: T0, deleted_at: null, ...extra,
});
const WITHDRAW = [{
  id: "w-1", player_id: "p-1", withdrawal_requested_at: T0, withdrawal_reason: "Injury", entitled_refund_cents: 1000,
  players: { first_name: "Alexandria", last_name: "Wolfeschlegelsteinhausenbergerdorff" }, events: { name: "Mixed Doubles 3.5", event_fee_cents: 2500, tournament_id: "t-1" },
}];

export async function setupMock(
  page: Page,
  opts: { status?: string; role?: string; events?: unknown[]; tournament?: Record<string, unknown>; withdrawals?: boolean } = {},
) {
  const { status = "published", role = "owner", withdrawals = true } = opts;
  const events = opts.events ?? [ev("e-1", "Mixed Doubles 3.5", "draft"), ev("e-2", "Open Doubles 4.0", "active")];
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const u = req.url();
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const head = req.method() === "HEAD";
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (req.method() !== "GET" && !head) return route.fulfill({ status: 204, body: "" });
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role }]);
    if (u.includes("/tournament_change_requests")) return route.fulfill({ status: 200, contentType: "application/json", headers: { "content-range": "0-0/2" }, body: head ? "" : "[]" });
    if (u.includes("withdrawal_requested_at")) return pick(withdrawals ? WITHDRAW : []);
    if (u.includes("/tournaments")) return pick([{ ...TOURN, ...opts.tournament, status }]);
    if (u.includes("/event_registrations")) return pick([]);
    if (u.includes("/event_courts")) return pick([]);
    if (u.includes("/events")) {
      // One event's own pages ask for it by id.
      const id = new URL(u).searchParams.get("id")?.match(/^eq\.(.+)$/)?.[1];
      return pick(id ? events.filter((e) => (e as { id: string }).id === id).map((e) => ({ ...(e as object), tournaments: { ...TOURN, ...opts.tournament, status } })) : events);
    }
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
}
