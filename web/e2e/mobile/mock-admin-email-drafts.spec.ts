import { test, expect, type Page } from "@playwright/test";

// Email > Drafts (#1438): save, reopen, delete and send. Supabase is mocked at
// the network layer and anything unmocked is refused, so no email can go out.

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", contact_email: "club@example.com", created_at: T0, updated_at: T0, deleted_at: null };
const PEOPLE = [["p-1", "Ann", "One"], ["p-2", "Bob", "Two"], ["p-3", "Cy", "Three"]].map(([id, first_name, last_name]) => ({
  id, first_name, last_name, email: `${first_name.toLowerCase()}@example.com`, phone: null, city: null, state: null,
}));
type Draft = Record<string, unknown> & { id: string; updated_at: string };
const draft = (id: string, x: Record<string, unknown> = {}): Draft => ({
  id, organization_id: "org-1", subject: "Race team reminder", body: "Bring water.\nSee you there.", body_is_html: false,
  reply_to: "ron@example.com", excluded_player_ids: ["p-2"], known_player_ids: ["p-1", "p-2", "p-3"], recipient_filters: { source: "all", addedSince: "", search: "" },
  attachment_names: [], send_started_at: null, created_by: "u-1", created_at: T0, updated_at: "2026-12-20T10:00:00.000001+00:00", ...x,
});
type Mock = {
  drafts: Draft[];
  sends: Record<string, unknown>[];
  people: typeof PEOPLE;
  failNext: { method: string; status?: number } | null;
  /** Every read, or one draft's. */
  failReads?: boolean | string;
  sendReply: { status: number; body: unknown } | null;
  /** Runs when a send reaches the server. */
  onSend?: () => void | Promise<void>;
  /** Runs before a drafts call is answered; holds it until it resolves. */
  onCall?: (method: string, id: string | null) => Promise<void> | undefined;
  /** Holds a save until it resolves. */
  onSave?: () => Promise<void>;
};

async function open(page: Page, drafts: Draft[] = [], query = "", people = PEOPLE): Promise<Mock> {
  const m: Mock = { drafts, sends: [], people, failNext: null, sendReply: null };
  let n = 0;
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  await page.route(/\/(rest|auth|functions|storage|realtime)\/v1\//, (r) => r.abort());
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  await page.route("**/functions/v1/send-contact-broadcast", async (route) => {
    const body = route.request().postDataJSON();
    m.sends.push(body);
    await m.onSend?.();
    const r = m.sendReply ?? { status: 200, body: body.test ? { test: true, sent: 1, failed: [] } : { broadcastId: "b", recipientCount: body.playerIds.length, sent: body.playerIds.length } };
    return route.fulfill(json(r.body, r.status));
  });
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    const table = u.pathname.split("/").pop();
    if (table === "organizations") return pick([ORG]);
    if (table === "organization_members") return pick([{ role: "staff" }]);
    if (table === "organization_contacts") return pick(m.people.map((p) => ({ player_id: p.id, source: "import", unsubscribed_at: null, created_at: T0 })));
    if (table === "players") return pick(m.people);
    if (table !== "email_drafts") return pick([]);
    const method = req.method();
    const eqId = u.searchParams.get("id")?.replace("eq.", "") ?? null;
    await m.onCall?.(method, eqId);
    if (method === "POST" || method === "PATCH") await m.onSave?.();
    if (m.failNext?.method === method) {
      m.failNext = null;
      return route.fulfill(json({ message: "boom" }, 400));
    }
    const eq = (k: string) => u.searchParams.get(k)?.replace(/^eq\./, "");
    const hits = m.drafts.filter((d) => (!eq("id") || d.id === eq("id")) && (!eq("updated_at") || d.updated_at === eq("updated_at")));
    const stamp = () => `2026-12-27T10:00:00.${String(++n).padStart(6, "0")}+00:00`;
    if (method === "GET") return m.failReads === true || (eqId && m.failReads === eqId) ? route.fulfill(json({ message: "boom" }, 400)) : pick(hits);
    if (method === "POST") {
      const d = draft(`new-${++n}`, { ...req.postDataJSON(), updated_at: stamp() });
      m.drafts.push(d);
      return route.fulfill(json(single ? d : [d], 201));
    }
    if (method === "PATCH") {
      for (const d of hits) Object.assign(d, req.postDataJSON(), { updated_at: stamp() });
      return pick(hits);
    }
    m.drafts.splice(0, m.drafts.length, ...m.drafts.filter((d) => !hits.includes(d)));
    return pick(hits);
  });
  await page.goto(`/admin/demo/email${query}`);
  await expect(page.getByRole("tab", { name: "Compose" })).toBeVisible();
  return m;
}
const subject = (p: Page) => p.getByLabel("Subject");
const message = (p: Page) => p.getByLabel("Message", { exact: true });
const btn = (p: Page, name: string | RegExp) => p.getByRole("button", { name });
const tab = (p: Page, name: string) => p.getByRole("tab", { name, exact: true });
const askDeleteSent = (p: Page) =>
  p.getByRole("alert").filter({ hasText: "still listed" }).getByRole("button", { name: /^Delete/ }).click();
const deleteSent = async (p: Page) => {
  await askDeleteSent(p);
  await p.getByRole("dialog").getByRole("button", { name: "Delete draft" }).click();
};
const confirmSend = async (p: Page) => {
  await p.getByLabel(/I have permission/).check();
  await btn(p, /^Send to/).click();
  await btn(p, "Send now").click();
};

for (const width of [320, 390, 430, 1280]) {
  test(`every screen fits, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const fits = async (name: string) => {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over, `no sideways scroll: ${name}`).toBeLessThanOrEqual(0);
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("[role=tabpanel] button, [role=tablist] button, [role=tabpanel] input:not([type=checkbox]):not([type=file]), [role=tabpanel] select, [role=dialog] button")]
          .filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).map((e) => e.textContent || e.id));
      expect(small, `44px targets: ${name}`).toEqual([]);
      await page.screenshot({ path: `test-results/email-drafts-${name}-${width}.png`, fullPage: true });
    };
    const long = "Wolfeschlegelsteinhausenbergerdorff".repeat(3);
    await open(page, [
      draft("d1", { attachment_names: ["race-team-schedule-and-parking-map.pdf"] }),
      draft("d2", { subject: long, body: `<p>${long}</p>`, body_is_html: true, send_started_at: T0 }),
      draft("d3", { subject: "", body: "" }),
    ], "?tab=drafts");
    await expect(page.getByText("No subject")).toBeVisible();
    await fits("list");
    await btn(page, "Delete draft: Race team reminder").click();
    await fits("delete");
    await btn(page, "Keep draft").click();
    await btn(page, /^Race team reminder/).click();
    await expect(page.getByText(/This draft had race-team/)).toBeVisible();
    await btn(page, "Review recipients").click();
    await fits("compose");
    await subject(page).fill("Changed");
    await btn(page, "New email").click();
    await expect(page.getByRole("dialog")).toContainText("Save your changes first?");
    await fits("unsaved");
    await btn(page, "Don't save").click();
    await tab(page, "Drafts").click();
    await btn(page, new RegExp(`^${long}`)).click();
    await expect(page.getByText(/This may already have been sent/)).toBeVisible();
    await fits("maybe-sent");
  });
}

test("save, refresh, reopen: everything comes back", async ({ page }) => {
  const m = await open(page);
  await expect(page.getByText("Write a subject or message to save a draft.")).toBeVisible();
  await subject(page).fill("Spring league");
  await message(page).fill("<p>Hello</p>");
  await tab(page, "HTML").click();
  await page.getByLabel("Reply-to address").fill("me@example.com");
  await page.getByLabel("Filter by source").selectOption("import");
  await btn(page, "Review recipients").click();
  await btn(page, "Remove").first().click();
  await btn(page, "Save draft").click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await expect(page).toHaveURL(/draft=new-/);
  expect(m.drafts).toHaveLength(1);
  await page.reload();
  await expect(subject(page)).toHaveValue("Spring league");
  await expect(message(page)).toHaveValue("<p>Hello</p>");
  await expect(tab(page, "HTML")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Reply-to address")).toHaveValue("me@example.com");
  await expect(page.getByLabel("Filter by source")).toHaveValue("import");
  await expect(page.getByText("1 removed")).toBeVisible();
  await expect(btn(page, "Send to 2 contacts")).toBeVisible();
  // Saving again changes the same draft.
  await subject(page).fill("Spring league 2");
  await btn(page, "Save draft").click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  expect(m.drafts.map((d) => d.subject)).toEqual(["Spring league 2"]);
  expect(m.sends).toHaveLength(0);
});

test("changing tab keeps the words; the empty list points to writing", async ({ page }) => {
  await open(page);
  await subject(page).fill("Half written");
  await tab(page, "History").click();
  await expect(page.getByText(/^No emails yet\./)).toBeVisible();
  await tab(page, "Drafts").click();
  await expect(page.getByText(/^No drafts yet\./)).toBeVisible();
  await btn(page, "Write an email").click();
  await expect(subject(page)).toHaveValue("Half written");
});

test("delete asks first, and a failed delete keeps the draft", async ({ page }) => {
  const m = await open(page, [draft("d1"), draft("d2", { subject: "Other" })], "?tab=drafts");
  await btn(page, "Delete draft: Race team reminder").click();
  await btn(page, "Keep draft").click();
  expect(m.drafts).toHaveLength(2);
  m.failNext = { method: "DELETE" };
  await btn(page, "Delete draft: Race team reminder").click();
  await btn(page, "Delete draft").last().click();
  await expect(page.getByText(/Couldn't delete this draft/)).toBeVisible();
  expect(m.drafts).toHaveLength(2);
  await btn(page, "Delete draft: Race team reminder").click();
  await btn(page, "Delete draft").last().click();
  await expect(page.getByText("Draft deleted.")).toBeVisible();
  await expect(btn(page, /^Race team reminder/)).toHaveCount(0);
  expect(m.drafts.map((d) => d.id)).toEqual(["d2"]);
});

test("sending a draft claims it, sends once, and removes it", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  await subject(page).fill("Edited, not saved");
  let claimed: unknown;
  m.onSend = () => {
    claimed = m.drafts[0]?.send_started_at;
  };
  await confirmSend(page);
  await expect(page.getByText(/being sent to 2 contacts/)).toBeInViewport();
  expect(claimed).toBeTruthy();
  expect(m.sends).toHaveLength(1);
  expect(m.sends[0]).toMatchObject({ subject: "Edited, not saved", playerIds: expect.arrayContaining(["p-1", "p-3"]) });
  expect(m.sends[0].playerIds).not.toContain("p-2");
  expect(m.drafts).toHaveLength(0);
  await expect(subject(page)).toHaveValue("");
  await expect(page).not.toHaveURL(/draft=/);
});

test("a draft someone else changed or sent is not sent or overwritten", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  await subject(page).fill("Mine");
  Object.assign(m.drafts[0], { subject: "Theirs", updated_at: "2026-12-26T00:00:00.000001+00:00" });
  await btn(page, "Save draft").click();
  await expect(page.getByRole("dialog")).toContainText("Someone changed this draft");
  await btn(page, "Keep editing").click();
  await expect(subject(page)).toHaveValue("Mine");
  m.drafts.splice(0);
  await confirmSend(page);
  await expect(page.getByRole("dialog")).toContainText("This draft was sent or deleted");
  await expect(page.getByRole("dialog")).toContainText("Nothing was sent just now.");
  expect(m.sends).toHaveLength(0);
  await btn(page, "Save as new draft").click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  expect(m.drafts.map((d) => d.subject)).toEqual(["Mine"]);
  expect(m.drafts[0].send_started_at, "the other copy may have gone out").toBeTruthy();
  await expect(page.getByText(/may already have been sent/)).toBeVisible();
});

test("a refused send frees the draft; an unclear one marks it", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  m.sendReply = { status: 400, body: { error: "no_recipients" } };
  await confirmSend(page);
  await expect(page.getByText(/Nothing was sent\./)).toBeVisible();
  expect(m.drafts[0].send_started_at).toBeNull();
  m.sendReply = { status: 500, body: { error: "internal_error" } };
  await btn(page, /^Send to/).click();
  await btn(page, "Send now").click();
  await expect(page.getByText(/may have gone out/)).toBeVisible();
  await expect(page.getByText(/internal_error/)).toHaveCount(0);
  // A later refusal doesn't wipe the doubt the unclear send left.
  m.sendReply = { status: 502, body: { error: "Resend rejected the send — no emails went out. resend POST /emails/batch → 403: The example.com domain is not verified." } };
  await btn(page, /^Send to/).click();
  await expect(page.getByRole("dialog")).toContainText("Some people may already have this email.");
  await btn(page, "Send now").click();
  await expect(page.getByText(/The email service refused this email\. Try again\..*Nothing was sent\./)).toBeVisible();
  await expect(page.getByText(/Resend|domain/)).toHaveCount(0);
  expect(m.drafts[0].send_started_at).toBeTruthy();
  await tab(page, "Drafts").click();
  await expect(page.getByText(/May already have been sent/)).toBeVisible();
});

test("sent, but the draft could not be removed", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  m.failNext = { method: "DELETE" };
  await confirmSend(page);
  await expect(page.getByText(/was sent to 2 contacts, but its draft is still listed/)).toBeVisible();
  m.failNext = { method: "DELETE" };
  await deleteSent(page);
  await expect(page.getByText("Couldn't delete it. Try again.")).toBeVisible();
  await tab(page, "Drafts").click();
  await expect(btn(page, /^Race team reminder/)).toBeVisible();
  await deleteSent(page);
  await expect(page.getByText(/still listed/)).toHaveCount(0);
  await expect(page.getByText(/^No drafts yet\./)).toBeVisible();
  expect(m.drafts).toHaveLength(0);
});

test("unsaved words are asked about, on links too", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  await message(page).fill("New words");
  await page.evaluate(() => {
    const a = document.createElement("a");
    a.href = "/admin/demo/tournaments";
    a.textContent = "Elsewhere";
    document.querySelector("[role=tabpanel]")!.prepend(a);
  });
  await page.getByRole("link", { name: "Elsewhere" }).click();
  await btn(page, "Keep editing").click();
  await expect(message(page)).toHaveValue("New words");
  m.failNext = { method: "PATCH" };
  await btn(page, "New email").click();
  await page.getByRole("dialog").getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText(/Couldn't save\. Your words are still here/)).toBeVisible();
  await expect(message(page)).toHaveValue("New words");
  await btn(page, "New email").click();
  await page.getByRole("dialog").getByRole("button", { name: "Save draft" }).click();
  await expect(message(page)).toHaveValue("");
  expect(m.drafts[0].body).toBe("New words");
});

test("a list or draft that won't load says so, and can be retried", async ({ page }) => {
  const m = await open(page, [draft("d1")]);
  m.failReads = true;
  await tab(page, "Drafts").click();
  await expect(page.getByText("Couldn't load your drafts.")).toBeVisible();
  m.failReads = false;
  await btn(page, "Try again").click();
  await expect(btn(page, /^Race team reminder/)).toBeVisible();
  m.failReads = true;
  await btn(page, /^Race team reminder/).click();
  await expect(page.getByText("Couldn't open this draft.")).toBeVisible();
  m.failReads = false;
  await btn(page, "Try again").click();
  await expect(subject(page)).toHaveValue("Race team reminder");
  await page.goto("/admin/demo/email?draft=gone");
  await expect(page.getByText("This draft was sent or deleted.")).toBeVisible();
  await btn(page, "Write an email").click();
  await expect(subject(page)).toHaveValue("");
});

// The shape of the first real one: a 14.6 KB HTML body with 16 people removed,
// and someone registering between saving and sending.
for (const width of [320, 390, 1280]) {
  test(`a real-size HTML draft keeps its 16 removed people, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const person = (i: number) => ({ ...PEOPLE[0], id: `r-${i}`, first_name: `Player${i}`, last_name: "Test", email: `player${i}@example.com` });
    const people = Array.from({ length: 60 }, (_, i) => person(i));
    const row = '<tr><td style="padding:12px;font-family:Arial">Caf\u00e9 &amp; courts \u2014 "bring water" 100% <a href="https://example.com/?a=1&b=2">map</a></td></tr>\n';
    const html = `<table width="100%"><!-- <b>x</b> -->${row.repeat(200)}`.slice(0, 14_600 - 8) + "</table>";
    const m = await open(page, [], "", people);
    await tab(page, "HTML").click();
    await subject(page).fill("Loon Race Team reminder");
    await message(page).fill(html);
    await btn(page, "Review recipients").click();
    for (let i = 0; i < 16; i++) await page.getByRole("button", { name: "Remove", exact: true }).first().click();
    await expect(page.getByText("16 removed")).toBeVisible();
    await btn(page, "Save draft").click();
    await expect(page.getByText("Draft saved.")).toBeVisible();
    expect(m.drafts[0].body).toBe(html);
    const removed = m.drafts[0].excluded_player_ids as string[];
    expect(removed).toHaveLength(16);

    m.people = [...people, person(60), person(61)];
    await tab(page, "Drafts").click();
    await btn(page, /^Loon Race Team reminder/).click();
    await page.reload();
    await expect(message(page)).toHaveValue(html);
    await expect(page.getByText("16 removed")).toBeVisible();
    await expect(page.getByText(/2 new people are on this list/)).toContainText("Player60 Test and Player61 Test");
    await expect(btn(page, "Send to 44 contacts")).toBeVisible();
    // Saving without deciding doesn't let them in.
    await subject(page).fill("Loon Race Team reminder!");
    await btn(page, "Save draft").click();
    await expect(page.getByText("Draft saved.")).toBeVisible();
    await page.reload();
    await expect(page.getByText(/2 new people are on this list/)).toBeVisible();
    await btn(page, "Review recipients").click();
    await page.screenshot({ path: `test-results/email-drafts-new-people-${width}.png`, fullPage: true });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, "no sideways scroll").toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Add", exact: true }).first().click();
    await expect(page.getByText(/1 new person is on this list/)).toBeVisible();
    await page.getByLabel(/I have permission/).check();
    await btn(page, "Send to 45 contacts").click();
    await expect(page.getByRole("dialog")).toContainText("1 new person isn't included.");
    await btn(page, "Send now").click();
    await expect(page.getByText(/being sent to 45 contacts/)).toBeVisible();
    expect(m.sends).toHaveLength(1);
    expect(m.sends[0]).toMatchObject({ body: html, bodyIsHtml: true });
    const to = m.sends[0].playerIds as string[];
    expect(to.filter((id) => removed.includes(id))).toEqual([]);
    expect(to).toHaveLength(45);
    expect(m.drafts).toHaveLength(0);
  });
}

for (const width of [320, 390]) {
  test(`many new people stay short at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const people = Array.from({ length: 150 }, (_, i) => ({ ...PEOPLE[0], id: `n-${i}`, first_name: `Newperson${i}`, last_name: "Lastname", email: `n${i}@example.com` }));
    await open(page, [draft("d1")], "?draft=d1", [...PEOPLE, ...people]);
    const panel = page.getByText(/150 new people are on this list/);
    await expect(panel).toContainText("147 more");
    await expect(btn(page, "Leave all out")).toBeVisible();
    // The panel, buttons included, is well under half a phone screen.
    expect((await panel.boundingBox())!.height).toBeLessThan(300);
    await page.screenshot({ path: `test-results/email-drafts-many-new-${width}.png` });
  });
}

test("a send that stops part-way gives the count once", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  await page.locator('input[type="file"]').setInputFiles({ name: "map.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  m.onSend = () => {
    m.sendReply = m.sends.length === 1
      ? { status: 200, body: { broadcastId: "b", recipientCount: 2, sent: 1, nextCursor: 1 } }
      : { status: 500, body: { error: "internal_error" } };
  };
  await confirmSend(page);
  await expect(page.getByText(/At least 1 of 2 emails went out\. Check History/)).toBeVisible();
  await expect(page.getByText(/may have gone out/)).toHaveCount(0);
  expect(m.drafts[0].send_started_at).toBeTruthy();
});

for (const saved of [true, false]) {
  test(`some emails failed: a ${saved ? "saved" : "never saved"} email stays, with a warning`, async ({ page }) => {
    const m = await open(page, saved ? [draft("d1")] : [], saved ? "?draft=d1" : "");
    m.sendReply = { status: 200, body: { broadcastId: "b", recipientCount: 3, sent: 1, failed: 2 } };
    if (!saved) {
      await subject(page).fill("Race team reminder");
      await message(page).fill("Bring water");
    }
    const words = await message(page).inputValue();
    await confirmSend(page);
    const warning = page.getByText(/2 of 3 emails failed\. The other 1 went out\./);
    await expect(warning).toBeInViewport();
    await expect(page.getByText(/being sent to/)).toHaveCount(0);
    await expect(message(page)).toHaveValue(words);
    await page.screenshot({ path: `test-results/email-drafts-some-failed-${saved}.png` });
    if (!saved) await btn(page, "Save draft").click();
    await expect(warning).toBeVisible();
    await expect.poll(() => m.drafts.length).toBe(1);
    await expect.poll(() => m.drafts[0].send_started_at).toBeTruthy();
    await btn(page, /^Send to/).click();
    await expect(page.getByRole("dialog")).toContainText("Some people may already have this email.");
    await btn(page, "Cancel").click();
    await btn(page, "Open History").click();
    await expect(tab(page, "History")).toHaveAttribute("aria-selected", "true");
  });
}

for (const failed of [0, 1]) {
  test(`a second send says how it went while an earlier draft is still listed (${failed} failed)`, async ({ page }) => {
    const m = await open(page, [draft("d1")], "?draft=d1");
    m.failNext = { method: "DELETE" };
    await confirmSend(page);
    const leftover = page.getByText(/was sent to 2 contacts, but its draft is still listed/);
    await expect(leftover).toBeInViewport();
    await expect(page.getByText(/being sent to/)).toHaveCount(0);
    m.sendReply = { status: 200, body: { broadcastId: "b2", recipientCount: 2, sent: 2 - failed, failed } };
    await subject(page).fill("Second");
    await message(page).fill("Hello");
    await confirmSend(page);
    await expect(page.getByText(failed ? /1 of 2 emails failed/ : /being sent to 2 contacts/)).toBeInViewport();
    await expect(leftover).toBeVisible();
    await deleteSent(page);
    await expect(page.getByText(/^Draft “.*” deleted\.$/)).toBeVisible();
    await expect(leftover).toHaveCount(0);
  });
}

test("nothing can be left or changed while an email is sending", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  let release = () => {};
  m.onSend = () => new Promise<void>((r) => (release = r));
  m.sendReply = { status: 200, body: { broadcastId: "b", recipientCount: 3, sent: 1, failed: 2 } };
  await confirmSend(page);
  await expect.poll(() => m.sends.length).toBe(1);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Keep this page open until it finishes.");
  await page.screenshot({ path: "test-results/email-drafts-sending.png" });
  for (const key of ["Escape", "Tab", "Enter"]) await page.keyboard.press(key);
  await page.mouse.click(5, 300);
  await expect(tab(page, "Drafts").click({ timeout: 700 })).rejects.toThrow();
  await expect(dialog).toBeVisible();
  release();
  await expect(dialog).toHaveCount(0);
  const notice = page.getByText(/2 of 3 emails failed/);
  await expect(notice).toBeInViewport();
  // The same result a second time is shown again; a refusal replaces it.
  m.onSend = undefined;
  await btn(page, /^Send to/).click();
  await btn(page, "Send now").click();
  await expect.poll(() => m.sends.length).toBe(2);
  await expect(dialog).toHaveCount(0);
  await expect(notice).toBeInViewport();
  m.sendReply = { status: 400, body: { error: "no_recipients" } };
  await btn(page, /^Send to/).click();
  await btn(page, "Send now").click();
  await expect(page.getByText(/Nothing was sent\./)).toBeInViewport();
  await expect(notice).toHaveCount(0);
  await btn(page, "New email").click();
  await expect(subject(page)).toHaveValue("");
  await expect(page.getByText(/may already have been sent/i)).toHaveCount(0);
});

test("removing a leftover draft that is open clears the form; a changed one is kept", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  const leftover = page.getByText(/still listed/);
  m.failNext = { method: "DELETE" };
  await confirmSend(page);
  await tab(page, "Drafts").click();
  await btn(page, /^Race team reminder/).click();
  await expect(subject(page)).toHaveValue("Race team reminder");
  await deleteSent(page);
  await expect(page.getByText(/^Draft “.*” deleted\.$/)).toBeVisible();
  await expect(subject(page)).toHaveValue("");
  await expect(page).not.toHaveURL(/draft=/);

  m.drafts.push(draft("d2", { subject: "Another" }));
  await tab(page, "Drafts").click();
  await btn(page, /^Another/).click();
  m.failNext = { method: "DELETE" };
  await confirmSend(page);
  await expect(leftover).toBeVisible();
  Object.assign(m.drafts[0], { updated_at: "2026-12-28T10:00:00.000001+00:00", subject: "Another, renamed" });
  await deleteSent(page);
  await expect(page.getByText(/Someone changed it since/)).toBeVisible();
  // Asks about the draft as it is now, and a failed try keeps the warning.
  await askDeleteSent(page);
  await expect(page.getByRole("dialog")).toContainText("“Another, renamed”");
  m.failNext = { method: "DELETE" };
  await page.getByRole("dialog").getByRole("button", { name: "Delete draft" }).click();
  await expect(page.getByText("Couldn't delete it. Try again.")).toBeVisible();
  await expect(page.getByText(/“Another” was sent.*Someone changed it since/)).toBeVisible();
  await btn(page, "Open draft").click();
  await expect(subject(page)).toHaveValue("Another, renamed");
  await subject(page).fill("Another, edited");
  await btn(page, "Save draft").click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await expect(leftover).toHaveCount(0);
});

test("saving as new from the Drafts tab opens the new draft", async ({ page }) => {
  const m = await open(page, [draft("d1"), draft("d2", { subject: "Other" })], "?draft=d1");
  await subject(page).fill("Mine");
  await tab(page, "Drafts").click();
  await expect(btn(page, /^Other/)).toBeVisible();
  m.drafts.splice(0, 1);
  await btn(page, /^Other/).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save draft" }).click();
  await btn(page, "Save as new draft").click();
  await expect(tab(page, "Compose")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await expect(subject(page)).toHaveValue("Mine");
  await expect(page).toHaveURL(/draft=new-/);
});

test("a slow save never ties itself to a different email", async ({ page }) => {
  const m = await open(page);
  let release = () => {};
  m.onSave = () => new Promise<void>((r) => (release = r));
  await subject(page).fill("First");
  await btn(page, "Save draft").click();
  await btn(page, "New email").click();
  await btn(page, "Don't save").click();
  await expect(subject(page)).toHaveValue("");
  m.onSave = undefined;
  release();
  await expect.poll(() => m.drafts.map((d) => d.subject)).toEqual(["First"]);
  await expect(btn(page, "Save draft")).toBeVisible();
  await expect(page).not.toHaveURL(/draft=/);
  await subject(page).fill("Second");
  await btn(page, "Save draft").click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  expect(m.drafts.map((d) => d.subject)).toEqual(["First", "Second"]);
});

test("Save draft in the dialog waits for a save already running", async ({ page }) => {
  const m = await open(page);
  let release = () => {};
  m.onSave = () => new Promise<void>((r) => (release = r));
  await subject(page).fill("First");
  await btn(page, "Save draft").click();
  await message(page).fill("Typed while it saved");
  await btn(page, "New email").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save draft" }).click();
  await expect(dialog).toContainText("Working…");
  m.onSave = undefined;
  release();
  await expect(dialog).toHaveCount(0);
  await expect(subject(page)).toHaveValue("");
  expect(m.drafts).toHaveLength(1);
  expect(m.drafts[0]).toMatchObject({ subject: "First", body: "Typed while it saved" });
});

for (const answer of ["Don't save", "Save draft", "Keep editing"]) {
  test(`the phone menu closes when a link asks about unsaved words: ${answer}`, async ({ page }) => {
    await open(page);
    await subject(page).fill("First");
    await btn(page, /menu/i).click();
    const menu = page.locator("#site-menu");
    await menu.getByRole("link", { name: "Contacts" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(menu).toHaveCount(0);
    await expect(page).toHaveURL(/\/email/);
    await page.getByRole("dialog").getByRole("button", { name: answer }).click();
    await expect(page).toHaveURL(answer === "Keep editing" ? /\/email/ : /\/contacts/);
    await expect(menu).toHaveCount(0);
  });
}

// Every slow operation against every way of leaving it. Whatever lands late must
// not change, claim or lose the email in the form by then.
const LEAVE = ["stay and type", "New email", "open another draft", "Drafts tab", "History tab", "menu: Email", "menu: Contacts"] as const;
type Leave = (typeof LEAVE)[number];
async function leave(page: Page, way: Leave) {
  if (way === "stay and type") return subject(page).fill("Typed meanwhile");
  if (way === "New email") await btn(page, "New email").click();
  else if (way === "Drafts tab" || way === "History tab") return tab(page, way.slice(0, -4)).click();
  else if (way === "open another draft") {
    await tab(page, "Drafts").click();
    await btn(page, /^Other/).click();
  } else {
    await btn(page, "Open menu").click();
    await page.locator("#site-menu").getByRole("link", { name: way.slice(6), exact: true }).click();
    await expect(page.locator("#site-menu")).toHaveCount(0);
  }
  const dontSave = btn(page, "Don't save");
  if (await dontSave.isVisible()) await dontSave.click();
}
const held = (m: Mock, when: (method: string, id: string | null) => boolean) => {
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const state = { started: false };
  m.onCall = (method, id) => {
    if (!when(method, id)) return undefined;
    state.started = true;
    return gate;
  };
  return { state, release: () => release() };
};

for (const op of ["save new", "save again", "open"] as const) {
  for (const fails of [false, true]) {
    for (const way of LEAVE) {
      // The list is locked while a save runs; a draft that is opening has no form yet.
      if (op.startsWith("save") && way === "open another draft") continue;
      if (op === "open" && (way === "stay and type" || way === "New email")) continue;
      test(`late result: ${op}${fails ? " (fails)" : ""}, ${way}`, async ({ page }) => {
        const other = draft("d2", { subject: "Other", body: "Other body" });
        const m = await open(page, op === "save new" ? [other] : [draft("d1", { subject: "First" }), other], op === "save new" ? "" : "?draft=d1");
        const row = (s: string) => m.drafts.filter((d) => d.subject === s);
        let hold: ReturnType<typeof held>;
        if (op.startsWith("save")) {
          await subject(page).fill("First, saved");
          hold = held(m, (method) => method === "POST" || method === "PATCH");
          if (fails) m.failNext = { method: op === "save new" ? "POST" : "PATCH" };
          await btn(page, "Save draft").click();
        } else {
          await tab(page, "Drafts").click();
          await expect(btn(page, /^First/)).toBeVisible();
          hold = held(m, (method, id) => method === "GET" && id === "d1");
          await btn(page, /^First/).click();
        }
        await expect.poll(() => hold.state.started).toBe(true);
        await leave(page, way);
        const onDrafts = way === "Drafts tab";
        m.onCall = undefined;
        if (op === "open") m.failReads = fails && "d1"; // reads happen twice in development
        hold.release();
        await expect.poll(() => m.failNext).toBeNull();
        await page.waitForTimeout(150);
        m.failReads = false;

        const kept = m.drafts.map((d) => d.subject);
        if (op.startsWith("save")) expect(kept.includes("First, saved")).toBe(!fails);
        expect(row("Other")).toHaveLength(1);
        if (way === "menu: Contacts") return expect(page).toHaveURL(/\/contacts/);

        const tabbed = way === "Drafts tab" || way === "History tab";
        if (op.startsWith("save") && fails && tabbed) {
          await expect(page.getByText(/Couldn't save your email/)).toBeVisible();
          await btn(page, "Open the email").click();
        } else if (tabbed) {
          if (onDrafts && op.startsWith("save")) await expect(btn(page, /^First, saved/)).toBeVisible();
          await tab(page, "Compose").click();
        }
        if (op === "open" && tabbed) {
          if (fails) return expect(page.getByText("Couldn't open this draft.")).toBeVisible();
          return expect(subject(page)).toHaveValue("First");
        }
        const shown =
          way === "stay and type" ? "Typed meanwhile"
          : way === "open another draft" ? "Other"
          : !tabbed ? ""
          : op.startsWith("save") ? "First, saved"
          : "";
        await expect(subject(page)).toHaveValue(shown);
        if (!tabbed && way !== "stay and type") await expect(page.getByText(/Couldn't (save|open)/)).toHaveCount(0);

        // The next save writes this email and nothing else.
        const before = m.drafts.map((d) => ({ ...d }));
        await subject(page).fill("Afterwards");
        await btn(page, "Save draft").click();
        await expect(page.getByText("Draft saved.")).toBeVisible();
        const own =
          way === "open another draft" ? "Other"
          : (way === "stay and type" || tabbed) && op.startsWith("save") ? (fails ? (op === "save new" ? null : "First") : "First, saved")
          : null;
        expect(m.drafts.map((d) => d.subject).sort()).toEqual(
          [...before.map((d) => d.subject).filter((x) => x !== own), "Afterwards"].sort(),
        );
      });
    }
  }
}

for (const op of ["send", "delete", "delete a sent draft"] as const) {
  test(`nothing can be left while a ${op} runs`, async ({ page }) => {
    const m = await open(page, [draft("d1"), draft("d2", { subject: "Other" })], "?draft=d1");
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    if (op === "send") {
      m.onSend = () => gate;
      await confirmSend(page);
    } else if (op === "delete a sent draft") {
      m.failNext = { method: "DELETE" };
      await confirmSend(page);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      m.onCall = (method) => (method === "DELETE" ? gate : undefined);
      await deleteSent(page);
    } else {
      m.onCall = (method) => (method === "DELETE" ? gate : undefined);
      await tab(page, "Drafts").click();
      await btn(page, "Delete draft: Other").click();
      await page.getByRole("dialog").getByRole("button", { name: "Delete draft" }).click();
    }
    await expect(page.getByRole("dialog")).toContainText("Working…");
    await page.keyboard.press("Escape");
    for (const target of [tab(page, "Compose"), tab(page, "Drafts"), tab(page, "History"), btn(page, "Open menu"), page.getByRole("link").first()]) {
      await expect(target.click({ timeout: 300 })).rejects.toThrow();
    }
    release();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText(op === "send" ? /being sent to 2 contacts/ : op === "delete" ? "Draft deleted." : /^Draft “.*” deleted\.$/)).toBeVisible();
  });
}

test("a draft someone else is still sending can't be sent as well", async ({ page }) => {
  const m = await open(page, [draft("d1", { send_started_at: new Date(Date.now() - 20 * 60_000).toISOString() })], "?draft=d1");
  await confirmSend(page);
  await expect(page.getByRole("dialog")).toContainText("Someone started sending this draft");
  await expect(page.getByRole("dialog")).toContainText("Nothing was sent just now.");
  await expect(page.getByRole("dialog")).toContainText("If it didn't, you can send it after");
  await expect(page.getByRole("dialog")).not.toContainText("after today");
  // Nor can a copy of it, or its words once it is deleted.
  await btn(page, "Save as new draft").click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await confirmSend(page);
  await expect(page.getByRole("dialog")).toContainText("Someone started sending this draft");
  await btn(page, "Keep editing").click();
  await subject(page).fill("Mine");
  await tab(page, "Drafts").click();
  await btn(page, /^Delete draft/).last().click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete draft" }).click();
  await expect.poll(() => m.drafts.length).toBe(1);
  await tab(page, "Compose").click();
  await confirmSend(page);
  await expect(page.getByRole("dialog")).toContainText("Someone started sending this draft");
  expect(m.sends).toHaveLength(0);
});

test("your own unclear send can be tried again, after a reload too", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  m.sendReply = { status: 504, body: { error: "timeout" } };
  await confirmSend(page);
  await expect(page.getByText(/may have gone out/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/may already have been sent/)).toBeVisible();
  m.sendReply = null;
  await confirmSend(page);
  await expect(page.getByText(/being sent to 2 contacts/)).toBeVisible();
  expect(m.sends).toHaveLength(2);
});

test("someone added back stays in a copy, and someone new stays asked about when filters change", async ({ page }) => {
  const m = await open(page, [draft("d1", { known_player_ids: ["p-1", "p-2"] })], "?draft=d1");
  const isNew = page.getByText(/1 new person is on this list/);
  await expect(isNew).toBeVisible();
  await page.getByLabel("Search recipients").pressSequentially("ann");
  await expect(isNew).toHaveCount(0);
  await page.getByLabel("Search recipients").fill("");
  await expect(isNew).toBeVisible();
  await expect(page.getByText(/will go to/)).toContainText("1 contact");
  await btn(page, "Reset removed").click();
  await expect(page.getByText(/will go to/)).toContainText("2 contacts");
  m.drafts[0].updated_at = "2026-12-21T10:00:00+00:00";
  await btn(page, "Save draft").click();
  await btn(page, "Save as new draft").click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await expect(page.getByText(/will go to/)).toContainText("2 contacts");
  await expect(isNew).toBeVisible();
});

test("deleting an open draft that may have gone out keeps the warning with its words", async ({ page }) => {
  const m = await open(page, [draft("d1", { send_started_at: T0 })], "?draft=d1");
  await subject(page).fill("Mine");
  await tab(page, "Drafts").click();
  await btn(page, /^Delete draft/).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete draft" }).click();
  await expect.poll(() => m.drafts.length).toBe(0);
  await tab(page, "Compose").click();
  await expect(subject(page)).toHaveValue("Mine");
  await expect(page.getByText(/may already have been sent/)).toBeVisible();
});

test("a copy of a changed draft keeps out people removed there", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  await subject(page).fill("Mine");
  Object.assign(m.drafts[0], { excluded_player_ids: ["p-3"], updated_at: "2026-12-21T10:00:00+00:00" });
  await btn(page, "Save draft").click();
  await btn(page, "Save as new draft").click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  const mine = m.drafts.find((d) => d.subject === "Mine")!;
  expect([...(mine.excluded_player_ids as string[])].sort()).toEqual(["p-2", "p-3"]);
  expect(mine.send_started_at).toBeNull();
  await expect(page.getByText(/will go to/)).toContainText("1 contact");
});

test("a contact who fits the draft's filters only later is asked about", async ({ page }) => {
  // p-3 was a contact all along, but didn't match when this was saved.
  const m = await open(page, [draft("d1", { known_player_ids: ["p-1", "p-2"] })], "?draft=d1");
  await expect(page.getByText(/1 new person is on this list/)).toBeVisible();
  await expect(page.getByText(/will go to/)).toContainText("1 contact");
  // Still asked about after a save and a filter change.
  await page.getByLabel("Search recipients").fill("example");
  await btn(page, "Save draft").click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  expect(m.drafts[0].known_player_ids).not.toContain("p-3");
  await expect(page.getByText(/1 new person is on this list/)).toBeVisible();
});

test("a draft saved before contacts loaded says so", async ({ page }) => {
  await open(page, [draft("d1", { known_player_ids: null })], "?draft=d1");
  await expect(page.getByText(/Your contacts hadn't loaded/)).toBeVisible();
  await subject(page).fill("Again");
  await btn(page, "Save draft").click();
  await expect(page.getByText(/Your contacts hadn't loaded/)).toHaveCount(0);
});

test("a draft that didn't open can be tapped again", async ({ page }) => {
  const m = await open(page, [draft("d1", { subject: "First" })]);
  await tab(page, "Drafts").click();
  await expect(btn(page, /^First/)).toBeVisible();
  m.failReads = "d1";
  await btn(page, /^First/).click();
  await expect(page.getByText("Couldn't open this draft.")).toBeVisible();
  m.failReads = false;
  await tab(page, "Drafts").click();
  await btn(page, /^First/).click();
  await expect(subject(page)).toHaveValue("First");
});

test("each sent draft still listed keeps its own notice", async ({ page }) => {
  const m = await open(page, [draft("d1", { subject: "First" }), draft("d2", { subject: "Second" }), draft("d3", { subject: "Third" })]);
  const sendDraft = async (name: RegExp) => {
    await tab(page, "Drafts").click();
    await btn(page, name).click();
    await expect(subject(page)).toHaveValue(name.source.slice(1));
    await confirmSend(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  m.failNext = { method: "DELETE" };
  await sendDraft(/^First/);
  m.failNext = { method: "DELETE" };
  await sendDraft(/^Second/);
  await sendDraft(/^Third/);
  const notice = (name: string) => page.getByRole("alert").filter({ hasText: `“${name}” was sent` });
  await expect(notice("First")).toBeVisible();
  await expect(notice("Second")).toBeVisible();
  await expect(page.getByText(/still listed/)).toHaveCount(2);
  await notice("First").getByRole("button", { name: "Delete draft: First" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete draft" }).click();
  await expect(notice("First")).toHaveCount(0);
  await expect(notice("Second")).toBeVisible();
  expect(m.drafts.map((d) => d.subject)).toEqual(["Second"]);
});

test("Save draft in the dialog isn't stopped by an earlier email's conflict", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  await expect(subject(page)).toHaveValue("Race team reminder");
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  m.onSave = () => gate;
  await subject(page).fill("Turned away");
  await btn(page, "Save draft").click();
  await btn(page, "New email").click();
  await btn(page, "Don't save").click();
  await subject(page).fill("Second");
  await btn(page, "New email").click();
  await page.getByRole("dialog").getByRole("button", { name: "Save draft" }).click();
  m.drafts[0].updated_at = "2026-12-21T10:00:00+00:00";
  m.onSave = undefined;
  release();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(subject(page)).toHaveValue("");
  expect(m.drafts.map((d) => d.subject)).toEqual(["Race team reminder", "Second"]);
});

test("a failed club default doesn't hide how a send went", async ({ page }) => {
  const m = await open(page, [draft("d1", { reply_to: "new@example.com" })], "?draft=d1");
  await page.route("**/rest/v1/organization_members**", (r) => r.fulfill({ contentType: "application/json", body: '{"role":"owner"}' }));
  await page.route("**/rest/v1/organizations**", (r) =>
    r.request().method() === "PATCH" ? r.fulfill({ status: 500, contentType: "application/json", body: '{"message":"statement timeout"}' }) : r.fallback());
  await page.reload();
  await btn(page, /club default/).click();
  await expect(page.getByText("Couldn't save the club default. Try again.")).toBeVisible();
  await expect(page.getByText(/statement timeout/)).toHaveCount(0);
  m.sendReply = { status: 504, body: { error: "timeout" } };
  await confirmSend(page);
  await expect(page.getByText(/Some of these emails may have gone out/)).toBeInViewport();
});

test("emails that may have gone out aren't called failed", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  m.sendReply = { status: 200, body: { broadcastId: "b", recipientCount: 2, sent: 1, failed: 1, uncertain: true } };
  await confirmSend(page);
  await expect(page.getByText("1 of 2 emails couldn't be confirmed and may have gone out. The other 1 went out.")).toBeInViewport();
  expect(m.drafts[0].send_started_at).toBeTruthy();
});

test("someone new stays asked about when the draft is saved while a filter hides them", async ({ page }) => {
  const m = await open(page, [draft("d1", { known_player_ids: ["p-1", "p-2"] })], "?draft=d1");
  const isNew = page.getByText(/1 new person is on this list/);
  await expect(isNew).toBeVisible();
  await page.getByLabel("Filter by source").selectOption("registrant");
  await page.getByLabel("Filter by source").selectOption("all");
  await expect(isNew).toBeVisible();
  await page.getByLabel("Search recipients").fill("ann");
  await btn(page, "Save draft").click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Search recipients")).toHaveValue("ann");
  await page.getByLabel("Search recipients").fill("");
  await expect(isNew).toBeVisible();
  await confirmSend(page);
  await expect(page.getByText(/being sent to 1 contact/)).toBeVisible();
  expect(m.sends[0].playerIds).toEqual(["p-1"]);
});

// Only a production build shows this: in development the focus effect runs twice.
for (const from of ["leaving", "sending"] as const) {
  test(`a conflict found while ${from} is the only dialog, by keyboard too`, async ({ page }) => {
    const m = await open(page, [draft("d1")], "?draft=d1");
    await subject(page).fill("Mine");
    m.drafts[0].updated_at = "2026-12-21T10:00:00+00:00";
    const opener = from === "leaving" ? btn(page, "New email") : btn(page, /^Send to/);
    if (from === "leaving") {
      await opener.click();
      await page.getByRole("dialog").getByRole("button", { name: "Save draft" }).click();
    } else await confirmSend(page);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Someone changed this draft");
    await expect(dialog).toHaveCount(1);
    await page.waitForTimeout(100);
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
}

// A save that ends while "Save your changes first?" is open.
for (const way of ["New email", "menu: Contacts", "open another draft"] as const) {
  for (const end of ["saved", "failed", "changed", "sending", "gone"] as const) {
    test(`a slow save ends under the unsaved question: ${end}, ${way}`, async ({ page }) => {
      const m = await open(page, [draft("d1"), draft("d2", { subject: "Other" })], "?draft=d1");
      await expect(subject(page)).toHaveValue("Race team reminder");
      let release = () => {};
      const gate = new Promise<void>((r) => (release = r));
      m.onSave = () => gate;
      await subject(page).fill("Mine");
      await btn(page, "Save draft").click();
      const dialog = page.getByRole("dialog");
      if (way === "open another draft") {
        // The list waits for the save, so there is no question to be under.
        await tab(page, "Drafts").click();
        await expect(btn(page, /^Other/)).toBeDisabled();
      } else {
        if (way === "New email") await btn(page, "New email").click();
        else {
          await btn(page, "Open menu").click();
          await page.locator("#site-menu").getByRole("link", { name: "Contacts" }).click();
        }
        await expect(dialog).toContainText("Save your changes first?");
      }
      if (end === "failed") m.failNext = { method: "PATCH" };
      if (end === "changed") m.drafts[0].updated_at = "2026-12-21T10:00:00+00:00";
      if (end === "sending") Object.assign(m.drafts[0], { updated_at: "2026-12-21T10:00:00+00:00", send_started_at: "2026-12-21T10:00:00+00:00" });
      if (end === "gone") m.drafts.shift();
      release();
      if (end === "saved") {
        await expect(dialog).toHaveCount(0);
        if (way === "New email") await expect(subject(page)).toHaveValue("");
        else if (way === "menu: Contacts") await expect(page).toHaveURL(/\/contacts/);
        else await expect(btn(page, /^Other/)).toBeEnabled();
        expect(m.drafts[0].subject).toBe("Mine");
        return;
      }
      if (end === "failed") {
        if (way === "open another draft") return expect(page.getByText("Couldn't save your email.")).toBeVisible();
        await expect(dialog).toContainText("The last save didn't work.");
        await dialog.getByRole("button", { name: "Keep editing" }).click();
        return expect(subject(page)).toHaveValue("Mine");
      }
      await expect(dialog).toContainText({ changed: "Someone changed this draft", sending: "Someone started sending this draft", gone: "This draft was sent or deleted" }[end]);
      await page.waitForTimeout(100);
      await expect(dialog).toHaveCount(1);
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
      await page.keyboard.press("Enter");
      await expect(dialog).toHaveCount(1);
      await dialog.getByRole("button", { name: "Save as new draft" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(subject(page)).toHaveValue("Mine");
      await expect.poll(() => m.drafts.filter((d) => d.subject === "Mine")).toHaveLength(1);
    });
  }
}

test("See History moves the keyboard to the page it opens", async ({ page }) => {
  const m = await open(page, [draft("d1")], "?draft=d1");
  await expect(subject(page)).toHaveValue("Race team reminder");
  m.drafts.length = 0;
  await confirmSend(page);
  await btn(page, "See History").click();
  await expect(tab(page, "History")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#email-panel-compose")).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("DIV");
  expect(m.sends).toHaveLength(0);
});

for (const width of [320, 390, 1280]) {
  test(`send a test to me, the admins and a typed address, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const m = await open(page, [draft("d1")], "?draft=d1");
    const box = page.getByRole("group", { name: "Send a test first" });
    const other = box.getByLabel(/Another address/);
    await expect(box.getByLabel(/^Me/)).toBeChecked();
    await expect(box.getByLabel(/Club admins/)).not.toBeChecked();
    await expect(box).toContainText("org@example.com");

    await other.fill("nope");
    await expect(box).toContainText("A test needs a valid other address.");
    await btn(page, "Send test").click({ force: true });
    await other.fill("");
    await box.getByLabel(/^Me/).uncheck();
    await expect(box).toContainText("A test needs someone to send to.");
    await btn(page, "Send test").click({ force: true });
    expect(m.sends).toHaveLength(0);

    await box.getByLabel(/^Me/).check();
    await box.getByLabel(/Club admins/).check();
    await other.fill(" pat@example.com ");
    await subject(page).fill("Edited, not saved");
    m.sendReply = { status: 200, body: { test: true, sent: 3, failed: [] } };
    // The permission box is not ticked: a test doesn't need it.
    await btn(page, "Send test").click();
    await expect(box.getByText(/Test sent to 3 addresses/)).toBeVisible();
    expect(m.sends).toHaveLength(1);
    expect(m.sends[0]).toMatchObject({ subject: "Edited, not saved", test: { me: true, admins: true, email: "pat@example.com" } });
    // What keeps an older server from emailing the club.
    expect(m.sends[0]).not.toHaveProperty("consent");
    expect(m.sends[0]).not.toHaveProperty("playerIds");
    // The draft is untouched and the email is still there to send.
    expect(m.drafts[0]).toMatchObject({ subject: "Race team reminder", send_started_at: null });
    await expect(subject(page)).toHaveValue("Edited, not saved");
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(0);
    await box.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/email-test-send-${width}.png`, fullPage: true });

    m.sendReply = { status: 200, body: { test: true, sent: 2, failed: ["email"] } };
    await btn(page, "Send test").click();
    await expect(box.getByRole("alert")).toContainText("Test sent to 2 of 3 addresses. It failed for pat@example.com.");
    m.sendReply = { status: 400, body: { error: "consent_required" } };
    await btn(page, "Send test").click();
    await expect(box.getByRole("alert")).toContainText("Test emails aren't available here yet.");
    await expect(box.getByRole("alert")).toContainText("Nothing went to your contacts.");
  });
}

test("a test carries the PDFs, and works with no contacts", async ({ page }) => {
  const m = await open(page, [], "", []);
  await expect(page.getByText(/No contacts with an email address yet/)).toBeVisible();
  await subject(page).fill("Hi");
  await message(page).fill("Words");
  await page.locator("input[type=file]").setInputFiles({ name: "map.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await btn(page, "Send test").click();
  await expect(page.getByText(/Test sent to 1 address\./)).toBeVisible();
  expect(m.sends[0]).toMatchObject({ test: { me: true, admins: false }, attachments: [{ filename: "map.pdf" }] });
});
