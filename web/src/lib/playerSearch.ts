import { supabase } from "../supabase";
import type { Database } from "../types/supabase";

type Player = Database["public"]["Tables"]["players"]["Row"];

// ─── Shared player search (#1258) ────────────────────────────────────
//
// Every partner/player picker in the app searches the same global players
// table: this component (organizer screens) and PartnerSearch (the player-
// facing mobile sheet and inline list). They share ONE query (here) and ONE mark
// (AccountMark, exported from PlayerPicker.tsx) so
// the three result lists can never drift.
//
// Why the ordering lives in the query: the search is cut at `limit` rows. With
// no ordering, a record the real person signs in with could fall outside the
// cut — or sit beside a login-less duplicate with nothing to tell them apart.
// That is how an inviter picked an imported duplicate of her partner and the
// invite could not be accepted (PROD 2026-12-13). Records with an account sort
// first; same-name rows are never merged (names really do collide).
//
// Each space-separated token must match SOME field, so a full name works even
// though first/last are separate columns.
export async function searchPlayers(
  query: string,
  limit: number,
): Promise<{ players: Player[]; error: string | null }> {
  const parts = query.trim().split(/\s+/).filter(Boolean).slice(0, 4);
  let req = supabase.from("players").select("*").is("deleted_at", null);
  for (const part of parts) {
    const safe = part.replace(/[%,()]/g, "");
    if (!safe) continue;
    req = req.or(
      `first_name.ilike.%${safe}%,last_name.ilike.%${safe}%,email.ilike.%${safe}%,phone.ilike.%${safe}%`,
    );
  }
  const { data, error } = await req
    .order("auth_user_id", { ascending: true, nullsFirst: false })
    .order("last_name", { ascending: true })
    .order("first_name", { ascending: true })
    .limit(limit);
  return { players: data ?? [], error: error?.message ?? null };
}
