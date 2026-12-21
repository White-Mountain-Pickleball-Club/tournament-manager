import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { ConfirmModal } from "../../components/ConfirmModal";
import {
  PlayerPicker,
  emptySelection,
  type PlayerSelection,
} from "../../components/PlayerPicker";
import { createOrgContact } from "../../lib/orgContacts";
import {
  RegistrationEditorModal,
  type EditableRegistration,
} from "../../components/RegistrationEditorModal";
import {
  withdrawRegistration,
  renumberWaitlist,
  takeBackWaitlistOffer,
  nextWaitlistPosition,
} from "../../lib/registrations";
import { ArrowUpToLine, ChevronDown, ChevronUp } from "lucide-react";
import { displayHeading, fieldLabel, readFnError } from "./contactsUi";
import {
  ink,
  inkSoft,
  inkMuted,
  cream,
  rule,
  ruleSoft,
  courtGreen,
  bodyFontStack,
  ctaPrimaryStyle,
  ctaPrimaryDisabledStyle,
  ctaSecondaryStyle,
  ghostButtonStyle,
  inlineActionStyle,
  inputStyle,
  statusPanelStyle,
  warnBg,
  warnFg,
} from "../../lib/publicTheme";
import type { Database } from "../../types/supabase";
import { useReturnPlace } from "../../hooks/useReturnPlace";
import { PlayerLink } from "../../components/PlayerLink";

// Waitlist view for ONE tournament: every event's queue in order, with
// capacity, contact details, and everything an organizer does with it — add
// someone who asked, reorder the line, edit a waiting registration (change
// player, partner, or move to another event's waitlist — the shared
// RegistrationEditorModal), offer an open spot (emails the player via
// offer-waitlist-spot), take an unpaid offer back, and remove someone.
// A waiting doubles pair is ONE entry that moves together.

type RegStatus = Database["public"]["Enums"]["registration_status"];

type Tournament = { id: string; name: string; slug: string };

type EventRow = {
  id: string;
  name: string;
  format: string;
  max_teams: number | null;
  scheduled_start_at: string | null;
};

type Reg = {
  id: string;
  event_id: string;
  player_id: string;
  status: RegStatus;
  partner_status: Database["public"]["Enums"]["partner_status"];
  partner_registration_id: string | null;
  event_fee_cents: number;
  waitlist_position: number | null;
  registered_at: string;
  players: {
    id: string;
    first_name: string | null;
    last_name: string | null;
    email: string | null;
    phone: string | null;
  } | null;
};

const ACTIVE: RegStatus[] = ["paid", "pending_payment"];
const WAITING: RegStatus[] = ["waitlisted", "waitlisted_pending_payment"];

export default function TournamentWaitlistPage() {
  const { org } = useCurrentOrg();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();

  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [regs, setRegs] = useState<Reg[]>([]);
  // "eventId|playerId" for registrants with a pending (held) partner invite.
  const [heldInvites, setHeldInvites] = useState<Set<string>>(new Set());
  // Event ids that is_event_full() says are full — the same answer players get.
  const [fullEvents, setFullEvents] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  useReturnPlace(!loading);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  // Bump to refetch after an add / offer / remove (same pattern as Attendees).
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!org || !tournamentSlug) return;
    let cancelled = false;
    (async () => {
      const { data: t, error: tErr } = await supabase
        .from("tournaments")
        .select("id, name, slug")
        .eq("organization_id", org.id)
        .eq("slug", tournamentSlug)
        .is("deleted_at", null)
        .maybeSingle();
      if (cancelled) return;
      if (tErr) {
        setError(tErr.message);
        setLoading(false);
        return;
      }
      if (!t) {
        setError("Tournament not found.");
        setLoading(false);
        return;
      }
      const [evRes, regRes] = await Promise.all([
        supabase
          .from("events")
          .select("id, name, format, max_teams, scheduled_start_at")
          .eq("tournament_id", t.id)
          .is("deleted_at", null)
          .order("name"),
        supabase
          .from("event_registrations")
          .select(
            "id, event_id, player_id, status, partner_status, partner_registration_id, event_fee_cents, waitlist_position, registered_at, players!event_registrations_player_id_fkey(id, first_name, last_name, email, phone), events!inner(tournament_id)",
          )
          .eq("events.tournament_id", t.id)
          .is("deleted_at", null)
          .in("status", [...ACTIVE, ...WAITING]),
      ]);
      if (cancelled) return;
      if (evRes.error || regRes.error) {
        setError(
          evRes.error?.message ??
            regRes.error?.message ??
            "Could not load the waitlist.",
        );
        setLoading(false);
        return;
      }
      // Pending outbound partner invites are held until the registrant pays
      // (create-payment-intent / stripe-webhook sendDeferredInvites). Look them
      // up so the row can say so instead of looking like an unsent invite.
      const eventIds = ((evRes.data ?? []) as EventRow[]).map((e) => e.id);
      const held = new Set<string>();
      if (eventIds.length > 0) {
        const { data: inviteRows } = await supabase
          .from("partner_invites")
          .select("event_id, inviter_player_id")
          .eq("status", "pending")
          .in("event_id", eventIds);
        for (const i of inviteRows ?? []) {
          held.add(`${i.event_id}|${i.inviter_player_id}`);
        }
      }
      const fullness = await Promise.all(
        eventIds.map(async (id) => {
          const { data } = await supabase.rpc("is_event_full", {
            p_event_id: id,
          });
          return [id, data === true] as const;
        }),
      );
      if (cancelled) return;
      setFullEvents(new Set(fullness.filter(([, f]) => f).map(([id]) => id)));
      setHeldInvites(held);
      setTournament(t);
      setEvents((evRes.data ?? []) as EventRow[]);
      setRegs((regRes.data ?? []) as unknown as Reg[]);
      setError(null);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [org, tournamentSlug, reloadKey]);

  const regsByEvent = useMemo(() => {
    const m = new Map<string, Reg[]>();
    for (const r of regs) {
      const list = m.get(r.event_id) ?? [];
      list.push(r);
      m.set(r.event_id, list);
    }
    return m;
  }, [regs]);

  const totalWaiting = useMemo(
    () =>
      new Set(
        regs.filter((r) => WAITING.includes(r.status)).map((r) => r.player_id),
      ).size,
    [regs],
  );

  if (!org) return null;
  if (error) {
    return (
      <div style={{ fontFamily: bodyFontStack, color: ink }}>
        <div style={statusPanelStyle("danger")} role="alert">
          {error}
        </div>
      </div>
    );
  }
  if (loading || !tournament)
    return <div style={{ color: inkMuted }}>Loading…</div>;

  const base = `/admin/${org.slug}/tournaments/${tournament.slug}`;
  const q = filter.trim().toLowerCase();

  return (
    <div style={{ fontFamily: bodyFontStack, color: ink }}>
      <p style={{ margin: "0 0 6px", fontSize: 13 }}>
        <Link to={base} style={{ color: inkSoft }}>
          ← {tournament.name}
        </Link>
      </p>
      <h1 style={displayHeading}>Waitlist</h1>
      <p
        style={{
          color: inkSoft,
          fontSize: 15,
          margin: "0 0 18px",
          maxWidth: 620,
          lineHeight: 1.55,
        }}
      >
        <strong>{totalWaiting}</strong> player{totalWaiting === 1 ? "" : "s"}{" "}
        waiting across {events.length} event{events.length === 1 ? "" : "s"}.
        Offer a spot, edit, reorder or remove anyone in line, or take back an
        offer that hasn't been paid. An offered player gets an email with a
        link to pay and claim the spot.
      </p>

      {notice && (
        <div
          style={{ ...statusPanelStyle("success"), marginBottom: 16 }}
          role="status"
        >
          {notice}
        </div>
      )}

      <input
        type="search"
        placeholder="Search name, email, phone…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        style={{ ...inputStyle, maxWidth: 320, marginBottom: 20 }}
        aria-label="Search the waitlist"
      />

      {events.length === 0 && (
        <div
          style={{
            border: `1px dashed ${rule}`,
            borderRadius: 10,
            padding: 28,
            textAlign: "center",
            color: inkMuted,
            background: cream,
          }}
        >
          This tournament has no events yet.
        </div>
      )}

      {events.map((ev) => (
        <EventQueue
          key={ev.id}
          event={ev}
          regs={regsByEvent.get(ev.id) ?? []}
          heldInvites={heldInvites}
          full={fullEvents.has(ev.id)}
          tournamentName={tournament.name}
          orgId={org.id}
          filter={q}
          onChanged={(msg) => {
            setNotice(msg);
            setReloadKey((k) => k + 1);
          }}
        />
      ))}
    </div>
  );
}

// ── One event's queue ───────────────────────────────────────────────

// One place in line: a single registrant, or a confirmed doubles pair who are
// both waiting in the same state (they share a number and move together).
type Entry = { key: string; regs: Reg[]; lead: Reg };

function buildEntries(waiting: Reg[]): Entry[] {
  const byId = new Map(waiting.map((r) => [r.id, r]));
  const used = new Set<string>();
  const out: Entry[] = [];
  for (const r of waiting) {
    if (used.has(r.id)) continue;
    used.add(r.id);
    const p = r.partner_registration_id
      ? byId.get(r.partner_registration_id)
      : undefined;
    if (p && !used.has(p.id) && p.status === r.status) {
      used.add(p.id);
      out.push({ key: r.id, regs: [r, p], lead: r });
    } else {
      out.push({ key: r.id, regs: [r], lead: r });
    }
  }
  return out;
}

function EventQueue({
  event,
  regs,
  heldInvites,
  full,
  tournamentName,
  orgId,
  filter,
  onChanged,
}: {
  event: EventRow;
  regs: Reg[];
  heldInvites: Set<string>;
  full: boolean;
  tournamentName: string;
  orgId: string;
  filter: string;
  onChanged: (msg: string) => void;
}) {
  const isDoubles = event.format === "doubles";
  const active = regs.filter((r) => ACTIVE.includes(r.status));
  const activeTeams = isDoubles ? Math.ceil(active.length / 2) : active.length;
  const capLabel =
    event.max_teams != null
      ? `${activeTeams} of ${event.max_teams} ${isDoubles ? "teams" : "players"}`
      : `${activeTeams} ${isDoubles ? "teams" : "players"} · no cap`;

  const sorted = regs
    .filter((r) => WAITING.includes(r.status))
    .sort((a, b) => {
      const ap = a.waitlist_position ?? Number.MAX_SAFE_INTEGER;
      const bp = b.waitlist_position ?? Number.MAX_SAFE_INTEGER;
      return ap - bp || a.registered_at.localeCompare(b.registered_at);
    });
  // Offered spots sit above the line (they're out of it until paid or taken back).
  const offered = buildEntries(
    sorted.filter((r) => r.status === "waitlisted_pending_payment"),
  );
  const line = buildEntries(sorted.filter((r) => r.status === "waitlisted"));
  const waitingCount = offered.length + line.length;

  const matches = (e: Entry) =>
    !filter ||
    e.regs.some((r) => {
      const p = r.players;
      return `${p?.first_name ?? ""} ${p?.last_name ?? ""} ${p?.email ?? ""} ${p?.phone ?? ""}`
        .toLowerCase()
        .includes(filter);
    });

  const [adding, setAdding] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Entry | null>(null);
  const [takingBack, setTakingBack] = useState<Entry | null>(null);
  const [editing, setEditing] = useState<EditableRegistration | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusyKey(key);
    setRowError(null);
    try {
      const msg = await fn();
      if (msg) onChanged(msg);
    } catch (e) {
      setRowError((e as { message?: string })?.message ?? "Something went wrong.");
    } finally {
      setBusyKey(null);
    }
  };

  const offer = (e: Entry) =>
    run(e.key, async () => {
      const { data, error } = await supabase.functions.invoke(
        "offer-waitlist-spot",
        { body: { registrationId: e.lead.id } },
      );
      if (error) throw new Error(await readFnError(error));
      const d = data as { emailed?: boolean; email?: string; detail?: string };
      const name = entryName(e);
      return d?.emailed
        ? `Spot offered to ${name} — emailed ${d.email}.`
        : `Spot reserved for ${name}, but no email went out (${d?.detail ?? "unknown reason"}). Reach them another way.`;
    });

  // Move one entry to a new index in the line, then renumber 1..n.
  const moveTo = (e: Entry, to: number) =>
    run(e.key, async () => {
      const next = line.filter((x) => x.key !== e.key);
      next.splice(Math.max(0, Math.min(to, next.length)), 0, e);
      await renumberWaitlist(
        next.map((x) => ({
          regIds: x.regs.map((r) => r.id),
          position: x.lead.waitlist_position,
        })),
      );
      return `${entryName(e)} is now #${next.indexOf(e) + 1} on the ${event.name} waitlist.`;
    });

  const takeBack = (e: Entry) =>
    run(e.key, async () => {
      const ids = e.regs.map((r) => r.id);
      await takeBackWaitlistOffer(ids);
      // Back at the front of the line, everyone else after them.
      await renumberWaitlist([
        { regIds: ids, position: null },
        ...line.map((x) => ({
          regIds: x.regs.map((r) => r.id),
          position: x.lead.waitlist_position,
        })),
      ]);
      return `Offer taken back — ${entryName(e)} is #1 on the ${event.name} waitlist again.`;
    }).finally(() => setTakingBack(null));

  const remove = (e: Entry) =>
    run(e.key, async () => {
      for (const r of e.regs) {
        await withdrawRegistration({
          regId: r.id,
          status: r.status,
          // A pair leaves together, so nobody is left 'seeking' behind.
          partnerRegId: e.regs.length === 1 ? r.partner_registration_id : null,
        });
      }
      return `${entryName(e)} removed from the ${event.name} waitlist.`;
    }).finally(() => setRemoving(null));

  const toEditable = (r: Reg): EditableRegistration => {
    const partner = r.partner_registration_id
      ? (regs.find((x) => x.id === r.partner_registration_id) ?? null)
      : null;
    return {
      regId: r.id,
      eventId: event.id,
      eventName: event.name,
      format: event.format as EditableRegistration["format"],
      playerId: r.player_id,
      playerName: playerName(r),
      status: r.status,
      partnerStatus: r.partner_status,
      partnerRegId: r.partner_registration_id,
      partnerName: partner ? playerName(partner) : null,
      eventFeeCents: r.event_fee_cents,
      tournamentName,
      waitlistPosition: r.waitlist_position,
    };
  };

  // A spot is open, nobody holds an offer, and someone is waiting.
  const head = line[0];
  const showOpenSpot = !full && event.max_teams != null && offered.length === 0 && head;

  const renderEntry = (e: Entry, idx: number | null) => {
    const isOffered = idx === null;
    const busy = busyKey === e.key;
    const reorderable = !isOffered && !filter;
    const r = e.lead;
    const held = e.regs.some((x) =>
      heldInvites.has(`${x.event_id}|${x.player_id}`),
    );
    return (
      <li
        key={e.key}
        style={{ padding: "12px 16px", borderTop: `1px solid ${ruleSoft}` }}
      >
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          <div
            style={{
              width: 28,
              flexShrink: 0,
              fontFamily: "monospace",
              fontSize: 13,
              color: inkMuted,
              paddingTop: 2,
            }}
          >
            {isOffered ? (
              <span aria-label="Spot offered">★</span>
            ) : (
              `#${idx + 1}`
            )}
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 15 }}>
              {e.regs.map((x, i) => (
                <Fragment key={x.id}>
                  {i > 0 && " & "}
                  <PlayerLink playerId={x.player_id} name={playerName(x)} tap={e.regs.length === 1} />
                </Fragment>
              ))}
            </div>
            <div
              style={{ fontSize: 13, color: inkSoft, wordBreak: "break-word" }}
            >
              {e.regs
                .map(
                  (x) =>
                    [x.players?.email, x.players?.phone]
                      .filter(Boolean)
                      .join(" · ") || "No contact details",
                )
                .join(" / ")}
            </div>
            <div style={{ fontSize: 12, color: inkMuted, marginTop: 2 }}>
              Joined {fmtDate(r.registered_at)}
              {held
                ? " · invite goes out when they pay"
                : isDoubles && e.regs.length === 1 && r.partner_status === "seeking"
                  ? " · needs a partner"
                  : ""}
            </div>
          </div>
        </div>
        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
            marginTop: 10,
          }}
        >
          <span
            style={{
              ...pill,
              background: isOffered ? warnBg : cream,
              color: isOffered ? warnFg : inkSoft,
            }}
          >
            {isOffered ? "Spot offered · unpaid" : "Waiting"}
          </span>
          <button
            type="button"
            disabled={busy}
            style={{
              ...ctaSecondaryStyle,
              padding: "7px 12px",
              fontSize: 13,
              minHeight: 44,
              display: "inline-flex",
              alignItems: "center",
              opacity: busy ? 0.6 : 1,
            }}
            onClick={() => offer(e)}
          >
            {busy ? "Working…" : isOffered ? "Resend offer" : "Offer spot"}
          </button>
          {e.regs.map((x) => (
            <button
              key={x.id}
              type="button"
              disabled={busy}
              style={inlineActionStyle}
              onClick={() => setEditing(toEditable(x))}
            >
              {e.regs.length > 1 ? `Edit ${x.players?.first_name ?? "player"}` : "Edit"}
            </button>
          ))}
          {isOffered ? (
            <button
              type="button"
              disabled={busy}
              style={{ ...ghostButtonStyle, minHeight: 44 }}
              onClick={() => setTakingBack(e)}
            >
              Take back offer
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              style={{ ...ghostButtonStyle, minHeight: 44 }}
              onClick={() => setRemoving(e)}
            >
              Remove
            </button>
          )}
          {reorderable && (
            <div style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
              {[
                {
                  label: `Move ${entryName(e)} to the top`,
                  icon: <ArrowUpToLine size={18} aria-hidden />,
                  show: idx > 0,
                  to: 0,
                },
                {
                  label: `Move ${entryName(e)} up`,
                  icon: <ChevronUp size={18} aria-hidden />,
                  show: idx > 0,
                  to: idx - 1,
                },
                {
                  label: `Move ${entryName(e)} down`,
                  icon: <ChevronDown size={18} aria-hidden />,
                  show: idx < line.length - 1,
                  to: idx + 1,
                },
              ].map((b) =>
                b.show ? (
                  <button
                    key={b.label}
                    type="button"
                    aria-label={b.label}
                    title={b.label}
                    disabled={busy}
                    style={{ ...iconBtn, opacity: busy ? 0.5 : 1 }}
                    onClick={() => moveTo(e, b.to)}
                  >
                    {b.icon}
                  </button>
                ) : (
                  // Same-width empty slot keeps the buttons aligned across rows.
                  <span key={b.label} style={{ width: 44, height: 44 }} />
                ),
              )}
            </div>
          )}
        </div>
      </li>
    );
  };

  const visibleOffered = offered.filter(matches);
  const visibleLine = line
    .map((e, i) => [e, i] as const)
    .filter(([e]) => matches(e));

  return (
    <section
      style={{
        border: `1px solid ${rule}`,
        borderRadius: 12,
        background: "#fff",
        marginBottom: 16,
        overflow: "hidden",
      }}
    >
      <header
        style={{
          padding: "14px 16px",
          borderBottom: `1px solid ${ruleSoft}`,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{event.name}</div>
          <div
            style={{ fontSize: 13, color: full ? warnFg : inkSoft, marginTop: 2 }}
          >
            {capLabel}
            {full ? " · full" : ""} · {waitingCount} waiting
          </div>
        </div>
        <button
          type="button"
          style={{
            ...ctaSecondaryStyle,
            padding: "8px 14px",
            fontSize: 13,
            minHeight: 44,
            display: "inline-flex",
            alignItems: "center",
          }}
          onClick={() => setAdding((a) => !a)}
        >
          {adding ? "Cancel" : "+ Add player"}
        </button>
      </header>

      {showOpenSpot && head && !adding && (
        <div
          style={{
            ...statusPanelStyle("info"),
            margin: 12,
            display: "flex",
            gap: 10,
            alignItems: "center",
            flexWrap: "wrap",
          }}
          role="status"
        >
          <span style={{ flex: "1 1 200px" }}>
            A spot is open — offer it to <strong>{entryName(head)}</strong>,
            first in line.
          </span>
          <button
            type="button"
            disabled={busyKey === head.key}
            style={
              busyKey === head.key ? ctaPrimaryDisabledStyle : ctaPrimaryStyle
            }
            onClick={() => offer(head)}
          >
            Offer spot
          </button>
        </div>
      )}

      {adding && (
        <AddToWaitlist
          event={event}
          orgId={orgId}
          existingPlayerIds={regs.map((r) => r.player_id)}
          nextPosition={line.length + 1}
          onDone={(msg) => {
            setAdding(false);
            onChanged(msg);
          }}
        />
      )}

      {rowError && (
        <div style={{ ...statusPanelStyle("danger"), margin: 12 }} role="alert">
          {rowError}
        </div>
      )}

      {visibleOffered.length + visibleLine.length === 0 ? (
        <div style={{ padding: "16px", fontSize: 13, color: inkMuted }}>
          {waitingCount === 0
            ? "No one waiting."
            : "No one on this waitlist matches your search."}
        </div>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {visibleOffered.map((e) => renderEntry(e, null))}
          {visibleLine.map(([e, i]) => renderEntry(e, i))}
        </ul>
      )}

      {removing && (
        <ConfirmModal
          title="Remove from the waitlist?"
          destructive
          body={
            <>
              Remove <strong>{entryName(removing)}</strong> from the{" "}
              {event.name} waitlist? They'll need to join again to get back in
              line. Nobody is emailed.
            </>
          }
          confirmLabel="Remove"
          onCancel={() => setRemoving(null)}
          onConfirm={() => remove(removing)}
        />
      )}

      {takingBack && (
        <ConfirmModal
          title="Take back this offer?"
          destructive
          body={
            <>
              <strong>{entryName(takingBack)}</strong> goes back to #1 on the{" "}
              {event.name} waitlist and their payment link stops working.
              Nobody is emailed — let them know yourself.
            </>
          }
          confirmLabel="Take back offer"
          onCancel={() => setTakingBack(null)}
          onConfirm={() => takeBack(takingBack)}
        />
      )}

      {editing && (
        <RegistrationEditorModal
          reg={editing}
          onClose={() => setEditing(null)}
          onChanged={() => onChanged(`Saved changes for ${editing.playerName}.`)}
        />
      )}
    </section>
  );
}

// ── Add a player to an event's waitlist ─────────────────────────────

function AddToWaitlist({
  event,
  orgId,
  existingPlayerIds,
  nextPosition,
  onDone,
}: {
  event: EventRow;
  orgId: string;
  existingPlayerIds: string[];
  nextPosition: number;
  onDone: (msg: string) => void;
}) {
  const [selection, setSelection] = useState<PlayerSelection>(emptySelection);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const ready =
    selection.mode === "existing" ||
    (selection.mode === "new" &&
      selection.firstName.trim() &&
      selection.lastName.trim());

  const submit = async () => {
    setSaving(true);
    setErr(null);
    try {
      let playerId: string;
      let label: string;
      if (selection.mode === "existing") {
        playerId = selection.player.id;
        label =
          `${selection.player.first_name ?? ""} ${selection.player.last_name ?? ""}`.trim();
      } else if (selection.mode === "new") {
        // Same matching rule as the contacts importer: reuse a player with
        // this email, otherwise create one. They join the org's contact list too.
        playerId = await createOrgContact(orgId, {
          firstName: selection.firstName.trim(),
          lastName: selection.lastName.trim(),
          email: selection.email.trim() || null,
          phone: selection.phone.trim() || null,
          city: null,
          state: null,
        });
        label = `${selection.firstName.trim()} ${selection.lastName.trim()}`;
      } else {
        return;
      }
      if (existingPlayerIds.includes(playerId)) {
        setErr(
          `${label} is already registered or waitlisted for ${event.name}.`,
        );
        return;
      }
      const position = await nextWaitlistPosition(event.id);
      const { error } = await supabase.from("event_registrations").insert({
        event_id: event.id,
        player_id: playerId,
        event_fee_cents: 0,
        status: "waitlisted",
        partner_status: event.format === "doubles" ? "seeking" : "solo",
        waitlist_position: position,
      });
      if (error) {
        setErr(error.message);
        return;
      }
      onDone(
        `${label} added to the ${event.name} waitlist at #${position}.`,
      );
    } catch (e) {
      setErr(
        (e as { message?: string })?.message ??
          "Could not add to the waitlist.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        padding: 16,
        background: cream,
        borderBottom: `1px solid ${ruleSoft}`,
      }}
    >
      <div style={{ ...fieldLabel, marginBottom: 8 }}>
        Add to the {event.name} waitlist
      </div>
      <PlayerPicker
        label="Player"
        selection={selection}
        onChange={setSelection}
        excludePlayerIds={existingPlayerIds}
      />
      {err && (
        <div
          style={{ ...statusPanelStyle("danger"), marginTop: 10 }}
          role="alert"
        >
          {err}
        </div>
      )}
      <div
        style={{
          display: "flex",
          gap: 8,
          alignItems: "center",
          flexWrap: "wrap",
          marginTop: 12,
        }}
      >
        <button
          type="button"
          disabled={!ready || saving}
          style={ready && !saving ? ctaPrimaryStyle : ctaPrimaryDisabledStyle}
          onClick={submit}
        >
          {saving ? "Adding…" : `Add at #${nextPosition}`}
        </button>
        <span style={{ fontSize: 12, color: inkMuted }}>
          No charge now — they pay only if you offer them a spot.
        </span>
      </div>
      {selection.mode !== "empty" && (
        <div style={{ marginTop: 6, fontSize: 12, color: courtGreen }}>
          {selection.mode === "existing"
            ? "Existing player selected."
            : "A new player record will be created."}
        </div>
      )}
    </div>
  );
}

// ── Helpers ─────────────────────────────────────────────────────────

function entryName(e: Entry): string {
  return e.regs.map(playerName).join(" & ");
}

function playerName(r: Reg): string {
  const n =
    `${r.players?.first_name ?? ""} ${r.players?.last_name ?? ""}`.trim();
  return n || "Unnamed player";
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

const iconBtn = {
  width: 44,
  height: 44,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  background: "#fff",
  border: `1px solid ${inkMuted}`,
  borderRadius: 8,
  color: ink,
  cursor: "pointer",
  padding: 0,
} as const;

const pill = {
  display: "inline-block",
  fontSize: 12,
  fontWeight: 600,
  padding: "3px 8px",
  borderRadius: 999,
} as const;
