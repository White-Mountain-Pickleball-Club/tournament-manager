import type { Database } from "../types/supabase";
import { deriveRegistrationStatus, type PricingTier } from "./pricingTiers";
import { holdsSpot, isPayable } from "./registrationStatus";
import { playerName, splitQueue, type WaitlistReg } from "./waitlist";

// "How are sign-ups going?" on one sheet. One builder feeds the screen, the
// printout and the PDF, so they can't disagree. It is for organizers, who use it
// to reach people, so every player carries a phone and email. No amounts.

type Tables = Database["public"]["Tables"];

export type SheetTournament = Pick<
  Tables["tournaments"]["Row"],
  "status" | "registration_opens_at" | "registration_closes_at" | "pricing_pattern"
>;

export type SheetEvent = Pick<
  Tables["events"]["Row"],
  "id" | "name" | "format" | "max_teams" | "schedule_order" | "event_fee_cents"
>;

/** A partner invite nobody has answered yet. */
export type SheetInvite = {
  event_id: string;
  inviter_player_id: string;
  invitee_player_id: string;
  invitee_email: string | null;
  invitee: { first_name: string | null; last_name: string | null; email: string | null; phone: string | null } | null;
};

/** Somebody on the sheet, how to reach them, and what is still open for them. */
export type Person = { name: string; phone: string | null; email: string | null; note: string };

/** One team (or one person still forming a team) holding a spot. */
export type TeamLine = { key: string; people: Person[] };

export type EventLine = {
  id: string;
  name: string;
  singles: boolean;
  teams: TeamLine[];
  maxTeams: number | null;
  /** null when there is no limit, or the tournament is cancelled. */
  spotsLeft: number | null;
  full: boolean;
  needPartner: number;
  unpaid: number;
  /** Players in line, not places in line: a waiting pair is two. */
  waitlist: number;
  line: Person[][];
};

export type FollowUp = {
  key: "unpaid" | "partner" | "answer";
  title: string;
  rows: { key: string; people: Person[] }[];
  empty: string;
};

export type StatusSheet = {
  asOf: Date;
  statusLine: string;
  cancelled: boolean;
  unpaidLabel: string;
  totals: { players: number; teams: number; unpaid: number; needPartner: number; waitlist: number };
  /** True when somebody is in two events, so columns don't add up to the totals. */
  overlap: boolean;
  events: EventLine[];
  followUps: FollowUp[];
};

export function fmtWhen(d: Date): string {
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function registrationLine(t: SheetTournament, now: Date): string {
  if (t.status === "cancelled") return "CANCELLED. This tournament is not going ahead.";
  if (t.status === "draft") return "Registration isn't open yet";
  const closes = t.registration_closes_at ? new Date(t.registration_closes_at) : null;
  const { tone } = deriveRegistrationStatus(t, [], now);
  if (tone === "soon") return `Registration opens ${fmtWhen(new Date(t.registration_opens_at!))}`;
  if (tone === "open") return closes ? `Registration is open until ${fmtWhen(closes)}` : "Registration is open";
  // Closed by hand before its date: the date would be wrong, so leave it out.
  return closes && closes <= now ? `Registration closed ${fmtWhen(closes)}` : "Registration is closed";
}

// Nothing to pay anywhere: "Not paid yet" would be untrue of someone who
// simply hasn't pressed Confirm.
function isFree(tiers: PricingTier[], events: SheetEvent[]): boolean {
  return tiers.length > 0
    ? tiers.every((t) => t.first_event_fee_cents === 0 && t.additional_event_fee_cents === 0)
    : events.every((e) => e.event_fee_cents === 0);
}

const lastFirst = (r: WaitlistReg) =>
  `${r.players?.last_name ?? ""} ${r.players?.first_name ?? ""}`.trim().toLowerCase();

const tidy = (s: string | null | undefined) => s?.replace(/\s+/g, " ").trim() || null;

// Only a plain US or Canadian number is respelled. An international number, an
// extension or anything typed by hand stays as it was given.
function fmtPhone(raw: string): string {
  if (!/^(\+1)?[\d\s().-]*$/.test(raw)) return raw;
  const m = raw.replace(/\D/g, "").match(/^1?([2-9]\d{2})(\d{3})(\d{4})$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : raw;
}

/** What to dial, or null when the text isn't clearly one number. */
export function telHref(phone: string): string | null {
  const [, main, ext] = phone.match(/^(.*?)(?:\s*(?:ext\.?|x)\s*(\d+))?$/i)!;
  // "(0)" is only left out when dialling after a country code.
  const plain = /^(\+|011)/.test(main) ? main.replace("(0)", "") : main;
  if (!/^\+?[\d\s().-]+$/.test(plain)) return null;
  const digits = plain.replace(/\D/g, "");
  const abroad = /^\s*(\+(?!1)|011)/.test(plain) && digits.length >= 8 && digits.length <= 18;
  if (!abroad && !/^(\d{7}|1?\d{10})$/.test(digits)) return null;
  return `tel:${plain.trim().startsWith("+") ? "+" : ""}${digits}${ext ? `;ext=${ext}` : ""}`;
}

const reach = (p: { phone?: string | null; email?: string | null } | null | undefined) => {
  const phone = tidy(p?.phone);
  return { phone: phone && fmtPhone(phone), email: tidy(p?.email) };
};

const person = (r: WaitlistReg, note = ""): Person => ({ name: playerName(r), ...reach(r.players), note });

type Group = { regs: WaitlistReg[]; waitingOn: Person | null; needsPartner: boolean; missing: string | null };

// The rows a full bracket is counted by, matching the database's
// is_event_full(): a confirmed pair is one team, anyone else is a team still
// forming, and a person looking for a partner who has been invited by somebody
// already in the event belongs to that person's team rather than being another.
function groupTeams(event: SheetEvent, regs: WaitlistReg[], invites: SheetInvite[]): Group[] {
  const holding = regs.filter((r) => holdsSpot(r.status));
  if (event.format !== "doubles") {
    return holding.map((r) => ({ regs: [r], waitingOn: null, needsPartner: false, missing: null }));
  }
  const all = new Map(regs.map((r) => [r.id, r]));
  const byId = new Map(holding.map((r) => [r.id, r]));
  const byPlayer = new Map(holding.map((r) => [r.player_id, r]));
  const used = new Set<string>();
  const out: Group[] = [];

  for (const r of holding) {
    if (used.has(r.id) || r.partner_status !== "confirmed") continue;
    used.add(r.id);
    const p = r.partner_registration_id ? byId.get(r.partner_registration_id) : undefined;
    if (p && !used.has(p.id) && p.partner_status === "confirmed") {
      used.add(p.id);
      out.push({ regs: [r, p], waitingOn: null, needsPartner: false, missing: null });
      continue;
    }
    const partner = r.partner_registration_id ? all.get(r.partner_registration_id) : undefined;
    const waits = partner?.status === "waitlisted";
    out.push({
      regs: [r],
      waitingOn: null,
      needsPartner: !waits,
      missing: waits ? `${playerName(partner!)} is on the waitlist` : null,
    });
  }

  for (const i of invites) {
    const from = byPlayer.get(i.inviter_player_id);
    if (!from || used.has(from.id) || from.partner_status === "confirmed") continue;
    const to = byPlayer.get(i.invitee_player_id);
    const joins =
      to && !used.has(to.id) && to.partner_status === "seeking" && from.status !== "waitlisted_pending_payment";
    used.add(from.id);
    if (joins) used.add(to.id);
    const invitee = `${i.invitee?.first_name ?? ""} ${i.invitee?.last_name ?? ""}`.trim();
    out.push({
      regs: joins ? [from, to] : [from],
      waitingOn: to
        ? person(to)
        : { name: invitee, ...reach({ phone: i.invitee?.phone, email: i.invitee?.email || i.invitee_email }), note: "" },
      needsPartner: false,
      missing: null,
    });
  }

  for (const r of holding) {
    if (used.has(r.id)) continue;
    const pending = r.partner_status === "pending";
    out.push({
      regs: [r],
      waitingOn: pending ? { name: "", phone: null, email: null, note: "" } : null,
      needsPartner: !pending,
      missing: null,
    });
  }
  return out;
}

export function buildStatusSheet(input: {
  tournament: SheetTournament;
  tiers: PricingTier[];
  events: SheetEvent[];
  regs: WaitlistReg[];
  invites: SheetInvite[];
  now: Date;
}): StatusSheet {
  const { tournament, tiers, regs, invites, now } = input;
  const cancelled = tournament.status === "cancelled";
  const unpaidLabel = isFree(tiers, input.events) ? "Not confirmed yet" : "Not paid yet";
  const events = [...input.events].sort(
    (a, b) =>
      (a.schedule_order ?? Number.MAX_SAFE_INTEGER) - (b.schedule_order ?? Number.MAX_SAFE_INTEGER) ||
      a.name.localeCompare(b.name, undefined, { numeric: true }),
  );

  const players = new Set<string>();
  const waiting = new Set<string>();
  // One row per person per list, however many events put them there.
  type Listed = { reg: WaitlistReg; people: Person[] };
  const lists = {
    unpaid: new Map<string, Listed>(),
    partner: new Map<string, Listed>(),
    answer: new Map<string, Listed>(),
  };
  const note = (list: keyof typeof lists, reg: WaitlistReg, p: Person) => {
    const had = lists[list].get(reg.player_id);
    const same = had?.people.find((x) => x.name === p.name && x.phone === p.phone && x.email === p.email);
    if (same) same.note = [same.note, p.note].filter(Boolean).join(", ");
    else if (had) had.people.push(p);
    else lists[list].set(reg.player_id, { reg, people: [p] });
  };

  let holdingCount = 0;
  const lines = events.map((e): EventLine => {
    const own = regs.filter((r) => r.event_id === e.id);
    const groups = groupTeams(e, own, invites.filter((i) => i.event_id === e.id));
    const rank = (g: Group) => (g.needsPartner ? 2 : g.waitingOn || g.missing ? 1 : 0);
    groups.sort((a, b) => rank(a) - rank(b) || lastFirst(a.regs[0]).localeCompare(lastFirst(b.regs[0])));

    let needPartner = 0;
    let unpaid = 0;
    const teams = groups.map((g): TeamLine => {
      const people = g.regs.map((r) => person(r));
      const say = (i: number, words: string) => {
        people[i].note = [people[i].note, words].filter(Boolean).join(", ");
      };
      const first = g.regs[0];
      if (g.needsPartner) {
        needPartner++;
        say(0, "Needs a partner");
        note("partner", first, person(first, e.name));
      }
      if (g.waitingOn) {
        say(0, `Waiting on ${g.waitingOn.name || "the person they invited"} to accept`);
        note("answer", first, person(first));
        note("answer", first, {
          ...g.waitingOn,
          name: `Invited: ${g.waitingOn.name || "no name given"}`,
          note: e.name,
        });
      }
      if (g.missing) say(0, g.missing);

      g.regs.forEach((r, i) => {
        players.add(r.player_id);
        holdingCount++;
        if (!isPayable(r.status)) return;
        unpaid++;
        const offered = r.status === "waitlisted_pending_payment";
        const owes = unpaidLabel.toLowerCase();
        const words = offered ? `Offered a spot, ${owes}` : unpaidLabel;
        say(i, people[i].note ? words.toLowerCase() : words);
        note("unpaid", r, person(r, offered ? `${e.name} (offered a spot)` : e.name));
      });
      return { key: first.id, people };
    });

    const { line } = splitQueue(own);
    const inLine = line.flatMap((entry) => entry.regs);
    inLine.forEach((r) => waiting.add(r.player_id));
    return {
      id: e.id,
      name: e.name,
      singles: e.format !== "doubles",
      teams,
      maxTeams: e.max_teams,
      spotsLeft: cancelled || e.max_teams == null ? null : Math.max(0, e.max_teams - teams.length),
      full: !cancelled && e.max_teams != null && teams.length >= e.max_teams,
      needPartner,
      unpaid,
      waitlist: inLine.length,
      line: line.map((entry) => entry.regs.map((r) => person(r))),
    };
  });

  const rows = (list: keyof typeof lists) =>
    [...lists[list].values()]
      .sort((a, b) => lastFirst(a.reg).localeCompare(lastFirst(b.reg)))
      .map(({ reg, people }) => ({ key: reg.player_id, people }));

  return {
    asOf: now,
    statusLine: registrationLine(tournament, now),
    cancelled,
    unpaidLabel,
    totals: {
      players: players.size,
      teams: lines.reduce((n, e) => n + e.teams.length, 0),
      unpaid: lists.unpaid.size,
      needPartner: lists.partner.size,
      waitlist: waiting.size,
    },
    overlap: holdingCount > players.size || lines.reduce((n, e) => n + e.waitlist, 0) > waiting.size,
    events: lines,
    followUps: [
      {
        key: "unpaid",
        title: unpaidLabel,
        rows: rows("unpaid"),
        empty: unpaidLabel === "Not paid yet" ? "Everyone has paid." : "Everyone has confirmed.",
      },
      {
        key: "partner",
        title: "Need a partner",
        rows: rows("partner"),
        empty: "Nobody needs a partner.",
      },
      {
        key: "answer",
        title: "Waiting for a partner to accept",
        rows: rows("answer"),
        empty: "Nobody is waiting on an answer.",
      },
    ],
  };
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** Ties the Players total to a list that has one row per team. */
export function whosInTitle(s: StatusSheet): string {
  const players = plural(s.totals.players, "player");
  return `Who's in · ${s.events.every((e) => e.singles) ? players : `${players} in ${plural(s.totals.teams, "team")}`}`;
}

export const NO_CONTACT = "No phone or email";
/** Where a long email breaks first. */
export const BEFORE_AT = /(?=@)/;

/** On the page, the printout and the PDF: who may be handed this. */
export const FOR_ORGANIZERS = "For organizers: includes players' phone numbers and emails.";

/** A place in line, with its number on the first name. */
export const numbered = (people: Person[], i: number): Person[] =>
  people.map((p, n) => (n === 0 ? { ...p, name: `${i + 1}. ${p.name}` } : p));

/** An event's line, titled so it can't be mistaken for its list of teams. */
export const waitlistName = (e: EventLine) => `${e.name}: waitlist`;

/** A waiting pair is two players but one place in line. */
export function waitlistTitle(s: StatusSheet): string {
  const places = s.events.reduce((n, e) => n + e.line.length, 0);
  const players = plural(s.totals.waitlist, "player");
  return `On the waitlist · ${places === s.totals.waitlist ? players : `${players}, ${plural(places, "place")} in line`}`;
}

export const REPEATS = "Anyone in more than one event is listed under each.";
export const LINE_ORDER = "In the order they will be offered a spot.";

/** "12 of 16", or "12, no limit". */
export function teamsText(e: EventLine): string {
  return e.maxTeams == null ? `${e.teams.length}, no limit` : `${e.teams.length} of ${e.maxTeams}`;
}

export function spotsText(e: EventLine): string {
  if (e.full) return "Full";
  return e.spotsLeft == null ? "–" : String(e.spotsLeft);
}

/** "12 of 16 teams · 4 spots left" */
export function eventHeadline(e: EventLine): string {
  const unit = e.singles ? "player" : "team";
  const count = e.maxTeams == null ? `${plural(e.teams.length, unit)}, no limit` : `${teamsText(e)} ${unit}s`;
  if (e.full) return `${count} · Full`;
  return e.spotsLeft == null ? count : `${count} · ${plural(e.spotsLeft, "spot")} left`;
}

/** Only what needs attention: "2 not paid yet", "1 needs a partner". */
export function eventExceptions(e: EventLine, unpaidLabel: string): string[] {
  const out: string[] = [];
  if (e.unpaid) out.push(`${e.unpaid} ${unpaidLabel.toLowerCase()}`);
  if (e.needPartner) out.push(`${e.needPartner} ${e.needPartner === 1 ? "needs" : "need"} a partner`);
  if (e.waitlist) out.push(`${e.waitlist} on the waitlist`);
  return out;
}
