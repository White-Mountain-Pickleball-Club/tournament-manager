import { test, expect, type Page } from "@playwright/test";

// #1417: on a phone, a new doubles partner can be added and confirmed. The
// sheet once had no button for one, and closing it erased what was typed.
// Supabase is mocked at the network layer (same approach as mock-*).

const T0 = "2026-12-14T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const TOURN = {
  id: "t-1", organization_id: "org-1", name: "Winter Open", slug: "winter-open", description: "Phone check.",
  status: "published", starts_at: "2027-01-10T14:00:00Z", ends_at: "2027-01-10T22:00:00Z",
  registration_opens_at: null, registration_closes_at: null, location_id: null, accepts_donations: false,
  one_bracket_per_day: false, pricing_pattern: "standard", created_at: T0, deleted_at: null,
};
const ev = (id: string, name: string, at: string) => ({
  id, tournament_id: "t-1", name, status: "registration_open", format: "doubles", gender: "mixed",
  bracket_type: "round_robin", max_teams: 16, scheduled_start_at: at, event_fee_cents: 2500,
  created_at: T0, deleted_at: null,
});
const EVENTS = [
  ev("e-1", "Mixed Doubles 3.5", "2027-01-10T14:00:00Z"),
  ev("e-2", "Open Doubles 4.0", "2027-01-10T18:00:00Z"),
];
const ME = { id: "p-1", auth_user_id: "u-1", first_name: "Alex", last_name: "Rivera", email: "org@example.com", phone: null, gender: null, date_of_birth: "1980-01-01", deleted_at: null };
const TIER = { id: "tier-1", tournament_id: "t-1", name: "Standard", label: "Standard", sort_order: 0, first_event_fee_cents: 2500, additional_event_fee_cents: 2500, first_events_included: 1, starts_at: null, ends_at: null };

async function setup(page: Page) {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const req = route.request();
    const u = req.url();
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (req.method() !== "GET" && req.method() !== "HEAD") return route.fulfill({ status: 204, body: "" });
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (new URL(u).pathname.endsWith("/organizations")) return pick([ORG]);
    if (new URL(u).pathname.endsWith("/organization_members")) return pick([{ role: "owner" }]);
    if (new URL(u).pathname.endsWith("/tournament_pricing_tiers")) return pick([TIER]);
    if (new URL(u).pathname.endsWith("/tournaments")) return pick([TOURN]);
    if (new URL(u).pathname.endsWith("/players")) return pick([ME]);
    if (new URL(u).pathname.endsWith("/events")) return pick(EVENTS);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
}

const trigger = (page: Page) => page.getByRole("button", { name: /choose a doubles partner|^Finish adding/i });
const sheet = (page: Page) => page.getByRole("dialog", { name: /partner$/ });
const save = (page: Page) => page.getByRole("button", { name: "Save", exact: true });

async function openCard(page: Page) {
  await setup(page);
  await page.goto("/t/demo/winter-open?tab=register");
  await page.getByRole("button", { name: "Register", exact: true }).last().click();
  await expect(trigger(page)).toBeVisible();
}
async function openForm(page: Page, search = "Sam Lee") {
  await trigger(page).click();
  await sheet(page).getByLabel(/Search by name/).fill(search);
  await sheet(page).getByRole("button", { name: "Search", exact: true }).click();
  await sheet(page).getByRole("button", { name: /add new player/i }).click();
}
/** Not covered by anything: the topmost thing at its middle is itself. */
const onTop = async (page: Page, name: string) => {
  const b = sheet(page).getByRole("button", { name });
  await b.scrollIntoViewIfNeeded();
  await expect(b).toBeInViewport({ ratio: 1 });
  expect(await b.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      && el.contains(document.elementFromPoint(r.right - 6, r.y + r.height / 2));
  })).toBe(true);
  expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
};

test("a new partner is added, edited and removed, then Save is ready", async ({ page }) => {
  await openCard(page);
  await openForm(page);
  const s = sheet(page);
  await expect(s.getByLabel("First name")).toHaveValue("Sam");
  // Nothing half-filled reaches the page: Save waits, and the gaps are named.
  await s.getByRole("button", { name: "Add partner" }).click();
  await expect(s.getByText("Enter their email.")).toBeVisible();
  await expect(s.getByLabel("Email")).toBeFocused();
  await s.getByLabel("Email").fill("sam@example");
  await expect(s.getByText(/It needs an @/)).toBeVisible();
  await expect(save(page)).toBeDisabled();
  await s.getByLabel("Email").fill("sam@example.com");
  await expect(s.getByText(/It needs an @/)).toHaveCount(0);
  await s.getByRole("button", { name: "Add partner" }).click();
  await expect(s).toHaveCount(0);
  await expect(page.getByText("sam@example.com")).toBeVisible();
  await expect(save(page)).toBeEnabled();
  const edit = page.getByRole("button", { name: "Edit Sam Lee" });
  await expect(edit).toBeFocused();
  await edit.click();
  await s.getByLabel("Last name").fill("Leeds");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Edit Sam Leeds" })).toBeVisible();
  await page.getByRole("button", { name: "Remove partner" }).click();
  await expect(trigger(page)).toHaveText("Choose a doubles partner");
  await expect(save(page)).toBeDisabled();
});

for (const how of ["Close", "outside", "Escape"])
  test(`closing by ${how} keeps what was typed and the sign-up open`, async ({ page }) => {
    await openCard(page);
    await openForm(page);
    await sheet(page).getByLabel("Email").fill("sam@example.com");
    if (how === "Close") await sheet(page).getByRole("button", { name: "Close" }).click();
    else if (how === "outside") await page.mouse.click(195, 20);
    else await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await expect(trigger(page)).toHaveText("Finish adding Sam");
    await expect(save(page)).toBeDisabled();
    await trigger(page).click();
    await expect(sheet(page).getByLabel("Email")).toHaveValue("sam@example.com");
    // Searching again keeps it too.
    await sheet(page).getByRole("button", { name: /Search again/ }).click();
    await sheet(page).getByRole("button", { name: /add new player/i }).click();
    await expect(sheet(page).getByLabel("Email")).toHaveValue("sam@example.com");
  });

for (const [w, h] of [[320, 568], [390, 844], [430, 932]] as const)
  for (const big of [false, true])
    test(`Add partner is in reach at ${w}x${h}${big ? ", text at 200%" : ""}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await openCard(page);
      await openForm(page);
      if (big)
        await sheet(page).evaluate((el) => {
          const all = [el, ...el.querySelectorAll<HTMLElement>("*")] as HTMLElement[];
          const sizes = all.map((n) => parseFloat(getComputedStyle(n).fontSize));
          all.forEach((n, i) => (n.style.fontSize = `${sizes[i] * 2}px`));
        });
      await page.waitForTimeout(400); // slide-in
      const b = (await sheet(page).boundingBox())!;
      expect(Math.round(b.y + b.height)).toBe(h);
      expect(Math.round(b.width)).toBe(w);
      await onTop(page, "Add partner");
      expect(await sheet(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/sheet-${w}${big ? "-big" : ""}.png` });
    });

test("turning the phone sideways carries the typed partner over", async ({ page }) => {
  await openCard(page);
  await openForm(page);
  await sheet(page).getByLabel("Email").fill("sam@example.com");
  await page.setViewportSize({ width: 852, height: 393 });
  await expect(page.getByPlaceholder("Email *")).toHaveValue("sam@example.com");
  await expect(save(page)).toBeEnabled();
  await page.setViewportSize({ width: 393, height: 852 });
  await expect(page.getByRole("button", { name: "Edit Sam Lee" })).toBeVisible();
});

test("Tab stays inside the sheet", async ({ page }) => {
  await openCard(page);
  await openForm(page);
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await sheet(page).evaluate((el) => el.contains(document.activeElement))).toBe(true);
  }
});

test("on the register page, adding a partner does not send the whole registration", async ({ page }) => {
  await setup(page);
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" && r.method() !== "HEAD" && r.method() !== "OPTIONS" && /rest\/v1\/(?!rpc)|functions/.test(r.url())) writes.push(r.url());
  });
  await page.goto("/t/demo/winter-open/register");
  await page.getByRole("button", { name: /^\+ Register$/ }).first().click();
  await openForm(page);
  await sheet(page).getByLabel("Email").fill("sam@example.com");
  await sheet(page).getByRole("button", { name: "Add partner" }).click();
  await expect(page.getByRole("button", { name: "Edit Sam Lee" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(writes).toEqual([]);
  await expect(page).toHaveURL(/\/register$/);
});

test("the leave-this-sign-up question is centered on the screen, not in the card", async ({ page }) => {
  await openCard(page);
  await openForm(page);
  await sheet(page).getByLabel("Email").fill("sam@example.com");
  await sheet(page).getByRole("button", { name: "Add partner" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  const box = (await page.locator('[aria-labelledby="confirm-modal-title"]').boundingBox())!;
  // Centre of the visible screen, whatever size the phone's viewport is (not a fixed 422).
  const viewportH = page.viewportSize()!.height;
  expect(Math.abs(box.y + box.height / 2 - viewportH / 2)).toBeLessThan(3);
  // The keyboard works in it, and nothing floats over its buttons.
  for (const name of ["Keep", "Discard"]) {
    await page.keyboard.press("Tab");
    const at = page.locator('[aria-labelledby="confirm-modal-title"] button:focus');
    await expect(at, name).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(page.locator("#confirm-modal-title")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit Sam Lee" })).toBeVisible();
  // Esc on the card asks, and the question stays up.
  await page.keyboard.press("Escape");
  await expect(page.locator("#confirm-modal-title")).toBeVisible();
});

test("the discard question's buttons are clear of Need help? on a small phone with large text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openCard(page);
  await openForm(page);
  await sheet(page).getByLabel("Email").fill("sam@example.com");
  await sheet(page).getByRole("button", { name: "Add partner" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  const box = page.locator('[aria-labelledby="confirm-modal-title"]');
  await box.evaluate((el) => {
    const all = [el, ...el.querySelectorAll<HTMLElement>("*")] as HTMLElement[];
    const sizes = all.map((n) => parseFloat(getComputedStyle(n).fontSize));
    all.forEach((n, i) => (n.style.fontSize = `${sizes[i] * 2}px`));
  });
  for (const b of await box.getByRole("button").all()) {
    await b.scrollIntoViewIfNeeded();
    expect(await b.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
  }
});

test("the field being typed in stays in view when the keyboard opens", async ({ page }) => {
  await openCard(page);
  await openForm(page);
  await page.setViewportSize({ width: 390, height: 664 });
  const phone = sheet(page).getByLabel("Phone (optional)");
  await phone.focus();
  await page.evaluate(() => {
    // An iPhone keyboard shrinks what is visible, not the page.
    Object.defineProperty(window.visualViewport!, "height", { value: 330, configurable: true });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(async () => {
    const b = (await phone.boundingBox())!;
    return b.y >= 0 && b.y + b.height <= 330;
  }).toBe(true);
});

test("an edit closed without Update does not replace the partner when the phone is turned", async ({ page }) => {
  await openCard(page);
  await openForm(page);
  await sheet(page).getByLabel("Email").fill("sam@example.com");
  await sheet(page).getByRole("button", { name: "Add partner" }).click();
  await page.getByRole("button", { name: "Edit Sam Lee" }).click();
  await sheet(page).getByLabel("Email").fill("");
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await page.setViewportSize({ width: 852, height: 393 });
  await expect(page.getByPlaceholder("Email *")).toHaveValue("sam@example.com");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Edit Sam Lee" })).toBeVisible();
});

test("a failed search says so instead of 'no players'", async ({ page }) => {
  await openCard(page);
  await page.route(/rest\/v1\/players\?.*ilike/, (r) => r.fulfill({ status: 400, contentType: "application/json", body: '{"message":"down"}' }));
  await trigger(page).click();
  await sheet(page).getByLabel(/Search by name/).fill("Sam Lee");
  await sheet(page).getByRole("button", { name: "Search", exact: true }).click();
  await expect(sheet(page).getByText("The search didn't go through. Try again.")).toBeVisible();
  await expect(sheet(page).getByText(/No players/)).toHaveCount(0);
});
