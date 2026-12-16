import { describe, it, expect } from "vitest";
import { deriveTvBoard, findTvEvent, isTvPath } from "./tvBoard";
import type { PublicEvent, PublicMatch, PublicResultsPayload } from "./publicResults";

const event = (over: Partial<PublicEvent> = {}): PublicEvent => ({
  id: "ev",
  name: "Doubles",
  format: "singles",
  gender: "open",
  bracket_type: "round_robin",
  pool_count: 2,
  teams_advancing_to_playoff: 4,
  playoff_rounds: 2,
  double_elim_final: "crossover",
  status: "active",
  scheduled_start_at: null,
  schedule_order: 1,
  ...over,
});

const m = (id: string, a: string | null, b: string | null, over: Partial<PublicMatch> = {}): PublicMatch =>
  ({
    id, event_id: "ev", stage: "round_robin", round: 1, position: 0, status: "pending",
    team_a_reg_id: a, team_b_reg_id: b, team_a_score: null, team_b_score: null, winner_reg_id: null, court: null,
    ...over,
  }) as PublicMatch;
const won = (id: string, a: string, sa: number, b: string, sb: number, over: Partial<PublicMatch> = {}) =>
  m(id, a, b, { status: "completed", team_a_score: sa, team_b_score: sb, winner_reg_id: sa > sb ? a : b, ...over });

// Pool 1 = r1..r3, pool 2 = r4..r6; r7 registered late and has no game.
const payload = (matches: PublicMatch[]): PublicResultsPayload =>
  ({
    tournament: { name: "T", slug: "t", starts_at: "", ends_at: "", status: "closed" },
    events: [event()],
    registrations: [1, 2, 3, 4, 5, 6, 7].map((n) => ({
      id: `r${n}`, event_id: "ev", player_id: `p${n}`, partner_registration_id: null,
      pool_index: n === 7 ? null : n <= 3 ? 1 : 2, seed: n, registered_at: "2026-01-01",
    })),
    players: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `p${n}`, first_name: `F${n}`, last_name: n <= 2 ? "Same" : `L${n}` })),
    matches,
  }) as unknown as PublicResultsPayload;

// Pool 1 beats everyone it plays; r4 wins pool 2 by less than r1/r2/r3's wins.
const pool = [
  won("a", "r1", 11, "r2", 2), won("b", "r1", 11, "r3", 2), won("c", "r2", 11, "r3", 9),
  won("d", "r4", 11, "r5", 1), won("e", "r4", 11, "r6", 1), won("f", "r5", 11, "r6", 1),
];

describe("deriveTvBoard", () => {
  it("marks playoff position from the overall standings, not per pool", () => {
    const b = deriveTvBoard(event({ teams_advancing_to_playoff: 3 }), payload(pool));
    expect([...b.advancing!].sort()).toEqual(["r1", "r4", "r5"]);
  });

  it("marks nobody until every team has played, or when the seeding rule is unknown", () => {
    expect(deriveTvBoard(event(), payload([pool[0], m("b", "r3", "r4")])).advancing).toBeNull();
    expect(deriveTvBoard(event({ playoff_rounds: 1 }), payload(pool)).advancing).toBeNull();
  });

  it("leaves out a team with no game once the draw is made", () => {
    const ids = (b: ReturnType<typeof deriveTvBoard>) => b.groups.flatMap((g) => g.rows.map((r) => r.team.captainRegId));
    expect(ids(deriveTvBoard(event(), payload([])))).toContain("r7");
    expect(ids(deriveTvBoard(event(), payload(pool)))).not.toContain("r7");
  });

  it("walks through the phases", () => {
    const phase = (ms: PublicMatch[], over = {}) => deriveTvBoard(event(over), payload(ms)).phase;
    expect(phase([])).toBe("teams");
    expect(phase([m("a", "r1", "r2")])).toBe("ready");
    expect(phase([m("a", "r1", "r2", { status: "in_progress" })])).toBe("pool_play");
    expect(phase(pool)).toBe("pool_done");
    expect(phase(pool, { teams_advancing_to_playoff: 0 })).toBe("final");
  });

  const semis = [
    won("s1", "r1", 11, "r5", 3, { stage: "playoff", round: 1, position: 0 }),
    m("s2", "r4", "r2", { stage: "playoff", round: 1, position: 1, status: "in_progress", court: "Court 2" }),
  ];
  const gold = m("g", "r1", null, { stage: "playoff", round: 2, position: 0 });
  const bronze = m("z", "r5", null, { stage: "playoff", round: 2, position: 1 });

  it("shows semifinals beside medal games and names who fills each open slot", () => {
    const b = deriveTvBoard(event(), payload([...pool, ...semis, gold, bronze]));
    expect(b.phase).toBe("playoffs");
    expect(b.playoffColumns.map((c) => c.title)).toEqual(["Semifinals", "Medal games"]);
    expect(b.playoffColumns[1].games.map((g) => g.sides[1].names.join())).toEqual(["Winner of Semifinal 2", "Loser of Semifinal 2"]);
    expect(b.playoffColumns[0].games[0].sides.map((s) => s.won)).toEqual([true, false]);
  });

  it("flags a bronze game still to play after gold is decided", () => {
    const done = won("g", "r1", 11, "r4", 5, { stage: "playoff", round: 2, position: 0 });
    const s2 = won("s2", "r4", 11, "r2", 5, { stage: "playoff", round: 1, position: 1 });
    const b = deriveTvBoard(event(), payload([...pool, semis[0], s2, done, { ...bronze, team_b_reg_id: "r2" }]));
    expect(b.phase).toBe("final");
    expect(b.bronzePending).toBe(true);
  });

  it("adds an initial only to shared surnames, and orders courts", () => {
    const b = deriveTvBoard(event(), payload([
      m("a", "r1", "r3", { status: "in_progress", court: "Court 10" }),
      m("b", "r2", "r4", { status: "in_progress", court: "Court 2" }),
    ]));
    expect(b.live.map((g) => g.court)).toEqual(["Court 2", "Court 10"]);
    expect(b.live[0].sides.map((s) => s.names.join())).toEqual(["F. Same", "L4"]);
  });
});

describe("short names on the on-court strip", () => {
  it("shows names as entered when there is no real surname, and initials for the rest", () => {
    const p = payload([m("a", "r3", "r4", { status: "in_progress" }), m("b", "r5", "r6", { status: "in_progress" })]);
    p.players[2] = { ...p.players[2], first_name: "Nico", last_name: "C" };
    p.players[3] = { ...p.players[3], first_name: "Maya", last_name: "" };
    const names = deriveTvBoard(event(), p).live.map((g) => g.sides.map((s) => s.names.join()));
    expect(names).toEqual([["Nico C", "Maya"], ["F. L5", "F. L6"]]);
  });
});

describe("TV links", () => {
  const events = [event({ id: "x" }), event({ id: "y" })];
  it("finds a bracket by id or number, and asks when there is a choice", () => {
    expect(findTvEvent(events, "y")?.id).toBe("y");
    expect(findTvEvent(events, "2")?.id).toBe("y");
    expect(findTvEvent(events, "3")).toBeNull();
    expect(findTvEvent(events, undefined)).toBeNull();
    expect(findTvEvent([events[0]], undefined)?.id).toBe("x");
  });
  it("recognises only the board's own address", () => {
    expect(isTvPath("/t/wmpc/party/tv")).toBe(true);
    expect(isTvPath("/t/wmpc/party/tv/2")).toBe(true);
    expect(isTvPath("/t/wmpc/party/results")).toBe(false);
    expect(isTvPath("/t/wmpc/tv")).toBe(false);
  });
});
