// supabase/functions/admin-org-members/index.ts
//
// Who can sign in and manage an organization — the server side of the
// "Users and Roles" page. Needs service_role for two reasons: emails live in
// auth.users (not readable from the client at all), and adding someone means
// looking their account up by email.
//
// Caller must be an owner/admin of the org, or a platform admin. Staff can't
// reach this at all — managing people is an admin-or-above job (matching the
// "members managed by admins" RLS policy).
//
// Body: { organizationId, action, ... }
//   action: "list"                           → { members: OrgMember[] }
//   action: "add",      role, and ONE of:
//       playerId [, email]                 → someone found by search. Has a login →
//                                            access goes to that login. No login →
//                                            one is created from their email on file
//                                            (or the `email` sent for a blank record),
//                                            linked to the SAME person, and a sign-in
//                                            email goes out.
//       newPerson {firstName,lastName,email} → not found: create person + login.
//     optional confirmSharedEmail:true      → answer to a "shared_email" refusal.
//     → { members, member, emailSent, emailError? }
//   action: "resend_signin", userId        → email a member their sign-in link again
//   action: "set_role", userId, role         → { member: OrgMember }
//   action: "remove",   userId               → { ok: true }
//
// Guard rails, enforced here rather than in the UI so a hand-rolled request
// can't get round them:
//   · only an owner (or platform admin) may grant or revoke 'owner'
//   · the last owner can't be demoted or removed — an org always has one
//   · you can't change or remove your own row (no self-lockout, no self-promotion)
//
// Required secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY
//   (auto-injected); RESEND_API_KEY, RESEND_FROM_ADDRESS (already set — shared
//   with admin-onboard-player). Only an "add" that creates/links a login, or an
//   explicit "resend_signin", ever sends an email.

// @ts-expect-error remote import resolved at runtime by Deno
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { logSentEmail } from "../_shared/emailLog.ts";
import {
  findAuthUserIdByEmail,
  createConfirmedAuthUser,
  linkPlayerToAuthUser,
  sendLoginLinkEmail,
} from "../_shared/accountLink.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type OrgRole = "owner" | "admin" | "staff";
const ROLES: OrgRole[] = ["owner", "admin", "staff"];

// @ts-expect-error Deno global in edge runtime
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "unauthenticated" }, 401);

  // @ts-expect-error Deno env
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  // @ts-expect-error Deno env
  const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  // @ts-expect-error Deno env
  const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

  let body: {
    organizationId?: string;
    action?: string;
    email?: string;
    playerId?: string;
    newPerson?: { firstName?: string; lastName?: string; email?: string };
    confirmSharedEmail?: boolean;
    userId?: string;
    role?: string;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }

  const orgId = (body.organizationId ?? "").trim();
  const action = body.action ?? "list";
  if (!orgId) return json({ error: "missing_organization" }, 400);

  // ── Authenticate ────────────────────────────────────────────────────
  const caller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user: callerUser }, error: userErr } = await caller.auth.getUser();
  if (userErr || !callerUser) return json({ error: "unauthenticated" }, 401);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY);

  // ── Authorize: org owner/admin, or platform admin ───────────────────
  const { data: padmin } = await admin
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", callerUser.id)
    .maybeSingle();
  const isPlatformAdmin = Boolean(padmin);

  const { data: ownRow } = await admin
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", callerUser.id)
    .maybeSingle();
  const callerRole = (ownRow?.role ?? null) as OrgRole | null;

  const callerIsAdmin = callerRole === "admin" || callerRole === "owner";
  if (!isPlatformAdmin && !callerIsAdmin) return json({ error: "forbidden" }, 403);
  // A platform admin acts with owner authority even without a row of their own.
  const callerCanManageOwners = isPlatformAdmin || callerRole === "owner";

  try {
    if (action === "list") {
      return json({ members: await listMembers(admin, orgId) });
    }

    if (action === "add") {
      const role = body.role as OrgRole | undefined;
      if (!role || !ROLES.includes(role)) return json({ error: "bad_role" }, 400);
      if (role === "owner" && !callerCanManageOwners) {
        return json({ error: "only_owner_manages_owners" }, 403);
      }

      // ── Resolve the person to a login (creating pieces only when needed) ──
      const resolved = await resolvePerson(admin, body);
      if ("refuse" in resolved) return json(resolved.refuse.body, resolved.refuse.status);

      // Adding is additive only — a silent role change behind an "Add" button
      // would be a surprise, so say so and let them use the row's Role picker.
      // (A login still to be created can't be a member yet.)
      if (resolved.authUserId) {
        const { data: existing } = await admin
          .from("organization_members")
          .select("user_id")
          .eq("organization_id", orgId)
          .eq("user_id", resolved.authUserId)
          .maybeSingle();
        if (existing) return json({ error: "already_member" }, 409);
      }

      // Everything that creates something happens only past this point.
      let authUserId = resolved.authUserId;
      let createdLogin = false;
      if (resolved.create) {
        const made = await createConfirmedAuthUser(admin, resolved.create.email);
        if ("error" in made) return json({ error: `Could not create a login: ${made.error}` }, 502);
        authUserId = made.id;
        createdLogin = true;
      }
      let playerId = resolved.playerId;
      if (resolved.newPlayer) {
        const { data: made, error: pErr } = await admin
          .from("players")
          .insert({
            first_name: resolved.newPlayer.firstName,
            last_name: resolved.newPlayer.lastName,
            email: resolved.newPlayer.email,
            auth_user_id: authUserId,
          })
          .select("id")
          .single();
        if (pErr || !made) return json({ error: pErr?.message ?? "Could not create the person." }, 500);
        playerId = made.id as string;
      } else if (playerId && resolved.linkPlayer) {
        const { error: linkErr } = await linkPlayerToAuthUser(admin, playerId, authUserId);
        if (linkErr) return json({ error: `Could not link the login: ${linkErr}` }, 500);
        // A blank record that was given an address now keeps it.
        if (resolved.fillPlayerEmail) {
          await admin.from("players").update({ email: resolved.fillPlayerEmail }).eq("id", playerId).is("email", null);
        }
      }

      const { error: upErr } = await admin
        .from("organization_members")
        .insert({ organization_id: orgId, user_id: authUserId, role });
      if (upErr) return json({ error: upErr.message }, 500);

      await audit(admin, callerUser.id, orgId, "org_member_added", {
        user_id: authUserId,
        player_id: playerId,
        role,
        created_login: createdLogin,
        sign_in_email_to: resolved.signInEmail,
      });

      // Only a person who had no working sign-in gets an email.
      let emailSent = false;
      let emailError: string | undefined;
      if (resolved.signInEmail) {
        const sent = await sendSignIn(admin, orgId, resolved.signInEmail, resolved.firstName);
        emailSent = sent.ok;
        if (!sent.ok) emailError = sent.error;
      }

      const members = await listMembers(admin, orgId);
      return json({
        member: members.find((m) => m.userId === authUserId) ?? null,
        members,
        emailSent,
        ...(emailError ? { emailError } : {}),
      });
    }

    if (action === "resend_signin") {
      const userId = (body.userId ?? "").trim();
      if (!userId) return json({ error: "missing_user" }, 400);
      const { data: row } = await admin
        .from("organization_members")
        .select("role")
        .eq("organization_id", orgId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!row) return json({ error: "not_a_member" }, 404);
      if (row.role === "owner" && !callerCanManageOwners) {
        return json({ error: "only_owner_manages_owners" }, 403);
      }
      const { data: au } = await admin.auth.admin.getUserById(userId);
      const email = au?.user?.email ?? null;
      if (!email) return json({ error: "no_email" }, 400);
      const { data: p } = await admin
        .from("players")
        .select("first_name")
        .eq("auth_user_id", userId)
        .is("deleted_at", null)
        .maybeSingle();
      const sent = await sendSignIn(admin, orgId, email, p?.first_name ?? null);
      if (!sent.ok) return json({ error: "email_failed", detail: sent.error }, 502);
      await audit(admin, callerUser.id, orgId, "org_member_signin_resent", { user_id: userId });
      return json({ ok: true, emailSent: true });
    }

    if (action === "set_role" || action === "remove") {
      const userId = (body.userId ?? "").trim();
      if (!userId) return json({ error: "missing_user" }, 400);
      if (userId === callerUser.id) return json({ error: "cannot_change_self" }, 400);

      const { data: targetRow } = await admin
        .from("organization_members")
        .select("role")
        .eq("organization_id", orgId)
        .eq("user_id", userId)
        .maybeSingle();
      if (!targetRow) return json({ error: "not_a_member" }, 404);
      const targetRole = targetRow.role as OrgRole;

      const nextRole = action === "set_role" ? (body.role as OrgRole | undefined) : undefined;
      if (action === "set_role" && (!nextRole || !ROLES.includes(nextRole))) {
        return json({ error: "bad_role" }, 400);
      }

      // Touching an owner — in either direction — is owner-only.
      if ((targetRole === "owner" || nextRole === "owner") && !callerCanManageOwners) {
        return json({ error: "only_owner_manages_owners" }, 403);
      }

      // Never strand the org without an owner.
      if (targetRole === "owner" && nextRole !== "owner") {
        const { count } = await admin
          .from("organization_members")
          .select("user_id", { count: "exact", head: true })
          .eq("organization_id", orgId)
          .eq("role", "owner");
        if ((count ?? 0) <= 1) return json({ error: "last_owner" }, 400);
      }

      if (action === "remove") {
        const { error: delErr } = await admin
          .from("organization_members")
          .delete()
          .eq("organization_id", orgId)
          .eq("user_id", userId);
        if (delErr) return json({ error: delErr.message }, 500);
        return json({ ok: true, members: await listMembers(admin, orgId) });
      }

      const { error: updErr } = await admin
        .from("organization_members")
        .update({ role: nextRole })
        .eq("organization_id", orgId)
        .eq("user_id", userId);
      if (updErr) return json({ error: updErr.message }, 500);

      const members = await listMembers(admin, orgId);
      return json({ member: members.find((m) => m.userId === userId) ?? null, members });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    return json({ error: String((e as { message?: string })?.message ?? e) }, 500);
  }
});

type OrgMember = {
  userId: string;
  email: string | null;
  role: OrgRole;
  createdAt: string | null;
  firstName: string | null;
  lastName: string | null;
  playerId: string | null;
  lastSignInAt: string | null;
};

// Membership rows + the bits that only service_role can see (auth email,
// last sign-in) + the player record's name when the account is linked to one.
async function listMembers(
  // deno-lint-ignore no-explicit-any
  admin: any,
  orgId: string,
): Promise<OrgMember[]> {
  const { data: rows, error } = await admin
    .from("organization_members")
    .select("user_id, role, created_at")
    .eq("organization_id", orgId);
  if (error) throw new Error(error.message);
  const members = rows ?? [];
  if (members.length === 0) return [];

  const userIds = members.map((m: { user_id: string }) => m.user_id);

  const { data: players } = await admin
    .from("players")
    .select("id, first_name, last_name, email, auth_user_id")
    .in("auth_user_id", userIds)
    .is("deleted_at", null);
  const byAuthId = new Map<string, { id: string; first_name: string | null; last_name: string | null; email: string | null }>();
  for (const p of players ?? []) {
    if (p.auth_user_id) byAuthId.set(p.auth_user_id, p);
  }

  const authUsers = await listAllAuthUsers(admin);

  return members
    .map((m: { user_id: string; role: OrgRole; created_at: string | null }) => {
      const p = byAuthId.get(m.user_id);
      const au = authUsers.get(m.user_id);
      return {
        userId: m.user_id,
        email: au?.email ?? p?.email ?? null,
        role: m.role,
        createdAt: m.created_at,
        firstName: p?.first_name ?? null,
        lastName: p?.last_name ?? null,
        playerId: p?.id ?? null,
        lastSignInAt: au?.lastSignInAt ?? null,
      };
    })
    .sort((a: OrgMember, b: OrgMember) => {
      const rank = (r: OrgRole) => ROLES.indexOf(r);
      if (rank(a.role) !== rank(b.role)) return rank(a.role) - rank(b.role);
      return nameOf(a).localeCompare(nameOf(b));
    });
}

function nameOf(m: OrgMember): string {
  const n = `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim();
  return (n || m.email || m.userId).toLowerCase();
}

// supabase-js has no get-user-by-email, so the auth admin list is paginated
// and indexed by id. Same idiom as the unregistered-users function.
async function listAllAuthUsers(
  // deno-lint-ignore no-explicit-any
  admin: any,
): Promise<Map<string, { email: string | null; lastSignInAt: string | null }>> {
  const out = new Map<string, { email: string | null; lastSignInAt: string | null }>();
  const PER_PAGE = 1000;
  for (let page = 1; page <= 50; page++) {
    const { data: list, error } = await admin.auth.admin.listUsers({ page, perPage: PER_PAGE });
    if (error) throw new Error(error.message);
    const batch = list?.users ?? [];
    for (const u of batch) {
      out.set(u.id, { email: u.email ?? null, lastSignInAt: u.last_sign_in_at ?? null });
    }
    if (batch.length < PER_PAGE) break;
  }
  return out;
}

type Resolved =
  | { refuse: { status: number; body: Record<string, unknown> } }
  | {
      authUserId: string; // empty string while `create` is set
      create?: { email: string };
      playerId: string | null;
      newPlayer?: { firstName: string; lastName: string; email: string };
      linkPlayer?: boolean;
      fillPlayerEmail?: string;
      signInEmail: string | null; // who gets the sign-in email (null = nobody)
      firstName: string | null;
    };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Decide who is being added without writing anything — the caller does the
// writes after the already-a-member check, so a refusal leaves no stray rows.
async function resolvePerson(
  // deno-lint-ignore no-explicit-any
  admin: any,
  body: {
    playerId?: string;
    email?: string;
    newPerson?: { firstName?: string; lastName?: string; email?: string };
    confirmSharedEmail?: boolean;
  },
): Promise<Resolved> {
  const refuse = (status: number, b: Record<string, unknown>): Resolved => ({ refuse: { status, body: b } });

  // The person who already owns this login, if any (families share emails).
  const ownerOfLogin = async (authUserId: string, exceptPlayerId: string | null) => {
    const { data } = await admin
      .from("players")
      .select("id, first_name, last_name")
      .eq("auth_user_id", authUserId)
      .is("deleted_at", null);
    return (data ?? []).find((p: { id: string }) => p.id !== exceptPlayerId) ?? null;
  };

  if (body.playerId) {
    const { data: player } = await admin
      .from("players")
      .select("id, first_name, last_name, email, auth_user_id")
      .eq("id", body.playerId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!player) return refuse(404, { error: "player_not_found" });

    // Already has a login: access goes to that login. No email, nothing created.
    if (player.auth_user_id) {
      return { authUserId: player.auth_user_id, playerId: player.id, signInEmail: null, firstName: player.first_name };
    }

    const email = (player.email ?? body.email ?? "").trim().toLowerCase();
    if (!email) return refuse(400, { error: "email_required" });
    if (!EMAIL_RE.test(email)) return refuse(400, { error: "bad_email" });
    const fill = player.email ? undefined : email;

    const found = await findAuthUserIdByEmail(admin, email);
    if (!found) {
      return {
        authUserId: "", create: { email }, playerId: player.id, linkPlayer: true,
        fillPlayerEmail: fill, signInEmail: email, firstName: player.first_name,
      };
    }
    // A login already sits on this address. If it belongs to someone else the
    // admin has to say so; either way no second login is made.
    const other = await ownerOfLogin(found, player.id);
    if (other && !body.confirmSharedEmail) {
      return refuse(409, {
        error: "shared_email",
        otherName: `${other.first_name} ${other.last_name}`.trim(),
        email,
      });
    }
    return {
      authUserId: found, playerId: player.id, linkPlayer: !other, fillPlayerEmail: fill,
      signInEmail: email, firstName: player.first_name,
    };
  }

  const np = body.newPerson;
  const first = (np?.firstName ?? "").trim();
  const last = (np?.lastName ?? "").trim();
  const email = (np?.email ?? "").trim().toLowerCase();
  if (!first || !last) return refuse(400, { error: "name_required" });
  if (!email) return refuse(400, { error: "email_required" });
  if (!EMAIL_RE.test(email)) return refuse(400, { error: "bad_email" });

  const found = await findAuthUserIdByEmail(admin, email);
  if (!found) {
    return {
      authUserId: "", create: { email }, playerId: null,
      newPlayer: { firstName: first, lastName: last, email }, signInEmail: email, firstName: first,
    };
  }
  // The login exists: reuse it (and its person) rather than duplicate either.
  const other = await ownerOfLogin(found, null);
  if (!other) {
    return {
      authUserId: found, playerId: null,
      newPlayer: { firstName: first, lastName: last, email }, signInEmail: null, firstName: first,
    };
  }
  if (!sameName(other.first_name, first) || !sameName(other.last_name, last)) {
    if (!body.confirmSharedEmail) {
      return refuse(409, {
        error: "shared_email",
        otherName: `${other.first_name} ${other.last_name}`.trim(),
        email,
      });
    }
  }
  return { authUserId: found, playerId: other.id, signInEmail: null, firstName: other.first_name };
}

// The sign-in email for someone just given access: lands them on the org.
async function sendSignIn(
  // deno-lint-ignore no-explicit-any
  admin: any,
  orgId: string,
  email: string,
  firstName: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  // @ts-expect-error Deno env
  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  // @ts-expect-error Deno env
  const fromAddress = Deno.env.get("RESEND_FROM_ADDRESS");
  if (!resendApiKey || !fromAddress) return { ok: false, error: "Email isn't set up on the server." };
  const { data: org } = await admin.from("organizations").select("name, slug").eq("id", orgId).maybeSingle();
  const orgName = String(org?.name ?? "your organization");
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const subject = `You now have access to ${orgName}`;
  const sent = await sendLoginLinkEmail(admin, {
    resendApiKey,
    fromAddress,
    email,
    firstName,
    next: org?.slug ? `/admin/${org.slug}` : "/my-tournaments",
    subject,
    ctaLabel: "Sign in",
    bodyHtml: `<p style="margin:0 0 16px;font-size:15px;color:#4a5159;line-height:1.6;">
      You've been given access to manage <strong>${esc(orgName)}</strong> on bert &amp; erne.
      Tap the button below to sign in — no password needed.
    </p>
    <p style="margin:0;font-size:14px;color:#6b7280;line-height:1.6;">
      This link is single-use and expires shortly. If you didn't expect it, you can ignore this email.
    </p>`,
  });
  if (sent.ok) {
    await logSentEmail(admin, {
      organizationId: orgId,
      kind: "sign_in_link",
      subject,
      recipients: [{ email, resendId: sent.resendId }],
    });
  }
  return sent;
}

async function audit(
  // deno-lint-ignore no-explicit-any
  admin: any,
  actorUserId: string,
  orgId: string,
  action: string,
  data: unknown,
): Promise<void> {
  try {
    await admin.from("audit_log").insert({
      organization_id: orgId,
      actor_user_id: actorUserId,
      entity_type: "organization",
      entity_id: orgId,
      action,
      data,
    });
  } catch {
    // an audit failure shouldn't undo a legitimate grant
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
