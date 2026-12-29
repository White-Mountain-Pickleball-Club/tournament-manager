// What a saved email draft holds and how it reads in a list. Pure (no Supabase
// import), so it is unit-tested; the queries are in lib/emailDrafts.
import type { SourceFilter } from "./contactSource";

export type RecipientFilters = { source: SourceFilter; addedSince: string; search: string };

export type DraftContent = {
  subject: string;
  body: string;
  bodyIsHtml: boolean;
  replyTo: string;
  filters: RecipientFilters;
  excluded: string[];
  /** Everyone its filters matched when it was saved; null when not known. */
  known: string[] | null;
  /** Everyone else on the list then, whom the filters left out. */
  others: string[];
  /** PDFs that go with it. Only the names are saved, never the files. */
  attachmentNames: string[];
};

export const NO_FILTERS: RecipientFilters = { source: "all", addedSince: "", search: "" };

export const emptyContent = (replyTo: string): DraftContent => ({
  subject: "",
  body: "",
  bodyIsHtml: false,
  replyTo,
  filters: NO_FILTERS,
  excluded: [],
  known: null,
  others: [],
  attachmentNames: [],
});

const SOURCES: SourceFilter[] = ["all", "registrant", "import", "manual"];

/** Filters as stored (jsonb). Anything unreadable falls back to no filter. */
export function parseFilters(raw: unknown): RecipientFilters {
  const f = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    source: SOURCES.find((s) => s === f.source) ?? "all",
    addedSince: typeof f.addedSince === "string" ? f.addedSince : "",
    search: typeof f.search === "string" ? f.search : "",
  };
}

/** Stored beside the filters, which left these people out. */
export function parseOthers(raw: unknown): string[] {
  const others = (raw as { others?: unknown } | null)?.others;
  return Array.isArray(others) ? others.filter((id): id is string => typeof id === "string") : [];
}

export function sameContent(a: DraftContent, b: DraftContent): boolean {
  const key = (c: DraftContent) =>
    JSON.stringify([
      c.subject, c.body, c.bodyIsHtml, c.replyTo,
      c.filters.source, c.filters.addedSince, c.filters.search,
      [...c.excluded].sort(), c.known && [...c.known].sort(), [...c.attachmentNames].sort(),
    ]);
  return key(a) === key(b);
}

/** The first few names, then how many more, so a long list stays short. */
export const firstNames = (names: string[]): string =>
  listNames(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names);

/** Who the filters match now but didn't when it was saved, and hasn't been decided on. */
export const joinedSince = (c: Pick<DraftContent, "known" | "excluded">, listed: string[]): string[] => {
  if (!c.known) return [];
  const settled = new Set([...c.known, ...c.excluded]);
  return listed.filter((id) => !settled.has(id));
};

/** Changes the filters. That chooses whoever was on the list at the save and
 *  the filters left out. `joined`, and anyone new, are still asked about. */
export function withFilters(c: DraftContent, f: Partial<RecipientFilters>, joined: string[]): DraftContent {
  return {
    ...c,
    filters: { ...c.filters, ...f },
    known: c.known && [...new Set([...c.known, ...c.others.filter((id) => !joined.includes(id))])],
    others: [],
  };
}

/** What a save records of the contact list: who the filters match, and who they
 *  leave out. Anyone new and not decided on is in neither, so is asked about. */
export function listAtSave(
  c: Pick<DraftContent, "known" | "others" | "excluded">, listed: string[], matched: string[],
): Pick<DraftContent, "known" | "others"> {
  const undecided = new Set(joinedSince(c, matched));
  const inMatch = new Set(matched);
  const seen = c.known && new Set([...c.known, ...c.others]);
  return {
    known: matched.filter((id) => !undecided.has(id)),
    others: listed.filter((id) => !inMatch.has(id) && (!seen || seen.has(id))),
  };
}

export const hasWords = (c: Pick<DraftContent, "subject" | "body">): boolean =>
  c.subject.trim() !== "" || c.body.trim() !== "";

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" };

/** First line of the message for the list, without HTML tags. */
export function draftPreview(body: string, isHtml: boolean): string {
  const text = isHtml
    ? body
        .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, " ")
        .replace(/<br\s*\/?>|<\/(p|div|h[1-6]|li|tr)>/gi, "\n")
        .replace(/<[^>]*>/g, " ")
        .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (_, e: string) => ENTITIES[e])
    : body;
  const line = text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).find(Boolean) ?? "";
  return line.slice(0, 200);
}

/** "today, 2:14 PM", "Dec 27, 2:14 PM", with the year when it isn't this one. */
export const clockTime = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

export function draftTime(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const time = clockTime(iso);
  if (d.toDateString() === now.toDateString()) return `today, ${time}`;
  const day = d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return `${day}, ${time}`;
}

export const listNames = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const SEND_ERRORS: Record<string, string> = {
  no_recipients: "None of these people can be emailed now.",
  invalid_reply_to: "The reply-to address isn't valid.",
  consent_required: "Tick the permission box first.",
  forbidden_org_staff_only: "Only this club's staff can send its emails.",
  unauthorized: "You've been signed out. Sign in again to send.",
  organization_not_found: "This club couldn't be found.",
  attachment_invalid: "One of the PDFs couldn't be read. Remove it and attach it again.",
  attachment_too_large: "The PDFs are too big. Remove one and try again.",
  too_many_attachments: "There are too many PDFs. Remove one and try again.",
};

const TEST_ERRORS: Record<string, string> = {
  // The function on the server is older than this page.
  consent_required: "Test emails aren't available here yet. Try again in a few minutes.",
  invalid_test: "The other email address isn't valid.",
  no_test_recipients: "No email address was found for the people you chose.",
  unauthorized: "You've been signed out. Sign in again to send a test.",
};
/** Why a test didn't go, in plain words. A test never reaches the contacts. */
export const testErrorText = (reason: string): string =>
  `${TEST_ERRORS[reason.trim()] ?? sendErrorText(reason)} Nothing went to your contacts.`;

export type TestReply = { sent: number; failed: ("me" | "email" | "admin")[]; uncertain?: boolean };

/** How a test went. `typed` is the address that was typed in, if any. */
export function testResultText(r: TestReply, typed: string): { ok: boolean; text: string } {
  const total = r.sent + r.failed.length;
  if (r.failed.length === 0) {
    return { ok: true, text: `Test sent to ${total} ${total === 1 ? "address" : "addresses"}. Check the inbox, and spam if it isn't there.` };
  }
  const admins = r.failed.filter((w) => w === "admin").length;
  const missed = listNames([
    ...(r.failed.includes("me") ? ["you"] : []),
    ...(r.failed.includes("email") ? [typed] : []),
    ...(admins > 0 ? [`${admins} club admin${admins === 1 ? "" : "s"}`] : []),
  ]);
  const how = r.uncertain ? "couldn't be confirmed" : "failed";
  return {
    ok: false,
    text: `${r.sent > 0 ? `Test sent to ${r.sent} of ${total} addresses. It` : "The test"} ${how} for ${missed}. Nothing went to your contacts.`,
  };
}

// The mail service answered and said no. A dropped connection isn't an answer:
// it may have taken the emails first.
const refused = (reason: string) => /no emails went out/i.test(reason) && /→ 4(?!08)\d\d/.test(reason);

/** The send function's answer in plain words. Anything not known here (a code,
 *  a database or mail-service message) becomes one plain sentence. */
export function sendErrorText(reason: string): string {
  const known = SEND_ERRORS[reason.trim()];
  if (known) return known;
  const most = /^too_many_recipients \(max (\d+)\)/.exec(reason);
  if (most) return `That's too many people for one email. The most is ${Number(most[1]).toLocaleString("en-US")}.`;
  if (refused(reason)) return "The email service refused this email. Try again. If it keeps happening, contact Bert & Erne.";
  return "The send stopped because of a problem on our side.";
}

/** True only when it is known that nobody got the email. A timeout or crash is
 *  not proof, so the draft then stays marked. `started`: an earlier part of the
 *  same send was accepted, so only the function's own count is proof. */
export function nothingWasSent(status: number | undefined, message: string, started = false): boolean {
  if (refused(message)) return true;
  return !started && status !== undefined && status >= 400 && status < 500 && status !== 408;
}
