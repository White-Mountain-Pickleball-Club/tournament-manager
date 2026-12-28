import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "../supabase";

// Every email sent for a club, with its delivery. Contact-list sends, briefings
// and summaries record themselves here; one-off emails (partner invites,
// waitlist offers, …) do so through supabase/functions/_shared/emailLog.ts.
// `kind` isn't in the generated `Database` types until the next regen, so the
// client is cast to an untyped SupabaseClient here (mirrors lib/orgContacts).
// RLS restricts reads to org members, so no extra guard is needed.
const untyped = supabase as unknown as SupabaseClient;

// The types an organizer can filter by, in the order the filter lists them.
export const EMAIL_KINDS: { value: string; label: string }[] = [
  { value: "broadcast", label: "Contact list" },
  { value: "briefing", label: "Player briefing" },
  { value: "summary", label: "Results summary" },
  { value: "partner_invite", label: "Partner invite" },
  { value: "partner_change", label: "Partner change" },
  { value: "partner_withdrawal", label: "Partner withdrew" },
  { value: "registration_change", label: "Registration change" },
  { value: "waitlist_offer", label: "Waitlist offer" },
  { value: "tournament_cancelled", label: "Tournament cancelled" },
  { value: "contact_form", label: "Contact form" },
  { value: "sign_in_link", label: "Sign-in link" },
  { value: "welcome", label: "Welcome" },
];

export const emailKindLabel = (kind: string): string =>
  EMAIL_KINDS.find((k) => k.value === kind)?.label ?? "Email";

export const EMAIL_PAGE_SIZE = 50;

export type BroadcastCounts = {
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  complained: number;
  unsubscribed: number;
};

export type BroadcastSummary = {
  id: string;
  kind: string;
  subject: string;
  sentAt: string;
  recipientCount: number;
  /** How many it went out to, when that is known to be fewer. */
  partlySent: number | null;
  /** The mail service never confirmed any of it. */
  unconfirmed: boolean;
  counts: BroadcastCounts;
  /** Set when it went to exactly one person. */
  only: BroadcastRecipient | null;
};

export type BroadcastRecipient = {
  id: string;
  /** Null when the person's record was removed after the send. */
  playerId: string | null;
  playerName: string;
  email: string;
  status: string;
  /** False when no delivery reports can arrive for this email. */
  tracked: boolean;
  deliveredAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  bouncedAt: string | null;
  complainedAt: string | null;
  unsubscribedAt: string | null;
};

const RECIPIENT_COLUMNS =
  "id, player_id, email, status, resend_email_id, delivered_at, opened_at, clicked_at, bounced_at, complained_at, unsubscribed_at, players(first_name, last_name)";

type RecipientRow = Record<string, string | null> & {
  players: { first_name: string | null; last_name: string | null } | null;
};

function toRecipient(r: RecipientRow): BroadcastRecipient {
  return {
    id: r.id as string,
    playerId: r.player_id ?? null,
    playerName: `${r.players?.first_name ?? ""} ${r.players?.last_name ?? ""}`.trim(),
    email: r.email as string,
    status: r.status ?? "sent",
    tracked: !!r.resend_email_id,
    deliveredAt: r.delivered_at ?? null,
    openedAt: r.opened_at ?? null,
    clickedAt: r.clicked_at ?? null,
    bouncedAt: r.bounced_at ?? null,
    complainedAt: r.complained_at ?? null,
    unsubscribedAt: r.unsubscribed_at ?? null,
  };
}

// From here on, a send without a single recipient row is one that got no clear
// answer: refused sends are removed, accepted ones have rows.
const UNCONFIRMED_SINCE = Date.parse("2026-12-28T00:00:00Z");

// One page of sends, newest first, with delivery counts aggregated from the
// per-recipient event timestamps (race-free, no rollup columns). Recipients are
// embedded so the API's row cap applies per send, not across the whole page.
export async function fetchBroadcasts(
  orgId: string,
  { kind, offset = 0 }: { kind?: string | null; offset?: number } = {},
): Promise<{ sends: BroadcastSummary[]; more: boolean }> {
  let q = untyped
    .from("contact_broadcasts")
    .select(
      `id, kind, subject, sent_at, recipient_count, recipients:contact_broadcast_recipients(${RECIPIENT_COLUMNS})`,
    )
    .eq("organization_id", orgId);
  if (kind) q = q.eq("kind", kind);
  // One extra row says whether there is another page. `id` breaks ties so a
  // page boundary never repeats or drops a send.
  const { data, error } = await q
    .order("sent_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + EMAIL_PAGE_SIZE);
  if (error) throw new Error(error.message);
  type Row = {
    id: string;
    kind: string;
    subject: string;
    sent_at: string;
    recipient_count: number;
    recipients: RecipientRow[] | null;
  };
  const rows = (data ?? []) as unknown as Row[];
  const sends = rows.slice(0, EMAIL_PAGE_SIZE).map((b) => {
    const recipients = (b.recipients ?? []).map(toRecipient);
    const count = (at: keyof BroadcastRecipient) => recipients.filter((r) => r[at]).length;
    return {
      id: b.id,
      kind: b.kind,
      subject: b.subject,
      sentAt: b.sent_at,
      recipientCount: b.recipient_count,
      // Only accepted emails get a row. The API returns at most 1000 of them.
      partlySent:
        recipients.length > 0 && recipients.length < Math.min(b.recipient_count, 1000) ? recipients.length : null,
      // Older sends without rows were never tracked.
      unconfirmed: recipients.length === 0 && Date.parse(b.sent_at) >= UNCONFIRMED_SINCE,
      counts: {
        delivered: count("deliveredAt"),
        opened: count("openedAt"),
        clicked: count("clickedAt"),
        bounced: count("bouncedAt"),
        complained: count("complainedAt"),
        unsubscribed: count("unsubscribedAt"),
      },
      only: b.recipient_count === 1 && recipients.length === 1 ? recipients[0] : null,
    };
  });
  return { sends, more: rows.length > EMAIL_PAGE_SIZE };
}

// The one state worth showing for a recipient, problems first.
export function deliveryState(r: BroadcastRecipient): string {
  if (r.complainedAt) return "complained";
  if (r.bouncedAt) return "bounced";
  if (r.unsubscribedAt) return "unsubscribed";
  if (r.clickedAt) return "clicked";
  if (r.openedAt) return "opened";
  if (r.deliveredAt) return "delivered";
  return r.status;
}

// When the state above happened; null while it is only sent.
export function deliveryAt(r: BroadcastRecipient): string | null {
  return (
    r.complainedAt ??
    r.bouncedAt ??
    r.unsubscribedAt ??
    r.clickedAt ??
    r.openedAt ??
    r.deliveredAt
  );
}

// Per-recipient rows for one send (drill-down).
export async function fetchBroadcastRecipients(
  broadcastId: string,
): Promise<BroadcastRecipient[]> {
  const { data, error } = await untyped
    .from("contact_broadcast_recipients")
    .select(RECIPIENT_COLUMNS)
    .eq("broadcast_id", broadcastId)
    .order("email", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as RecipientRow[]).map(toRecipient);
}
