import { describe, expect, it } from "vitest";
import { partnerLine } from "./partnerLine";
import type { PartnerStatus, RegistrationStatus } from "./registrationStatus";

const reg = (status: RegistrationStatus, partner_status: PartnerStatus) => ({
  event_id: "e",
  player_id: "p",
  status,
  partner_status,
});
const invites = new Map([["e|p", "Rob Bateman"]]);
const none = new Map<string, string>();

describe("partnerLine", () => {
  it("names who a paid player is waiting on", () => {
    expect(partnerLine(reg("paid", "pending"), "Dana", invites)).toBe(
      "Invited Rob Bateman · hasn't accepted yet",
    );
  });
  it("says an unpaid player's invite is still held", () => {
    for (const s of ["pending_payment", "waitlisted", "waitlisted_pending_payment"] as const) {
      expect(partnerLine(reg(s, "pending"), "Dana", invites)).toBe(
        "Invite to Rob Bateman goes out when Dana pays",
      );
    }
    expect(partnerLine(reg("waitlisted", "pending"), null, invites)).toContain("they pay");
  });
  it("marks a player with nobody invited", () => {
    expect(partnerLine(reg("paid", "seeking"), "Dana", none)).toBe("Looking for a partner");
    expect(partnerLine(reg("paid", "declined"), "Dana", none)).toBe("No partner yet");
  });
  it("an invite beats a seeking status", () => {
    expect(partnerLine(reg("paid", "seeking"), "Dana", invites)).toContain("Invited Rob Bateman");
  });
  it("never says looking when invites aren't known", () => {
    for (const known of [undefined, null]) {
      for (const p of ["seeking", "pending", "declined"] as const) {
        expect(partnerLine(reg("paid", p), "Dana", known)).not.toMatch(/Looking|No partner/);
      }
    }
  });
});
