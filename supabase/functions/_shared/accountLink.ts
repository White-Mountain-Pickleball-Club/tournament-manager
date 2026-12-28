// _shared/accountLink.ts
//
// The account-and-link steps shared by every admin flow that has to turn "a
// person on file" into "a person who can sign in": find the login for an
// email, create one, link it to the player record, and email a one-tap
// sign-in link. Extracted from admin-onboard-player so admin-org-members
// (add an admin by searching for them) reuses it instead of copying it.
//
// generateLink only GENERATES a token — Supabase sends nothing. We email the
// /auth/confirm link ourselves via Resend (the magic-link shape that
// AuthConfirmPage already verifies).

import { renderEmailHtml, escapeHtml } from "./email-layout.ts";
import { resendIdOf } from "./emailLog.ts";

export const SITE_URL = "https://bertanderne.com";

// The remote-imported supabase client is untyped in the Deno runtime.
// deno-lint-ignore no-explicit-any
type Db = any;

// Exact, case-insensitive lookup through the database function — no paging
// through the auth user list, so it can't miss a login past the first page.
export async function findAuthUserIdByEmail(admin: Db, email: string): Promise<string | null> {
  const { data } = await admin.rpc("find_user_by_email", { p_email: email });
  return (data as string | null) ?? null;
}

// email_confirm:true so generateLink('magiclink') works immediately; the
// person still has to receive and click the link (that is the ownership proof).
export async function createConfirmedAuthUser(
  admin: Db,
  email: string,
): Promise<{ id: string } | { error: string }> {
  const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error || !data?.user?.id) return { error: error?.message ?? "unknown" };
  return { id: data.user.id as string };
}

// Link only while the player is still unlinked, so it can never steal a record.
export async function linkPlayerToAuthUser(
  admin: Db,
  playerId: string,
  authUserId: string,
): Promise<{ error: string | null }> {
  const { error } = await admin
    .from("players")
    .update({ auth_user_id: authUserId })
    .eq("id", playerId)
    .is("auth_user_id", null);
  return { error: error?.message ?? null };
}

// Only an in-app relative path is a valid post-login landing (never an
// external URL) — it becomes ?next= that AuthConfirmPage navigates to.
export function sanitizeNext(next: string | undefined, fallback = "/my-tournaments"): string {
  const n = (next ?? "").trim();
  if (n.startsWith("/") && !n.startsWith("//")) return n;
  return fallback;
}

export type LoginLinkEmail = {
  resendApiKey: string;
  fromAddress: string;
  email: string;
  firstName?: string | null;
  next?: string;
  // Optional copy overrides; the defaults are the attendee onboarding email.
  subject?: string;
  bodyHtml?: string;
  ctaLabel?: string;
};

// Mint a single-use magic link and email it. Returns an error message instead
// of throwing so each caller can word the failure its own way.
export async function sendLoginLinkEmail(
  admin: Db,
  o: LoginLinkEmail,
): Promise<{ ok: true; resendId: string | null } | { ok: false; error: string }> {
  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: o.email,
    options: { redirectTo: SITE_URL },
  });
  const tokenHash = (linkData?.properties as { hashed_token?: string } | undefined)?.hashed_token;
  if (linkErr || !tokenHash) {
    return { ok: false, error: linkErr?.message ?? "Could not generate a login link." };
  }

  const loginUrl =
    `${SITE_URL}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}` +
    `&type=magiclink&next=${encodeURIComponent(sanitizeNext(o.next))}`;

  const first = (o.firstName ?? "").trim();
  const html = renderEmailHtml({
    heading: first ? `Hi ${escapeHtml(first)} —` : "Your login link",
    bodyHtml:
      o.bodyHtml ??
      `<p style="margin:0 0 16px;font-size:15px;color:#4a5159;line-height:1.6;">
      Tap the button below to sign in to your bert &amp; erne account — no password needed.
      You'll land right where you need to be to register and pay.
    </p>
    <p style="margin:0;font-size:14px;color:#6b7280;line-height:1.6;">
      This link is single-use and expires shortly. If you didn't expect it, you can ignore this email.
    </p>`,
    ctaLabel: o.ctaLabel ?? "Log in",
    ctaUrl: loginUrl,
  });

  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${o.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: o.fromAddress,
      to: o.email,
      subject: o.subject ?? "Your bert & erne login link",
      html,
      text: `Sign in to bert & erne: ${loginUrl}\n\nThis link is single-use and expires shortly.`,
    }),
  });
  if (!resp.ok) return { ok: false, error: `Email send failed: ${await resp.text()}` };
  return { ok: true, resendId: await resendIdOf(resp) };
}
