import { Fragment, useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpToLine, ChevronDown, ChevronUp } from "lucide-react";
import { supabase } from "../../supabase";
import { ConfirmModal } from "../../components/ConfirmModal";
import { OffScreenNotice } from "../../components/OffScreenNotice";
import { PartnerLine } from "../../components/PartnerLine";
import { PlayerLink } from "../../components/PlayerLink";
import {
  PlayerPicker,
  emptySelection,
  type PlayerSelection,
} from "../../components/PlayerPicker";
import {
  RegistrationEditorModal,
  type EditableRegistration,
} from "../../components/RegistrationEditorModal";
import { createOrgContact } from "../../lib/orgContacts";
import { nextWaitlistPosition } from "../../lib/registrations";
import {
  useWaitlistQueue,
  type ActionPlace,
  type WaitlistQueue,
} from "../../hooks/useWaitlistQueue";
import {
  alreadyInEvent,
  entryName,
  nextToOffer,
  playerName,
  type PendingInviteNames,
  type WaitlistEntry,
  type WaitlistEvent,
  type WaitlistReg,
} from "../../lib/waitlist";
import { partnerLine } from "../../lib/partnerLine";
import { teamCountFor } from "../../lib/registrationStatus";
import { ResendInviteButtons } from "./ResendInviteButtons";
import { fieldLabel } from "./contactsUi";
import {
  ink,
  inkSoft,
  inkMuted,
  courtBlue,
  cream,
  rule,
  ruleSoft,
  successFg,
  ctaPrimaryStyle,
  ctaPrimaryDisabledStyle,
  ctaSecondaryStyle,
  ghostButtonStyle,
  inlineActionStyle,
  statusPanelStyle,
  warnBg,
  warnFg,
} from "../../lib/publicTheme";

// One event's waitlist, with everything an organizer does to it: add someone,
// offer an open spot, reorder, edit, remove. Shown per event on the Waitlist page
// and under the teams on a bracket's Teams tab. Someone offered a spot is one of
// the teams, not in here; the Teams tab resends or takes back the offer.

type EventQueueProps = {
  event: WaitlistEvent;
  regs: WaitlistReg[];
  pendingInvites: PendingInviteNames | null;
  full: boolean | null;
  tournamentName: string;
  orgId: string;
};

// The queue as a card of its own, for a page that lists several events.
export function EventQueue({
  onChanged,
  onStale,
  filter,
  ...props
}: EventQueueProps & { filter: string; teamsHref: string; onChanged: (msg: string, warn: boolean) => void; onStale: () => void }) {
  const queue = useWaitlistQueue({ event: props.event, regs: props.regs, onChanged: (msg, _at, warn) => onChanged(msg, warn), onStale });
  const onAdded = (msg: string) => {
    queue.clearError();
    onChanged(msg, false);
  };
  return <QueueView {...props} queue={queue} filter={filter} onAdded={onAdded} />;
}

export function QueueView({
  queue,
  event,
  regs,
  pendingInvites,
  full,
  tournamentName,
  orgId,
  filter = "",
  notice,
  variant = "page",
  teamsHref,
  onAdded,
}: EventQueueProps & {
  queue: WaitlistQueue;
  filter?: string;
  // What the last action here did, on a screen with no other place to say it.
  notice?: { text: string; warn?: boolean } | null;
  // "bracket": inside one event's own screen, which already names the event
  // and announces an open spot above its teams.
  variant?: "page" | "bracket";
  // The event's Teams tab, where an offered spot goes.
  teamsHref?: string;
  onAdded: (msg: string) => void;
}) {
  const {
    line,
    busyKey,
    removing,
    setRemoving,
    takingBack,
    setTakingBack,
    overLimit,
    setOverLimit,
    offer,
    moveTo,
    takeBack,
    remove,
  } = queue;
  // The pressed row can be far below these, or gone from the list.
  const noticeRef = useRef<HTMLDivElement | null>(null);
  const noticeEl = useCallback(() => noticeRef.current, []);
  const errorRef = useRef<HTMLDivElement | null>(null);
  const errorEl = useCallback(() => errorRef.current, []);
  const rowError = queue.error?.at === "queue" ? queue.error.text : null;
  const inBracket = variant === "bracket";
  const isDoubles = event.format === "doubles";
  // Offered spots included, as "full" counts them.
  const activeTeams = teamCountFor(event.format, regs);
  const capLabel =
    event.max_teams != null
      ? `${activeTeams} of ${event.max_teams} ${isDoubles ? "teams" : "players"}`
      : `${activeTeams} ${isDoubles ? "teams" : "players"} · no cap`;

  const matches = (e: WaitlistEntry) =>
    !filter ||
    e.regs.some((r) => {
      const p = r.players;
      return `${p?.first_name ?? ""} ${p?.last_name ?? ""} ${p?.email ?? ""} ${p?.phone ?? ""}`
        .toLowerCase()
        .includes(filter);
    });

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<EditableRegistration | null>(null);

  const toEditable = (r: WaitlistReg): EditableRegistration => {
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

  const head = nextToOffer(event, full, line);

  const renderEntry = (e: WaitlistEntry, idx: number) => {
    // One at a time, so every result is seen and nothing is sent twice.
    const busy = busyKey !== null;
    const reorderable = !filter;
    const r = e.lead;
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
            #{idx + 1}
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
            </div>
            {isDoubles && e.regs.length === 1 && r.partner_status !== "confirmed" && (
              <PartnerLine text={partnerLine(r, r.players?.first_name, pendingInvites)} />
            )}
            {!inBracket && isDoubles && e.regs.length === 1 && r.partner_status !== "confirmed" && (
              <ResendInviteButtons
                invites={pendingInvites?.get(`${r.event_id}|${r.player_id}`)?.invites ?? []}
              />
            )}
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
          <span style={{ ...pill, background: cream, color: inkSoft }}>Waiting</span>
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
            {busyKey === e.key ? "Working…" : "Offer spot"}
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
          <button
            type="button"
            disabled={busy}
            style={{ ...ghostButtonStyle, minHeight: 44 }}
            onClick={() => setRemoving(e)}
          >
            Remove
          </button>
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

  // The screen's heading already gives the team count, offered teams included.
  const bracketSummary = head ? "A spot is open" : line.length === 0 ? "No one waiting." : null;
  // Nobody waiting on a bracket is one quiet row, not an empty panel.
  const bare = inBracket && line.length === 0;

  const visibleLine = line
    .map((e, i) => [e, i] as const)
    .filter(([e]) => matches(e));

  return (
    <section
      style={{
        ...(!bare && {
          border: `1px solid ${rule}`,
          borderRadius: 12,
          background: "#fff",
          overflow: "hidden",
        }),
        marginBottom: 16,
      }}
    >
      <header
        style={{
          ...(!bare && { padding: "14px 16px", borderBottom: `1px solid ${ruleSoft}` }),
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ minWidth: 0 }}>
          {inBracket ? (
            <h2 style={{ margin: 0, fontWeight: 600, fontSize: 16 }}>
              Waitlist ({line.length})
            </h2>
          ) : (
            <div style={{ fontWeight: 700, fontSize: 16 }}>
              {teamsHref ? (
                <Link
                  to={teamsHref}
                  style={{ display: "inline-flex", alignItems: "center", minHeight: 44, color: courtBlue }}
                >
                  {event.name}
                </Link>
              ) : (
                event.name
              )}
            </div>
          )}
          <div
            style={{ fontSize: 13, color: full && !inBracket ? warnFg : inkSoft, marginTop: 2 }}
          >
            {inBracket
              ? bracketSummary
              : `${capLabel}${full ? " · full" : ""} · ${line.length} waiting`}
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

      {notice && (
        <div ref={noticeRef} style={{ ...statusPanelStyle(notice.warn ? "warn" : "success"), margin: 12 }} role="status">
          {notice.text}
          <OffScreenNotice key={notice.text} message={notice.text} element={noticeEl} failed={notice.warn} />
        </div>
      )}

      {head && !adding && !inBracket && (
        <div style={{ margin: 12 }}>
          <OpenSpotCallout queue={queue} head={head} at="queue" />
        </div>
      )}

      {adding && (
        <AddToWaitlist
          event={event}
          orgId={orgId}
          existingPlayerIds={regs.map((r) => r.player_id)}
          nextPosition={line.length + 1}
          secondary={inBracket && !!head}
          onDone={(msg) => {
            setAdding(false);
            onAdded(msg);
          }}
        />
      )}

      {rowError && (
        <div ref={errorRef} style={{ ...statusPanelStyle("danger"), margin: 12 }} role="alert">
          {rowError}
          <OffScreenNotice key={rowError} message={rowError} element={errorEl} failed />
        </div>
      )}

      {bare ? null : visibleLine.length === 0 ? (
        <div style={{ padding: "16px", fontSize: 13, color: inkMuted }}>
          {line.length === 0
            ? "No one waiting."
            : "No one on this waitlist matches your search."}
        </div>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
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
              <strong>{entryName(takingBack.entry)}</strong> goes back to #1 on the{" "}
              {event.name} waitlist and their payment link stops working.
              Nobody is emailed — let them know yourself.
            </>
          }
          confirmLabel="Take back offer"
          onCancel={() => setTakingBack(null)}
          onConfirm={() => takeBack(takingBack.entry, takingBack.at)}
        />
      )}

      {overLimit && (
        <ConfirmModal
          title={`${event.name} is full`}
          destructive={false}
          body={
            <>
              The limit is {event.max_teams} {isDoubles ? "teams" : "players"}. Offer{" "}
              <strong>{entryName(overLimit.entry)}</strong> a spot anyway? The limit itself
              stays the same.
            </>
          }
          confirmLabel="Offer anyway"
          onCancel={() => setOverLimit(null)}
          onConfirm={() => offer(overLimit.entry, overLimit.at, true)}
        />
      )}

      {editing && (
        <RegistrationEditorModal
          reg={editing}
          onClose={() => setEditing(null)}
          onChanged={() => onAdded(`Saved changes for ${editing.playerName}.`)}
        />
      )}
    </section>
  );
}

export function OfferedPill({ name }: { name?: string }) {
  return (
    <span style={{ ...pill, background: warnBg, color: warnFg }}>
      Spot offered{name ? ` to ${name}` : ""} · unpaid
    </span>
  );
}

// "A spot is open": the one filled button wherever it shows.
export function OpenSpotCallout({
  queue,
  head,
  at,
}: {
  queue: WaitlistQueue;
  head: WaitlistEntry;
  at: ActionPlace;
}) {
  const busy = queue.busyKey !== null;
  return (
    <div
      style={{
        ...statusPanelStyle("info"),
        display: "flex",
        gap: 10,
        alignItems: "center",
        flexWrap: "wrap",
      }}
      role="status"
    >
      <span style={{ flex: "1 1 200px" }}>
        A spot is open — offer it to <strong>{entryName(head)}</strong>, first
        in line.
      </span>
      <button
        type="button"
        disabled={busy}
        style={{ ...(busy ? ctaPrimaryDisabledStyle : ctaPrimaryStyle), minHeight: 44 }}
        onClick={() => queue.offer(head, at)}
      >
        {queue.busyKey === head.key ? "Working…" : "Offer spot"}
      </button>
    </div>
  );
}

// ── Add a player to an event's waitlist ─────────────────────────────

function AddToWaitlist({
  event,
  orgId,
  existingPlayerIds,
  nextPosition,
  secondary,
  onDone,
}: {
  event: WaitlistEvent;
  orgId: string;
  existingPlayerIds: string[];
  nextPosition: number;
  // An open-spot offer is on screen and is the one filled button.
  secondary: boolean;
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
      const taken = await alreadyInEvent(event.id, [playerId]);
      if (taken) {
        setErr(taken);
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
          style={{
            ...(!ready || saving
              ? ctaPrimaryDisabledStyle
              : secondary
                ? ctaSecondaryStyle
                : ctaPrimaryStyle),
            minHeight: 44,
          }}
          onClick={submit}
        >
          {saving ? "Adding…" : `Add at #${nextPosition}`}
        </button>
        <span style={{ fontSize: 12, color: inkSoft }}>
          No charge now — they pay only if you offer them a spot.
        </span>
      </div>
      {selection.mode !== "empty" && (
        <div style={{ marginTop: 6, fontSize: 12, color: successFg }}>
          {selection.mode === "existing"
            ? "Existing player selected."
            : "A new player record will be created."}
        </div>
      )}
    </div>
  );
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
