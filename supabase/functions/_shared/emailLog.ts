// _shared/emailLog.ts
//
// Records a one-off email (partner invite, waitlist offer, …) in the same two
// tables a contact-list send uses, so Email → History lists it and
// resend-webhook tracks its delivery. Call it only after the send succeeded.
//
// NEVER throws: the email is already out, so a failed record must not turn the
// caller's success into an error.
//
// No body is stored. These emails carry private links (invite tokens, sign-in
// links) and org members can read this table.

export type EmailKind =
  | "partner_invite"
  | "partner_change"
  | "partner_withdrawal"
  | "registration_change"
  | "waitlist_offer"
  | "tournament_cancelled"
  | "contact_form"
  | "sign_in_link"
  | "welcome"
  | "briefing"
  | "summary";

export type LoggedRecipient = {
  email: string;
  playerId?: string | null;
  // Resend's email id; without it the row stays at "sent".
  resendId?: string | null;
};

// deno-lint-ignore no-explicit-any
type Db = any;

type LogHeader = {
  organizationId: string | null | undefined;
  kind: EmailKind;
  subject: string;
  sentBy?: string | null;
};

// For a send that goes out one person at a time: open the record on the first
// success, then add each person right after their email. resend-webhook drops
// events for ids it can't find, so saving them all at the end loses the early
// "delivered" ones.
export function openEmailLog(admin: Db, h: LogHeader): { add: (r: LoggedRecipient) => Promise<void> } {
  let id: string | null = null;
  let count = 0;
  return {
    async add(r) {
      if (!h.organizationId) return;
      try {
        if (!id) id = await insertHeader(admin, h, 1);
        await insertRecipients(admin, id, [r]);
        count++;
        if (count > 1) {
          const { error } = await admin.from("contact_broadcasts").update({ recipient_count: count }).eq("id", id);
          if (error) throw new Error(error.message);
        }
      } catch (e) {
        logFailure(h.kind, e);
        if (id && count === 0) {
          await dropHeader(admin, id);
          id = null;
        }
      }
    },
  };
}

export async function logSentEmail(
  admin: Db,
  o: LogHeader & { recipients: LoggedRecipient[] },
): Promise<void> {
  if (!o.organizationId || o.recipients.length === 0) return;
  let id: string | null = null;
  try {
    id = await insertHeader(admin, o, o.recipients.length);
    await insertRecipients(admin, id, o.recipients);
  } catch (e) {
    logFailure(o.kind, e);
    if (id) await dropHeader(admin, id);
  }
}

async function insertHeader(admin: Db, h: LogHeader, count: number): Promise<string> {
  const { data, error } = await admin
    .from("contact_broadcasts")
    .insert({
      organization_id: h.organizationId,
      kind: h.kind,
      subject: h.subject,
      body: "",
      recipient_count: count,
      sent_by: h.sentBy ?? null,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "no row");
  return data.id;
}

async function insertRecipients(admin: Db, broadcastId: string, recipients: LoggedRecipient[]): Promise<void> {
  const { error } = await admin.from("contact_broadcast_recipients").insert(
    recipients.map((r) => ({
      broadcast_id: broadcastId,
      player_id: r.playerId ?? null,
      email: r.email,
      resend_email_id: r.resendId ?? null,
    })),
  );
  if (error) throw new Error(error.message);
}

// A record with nobody on it would show as sent to someone it can't name.
async function dropHeader(admin: Db, id: string): Promise<void> {
  try {
    await admin.from("contact_broadcasts").delete().eq("id", id);
  } catch {
    /* already reported */
  }
}

function logFailure(kind: EmailKind, e: unknown): void {
  console.error(`email log failed (${kind})`, String((e as { message?: string })?.message ?? e));
}

// The id Resend returns for an accepted email; null when it can't be read.
export async function resendIdOf(resp: Response): Promise<string | null> {
  try {
    const id = ((await resp.json()) as { id?: unknown })?.id;
    return typeof id === "string" ? id : null;
  } catch {
    return null;
  }
}
