import type { Database } from "../types/supabase";
import type { TournamentStage } from "./tournamentStage";

// The one list of tournament tools. The stage rows on the tournament home and
// the Tools menu both read it, so a tool can't be in one and missing from the
// other. Add a tool here, never in a page.

export type TournamentToolKey =
  | "wizard" | "newEvent" | "editEvents" | "contacts" | "coupons"
  | "attendees" | "waitlist" | "changeRequests" | "importPb" | "donations"
  | "schedule" | "briefing" | "mergeEvents" | "offlineField"
  | "checkin" | "courts" | "summary";

export type TournamentTool = {
  key: TournamentToolKey;
  /** The stage it is filed under in the Tools menu. */
  stage: TournamentStage;
  label: string;
  description: string;
  to: string;
};

export type ToolContext = {
  orgSlug: string;
  tournament: {
    slug: string;
    status: Database["public"]["Enums"]["tournament_status"];
    accepts_donations: boolean;
  };
  role: Database["public"]["Enums"]["org_role"] | null;
  eventCount: number;
};

/** Every tool this person can use on this tournament, in menu order. */
export function tournamentTools(ctx: ToolContext): TournamentTool[] {
  const base = `/admin/${ctx.orgSlug}/tournaments/${ctx.tournament.slug}`;
  const isAdmin = ctx.role === "owner" || ctx.role === "admin";
  const all: (TournamentTool | false)[] = [
    isAdmin && { key: "wizard", stage: "build", label: "Tournament setup", description: "Dates, venue, prices, policies and page text", to: `${base}/wizard` },
    isAdmin && { key: "newEvent", stage: "build", label: "New event", description: "Add one bracket", to: `${base}/events/new` },
    isAdmin && ctx.eventCount > 0 && { key: "editEvents", stage: "build", label: "Edit all events", description: "Names, limits, fees and start times in one table", to: `${base}/events/edit` },
    { key: "contacts", stage: "build", label: "Tournament contacts", description: "Who players can reach with questions", to: `${base}/contacts` },
    isAdmin && { key: "coupons", stage: "build", label: "Coupons", description: "Discount codes for checkout", to: `${base}/coupons` },
    { key: "attendees", stage: "signups", label: "Attendees", description: "Players, partners and payments", to: `${base}/attendees` },
    { key: "waitlist", stage: "signups", label: "Waitlist", description: "Offer an open spot to the next player", to: `${base}/waitlist` },
    { key: "changeRequests", stage: "signups", label: "Change requests", description: "Players asking to switch bracket or partner", to: `${base}/change-requests` },
    ctx.tournament.accepts_donations && { key: "donations", stage: "signups", label: "Donations", description: "What has been given so far", to: `${base}/donations` },
    { key: "importPb", stage: "signups", label: "Import from PickleballBrackets", description: "Bring in players who signed up there", to: `${base}/import-pb` },
    { key: "schedule", stage: "setup", label: "Schedule", description: "Start times and courts for every event", to: `${base}/schedule` },
    { key: "briefing", stage: "setup", label: "Player briefing", description: "Email players their start times and what to bring", to: `${base}/briefing` },
    isAdmin && ctx.eventCount > 1 && { key: "mergeEvents", stage: "setup", label: "Merge events", description: "Combine two brackets that came up short", to: `${base}/events/merge` },
    { key: "offlineField", stage: "setup", label: "Offline field", description: "Take the teams to a venue with no internet", to: `${base}/offline-field` },
    { key: "checkin", stage: "run", label: "Check-in", description: "Mark players as they arrive", to: `${base}/checkin` },
    isAdmin && { key: "courts", stage: "run", label: "Court manager", description: "Send matches to courts and enter scores", to: `${base}/courts` },
    { key: "summary", stage: "wrapup", label: "Summary report", description: "Winners and numbers to print or email", to: `${base}/summary` },
  ];
  return all.filter((t): t is TournamentTool => t !== false);
}

/** Rows under the main button on the tournament home, stage by stage. */
export const STAGE_TOOL_ROWS: Record<TournamentStage, readonly TournamentToolKey[]> = {
  build: ["editEvents", "contacts", "coupons"],
  signups: ["waitlist", "changeRequests", "donations", "importPb"],
  setup: ["attendees", "briefing", "mergeEvents", "offlineField"],
  run: ["checkin", "courts", "attendees"],
  wrapup: ["attendees"],
};
