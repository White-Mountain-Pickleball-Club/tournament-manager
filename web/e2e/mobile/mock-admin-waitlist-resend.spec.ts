import { test, expect, type Page } from "@playwright/test";

// Phone check for resending a partner invite from the Waitlist page (#1479).
// Supabase is mocked at the network layer; the send-partner-invite call is captured.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const player = (id: string, first: string, last: string, email: string | null = `${id}@example.com`) => ({
  id, first_name: first, last_name: last, email, phone: null,
});
const reg = (id: string, pid: string, pos: number, first: string) => ({
  id, event_id: "e-1", player_id: pid, status: "waitlisted", partner_status: "pending",
  partner_registration_id: null, event_fee_cents: 0, waitlist_position: pos,
  registered_at: T0, players: player(pid, first, "Player"), events: { tournament_id: "t-1" },
});
const REGS = [reg("r-1", "p-1", 1, "Ada"), reg("r-2", "p-2", 2, "Ben"), reg("r-3", "p-3", 3, "Cara"), reg("r-4", "p-4", 4, "Dee")];
const inv = (id: string, inviter: string, sent: boolean, invitee: ReturnType<typeof player>) => ({
  id, event_id: "e-1", inviter_player_id: inviter, invitee_email: null,
  last_sent_at: sent ? T0 : null, invitee,
});
const INVITES = [
  inv("i-1", "p-1", true, player("p-11", "Dori", "Weeden")),
  inv("i-2", "p-1", true, player("p-12", "Eli", "Second")),
  inv("i-3", "p-2", false, player("p-13", "Held", "Invite")),
  inv("i-4", "p-3", true, player("p-14", "Noemail", "Person", null)),
];

async function mock(page: Page, sendFails = false) {
  const sends: unknown[] = [];
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  const storageKey = `sb-${host.split(".")[0]}-auth-token`;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [storageKey, session] as const);
  await page.route("**/functions/v1/send-partner-invite", async (route) => {
    sends.push(route.request().postDataJSON());
    return sendFails
      ? route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Email provider refused it" }) })
      : route.fulfill(json({ ok: true }));
  });
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const u = req.url();
    if (req.method() !== "GET" && req.method() !== "HEAD" && !u.includes("/rpc/")) return route.fulfill(json([]));
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/rpc/is_event_full")) return route.fulfill(json(true));
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/tournaments")) return pick([{ id: "t-1", name: "Winter Open", slug: "winter-open" }]);
    if (u.includes("/event_registrations")) return pick(REGS);
    if (u.includes("/partner_invites")) return pick(INVITES);
    if (u.includes("/payment_line_items")) return pick([]);
    if (u.includes("/events")) return pick([{ id: "e-1", name: "Mixed Doubles 3.5", format: "doubles", max_teams: 4, scheduled_start_at: null }]);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  return sends;
}

test("resend buttons: per invite, none when held, a note when no email, 44px, no overflow", async ({ page }) => {
  const sends = await mock(page);
  await page.goto("/admin/demo/tournaments/winter-open/waitlist");

  const dori = page.getByRole("button", { name: "Resend invite to Dori Weeden" });
  await expect(dori).toBeVisible();
  await expect(page.getByRole("button", { name: "Resend invite to Eli Second" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Held Invite/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Noemail/ })).toHaveCount(0);
  await expect(page.getByText(/no email address on file/)).toBeVisible();

  expect((await dori.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, "no horizontal overflow").toBeLessThanOrEqual(0);

  await dori.click();
  await expect(page.getByText("Invite sent to p-11@example.com.")).toBeVisible();
  expect(sends).toHaveLength(1);
  expect((sends[0] as { inviteId: string }).inviteId).toBe("i-1");
});

test("a refused send says why", async ({ page }) => {
  await mock(page, true);
  await page.goto("/admin/demo/tournaments/winter-open/waitlist");
  await page.getByRole("button", { name: "Resend invite to Dori Weeden" }).click();
  await expect(page.getByText(/Not sent to Dori Weeden/)).toBeVisible();
});
