// supabase/functions/offer-waitlist-spot/index.ts
//
// Organizer offers an open spot to a waitlisted player. Flips the registration
// from 'waitlisted' to 'waitlisted_pending_payment' (spot reserved — pay to
// claim, the same state promote_from_waitlist produces) and EMAILS the player a
// link to claim it. Until now a promoted player was never told: the only
// signal was a "pay to claim" line on the public page if they happened to
// visit. This closes that gap for organizer-driven offers.
//
// If the registration has a CONFIRMED doubles partner who is also 'waitlisted',
// the partner is promoted and emailed alongside — mirrors promote_from_waitlist
// (DB), which already carries the confirmed partner along. A team is never left
// half on the waitlist / half pay-to-claim. A partner who is already paid,
// pending payment, or otherwise not 'waitlisted' is left untouched.
//
// Also re-sends the offer email for a registration that is already in
// 'waitlisted_pending_payment' (e.g. promoted automatically by withdraw_self),
// so the organizer can nudge someone who hasn't paid.
//
// Two kinds of caller:
//   1. ORG-STAFF (signed in; member of the tournament's org, or a platform admin).
//   2. The club computer, acting on an offer the organizer already approved:
//      header `x-fleet-token` matching the project secret
//      FLEET_WAITLIST_OFFER_TOKEN. It MUST also send `approvalId` (uuid) and
//      `approvedBy` (text) — 400 without them. Secret unset or wrong → 401.
//      Treated as acting for the tournament's org; reply-to is the org's
//      contact_email only (no signed-in user to fall back to).
// Every call writes one `waitlist_offers` audit row (offered_via staff|fleet).
//
// Body:    { registrationId: string, approvalId?: string, approvedBy?: string }
// Returns: {
//   registrationId, status, emailed: boolean, email?: string, detail?: string,
//   partner?: { registrationId: string, promoted: boolean, emailed: boolean, email?: string, detail?: string }
// }
//
// Required secrets (auto-injected): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// Required secrets (set per project): RESEND_API_KEY, RESEND_FROM_ADDRESS.
// Optional secret: FLEET_WAITLIST_OFFER_TOKEN (enables the club-computer caller).

// @ts-expect-error remote import resolved at runtime by Deno
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { logSentEmail, resendIdOf } from "../_shared/emailLog.ts";
import { renderEmailHtml, escapeHtml } from "../_shared/email-layout.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-fleet-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SITE_URL = "https://bertanderne.com";

type Body = { registrationId?: string; approvalId?: string; approvedBy?: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Constant-time string compare: hash both sides so length never leaks and the
// XOR loop always runs the full digest.
async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// The remote-imported supabase client is untyped in the Deno runtime.
// deno-lint-ignore no-explicit-any
type Db = any;

// @ts-expect-error Deno global in edge runtime
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    // @ts-expect-error Deno env
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    // @ts-expect-error Deno env
    const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_KEY);
    // @ts-expect-error Deno env
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    // @ts-expect-error Deno env
    const rawFrom = Deno.env.get("RESEND_FROM_ADDRESS");

    // ── 1. Caller ────────────────────────────────────────────────────
    // A request carrying x-fleet-token is the club computer; it never falls
    // through to the sign-in path, so a bad token is a plain 401.
    const fleetHeader = req.headers.get("x-fleet-token");
    const isFleet = fleetHeader !== null;
    let authUserId: string | null = null;
    let callerEmail: string | undefined;
    if (isFleet) {
      // @ts-expect-error Deno env
      const fleetSecret = Deno.env.get("FLEET_WAITLIST_OFFER_TOKEN");
      if (!fleetSecret || !fleetHeader || !(await timingSafeEqual(fleetHeader, fleetSecret))) {
        return json({ error: "unauthorized" }, 401);
      }
    } else {
      const jwt = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
      const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
      if (userErr || !userData?.user) return json({ error: "unauthorized" }, 401);
      authUserId = userData.user.id;
      callerEmail = userData.user.email;
    }

    // ── 2. Input + registration ─────────────────────────────────────
    const body = (await req.json().catch(() => ({}))) as Body;
    const { registrationId } = body;
    if (!registrationId) return json({ error: "registrationId is required" }, 400);
    let approvalId: string | null = null;
    let approvedBy: string | null = null;
    if (isFleet) {
      approvalId = typeof body.approvalId === "string" ? body.approvalId.trim() : "";
      approvedBy = typeof body.approvedBy === "string" ? body.approvedBy.trim() : "";
      if (!UUID_RE.test(approvalId)) return json({ error: "approvalId (uuid) is required" }, 400);
      if (!approvedBy) return json({ error: "approvedBy is required" }, 400);
    }

    const { data: reg, error: regErr } = await admin
      .from("event_registrations")
      .select(
        "id, status, player_id, event_id, partner_registration_id, partner_status, events!inner(id, name, tournament_id, tournaments!inner(id, name, slug, organization_id, organizations!inner(id, name, slug, contact_email)))",
      )
      .eq("id", registrationId)
      .is("deleted_at", null)
      .maybeSingle();
    if (regErr) throw new Error(`registration: ${regErr.message}`);
    if (!reg) return json({ error: "registration_not_found" }, 404);

    type Joined = {
      id: string;
      status: string;
      player_id: string;
      event_id: string;
      partner_registration_id: string | null;
      partner_status: string;
      events: {
        id: string;
        name: string;
        tournaments: {
          id: string;
          name: string;
          slug: string;
          organization_id: string;
          organizations: { id: string; name: string; slug: string; contact_email: string | null };
        };
      };
    };
    const r = reg as unknown as Joined;
    const event = r.events;
    const t = event.tournaments;
    const org = t.organizations;

    if (!isFleet && !(await isOrgStaff(admin, t.organization_id, authUserId!))) {
      return json({ error: "forbidden_org_staff_only" }, 403);
    }
    if (r.status !== "waitlisted" && r.status !== "waitlisted_pending_payment") {
      return json({ error: "not_on_waitlist", status: r.status }, 409);
    }

    const wasFreshOffer = r.status === "waitlisted";

    // ── 3. Reserve the spot (idempotent for an already-offered reg) ──
    if (wasFreshOffer) {
      const { error: upErr } = await admin
        .from("event_registrations")
        .update({ status: "waitlisted_pending_payment", waitlist_position: null, updated_at: new Date().toISOString() })
        .eq("id", r.id)
        .eq("status", "waitlisted");
      if (upErr) throw new Error(`promote: ${upErr.message}`);
    }

    // ── 3b. Carry a CONFIRMED, still-waitlisted partner along ────────
    // Mirrors promote_from_waitlist (DB): a doubles team is never left half
    // promoted. Only on a fresh offer — a partner already paid / pending /
    // otherwise off the waitlist is untouched.
    let partnerRow: { id: string; player_id: string } | null = null;
    if (wasFreshOffer && r.partner_registration_id && r.partner_status === "confirmed") {
      const { data: partnerReg } = await admin
        .from("event_registrations")
        .select("id, player_id, status")
        .eq("id", r.partner_registration_id)
        .eq("event_id", r.event_id)
        .is("deleted_at", null)
        .maybeSingle();
      if (partnerReg && partnerReg.status === "waitlisted") {
        const { error: partnerUpErr } = await admin
          .from("event_registrations")
          .update({ status: "waitlisted_pending_payment", waitlist_position: null, updated_at: new Date().toISOString() })
          .eq("id", partnerReg.id)
          .eq("status", "waitlisted");
        if (partnerUpErr) throw new Error(`promote_partner: ${partnerUpErr.message}`);
        partnerRow = { id: partnerReg.id, player_id: partnerReg.player_id };
      }
    }

    // ── 4. Email the player(s) ────────────────────────────────────────
    const primary = await sendOfferEmail(admin, r.player_id, event, t, org, resendApiKey, rawFrom, callerEmail);
    const result: Record<string, unknown> = {
      registrationId: r.id,
      status: "waitlisted_pending_payment",
      emailed: primary.emailed,
      ...(primary.email ? { email: primary.email } : {}),
      ...(primary.detail ? { detail: primary.detail } : {}),
    };

    if (partnerRow) {
      const partnerEmail = await sendOfferEmail(admin, partnerRow.player_id, event, t, org, resendApiKey, rawFrom, callerEmail);
      result.partner = {
        registrationId: partnerRow.id,
        promoted: true,
        emailed: partnerEmail.emailed,
        ...(partnerEmail.email ? { email: partnerEmail.email } : {}),
        ...(partnerEmail.detail ? { detail: partnerEmail.detail } : {}),
      };
    }

    // ── 5. Audit: one row per call, both paths ───────────────────────
    const { error: auditErr } = await admin.from("waitlist_offers").insert({
      registration_id: r.id,
      offered_via: isFleet ? "fleet" : "staff",
      offered_by_user_id: authUserId,
      approval_id: approvalId,
      approved_by: approvedBy,
      was_fresh_offer: wasFreshOffer,
      emailed: primary.emailed,
      partner_registration_id: partnerRow?.id ?? null,
    });
    // The offer already went out; a failed audit write is logged, not fatal.
    if (auditErr) console.error("waitlist_offers audit failed", auditErr.message);

    return json(result);
  } catch (e) {
    return json(
      { error: "internal_error", detail: String((e as { message?: string })?.message ?? e) },
      500,
    );
  }
});

type EventInfo = { id: string; name: string };
type TournamentInfo = { id: string; name: string; slug: string };
type OrgInfo = { id: string; name: string; slug: string; contact_email: string | null };

async function sendOfferEmail(
  admin: Db,
  playerId: string,
  event: EventInfo,
  t: TournamentInfo,
  org: OrgInfo,
  resendApiKey: string | undefined,
  rawFrom: string | undefined,
  callerEmail: string | undefined,
): Promise<{ emailed: boolean; email?: string; detail?: string }> {
  const { data: player } = await admin
    .from("players")
    .select("id, first_name, last_name, email")
    .eq("id", playerId)
    .maybeSingle();
  const email = ((player?.email ?? "") as string).trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return { emailed: false, detail: "player has no email address" };
  }
  if (!resendApiKey || !rawFrom) {
    return { emailed: false, detail: "email not configured" };
  }

  // A doubles registrant's partner invite is held until they pay (see
  // create-payment-intent / stripe-webhook sendDeferredInvites). Tell them so.
  const { data: heldInvites } = await admin
    .from("partner_invites")
    .select("id")
    .eq("inviter_player_id", playerId)
    .eq("event_id", event.id)
    .eq("status", "pending")
    .limit(1);
  const hasHeldInvite = (heldInvites ?? []).length > 0;

  const claimUrl = `${SITE_URL}/t/${org.slug}/${t.slug}`;
  const P = `margin:0 0 14px;font-size:15px;color:#4a5159;line-height:1.6;`;
  const html = renderEmailHtml({
    headingLabel: org.name,
    heading: `A spot opened in ${event.name}`,
    bodyHtml: `
      <p style="${P}">Hi ${escapeHtml(((player?.first_name ?? "") as string).trim() || "there")},</p>
      <p style="${P}">Good news — a spot has opened up for you in <strong>${escapeHtml(event.name)}</strong> at <strong>${escapeHtml(t.name)}</strong>. It's reserved for you right now.</p>
      <p style="${P}">To claim it, open the tournament page, find ${escapeHtml(event.name)} and complete your payment. Please do this as soon as you can — if we don't hear from you, the spot goes to the next player on the waitlist.</p>${
        hasHeldInvite
          ? `
      <p style="${P}">Your partner gets their invite once your spot is paid for.</p>`
          : ""
      }`,
    ctaLabel: "Claim my spot",
    ctaUrl: claimUrl,
    postBodyHtml: `<p style="${P}margin-top:20px;">Can't make it after all? Just reply to this email and we'll pass the spot along.</p>`,
    footer: `${escapeHtml(org.name)} via bert &amp; erne &mdash; pickleball tournaments<br />You're receiving this because you joined the waitlist for ${escapeHtml(event.name)}.`,
  });

  const replyTo = org.contact_email || callerEmail || undefined;
  const subject = `A spot opened in ${event.name} — ${t.name}`;
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: normalizeFrom(rawFrom),
      to: [email],
      subject,
      html,
      ...(replyTo ? { reply_to: replyTo } : {}),
    }),
  });
  if (!resp.ok) {
    const detail = await resp.text();
    console.error("resend failed", detail);
    return { emailed: false, email, detail };
  }
  await logSentEmail(admin, {
    organizationId: org.id,
    kind: "waitlist_offer",
    subject,
    recipients: [{ email, playerId, resendId: await resendIdOf(resp) }],
  });
  return { emailed: true, email };
}

function normalizeFrom(raw: string): string {
  const s = raw.trim().replace(/[\r\n]+/g, " ");
  const m = s.match(/^(.*?)\s*<\s*([^<>]+?)\s*>\s*$/);
  if (!m) return s;
  const name = m[1].trim().replace(/"/g, "").trim();
  const address = m[2].trim();
  return name ? `"${name}" <${address}>` : address;
}

async function isOrgStaff(admin: Db, organizationId: string, authUserId: string): Promise<boolean> {
  const { data: staffRow } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", organizationId)
    .eq("user_id", authUserId)
    .maybeSingle();
  if (staffRow) return true;
  const { data: padmin } = await admin
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", authUserId)
    .maybeSingle();
  return !!padmin;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
