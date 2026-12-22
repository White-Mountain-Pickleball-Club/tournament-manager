import type { Database } from "../types/supabase";

// Which part of the job an organizer is on. Worked out from the tournament's
// own status, dates and events every time the page loads. It only decides what
// the tournament home SHOWS: it is never stored and never changes a status.
// Rule order and reasoning: docs/design/tournament-admin-stages.md.

type TournamentStatus = Database["public"]["Enums"]["tournament_status"];
type EventStatus = Database["public"]["Enums"]["event_status"];

export type TournamentStage = "build" | "signups" | "setup" | "run" | "wrapup";

export const TOURNAMENT_STAGES: readonly { key: TournamentStage; label: string }[] = [
  { key: "build", label: "Build" },
  { key: "signups", label: "Sign-ups" },
  { key: "setup", label: "Set up" },
  { key: "run", label: "Run" },
  { key: "wrapup", label: "Wrap up" },
];

export function parseStage(value: string | null): TournamentStage | null {
  return TOURNAMENT_STAGES.find((s) => s.key === value)?.key ?? null;
}

/** On court or paused: the event is under way. */
export function isLiveEvent(status: EventStatus): boolean {
  return status === "active" || status === "medal_round" || status === "on_hold";
}

export function isFinishedEvent(status: EventStatus): boolean {
  return status === "complete" || status === "verified";
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function currentStage(
  t: {
    status: TournamentStatus;
    starts_at: string | null;
    ends_at: string | null;
    registration_opens_at: string | null;
    registration_closes_at: string | null;
  },
  eventStatuses: readonly EventStatus[],
  now: Date,
): TournamentStage {
  if (t.status === "cancelled" || t.status === "completed") return "wrapup";
  if (eventStatuses.some(isLiveEvent)) return "run";
  if (eventStatuses.length > 0 && eventStatuses.every(isFinishedEvent)) return "wrapup";
  if (t.status === "draft") return "build";

  // Whole days: play at 8am and 6pm on the last day are both "during".
  const today = startOfDay(now);
  const start = t.starts_at ? startOfDay(new Date(t.starts_at)) : null;
  const end = t.ends_at ? startOfDay(new Date(t.ends_at)) : start;
  if (start !== null && end !== null && today >= start && today <= end) return "run";
  if (end !== null && today > end) return "wrapup";

  const past = (iso: string | null) => !!iso && new Date(iso).getTime() <= now.getTime();
  if (t.status === "closed" || past(t.registration_closes_at)) return "setup";
  if (eventStatuses.length === 0) return "build";
  if (t.registration_opens_at && !past(t.registration_opens_at)) return "build";
  return "signups";
}
