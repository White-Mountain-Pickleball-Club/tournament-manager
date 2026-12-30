import type { Database } from "../types/supabase";

// Stage model for the tournament admin home (#1347, brief:
// docs/design/tournament-admin-stages.md). Pure logic — no React — so the
// default-stage rules and the tool list can be read (and tested) on their own.

type TournamentStatus = Database["public"]["Enums"]["tournament_status"];
type EventStatus = Database["public"]["Enums"]["event_status"];

export type Stage = "build" | "signups" | "setup" | "run" | "wrapup";

export const STAGES: readonly { key: Stage; label: string; desc: string }[] = [
  { key: "build", label: "Build", desc: "Details, events and publishing" },
  { key: "signups", label: "Sign-ups", desc: "Players, waitlist and coupons" },
  { key: "setup", label: "Set up", desc: "Times, courts and check-in" },
  { key: "run", label: "Run", desc: "Play the events" },
  { key: "wrapup", label: "Wrap up", desc: "Check results and say thanks" },
];

export function parseStage(v: string | null): Stage | null {
  return STAGES.some((s) => s.key === v) ? (v as Stage) : null;
}

const LIVE: EventStatus[] = ["active", "medal_round", "on_hold"];

const FINISHED: EventStatus[] = ["complete", "verified"];

/** What the tournament's own stage is worked out from. */
export type StageBasis = {
  status: TournamentStatus;
  starts_at: string | null;
  ends_at: string | null;
  registration_closes_at: string | null;
};

// Dates are stored as midnight of the organizer's day, so compare whole days.
const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Taking sign-ups: published, and its closing time (if any) has not come. */
export const registrationOpen = (t: StageBasis, now: Date = new Date()) =>
  t.status === "published" && !(t.registration_closes_at && new Date(t.registration_closes_at) <= now);

// Evaluated top to bottom, first match wins (brief section 2).
export function defaultStage(
  t: StageBasis,
  eventStatuses: EventStatus[],
  now: Date = new Date(),
): Stage {
  const { status } = t;
  if (status === "completed") return "wrapup";
  if (eventStatuses.some((s) => LIVE.includes(s))) return "run";
  // Registration closed and every event already wrapped: the page is about to
  // flip to completed, so land on Wrap up in the same load (no flash).
  if (
    status === "closed" &&
    eventStatuses.length > 0 &&
    eventStatuses.every((s) => FINISHED.includes(s))
  )
    return "wrapup";
  if (status !== "published" && status !== "closed") return "build"; // draft, cancelled
  const today = dayOf(now);
  const lastDay = t.ends_at ?? t.starts_at;
  if (lastDay && dayOf(new Date(lastDay)) < today) return "wrapup";
  if (!registrationOpen(t, now)) return "setup";
  if (t.starts_at && dayOf(new Date(t.starts_at)) <= today) return "setup";
  return "signups";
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
// One array. The stage row picks from it, and All tools renders all of it,
// so a button is never defined twice.

export type ToolContext = {
  base: string; // /admin/:org/tournaments/:slug
  publicPath: string; // /t/:org/:slug
  status: TournamentStatus;
  isOwnerOrAdmin: boolean;
  acceptsDonations: boolean;
  eventCount: number;
  /** Open change requests, shown beside the tool; unknown on other pages. */
  changeRequests?: number | null;
};

export type ToolId =
  | "share-links"
  | "continue-setup"
  | "review-publish"
  | "publish"
  | "reactivate"
  | "edit"
  | "new-event"
  | "edit-events"
  | "merge-events"
  | "import-pb"
  | "contacts"
  | "attendees"
  | "registration-status"
  | "waitlist"
  | "coupons"
  | "change-requests"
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
  /** The All tools group it is listed under. */
  group: Stage;
  /** Shown beside the label when present (Change requests). */
  count?: number | null;
  danger?: boolean;
};

const OWNER_ONLY: ToolId[] = ["continue-setup", "review-publish", "edit", "new-event", "edit-events", "merge-events", "courts"];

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

  add({ id: "continue-setup", label: "Continue setup", to: `${base}/wizard`, group: "build" }, status === "draft");
  add({ id: "review-publish", label: "Review & publish", to: `${base}/wizard/review`, group: "build" }, status === "draft");
  add({ id: "publish", label: "Publish", action: "publish", group: "build" }, status === "draft");
  add({ id: "reactivate", label: "Reactivate", action: "reactivate", group: "build" }, status === "cancelled");
  add({ id: "edit", label: "Edit details", to: `${base}/wizard`, group: "build" });
  add({ id: "new-event", label: "New event", to: `${base}/events/new`, group: "build" });
  add({ id: "edit-events", label: "Edit all events", to: `${base}/events/edit`, group: "build" }, c.eventCount > 0);
  add({ id: "merge-events", label: "Merge events", to: `${base}/events/merge`, group: "build" }, c.eventCount > 1);
  add({ id: "import-pb", label: "Import from PickleballBrackets", to: `${base}/import-pb`, group: "build" });
  add({ id: "contacts", label: "Tournament contacts", to: `${base}/wizard/contacts`, group: "build" });
  add({ id: "attendees", label: "Attendees", to: `${base}/attendees`, group: "signups" });
  add({ id: "registration-status", label: "Registration status", to: `${base}/registration-status`, group: "signups" });
  add({ id: "waitlist", label: "Waitlist", to: `${base}/waitlist`, group: "signups" });
  add({ id: "coupons", label: "Coupons", to: `${base}/wizard/coupons`, group: "signups" }, c.isOwnerOrAdmin);
  add({ id: "change-requests", label: "Change requests", to: `${base}/change-requests`, group: "signups", count: c.changeRequests }, true);
  add({ id: "donations", label: "Donations", to: `${base}/donations`, group: "signups" }, c.acceptsDonations);
  add({ id: "public-page", label: "Public page", group: "signups" }, isPublicStatus);
  add({ id: "share-links", label: "Share shortcuts", to: `${base}/share`, group: "signups" }, isPublicStatus);
  add({ id: "close-registration", label: "Close registration", action: "close", group: "signups" }, status === "published");
  add({ id: "schedule", label: "Schedule", to: `${base}/schedule`, group: "setup" });
  add({ id: "checkin", label: "Check-in", to: `${base}/checkin`, group: "setup" });
  add({ id: "briefing", label: "Player briefing", to: `${base}/briefing`, group: "setup" });
  add({ id: "reopen-registration", label: "Reopen registration", action: "reopen-registration", group: "setup" }, status === "closed");
  add({ id: "courts", label: "Court manager", to: `${base}/courts`, group: "run" });
  add({ id: "offline", label: "Offline field", to: `${base}/offline-field`, group: "run" });
  add({ id: "mark-complete", label: "Mark complete", action: "complete", group: "run" }, status === "closed");
  add({ id: "summary", label: "Summary report", to: `${base}/summary`, group: "wrapup" });
  add({ id: "reopen", label: "Reopen", action: "reopen", group: "wrapup" }, status === "completed");
  add(
    { id: "cancel", label: "Cancel tournament", action: "cancel", group: "build", danger: true },
    status === "draft" || status === "published" || status === "closed",
  );
  return tools;
}

// ── The row of buttons under the title ───────────────────────────────────
// The main tool first and up to two more, then All
// tools. This returns the middle three.

export type RowIcon =
  | "pin" | "plus" | "send" | "edit" | "redo" | "contacts" | "people" | "waitlist"
  | "coupon" | "schedule" | "check" | "briefing" | "courts" | "report" | "thanks";

export type RowItem = {
  toolId: ToolId;
  label: string;
  icon: RowIcon;
  /** Big number instead of an icon (the player count). */
  number?: number | null;
  disabledReason?: string;
};

export type StageRow = { main: RowItem; others: RowItem[] };

export type RowFacts = {
  hasVenue: boolean;
  eventCount: number;
  playerCount: number | null;
  waitlisted: number | null;
};

export function stageRow(stage: Stage, c: ToolContext, f: RowFacts, tools: Tool[]): StageRow {
  const has = (id: ToolId) => tools.some((t) => t.id === id);
  const item = (toolId: ToolId, label: string, icon: RowIcon, extra: Partial<RowItem> = {}): RowItem => ({ toolId, label, icon, ...extra });
  const keep = (list: RowItem[]) => list.filter((r) => has(r.toolId));

  let main: RowItem;
  let rest: RowItem[];
  if (!c.isOwnerOrAdmin) {
    // Staff have no building or court tools: land them on what they can do.
    const plain: Record<Stage, [ToolId, string, RowIcon]> = {
      build: ["attendees", "Attendees", "people"],
      signups: ["attendees", "Attendees", "people"],
      setup: ["schedule", "Schedule", "schedule"],
      run: ["checkin", "Check-in", "check"],
      wrapup: ["summary", "Summary", "report"],
    };
    const [id, label, icon] = plain[stage];
    main = item(id, label, icon, id === "attendees" ? { number: f.playerCount } : {});
  } else {
    main = MAIN_FOR[stage](c, f);
  }
  switch (stage) {
    case "build":
      rest = [
        main.toolId === "edit" ? item("new-event", "New event", "plus") : item("edit", "Edit details", "edit"),
        item("contacts", "Contacts", "contacts"),
      ];
      break;
    case "signups":
      rest = [item("waitlist", "Waitlist", "waitlist", { number: f.waitlisted }), item("coupons", "Coupons", "coupon")];
      break;
    case "setup":
      rest = [item("checkin", "Check-in", "check"), item("briefing", "Player briefing", "briefing")];
      break;
    case "run":
      rest = [item("checkin", "Check-in", "check"), item("schedule", "Schedule", "schedule")];
      break;
    case "wrapup":
      rest = [item("attendees", "Attendees", "people"), item("briefing", "Thank-you note", "thanks")];
      break;
  }
  const seen = new Set<ToolId>([main.toolId]);
  const others = keep(rest).filter((r) => (seen.has(r.toolId) ? false : (seen.add(r.toolId), true))).slice(0, 2);
  // Staff who cannot use the main tool get the first of the others instead.
  if (!has(main.toolId) && others.length) return { main: others[0], others: others.slice(1) };
  return { main, others };
}

const MAIN_FOR: Record<Stage, (c: ToolContext, f: RowFacts) => RowItem> = {
  build: (c, f) => {
    const m = (toolId: ToolId, label: string, icon: RowIcon): RowItem => ({ toolId, label, icon });
    if (c.status === "cancelled") return m("reactivate", "Reactivate", "redo");
    if (c.status !== "draft") return m("edit", "Edit details", "edit");
    if (!f.hasVenue) return m("edit", "Add venue", "pin");
    if (f.eventCount === 0) return m("new-event", "New event", "plus");
    return m("review-publish", "Review & publish", "send");
  },
  signups: (_c, f) => ({ toolId: "attendees", label: "Attendees", icon: "people", number: f.playerCount }),
  setup: () => ({ toolId: "schedule", label: "Schedule", icon: "schedule" }),
  run: () => ({ toolId: "courts", label: "Court manager", icon: "courts" }),
  wrapup: (c) => ({
    toolId: "summary",
    label: "Summary",
    icon: "report",
    ...(c.status === "draft" || c.status === "cancelled"
      ? { disabledReason: "Nothing to report until the tournament has been played." }
      : {}),
  }),
};

// All tools: five groups in stage order, empty ones left out; Cancel is
// returned apart so it can sit last, on its own.
export function groupedTools(tools: Tool[]): { stage: Stage; title: string; tools: Tool[] }[] {
  return STAGES.map((s) => ({
    stage: s.key,
    title: s.label,
    tools: tools.filter((t) => t.group === s.key && !t.danger),
  })).filter((g) => g.tools.length > 0);
}

export function dangerTools(tools: Tool[]): Tool[] {
  return tools.filter((t) => t.danger);
}

// ── The short status line under the row ──────────────────────────────────
// Worked out from the tournament's real status and events, so it can never
// contradict the buttons above it.

export type NoteFacts = {
  status: TournamentStatus;
  /** The stage the tournament is really in (defaultStage), not the one on screen. */
  nowStage: Stage;
  isOwnerOrAdmin: boolean;
  hasVenue: boolean;
  registrationOpen: boolean;
  eventStatuses: EventStatus[];
  /** Distinct courts held by live events. */
  liveCourts: number;
};

export type StageNote = { heading: string; text?: string; venueLink?: boolean };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// Build shows a checklist instead (see TournamentDetailPage); Sign-ups shows
// nothing. Returns null when the stage has no line.
export function stageNote(stage: Stage, f: NoteFacts): StageNote | null {
  if (f.status === "cancelled")
    return {
      heading: "This tournament is cancelled",
      text: f.isOwnerOrAdmin ? "Reactivate it to work on it again." : "An owner or admin can reactivate it to work on it again.",
    };
  const n = f.eventStatuses.length;
  const live = f.eventStatuses.filter((s) => LIVE.includes(s)).length;
  const toSetUp = f.eventStatuses.filter((s) => s === "draft" || s === "ready").length;
  const toCheck = f.eventStatuses.filter((s) => s === "complete").length;
  // Wrap up also comes from Mark complete or the last day passing, when events may be unfinished.
  const allFinished = n > 0 && f.eventStatuses.every((s) => FINISHED.includes(s));
  const over = f.status === "completed" ? "Marked complete" : "The last day has passed";
  const left = f.eventStatuses.filter((s) => !FINISHED.includes(s)).length;
  const unfinished = n === 0 ? "This tournament had no events." : `${plural(left, "event was", "events were")} never finished.`;
  switch (stage) {
    case "build":
    case "signups":
      return null;
    case "setup": {
      let heading = "Get ready to play";
      let text: string;
      if (f.nowStage === "run") {
        heading = "Play has started";
        text = toSetUp > 0 ? `${plural(toSetUp, "event is", "events are")} still to set up.` : "Every event is set up.";
      } else if (allFinished) {
        heading = "Every event is finished";
        text = "Nothing is left to set up.";
      } else if (f.nowStage === "wrapup") {
        heading = over;
        text = unfinished;
      } else if (f.status === "draft") text = "This tournament isn't published yet.";
      else if (n === 0) text = "There are no events yet.";
      else if (f.registrationOpen) text = "Registration is still open. Start with the times.";
      else text = "Start with the times.";
      return { heading, text, venueLink: !f.hasVenue };
    }
    case "run":
      if (live > 0)
        return {
          heading: "Playing now",
          text: `${plural(live, "event is", "events are")} live${f.liveCourts > 0 ? `, on ${plural(f.liveCourts, "court", "courts")}` : ""}.`,
        };
      if (allFinished) return { heading: "Every event is finished", text: "Check the results in Wrap up." };
      if (f.nowStage === "wrapup") return { heading: over, text: unfinished };
      return { heading: "Nothing is playing yet", text: "Live events show here once you start one." };
    case "wrapup":
      if (f.status === "draft") return { heading: "Not finished yet", text: "There is nothing to report until the tournament has been played." };
      if (toCheck > 0) return { heading: "Finish up", text: `${plural(toCheck, "event still needs", "events still need")} its results checked.`.replace("events still need its", "events still need their") };
      if (n > 0 && f.eventStatuses.every((s) => s === "verified")) return { heading: "Everything is checked" };
      if (f.nowStage === "wrapup" && !allFinished) return { heading: over, text: unfinished };
      return { heading: "Not finished yet", text: "Events move to Results to check as they finish." };
  }
}
