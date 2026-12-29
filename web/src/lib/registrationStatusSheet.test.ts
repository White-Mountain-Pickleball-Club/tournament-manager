import { describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { clean, pdfLosesLetters } from "./pdfSheet";
import { renderStatusPdf, statusPdfFilename } from "./registrationStatusPdf";
import {
  buildStatusSheet,
  eventHeadline,
  waitlistTitle,
  whosInTitle,
  registrationLine,
  spotsText,
  telHref,
  type Person,
  type SheetEvent,
  type SheetInvite,
  type SheetTournament,
} from "./registrationStatusSheet";
import type { PricingTier } from "./pricingTiers";
import type { WaitlistReg } from "./waitlist";

vi.mock("../supabase", () => ({ supabase: {} }));

const now = new Date("2027-01-05T12:00:00");
const T: SheetTournament = {
  status: "published",
  registration_opens_at: null,
  registration_closes_at: null,
  pricing_pattern: "single",
};
const tier = (cents: number) => ({ first_event_fee_cents: cents, additional_event_fee_cents: 0 }) as PricingTier;
const event = (id: string, o: Partial<SheetEvent> = {}): SheetEvent => ({
  id, name: `Event ${id}`, format: "doubles", max_teams: 8, schedule_order: null, event_fee_cents: 2500, ...o,
});
const reg = (id: string, o: Partial<WaitlistReg> & { who?: string } = {}): WaitlistReg => {
  const { who = id, ...rest } = o;
  return {
    id, event_id: "e", player_id: who, status: "paid", partner_status: "confirmed", partner_registration_id: null,
    event_fee_cents: 2500, waitlist_position: null, registered_at: "2027-01-01T00:00:00Z",
    players: { id: who, first_name: who, last_name: "Test", email: `${who}@secret.example`, phone: "603-555-0100" },
    ...rest,
  };
};
const pair = (a: string, b: string, o: Partial<WaitlistReg> = {}) => [
  reg(a, { partner_registration_id: b, ...o }),
  reg(b, { partner_registration_id: a, ...o }),
];
const invite = (from: string, to: string): SheetInvite => ({
  event_id: "e", inviter_player_id: from, invitee_player_id: to, invitee_email: null,
  invitee: { first_name: to, last_name: "Test", email: `${to}@invited.example`, phone: null },
});
const names = (p: Person[]) => p.map((x) => x.name).join(" & ");
const notes = (t: { people: Person[] }) => t.people.map((x) => x.note);
const build = (regs: WaitlistReg[], o: Partial<Parameters<typeof buildStatusSheet>[0]> = {}) =>
  buildStatusSheet({ tournament: T, tiers: [tier(2500)], events: [event("e")], regs, invites: [], now, ...o });

describe("teams, counted the way the bracket fills", () => {
  it("counts a pair once and names what each unfinished team needs", () => {
    const s = build([
      ...pair("Ann", "Bo"),
      reg("Cy", { partner_status: "seeking" }),
      reg("Di", { partner_status: "pending", status: "pending_payment" }),
    ], { invites: [invite("Di", "Flo")] });
    const e = s.events[0];
    expect(e.teams.map((t) => [names(t.people), notes(t)])).toEqual([
      ["Ann Test & Bo Test", ["", ""]],
      ["Di Test", ["Waiting on Flo Test to accept, not paid yet"]],
      ["Cy Test", ["Needs a partner"]],
    ]);
    expect(e.spotsLeft).toBe(5);
    expect(s.totals).toEqual({ players: 4, teams: 3, unpaid: 1, needPartner: 1, waitlist: 0 });
  });

  it("does not count somebody already invited by a player in the event as another team", () => {
    const s = build(
      [reg("Jo", { partner_status: "pending" }), reg("Kit", { partner_status: "seeking" })],
      { invites: [invite("Jo", "Kit")], events: [event("e", { max_teams: 2 })] },
    );
    expect(s.events[0].teams).toHaveLength(1);
    expect(s.events[0].full).toBe(false);
    expect(s.totals.players).toBe(2);
    expect(s.totals.needPartner).toBe(0);
  });

  it("an offered inviter does not absorb the person they invited, as in the database", () => {
    const s = build(
      [
        reg("Jo", { partner_status: "pending", status: "waitlisted_pending_payment" }),
        reg("Kit", { partner_status: "seeking" }),
      ],
      { invites: [invite("Jo", "Kit")] },
    );
    expect(s.events[0].teams).toHaveLength(2);
  });

  it("an offered spot is held and unpaid; the waitlist holds nothing", () => {
    const s = build([
      ...pair("A", "B", { status: "waitlisted_pending_payment", waitlist_position: 1 }),
      ...pair("E", "F", { status: "waitlisted", waitlist_position: 3 }),
      ...pair("C", "D", { status: "waitlisted", waitlist_position: 2 }),
    ], { events: [event("e", { max_teams: 1 })] });
    const e = s.events[0];
    expect(notes(e.teams[0])).toEqual(["Offered a spot, not paid yet", "Offered a spot, not paid yet"]);
    expect([e.full, spotsText(e), e.waitlist]).toEqual([true, "Full", 4]);
    expect(e.line.map(names)).toEqual(["C Test & D Test", "E Test & F Test"]);
    expect(s.totals).toMatchObject({ players: 2, teams: 1, unpaid: 2, waitlist: 4 });
  });

  it("puts what is owed beside the one who owes, and a partner still on the waitlist", () => {
    const [a, b] = pair("A", "B");
    const [c, d] = pair("C", "D");
    const s = build([a, { ...b, status: "pending_payment" }, c, { ...d, status: "waitlisted" }]);
    expect(s.events[0].teams.map(notes)).toEqual([["", "Not paid yet"], ["D Test is on the waitlist"]]);
  });

  it("lists a person once however many events they owe for", () => {
    const s = build(
      ["e", "f"].map((id) => reg(`r-${id}`, { who: "Ann", event_id: id, status: "pending_payment" })),
      { events: ["e", "f"].map((id) => event(id, { format: "singles" })) },
    );
    expect(s.totals).toMatchObject({ players: 1, teams: 2, unpaid: 1 });
    expect(s.followUps[0].rows).toEqual([
      { key: "Ann", people: [{ name: "Ann Test", phone: "603-555-0100", email: "Ann@secret.example", note: "Event e, Event f" }] },
    ]);
    expect(s.overlap).toBe(true);
  });
});

describe("words", () => {
  it("titles say how players turn into rows", () => {
    const s = build([...pair("A", "B"), ...pair("C", "D", { status: "waitlisted" })]);
    expect(whosInTitle(s)).toBe("Who's in · 2 players in 1 team");
    expect(waitlistTitle(s)).toBe("On the waitlist · 2 players, 1 place in line");
    expect(whosInTitle(build([reg("A")], { events: [event("e", { format: "singles" })] }))).toBe("Who's in · 1 player");
  });

  it("never says a free tournament is unpaid", () => {
    const s = build([reg("A", { status: "pending_payment" })], { tiers: [tier(0)] });
    expect(s.unpaidLabel).toBe("Not confirmed yet");
    expect(JSON.stringify(s)).not.toMatch(/paid yet/i);
  });

  it("has no spots-left figure without a limit or once cancelled, and never a negative one", () => {
    const e = (o: Partial<SheetEvent>, status = T.status) =>
      build(["A", "B"].map((x) => reg(x)), { events: [event("e", { format: "singles", ...o })], tournament: { ...T, status } }).events[0];
    expect(eventHeadline(e({ max_teams: null }))).toBe("2 players, no limit");
    expect(eventHeadline(e({ max_teams: 1 }))).toBe("2 of 1 players · Full");
    expect(eventHeadline(e({ max_teams: 3 }))).toBe("2 of 3 players · 1 spot left");
    expect(eventHeadline(e({ max_teams: 3 }, "cancelled"))).toBe("2 of 3 players");
  });

  it("says where registration stands", () => {
    const line = (o: Partial<SheetTournament>) => registrationLine({ ...T, ...o }, now);
    expect(line({})).toBe("Registration is open");
    expect(line({ registration_closes_at: "2027-01-08T17:00:00" })).toMatch(/^Registration is open until Fri, Jan 8/);
    expect(line({ registration_opens_at: "2027-01-08T17:00:00" })).toMatch(/^Registration opens Fri, Jan 8/);
    expect(line({ registration_closes_at: "2027-01-02T17:00:00" })).toMatch(/^Registration closed Sat, Jan 2/);
    expect(line({ status: "closed", registration_closes_at: "2027-01-08T17:00:00" })).toBe("Registration is closed");
    expect(line({ status: "draft" })).toBe("Registration isn't open yet");
    expect(line({ status: "cancelled" })).toMatch(/^CANCELLED/);
  });

  it("says how to reach each player, and the partner they are waiting on", () => {
    const contact = (phone: string | null, email: string | null) => {
      const r = reg("A");
      const p = build([{ ...r, players: { ...r.players!, phone, email } }]).events[0].teams[0].people[0];
      return [p.phone, p.email];
    };
    expect(contact("(774) 259-4204", null)).toEqual(["774-259-4204", null]);
    expect(contact("+17742594204", "a@x.com")).toEqual(["774-259-4204", "a@x.com"]);
    expect(contact("+44 20 7946 0000", null)).toEqual(["+44 20 7946 0000", null]);
    // Never respelled into somebody else's number.
    for (const p of ["+47 22 12 34 56", "+65 6123 4567", "555-0100 x123", "603-555-0100 x12"]) {
      expect(contact(p, null)[0]).toBe(p);
    }
    expect(contact("+44 20\n7946 0958", "a\nb@x.com")).toEqual(["+44 20 7946 0958", "a b@x.com"]);
    expect(contact(" ", "")).toEqual([null, null]);
    const asked = (i: SheetInvite) =>
      build([reg("Di", { partner_status: "pending" })], { invites: [i] }).followUps[2].rows[0].people;
    expect(names(asked(invite("Di", "Flo")))).toBe("Di Test & Invited: Flo Test");
    expect(asked(invite("Di", "Flo"))[1]).toMatchObject({ email: "Flo@invited.example", note: "Event e" });
    expect(asked({ ...invite("Di", "Flo"), invitee: null, invitee_email: "new@x.com" })[1]).toEqual({
      name: "Invited: no name given", phone: null, email: "new@x.com", note: "Event e",
    });
  });

  it("dials what is written, or offers no link", () => {
    expect(telHref("603-555-0100")).toBe("tel:6035550100");
    expect(telHref("+47 22 12 34 56")).toBe("tel:+4722123456");
    expect(telHref("+44 (0)20 7946 0958")).toBe("tel:+442079460958");
    expect(telHref("603-555-0100 x12")).toBe("tel:6035550100;ext=12");
    expect(telHref("603-555-0100 / 603-555-0199")).toBeNull();
    expect(telHref("+1 603 555 0100")).toBe("tel:+16035550100");
    expect(telHref("011 44 20 7946 0958")).toBe("tel:011442079460958");
    expect(telHref("555-0100")).toBe("tel:5550100");
    for (const p of ["call the desk", "(0)20 7946 0958", "555-0100 555-0101", "603-555-0100-12", "+1 603 555 0100 12", "12"]) {
      expect(telHref(p)).toBeNull();
    }
  });

  it("carries no amounts", () => {
    expect(JSON.stringify(build(pair("A", "B")))).not.toMatch(/\$|2500/);
  });
});

describe("the PDF", () => {
  it("never drops a letter silently", () => {
    expect(clean("Łukasz Wałęsa, Nguyễn, Đỗ, Zoë 🏓")).toBe("Lukasz Walesa, Nguyen, Do, Zoë ");
    expect(clean("Иван 明")).toBe("???? ?");
    expect(["Łukasz", "Zoë 🏓", "Who?"].some(pdfLosesLetters)).toBe(false);
    expect(["Иван", "明 李"].every(pdfLosesLetters)).toBe(true);
  });
  const header = {
    tournamentName: "Winter Open", orgName: "Demo", startsAt: "2027-01-10T09:00:00", endsAt: "2027-01-10T17:00:00",
    venueName: null, venueAddress: null,
  };
  it("renders empty, long-named and many-page sheets", async () => {
    const pages = async (s: ReturnType<typeof build>) =>
      (await PDFDocument.load(await renderStatusPdf(header, s))).getPageCount();
    expect(await pages(build([], { events: [] }))).toBe(1);
    expect(await pages(build([]))).toBe(1);
    const events = Array.from({ length: 25 }, (_, i) => event(`e${i}`, { name: `Mixed 🏓 ${"Longname".repeat(12)} ${i}` }));
    const regs = events.flatMap((e) =>
      Array.from({ length: 8 }, (_, i) => pair(`${e.id}a${i}`, `${e.id}b${i}`, { event_id: e.id, status: "pending_payment" })).flat(),
    );
    expect(await pages(build(regs, { events }))).toBeGreaterThan(10);
  });
  it("keeps the case down when a note follows another", () => {
    const e = build([reg("Di", { partner_status: "seeking", status: "waitlisted_pending_payment" })]).events[0];
    expect(e.teams[0].people[0].note).toBe("Needs a partner, offered a spot, not paid yet");
  });
  it("draws odd contact details", async () => {
    const odd = [["+44 20\n7946 0958", "a\nb@x.com"], ["call the front desk and ask for them by name ".repeat(3), "a@x.com"], [null, "no-at-sign-".repeat(9)]];
    const regs = odd.map(([phone, email], i) => {
      const r = reg(`P${i}`);
      return { ...r, players: { ...r.players!, phone, email } };
    });
    await expect(renderStatusPdf(header, build(regs))).resolves.toBeTruthy();
  });
  it("is named for the tournament and the day the numbers were read", () => {
    expect(statusPdfFilename(header, now)).toBe("winter-open-2027-01-05-registration-status.pdf");
  });
});
