import { describe, expect, it, vi } from "vitest";

vi.mock("../supabase", () => ({ supabase: {} }));

import { countPlayers } from "./tournamentNav";
import { nextToOffer, splitQueue, type WaitlistReg } from "./waitlist";

const reg = (id: string, status: WaitlistReg["status"], pos: number | null = null): WaitlistReg => ({
  id, event_id: "e", player_id: `p-${id}`, status, partner_status: "solo", partner_registration_id: null,
  event_fee_cents: 0, waitlist_position: pos, registered_at: "2026-12-14T00:00:00Z", players: null,
});
const regs = [
  reg("paid", "paid"), reg("offered", "waitlisted_pending_payment"),
  reg("second", "waitlisted", 2), reg("first", "waitlisted", 1),
];
const event = { id: "e", name: "Open", format: "singles", max_teams: 3 };

describe("someone offered a spot", () => {
  it("is not in the line", () => {
    const { offered, line } = splitQueue(regs);
    expect(line.map((e) => e.key)).toEqual(["first", "second"]);
    expect(offered.map((e) => e.key)).toEqual(["offered"]);
  });
  it("is a player, not counted as waiting", () => {
    expect(countPlayers(regs)).toEqual({ playerCount: 4, waitlisted: 2 });
  });
});

describe("nextToOffer", () => {
  const { line } = splitQueue(regs);
  it("is the first in line only when a spot is known to be open", () => {
    expect(nextToOffer(event, false, line)?.key).toBe("first");
    expect(nextToOffer(event, true, line)).toBeNull();
    expect(nextToOffer(event, null, line)).toBeNull();
    expect(nextToOffer({ ...event, max_teams: null }, false, line)).toBeNull();
    expect(nextToOffer(event, false, [])).toBeNull();
  });
});
