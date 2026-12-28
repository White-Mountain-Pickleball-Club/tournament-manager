import { expect, test, type Page } from "@playwright/test";
import { ev, setupMock } from "./admin-stage-helpers";

// The Summary report: a load that fails can be retried, names the PDF can't
// print are called out, and a send that stops partway picks up where it was.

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

test("summary email: a send that stops carries on without emailing anybody twice", async ({ page }) => {
  await mock(page);
  const cursors: number[] = [];
  let countDown = true;
  let sendDown = true;
  await page.route("**/functions/v1/send-tournament-summary*", (r) => {
    const body = r.request().postDataJSON() as { mode: string; cursor?: number; broadcastId?: string };
    const fail = () => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"internal_error"}' });
    if (body.mode === "preview") return countDown ? fail() : r.fulfill(json({ total: 60, missingEmail: 0, sample: [], fromAddress: "a@example.com" }));
    cursors.push(body.cursor!);
    if (body.cursor === 25 && sendDown) return fail();
    const end = Math.min(60, body.cursor! + 25);
    return r.fulfill(json({ total: 60, sent: end - body.cursor!, failed: 0, nextCursor: end < 60 ? end : null, broadcastId: "b1" }));
  });
  await page.goto(`${base}/summary`);
  const open = page.getByRole("button", { name: "Email to attendees" });
  const dialog = page.getByRole("dialog").first();
  await open.click();
  await expect(dialog.getByRole("button", { name: "Send to attendees" })).toBeDisabled();
  await expect(dialog.getByRole("alert")).toContainText("Couldn't count");
  countDown = false;
  await dialog.getByRole("button", { name: "Try again" }).click();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Send to 60 attendees" }).click();
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(dialog.getByRole("alert")).toContainText("stopped after 25 of 60");
  sendDown = false;
  // Closing and reopening must not start over.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await open.click();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Send to the remaining 35" }).click();
  await page.getByRole("button", { name: "Send now" }).click();
  await expect(dialog.getByText("on its way to 60 attendees")).toBeVisible();
  expect(cursors).toEqual([0, 25, 25, 50]);
});
