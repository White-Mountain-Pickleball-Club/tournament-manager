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

export const REG_COLUMNS =
  "id, event_id, player_id, status, partner_status, partner_registration_id, event_fee_cents, waitlist_position, registered_at, players!event_registrations_player_id_fkey(id, first_name, last_name, email, phone)";

// `line` is the waitlist, in the order people are taken from it. `offered` holds
// spots in the bracket, so it shows with the teams there and never in the line.
export function splitQueue(regs: WaitlistReg[]): {
  offered: WaitlistEntry[];
  line: WaitlistEntry[];
} {
  const sorted = regs
    .filter((r) => WAITING.includes(r.status))
    .sort((a, b) => {
      const ap = a.waitlist_position ?? Number.MAX_SAFE_INTEGER;
      const bp = b.waitlist_position ?? Number.MAX_SAFE_INTEGER;
      return ap - bp || a.registered_at.localeCompare(b.registered_at);
    });
  return {
    offered: buildEntries(sorted.filter((r) => r.status === "waitlisted_pending_payment")),
    line: buildEntries(sorted.filter((r) => r.status === "waitlisted")),
  };
}

// Who to offer an open spot to: there is one, and someone is waiting. Unpaid
// offers already count toward full.
export function nextToOffer(
  event: WaitlistEvent,
  full: boolean | null,
  line: WaitlistEntry[],
): WaitlistEntry | null {
  if (full !== false || event.max_teams == null) return null;
  return line[0] ?? null;
}

// Is there no room left? The same answer players get. Throws when it can't be
// checked, so nothing is added on a guess.
export async function isEventFull(eventId: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("is_event_full", { p_event_id: eventId });
  if (error) {
    throw new Error("Couldn't check whether this bracket is full, so nothing was changed. Try again.");
  }
  return data === true;
}

// A plain sentence when any of these players is already in the event, so an
// "add" can stop before it writes anything.
export async function alreadyInEvent(
  eventId: string,
  playerIds: string[],
): Promise<string | null> {
  if (playerIds.length === 0) return null;
  const { data, error } = await supabase
    .from("event_registrations")
    .select(REG_COLUMNS)
    .eq("event_id", eventId)
    .in("player_id", playerIds)
    .is("deleted_at", null);
  if (error) return `Couldn't check who is already in this bracket: ${error.message}`;
  const rows = data as unknown as WaitlistReg[];
  const found = rows.find((r) => [...ACTIVE, ...WAITING].includes(r.status)) ?? rows[0];
  if (!found) return null;
  const name = playerName(found);
  // The database keeps one registration per player and event, and theirs stays
  // after they leave (event_registrations_event_player_uniq).
  if (![...ACTIVE, ...WAITING].includes(found.status)) {
    return `${name} was in this bracket before and was withdrawn, so they can't be added to it again.`;
  }
  if (found.status === "waitlisted") {
    return `${name} is already on this bracket's waitlist. Offer them a spot from the waitlist instead.`;
  }
  if (found.status === "waitlisted_pending_payment") {
    return `${name} has already been offered a spot in this bracket and hasn't paid yet.`;
  }
  return `${name} is already in this bracket.`;
}

// `sent` once any invite email went out; the rest are held until they pay.
// `invites` lists each one separately so a row can resend either (id, who it
// goes to, and the address, null when there is none).
export type PendingInvite = {
  id: string;
  name: string;
  email: string | null;
  sent: boolean;
};
export type PendingInviteNames = Map<
  string,
  { name: string; sent: boolean; invites?: PendingInvite[] }
>;

export type WaitlistData = {
  regs: WaitlistReg[];
  // Who each registrant has invited and not heard back from, keyed
  // "eventId|playerId". null when the lookup failed: say nothing on a guess.
  pendingInvites: PendingInviteNames | null;
  // What is_event_full() says per event — the same answer players get. null when
  // the check failed: say nothing about open spots rather than guess.
  full: Map<string, boolean | null>;
};

// last_sent_at is newer than the generated types; see lib/partnerInvites.
type InviteNameRow = {
  id: string;
  event_id: string;
  inviter_player_id: string;
  invitee_email: string | null;
  last_sent_at: string | null;
  invitee: { first_name: string | null; last_name: string | null; email: string | null } | null;
};

function inviteNames(rows: InviteNameRow[]): PendingInviteNames {
  const out: PendingInviteNames = new Map();
  for (const i of rows) {
    const key = `${i.event_id}|${i.inviter_player_id}`;
    const name =
      `${i.invitee?.first_name ?? ""} ${i.invitee?.last_name ?? ""}`.trim() ||
      i.invitee?.email ||
      i.invitee_email ||
      "a partner";
    const had = out.get(key);
    out.set(key, {
      name: had ? `${had.name} and ${name}` : name,
      sent: !!i.last_sent_at || !!had?.sent,
      invites: [
        ...(had?.invites ?? []),
        {
          id: i.id,
          name,
          email: i.invitee?.email || i.invitee_email || null,
          sent: !!i.last_sent_at,
        },
      ],
    });
  }
  return out;
}

export async function loadWaitlists(eventIds: string[]): Promise<WaitlistData> {
  if (eventIds.length === 0) {
    return { regs: [], pendingInvites: new Map(), full: new Map() };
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
      .select(
        "id, event_id, inviter_player_id, invitee_email, last_sent_at, invitee:players!partner_invites_invitee_player_id_fkey(first_name, last_name, email)",
      )
      .eq("status", "pending")
      .in("event_id", eventIds),
    Promise.all(
      eventIds.map(async (id) => {
        const { data, error } = await supabase.rpc("is_event_full", { p_event_id: id });
        return [id, error ? null : data === true] as const;
      }),
    ),
  ]);
  if (regRes.error) throw new Error(regRes.error.message);
  return {
    regs: (regRes.data ?? []) as unknown as WaitlistReg[],
    pendingInvites: inviteRes.error ? null : inviteNames((inviteRes.data ?? []) as unknown as InviteNameRow[]),
    full: new Map(fullness),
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
