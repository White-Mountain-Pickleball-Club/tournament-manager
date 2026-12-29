import { createContext, useContext } from "react";
import type { Database } from "../types/supabase";
import { parseStage, type Stage, type StageBasis, type Tool, type ToolId } from "./tournamentStage";

// The one header every page of a tournament shares (#1396). TournamentLayout
// mounts it once around all tournaments/:tournamentSlug/* pages, so opening a
// tool never swaps the buttons. Pages only tell it when its numbers changed.

type Enums = Database["public"]["Enums"];
export type ToolAction = NonNullable<Tool["action"]>;

export const TOURNAMENT_STATUS_LABEL: Record<Enums["tournament_status"], string> = {
  draft: "Draft",
  published: "Published",
  closed: "Registration closed",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** What the header shows about the tournament. */
export type TournamentFacts = {
  id: string;
  slug: string;
  name: string;
  status: Enums["tournament_status"];
  hasVenue: boolean;
  acceptsDonations: boolean;
  eventStatuses: Enums["event_status"][];
  /** Status and dates: what the tournament's own stage is worked out from. */
  basis: StageBasis;
  /** Null when the count could not be read: the bar then shows no number. */
  playerCount: number | null;
  waitlisted: number | null;
  changeRequests: number | null;
};

export type RegCountRow = { player_id: string; status: string };

/** People, not registrations: someone in two events counts once. Someone offered
 *  a spot is in the bracket, not waiting. */
export function countPlayers(regs: RegCountRow[]): { playerCount: number; waitlisted: number } {
  const waiting = regs.filter((r) => r.status === "waitlisted");
  return {
    playerCount: new Set(regs.map((r) => r.player_id)).size,
    waitlisted: new Set(waiting.map((r) => r.player_id)).size,
  };
}

/** The tournament home has loaded its own data; it hands it over with its status actions. */
export type HomeHandle = { onAction: (a: ToolAction) => void; busy: boolean };

export type TournamentNav = {
  /** The stage the tournament is really in, worked out once here so the row and the page agree. Null until loaded. */
  nowStage: Stage | null;
  /** The stage the organizer picked to look at; null means the tournament's real one. */
  pickedStage: Stage | null;
  publishFacts: (f: TournamentFacts | "missing" | "failed") => void;
  setHome: (h: HomeHandle | null) => void;
};

const noop = () => {};
export const TournamentNavContext = createContext<TournamentNav>({
  nowStage: null,
  pickedStage: null,
  publishFacts: noop,
  setHome: noop,
});
export const useTournamentNav = () => useContext(TournamentNavContext);

/** Which tool a page is, from the part of its address after the tournament. */
export function toolForPath(rest: string): ToolId | undefined {
  const p = rest.replace(/^\/+|\/+$/g, "");
  if (p === "wizard/contacts" || p === "contacts") return "contacts";
  if (p === "wizard/coupons" || p === "coupons") return "coupons";
  if (p === "wizard/review") return "review-publish";
  if (p === "wizard" || p.startsWith("wizard/") || p === "edit") return "edit";
  const exact: Record<string, ToolId> = {
    "events/new": "new-event",
    "events/edit": "edit-events",
    "events/merge": "merge-events",
    "import-pb": "import-pb",
    attendees: "attendees",
    "registration-status": "registration-status",
    waitlist: "waitlist",
    "change-requests": "change-requests",
    donations: "donations",
    schedule: "schedule",
    checkin: "checkin",
    briefing: "briefing",
    courts: "courts",
    "offline-field": "offline",
    summary: "summary",
  };
  return exact[p];
}

// The picked stage is kept for this tab so a reload, or coming back from a
// player's page, shows the same buttons. Saved with the stage the tournament
// was in at the time: once that moves on, the pick no longer applies.
export type StagePick = { stage: Stage; at: Stage | null };
const keyFor = (path: string) => `tournament-stage:${path}`;
export function readStage(base: string): StagePick | null {
  try {
    const [stage, at] = (sessionStorage.getItem(keyFor(base)) ?? "").split("|");
    const picked = parseStage(stage);
    return picked && { stage: picked, at: parseStage(at ?? null) };
  } catch {
    return null;
  }
}
export function saveStage(base: string, p: StagePick | null) {
  try {
    if (p) sessionStorage.setItem(keyFor(base), `${p.stage}|${p.at ?? ""}`);
    else sessionStorage.removeItem(keyFor(base));
  } catch {
    // Storage blocked: the stage still holds until the page is reloaded.
  }
}
