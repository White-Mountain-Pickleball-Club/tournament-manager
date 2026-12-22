import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight } from "lucide-react";
import { supabase } from "../../supabase";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { ActionError, ErrorBox } from "../../components/ActionError";
import { ConfirmModal } from "../../components/ConfirmModal";
import { PublicPageLink } from "../../components/PublicPageLink";
import { SectionTabs } from "../../components/SectionTabs";
import { TournamentToolsMenu } from "../../components/TournamentToolsMenu";
import {
  TOURNAMENT_STAGES,
  currentStage,
  isFinishedEvent,
  isLiveEvent,
  parseStage,
  type TournamentStage,
} from "../../lib/tournamentStage";
import {
  STAGE_TOOL_ROWS,
  tournamentTools,
  type TournamentTool,
  type TournamentToolKey,
} from "../../lib/tournamentTools";
import { eligibilityChips } from "../../lib/eligibility";
import { estimateEvent } from "../../lib/estimator";
import { teamCountFor, SPOT_HOLDING_STATUSES } from "../../lib/registrationStatus";
import {
  eventCheckInGate,
  type CheckInGate,
  type CheckInReg,
  type CheckInPlayerLite,
} from "../../lib/checkin";
import {
  compactTierPriceLabel,
  type PricingTier,
} from "../../lib/pricingTiers";
import type { Database } from "../../types/supabase";
import {
  ink,
  inkSoft,
  inkMuted,
  bg,
  cream,
  rule,
  ruleSoft,
  creamDeep,
  courtBlue,
  bodyFontStack,
  headingFontStack,
  displayFontStack,
  monoFontStack,
  dangerBg,
  dangerFg,
  successBg,
  successFg,
  warnBg,
  warnFg,
  infoBg,
  infoFg,
  breadcrumbLinkStyle,
  ctaPrimaryStyle,
  ctaSecondaryStyle,
  inlineActionStyle,
  panelMutedStyle,
} from "../../lib/publicTheme";
import { useResults } from "../../hooks/useResults";
import { refusal } from "../../lib/refused";
import { useMovedOn } from "../../hooks/useMovedOn";
import { useReturnPlace } from "../../hooks/useReturnPlace";
import { PlayerLink } from "../../components/PlayerLink";

// Court count + venue details now live on the selected venue
// (locations), joined in on the tournament fetch below.
type Tournament = Database["public"]["Tables"]["tournaments"]["Row"] & {
  locations: { name: string; address: string | null; court_count: number | null } | null;
};
type Event = Database["public"]["Tables"]["events"]["Row"];
type EventStatus = Database["public"]["Enums"]["event_status"];
type TournamentStatus = Database["public"]["Enums"]["tournament_status"];
type EventCourt = Database["public"]["Tables"]["event_courts"]["Row"];

type EventSummary = {
  event: Event;
  teamCount: number;
  courtNumbers: number[];
};

// The status heading and up to three lines saying what the status means.
const STATUS_RESULT_HEIGHT = 140;
const changedElement = (what: string) =>
  what === "status"
    ? (document.getElementById("cancelled-panel") ?? document.getElementById("tournament-status"))
    : document.getElementById(`event-${what}`);

const requester = (wd: PendingWithdrawal) =>
  [wd.playerFirstName, wd.playerLastName].filter(Boolean).join(" ") || "this player";
const eventStatusWords = (from: EventStatus | undefined, to: EventStatus) => {
  if (to === "active") return from === "on_hold" ? "resumed" : from === "complete" ? "reopened" : "started";
  if (to === "complete") return from === "verified" ? "is no longer verified" : "marked complete";
  if (to === "on_hold") return "paused";
  return to === "verified" ? "verified" : "updated";
};
const tournamentStatusWords = (from: TournamentStatus, to: TournamentStatus, deadlinePassed: boolean) => {
  if (to === "published" && deadlinePassed) return "Tournament published, with registration closed.";
  if (to === "published") return from === "closed" ? "Registration reopened." : "Tournament published.";
  if (to === "closed") return from === "completed" ? "Tournament reopened." : "Registration closed.";
  if (to === "completed") return "Tournament marked complete.";
  return "Tournament reactivated as a draft.";
};
const onScreen = (what: string) => {
  const box = changedElement(what)?.getBoundingClientRect();
  return !!box && box.top < window.innerHeight - 60 && box.bottom > 60;
};
type Failure = { message: string; quiet: boolean };

type CancelResult = {
  players_refunded: number;
  registrations_refunded: number;
  total_refunded_cents: number;
  emailed: number;
  failures: Array<{ event_registration_id: string; error: string }>;
};

type PendingWithdrawal = {
  id: string;
  playerId: string;
  playerFirstName: string | null;
  playerLastName: string | null;
  eventName: string;
  eventFeeCents: number;
  entitledRefundCents: number | null;
  withdrawalRequestedAt: string;
  withdrawalReason: string | null;
  daysToStart: number | null;
  requestedDaysAgo: number;
};

// Tournament homepage: stats + events list with per-event status,
// court allocation, and start/complete actions. The court manager
// link sits at the top because it's tournament-wide — a single
// dispatcher across all active events.
export default function TournamentDetailPage() {
  const { org, role } = useCurrentOrg();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const [t, setT] = useState<Tournament | null>(null);
  const [tiers, setTiers] = useState<PricingTier[]>([]);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [eventCourts, setEventCourts] = useState<EventCourt[]>([]);
  const [totalPlayers, setTotalPlayers] = useState<number | null>(null);
  const [waitlisted, setWaitlisted] = useState<number>(0);
  const [openChangeRequestCount, setOpenChangeRequestCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  useReturnPlace(!loading);
  const [error, setError] = useState<string | null>(null);
  // Failed actions, each shown next to what was pressed: by event id, "status",
  // "cancel" or "refunds". Load failures use `error`.
  const [failures, setFailures] = useState<Record<string, Failure>>({});
  // Something saved but the refresh after it failed. Kept apart from `failures`
  // so it can never replace one. `where` is as above, "top", or "end" when the
  // organizer has already moved on.
  const [staleAt, setStaleAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const mark = useMovedOn();
  // After a status change the page can switch stage or reorder its cards, so
  // keep hold of what changed: "status", or an event id. With `top`, put it back
  // at that height on screen; without, bring it into view.
  const { say, notices } = useResults();
  const [reveal, setReveal] = useState<{ what: string; top?: number } | null>(null);
  useEffect(() => {
    if (!reveal) return;
    const el = changedElement(reveal.what);
    if (!el) return;
    if (reveal.top !== undefined) {
      // The status says its result under its heading, so let that much show.
      const hidden = reveal.what === "status" ? Math.max(0, reveal.top + STATUS_RESULT_HEIGHT - window.innerHeight) : 0;
      window.scrollBy(0, el.getBoundingClientRect().top - reveal.top + hidden);
      return;
    }
    el.scrollIntoView({ block: "nearest" });
    el.focus({ preventScroll: true });
  }, [reveal]);
  const [showAllRefunds, setShowAllRefunds] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [pendingDeleteEvent, setPendingDeleteEvent] = useState<EventSummary | null>(null);
  const [deletingEvent, setDeletingEvent] = useState(false);
  // Set when "Start event" is blocked because not everyone is checked in —
  // holds the event + missing players for the override confirm.
  const [startGate, setStartGate] = useState<
    { eventId: string; eventName: string; gate: CheckInGate } | null
  >(null);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelResult, setCancelResult] = useState<CancelResult | null>(null);
  const [retryBusy, setRetryBusy] = useState(false);
  const [pendingWithdrawals, setPendingWithdrawals] = useState<PendingWithdrawal[]>([]);
  const [approvingWithdrawal, setApprovingWithdrawal] = useState<PendingWithdrawal | null>(null);
  const [approveAmountStr, setApproveAmountStr] = useState("");
  const [approveBusy, setApproveBusy] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [denyingWithdrawal, setDenyingWithdrawal] = useState<PendingWithdrawal | null>(null);
  const [denyBusy, setDenyBusy] = useState(false);

  // Only the newest reload may change the page; a slow older one would put back
  // what a later save has already changed.
  const newestReload = useRef(0);
  // `beforeApply` runs just before the new data is shown.
  const reload = useCallback(async (beforeApply?: () => void): Promise<"fresh" | "failed" | "outdated"> => {
    if (!org || !tournamentSlug) return "failed";
    const turn = ++newestReload.current;
    const outdated = () => turn !== newestReload.current;
    // Don't flip loading=true on subsequent reloads — that flashes the
    // "Loading…" skeleton on every mutation. The initial useState(true)
    // covers the first paint; after that we update in place.
    setError(null);

    const { data: tData, error: tErr } = await supabase
      .from("tournaments")
      .select("*, locations(name, address, court_count)")
      .eq("organization_id", org.id)
      .eq("slug", tournamentSlug)
      .is("deleted_at", null)
      .maybeSingle();
    if (outdated()) return "outdated";
    if (tErr) {
      setError(tErr.message);
      setLoading(false);
      return "failed";
    }
    if (!tData) {
      setError("Tournament not found.");
      setLoading(false);
      return "failed";
    }

    // Events + their registrations + court allocations + pricing
    // tiers + open change request count + pending refund requests, in parallel.
    const [evRes, regsRes, courtsRes, tiersRes, openCrRes, withdrawRes] = await Promise.all([
      supabase
        .from("events")
        .select("*")
        .eq("tournament_id", tData.id)
        .is("deleted_at", null)
        .order("created_at", { ascending: true }),
      supabase
        .from("event_registrations")
        .select("event_id, player_id, status, partner_status, events!inner(tournament_id)")
        .eq("events.tournament_id", tData.id)
        .is("deleted_at", null),
      supabase
        .from("event_courts")
        .select("*, events!inner(tournament_id)")
        .eq("events.tournament_id", tData.id),
      supabase
        .from("tournament_pricing_tiers")
        .select("*")
        .eq("tournament_id", tData.id)
        .order("sort_order", { ascending: true }),
      supabase
        .from("tournament_change_requests")
        .select("id", { count: "exact", head: true })
        .eq("tournament_id", tData.id)
        .eq("status", "open"),
      supabase
        .from("event_registrations")
        .select(
          "id, player_id, withdrawal_requested_at, withdrawal_reason, entitled_refund_cents, players!event_registrations_player_id_fkey(first_name, last_name), events!inner(name, event_fee_cents, tournament_id)",
        )
        .eq("events.tournament_id", tData.id)
        .not("withdrawal_requested_at", "is", null)
        .is("withdrawal_decided_at", null)
        .is("deleted_at", null)
        .in("status", ["paid", "withdrawn"])
        .order("withdrawal_requested_at", { ascending: true }),
    ]);

    if (outdated()) return "outdated";
    // Check every reply before using any, so a part that didn't arrive can't
    // read as empty: no refund requests, no entry fee.
    const missing = [evRes, regsRes, courtsRes, tiersRes, openCrRes, withdrawRes].find((res) => res.error);
    if (missing?.error) {
      setError(missing.error.message);
      setLoading(false);
      return "failed";
    }
    setTiers(tiersRes.data ?? []);
    setOpenChangeRequestCount(openCrRes.count ?? 0);

    type WithdrawRow = {
      id: string;
      player_id: string;
      withdrawal_requested_at: string;
      withdrawal_reason: string | null;
      entitled_refund_cents: number | null;
      players: { first_name: string | null; last_name: string | null } | null;
      events: { name: string; event_fee_cents: number };
    };
    const wdRows = (withdrawRes.data ?? []) as unknown as WithdrawRow[];
    const fetchTime = new Date();
    const tournamentStart = tData.starts_at ? new Date(tData.starts_at) : null;
    setPendingWithdrawals(
      wdRows.map((row) => {
        const requestedAt = new Date(row.withdrawal_requested_at);
        return {
          id: row.id,
          playerId: row.player_id,
          playerFirstName: row.players?.first_name ?? null,
          playerLastName: row.players?.last_name ?? null,
          eventName: row.events.name,
          eventFeeCents: row.events.event_fee_cents,
          entitledRefundCents: row.entitled_refund_cents,
          withdrawalRequestedAt: row.withdrawal_requested_at,
          withdrawalReason: row.withdrawal_reason,
          daysToStart: tournamentStart
            ? Math.max(
                0,
                Math.ceil(
                  (tournamentStart.getTime() - fetchTime.getTime()) / 86_400_000,
                ),
              )
            : null,
          requestedDaysAgo: Math.floor(
            (fetchTime.getTime() - requestedAt.getTime()) / 86_400_000,
          ),
        };
      }),
    );

    const evs = evRes.data ?? [];
    const regs = regsRes.data ?? [];
    const courts = (courtsRes.data ?? []) as unknown as EventCourt[];
    setEventCourts(courts);

    // Auto-transition tournament status. Two rules, both
    // page-load-evaluated (no cron required):
    //   * `published` → `closed` once registration_closes_at is in
    //     the past. Stops new sign-ups without an organizer click.
    //   * `published`/`closed` → `completed` once every non-cancelled
    //     event has reached `complete` or `verified`. The whole
    //     tournament has wrapped at that point.
    // If we transition we keep the local copy in sync so the rest
    // of this reload renders the new state without a second fetch.
    let liveTournament = tData;
    {
      const next = inferTournamentStatus(tData, evs);
      if (next && next !== tData.status) {
        const refused = refusal(
          await supabase.from("tournaments").update({ status: next }).eq("id", tData.id).select("id"),
        );
        if (!refused) liveTournament = { ...tData, status: next };
      }
    }
    if (outdated()) return "outdated";
    beforeApply?.();
    setT(liveTournament);

    // Player count: distinct player_id across all event_registrations
    // for this tournament.
    setTotalPlayers(new Set(regs.map((r) => r.player_id)).size);
    setWaitlisted(
      new Set(
        regs
          .filter((r) => r.status === "waitlisted" || r.status === "waitlisted_pending_payment")
          .map((r) => r.player_id),
      ).size,
    );

    const regsByEvent = new Map<string, typeof regs>();
    for (const r of regs) {
      const list = regsByEvent.get(r.event_id) ?? [];
      list.push(r);
      regsByEvent.set(r.event_id, list);
    }
    const courtsByEvent = new Map<string, number[]>();
    for (const c of courts) {
      const arr = courtsByEvent.get(c.event_id) ?? [];
      arr.push(c.court_number);
      courtsByEvent.set(c.event_id, arr);
    }

    const summaries: EventSummary[] = evs.map((event) => {
      // Teams that hold a spot (same count as the roster + Schedule page).
      const teamCount = teamCountFor(event.format, regsByEvent.get(event.id) ?? []);
      const courtNumbers = (courtsByEvent.get(event.id) ?? []).sort(
        (a, b) => a - b,
      );
      return { event, teamCount, courtNumbers };
    });
    setEvents(summaries);
    setLoading(false);
    return "fresh";
  }, [org, tournamentSlug]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Map court number → event_id of any ACTIVE event holding it. Used to
  // disable claiming a court that's already claimed by a different
  // active event.
  const activeOwnerByCourt = useMemo(() => {
    const m = new Map<number, string>();
    const eventById = new Map(events.map((s) => [s.event.id, s.event]));
    // An event holds its court while running OR paused — don't let a
    // sibling event claim a paused event's court.
    const ownsCourt = (s: EventStatus) =>
      s === "active" || s === "medal_round" || s === "on_hold";
    for (const ec of eventCourts) {
      const ev = eventById.get(ec.event_id);
      if (ev && ownsCourt(ev.status)) m.set(ec.court_number, ec.event_id);
    }
    return m;
  }, [eventCourts, events]);

  const fail = (where: string, message: string, quiet: boolean) =>
    setFailures((prev) => ({ ...prev, [where]: { message, quiet } }));
  // Only its own: another event's reason may not have been read yet.
  const clearFailure = (where: string) =>
    setFailures((prev) => Object.fromEntries(Object.entries(prev).filter(([at]) => at !== where)));
  const eventName = (id: string) => events.find((s) => s.event.id === id)?.event.name ?? "this event";
  const release = (action: string) => setBusyAction((prev) => (prev === action ? null : prev));
  // Call just before the page changes. Untouched since the action: bring what
  // changed into view. Otherwise go by what is on screen: if it still is, it
  // stays at the same height; if the organizer has left it, the page stays and
  // `message` says the result at the foot of the screen.
  const follow = (what: string, movedOn: () => boolean, message?: string) => {
    if (!movedOn()) {
      setReveal({ what });
      return;
    }
    if (onScreen(what)) setReveal({ what, top: changedElement(what)?.getBoundingClientRect().top });
    else if (message) say(message, () => changedElement(what));
  };
  const show = (what: string, movedOn: () => boolean) => {
    if (!movedOn()) setReveal({ what });
  };

  // The save went through: show it at once, then refresh. If only the refresh
  // fails, say so where it was pressed. `what` is the thing to follow, if the
  // page can move it.
  const refreshAfterSave = async (
    where: string,
    movedOn: () => boolean,
    applyLocally: () => void,
    what?: string,
    message?: string,
  ) => {
    if (what) follow(what, movedOn, message);
    applyLocally();
    const outcome = await reload(() => {
      if (what) follow(what, movedOn);
    });
    if (outcome === "fresh") setStaleAt(null);
    if (outcome === "failed") {
      setStaleAt(movedOn() ? "end" : where);
      if (what) show(what, movedOn);
    }
  };

  const retryRefresh = async () => {
    setRefreshing(true);
    if ((await reload()) === "fresh") setStaleAt(null);
    setRefreshing(false);
  };
  const staleNotice = (
    <ActionError
      message="Saved, but this page couldn't refresh."
      onRetry={retryRefresh}
      retrying={refreshing}
      quiet={staleAt === "end"}
    />
  );

  // Perform the status write. Kept separate from the gate so the override
  // confirm can call it directly.
  const applyEventStatus = async (eventId: string, status: EventStatus) => {
    const movedOn = mark();
    const before = events.find((s) => s.event.id === eventId)?.event.status;
    const action = `status:${eventId}:${status}`;
    clearFailure(eventId);
    setBusyAction(action);
    const updErr = refusal(await supabase.from("events").update({ status }).eq("id", eventId).select("id"));
    release(action);
    if (updErr) {
      fail(eventId, `Couldn't change ${eventName(eventId)}. ${updErr.message}`, movedOn());
      show(eventId, movedOn);
      return;
    }
    await refreshAfterSave(
      eventId,
      movedOn,
      () => setEvents((prev) => prev.map((s) => (s.event.id === eventId ? { ...s, event: { ...s.event, status } } : s))),
      eventId,
      `${eventName(eventId)} ${eventStatusWords(before, status)}.`,
    );
  };

  // Fetch this event's spot-holding registrations and compute the check-in
  // gate. Used only on the Start path, so it's a targeted read rather than
  // widening the page's main query.
  const fetchEventCheckInGate = async (
    eventId: string,
  ): Promise<CheckInGate | null> => {
    // "*" so the lagging-typed checked_in_at column comes back at runtime.
    const { data, error: gErr } = await supabase
      .from("event_registrations")
      .select("*, players!event_registrations_player_id_fkey(id, first_name, last_name, email, phone)")
      .eq("event_id", eventId)
      .is("deleted_at", null)
      .in("status", SPOT_HOLDING_STATUSES);
    if (gErr || !data) return null;
    const rows = data as unknown as (CheckInReg & {
      players: CheckInPlayerLite | null;
    })[];
    const playerById = new Map<string, CheckInPlayerLite>();
    for (const r of rows) if (r.players) playerById.set(r.players.id, r.players);
    return eventCheckInGate(rows, playerById);
  };

  const setEventStatus = async (eventId: string, status: EventStatus) => {
    // Gate only the START of an event (draft/ready → active). Resume
    // (on_hold → active) and Reopen (complete → active) aren't starts — those
    // players are already in play — so they pass straight through.
    if (status === "active") {
      const current = events.find((s) => s.event.id === eventId)?.event;
      if (current && (current.status === "draft" || current.status === "ready")) {
        setBusyAction(`status:${eventId}:${status}`);
        const gate = await fetchEventCheckInGate(eventId);
        setBusyAction(null);
        if (gate && !gate.allCheckedIn) {
          setStartGate({ eventId, eventName: current.name, gate });
          return;
        }
      }
    }
    await applyEventStatus(eventId, status);
  };

  // Duplicate an event: clone the full row into a fresh DRAFT under the same
  // tournament. Only the event's settings are copied — registrations, matches,
  // and court allocations are NOT. The organizer renames/tweaks the copy from
  // there. Cloning the whole row (minus id/timestamps) keeps this robust to new
  // columns without enumerating each field.
  const copyEvent = async (eventId: string) => {
    const movedOn = mark();
    const action = `copy:${eventId}`;
    setBusyAction(action);
    clearFailure(eventId);
    const { data: src, error: fErr } = await supabase
      .from("events")
      .select("*")
      .eq("id", eventId)
      .single();
    if (fErr || !src) {
      release(action);
      fail(eventId, `Couldn't copy ${eventName(eventId)}. ${fErr?.message ?? ""}`.trim(), movedOn());
      return;
    }
    // Drop identity/timestamps; keep every other column as-is.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id: _id, created_at: _created, deleted_at: _deleted, ...rest } = src;
    const { data: copy, error: insErr } = await supabase
      .from("events")
      .insert({ ...rest, name: `Copy of ${src.name}`, status: "draft" })
      .select("*")
      .single();
    release(action);
    if (insErr) {
      fail(eventId, `Couldn't copy ${eventName(eventId)}. ${insErr.message}`, movedOn());
      return;
    }
    await refreshAfterSave(
      copy.id,
      movedOn,
      () => setEvents((prev) => [...prev, { event: copy, teamCount: 0, courtNumbers: [] }]),
      copy.id,
      `Copied. ${copy.name} is a new draft.`,
    );
  };

  // Soft-delete an event by setting deleted_at. Same pattern the rest
  // of the app uses (events are filtered by `is("deleted_at", null)`
  // everywhere). Match history, registrations, and event_courts stay
  // in the DB so the event can be recovered by clearing deleted_at —
  // only the dashboard hides it.
  const confirmDeleteEvent = async () => {
    if (!pendingDeleteEvent) return;
    setDeletingEvent(true);
    clearFailure(pendingDeleteEvent.event.id);
    const updErr = refusal(
      await supabase
        .from("events")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", pendingDeleteEvent.event.id)
        .select("id"),
    );
    setDeletingEvent(false);
    const movedOn = mark(); // the dialog was open until now
    if (updErr) {
      setPendingDeleteEvent(null);
      fail(pendingDeleteEvent.event.id, `Couldn't delete ${pendingDeleteEvent.event.name}. ${updErr.message}`, movedOn());
      return;
    }
    setPendingDeleteEvent(null);
    say(`Deleted ${pendingDeleteEvent.event.name}.`);
    await refreshAfterSave("top", movedOn, () =>
      setEvents((prev) => prev.filter((s) => s.event.id !== pendingDeleteEvent.event.id)),
    );
  };

  // Manual tournament-status transition. Auto-transitions to closed/
  // completed already happen inside reload(); this is for the buttons
  // in the header (Publish, Close registration, Cancel, Reopen, etc.).
  const setTournamentStatus = async (status: TournamentStatus) => {
    if (!t) return;
    const movedOn = mark();
    const action = `tstatus:${status}`;
    clearFailure("status");
    setBusyAction(action);
    const updErr = refusal(await supabase.from("tournaments").update({ status }).eq("id", t.id).select("id"));
    release(action);
    if (updErr) {
      fail("status", `Couldn't change the tournament's status. ${updErr.message}`, movedOn());
      show("status", movedOn);
      return;
    }
    await refreshAfterSave("status", movedOn, () => setT((prev) => prev && { ...prev, status }), "status", tournamentStatusWords(t.status, status, !!t.registration_closes_at && new Date(t.registration_closes_at) <= new Date()));
  };

  const cancelTournament = async () => {
    if (!t || !cancelReason.trim()) {
      setCancelError("Please enter a reason for the cancellation.");
      return;
    }
    setCancelBusy(true);
    setCancelError(null);
    const { data, error: fnErr } = await supabase.functions.invoke(
      "cancel-tournament",
      { body: { tournament_id: t.id, reason: cancelReason.trim() } },
    );
    setCancelBusy(false);
    if (fnErr) {
      setCancelError(await extractFnError(fnErr));
      return;
    }
    // The dialog was open until now, so nobody has gone on to something else.
    const movedOn = mark();
    setCancelResult(data as CancelResult);
    setShowCancelModal(false);
    clearFailure("status");
    await refreshAfterSave("status", movedOn, () => setT((prev) => prev && { ...prev, status: "cancelled" }), "status");
  };

  const retryFailedRefunds = async () => {
    if (!t) return;
    const movedOn = mark();
    clearFailure("cancel");
    setRetryBusy(true);
    const { data, error: fnErr } = await supabase.functions.invoke(
      "cancel-tournament",
      { body: { tournament_id: t.id, reason: cancelReason.trim() || "Retry" } },
    );
    setRetryBusy(false);
    if (fnErr) {
      const reason = await extractFnError(fnErr);
      fail("cancel", reason, movedOn());
      return;
    }
    const retried = data as CancelResult;
    setCancelResult(retried);
    if (movedOn()) {
      const left = retried.failures.length;
      say(left ? `${left} refund${left === 1 ? "" : "s"} still failed.` : "Every refund went through.", () => document.getElementById("cancel-result"));
    }
  };

  const openApproveModal = (wd: PendingWithdrawal) => {
    const defaultStr =
      wd.entitledRefundCents !== null
        ? (wd.entitledRefundCents / 100).toFixed(2)
        : "0.00";
    setApproveAmountStr(defaultStr);
    setApproveError(null);
    setApprovingWithdrawal(wd);
  };

  const submitApprove = async () => {
    if (!approvingWithdrawal) return;
    const parsed = parseFloat(approveAmountStr);
    if (isNaN(parsed) || parsed < 0) {
      setApproveError("Enter a valid amount ($0.00 or more).");
      return;
    }
    const amountCents = Math.round(parsed * 100);
    if (amountCents > approvingWithdrawal.eventFeeCents) {
      setApproveError(
        `Amount cannot exceed $${(approvingWithdrawal.eventFeeCents / 100).toFixed(2)}.`,
      );
      return;
    }
    setApproveBusy(true);
    setApproveError(null);
    const { error: fnErr } = await supabase.functions.invoke("stripe-refund", {
      body: {
        eventRegistrationId: approvingWithdrawal.id,
        mode: "resolve",
        decision: "approve",
        amountCents,
        dryRun: false,
      },
    });
    setApproveBusy(false);
    if (fnErr) {
      setApproveError(await extractFnError(fnErr));
      return;
    }
    setApprovingWithdrawal(null);
    say(
      `${amountCents ? `Refund of $${(amountCents / 100).toFixed(2)}` : "Withdrawal with no refund"} approved for ${requester(approvingWithdrawal)}.`,
    );
    await refreshAfterSave("top", mark(), () =>
      setPendingWithdrawals((prev) => prev.filter((w) => w.id !== approvingWithdrawal.id)),
    );
  };

  const submitDeny = async () => {
    if (!denyingWithdrawal) return;
    clearFailure("refunds");
    setDenyBusy(true);
    const { error: fnErr } = await supabase.functions.invoke("stripe-refund", {
      body: {
        eventRegistrationId: denyingWithdrawal.id,
        mode: "resolve",
        decision: "deny",
        dryRun: false,
      },
    });
    setDenyBusy(false);
    if (fnErr) {
      // Stay in the dialog, where the button was pressed (same as Approve).
      const reason = await extractFnError(fnErr);
      fail("refunds", reason, false);
      return;
    }
    setDenyingWithdrawal(null);
    say(`Refund denied for ${requester(denyingWithdrawal)}.`);
    await refreshAfterSave("top", mark(), () =>
      setPendingWithdrawals((prev) => prev.filter((w) => w.id !== denyingWithdrawal.id)),
    );
  };

  const toggleCourt = async (eventId: string, courtNumber: number) => {
    const movedOn = mark();
    const action = `court:${eventId}:${courtNumber}`;
    clearFailure(eventId);
    setBusyAction(action);
    const mine = eventCourts.some((c) => c.event_id === eventId && c.court_number === courtNumber);
    const courtErr = refusal(
      mine
        ? await supabase.from("event_courts").delete().eq("event_id", eventId).eq("court_number", courtNumber).select("event_id")
        : await supabase.from("event_courts").insert({ event_id: eventId, court_number: courtNumber }).select("event_id"),
    );
    release(action);
    if (courtErr) fail(eventId, `Couldn't change court ${courtNumber} for ${eventName(eventId)}. ${courtErr.message}`, movedOn());
    else
      await refreshAfterSave(eventId, movedOn, () => {
        // Nothing moves, so there is nothing to follow; only say it if it's gone.
        if (movedOn() && !onScreen(eventId))
          say(`Court ${courtNumber} ${mine ? "taken off" : "given to"} ${eventName(eventId)}.`, () => changedElement(eventId));
        const isThis = (c: EventCourt) => c.event_id === eventId && c.court_number === courtNumber;
        setEventCourts((prev) =>
          mine
            ? prev.filter((c) => !isThis(c))
            : [...prev, { event_id: eventId, court_number: courtNumber, created_at: new Date().toISOString() }],
        );
        const next = (prev: number[]) =>
          mine ? prev.filter((n) => n !== courtNumber) : [...prev, courtNumber].sort((a, b) => a - b);
        setEvents((prev) => prev.map((s) => (s.event.id === eventId ? { ...s, courtNumbers: next(s.courtNumbers) } : s)));
      });
  };

  if (!org) return null;
  if (loading)
    return <div style={{ color: inkMuted, fontSize: 14, fontFamily: bodyFontStack }}>Loading…</div>;
  if (error && !t)
    return (
      <div>
        <Link
          to={`/admin/${org.slug}/tournaments`}
          style={{ ...breadcrumbLinkStyle, display: "inline-flex", alignItems: "center", minHeight: 44 }}
        >
          ← Tournaments
        </Link>
        <ActionError
          message={`Couldn't load this tournament. ${error}`}
          onRetry={async () => {
            // Back to "Loading…" until the reply lands, never a blank page.
            setLoading(true);
            await reload();
          }}
        />
      </div>
    );
  if (!t) return null;

  const venueCourtCount = t.locations?.court_count ?? null;
  const courts = Array.from(
    { length: venueCourtCount ?? 0 },
    (_, i) => i + 1,
  );

  const base = `/admin/${org.slug}/tournaments/${t.slug}`;
  const canManage = role === "owner" || role === "admin";
  const stageNow = currentStage(t, events.map((s) => s.event.status), new Date());
  // The organizer's own tap wins, and lives in the address so reload, Back and
  // a shared link keep it.
  const stage = parseStage(searchParams.get("stage")) ?? stageNow;
  const openStage = (next: TournamentStage) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set("stage", next);
        return params;
      },
      { replace: true },
    );
  };

  const tools = tournamentTools({ orgSlug: org.slug, tournament: t, role, eventCount: events.length });
  const anyLive = events.some((s) => isLiveEvent(s.event.status));
  const hasVenue = !!(t.location_id || t.location_name);
  const primary = stagePrimary(stage, {
    base,
    status: t.status,
    readyToReview: hasVenue && events.length > 0,
    anyLive,
    players: totalPlayers ?? 0,
    canManage,
  });
  const rows = STAGE_TOOL_ROWS[stage]
    .map((key) => tools.find((tool) => tool.key === key))
    .filter((tool): tool is TournamentTool => !!tool && tool.to !== primary?.to);
  const toolCount: Partial<Record<TournamentToolKey, number | null>> = {
    attendees: totalPlayers,
    waitlist: waitlisted,
    changeRequests: openChangeRequestCount,
  };
  const orderedEvents = orderEvents(events, stage);
  // Shown with the status buttons, wherever this stage puts them.
  const statusMessages = (
    <>
      {(failures.status || staleAt === "status") && (
        <div style={{ marginBottom: 12 }}>
          {failures.status && <ActionError {...failures.status} />}
          {staleAt === "status" && staleNotice}
        </div>
      )}
      {cancelResult && t.status === "cancelled" && (
      <div
        id="cancel-result"
        style={{
          marginBottom: 12,
          padding: "12px 16px",
          background: successBg,
          border: `1px solid ${successFg}`,
          borderRadius: 8,
          fontSize: 13,
          color: successFg,
        }}
      >
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Tournament cancelled.</div>
        <div>
          {cancelResult.players_refunded}{" "}
          {cancelResult.players_refunded === 1 ? "player" : "players"} refunded — $
          {(cancelResult.total_refunded_cents / 100).toFixed(2)} total.
        </div>
        {cancelResult.failures.length > 0 && (
          <div style={{ marginTop: 8 }}>
            <div style={{ color: dangerFg }}>
              {cancelResult.failures.length} refund
              {cancelResult.failures.length === 1 ? "" : "s"} failed.
            </div>
            <button
              onClick={retryFailedRefunds}
              disabled={retryBusy}
              style={{
                marginTop: 6,
                padding: "0 14px",
                minHeight: 44,
                background: dangerBg,
                color: dangerFg,
                border: `1px solid ${dangerFg}`,
                borderRadius: 6,
                fontSize: 13,
                cursor: retryBusy ? "not-allowed" : "pointer",
                fontFamily: "inherit",
                fontWeight: 500,
              }}
            >
              {retryBusy ? "Retrying…" : "Retry failed refunds"}
            </button>
            {failures.cancel && <ActionError {...failures.cancel} />}
          </div>
        )}
      </div>
      )}
    </>
  );
  // A cancelled tournament keeps its one control at the top of Wrap up.
  const cancelledPanel = t.status === "cancelled" && stage === "wrapup";
  const allFinished = events.length > 0 && events.every((s) => isFinishedEvent(s.event.status));
  const unfinished = events.filter((s) => !isFinishedEvent(s.event.status)).length;
  const deadlinePassed = !!t.registration_closes_at && new Date(t.registration_closes_at) <= new Date();
  const canStartEvent = canManage && t.status !== "cancelled" && events.some((s) => eventNextStep(s) === "Set up & start");
  const eventsLine = events.length > 0 && (
    <a href="#events" style={{ ...inlineActionStyle, display: "flex" }}>
      {events.length} {events.length === 1 ? "event" : "events"}: {canManage ? shownEventActions(orderedEvents, stage) : "open"}
    </a>
  );
  const refunds = canManage ? pendingWithdrawals : [];
  const openRequests = openChangeRequestCount ?? 0;
  const isPublic = t.status === "published" || t.status === "closed" || t.status === "completed";
  const stageLabel = (key: TournamentStage) => TOURNAMENT_STAGES.find((s) => s.key === key)!.label;

  return (
    <div style={{ fontFamily: bodyFontStack, color: ink }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <Link
          to={`/admin/${org.slug}/tournaments`}
          style={{ ...breadcrumbLinkStyle, display: "inline-flex", alignItems: "center", minHeight: 44 }}
        >
          ← Tournaments
        </Link>
        <TournamentToolsMenu tools={tools} />
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "8px 16px",
          flexWrap: "wrap",
          margin: "8px 0 16px",
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "4px 10px", flexWrap: "wrap" }}>
            <h1 style={{ ...pageH1Style, overflowWrap: "anywhere" }}>{t.name}</h1>
            {!canManage && <TournamentStatusBadge status={t.status} />}
            {canManage && <a
              href={cancelledPanel ? "#cancelled-panel" : "#tournament-status"}
              aria-label={`Status: ${t.status}. Change it`}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, textDecoration: "none", color: courtBlue, fontSize: 13 }}
            >
              <TournamentStatusBadge status={t.status} /> Change
            </a>}
          </div>
          <div style={{ color: inkSoft, fontSize: 14, lineHeight: 1.5 }}>
            {fmtDateRange(t.starts_at, t.ends_at)}
            {(t.locations?.name || t.location_name) && ` · ${t.locations?.name || t.location_name}`}
          </div>
        </div>
        {isPublic && <PublicPageLink path={`/t/${org.slug}/${t.slug}`} />}
      </div>

      {staleAt === "top" && <div style={{ marginBottom: 16 }}>{staleNotice}</div>}

      <SectionTabs
        tabs={TOURNAMENT_STAGES}
        value={stage}
        onChange={openStage}
        idPrefix="stage"
        ariaLabel="Tournament stage"
        compact
      />

      {TOURNAMENT_STAGES.filter(({ key }) => key !== stage).map(({ key }) => (
        <div key={key} role="tabpanel" id={`stage-panel-${key}`} aria-labelledby={`stage-tab-${key}`} hidden />
      ))}
      <div role="tabpanel" id={`stage-panel-${stage}`} aria-labelledby={`stage-tab-${stage}`}>
        {cancelledPanel ? (
          <div
            id="cancelled-panel"
            tabIndex={-1}
            role="group"
            aria-label="Tournament status"
            style={{ ...panelMutedStyle, marginBottom: 20, scrollMarginTop: 12 }}
          >
            <div style={{ fontWeight: 600, fontSize: 15 }}>This tournament is cancelled.</div>
            {canManage && (
              <p style={{ margin: "4px 0 12px", fontSize: 14, color: inkSoft }}>
                Reactivating returns it to draft so you can change it and publish again.
              </p>
            )}
            {eventsLine}
            {statusMessages}
            <TournamentStatusActions
              canManage={canManage}
              status={t.status}
              busyAction={busyAction}
              deadlinePassed={deadlinePassed}
              allFinished={allFinished}
              allVerified={events.every((s) => s.event.status === "verified")}
              deadlineHref={`${base}/wizard/basics#registration-closes`}
              onSetStatus={setTournamentStatus}
              onRequestCancel={() => setShowCancelModal(true)}
            />
          </div>
        ) : (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px 16px",
              flexWrap: "wrap",
              marginBottom: 20,
            }}
          >
            <div style={{ flex: "1 1 220px" }}>
              <h2 style={{ ...sectionH2Style, textTransform: "none", letterSpacing: 0, fontFamily: bodyFontStack, fontWeight: 600 }}>
                {stage !== "build" ? STAGE_PURPOSE[stage] : !canManage ? "What's set up" : t.status !== "draft" ? "Change what you've set up" : STAGE_PURPOSE.build}
              </h2>
              {!canManage && (
                <p style={{ ...hintStyle, marginTop: 4 }}>Only owners and admins can change the tournament and its events.</p>
              )}
              {eventsLine}
              {stage !== stageNow && (
                <button type="button" onClick={() => openStage(stageNow)} style={inlineActionStyle}>
                  This tournament is at {stageLabel(stageNow)} now
                </button>
              )}
            </div>
            {primary && (
              <Link to={primary.to} className="stage-primary" style={stagePrimaryStyle}>
                {primary.label}
              </Link>
            )}
          </div>
        )}

        {(refunds.length > 0 || openRequests > 0) && (
          <section aria-labelledby="needs-you" style={{ marginBottom: 20 }}>
            <h2 id="needs-you" style={{ ...sectionH2Style, marginBottom: 8 }}>
              Needs you
            </h2>
            <div style={{ border: `1px solid ${creamDeep}`, borderRadius: 10, overflow: "hidden", background: warnBg }}>
              {openRequests > 0 && (
                <Link to={`${base}/change-requests`} style={{ ...toolRowStyle, borderTop: "none" }}>
                  <span style={{ flex: 1, fontWeight: 600 }}>
                    {openRequests} change {openRequests === 1 ? "request" : "requests"} to answer
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
              )}
              {refunds.length > 0 && (
                <div style={{ borderTop: openRequests > 0 ? `1px solid ${creamDeep}` : "none" }}>
                  <div style={{ padding: "12px 16px 0", fontSize: 13, fontWeight: 600, color: warnFg }}>
                    {refunds.length} refund {refunds.length === 1 ? "request" : "requests"}
                  </div>
            {(showAllRefunds ? pendingWithdrawals : pendingWithdrawals.slice(0, 2)).map((wd, i) => {
              const playerName =
                [wd.playerFirstName, wd.playerLastName].filter(Boolean).join(" ") ||
                "Unknown player";
              return (
                <div
                  key={wd.id}
                  style={{
                    padding: "14px 16px",
                    borderTop: i === 0 ? "none" : `1px solid ${creamDeep}`,
                    display: "flex",
                    gap: 12,
                    alignItems: "start",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div style={{ fontWeight: 600, fontSize: 14, color: ink }}>
                      <PlayerLink playerId={wd.playerId} name={playerName} tap />
                    </div>
                    <div style={{ fontSize: 13, color: inkSoft, marginTop: 2 }}>
                      {wd.eventName}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: inkSoft,
                        marginTop: 4,
                        display: "flex",
                        gap: 12,
                        flexWrap: "wrap",
                      }}
                    >
                      <span>
                        Paid: <strong>${(wd.eventFeeCents / 100).toFixed(2)}</strong>
                      </span>
                      <span>
                        Entitled:{" "}
                        <strong>
                          {wd.entitledRefundCents !== null
                            ? `$${(wd.entitledRefundCents / 100).toFixed(2)}`
                            : "organizer decides"}
                        </strong>
                      </span>
                      {wd.daysToStart !== null && (
                        <span>
                          {wd.daysToStart === 0
                            ? "Tournament today"
                            : `${wd.daysToStart}d to start`}
                        </span>
                      )}
                      <span>
                        Requested{" "}
                        {wd.requestedDaysAgo === 0 ? "today" : `${wd.requestedDaysAgo}d ago`}
                      </span>
                    </div>
                    {wd.withdrawalReason && (
                      <div
                        style={{
                          marginTop: 6,
                          fontSize: 13,
                          color: inkSoft,
                          fontStyle: "italic",
                        }}
                      >
                        "{wd.withdrawalReason}"
                      </div>
                    )}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      flexShrink: 0,
                      alignItems: "center",
                    }}
                  >
                    <button onClick={() => openApproveModal(wd)} style={outlineBtn}>
                      Approve
                    </button>
                    <button
                      onClick={() => {
                        clearFailure("refunds");
                        setDenyingWithdrawal(wd);
                      }}
                      style={quietBtn}
                    >
                      Deny
                    </button>
                  </div>
                </div>
              );
            })}
                  {refunds.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setShowAllRefunds((v) => !v)}
                      style={{ ...inlineActionStyle, padding: "0 16px" }}
                    >
                      {showAllRefunds ? "Show fewer" : `Show all ${refunds.length}`}
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {rows.length > 0 && (
          <div style={{ border: `1px solid ${rule}`, borderRadius: 10, overflow: "hidden", background: "#ffffff" }}>
            {rows.map((tool, i) => {
              const count = toolCount[tool.key];
              return (
                <Link
                  key={tool.key}
                  to={tool.to}
                  style={{ ...toolRowStyle, borderTop: i === 0 ? "none" : `1px solid ${ruleSoft}` }}
                >
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontWeight: 600, fontSize: 15 }}>{tool.label}</span>
                    <span style={{ display: "block", color: inkSoft, fontSize: 13, marginTop: 2 }}>
                      {tool.description}
                    </span>
                  </span>
                  {count != null && <span style={{ fontWeight: 600, fontSize: 15 }}>{count}</span>}
                  <ChevronRight size={18} color={inkMuted} aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        )}

        {/* Events, on every stage; the card shows what this stage needs. */}
        <section id="events" style={{ marginTop: 28, scrollMarginTop: 12 }}>
          <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <h2 style={sectionH2Style}>Events ({events.length})</h2>
            {stage === "build" && canManage && (
              <Link to={`${base}/events/new`} style={outlineBtn}>
                + New event
              </Link>
            )}
          </header>
          {events.length === 0 ? (
            <Empty>
              {!canManage
                ? "No events yet."
                : stage === "build"
                ? "No events yet. Add one to start registering teams."
                : t.status === "cancelled"
                  ? "No events."
                  : "No events yet. Add them under Build."}
            </Empty>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {stage === "run" && !anyLive && (
                <p style={hintStyle}>
                  {canStartEvent ? "Nothing is live yet. Start an event below when its players are in." : "Nothing is live."}
                </p>
              )}
              {stage === "signups" && totalPlayers === 0 && (
                <p style={hintStyle}>
                  {isPublic
                    ? "No one has registered yet. Copy the public page link above to share it."
                    : t.status === "draft" && canManage
                      ? "No one has registered yet. Publish the tournament first, then share its public page."
                      : "No one registered."}
                </p>
              )}
              {stage === "setup" && events.every((s) => !s.event.scheduled_start_at) && (
                <p style={hintStyle}>No start times yet.{canManage && " Set them in Schedule."}</p>
              )}
              {orderedEvents.map((s) => (
                <EventCard
                  key={s.event.id}
                  summary={s}
                  stage={stage}
                  canManage={canManage}
                  courts={courts}
                  activeOwnerByCourt={activeOwnerByCourt}
                  orgSlug={org.slug}
                  tournamentSlug={t.slug}
                  busyAction={busyAction}
                  failure={failures[s.event.id] ?? null}
                  staleNotice={staleAt === s.event.id ? staleNotice : null}
                  onSetStatus={setEventStatus}
                  onToggleCourt={toggleCourt}
                  onDelete={() => setPendingDeleteEvent(s)}
                  onCopy={() => copyEvent(s.event.id)}
                />
              ))}
            </div>
          )}
        </section>

        {stage === "build" && (
          <section style={{ marginTop: 28 }}>
            <h2 style={{ ...sectionH2Style, marginBottom: 12 }}>Details</h2>
            <dl
              style={{
                margin: 0,
                display: "grid",
                gridTemplateColumns: "max-content 1fr",
                rowGap: 6,
                columnGap: 16,
                fontSize: 14,
                color: inkSoft,
                maxWidth: 640,
              }}
            >
              <DtDd label="Description" value={t.description || "No description."} />
              <DtDd label="Entry fee" value={compactTierPriceLabel(tiers)} />
              <DtDd label="Venue" value={t.locations?.name || t.location_name || "—"} />
              <DtDd label="Address" value={t.locations?.address || t.location_address || "—"} />
        <dt style={{ color: inkMuted }}>Courts at venue</dt>
        <dd style={{ margin: 0 }}>
          {venueCourtCount != null ? (
            <span style={{ fontSize: 13, color: inkSoft }}>
              {venueCourtCount} court{venueCourtCount === 1 ? "" : "s"}
            </span>
          ) : (
            <span style={{ fontSize: 13, color: inkMuted }}>
              {!canManage ? (
                t.location_id != null ? "Not set" : "No venue"
              ) : t.location_id != null ? (
                <>
                  Not set —{" "}
                  <Link
                    to={`/admin/${org.slug}/locations`}
                    style={{ color: courtBlue, textDecoration: "none" }}
                  >
                    add it on the venue
                  </Link>
                </>
              ) : (
                <>
                  No venue —{" "}
                  <Link
                    to={`/admin/${org.slug}/tournaments/${t.slug}/wizard`}
                    style={{ color: courtBlue, textDecoration: "none" }}
                  >
                    choose one
                  </Link>
                </>
              )}
            </span>
          )}
        </dd>
            </dl>
          </section>
        )}
      </div>

      {/* Status changes: one place, the same at every stage. */}
      <section
        id="tournament-status"
        tabIndex={-1}
        aria-labelledby="tournament-status-h"
        style={{ marginTop: 36, paddingTop: 20, borderTop: `1px solid ${rule}`, scrollMarginBlock: "12px 32px" }}
      >
        <h2 id="tournament-status-h" style={{ ...sectionH2Style, marginBottom: 4 }}>
          Tournament status
        </h2>
        <p role="status" style={{ margin: "0 0 12px", fontSize: 14, color: inkSoft }}>
          {t.status === "completed" && unfinished > 0
            ? `Completed. ${unfinished} ${unfinished === 1 ? "event isn't" : "events aren't"} marked finished.`
            : STATUS_MEANING[t.status]}
        </p>
        {/* Wrap up already offers Reactivate at the top of a cancelled tournament. */}
        {!cancelledPanel && statusMessages}
        {!cancelledPanel && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <TournamentStatusActions
              canManage={canManage}
              status={t.status}
              busyAction={busyAction}
              deadlinePassed={deadlinePassed}
              allFinished={allFinished}
              allVerified={events.every((s) => s.event.status === "verified")}
              deadlineHref={`${base}/wizard/basics#registration-closes`}
              onSetStatus={setTournamentStatus}
              onRequestCancel={() => {
                setCancelReason("");
                setCancelError(null);
                setShowCancelModal(true);
              }}
            />
          </div>
        )}
      </section>
      {/* Last, so nothing above it moves. */}
      {notices}
      {staleAt === "end" && <div style={{ marginTop: 20 }}>{staleNotice}</div>}

      {pendingDeleteEvent && (
        <ConfirmModal
          title={`Delete "${pendingDeleteEvent.event.name}"?`}
          body={
            <div>
              The event will disappear from the dashboard. Match history,
              standings, and team registrations are kept, so support can restore it if this
              turns out to be a mistake.
              {pendingDeleteEvent.teamCount > 0 && (
                <div style={{ marginTop: 8 }}>
                  <strong>{pendingDeleteEvent.teamCount}</strong>{" "}
                  {pendingDeleteEvent.teamCount === 1 ? "team is" : "teams are"}{" "}
                  registered for this event.
                </div>
              )}
            </div>
          }
          confirmLabel={deletingEvent ? "Deleting…" : "Delete event"}
          onCancel={() => setPendingDeleteEvent(null)}
          onConfirm={confirmDeleteEvent}
        />
      )}

      {startGate && (
        <ConfirmModal
          title="Not everyone is checked in"
          body={
            <div>
              <p style={{ marginTop: 0 }}>
                {startGate.gate.missing.length}{" "}
                {startGate.gate.missing.length === 1 ? "player" : "players"} in{" "}
                <strong>{startGate.eventName}</strong>{" "}
                {startGate.gate.missing.length === 1 ? "hasn't" : "haven't"}{" "}
                checked in yet ({startGate.gate.checkedIn} of{" "}
                {startGate.gate.total} checked in):
              </p>
              <ul style={{ margin: "0 0 12px", paddingLeft: 20, maxHeight: 200, overflowY: "auto" }}>
                {startGate.gate.missing.map((m) => (
                  <li key={m.playerId} style={{ fontSize: 13 }}>{m.name}</li>
                ))}
              </ul>
              <p style={{ margin: 0 }}>
                Check them in from the Check-in screen first, or start anyway if
                they've withdrawn or you're handling it another way.
              </p>
            </div>
          }
          confirmLabel={
            busyAction?.startsWith(`status:${startGate.eventId}:`) ? "Starting…" : "Start anyway"
          }
          onCancel={() => setStartGate(null)}
          onConfirm={async () => {
            const { eventId } = startGate;
            setStartGate(null);
            await applyEventStatus(eventId, "active");
          }}
        />
      )}

      {showCancelModal && (
        <CancelTournamentModal
          reason={cancelReason}
          onReasonChange={setCancelReason}
          busy={cancelBusy}
          error={cancelError}
          onConfirm={cancelTournament}
          onCancel={() => {
            setShowCancelModal(false);
            setCancelError(null);
          }}
        />
      )}

      {approvingWithdrawal && (
        <ApproveWithdrawalModal
          withdrawal={approvingWithdrawal}
          amountStr={approveAmountStr}
          onAmountChange={setApproveAmountStr}
          busy={approveBusy}
          error={approveError}
          onConfirm={submitApprove}
          onCancel={() => {
            setApprovingWithdrawal(null);
            setApproveError(null);
          }}
        />
      )}

      {denyingWithdrawal && (
        <ConfirmModal
          title="Deny refund request?"
          body={
            <div style={{ fontSize: 13, color: inkSoft, lineHeight: 1.5 }}>
              <p style={{ margin: "0 0 8px" }}>
                <strong>
                  {[denyingWithdrawal.playerFirstName, denyingWithdrawal.playerLastName]
                    .filter(Boolean)
                    .join(" ")}
                </strong>{" "}
                will not receive a refund for their{" "}
                <strong>{denyingWithdrawal.eventName}</strong> registration. Their
                status will remain "withdrawn."
              </p>
              {denyBusy && (
                <p style={{ margin: 0, color: inkMuted }}>Processing…</p>
              )}
              {failures.refunds && <ErrorBox message={failures.refunds.message} />}
            </div>
          }
          confirmLabel={denyBusy ? "Denying…" : "Deny refund"}
          onCancel={() => setDenyingWithdrawal(null)}
          onConfirm={submitDeny}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────
// Per-event card
// ─────────────────────────────────────────────────────────────────────

function EventCard({
  summary,
  stage,
  canManage,
  courts,
  activeOwnerByCourt,
  orgSlug,
  tournamentSlug,
  busyAction,
  failure,
  staleNotice,
  onSetStatus,
  onToggleCourt,
  onDelete,
  onCopy,
}: {
  summary: EventSummary;
  stage: TournamentStage;
  // Staff can look; the database takes changes from owners and admins only.
  canManage: boolean;
  courts: number[];
  activeOwnerByCourt: Map<number, string>;
  orgSlug: string;
  tournamentSlug: string;
  busyAction: string | null;
  failure: Failure | null;
  staleNotice: ReactNode;
  onSetStatus: (eventId: string, status: EventStatus) => Promise<void>;
  onToggleCourt: (eventId: string, courtNumber: number) => Promise<void>;
  onDelete: () => void;
  onCopy: () => void;
}) {
  const { event, teamCount, courtNumbers } = summary;
  const claimed = new Set(courtNumbers);
  const takenCourts = courts.filter((n) => {
    const owner = activeOwnerByCourt.get(n);
    return !claimed.has(n) && owner !== undefined && owner !== event.id;
  });
  const [open, setOpen] = useState<"more" | "courts" | null>(null);
  // Before the field is locked the card is about the bracket itself; after
  // that it is about running it.
  const planning = isPlanningStage(stage);
  const nextStep = eventNextStep(summary);
  const eventBase = `/admin/${orgSlug}/tournaments/${tournamentSlug}/events/${event.id}`;
  const statusBusy = busyAction?.startsWith(`status:${event.id}:`) ?? false;
  const statusButton = (label: string, busyLabel: string, next: EventStatus, style = outlineBtn) => (
    <StatusButton
      key={label}
      label={label}
      busyLabel={busyLabel}
      busy={busyAction === `status:${event.id}:${next}`}
      disabled={statusBusy}
      style={style}
      onClick={() => void onSetStatus(event.id, next)}
    />
  );

  // Setting up and starting happens in the guided setup on the event page,
  // which has the same check-in gate as every other start.
  const lead: ReactNode =
    nextStep === "Set up & start" ? (
      <Link key="lead" to={`${eventBase}?wizard=1`} style={outlineBtn}>
        {nextStep}
      </Link>
    ) : nextStep === "Resume" ? (
      statusButton(nextStep, "Resuming…", "active")
    ) : nextStep === "Verify" ? (
      statusButton(nextStep, "Verifying…", "verified")
    ) : event.status === "draft" || event.status === "ready" ? (
      <span key="lead" style={{ alignSelf: "center", color: inkSoft, fontSize: 13 }}>
        Needs 2 teams to start
      </span>
    ) : null;
  const edit = (
    <Link key="edit" to={`${eventBase}/edit`} style={planning ? outlineBtn : quietBtn}>
      Edit
    </Link>
  );

  const more: { name: string; node: ReactNode }[] = [];
  if (planning && nextStep) {
    more.push({ name: nextStep === "Set up & start" ? "start" : nextStep.toLowerCase(), node: lead });
  }
  if (event.status === "active" || event.status === "medal_round") {
    more.push({ name: "pause", node: statusButton("Pause", "Pausing…", "on_hold", quietBtn) });
    more.push({ name: "mark complete", node: statusButton("Mark complete", "Marking complete…", "complete", quietBtn) });
  }
  if (event.status === "complete") more.push({ name: "reopen", node: statusButton("Reopen", "Reopening…", "active", quietBtn) });
  if (event.status === "verified") more.push({ name: "unverify", node: statusButton("Unverify", "Unverifying…", "complete", quietBtn) });
  if (!planning) more.push({ name: "edit", node: edit });
  more.push({
    name: "copy",
    node: (
      <button
        key="copy"
        type="button"
        onClick={onCopy}
        disabled={busyAction === `copy:${event.id}`}
        style={quietBtn}
        title="Duplicate this event's settings as a new draft. Registrations and results are not copied."
      >
        {busyAction === `copy:${event.id}` ? "Copying…" : "Copy"}
      </button>
    ),
  });
  more.push({
    name: "delete",
    node: (
      <button key="delete" type="button" onClick={onDelete} style={{ ...dangerBtn(false), marginLeft: "auto" }}>
        Delete
      </button>
    ),
  });

  // If the event has a scheduled start, derive the end from the same
  // estimator math the schedule page uses, so the two views agree.
  const scheduledStart = event.scheduled_start_at
    ? new Date(event.scheduled_start_at)
    : null;
  const scheduledEnd = (() => {
    if (!scheduledStart || teamCount < 2) return null;
    const { totalMinutes } = estimateEvent(event, teamCount, courtNumbers.length);
    return new Date(scheduledStart.getTime() + totalMinutes * 60_000);
  })();

  return (
    <div
      id={`event-${event.id}`}
      role="group"
      aria-label={event.name}
      tabIndex={-1}
      style={{
        scrollMarginBlock: 12,
        padding: "14px 16px 8px",
        background: "#ffffff",
        border: `1px solid ${rule}`,
        borderRadius: 8,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "start",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600, fontFamily: bodyFontStack, color: ink }}>
              {event.name}
            </h3>
            <EventStatusBadge status={event.status} />
          </div>
          <div style={{ color: inkMuted, fontSize: 12, marginTop: 4 }}>
            {event.format} · {event.gender} ·{" "}
            {event.bracket_type.replace("_", " ")} · {teamCount}{" "}
            {teamCount === 1 ? "team" : "teams"}
            {event.max_teams ? ` / ${event.max_teams}` : ""}
          </div>
          {scheduledStart && (
            <div
              style={{
                color: inkSoft,
                fontSize: 12,
                marginTop: 4,
                fontWeight: 500,
              }}
            >
              {fmtScheduledRange(scheduledStart, scheduledEnd)}
            </div>
          )}
          {planning && eligibilityChips(event).length > 0 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 4,
                marginTop: 6,
              }}
            >
              {eligibilityChips(event).map((c) => (
                <span
                  key={c}
                  style={{
                    padding: "2px 6px",
                    background: cream,
                    color: inkSoft,
                    border: `1px solid ${ruleSoft}`,
                    borderRadius: 3,
                    fontSize: 10,
                    fontWeight: 500,
                    fontFamily: monoFontStack,
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                  }}
                >
                  {c}
                </span>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {canManage && (planning ? edit : lead)}
          <Link to={eventBase} style={outlineBtn}>
            Open →
          </Link>
        </div>
      </div>

      {failure && <ActionError {...failure} />}
      {staleNotice}

      <div style={{ display: "flex", flexWrap: "wrap", columnGap: 20, marginTop: 4 }}>
        {!planning && canManage && (
          <DisclosureButton
            open={open === "courts"}
            controls={`courts-${event.id}`}
            onClick={() => setOpen(open === "courts" ? null : "courts")}
          >
            {courtNumbers.length > 0 ? `Courts: ${courtNumbers.join(", ")}` : "Courts: none yet"}
          </DisclosureButton>
        )}
        {canManage && <DisclosureButton
          open={open === "more"}
          controls={`more-${event.id}`}
          onClick={() => setOpen(open === "more" ? null : "more")}
        >
          More: {more.slice(0, 3).map((m) => m.name).join(", ")}
        </DisclosureButton>}
      </div>
      {(planning || !canManage) && courtNumbers.length > 0 && (
        <div style={{ color: inkSoft, fontSize: 13 }}>Courts: {courtNumbers.join(", ")}</div>
      )}
      <div id={`more-${event.id}`} hidden={open !== "more"}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", padding: "4px 0 8px" }}>
          {more.map((m) => (
            <Fragment key={m.name}>{m.node}</Fragment>
          ))}
        </div>
      </div>
      <div id={`courts-${event.id}`} hidden={open !== "courts"}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", padding: "4px 0 8px" }}>
          {courts.length === 0 ? (
            <span style={{ color: inkMuted, fontSize: 13 }}>
              Set a court count on this tournament's venue to assign courts.
            </span>
          ) : (
            courts.map((n) => {
              const mine = claimed.has(n);
              const ownedByOther = takenCourts.includes(n);
              const busy =
                busyAction === `court:${event.id}:${n}`;
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={mine}
                  onClick={() => onToggleCourt(event.id, n)}
                  disabled={busy || ownedByOther}
                  style={courtChip(mine, ownedByOther, busy)}
                >
                  Court {n}
                </button>
              );
            })
          )}
        </div>
        {takenCourts.length > 0 && (
          <p style={{ margin: "0 0 8px", fontSize: 13, color: inkSoft }}>
            {takenCourts.length === 1 ? "Court" : "Courts"} {takenCourts.join(", ")}{" "}
            {takenCourts.length === 1 ? "is" : "are"} in use by another event being played.
          </p>
        )}
      </div>
    </div>
  );
}

function DisclosureButton({
  open,
  controls,
  onClick,
  children,
}: {
  open: boolean;
  controls: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onClick}
      style={{ ...inlineActionStyle, gap: 4, padding: 0 }}
    >
      {children}
      <ChevronDown size={16} aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : "none" }} />
    </button>
  );
}

const STAGE_PURPOSE: Record<TournamentStage, string> = {
  build: "Get it ready to publish",
  signups: "Get everyone in, with a partner",
  setup: "Get ready for the day",
  run: "Keep the courts full",
  wrapup: "Close it out",
};

const isPlanningStage = (stage: TournamentStage) => stage === "build" || stage === "signups";

// The event's own next step. The card's button and the line near the top both
// read it, so the line never names a button the cards don't show.
function eventNextStep({ event, teamCount }: EventSummary): "Set up & start" | "Resume" | "Verify" | null {
  if (event.status === "draft" || event.status === "ready") return teamCount >= 2 ? "Set up & start" : null;
  if (event.status === "on_hold") return "Resume";
  if (event.status === "complete") return "Verify";
  return null;
}

// "resume, verify or open": the buttons showing on the cards, in card order.
function shownEventActions(events: EventSummary[], stage: TournamentStage): string {
  const first = isPlanningStage(stage)
    ? ["edit"]
    : [...new Set(events.map(eventNextStep).filter((step) => step !== null))].map((step) => step.toLowerCase());
  return first.length > 0 ? `${first.join(", ")} or open` : "open";
}

const STATUS_MEANING: Record<TournamentStatus, string> = {
  draft: "Draft. Only your team can see it.",
  published: "Published. Players can see it and register until the deadline.",
  closed: "Closed. Players can see it, and new sign-ups are blocked.",
  completed: "Completed. Every event has finished.",
  cancelled: "Cancelled. Players can no longer register.",
};

// The one filled button on the page.
function stagePrimary(
  stage: TournamentStage,
  o: { base: string; status: TournamentStatus; readyToReview: boolean; anyLive: boolean; players: number; canManage: boolean },
): { label: string; to: string } | null {
  switch (stage) {
    case "build":
      if (!o.canManage) return null;
      if (o.status !== "draft") return { label: "Edit setup", to: `${o.base}/wizard` };
      return o.readyToReview
        ? { label: "Review & publish", to: `${o.base}/wizard/review` }
        : { label: "Continue setup", to: `${o.base}/wizard` };
    case "signups":
      return { label: o.players > 0 ? `Attendees (${o.players})` : "Attendees", to: `${o.base}/attendees` };
    case "setup":
      return { label: "Schedule", to: `${o.base}/schedule` };
    case "run":
      return o.anyLive && o.canManage
        ? { label: "Court manager", to: `${o.base}/courts` }
        : { label: "Check-in", to: `${o.base}/checkin` };
    case "wrapup":
      return { label: "Summary report", to: `${o.base}/summary` };
  }
}

function orderEvents(events: EventSummary[], stage: TournamentStage): EventSummary[] {
  if (isPlanningStage(stage)) return events;
  const rank = (s: EventSummary) =>
    stage === "run" && !isLiveEvent(s.event.status) ? 1 : 0;
  const time = (s: EventSummary) =>
    s.event.scheduled_start_at ? new Date(s.event.scheduled_start_at).getTime() : Number.MAX_SAFE_INTEGER;
  return [...events].sort((a, b) => rank(a) - rank(b) || time(a) - time(b));
}


// Tournament-status auto-transition rules. Returns the status the
// tournament SHOULD have given current data, or null if no change.
// Mirrors autoTransitionEventStatus's pattern (single function,
// page-load-evaluated). Only forward transitions; manual buttons
// own the rest.
//
//   published → closed     once registration_closes_at is in the past
//   published|closed
//             → completed  once every non-cancelled event has reached
//                          'complete' or 'verified' AND there's at
//                          least one such event (an empty tournament
//                          shouldn't auto-complete).
//
// Doesn't touch draft/cancelled — those are organizer-controlled
// states that shouldn't auto-flip.
function inferTournamentStatus(
  t: Tournament,
  events: Event[],
): TournamentStatus | null {
  // Auto-close when reg window passes.
  if (
    t.status === "published" &&
    t.registration_closes_at &&
    new Date(t.registration_closes_at).getTime() <= Date.now()
  ) {
    return "closed";
  }

  // Auto-complete when all events are wrapped.
  if (t.status === "published" || t.status === "closed") {
    const live = events.filter((e) => e.status !== "verified" && e.status !== "complete");
    if (events.length > 0 && live.length === 0) {
      return "completed";
    }
  }

  return null;
}

// Buttons that mutate tournament_status. The set shown depends on
// current state — same pattern as the per-event status actions.
//
//   draft     → Publish, Cancel
//   published → Close registration, Cancel
//   closed    → Reopen registration, Mark complete, Cancel
//   completed → Reopen          (back to closed)
//   cancelled → Reactivate      (back to draft)
//
// Auto-transitions (closed/completed) live in inferTournamentStatus
// and run on every reload(). These buttons cover everything that
// requires deliberate organizer intent — open to public, reopen
// after auto-close, or pull the plug.
function TournamentStatusActions({
  canManage,
  status,
  busyAction,
  deadlinePassed,
  allFinished,
  allVerified,
  deadlineHref,
  onSetStatus,
  onRequestCancel,
}: {
  canManage: boolean;
  status: TournamentStatus;
  busyAction: string | null;
  deadlinePassed: boolean;
  allFinished: boolean;
  allVerified: boolean;
  deadlineHref: string;
  onSetStatus: (s: TournamentStatus) => Promise<void>;
  onRequestCancel: () => void;
}) {
  if (!canManage) return <p style={hintStyle}>Only owners and admins can change this.</p>;
  const busy = busyAction?.startsWith("tstatus:") ?? false;
  const cancel = (
    <button
      key="cancel"
      onClick={onRequestCancel}
      disabled={busy}
      style={busy ? { ...dangerBtn(true), opacity: 0.6 } : dangerBtn(false)}
      title="All paid registrations are refunded per the cancellation policy."
    >
      Cancel tournament
    </button>
  );
  // The page closes registration once the deadline passes, and completes a
  // tournament once every event is finished (inferTournamentStatus). Say so
  // instead of offering a button that would be undone at once.
  const note = (text: ReactNode) => <p style={{ ...hintStyle, flexBasis: "100%" }}>{text}</p>;
  const deadlineLink = (label: string) => (
    <Link to={deadlineHref} style={{ ...inlineActionStyle, display: "inline-flex" }}>
      {label}
    </Link>
  );
  switch (status) {
    case "draft":
      return (
        <>
          {deadlinePassed &&
            note(<>The sign-up deadline has passed, so publishing now keeps registration closed. {deadlineLink("Change the deadline")}</>)}
          <StatusButton
            label="Publish"
            busyLabel="Publishing…"
            busy={busyAction === "tstatus:published"}
            disabled={busy}
            style={outlineBtn}
            onClick={() => void onSetStatus("published")}
            title="Open the tournament for registration. Public tournament page becomes visible."
          />
          {cancel}
        </>
      );
    case "published":
      return (
        <>
          <StatusButton
            label="Close registration"
            busyLabel="Closing registration…"
            busy={busyAction === "tstatus:closed"}
            disabled={busy}
            style={outlineBtn}
            onClick={() => void onSetStatus("closed")}
            title="Close registration. Tournament keeps running; new sign-ups blocked."
          />
          {cancel}
        </>
      );
    case "closed":
      return (
        <>
          {deadlinePassed ? (
            note(<>Registration can't reopen because the sign-up deadline has passed. {deadlineLink("Move the deadline")}</>)
          ) : (
            <StatusButton
              label="Reopen registration"
              busyLabel="Reopening registration…"
              busy={busyAction === "tstatus:published"}
              disabled={busy}
              style={outlineBtn}
              onClick={() => void onSetStatus("published")}
              title="Reopen registration."
            />
          )}
          <StatusButton
            label="Mark complete"
            busyLabel="Marking complete…"
            busy={busyAction === "tstatus:completed"}
            disabled={busy}
            style={outlineBtn}
            onClick={() => void onSetStatus("completed")}
            title="Mark the tournament complete. Auto-fires when every event is complete/verified."
          />
          {cancel}
        </>
      );
    case "completed":
      if (allFinished)
        return note(
          allVerified
            ? "To reopen the tournament, unverify an event, then reopen it."
            : "To reopen the tournament, reopen an event first.",
        );
      return (
        <StatusButton
          label="Reopen"
          busyLabel="Reopening…"
          busy={busyAction === "tstatus:closed"}
          disabled={busy}
          style={outlineBtn}
          onClick={() => void onSetStatus("closed")}
          title="Reopen the tournament — drops back to closed so events can be unverified or replayed."
        />
      );
    case "cancelled":
      return (
        <StatusButton
          label="Reactivate"
          busyLabel="Reactivating…"
          busy={busyAction === "tstatus:draft"}
          disabled={busy}
          style={outlineBtn}
          onClick={() => void onSetStatus("draft")}
          title="Restore the tournament to draft so it can be reconfigured + republished."
        />
      );
  }
}

// A button that saves a status. The pressed one says what it is doing; its
// neighbours dim until the page shows the result.
function StatusButton({
  label,
  busyLabel,
  busy,
  disabled,
  style,
  title,
  onClick,
}: {
  label: string;
  busyLabel: string;
  busy: boolean;
  disabled: boolean;
  style: CSSProperties;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy}
      title={title}
      style={disabled ? { ...style, opacity: busy ? 1 : 0.6, cursor: "not-allowed", background: cream } : style}
    >
      {busy ? busyLabel : label}
    </button>
  );
}

function TournamentStatusBadge({ status }: { status: TournamentStatus }) {
  const palette: Record<
    TournamentStatus,
    { bg: string; fg: string; label: string }
  > = {
    draft:     { bg: cream,      fg: inkSoft,   label: "Draft"     },
    published: { bg: successBg,  fg: successFg, label: "Published" },
    closed:    { bg: warnBg,     fg: warnFg,    label: "Closed"    },
    completed: { bg: infoBg,     fg: infoFg,    label: "Completed" },
    cancelled: { bg: dangerBg,   fg: dangerFg,  label: "Cancelled" },
  };
  const c = palette[status];
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        background: c.bg,
        color: c.fg,
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.04em",
        fontFamily: headingFontStack,
      }}
    >
      {c.label}
    </span>
  );
}

function EventStatusBadge({ status }: { status: EventStatus }) {
  const palette: Record<EventStatus, { bg: string; fg: string; label: string }> = {
    draft:       { bg: cream,      fg: inkSoft,   label: "Draft"        },
    ready:       { bg: warnBg,     fg: warnFg,    label: "Ready to play"},
    active:      { bg: successBg,  fg: successFg, label: "Active"       },
    on_hold:     { bg: dangerBg,   fg: dangerFg,  label: "On hold"      },
    medal_round: { bg: warnBg,     fg: warnFg,    label: "Medal round"  },
    complete:    { bg: infoBg,     fg: infoFg,    label: "Complete"     },
    verified:    { bg: successBg,  fg: successFg, label: "Verified"     },
  };
  const c = palette[status];
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        background: c.bg,
        color: c.fg,
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.04em",
        fontFamily: headingFontStack,
      }}
    >
      {c.label}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────────────
// Bits
// ─────────────────────────────────────────────────────────────────────

function DtDd({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt style={{ color: inkMuted }}>{label}</dt>
      <dd style={{ margin: 0, color: inkSoft }}>{value}</dd>
    </>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        padding: 24,
        textAlign: "center",
        background: bg,
        border: `1px dashed ${rule}`,
        borderRadius: 8,
        color: inkSoft,
        fontSize: 13,
        fontFamily: bodyFontStack,
      }}
    >
      {children}
    </div>
  );
}

function fmtDateRange(start: string | null, end: string | null): string {
  if (!start) return "No dates yet";
  const from = fmtDate(start);
  const to = end ? fmtDate(end) : from;
  return from === to ? from : `${from} – ${to}`;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

// Render the scheduled window on an event card. When start and end
// fall on the same calendar day, show "Sat May 16 · 9:00 AM – 1:30 PM"
// — readable at a glance. Cross-day windows include the date on both
// sides so the second day isn't ambiguous.
function fmtScheduledRange(start: Date, end: Date | null): string {
  const opts: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
  };
  const time = (d: Date) =>
    d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (!end) {
    return `${start.toLocaleDateString(undefined, opts)} · ${time(start)}`;
  }
  const sameDay = start.toDateString() === end.toDateString();
  if (sameDay) {
    return `${start.toLocaleDateString(undefined, opts)} · ${time(start)} – ${time(end)}`;
  }
  return `${start.toLocaleDateString(undefined, opts)} ${time(start)} → ${end.toLocaleDateString(undefined, opts)} ${time(end)}`;
}

// ─────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────

const pageH1Style: CSSProperties = {
  fontFamily: displayFontStack,
  fontSize: "clamp(22px, 3.5vw, 30px)",
  lineHeight: 1.05,
  letterSpacing: "-0.2px",
  margin: 0,
  color: ink,
};

const sectionH2Style: CSSProperties = {
  fontFamily: headingFontStack,
  fontSize: 16,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  margin: 0,
  color: ink,
};

// Every button here is at least 44px tall (tap target rule).
const outlineBtn: CSSProperties = {
  ...ctaSecondaryStyle,
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  padding: "0 14px",
  whiteSpace: "nowrap",
};

const quietBtn: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  padding: "0 14px",
  background: "transparent",
  color: ink,
  border: `1px solid ${inkMuted}`,
  borderRadius: 8,
  fontSize: 14,
  fontWeight: 500,
  cursor: "pointer",
  fontFamily: bodyFontStack,
  textDecoration: "none",
  whiteSpace: "nowrap",
};

const stagePrimaryStyle: CSSProperties = {
  ...ctaPrimaryStyle,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: 48,
  flex: "0 1 auto",
};

const toolRowStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 12,
  minHeight: 44,
  padding: "12px 16px",
  color: ink,
  fontSize: 14,
  textDecoration: "none",
};

const hintStyle: CSSProperties = { margin: 0, fontSize: 14, color: inkSoft };

function dangerBtn(busy: boolean): CSSProperties {
  return {
    ...quietBtn,
    background: dangerBg,
    color: dangerFg,
    border: `1px solid ${dangerFg}`,
    cursor: busy ? "not-allowed" : "pointer",
  };
}

// ─────────────────────────────────────────────────────────────────────
// Approve withdrawal modal
// ─────────────────────────────────────────────────────────────────────

function ApproveWithdrawalModal({
  withdrawal,
  amountStr,
  onAmountChange,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  withdrawal: PendingWithdrawal;
  amountStr: string;
  onAmountChange: (v: string) => void;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [busy, onCancel]);

  const playerName =
    [withdrawal.playerFirstName, withdrawal.playerLastName].filter(Boolean).join(" ") ||
    "Unknown player";
  const maxDollars = (withdrawal.eventFeeCents / 100).toFixed(2);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "var(--overlay)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 1000,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="approve-withdrawal-modal-title"
        style={{
          background: "var(--surface)",
          borderRadius: 8,
          padding: 24,
          maxWidth: 440,
          width: "100%",
          boxShadow: "0 10px 40px rgba(0,0,0,0.2)",
        }}
      >
        <h2
          id="approve-withdrawal-modal-title"
          style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 600 }}
        >
          Approve refund
        </h2>
        <p style={{ margin: "0 0 16px", fontSize: 13, color: inkSoft }}>
          {playerName} — {withdrawal.eventName}
        </p>

        <div style={{ fontSize: 13, color: inkSoft, marginBottom: 12, lineHeight: 1.5 }}>
          <div style={{ display: "flex", gap: 16, marginBottom: 8 }}>
            <span>
              Paid: <strong style={{ color: ink }}>${maxDollars}</strong>
            </span>
            <span>
              Entitled:{" "}
              <strong style={{ color: ink }}>
                {withdrawal.entitledRefundCents !== null
                  ? `$${(withdrawal.entitledRefundCents / 100).toFixed(2)}`
                  : "—"}
              </strong>
            </span>
          </div>
          {withdrawal.withdrawalReason && (
            <div style={{ fontStyle: "italic", color: inkMuted, marginBottom: 8 }}>
              "{withdrawal.withdrawalReason}"
            </div>
          )}
        </div>

        <label style={{ display: "block", marginBottom: 16 }}>
          <div
            style={{ fontSize: 13, fontWeight: 500, color: ink, marginBottom: 4 }}
          >
            Refund amount (max ${maxDollars})
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ fontSize: 14, color: inkSoft }}>$</span>
            <input
              type="number"
              min="0"
              max={maxDollars}
              step="0.01"
              value={amountStr}
              onChange={(e) => onAmountChange(e.target.value)}
              disabled={busy}
              style={{
                width: "100%",
                minHeight: 44,
                padding: "8px 10px",
                border: `1px solid ${error ? "#dc2626" : inkMuted}`,
                borderRadius: 6,
                fontSize: 14,
                fontFamily: "inherit",
                boxSizing: "border-box",
              }}
            />
          </div>
          {error && (
            <div
              style={{
                marginTop: 6,
                fontSize: 12,
                color: "#dc2626",
              }}
            >
              {error}
            </div>
          )}
        </label>

        <p style={{ margin: "0 0 16px", fontSize: 12, color: inkMuted }}>
          $0.00 approves the request with no refund (status stays "withdrawn").
          The server enforces the final cap.
        </p>

        <div
          style={{
            display: "flex",
            gap: 8,
            justifyContent: "flex-end",
          }}
        >
          <button
            onClick={onCancel}
            disabled={busy}
            style={{
              minHeight: 44,
              padding: "0 16px",
              background: "var(--surface)",
              color: "var(--text-muted)",
              border: `1px solid ${inkMuted}`,
              borderRadius: 6,
              fontSize: 13,
              cursor: busy ? "not-allowed" : "pointer",
              fontFamily: "inherit",
              opacity: busy ? 0.6 : 1,
            }}
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            style={{
              minHeight: 44,
              padding: "0 16px",
              background: busy ? inkMuted : ink,
              color: bg,
              border: "none",
              borderRadius: 6,
              fontSize: 13,
              fontWeight: 500,
              cursor: busy ? "not-allowed" : "pointer",
              fontFamily: "inherit",
              opacity: busy ? 0.7 : 1,
            }}
          >
            {busy ? "Processing…" : "Approve refund"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────
// Cancel tournament modal
// ─────────────────────────────────────────────────────────────────────

function CancelTournamentModal({
  reason,
  onReasonChange,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  reason: string;
  onReasonChange: (v: string) => void;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [busy, onCancel]);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "var(--overlay)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        zIndex: 1000,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cancel-tournament-modal-title"
        style={{
          background: "var(--surface)",
          borderRadius: 8,
          padding: 24,
          maxWidth: 480,
          width: "100%",
          boxShadow: "0 10px 40px rgba(0, 0, 0, 0.2)",
        }}
      >
        <h2
          id="cancel-tournament-modal-title"
          style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 600 }}
        >
          Cancel tournament?
        </h2>
        <div style={{ fontSize: 13, color: "#444", lineHeight: 1.5 }}>
          <p style={{ margin: "0 0 12px" }}>
            All paid registrations will be refunded per the cancellation policy.
            Every affected player will receive an email with their refund amount.
            This action cannot be undone.
          </p>
          {error && (
            <div
              style={{
                marginBottom: 12,
                padding: "8px 10px",
                background: dangerBg,
                border: `1px solid ${dangerFg}`,
                borderRadius: 6,
                color: dangerFg,
              }}
            >
              {error}
            </div>
          )}
          <label style={{ display: "block" }}>
            <div style={{ fontWeight: 500, marginBottom: 4 }}>
              Reason for cancellation (required)
            </div>
            <textarea
              value={reason}
              onChange={(e) => onReasonChange(e.target.value)}
              disabled={busy}
              rows={3}
              placeholder="e.g. The venue is no longer available due to a scheduling conflict."
              style={{
                width: "100%",
                padding: "8px 10px",
                border: `1px solid ${inkMuted}`,
                borderRadius: 6,
                fontSize: 13,
                fontFamily: "inherit",
                resize: "vertical",
                boxSizing: "border-box",
              }}
            />
          </label>
        </div>
        <div
          style={{
            marginTop: 20,
            display: "flex",
            gap: 8,
            justifyContent: "flex-end",
          }}
        >
          <button
            onClick={onCancel}
            disabled={busy}
            style={{
              minHeight: 44,
              padding: "0 16px",
              background: "var(--surface)",
              color: "var(--text-muted)",
              border: `1px solid ${inkMuted}`,
              borderRadius: 6,
              fontSize: 13,
              cursor: busy ? "not-allowed" : "pointer",
              fontFamily: "inherit",
              opacity: busy ? 0.6 : 1,
            }}
          >
            Keep tournament
          </button>
          <button
            onClick={onConfirm}
            disabled={busy || !reason.trim()}
            style={{
              minHeight: 44,
              padding: "0 16px",
              background: busy || !reason.trim() ? "var(--text-subtle)" : "var(--danger)",
              color: "var(--primary-contrast)",
              border: "none",
              borderRadius: 6,
              fontSize: 13,
              fontWeight: 500,
              cursor: busy || !reason.trim() ? "not-allowed" : "pointer",
              fontFamily: "inherit",
            }}
          >
            {busy ? "Cancelling…" : "Cancel tournament"}
          </button>
        </div>
      </div>
    </div>
  );
}

async function extractFnError(fnErr: unknown): Promise<string> {
  // No reply at all. It may still have gone through, and this can be a refund.
  if ((fnErr as { name?: string }).name === "FunctionsFetchError") return "No reply came back. Check your connection, then reload the page to see whether it went through.";
  const ctx = (fnErr as { context?: Response }).context;
  if (ctx) {
    try {
      const body = (await ctx.json()) as { error?: string };
      if (body.error) return body.error;
    } catch {
      /* fall through */
    }
  }
  return (fnErr as { message?: string }).message ?? "Unknown error.";
}

function courtChip(
  mine: boolean,
  ownedByOther: boolean,
  busy: boolean,
): CSSProperties {
  const chipBg = mine ? ink : ownedByOther ? cream : bg;
  const fg = mine ? bg : ownedByOther ? inkMuted : inkSoft;
  const border = mine
    ? ink
    : ownedByOther
      ? rule
      : inkMuted;
  return {
    minHeight: 44,
    minWidth: 44,
    padding: "0 12px",
    background: chipBg,
    color: fg,
    border: `1px solid ${border}`,
    borderRadius: 8,
    fontSize: 14,
    fontWeight: 500,
    cursor: busy || ownedByOther ? "not-allowed" : "pointer",
    fontFamily: bodyFontStack,
    opacity: busy ? 0.6 : 1,
  };
}
