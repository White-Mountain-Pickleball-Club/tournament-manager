// supabase/functions/admin-link-guardian/index.ts
//
// Link an existing child to an existing parent, or remove that link, from the
// admin manage page (#1327).
//
// player_guardians has no client insert path on purpose: a link lets the
// parent edit, register and pay for the child, so it can only be made by
// add_dependent() (a parent creating their own child) or by the service role.
// This is the service-role door, and it is narrow:
//   - link: the caller must have admin access to BOTH people
//     (resolvePlayerAccess — platform admin, or a member of an organization
//     they both belong to), and the pair must pass guardianLinkError().
//   - unlink: the caller must have access to the person whose page they are
//     on, and that person must be one end of the link.
// Both write an audit_log row naming who did it.
//
// POST { action: "link",   parentId, childId, orgSlug?, childDob?, dryRun? }
//        dryRun runs every check and writes nothing, so the page can explain a
//        refusal as soon as somebody is picked. needsDob: the only thing
//        missing is the child's date of birth.
// POST { action: "unlink", linkId, playerId, orgSlug? }
// Returns { ok: true, linkId } or { error: string }.

// @ts-expect-error remote import resolved at runtime by Deno
import { createClient } from "npm:@supabase/supabase-js@2";
import { resolvePlayerAccess } from "../_shared/playerOrgAccess.ts";
import { guardianLinkError, type LinkPerson } from "../_shared/guardianRules.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Body = {
  action?: string;
  parentId?: string;
  childId?: string;
  childDob?: string;
  dryRun?: boolean;
  linkId?: string;
  playerId?: string;
  orgSlug?: string;
};

// @ts-expect-error Deno global in edge runtime
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Unauthenticated" }, 401);

  // @ts-expect-error Deno global
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  // @ts-expect-error Deno global
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  // @ts-expect-error Deno global
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error: userErr } = await caller.auth.getUser();
  if (userErr || !user) return json({ error: "Unauthenticated" }, 401);

  const admin = createClient(supabaseUrl, serviceRoleKey);

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  const orgSlug = body.orgSlug?.trim() || null;

  const audit = async (
    access: { scope: string; orgId?: string },
    childId: string,
    action: string,
    data: Record<string, unknown>,
  ) => {
    // supabase-js reports a refused write in the result, it doesn't throw.
    const { error } = await admin.from("audit_log").insert({
      organization_id: access.scope === "org" ? access.orgId : null,
      actor_user_id: user.id,
      entity_type: "player",
      entity_id: childId,
      action,
      data,
    });
    if (error) console.error("admin-link-guardian: audit", error.message);
  };

  // ── Remove a link ───────────────────────────────────────────────
  if (body.action === "unlink") {
    const linkId = body.linkId?.trim();
    const playerId = body.playerId?.trim();
    if (!linkId || !playerId) return json({ error: "linkId and playerId are required." }, 400);

    const access = await resolvePlayerAccess(admin, user.id, playerId, orgSlug);
    if (!access) return json({ error: "Not authorized to change this player." }, 403);

    const { data: link, error } = await admin
      .from("player_guardians")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", linkId)
      .is("deleted_at", null)
      .or(`guardian_player_id.eq.${playerId},dependent_player_id.eq.${playerId}`)
      .select("id, guardian_player_id, dependent_player_id")
      .maybeSingle();
    if (error) return json({ error: `Couldn't remove the link: ${error.message}` }, 500);
    if (!link) return json({ error: "That link was already removed. Reload the page." }, 404);

    await audit(access, link.dependent_player_id, "unlink_guardian", {
      link_id: link.id,
      guardian_player_id: link.guardian_player_id,
    });
    return json({ ok: true, linkId: link.id });
  }

  if (body.action !== "link") return json({ error: "Unknown action." }, 400);

  // ── Make a link ─────────────────────────────────────────────────
  const parentId = body.parentId?.trim();
  const childId = body.childId?.trim();
  if (!parentId || !childId) return json({ error: "Pick both a parent and a child." }, 400);

  const childAccess = await resolvePlayerAccess(admin, user.id, childId, orgSlug);
  const parentAccess = await resolvePlayerAccess(admin, user.id, parentId, orgSlug);
  const { data: people, error: peopleErr } = await admin
    .from("players")
    .select("id, first_name, dob, auth_user_id")
    .in("id", [parentId, childId])
    .is("deleted_at", null);
  if (peopleErr) return json({ error: `Couldn't load the players: ${peopleErr.message}` }, 500);
  const byId = new Map(((people ?? []) as LinkPerson[]).map((p) => [p.id, p]));
  const parent = byId.get(parentId);
  const childRow = byId.get(childId);
  if (!parent || !childRow) return json({ error: "Player not found." }, 404);
  if (!childAccess || !parentAccess) {
    const outsider = (childAccess ? parent : childRow).first_name?.trim() || "This player";
    return json(
      { error: `${outsider} isn't in your organization yet. Add them from Contacts first, with the same name and email.` },
      403,
    );
  }

  // A date on file always wins; childDob only fills a blank.
  const child: LinkPerson = {
    ...childRow,
    dob: childRow.dob ?? (body.childDob?.trim() || null),
  };
  const today = new Date().toISOString().slice(0, 10);
  const refusal = guardianLinkError(parent, child, today);
  if (refusal) {
    return json({ error: refusal, needsDob: !child.dob && !child.auth_user_id }, 400);
  }

  const { data: existing, error: existingErr } = await admin
    .from("player_guardians")
    .select("id")
    .eq("guardian_player_id", parentId)
    .eq("dependent_player_id", childId)
    .is("deleted_at", null)
    .maybeSingle();
  if (existingErr) return json({ error: `Couldn't check the link: ${existingErr.message}` }, 500);
  if (existing) return json({ error: "These two are already linked." }, 409);
  if (body.dryRun) return json({ ok: true });

  const { data: link, error: linkErr } = await admin
    .from("player_guardians")
    .insert({
      guardian_player_id: parentId,
      dependent_player_id: childId,
      relationship: "parent",
    })
    .select("id")
    .single();
  if (linkErr) {
    if (linkErr.code === "23505") {
      return json({ error: "These two are already linked." }, 409);
    }
    return json({ error: `Couldn't link them: ${linkErr.message}` }, 500);
  }

  if (!childRow.dob) {
    const { error: dobErr } = await admin
      .from("players")
      .update({ dob: child.dob })
      .eq("id", childId)
      .is("dob", null);
    if (dobErr) {
      // Don't leave a link standing on an age nobody recorded.
      await admin
        .from("player_guardians")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", link.id);
      return json({ error: `Couldn't save the date of birth: ${dobErr.message}` }, 500);
    }
  }

  await audit(childAccess, childId, "link_guardian", {
    link_id: link.id,
    guardian_player_id: parentId,
    dob_added: !childRow.dob,
  });
  return json({ ok: true, linkId: link.id });
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}
