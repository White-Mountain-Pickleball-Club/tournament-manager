import { test, expect, type Page } from "@playwright/test";

// Email > History lists every email sent for the club (#1427): type, person,
// delivery, filter and paging. Supabase is mocked at the network layer.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const LONG = "Wolfeschlegelsteinhausenbergerdorff";
const recip = (id: string, first: string, last: string, x: Record<string, unknown> = {}) => ({
  id, player_id: `p-${id}`, email: `${last.toLowerCase()}@example.com`, status: "sent", resend_email_id: `re-${id}`,
  delivered_at: null, opened_at: null, clicked_at: null, bounced_at: null, complained_at: null, unsubscribed_at: null,
  players: { first_name: first, last_name: last }, ...x,
});
const send = (id: string, kind: string, subject: string, recipients: unknown[]) => ({
  id, kind, subject, sent_at: "2026-12-27T20:54:00Z", recipient_count: recipients.length, recipients,
});
const SENDS = [
  send("b1", "partner_invite", "Kevin O'Donnell wants you as their partner for Social Doubles", [
    recip("1", "Greg", "Boucher", { status: "opened", delivered_at: T0, opened_at: T0 }),
  ]),
  send("b2", "partner_invite", `Dana wants you as their partner for ${LONG}`, [
    recip("2", "Bartholomew", LONG, { resend_email_id: null }),
  ]),
  send("b3", "waitlist_offer", "A spot opened in Social Doubles", [recip("3", "Nora", "New", { bounced_at: T0, delivered_at: T0 })]),
  send("b4", "broadcast", "Registration is open", [
    recip("4", "Ann", LONG, { delivered_at: T0, unsubscribed_at: "2026-12-16T12:00:00Z" }), recip("5", "Bob", "Two", { delivered_at: T0 }),
  ]),
];
const MANY = Array.from({ length: 60 }, (_, i) => send(`m${i}`, "broadcast", `Email ${i + 1}`, [recip(`m${i}`, "Ann", "One")]));

async function open(page: Page, opts: { sends?: typeof SENDS; fail?: () => boolean; query?: string } = {}) {
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const u = new URL(route.request().url());
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    const table = u.pathname.split("/").pop();
    if (table === "organizations") return pick([ORG]);
    if (table === "organization_members") return pick([{ role: "owner" }]);
    if (table === "contact_broadcast_recipients") {
      const id = (u.searchParams.get("broadcast_id") ?? "").replace("eq.", "");
      return pick((opts.sends ?? SENDS).find((b) => b.id === id)?.recipients ?? []);
    }
    if (table === "contact_broadcasts") {
      if (opts.fail?.()) return route.fulfill(json({ message: "boom" }, 400));
      const kind = u.searchParams.get("kind")?.replace("eq.", "");
      const from = Number(u.searchParams.get("offset") ?? 0);
      const rows = (opts.sends ?? SENDS).filter((b) => !kind || b.kind === kind);
      return pick(rows.slice(from, from + Number(u.searchParams.get("limit") ?? 1000)));
    }
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  await page.goto(`/admin/demo/email?tab=history${opts.query ?? ""}`);
}

for (const width of [320, 390, 1280]) {
  test(`every type is listed with who and how it landed, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page);
    const card = (t: string) => page.getByRole("button").filter({ hasText: t });
    await expect(card("Kevin O'Donnell")).toContainText("To Greg Boucher");
    await expect(card("Kevin O'Donnell")).toContainText("Partner invite");
    await expect(card("Kevin O'Donnell")).toContainText("Opened");
    await expect(card("Dana wants")).toContainText("Sent · delivery not tracked");
    await expect(card("A spot opened")).toContainText("Bounced");
    await expect(card("Registration is open")).toContainText("To 2 people");
    await expect(card("Registration is open")).toContainText("2Delivered");
    await card("Dana wants").click();
    await expect(page.getByRole("cell", { name: /Bartholomew/ })).toBeVisible();
    await card("Registration is open").click();
    const pill = page.getByRole("cell").getByText("Unsubscribed", { exact: true });
    await expect(page.getByRole("cell").filter({ hasText: "Unsubscribed" })).toContainText("Dec 16");
    const box = (await pill.boundingBox())!;
    const list = (await page.getByRole("table").locator("..").boundingBox())!;
    expect(box.x + box.width, "status inside its card").toBeLessThanOrEqual(list.x + list.width - 8);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, "no sideways scroll").toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/email-history-${width}.png`, fullPage: true });
  });
}

test("filter by type, keep it in the address, and clear it", async ({ page }) => {
  await open(page);
  await page.getByLabel("Filter by type").selectOption({ label: "Waitlist offer" });
  await expect(page.getByText("Registration is open")).toHaveCount(0);
  await expect(page.getByText("A spot opened in Social Doubles")).toBeVisible();
  await expect(page).toHaveURL(/type=waitlist_offer/);
  await expect(page.getByLabel("Filter by type")).toBeFocused();
  await page.getByLabel("Filter by type").selectOption({ label: "Welcome" });
  await expect(page.getByText("No emails of this type yet.")).toBeVisible();
  await page.getByRole("button", { name: "Show all emails" }).click();
  await expect(page.getByText("Registration is open")).toBeVisible();
});

test("a long history loads 50 at a time", async ({ page }) => {
  await open(page, { sends: MANY });
  await expect(page.getByText("Email 50", { exact: true })).toBeVisible();
  await expect(page.getByText("Email 51", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(page.getByText("Email 60", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
});

test("a failed load is not an empty history, and can be retried", async ({ page }) => {
  let fail = true;
  await open(page, { fail: () => fail });
  await expect(page.getByText("Couldn't load your email history.")).toBeVisible();
  await expect(page.getByText(/No emails/)).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Registration is open")).toBeVisible();
});

test("an empty history points to writing one", async ({ page }) => {
  await open(page, { sends: [] });
  await expect(page.getByText(/^No emails yet\./)).toBeVisible();
  await page.getByRole("button", { name: "Write an email" }).click();
  await expect(page.getByRole("tab", { name: "Compose" })).toHaveAttribute("aria-selected", "true");
});

test("an email that only reached some people says so", async ({ page }) => {
  await open(page, { sends: [{ ...send("p1", "broadcast", "Part way", [recip("1", "Ann", "One")]), recipient_count: 3 }] });
  await expect(page.getByText("Confirmed for 1 of 3 people")).toBeVisible();
});

test("an email that was never confirmed says so; an old untracked one doesn't", async ({ page }) => {
  await open(page, { sends: [
    { ...send("u1", "broadcast", "No answer", []), recipient_count: 3, sent_at: "2026-12-29T10:00:00Z" },
    { ...send("u2", "broadcast", "Long ago", []), recipient_count: 2, sent_at: "2026-06-01T10:00:00Z" },
  ] });
  await expect(page.getByText("Not confirmed. May have gone to 3 people")).toBeVisible();
  await expect(page.getByText("To 2 people")).toBeVisible();
});
