import { expect, test, type Page } from "@playwright/test";
import { ev, reveal, setupMock } from "./admin-stage-helpers";

// The registration status sheet (#1459): populated, on screen and on paper.

const url = "/admin/demo/tournaments/winter-open/registration-status";
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const FIRST = ["Ann", "Bo", "Cy", "Di", "Ed", "Flo", "Gus", "Hal", "Ivy", "Jo"];
const LAST = ["Adams", "Burke", "Wolfeschlegelsteinhausenbergerdorff", "Dunn", "Eng", "Fox"];

type Reg = Record<string, unknown> & { id: string };
const reg = (event: string, n: number, o: Record<string, unknown> = {}): Reg => ({
  id: `${event}-r${n}`, event_id: event, player_id: `${event}-p${n}`, status: "paid", partner_status: "confirmed",
  partner_registration_id: null, event_fee_cents: 2500, waitlist_position: null, registered_at: "2026-12-14T00:00:00Z",
  players: { id: `${event}-p${n}`, first_name: FIRST[n % 10], last_name: LAST[n % 6], email: "hidden@example.com", phone: "603-555-0100" },
  ...o,
});
const pairs = (event: string, from: number, count: number, o: Record<string, unknown> = {}) =>
  Array.from({ length: count }, (_, i) => {
    const a = from + i * 2;
    return [
      reg(event, a, { partner_registration_id: `${event}-r${a + 1}`, ...o }),
      reg(event, a + 1, { partner_registration_id: `${event}-r${a}`, ...o }),
    ];
  }).flat();

const EVENTS = [
  ev("e-1", "Mixed Doubles 3.5", "draft", { schedule_order: 1 }),
  ev("e-2", "Women's Doubles 4.0 and up, ages 50 and over, morning session", "draft", { schedule_order: 2, max_teams: 2 }),
  ev("e-3", "Open Singles", "draft", { schedule_order: 3, format: "singles", max_teams: null }),
];
const REGS = [
  ...pairs("e-1", 0, 4),
  ...pairs("e-1", 10, 1, { status: "pending_payment" }),
  reg("e-1", 20, { partner_status: "seeking" }),
  reg("e-1", 21, { partner_status: "pending", status: "pending_payment" }),
  ...pairs("e-2", 0, 2),
  ...pairs("e-2", 10, 1, { status: "waitlisted", waitlist_position: 1 }),
  reg("e-2", 20, { status: "waitlisted", waitlist_position: 2, partner_status: "seeking" }),
];

async function open(page: Page, o: { regs?: Reg[]; events?: unknown[]; status?: string; fail?: () => boolean } = {}) {
  await setupMock(page, { events: o.events ?? EVENTS, status: o.status });
  await page.route("**/rest/v1/event_registrations*", (r) => {
    if (!r.request().url().includes("waitlist_position")) return r.fallback();
    if (o.fail?.()) return r.fulfill({ status: 500, contentType: "application/json", body: '{"message":"no answer"}' });
    return r.fulfill(json(o.regs ?? REGS));
  });
  await page.route("**/rest/v1/partner_invites*", (r) =>
    r.fulfill(json([{ event_id: "e-1", inviter_player_id: "e-1-p21", invitee_player_id: "x", invitee_email: "pat@example.com", invitee: { first_name: "Pat", last_name: "Lee", email: "pat@example.com", phone: null } }])),
  );
  await page.goto(url);
}
const total = (page: Page, label: string) => page.locator(".status-totals > *").filter({ hasText: label }).locator("span").first();

for (const [w, h] of [[320, 700], [390, 844], [1280, 900]] as const) {
  test(`the sheet at ${w}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    await expect(total(page, "Players")).toHaveText("16");
    await expect(total(page, "Teams")).toHaveText("9");
    await expect(total(page, "Not paid yet")).toHaveText("3");
    await expect(total(page, "Need a partner")).toHaveText("1");
    await expect(total(page, "On the waitlist")).toHaveText("3");
    // Each total opens as many rows as it says.
    await page.getByRole("link", { name: /Not paid yet/ }).click();
    await expect(page.locator("#status-unpaid")).toBeInViewport();
    await expect(page.locator("#status-unpaid li")).toHaveCount(3);
    await expect(page.locator("#status-teams li")).toHaveCount(9);
    await expect(page.getByText("Waiting on Pat Lee to accept")).toBeVisible();
    await expect(page.locator(".status-sheet")).not.toContainText("$");
    // Every player on a list can be reached, and so can the invited partner.
    const people = page.locator(".status-person");
    await expect(people.filter({ hasNotText: /603-555-0100|No phone or email|Invited:/ })).toHaveCount(0);
    await expect(page.locator("#status-answer a[href='mailto:pat@example.com']")).toBeVisible();
    await expect(page.locator(w < 600 ? ".status-cards" : ".status-table")).toBeVisible();
    await expect(page.locator(w < 600 ? ".status-table" : ".status-cards")).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    for (const name of [/^(Download|Share) PDF$/, "Print"]) {
      expect((await page.getByRole("button", { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
  });
}

test("prints the sheet alone, starting on page one, with no blank pages", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "page.pdf is Chromium only");
  const pageCount = async () => {
    const pdf = await page.pdf({ preferCSSPageSize: true });
    return pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)!.length;
  };
  await open(page, { regs: pairs("e-1", 0, 1), events: [EVENTS[0]] });
  await expect(page.locator(".status-sheet")).toBeVisible();
  expect(await pageCount()).toBe(1);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print" })).toBeHidden();
  await expect(page.locator("#stage-home")).toBeHidden();
  await expect(page.locator(".status-table")).toBeVisible();
  expect((await page.locator(".status-sheet").boundingBox())!.y).toBeLessThanOrEqual(1);
});

test("downloads the PDF, named for the tournament", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "canShare", { value: undefined }));
  await open(page);
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  expect((await file).suggestedFilename()).toMatch(/^winter-open-\d{4}-\d\d-\d\d-registration-status\.pdf$/);
  await expect(page.getByText("PDF downloaded.")).toBeVisible();
});

test("a failed load shows no numbers and can be tried again", async ({ page }) => {
  let down = true;
  await open(page, { fail: () => down });
  await expect(page.getByRole("alert")).toContainText("Couldn't load the registrations. Something went wrong on our side.");
  await expect(page.locator(".status-sheet")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Print" })).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toBeFocused();
  down = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(total(page, "Players")).toHaveText("16");
});

test("no events, no sign-ups, cancelled", async ({ page }) => {
  await open(page, { events: [] });
  await expect(page.getByText("nothing to print until")).toBeVisible();
  await expect(page.getByRole("button", { name: "Print" })).toBeDisabled();
  expect((await page.getByRole("link", { name: "Add an event" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await open(page, { status: "cancelled" });
  await expect(page.getByRole("heading", { name: "On the waitlist · 3 players, 2 places in line" })).toBeVisible();
  await expect(page.getByText("will be offered a spot")).toHaveCount(0);
  await open(page, { regs: [], status: "cancelled" });
  await expect(page.getByText(/^CANCELLED/)).toBeVisible();
  await expect(page.getByText("Nobody has signed up yet.")).toHaveCount(3);
  await expect(page.locator(".status-sheet")).not.toContainText(/left ·|Everyone has paid/);
});

test("is in All tools", async ({ page }) => {
  await open(page);
  await page.locator("#stage-home").getByRole("button", { name: "All tools" }).click();
  await (await reveal(page.getByRole("region", { name: "All tools" }), "Registration status")).click();
  await expect(page).toHaveURL(new RegExp(`${url}$`));
});

test("a list that runs over prints its title again", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "page.pdf is Chromium only");
  await open(page, { regs: pairs("e-2", 100, 60, { status: "waitlisted", waitlist_position: 1 }) });
  await expect(page.locator(".status-sheet")).toBeVisible();
  await page.emulateMedia({ media: "print" });
  const title = page.locator("#status-waitlist .status-list-title");
  await expect(title).toHaveText(/: waitlist$/);
  await expect(title).toHaveCSS("display", "table-header-group");
  await expect(page.locator("#status-waitlist li").nth(-2)).toHaveCSS("break-after", "avoid");
});

test("contact details stay together and inside their column", async ({ page }) => {
  const who = (first: string, phone: string | null, email: string | null) => ({
    status: "pending_payment", partner_status: "seeking",
    players: { id: first, first_name: first, last_name: "Wolfeschlegelsteinhausenbergerdorff-Montgomery", phone, email },
  });
  const regs = [
    // One person in three events: a tall note beside a short phone and email.
    ...EVENTS.map((e, i) => reg(`e-${i + 1}`, 1, { ...who("Ann", "603-555-0100", "ann.adams.longer@example-company.com"), player_id: "ann" })),
    reg("e-1", 2, who("Bo", "603-555-0100 or 603-555-0101, evenings only please", "bo@example.com")),
    reg("e-1", 3, who("Cy", "+47 22 12 34 56", "christopher.wolfeschlegel@longcompanyname.example.com")),
    reg("e-1", 4, who("Di", "603-555-0100 x12", null)),
  ];
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, { regs });
  const sheet = page.locator("#status-unpaid");
  await expect(sheet.getByRole("link", { name: "+47 22 12 34 56" })).toHaveAttribute("href", "tel:+4722123456");
  await expect(sheet.getByRole("link", { name: "603-555-0100 x12" })).toHaveAttribute("href", "tel:6035550100;ext=12");
  await expect(sheet.getByText("evenings only please")).not.toHaveAttribute("href");
  const faults = () =>
    page.locator(".status-contact").evaluateAll((boxes) =>
      boxes.flatMap((box) => {
        const edge = box.getBoundingClientRect();
        // The words themselves: a stretched or shrunk box hides both faults.
        const parts = [...box.children].map((c) => {
          const words = document.createRange();
          words.selectNodeContents(c);
          return words.getBoundingClientRect();
        });
        const out = parts.filter((p) => p.right > edge.right + 1).map(() => `runs over: ${box.textContent}`);
        if (parts[1] && parts[1].top - parts[0].bottom > 8) out.push(`drifts apart: ${box.textContent}`);
        return out;
      }),
    );
  for (const width of [320, 390, 600, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect.soft(await faults(), `at ${width}`).toEqual([]);
  }
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ width: 720, height: 960 });
  expect.soft(await faults(), "on paper").toEqual([]);
});
