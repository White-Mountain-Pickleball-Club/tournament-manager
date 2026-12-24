import { test, expect, type Page } from "@playwright/test";

// Phone check for adding an org admin by searching for the person. Supabase and
// the admin-org-members function are mocked at the network layer; every call to
// the function is captured so the test can assert what would be sent.

const T0 = "2026-12-23T00:00:00Z";
const ORG = { id: "org-1", name: "Demo Club", slug: "demo", created_at: T0, updated_at: T0, deleted_at: null };
const P = (id: string, first: string, last: string, email: string | null, auth: string | null) => ({
  id, first_name: first, last_name: last, email, phone: null, auth_user_id: auth,
  created_at: T0, updated_at: T0, deleted_at: null,
});
const PEOPLE = [
  P("p-a", "Ada", "Account", "ada@example.com", "u-ada"),
  P("p-n", "Nora", "Noaccount", null, null),
  P("p-e", "Eli", "Email", "eli.with.a.very.long.address.on.file@example.com", null),
];
const MEMBER = {
  userId: "u-1", email: "org@example.com", role: "owner", createdAt: T0,
  firstName: "Olive", lastName: "Owner", playerId: "p-o", lastSignInAt: T0,
};

async function mock(page: Page, fn: (body: Record<string, unknown>) => { status: number; body: unknown }) {
  const calls: Record<string, unknown>[] = [];
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
  const user = { id: "u-1", aud: "authenticated", role: "authenticated", email: "org@example.com", app_metadata: {}, user_metadata: {}, created_at: T0 };
  const session = { access_token: "mock", refresh_token: "mock", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
  const host = new URL(process.env.E2E_SUPABASE_URL || "http://127.0.0.1:54321").hostname;
  await page.addInitScript(([k, s]) => localStorage.setItem(k, JSON.stringify(s)), [`sb-${host.split(".")[0]}-auth-token`, session] as const);
  await page.route("**/rest/v1/**", async (route) => {
    const u = route.request().url();
    const single = (route.request().headers()["accept"] ?? "").includes("vnd.pgrst.object");
    const pick = (rows: unknown[]) => route.fulfill(json(single ? (rows[0] ?? null) : rows));
    if (u.includes("/rpc/")) return route.fulfill(json([]));
    if (u.includes("/organizations")) return pick([ORG]);
    if (u.includes("/organization_members")) return pick([{ role: "owner" }]);
    if (u.includes("/players")) return pick(PEOPLE);
    return pick([]);
  });
  await page.route("**/auth/v1/**", (r) => r.fulfill(json({ user })));
  await page.route("**/functions/v1/admin-org-members", async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    calls.push(body);
    const r = body.action === "list" ? { status: 200, body: { members: [MEMBER] } } : fn(body);
    return route.fulfill(json(r.body, r.status));
  });
  return calls;
}

const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function openAdd(page: Page) {
  await page.goto("/admin/demo/settings/users");
  await page.getByRole("button", { name: "Add a person" }).click();
  await expect(page.getByText("Choose a person to add.")).toBeVisible();
}

async function pickPerson(page: Page, query: string, name: string) {
  await page.getByLabel(/search by name, email, or phone/).fill(query);
  await page.getByRole("button", { name: new RegExp(name) }).click();
}

test("no email field; someone with an account is added with no email, no overflow", async ({ page }) => {
  const calls = await mock(page, () => ({ status: 200, body: { members: [MEMBER], emailSent: false } }));
  await openAdd(page);
  await expect(page.getByPlaceholder("them@example.com")).toHaveCount(0);
  await expect(page.getByText(/sign in once before you add them/)).toHaveCount(0);

  await pickPerson(page, "Ada", "Ada Account");
  await expect(page.getByText("Ada Account can sign in now. No email will be sent.")).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(/Ada Account now has admin access/)).toBeVisible();
  expect(calls.find((c) => c.action === "add")).toMatchObject({ playerId: "p-a", role: "admin" });
});

test("blank email keeps Add disabled until filled; long address wraps", async ({ page }) => {
  const calls = await mock(page, () => ({ status: 200, body: { members: [MEMBER], emailSent: true } }));
  await openAdd(page);

  await pickPerson(page, "Nora", "Nora Noaccount");
  await expect(page.getByText(/We have no email for Nora Noaccount/)).toBeVisible();
  const add = page.getByRole("button", { name: "Add", exact: true });
  await expect(add).toBeDisabled();
  await page.getByLabel("Email").fill("nora@example.com");
  await expect(page.getByText(/sends a sign-in link to nora@example.com/)).toBeVisible();
  await expect(add).toBeEnabled();
  expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await noSideScroll(page)).toBe(true);
  await add.click();
  await expect(page.getByText(/We emailed a sign-in link to nora@example.com/)).toBeVisible();
  expect(calls.find((c) => c.action === "add")).toMatchObject({ playerId: "p-n", email: "nora@example.com" });
});

test("no account on file for the long email; says where the link goes", async ({ page }) => {
  await mock(page, () => ({ status: 200, body: { members: [MEMBER], emailSent: true } }));
  await openAdd(page);
  await pickPerson(page, "Eli", "Eli Email");
  await expect(page.getByText(/sends a sign-in link to eli\.with\.a\.very\.long/)).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
});

test("email failure says both things and offers to send again", async ({ page }) => {
  const calls = await mock(page, (b) =>
    b.action === "resend_signin"
      ? { status: 200, body: { ok: true } }
      : (() => {
          const eli = { ...MEMBER, userId: "u-9", role: "admin", firstName: "Eli", lastName: "Email" };
          return { status: 200, body: { member: eli, members: [MEMBER, eli], emailSent: false, emailError: "boom" } };
        })(),
  );
  await openAdd(page);
  await pickPerson(page, "Eli", "Eli Email");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(/now has access, but the sign-in email/)).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await page.getByRole("button", { name: "Send the email again" }).click();
  await expect(page.getByText(/We emailed a sign-in link to/)).toBeVisible();
  expect(calls.find((c) => c.action === "resend_signin")).toMatchObject({ userId: "u-9" });
});

test("new person needs first, last and email; shared email asks before granting", async ({ page }) => {
  const calls = await mock(page, (b) =>
    b.confirmSharedEmail
      ? { status: 200, body: { members: [MEMBER], emailSent: false } }
      : { status: 409, body: { error: "shared_email", otherName: "Pat Parent", email: "family@example.com" } },
  );
  await openAdd(page);
  await page.getByLabel(/search by name, email, or phone/).fill("Zed Newperson");
  await page.getByRole("button", { name: /Add new player/ }).click();
  const add = page.getByRole("button", { name: "Add", exact: true });
  await expect(add).toBeDisabled();
  await page.getByLabel("Email").fill("family@example.com");
  await expect(add).toBeEnabled();
  expect(await noSideScroll(page)).toBe(true);
  await add.click();
  await expect(page.getByText(/is the login for/)).toBeVisible();
  await page.getByRole("button", { name: "Yes, give access" }).click();
  await expect(page.getByText(/Zed Newperson now has admin access/)).toBeVisible();
  expect(calls.filter((c) => c.action === "add")).toHaveLength(2);
});
