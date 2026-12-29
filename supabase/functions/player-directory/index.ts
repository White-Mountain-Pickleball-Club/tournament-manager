// supabase/functions/player-directory/index.ts
//
// How a signed-in player finds or names other players. Everything shown about
// another player on a player-facing screen comes from here, already limited to
// what ../_shared/playerDirectory.ts allows. Organizer screens read the
// players table directly under its own policies and don't use this.
//
// POST { action: "search", query, limit? }  names, or one complete email
// POST { action: "lookup", ids }            up to 100 known player ids
//
// Returns { ok: true, players } or { error: string }.

// @ts-expect-error remote import resolved at runtime by Deno
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  DIRECTORY_COLUMNS,
  parseDirectorySearch,
  toDirectoryPlayer,
} from "../_shared/playerDirectory.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MAX_RESULTS = 20;
const MAX_IDS = 100;
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

type Body = {
  action?: unknown;
  query?: unknown;
  limit?: unknown;
  ids?: unknown;
};

// @ts-expect-error Deno global in edge runtime
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResp({ error: "Method not allowed" }, 405);
  }

  // A signed-in person is required. The site's public key alone is not one.
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return jsonResp({ error: "Unauthenticated" }, 401);

  // @ts-expect-error Deno global
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  // @ts-expect-error Deno global
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  // @ts-expect-error Deno global
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const {
    data: { user },
    error: userErr,
  } = await caller.auth.getUser();
  if (userErr || !user) return jsonResp({ error: "Unauthenticated" }, 401);

  let body: Body;
  try {
    body = ((await req.json()) ?? {}) as Body;
  } catch {
    return jsonResp({ error: "Invalid JSON body" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  let request = admin
    .from("players")
    .select(DIRECTORY_COLUMNS)
    .is("deleted_at", null);

  if (body.action === "lookup") {
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids)] : null;
    if (
      !ids ||
      ids.length > MAX_IDS ||
      !ids.every((id) => typeof id === "string" && UUID_RE.test(id))
    ) {
      return jsonResp({ error: `ids must be up to ${MAX_IDS} player ids.` }, 400);
    }
    if (ids.length === 0) return jsonResp({ ok: true, players: [] });
    request = request.in("id", ids);
  } else if (body.action === "search") {
    const search = parseDirectorySearch(
      typeof body.query === "string" ? body.query : "",
    );
    if (search.kind === "none") return jsonResp({ ok: true, players: [] });
    if (search.kind === "email") {
      // players.email is citext, so this ignores capitals.
      request = request.eq("email", search.email);
    } else {
      // Every word must match a first or last name.
      for (const term of search.terms) {
        request = request.or(
          `first_name.ilike."%${term}%",last_name.ilike."%${term}%"`,
        );
      }
    }
    const limit = Math.trunc(Number(body.limit)) || MAX_RESULTS;
    // People with an account first (#1258), so the cut can't hide the record
    // the real person signs in with behind a login-less duplicate.
    request = request
      .order("auth_user_id", { ascending: true, nullsFirst: false })
      .order("last_name", { ascending: true })
      .order("first_name", { ascending: true })
      .limit(Math.min(Math.max(limit, 1), MAX_RESULTS));
  } else {
    return jsonResp({ error: "Unknown action" }, 400);
  }

  const { data, error } = await request;
  if (error) {
    // The message can repeat the search text; keep it in the logs only.
    console.error("player-directory:", error.message);
    return jsonResp({ error: "Couldn't look up players." }, 500);
  }
  return jsonResp({ ok: true, players: (data ?? []).map(toDirectoryPlayer) });
});

function jsonResp(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
