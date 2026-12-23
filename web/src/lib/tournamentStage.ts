import type { Database } from "../types/supabase";

// Stage model for the tournament admin home (#1347, brief:
// docs/design/tournament-admin-stages.md). Pure logic — no React — so the
// default-stage rules and the tool list can be read (and tested) on their own.

type TournamentStatus = Database["public"]["Enums"]["tournament_status"];
type EventStatus = Database["public"]["Enums"]["event_status"];

export type Stage = "build" | "signups" | "setup" | "run" | "wrapup";

export const STAGES: readonly { key: Stage; label: string }[] = [
  { key: "build", label: "Build" },
  { key: "signups", label: "Sign-ups" },
  { key: "setup", label: "Set up" },
  { key: "run", label: "Run" },
  { key: "wrapup", label: "Wrap up" },
];

export function parseStage(v: string | null): Stage | null {
  return STAGES.some((s) => s.key === v) ? (v as Stage) : null;
}

const LIVE: EventStatus[] = ["active", "medal_round", "on_hold"];

// Evaluated top to bottom, first match wins (brief section 2).
export function defaultStage(
  status: TournamentStatus,
  eventStatuses: EventStatus[],
): Stage {
  if (status === "completed") return "wrapup";
  if (eventStatuses.some((s) => LIVE.includes(s))) return "run";
  // Registration closed and every event already wrapped: the page is about to
  // flip to completed, so land on Wrap up in the same load (no flash).
  if (
    status === "closed" &&
    eventStatuses.length > 0 &&
    eventStatuses.every((s) => s === "complete" || s === "verified")
  )
    return "wrapup";
  if (status === "closed") return "setup";
  if (status === "published") return "signups";
  return "build"; // draft, cancelled
}

// Order events for a stage: Run shows live play first; Wrap up shows events
// still waiting on Verify first. Stable within a group.
const RUN_RANK: Record<EventStatus, number> = {
  active: 0,
  medal_round: 0,
  on_hold: 1,
  ready: 2,
  draft: 2,
  complete: 3,
  verified: 3,
};
const WRAP_RANK: Record<EventStatus, number> = {
  complete: 0,
  active: 1,
  medal_round: 1,
  on_hold: 1,
  ready: 1,
  draft: 1,
  verified: 2,
};
export function eventStageRank(stage: Stage, status: EventStatus): number {
  if (stage === "run") return RUN_RANK[status];
  if (stage === "wrapup") return WRAP_RANK[status];
  return 0;
}

// ── Tool list ────────────────────────────────────────────────────────────
// One array. Each stage filters it, and All tools renders all of it, so a
// button is never defined twice.

export type ToolContext = {
  base: string; // /admin/:org/tournaments/:slug
  publicPath: string; // /t/:org/:slug
  status: TournamentStatus;
  isOwnerOrAdmin: boolean;
  acceptsDonations: boolean;
  eventCount: number;
};

export type ToolId =
  | "continue-setup"
  | "review-publish"
  | "publish"
  | "reactivate"
  | "edit"
  | "new-event"
  | "edit-events"
  | "import-pb"
  | "contacts"
  | "attendees"
  | "waitlist"
  | "coupons"
  | "donations"
  | "public-page"
  | "close-registration"
  | "reopen-registration"
  | "schedule"
  | "checkin"
  | "briefing"
  | "courts"
  | "offline"
  | "mark-complete"
  | "summary"
  | "reopen"
  | "cancel";

export type Tool = {
  id: ToolId;
  label: string;
  /** Route to open. Absent for in-page actions and the public-page pair. */
  to?: string;
  /** Tournament-status change this button performs (confirmed where it was). */
  action?: "publish" | "close" | "reopen-registration" | "complete" | "reopen" | "reactivate" | "cancel";
  /** Where it appears as a short-list tool; All tools lists every tool. */
  stages: Stage[];
  danger?: boolean;
};

const OWNER_ONLY: ToolId[] = ["continue-setup", "review-publish", "edit", "new-event", "edit-events", "courts"];

export function allTools(c: ToolContext): Tool[] {
  const { base, status } = c;
  const tools: Tool[] = [];
  // The database lets only owners and admins change a tournament, its events
  // and its courts, so staff are not offered the tools that do (#1378).
  const staff = !c.isOwnerOrAdmin;
  const add = (t: Tool, show = true) => {
    if (show && !(staff && (t.action || OWNER_ONLY.includes(t.id)))) tools.push(t);
  };
  const isPublicStatus =
    status === "published" || status === "closed" || status === "completed";

  add({ id: "continue-setup", label: "Continue setup", to: `${base}/wizard`, stages: ["build"] }, status === "draft");
  add({ id: "review-publish", label: "Review & publish", to: `${base}/wizard/review`, stages: ["build"] }, status === "draft");
  add({ id: "publish", label: "Publish", action: "publish", stages: [] }, status === "draft");
  add({ id: "reactivate", label: "Reactivate", action: "reactivate", stages: ["build"] }, status === "cancelled");
  add({ id: "edit", label: "Edit details", to: `${base}/wizard`, stages: ["build"] });
  add({ id: "new-event", label: "+ New event", to: `${base}/events/new`, stages: ["build"] });
  add({ id: "edit-events", label: "Edit all events", to: `${base}/events/edit`, stages: ["build"] }, c.eventCount > 0);
  add({ id: "import-pb", label: "Import from PickleballBrackets", to: `${base}/import-pb`, stages: ["build"] });
  add({ id: "contacts", label: "Tournament contacts", to: `${base}/wizard/contacts`, stages: ["build"] });
  add({ id: "attendees", label: "Attendees", to: `${base}/attendees`, stages: ["signups", "wrapup"] });
  add({ id: "waitlist", label: "Waitlist", to: `${base}/waitlist`, stages: ["signups"] });
  add({ id: "coupons", label: "Coupons", to: `${base}/wizard/coupons`, stages: ["signups"] }, c.isOwnerOrAdmin);
  add({ id: "donations", label: "Donations", to: `${base}/donations`, stages: ["signups", "wrapup"] }, c.acceptsDonations);
  add({ id: "public-page", label: "Public page", stages: ["signups", "run", "wrapup"] }, isPublicStatus);
  add({ id: "close-registration", label: "Close registration", action: "close", stages: ["signups"] }, status === "published");
  add({ id: "reopen-registration", label: "Reopen registration", action: "reopen-registration", stages: ["setup"] }, status === "closed");
  add({ id: "schedule", label: "Schedule", to: `${base}/schedule`, stages: ["setup", "run"] });
  add({ id: "checkin", label: "Check-in", to: `${base}/checkin`, stages: ["setup", "run"] });
  add({ id: "briefing", label: "Player briefing", to: `${base}/briefing`, stages: ["setup", "wrapup"] });
  add({ id: "courts", label: "Court manager", to: `${base}/courts`, stages: ["setup", "run"] });
  add({ id: "offline", label: "Offline field", to: `${base}/offline-field`, stages: ["setup", "run"] });
  add({ id: "mark-complete", label: "Mark complete", action: "complete", stages: ["setup", "run"] }, status === "closed");
  add({ id: "summary", label: "Summary report", to: `${base}/summary`, stages: ["wrapup"] });
  add({ id: "reopen", label: "Reopen", action: "reopen", stages: ["wrapup"] }, status === "completed");
  add(
    { id: "cancel", label: "Cancel tournament", action: "cancel", stages: [], danger: true },
    status === "draft" || status === "published" || status === "closed",
  );
  return tools;
}

// The one filled button for a stage, and (when it cannot work) why.
export type StageFocus = { id: ToolId; disabledReason?: string };

export function stageFocus(
  stage: Stage,
  c: ToolContext,
  readyToPublish: boolean,
): StageFocus {
  if (!c.isOwnerOrAdmin) {
    // Staff have no building or court tools: land them on what they can do.
    return { id: stage === "build" || stage === "signups" ? "attendees" : stage === "wrapup" ? "summary" : stage === "setup" ? "schedule" : "checkin" };
  }
  switch (stage) {
    case "build":
      if (c.status === "cancelled") return { id: "reactivate" };
      if (c.status !== "draft")
        return { id: "edit" };
      return { id: readyToPublish ? "review-publish" : "continue-setup" };
    case "signups":
      return { id: "attendees" };
    case "setup":
      return { id: "schedule" };
    case "run":
      return { id: "courts" };
    case "wrapup":
      return c.status === "draft" || c.status === "cancelled"
        ? { id: "summary", disabledReason: "Nothing to report until the tournament has been played." }
        : { id: "summary" };
  }
}

// Order the short list a person would work through; the filled tool is
// pulled out by the caller. Max 5 secondary tools.
const SHORT_LIST_ORDER: Record<Stage, ToolId[]> = {
  build: ["edit", "new-event", "edit-events", "import-pb", "contacts"],
  signups: ["waitlist", "coupons", "donations", "public-page", "close-registration"],
  setup: ["checkin", "briefing", "courts", "offline", "reopen-registration", "mark-complete"],
  run: ["checkin", "schedule", "offline", "public-page", "mark-complete"],
  wrapup: ["attendees", "briefing", "donations", "public-page", "reopen"],
};

export function stageTools(stage: Stage, tools: Tool[], filled: ToolId): Tool[] {
  const byId = new Map(tools.map((t) => [t.id, t]));
  return SHORT_LIST_ORDER[stage]
    .filter((id) => id !== filled)
    .map((id) => byId.get(id))
    .filter((t): t is Tool => !!t);
}

// Tools in All tools are grouped by stage; Danger last.
export function groupedTools(tools: Tool[]): { title: string; tools: Tool[] }[] {
  const placed = new Set<ToolId>();
  const groups: { title: string; tools: Tool[] }[] = [];
  for (const s of STAGES) {
    const list = tools.filter((t) => t.stages.includes(s.key) && !placed.has(t.id));
    list.forEach((t) => placed.add(t.id));
    if (list.length) groups.push({ title: s.label, tools: list });
  }
  const rest = tools.filter((t) => !placed.has(t.id) && !t.danger);
  if (rest.length) groups.splice(1, 0, { title: "Publishing", tools: rest });
  const danger = tools.filter((t) => t.danger);
  if (danger.length) groups.push({ title: "Danger", tools: danger });
  return groups;
}
