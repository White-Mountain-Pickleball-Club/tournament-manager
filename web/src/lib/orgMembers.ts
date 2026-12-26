import { supabase } from "../supabase";

// Who can sign in and manage an organization. Served by the admin-org-members
// edge function rather than read straight from the table: emails live in
// auth.users, which the browser client can't read at all, and adding someone
// means looking their account up by email.

export type OrgRole = "owner" | "admin" | "staff";

export type OrgMember = {
  userId: string;
  email: string | null;
  role: OrgRole;
  createdAt: string | null;
  firstName: string | null;
  lastName: string | null;
  playerId: string | null;
  lastSignInAt: string | null;
};

export const ORG_ROLES: OrgRole[] = ["owner", "admin", "staff"];

export const ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Owner",
  admin: "Admin",
  staff: "Staff",
};

// Plain-language, in the order the list sorts. Shown behind a "What can each
// role do?" toggle so the page isn't a wall of explanation on first load.
export const ROLE_BLURBS: Record<OrgRole, string> = {
  owner:
    "Full access, and the only role that can add or remove other owners. Every organization keeps at least one.",
  admin:
    "Full access to tournaments, players, venues, email and payment settings. Can add or remove admins and staff.",
  staff:
    "Can run tournaments day to day — brackets, scores, check-in. Can’t change payment settings or manage who has access.",
};

export function memberName(m: OrgMember): string {
  const n = `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim();
  return n || m.email || "Unnamed account";
}

export async function fetchOrgMembers(organizationId: string): Promise<OrgMember[]> {
  const res = await invoke({ organizationId, action: "list" });
  return res.members ?? [];
}

// Who is being given access: someone found by search, or a brand-new person.
export type AddTarget =
  | { playerId: string; email?: string }
  | { newPerson: { firstName: string; lastName: string; email: string } };

export type AddResult = {
  members: OrgMember[];
  // false when the person already had a working login (nothing to send).
  emailSent: boolean;
  // Set when access was granted but the sign-in email failed.
  emailError?: string;
  userId: string | null;
};

// Grants access server-side: the function finds or creates the login, links it
// to the same person, and emails a sign-in link only when there was no login.
// Throws a SharedEmailError when the address already belongs to a different
// named person, so the page can ask before granting.
export async function addOrgMember(
  organizationId: string,
  target: AddTarget,
  role: OrgRole,
  confirmSharedEmail = false,
): Promise<AddResult> {
  const res = await invoke({ organizationId, action: "add", role, confirmSharedEmail, ...target });
  return {
    members: res.members ?? [],
    emailSent: res.emailSent === true,
    emailError: res.emailError,
    userId: res.member?.userId ?? null,
  };
}

export async function resendOrgSignIn(organizationId: string, userId: string): Promise<void> {
  await invoke({ organizationId, action: "resend_signin", userId });
}

export class SharedEmailError extends Error {
  otherName: string;
  email: string;
  constructor(otherName: string, email: string) {
    super("shared_email");
    this.otherName = otherName;
    this.email = email;
  }
}

export async function setOrgMemberRole(
  organizationId: string,
  userId: string,
  role: OrgRole,
): Promise<OrgMember[]> {
  const res = await invoke({ organizationId, action: "set_role", userId, role });
  return res.members ?? [];
}

export async function removeOrgMember(
  organizationId: string,
  userId: string,
): Promise<OrgMember[]> {
  const res = await invoke({ organizationId, action: "remove", userId });
  return res.members ?? [];
}

type FnResponse = {
  members?: OrgMember[];
  member?: OrgMember | null;
  ok?: boolean;
  emailSent?: boolean;
  emailError?: string;
};

async function invoke(body: Record<string, unknown>): Promise<FnResponse> {
  const { data, error } = await supabase.functions.invoke("admin-org-members", { body });
  if (error) {
    const body = await readFnBody(error);
    if (body.error === "shared_email") {
      throw new SharedEmailError(body.otherName ?? "someone else", body.email ?? "");
    }
    throw new Error(friendly(body.error ?? "Something went wrong."));
  }
  return (data ?? {}) as FnResponse;
}

// The function's error codes, said the way the page should say them.
function friendly(code: string): string {
  switch (code) {
    case "email_required":
      return "Add an email address so we can send them a sign-in link.";
    case "bad_email":
      return "That email address doesn’t look right.";
    case "name_required":
      return "Add a first and last name.";
    case "player_not_found":
      return "That person is no longer on file. Search again.";
    case "email_failed":
      return "The email didn’t go out. Try again in a moment.";
    case "already_member":
      return "That person already has access to this organization.";
    case "only_owner_manages_owners":
      return "Only an owner can add or remove another owner.";
    case "last_owner":
      return "This is the only owner. Make someone else an owner first.";
    case "cannot_change_self":
      return "You can’t change your own role. Ask another owner or admin to do it.";
    case "not_a_member":
      return "That person’s access had already changed somewhere else. The list is up to date now.";
    case "forbidden":
      return "You need to be an owner or admin of this organization to manage access.";
    case "unauthenticated":
      return "Your session expired. Sign in again.";
    default:
      return code;
  }
}

// Unwrap a supabase FunctionsError — the edge function's JSON body is on
// err.context as a Response (same idiom used across the admin pages).
async function readFnBody(
  err: unknown,
): Promise<{ error?: string; otherName?: string; email?: string }> {
  const ctx = (err as { context?: Response })?.context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const b = (await ctx.json()) as { error?: string; otherName?: string; email?: string };
      if (b?.error) return b;
    } catch {
      /* fall through */
    }
  }
  return { error: (err as { message?: string })?.message ?? "Something went wrong." };
}
