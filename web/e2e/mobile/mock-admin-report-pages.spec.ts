import { expect, test, type Page } from "@playwright/test";
import { ev, setupMock } from "./admin-stage-helpers";

// The Summary report: a load that fails can be retried, names the PDF can't
// print are called out, and the email dialog can recount.

const base = "/admin/demo/tournaments/winter-open";
const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const person = (id: string, first: string) => ({
  id, first_name: first, last_name: "Petrov", email: `${first.length}-a-rather-long-address@example.com`, phone: "603-555-0100", dob: null,
});
const PEOPLE = [person("p1", "Иван"), person("p2", "Ann")];
const event = ev("e-1", "Mixed Doubles 3.5", "draft", { gender: "mixed" });
const REGS = PEOPLE.map((p, i) => ({
  id: `r${i}`, event_id: "e-1", player_id: p.id, status: "paid", partner_status: "confirmed",
  partner_registration_id: `r${1 - i}`, event_fee_cents: 0, registered_by: null, players: p, events: event,
}));

async function mock(page: Page, down: () => boolean = () => false) {
  await setupMock(page, { events: [event], status: "completed" });
  await page.route("**/rest/v1/players*", (r) => r.fulfill(json(PEOPLE)));
  await page.route("**/rest/v1/event_registrations*", (r) => {
    const url = decodeURIComponent(r.request().url());
    const own = url.includes("registered_by") || /select=\*/.test(url);
    if (own && down()) return r.fulfill({ status: 500, contentType: "application/json", body: '{"message":"no answer"}' });
    return own ? r.fulfill(json(REGS)) : r.fallback();
  });
}

for (const [path, heading, shown] of [
  ["summary", "Summary report", "A note to the client"],
] as const) {
  test(`${path}: a failed load keeps its title and can be tried again`, async ({ page }) => {
    let down = true;
    await mock(page, () => down);
    await page.goto(`${base}/${path}`);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Couldn't load");
    down = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText(shown)).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}

test("summary: says the PDF will lose letters, and shows the link when copying is refused", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) } }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await mock(page);
  await page.route("**/rest/v1/matches*", (r) => r.fulfill(json([])));
  await page.goto(`${base}/summary`);
  await page.getByLabel("A note to the client (optional)").fill("Спасибо");
  await expect(page.getByText("The PDF can't show some of the letters")).toBeVisible();
  await page.getByRole("button", { name: "Copy recap link" }).click();
  await expect(page.getByLabel(/Copy this address/)).toHaveValue(/\/t\/demo\/winter-open\/recap$/);
  await page.getByRole("button", { name: "Email to attendees" }).click();
  await expect(page.getByRole("dialog").getByText("Attendees will get it that way.")).toBeVisible();
});

test("summary email: a failed count can be tried again", async ({ page }) => {
  await mock(page);
  let down = true;
  await page.route("**/functions/v1/send-tournament-summary*", (r) =>
    r.fulfill(down ? { status: 500, contentType: "application/json", body: "{}" } : json({ total: 60, missingEmail: 0, sample: [], fromAddress: "a@example.com" })),
  );
  await page.goto(`${base}/summary`);
  await page.getByRole("button", { name: "Email to attendees" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("Something went wrong on our side. Try again in a moment.");
  await expect(dialog.getByRole("button", { name: /^Send/ })).toHaveCount(0);
  down = false;
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.getByRole("button", { name: "Send to 60 attendees" })).toBeVisible();
});

test("summary: every button is in the first screenful while results are unfinished", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mock(page);
  await page.route("**/rest/v1/matches*", (r) =>
    r.fulfill(json([{ id: "m1", event_id: "e-1", status: "scheduled", side_a_score: null, side_b_score: null }])),
  );
  await page.goto(`${base}/summary`);
  await expect(page.getByText("This report isn't final yet.")).toBeVisible();
  for (const name of ["Email to attendees", "Download PDF", "Print", "Copy as text", "Copy recap link"]) {
    const box = (await page.getByRole("button", { name }).boundingBox())!;
    expect(box.y + box.height, name).toBeLessThanOrEqual(844);
  }
  // The note is further down, so the intro takes you to it.
  const add = page.getByRole("button", { name: "Add a note", exact: true });
  expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await add.click();
  await expect(page.getByLabel("A note to the client (optional)")).toBeFocused();
  await expect(page.getByLabel("A note to the client (optional)")).toBeInViewport({ ratio: 1 });
});

test("summary email: a send that stops says so in plain words", async ({ page }) => {
  await mock(page);
  let sends = 0;
  await page.route("**/functions/v1/send-tournament-summary*", (r) => {
    const body = r.request().postDataJSON();
    if (body.mode === "preview") {
      const resume = sends > 0 ? { broadcastId: body.broadcastId, subject: "Results", message: "", sent: 25, pending: 35 } : null;
      return r.fulfill(json({ mode: "preview", total: 60, missingEmail: 0, sample: [], fromAddress: "a@example.com", resume }));
    }
    if (++sends > 1) return r.fulfill({ status: 500, contentType: "application/json", body: "{}" });
    return r.fulfill(json({ mode: "send", total: 60, sent: 25, failed: 0, failedEmails: [], alreadySent: 25, remaining: 35, nextCursor: 25, broadcastId: body.broadcastId }));
  });
  await page.goto(`${base}/summary`);
  await page.getByRole("button", { name: "Email to attendees" }).click();
  const dialog = page.getByRole("dialog").first();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Send to 60 attendees" }).click();
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(page.getByText("the send stopped. Press “Finish sending” to continue; nothing already sent is sent again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Finish sending — 35 left" })).toBeVisible();
  await expect(page.getByText("non-2xx")).toHaveCount(0);
});
