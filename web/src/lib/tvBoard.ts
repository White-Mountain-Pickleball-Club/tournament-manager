import {
  buildTeams,
  computeMedals,
  computeStandings,
  groupStandingsByPool,
  teamByAnyRegId,
  type Medal,
  type PoolGroup,
  type Team,
} from "./bracketTeams";
import { playoffStageLabel } from "./matchLabel";
import { bronzeTarget, winnerTarget } from "./playoffBracket";
import { selectPlayoffSeeds } from "./playoffSeeding";
import type { PublicEvent, PublicMatch, PublicResultsPayload } from "./publicResults";

// Everything the TV standings board shows, derived from the same public
// results payload (and the same standings / seeding / medal helpers) the
// console and the live results page use.

// One entry per player, or a single "Winner of Semifinal 1" for an open slot.
export type TvSide = { names: string[]; score: number | null; won: boolean; decided: boolean };
export type TvGame = {
  id: string;
  label: string | null;
  court: string | null;
  status: "pending" | "live" | "done";
  sides: [TvSide, TvSide];
};
export type TvPhase = "teams" | "ready" | "pool_play" | "pool_done" | "playoffs" | "final";
export type TvBoard = {
  phase: TvPhase;
  played: number;
  total: number;
  groups: PoolGroup[];
  multiPool: boolean;
  // Captain reg ids of teams in playoff position; null = don't mark anyone.
  advancing: Set<string> | null;
  advancingCount: number;
  live: TvGame[];
  results: TvGame[];
  playoffColumns: { title: string; games: TvGame[] }[];
  medals: Medal[];
  bronzePending: boolean;
};

// Surnames alone are readable across the room. Initials are added when a
// surname is shared, or when some players have none: walk-up events often hold
// just a first name, or a first name and an initial ("Nico C"), and those show
// as entered, so "K. Pfeuti" beside "Christian" reads as two people.
function shortNames(teams: Team[]): Map<string, string[]> {
  const people = teams.flatMap((t) => (t.partner ? [t.captain, t.partner] : [t.captain]));
  const key = (p: Team["captain"]) => p.last_name.trim().toLowerCase();
  const counts = new Map<string, number>();
  for (const p of people) counts.set(key(p), (counts.get(key(p)) ?? 0) + 1);
  const mixed = people.some((p) => key(p).length < 2);
  const one = (p: Team["captain"]) => {
    const first = p.first_name.trim();
    const last = p.last_name.trim();
    if (last.length < 2) return `${first} ${last}`.trim();
    return first && (mixed || (counts.get(key(p)) ?? 0) > 1) ? `${first.charAt(0)}. ${last}` : last;
  };
  return new Map(teams.map((t) => [t.captainRegId, t.partner ? [one(t.captain), one(t.partner)] : [one(t.captain)]]));
}

export function deriveTvBoard(event: PublicEvent, payload: PublicResultsPayload): TvBoard {
  const teams = buildTeams(
    payload.registrations.filter((r) => r.event_id === event.id),
    payload.players,
  );
  const byReg = teamByAnyRegId(teams);
  const short = shortNames(teams);
  const matches = payload.matches.filter((m) => m.event_id === event.id);
  const rr = matches.filter((m) => m.stage === "round_robin");
  const playoff = matches.filter((m) => m.stage === "playoff");
  const multiPool = event.pool_count > 1;

  // Once games are drawn, a team with no game (late waitlist entry) isn't in
  // the running, so it doesn't belong on the board or in playoff position.
  const drawn = new Set(
    rr.flatMap((m) => [m.team_a_reg_id, m.team_b_reg_id]).map((id) => (id ? byReg.get(id)?.captainRegId : undefined)),
  );
  const standings = computeStandings(teams, rr).filter((s) => rr.length === 0 || drawn.has(s.team.captainRegId));

  // Early on, teams still waiting for a first game would sit "in position" at 0-0.
  const allHavePlayed = standings.length > 0 && standings.every((s) => s.wins + s.losses > 0);
  const topN = event.teams_advancing_to_playoff;
  // Two pools, top 4, one round is the only shape the organizer can seed across
  // pools instead of overall, and the public payload doesn't say which was
  // chosen — so nobody is marked rather than possibly marking the wrong teams.
  const seedingUnknown = event.pool_count === 2 && topN === 4 && event.playoff_rounds === 1;
  const advancing =
    topN > 0 && allHavePlayed && !seedingUnknown
      ? new Set(selectPlayoffSeeds(standings, topN, false).map((s) => s.team.captainRegId))
      : null;

  const isDE = event.bracket_type === "double_elim";
  const feederLabel = (m: PublicMatch, slot: "a" | "b"): string => {
    if (m.stage !== "playoff" || isDE) return "To be decided";
    const R = event.playoff_rounds;
    for (const f of playoff) {
      const hit = (t: ReturnType<typeof winnerTarget>) =>
        t != null && t.round === m.round && t.position === m.position && t.slot === slot;
      const name = playoffStageLabel(f, playoff, event);
      const isBronze = f.round === R && f.position === 1;
      if (!isBronze && hit(winnerTarget(f.round, f.position, R))) return `Winner of ${name}`;
      if (hit(bronzeTarget(f.round, f.position, R))) return `Loser of ${name}`;
    }
    return "To be decided";
  };

  const toGame = (m: PublicMatch): TvGame => {
    const done = m.status === "completed";
    const side = (regId: string | null, score: number | null, slot: "a" | "b"): TvSide => {
      const t = regId ? byReg.get(regId) : undefined;
      const w = m.winner_reg_id ? byReg.get(m.winner_reg_id) : undefined;
      return {
        names: (t && short.get(t.captainRegId)) ?? [feederLabel(m, slot)],
        score,
        won: done && t != null && w?.captainRegId === t.captainRegId,
        decided: t != null,
      };
    };
    return {
      id: m.id,
      label: playoffStageLabel(m, playoff, event),
      court: m.court,
      status: done ? "done" : m.status === "in_progress" ? "live" : "pending",
      sides: [side(m.team_a_reg_id, m.team_a_score, "a"), side(m.team_b_reg_id, m.team_b_score, "b")],
    };
  };

  const live = matches
    .filter((m) => m.status === "in_progress")
    .sort((a, b) => (a.court ?? "~").localeCompare(b.court ?? "~", undefined, { numeric: true }))
    .map(toGame);
  // The payload has no finish time, so this is "results", not "latest".
  const results = rr
    .filter((m) => m.status === "completed")
    .sort((a, b) => b.round - a.round || b.position - a.position)
    .map(toGame);

  const medals = computeMedals(event as unknown as Parameters<typeof computeMedals>[0], playoff, byReg);
  const hasGold = medals.some((m) => m.place === "gold");
  const played = matches.filter((m) => m.status === "completed").length;

  let phase: TvPhase;
  if (hasGold) phase = "final";
  else if (playoff.length > 0) phase = "playoffs";
  else if (matches.length === 0) phase = "teams";
  else if (played === matches.length) phase = topN > 0 ? "pool_done" : "final";
  else phase = played > 0 || live.length > 0 ? "pool_play" : "ready";

  return {
    phase,
    played,
    total: matches.length,
    groups: groupStandingsByPool(standings, multiPool),
    multiPool,
    advancing,
    advancingCount: topN,
    live,
    results,
    playoffColumns: playoffColumns(event, playoff, toGame),
    medals,
    bronzePending:
      hasGold &&
      !medals.some((m) => m.place === "bronze") &&
      playoff.some((m) => m.status !== "completed" && !m.if_necessary),
  };
}

// Two columns at most, so playoff names stay readable across the room.
function playoffColumns(
  event: PublicEvent,
  playoff: PublicMatch[],
  toGame: (m: PublicMatch) => TvGame,
): TvBoard["playoffColumns"] {
  if (playoff.length === 0) return [];
  const sorted = [...playoff].sort((a, b) => a.round - b.round || a.position - b.position);
  const R = event.playoff_rounds;

  if (event.bracket_type === "double_elim") {
    // A double-elimination draw is too big to show whole: what's on court and
    // ready to play on the left, the most advanced finished games on the right.
    const ready = sorted.filter((m) => m.status !== "completed" && m.team_a_reg_id && m.team_b_reg_id);
    ready.sort((a, b) => Number(b.status === "in_progress") - Number(a.status === "in_progress"));
    const done = sorted.filter((m) => m.status === "completed").reverse();
    return [
      { title: "Playing and up next", games: ready.slice(0, 4).map(toGame) },
      { title: "Results", games: done.slice(0, 4).map(toGame) },
    ].filter((c) => c.games.length > 0);
  }

  if (R <= 1) return [{ title: "Medal games", games: sorted.map(toGame) }];

  // Show the round being played and the one it feeds.
  const firstOpen = sorted.find((m) => m.status !== "completed")?.round ?? R;
  const start = Math.max(1, Math.min(firstOpen, R - 1));
  return [start, start + 1].map((round) => {
    const games = sorted.filter((m) => m.round === round);
    const title =
      round === R ? "Medal games" : round === R - 1 ? "Semifinals" : games.length >= 3 ? "Quarterfinals" : "Play-in games";
    return { title, games: games.map(toGame) };
  });
}

// /tv/:bracket accepts the bracket's id or, because a TV remote can't type an
// id, its 1-based number in the list.
export function findTvEvent(events: PublicEvent[], param: string | undefined): PublicEvent | null {
  if (param == null) return events.length === 1 ? events[0] : null;
  const byId = events.find((e) => e.id === param);
  if (byId) return byId;
  return /^\d{1,3}$/.test(param) ? (events[Number(param) - 1] ?? null) : null;
}

export function isTvPath(pathname: string): boolean {
  return /^\/t\/[^/]+\/[^/]+\/tv(\/[^/]*)?\/?$/.test(pathname);
}
