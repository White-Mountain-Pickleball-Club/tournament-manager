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

export async function logSentEmail(
  admin: Db,
  o: {
    organizationId: string | null | undefined;
    kind: EmailKind;
    subject: string;
    recipients: LoggedRecipient[];
    sentBy?: string | null;
  },
): Promise<void> {
  if (!o.organizationId || o.recipients.length === 0) return;
  try {
    const { data, error } = await admin
      .from("contact_broadcasts")
      .insert({
        organization_id: o.organizationId,
        kind: o.kind,
        subject: o.subject,
        body: "",
        recipient_count: o.recipients.length,
        sent_by: o.sentBy ?? null,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error(error?.message ?? "no row");
    const { error: recErr } = await admin.from("contact_broadcast_recipients").insert(
      o.recipients.map((r) => ({
        broadcast_id: data.id,
        player_id: r.playerId ?? null,
        email: r.email,
        resend_email_id: r.resendId ?? null,
      })),
    );
    if (recErr) throw new Error(recErr.message);
  } catch (e) {
    console.error(`email log failed (${o.kind})`, String((e as { message?: string })?.message ?? e));
  }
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
