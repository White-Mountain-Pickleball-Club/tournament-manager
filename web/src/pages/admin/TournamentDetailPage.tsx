import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { ConfirmModal } from "../../components/ConfirmModal";
import { StageHome, NeedsYou, NeedsRow } from "../../components/StageHome";
import { tdVars } from "../../components/tdTheme";
import { ArrowLeft } from "lucide-react";
import { ActionMenu, type ActionMenuItem } from "../../components/ActionMenu";
import {
  allTools,
  defaultStage,
  eventStageRank,
  parseStage,
  stageNote,
  type Stage,
  type Tool,
  type ToolContext,
} from "../../lib/tournamentStage";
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
  monoFontStack,
  dangerBg,
  dangerFg,
  successBg,
  successFg,
  warnBg,
  warnFg,
  infoBg,
  infoFg,
} from "../../lib/publicTheme";
import { useReturnPlace } from "../../hooks/useReturnPlace";
import { PlayerLink } from "../../components/PlayerLink";
import { ActionError } from "../../components/ActionError";
import { useResults } from "../../hooks/useResults";
import { refusal } from "../../lib/refused";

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
  const [needsError, setNeedsError] = useState(false);
  // The chosen stage lives in the URL (?stage=) so reload and Back keep it.
  const [searchParams, setSearchParams] = useSearchParams();
  useReturnPlace(!loading);
  // Why the page couldn't load or refresh. Never replaces a page that is showing.
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // Why an action was refused, kept where it was pressed: "tournament",
  // "needs", or "event:<id>". The page stays on screen.
  const [failures, setFailures] = useState<Record<string, string>>({});
  const fail = (where: string, message: string) => setFailures((p) => ({ ...p, [where]: message }));
  const clearFail = (where: string) =>
    setFailures((p) => {
      const rest = { ...p };
      delete rest[where];
      return rest;
    });
  const { say, notices } = useResults();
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

  const reload = useCallback(async () => {
    if (!org || !tournamentSlug) return;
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
    if (tErr) {
      setError(tErr.message);
      setLoading(false);
      return;
    }
    if (!tData) {
      setError("Tournament not found.");
      setLoading(false);
      return;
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

    setNeedsError(!!openCrRes.error || !!withdrawRes.error);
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

    if (evRes.error) {
      setError(evRes.error.message);
      setLoading(false);
      return;
    }
    if (regsRes.error) {
      setError(regsRes.error.message);
      setLoading(false);
      return;
    }
    if (courtsRes.error) {
      setError(courtsRes.error.message);
      setLoading(false);
      return;
    }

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
        const { error: trErr } = await supabase
          .from("tournaments")
          .update({ status: next })
          .eq("id", tData.id);
        if (!trErr) liveTournament = { ...tData, status: next };
      }
    }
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

  // Perform the status write. Kept separate from the gate so the override
  // confirm can call it directly.
  const applyEventStatus = async (eventId: string, status: EventStatus) => {
    setBusyAction(`status:${eventId}`);
    clearFail(`event:${eventId}`);
    const refused = refusal(
      await supabase.from("events").update({ status }).eq("id", eventId).select("id"),
    );
    setBusyAction(null);
    if (refused) {
      fail(`event:${eventId}`, `Couldn't change the event's status. ${refused.message}`);
      return;
    }
    say("Event status changed.", () => document.getElementById(`event-${eventId}`));
    await reload();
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
        setBusyAction(`status:${eventId}`);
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
    setBusyAction(`copy:${eventId}`);
    clearFail(`event:${eventId}`);
    const { data: src, error: fErr } = await supabase
      .from("events")
      .select("*")
      .eq("id", eventId)
      .single();
    if (fErr || !src) {
      setBusyAction(null);
      fail(`event:${eventId}`, `Couldn't copy the event. ${fErr?.message ?? "It could not be loaded."}`);
      return;
    }
    // Drop identity/timestamps; keep every other column as-is.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id: _id, created_at: _created, deleted_at: _deleted, ...rest } = src;
    const refused = refusal(
      await supabase
        .from("events")
        .insert({
          ...rest,
          name: `Copy of ${src.name}`,
          status: "draft",
        })
        .select("id"),
    );
    setBusyAction(null);
    if (refused) {
      fail(`event:${eventId}`, `Couldn't copy ${src.name}. ${refused.message}`);
      return;
    }
    say(`Copied ${src.name} as a draft.`);
    await reload();
  };

  // Soft-delete an event by setting deleted_at. Same pattern the rest
  // of the app uses (events are filtered by `is("deleted_at", null)`
  // everywhere). Match history, registrations, and event_courts stay
  // in the DB so the event can be recovered by clearing deleted_at —
  // only the dashboard hides it.
  const confirmDeleteEvent = async () => {
    if (!pendingDeleteEvent) return;
    setDeletingEvent(true);
    const gone = pendingDeleteEvent.event;
    clearFail(`event:${gone.id}`);
    const refused = refusal(
      await supabase
        .from("events")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", gone.id)
        .select("id"),
    );
    setDeletingEvent(false);
    setPendingDeleteEvent(null);
    if (refused) {
      // The event stays in the list, with the reason on its card.
      fail(`event:${gone.id}`, `Couldn't delete ${gone.name}. ${refused.message}`);
      return;
    }
    say(`Deleted ${gone.name}.`);
    await reload();
  };

  // Manual tournament-status transition. Auto-transitions to closed/
  // completed already happen inside reload(); this is for the buttons
  // in the header (Publish, Close registration, Cancel, Reopen, etc.).
  const setTournamentStatus = async (status: TournamentStatus) => {
    if (!t) return;
    setBusyAction("tstatus");
    clearFail("tournament");
    const refused = refusal(
      await supabase.from("tournaments").update({ status }).eq("id", t.id).select("id"),
    );
    setBusyAction(null);
    if (refused) {
      fail("tournament", `Couldn't change the tournament's status. ${refused.message}`);
      return;
    }
    say(`Tournament is now ${status}.`, () => document.getElementById("stage-home"));
    await reload();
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
    setCancelResult(data as CancelResult);
    setShowCancelModal(false);
    await reload();
  };

  const retryFailedRefunds = async () => {
    if (!t) return;
    setRetryBusy(true);
    const { data, error: fnErr } = await supabase.functions.invoke(
      "cancel-tournament",
      { body: { tournament_id: t.id, reason: cancelReason.trim() || "Retry" } },
    );
    setRetryBusy(false);
    if (fnErr) {
      fail("needs", `Couldn't retry the refunds. ${await extractFnError(fnErr)}`);
      return;
    }
    clearFail("needs");
    setCancelResult(data as CancelResult);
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
    await reload();
  };

  const submitDeny = async () => {
    if (!denyingWithdrawal) return;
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
      fail("needs", `Couldn't deny the refund. ${await extractFnError(fnErr)}`);
    } else clearFail("needs");
    setDenyingWithdrawal(null);
    await reload();
  };

  const toggleCourt = async (eventId: string, courtNumber: number) => {
    setBusyAction(`court:${eventId}:${courtNumber}`);
    clearFail(`event:${eventId}`);
    const existing = eventCourts.find(
      (c) => c.event_id === eventId && c.court_number === courtNumber,
    );
    const refused = refusal(
      existing
        ? await supabase
            .from("event_courts")
            .delete()
            .eq("event_id", eventId)
            .eq("court_number", courtNumber)
            .select("event_id")
        : await supabase
            .from("event_courts")
            .insert({ event_id: eventId, court_number: courtNumber })
            .select("event_id"),
    );
    setBusyAction(null);
    if (refused) {
      fail(`event:${eventId}`, `Couldn't ${existing ? "free" : "assign"} court ${courtNumber}. ${refused.message}`);
      return;
    }
    say(`Court ${courtNumber} ${existing ? "taken off" : "given to"} the event.`, () => document.getElementById(`event-${eventId}`));
    await reload();
  };

  if (!org) return null;
  if (loading)
    return <div style={{ color: inkMuted, fontSize: 14, fontFamily: bodyFontStack }}>Loading…</div>;
  const refresh = async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  };
  // Nothing to show yet: say why, with a way to try again.
  if (!t)
    return error ? (
      <div style={{ fontFamily: bodyFontStack }}>
        <ActionError message={error} onRetry={refresh} retrying={refreshing} />
      </div>
    ) : null;

  const venueCourtCount = t.locations?.court_count ?? null;
  const courts = Array.from(
    { length: venueCourtCount ?? 0 },
    (_, i) => i + 1,
  );

  const isAdmin = role === "owner" || role === "admin";
  const base = `/admin/${org.slug}/tournaments/${t.slug}`;
  const toolCtx: ToolContext = {
    base,
    publicPath: `/t/${org.slug}/${t.slug}`,
    status: t.status,
    isOwnerOrAdmin: isAdmin,
    acceptsDonations: !!t.accepts_donations,
    eventCount: events.length,
    changeRequests: openChangeRequestCount,
  };
  const tools = allTools(toolCtx);
  const nowStage = defaultStage(
    t.status,
    events.map((s) => s.event.status),
  );
  const urlStage = parseStage(searchParams.get("stage"));
  const stage: Stage = urlStage ?? nowStage;
  const failedRefunds = cancelResult?.failures.length ?? 0;
  const hasNeeds =
    (isAdmin && pendingWithdrawals.length > 0) ||
    (openChangeRequestCount ?? 0) > 0 ||
    (waitlisted > 0 && stage !== "signups") ||
    failedRefunds > 0 ||
    !!failures.needs;
  const shownEvents = events
    .map((s, i) => ({ s, i }))
    .sort(
      (a, b) =>
        eventStageRank(stage, a.s.event.status) - eventStageRank(stage, b.s.event.status) ||
        a.i - b.i,
    )
    .map((x) => x.s);

  // In-page tournament-status buttons (the tool list decides which show).
  const onToolAction = (a: NonNullable<Tool["action"]>) => {
    switch (a) {
      case "publish":
        return void setTournamentStatus("published");
      case "close":
        return void setTournamentStatus("closed");
      case "reopen-registration":
        return void setTournamentStatus("published");
      case "complete":
        return void setTournamentStatus("completed");
      case "reopen":
        return void setTournamentStatus("closed");
      case "reactivate":
        return void setTournamentStatus("draft");
      case "cancel":
        setCancelReason("");
        setCancelError(null);
        setShowCancelModal(true);
        return;
    }
  };

  const venueName = t.locations?.name || t.location_name || null;
  const liveCourts = new Set(
    events.filter((s) => s.event.status === "active" || s.event.status === "medal_round").flatMap((s) => s.courtNumbers),
  ).size;
  const note = stageNote(stage, {
    status: t.status,
    nowStage,
    isOwnerOrAdmin: isAdmin,
    hasVenue: !!t.location_id,
    eventStatuses: events.map((s) => s.event.status),
    liveCourts,
  });
  const chooseVenue = isAdmin ? (
    <>
      {" "}
      <Link to={`${base}/wizard`} className="td-lk" style={{ color: courtBlue }}>
        choose one
      </Link>
    </>
  ) : null;
  const newEventBtn = isAdmin ? (
    <Link to={`${base}/events/new`} className="td-bt">
      + New event
    </Link>
  ) : null;

  // Events, grouped for the stage. Wrap up splits what still needs checking
  // from what is checked; every other stage is one list.
  const evCard = (s: EventSummary) => (
    <EventCard
      key={s.event.id}
      stage={stage}
      tournamentStatus={t.status}
      summary={s}
      courts={courts}
      activeOwnerByCourt={activeOwnerByCourt}
      orgSlug={org.slug}
      tournamentSlug={t.slug}
      busyAction={busyAction}
      onSetStatus={setEventStatus}
      onToggleCourt={toggleCourt}
      onDelete={() => setPendingDeleteEvent(s)}
      onCopy={() => copyEvent(s.event.id)}
      canManage={isAdmin}
      failure={failures[`event:${s.event.id}`]}
    />
  );
  const eventGroups: { title: string; list: EventSummary[] }[] = [];
  const toCheck = shownEvents.filter((s) => s.event.status === "complete");
  const checked = shownEvents.filter((s) => s.event.status === "verified");
  if (stage === "wrapup" && (toCheck.length > 0 || checked.length > 0)) {
    const rest = shownEvents.filter((s) => s.event.status !== "complete" && s.event.status !== "verified");
    if (toCheck.length) eventGroups.push({ title: `Results to check (${toCheck.length})`, list: toCheck });
    if (rest.length) eventGroups.push({ title: `Not finished (${rest.length})`, list: rest });
    if (checked.length) eventGroups.push({ title: `Checked (${checked.length})`, list: checked });
  } else {
    eventGroups.push({ title: `Events (${events.length})`, list: shownEvents });
  }
  const checklist = [
    { done: true, text: `Dates: ${fmtDate(t.starts_at)}${t.ends_at && fmtDate(t.ends_at) !== fmtDate(t.starts_at) ? ` – ${fmtDate(t.ends_at)}` : ""}` },
    { done: events.length > 0, text: events.length ? `Events: ${events.length}` : "Events: none yet" },
    { done: true, text: `Entry fee: ${compactTierPriceLabel(tiers)}` },
    { done: !!t.location_id, text: venueName ? `Venue: ${venueName}` : "Venue: not chosen yet", link: !t.location_id },
  ];
  const allDone = checklist.every((c) => c.done);

  return (
    <div className="td-page" style={{ fontFamily: bodyFontStack, color: ink, ...tdVars }}>
      {notices}
      <div className="td-sub">
        <Link to={`/admin/${org.slug}/tournaments`} className="td-ib" aria-label="Back to tournaments">
          <ArrowLeft size={22} aria-hidden="true" />
        </Link>
        <div>
          <h1>{t.name}</h1>
          <p>
            {org.name} · {TOURNAMENT_STATUS_LABEL[t.status]}
          </p>
        </div>
      </div>

      <StageHome
        stage={stage}
        nowStage={nowStage}
        onStage={(next) =>
          setSearchParams(
            (prev) => {
              const n = new URLSearchParams(prev);
              if (next === nowStage && !parseStage(prev.get("stage"))) n.delete("stage");
              else n.set("stage", next);
              return n;
            },
            { replace: true },
          )
        }
        tools={tools}
        ctx={toolCtx}
        facts={{ hasVenue: !!t.location_id, eventCount: events.length, playerCount: totalPlayers, waitlisted }}
        busy={busyAction === "tstatus"}
        onAction={onToolAction}
      />

      {error && <ActionError message={error} onRetry={refresh} retrying={refreshing} />}
      {failures.tournament && <ActionError message={failures.tournament} />}

      <NeedsYou empty={!hasNeeds} error={needsError}>
        {isAdmin && pendingWithdrawals.length > 0 && (
      <div style={{ marginTop: 4 }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: ink, margin: "6px 0" }}>
          Pending refund requests ({pendingWithdrawals.length})
        </div>
        <div style={{ border: `1px solid ${warnFg}`, borderRadius: 8, overflow: "hidden", background: bg }}>
          {pendingWithdrawals.map((wd, i) => (
            <WithdrawalRow
              key={wd.id}
              wd={wd}
              first={i === 0}
              onApprove={() => openApproveModal(wd)}
              onDeny={() => setDenyingWithdrawal(wd)}
            />
          ))}
        </div>
      </div>
        )}
        {(openChangeRequestCount ?? 0) > 0 && (
      <NeedsRow
        count={openChangeRequestCount ?? 0}
        to={`/admin/${org.slug}/tournaments/${t.slug}/change-requests`}
        label={`open change request${openChangeRequestCount === 1 ? "" : "s"}`}
        linkLabel="Review"
      />
        )}
        {waitlisted > 0 && stage !== "signups" && (
      <NeedsRow
        count={waitlisted}
        to={`/admin/${org.slug}/tournaments/${t.slug}/waitlist`}
        label={`waitlisted player${waitlisted === 1 ? "" : "s"}`}
        linkLabel="Open waitlist"
      />
        )}
        {failures.needs && <ActionError message={failures.needs} />}
        {failedRefunds > 0 && cancelResult && (
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", minHeight: 44, fontSize: 14, color: dangerFg }}>
        <strong>{failedRefunds}</strong>
        <span style={{ flex: 1, minWidth: 120 }}>refund{failedRefunds === 1 ? "" : "s"} failed after the cancel</span>
        <button
          type="button"
          onClick={retryFailedRefunds}
          disabled={retryBusy}
          className="td-bt q"
          style={{ opacity: retryBusy ? 0.6 : 1 }}
        >
          {retryBusy ? "Retrying…" : "Retry failed refunds"}
        </button>
      </div>
        )}
      </NeedsYou>

      {/* Cancellation result — shown after a successful cancel or retry */}
      {cancelResult && (
        <div
          style={{
            marginTop: 16,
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
            <div style={{ marginTop: 8, color: dangerFg }}>
              {cancelResult.failures.length} refund
              {cancelResult.failures.length === 1 ? "" : "s"} failed — retry
              from “Needs you” above.
            </div>
          )}
        </div>
      )}


      {note && (
        <section className="td-note" aria-label="Where this tournament is">
          <h2>{note.heading}</h2>
          {note.text && (
            <p>
              {note.text}
              {note.venueLink && !t.location_id && (
                <>
                  {" "}
                  No venue yet:{chooseVenue ?? " ask an owner or admin to choose one."}
                </>
              )}
            </p>
          )}
        </section>
      )}
      {stage === "build" && t.status !== "cancelled" && (
        <section className="td-note" aria-label="Setup checklist">
          <h2>{allDone ? (t.status === "draft" ? "Ready to publish" : "Everything is filled in") : "Finish setting up"}</h2>
          {allDone && t.status === "draft" && <p>You check everything once more before it goes public.</p>}
          <ul className="td-ck">
            {checklist.map((c) => (
              <li key={c.text}>
                <i className={c.done ? "d" : ""} aria-hidden="true">
                  {c.done ? "✓" : ""}
                </i>
                <span>
                  {c.text}
                  {c.link && chooseVenue}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="td-cols">
        <div>
          {events.length === 0 ? (
            <section className="td-gr">
              <div className="td-eh">
                <h2>Events (0)</h2>
              </div>
              <div className="td-em">
                <p>No events yet. Add one to start registering teams.</p>
                {newEventBtn}
              </div>
            </section>
          ) : (
            eventGroups.map((g) => (
              <section key={g.title} className="td-gr">
                <div className="td-eh">
                  <h2>{g.title}</h2>
                  {stage === "build" && g === eventGroups[0] && newEventBtn}
                </div>
                {g.list.map(evCard)}
              </section>
            ))
          )}
        </div>

        <section className="td-dt" aria-label="Details">
          <h2>Details</h2>
          <dl>
            <dt>Dates</dt>
            <dd>
              {fmtDate(t.starts_at)} – {fmtDate(t.ends_at)}
            </dd>
            <dt>Entry fee</dt>
            <dd>{compactTierPriceLabel(tiers)}</dd>
            <dt>Venue</dt>
            <dd>{venueName || "—"}</dd>
            <dt>Address</dt>
            <dd>{t.locations?.address || t.location_address || "—"}</dd>
            <dt>Courts at venue</dt>
            <dd>
              {venueCourtCount != null ? (
                `${venueCourtCount} court${venueCourtCount === 1 ? "" : "s"}`
              ) : t.location_id != null ? (
                <>
                  Not set —{" "}
                  <Link to={`/admin/${org.slug}/locations`} className="td-lk" style={{ color: courtBlue }}>
                    add it on the venue
                  </Link>
                </>
              ) : (
                <>No venue{chooseVenue && <> —{chooseVenue}</>}</>
              )}
            </dd>
          </dl>
          <p className="td-desc">{t.description || "No description."}</p>
          {!isAdmin && <p className="td-desc">Owners and admins can change this.</p>}
        </section>
      </div>

      {pendingDeleteEvent && (
        <ConfirmModal
          title={`Delete "${pendingDeleteEvent.event.name}"?`}
          body={
            <div>
              The event will disappear from the dashboard. Match history,
              standings, and team registrations stay in the database — if
              this turns out to be a mistake, an admin can restore the
              event by clearing its <code>deleted_at</code> column.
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
            busyAction === `status:${startGate.eventId}` ? "Starting…" : "Start anyway"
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
  stage,
  tournamentStatus,
  summary,
  courts,
  activeOwnerByCourt,
  orgSlug,
  tournamentSlug,
  busyAction,
  onSetStatus,
  onToggleCourt,
  onDelete,
  onCopy,
  canManage,
  failure,
}: {
  stage: Stage;
  tournamentStatus: TournamentStatus;
  summary: EventSummary;
  courts: number[];
  activeOwnerByCourt: Map<number, string>;
  orgSlug: string;
  tournamentSlug: string;
  busyAction: string | null;
  onSetStatus: (eventId: string, status: EventStatus) => Promise<void>;
  onToggleCourt: (eventId: string, courtNumber: number) => Promise<void>;
  onDelete: () => void;
  onCopy: () => void;
  /** Owners and admins only: the database refuses event changes from staff. */
  canManage: boolean;
  /** Why the last change to this event was refused. */
  failure?: string;
}) {
  const { event, teamCount, courtNumbers } = summary;
  const claimed = new Set(courtNumbers);
  const eventBase = `/admin/${orgSlug}/tournaments/${tournamentSlug}/events/${event.id}`;
  const statusBusy = busyAction === `status:${event.id}`;
  const live = event.status === "active" || event.status === "medal_round";
  const setupable = event.status === "draft" || event.status === "ready";
  const cancelled = tournamentStatus === "cancelled";
  const showCourts = stage === "setup" || stage === "run";
  // Courts disclosure: open by default on Set up, closed elsewhere; an
  // explicit tap wins.
  const [courtsToggle, setCourtsToggle] = useState<boolean | null>(null);
  const courtsOpen = courtsToggle ?? stage === "setup";
  const startOff = teamCount < 2;

  // What the card offers at this stage (the first button leads).
  const openBtn = (label: string) => (
    <Link key="open" to={eventBase} className="td-bt">
      {label}
    </Link>
  );
  const startBtn = () =>
    startOff ? (
      <button key="start" type="button" className="td-bt" disabled>
        Set up &amp; start
      </button>
    ) : (
      <Link
        key="start"
        to={`${eventBase}?wizard=1`}
        className="td-bt"
        title="Guided setup: mark ready, confirm teams & settings, build the bracket, and start the event."
      >
        Set up &amp; start
      </Link>
    );
  const courtsBtn = () => (
    <button
      key="courts"
      type="button"
      className="td-bt q"
      aria-expanded={courtsOpen}
      aria-controls={`courts-${event.id}`}
      onClick={() => setCourtsToggle(!courtsOpen)}
    >
      Courts ({claimed.size})
    </button>
  );
  const buttons: ReactNode[] = [];
  let hasOpen = false;
  let hasResume = false;
  let hasVerify = false;
  const push = (n: ReactNode) => buttons.push(n);
  if (stage === "build") {
    if (canManage)
      push(
        <Link key="edit" to={`${eventBase}/edit`} className="td-bt">
          Edit
        </Link>,
      );
    else {
      push(openBtn("Open event"));
      hasOpen = true;
    }
  } else if (stage === "signups") {
    push(openBtn("Open event"));
    hasOpen = true;
  } else if (stage === "setup") {
    if (canManage && setupable) {
      push(startBtn());
      push(courtsBtn());
    } else {
      push(openBtn("Open event"));
      hasOpen = true;
    }
  } else if (stage === "run") {
    if (live) {
      push(openBtn("Open live event"));
      hasOpen = true;
      push(courtsBtn());
    } else if (canManage && event.status === "on_hold") {
      push(
        <button key="resume" type="button" className="td-bt" disabled={statusBusy} onClick={() => void onSetStatus(event.id, "active")}>
          Resume
        </button>,
      );
      hasResume = true;
      push(
        <Link key="open" to={eventBase} className="td-bt q">
          Open event
        </Link>,
      );
      hasOpen = true;
      push(courtsBtn());
    } else if (canManage && setupable) {
      push(startBtn());
      push(courtsBtn());
    } else {
      push(openBtn("Open event"));
      hasOpen = true;
    }
  } else {
    if (canManage && event.status === "complete") {
      push(
        <button key="verify" type="button" className="td-bt" disabled={statusBusy} onClick={() => void onSetStatus(event.id, "verified")}>
          Verify
        </button>,
      );
      hasVerify = true;
      push(
        <Link key="open" to={eventBase} className="td-bt q">
          Open event
        </Link>,
      );
    } else push(openBtn("Open event"));
    hasOpen = true;
  }
  // Every button after the first is the quieter style.
  const styled = buttons.map((b, i) =>
    i === 0 || !isValidElement<{ className?: string }>(b)
      ? b
      : cloneElement(b, { className: `td-bt q` }),
  );

  const moreItems: ActionMenuItem[] = [];
  if (!hasOpen)
    moreItems.push({
      kind: "link",
      label: "Open event",
      render: (p) => (
        <Link to={eventBase} role={p.role} onClick={p.onClick} style={p.style}>
          Open event
        </Link>
      ),
    });
  if (!hasResume && event.status === "on_hold")
    moreItems.push({ kind: "action", label: "Resume", disabled: statusBusy, onSelect: () => void onSetStatus(event.id, "active") });
  if (!hasVerify && event.status === "complete")
    moreItems.push({ kind: "action", label: "Verify", disabled: statusBusy, onSelect: () => void onSetStatus(event.id, "verified") });
  if (live) {
    moreItems.push({ kind: "action", label: "Pause", disabled: statusBusy, onSelect: () => void onSetStatus(event.id, "on_hold") });
    moreItems.push({ kind: "action", label: "Mark complete", disabled: statusBusy, onSelect: () => void onSetStatus(event.id, "complete") });
  }
  if (event.status === "complete")
    moreItems.push({ kind: "action", label: "Reopen", disabled: statusBusy, onSelect: () => void onSetStatus(event.id, "active") });
  if (event.status === "verified")
    moreItems.push({ kind: "action", label: "Unverify", disabled: statusBusy, onSelect: () => void onSetStatus(event.id, "complete") });
  moreItems.push({
    kind: "link",
    label: "Edit",
    render: (p) => (
      <Link to={`${eventBase}/edit`} role={p.role} onClick={p.onClick} style={p.style}>
        Edit
      </Link>
    ),
  });
  moreItems.push({
    kind: "action",
    label: busyAction === `copy:${event.id}` ? "Copying…" : "Copy",
    disabled: busyAction === `copy:${event.id}`,
    onSelect: onCopy,
  });
  moreItems.push({ kind: "separator" });
  moreItems.push({ kind: "action", label: "Delete", danger: true, onSelect: onDelete });

  // If the event has a scheduled start, derive the end from the same
  // estimator math the schedule page uses, so the two views agree.
  const scheduledStart = event.scheduled_start_at ? new Date(event.scheduled_start_at) : null;
  const scheduledEnd = (() => {
    if (!scheduledStart || teamCount < 2) return null;
    const { totalMinutes } = estimateEvent(event, teamCount, courtNumbers.length);
    return new Date(scheduledStart.getTime() + totalMinutes * 60_000);
  })();
  const teams = `${teamCount} ${teamCount === 1 ? "team" : "teams"}`;
  const courtsText = courtNumbers.length > 0 ? `${courtNumbers.length} ${courtNumbers.length === 1 ? "court" : "courts"}` : "no courts yet";
  const line =
    stage === "build"
      ? `${event.format} · ${event.gender} · ${event.bracket_type.replace("_", " ")}`
      : stage === "signups"
        ? event.max_teams
          ? `${teamCount} of ${event.max_teams} teams in`
          : `${teams} in`
        : stage === "wrapup"
          ? teams
          : `${teams} · ${courtsText}`;
  const full = !!event.max_teams && teamCount >= event.max_teams;
  const chips = eligibilityChips(event);

  return (
    <article id={`event-${event.id}`} className="td-ev">
      <div>
        <h3>{event.name}</h3>{" "}
        {stage === "signups" && tournamentStatus === "published" ? (
          <OpenFullBadge full={full} />
        ) : (
          <EventStatusBadge status={event.status} />
        )}
        <p>{line}</p>
        {scheduledStart && <p className="td-w">{fmtScheduledRange(scheduledStart, scheduledEnd)}</p>}
        {stage === "signups" && event.max_teams ? (
          <div
            className="td-pb"
            role="progressbar"
            aria-label="Teams in"
            aria-valuemin={0}
            aria-valuemax={event.max_teams}
            aria-valuenow={Math.min(teamCount, event.max_teams)}
          >
            <i style={{ width: `${Math.min(100, Math.round((teamCount / event.max_teams) * 100))}%` }} />
          </div>
        ) : null}
        {chips.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
            {chips.map((c) => (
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
        {canManage && setupable && startOff && showCourts && !cancelled && (
          <p style={{ fontSize: 13, color: inkMuted }}>Add at least 2 teams first.</p>
        )}
      </div>

      <div className="td-ac">
        {styled}
        {canManage && <ActionMenu triggerClassName="td-bt q" items={moreItems} />}
      </div>
      {failure && (
        <div className="td-fail">
          <ActionError message={failure} />
        </div>
      )}

      {showCourts && courtsOpen && (
        <div id={`courts-${event.id}`} className="td-courts" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 12 }}>
          {!canManage ? (
            <span style={{ color: inkSoft, fontSize: 13 }}>
              {courtNumbers.length > 0
                ? `Courts ${[...courtNumbers].sort((a, b) => a - b).join(", ")}`
                : "No courts assigned yet."}
            </span>
          ) : courts.length === 0 ? (
            <span style={{ color: inkMuted, fontSize: 13 }}>
              Set a court count on this tournament's venue to assign courts.
            </span>
          ) : (
            courts.map((n) => {
              const mine = claimed.has(n);
              const ownedByOther =
                !mine && activeOwnerByCourt.has(n) && activeOwnerByCourt.get(n) !== event.id;
              const busy = busyAction === `court:${event.id}:${n}`;
              return (
                <button
                  key={n}
                  onClick={() => onToggleCourt(event.id, n)}
                  disabled={busy || ownedByOther}
                  aria-pressed={mine}
                  style={courtChip(mine, ownedByOther, busy)}
                >
                  Court {n}
                  {ownedByOther ? " · In use by another event" : ""}
                </button>
              );
            })
          )}
        </div>
      )}
    </article>
  );
}

function OpenFullBadge({ full }: { full: boolean }) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        background: full ? successBg : cream,
        color: full ? successFg : inkSoft,
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 600,
        textTransform: "uppercase",
        letterSpacing: "0.04em",
        fontFamily: headingFontStack,
      }}
    >
      {full ? "Full" : "Open"}
    </span>
  );
}

function WithdrawalRow({
  wd,
  first,
  onApprove,
  onDeny,
}: {
  wd: PendingWithdrawal;
  first: boolean;
  onApprove: () => void;
  onDeny: () => void;
}) {
  const playerName =
    [wd.playerFirstName, wd.playerLastName].filter(Boolean).join(" ") || "Unknown player";
  return (
    <div
      style={{
        padding: "12px 14px",
        borderTop: first ? "none" : `1px solid ${warnFg}`,
        display: "flex",
        gap: 12,
        alignItems: "start",
        flexWrap: "wrap",
      }}
    >
      <div style={{ flex: "1 1 100%", minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 14, color: ink }}>
          <PlayerLink playerId={wd.playerId} name={playerName} tap />
        </div>
        <div style={{ fontSize: 13, color: inkSoft, marginTop: 2 }}>{wd.eventName}</div>
        <div style={{ fontSize: 12, color: inkMuted, marginTop: 4, display: "flex", gap: 12, flexWrap: "wrap" }}>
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
            <span>{wd.daysToStart === 0 ? "Tournament today" : `${wd.daysToStart}d to start`}</span>
          )}
          <span>Requested {wd.requestedDaysAgo === 0 ? "today" : `${wd.requestedDaysAgo}d ago`}</span>
        </div>
        {wd.withdrawalReason && (
          <div style={{ marginTop: 6, fontSize: 13, color: inkSoft, fontStyle: "italic" }}>
            "{wd.withdrawalReason}"
          </div>
        )}
      </div>
      <div style={{ display: "flex", gap: 8, flex: "1 1 100%" }}>
        <button onClick={onApprove} className="td-bt" style={{ flex: 1 }}>
          Approve
        </button>
        <button onClick={onDeny} className="td-bt q" style={{ flex: 1 }}>
          Deny
        </button>
      </div>
    </div>
  );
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

const TOURNAMENT_STATUS_LABEL: Record<TournamentStatus, string> = {
  draft: "Draft",
  published: "Published",
  closed: "Registration closed",
  completed: "Completed",
  cancelled: "Cancelled",
};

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
                padding: "8px 10px",
                border: `1px solid ${error ? "#dc2626" : "#d1d5db"}`,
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
              padding: "8px 16px",
              background: "var(--surface)",
              color: "var(--text-muted)",
              border: "1px solid var(--border)",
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
              padding: "8px 16px",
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
                border: "1px solid #d1d5db",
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
              padding: "8px 16px",
              background: "var(--surface)",
              color: "var(--text-muted)",
              border: "1px solid var(--border)",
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
              padding: "8px 16px",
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
      : creamDeep;
  return {
    padding: "0 12px",
    minHeight: 44,
    background: chipBg,
    color: fg,
    border: `1px solid ${border}`,
    borderRadius: 4,
    fontSize: 12,
    fontWeight: 500,
    cursor: busy || ownedByOther ? "not-allowed" : "pointer",
    fontFamily: bodyFontStack,
    opacity: busy ? 0.6 : 1,
  };
}
