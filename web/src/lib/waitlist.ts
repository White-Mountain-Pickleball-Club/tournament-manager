import { supabase } from "../supabase";
import type { Database } from "../types/supabase";

// An event's waitlist: who holds a spot, who is offered one, who is in line.
// Shared by the tournament Waitlist page and a bracket's Teams tab.

type RegStatus = Database["public"]["Enums"]["registration_status"];

export type WaitlistEvent = {
  id: string;
  name: string;
  format: string;
  max_teams: number | null;
};

export type WaitlistReg = {
  id: string;
  event_id: string;
  player_id: string;
  status: RegStatus;
  partner_status: Database["public"]["Enums"]["partner_status"];
  partner_registration_id: string | null;
  event_fee_cents: number;
  waitlist_position: number | null;
  registered_at: string;
  players: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    phone: string | null;
  } | null;
};

export const ACTIVE: RegStatus[] = ["paid", "pending_payment"];
export const WAITING: RegStatus[] = ["waitlisted", "waitlisted_pending_payment"];

const REG_COLUMNS =
  "id, event_id, player_id, status, partner_status, partner_registration_id, event_fee_cents, waitlist_position, registered_at, players!event_registrations_player_id_fkey(id, first_name, last_name, email, phone)";

export type WaitlistData = {
  regs: WaitlistReg[];
  // "eventId|playerId" for registrants with a pending (held) partner invite.
  heldInvites: Set<string>;
  // Event ids that is_event_full() says are full — the same answer players get.
  fullEvents: Set<string>;
};

export async function loadWaitlists(eventIds: string[]): Promise<WaitlistData> {
  if (eventIds.length === 0) {
    return { regs: [], heldInvites: new Set(), fullEvents: new Set() };
  }
  const [regRes, inviteRes, fullness] = await Promise.all([
    supabase
      .from("event_registrations")
      .select(REG_COLUMNS)
      .in("event_id", eventIds)
      .is("deleted_at", null)
      .in("status", [...ACTIVE, ...WAITING]),
    // Pending outbound partner invites are held until the registrant pays
    // (create-payment-intent / stripe-webhook sendDeferredInvites). Look them
    // up so the row can say so instead of looking like an unsent invite.
    supabase
      .from("partner_invites")
      .select("event_id, inviter_player_id")
      .eq("status", "pending")
      .in("event_id", eventIds),
    Promise.all(
      eventIds.map(async (id) => {
        const { data } = await supabase.rpc("is_event_full", { p_event_id: id });
        return [id, data === true] as const;
      }),
    ),
  ]);
  if (regRes.error) throw new Error(regRes.error.message);
  return {
    regs: (regRes.data ?? []) as unknown as WaitlistReg[],
    heldInvites: new Set(
      (inviteRes.data ?? []).map((i) => `${i.event_id}|${i.inviter_player_id}`),
    ),
    fullEvents: new Set(fullness.filter(([, f]) => f).map(([id]) => id)),
  };
}

// One place in line: a single registrant, or a confirmed doubles pair who are
// both waiting in the same state (they share a number and move together).
export type WaitlistEntry = { key: string; regs: WaitlistReg[]; lead: WaitlistReg };

export function buildEntries(waiting: WaitlistReg[]): WaitlistEntry[] {
  const byId = new Map(waiting.map((r) => [r.id, r]));
  const used = new Set<string>();
  const out: WaitlistEntry[] = [];
  for (const r of waiting) {
    if (used.has(r.id)) continue;
    used.add(r.id);
    const p = r.partner_registration_id
      ? byId.get(r.partner_registration_id)
      : undefined;
    if (p && !used.has(p.id) && p.status === r.status) {
      used.add(p.id);
      out.push({ key: r.id, regs: [r, p], lead: r });
    } else {
      out.push({ key: r.id, regs: [r], lead: r });
    }
  }
  return out;
}

export function entryName(e: WaitlistEntry): string {
  return e.regs.map(playerName).join(" & ");
}

export function playerName(r: WaitlistReg): string {
  const n =
    `${r.players?.first_name ?? ""} ${r.players?.last_name ?? ""}`.trim();
  return n || "Unnamed player";
}
