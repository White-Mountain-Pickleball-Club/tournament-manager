// Who a club email goes to, and what the mail service's answer proves.
// Pure (fetch is passed in), so web/src/lib/broadcastDelivery.test.ts covers it.

export type Recipient = { playerId: string; email: string; first: string; last: string };

/** Narrows to the people picked, THEN keeps one per address. The other way
 *  round, someone removed could stand in for the person kept at a shared
 *  address, who would silently get nothing. `picked` undefined = everyone. */
export function chooseRecipients(all: Recipient[], picked?: string[]): Recipient[] {
  const wanted = picked && new Set(picked);
  const seen = new Set<string>();
  // Sorted, so every window of an attachment send sees the same list.
  return [...all]
    .sort((a, b) => cmp(a.email, b.email) || cmp(a.playerId, b.playerId))
    .filter((r) => {
      if ((wanted && !wanted.has(r.playerId)) || seen.has(r.email)) return false;
      seen.add(r.email);
      return true;
    });
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The mail service read the request and said no, so it sent nothing. A 5xx,
 *  a timeout or a dropped connection may come after it took the emails. */
export const isRefusal = (status: number): boolean => status >= 400 && status < 500 && status !== 408;

export type BatchResult =
  | { outcome: "accepted"; ids: (string | null)[] }
  | { outcome: "refused" | "uncertain"; error: string };

/** One POST /emails/batch. Never throws. */
export async function sendBatch(apiKey: string, emails: unknown[], post: typeof fetch = fetch): Promise<BatchResult> {
  const what = "resend POST /emails/batch";
  try {
    const resp = await post("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(emails),
    });
    const text = await resp.text();
    if (!resp.ok) {
      return { outcome: isRefusal(resp.status) ? "refused" : "uncertain", error: `${what} → ${resp.status}: ${text}` };
    }
    const data = (JSON.parse(text) as { data?: { id?: string }[] } | null)?.data;
    if (!Array.isArray(data) || data.length !== emails.length) {
      return { outcome: "uncertain", error: `${what} → ${resp.status}: unexpected reply` };
    }
    return { outcome: "accepted", ids: data.map((d) => d?.id ?? null) };
  } catch (e) {
    return { outcome: "uncertain", error: `${what}: ${String((e as { message?: string })?.message ?? e)}` };
  }
}

/** Shown to staff when no email is known to have gone out, but some may have. */
export const UNCERTAIN_SEND =
  "The email service didn't confirm this send. Some of these emails may have gone out, so check History before sending again.";

// ── Test sends ──────────────────────────────────────────────────────

export type TestTo = { me: boolean; admins: boolean; email: string | null };
export type TestWho = "me" | "email" | "admin";

/** Reads a request's `test`. Null when it isn't usable, which the caller must
 *  refuse: a test that can't be read must never become a send to the club. */
export function parseTestTo(raw: unknown): TestTo | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { me, admins, email } = raw as Record<string, unknown>;
  if (email != null && typeof email !== "string") return null;
  const typed = (email ?? "").trim();
  // No commas or brackets, so one address can't be read as several.
  if (typed && !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(typed)) return null;
  return { me: me === true, admins: admins === true, email: typed || null };
}

/** Who gets the test, one email per address: the sender, the typed address,
 *  then the admins who are neither. */
export function testRecipients(to: TestTo, senderEmail: string | null, adminEmails: string[]): { who: TestWho; email: string }[] {
  const all: { who: TestWho; email: string }[] = [
    ...(to.me && senderEmail ? [{ who: "me" as const, email: senderEmail }] : []),
    ...(to.email ? [{ who: "email" as const, email: to.email }] : []),
    ...(to.admins ? adminEmails.map((email) => ({ who: "admin" as const, email })) : []),
  ];
  const seen = new Set<string>();
  return all.filter(({ email }) => {
    const key = email.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
