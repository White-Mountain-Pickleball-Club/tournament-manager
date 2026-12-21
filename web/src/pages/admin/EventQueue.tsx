import { Fragment, useState } from "react";
import { ArrowUpToLine, ChevronDown, ChevronUp } from "lucide-react";
import { supabase } from "../../supabase";
import { ConfirmModal } from "../../components/ConfirmModal";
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
import {
  withdrawRegistration,
  renumberWaitlist,
  takeBackWaitlistOffer,
  nextWaitlistPosition,
} from "../../lib/registrations";
import {
  ACTIVE,
  WAITING,
  buildEntries,
  entryName,
  playerName,
  type WaitlistEntry,
  type WaitlistEvent,
  type WaitlistReg,
} from "../../lib/waitlist";
import { fieldLabel, readFnError } from "./contactsUi";
import {
  ink,
  inkSoft,
  inkMuted,
  cream,
  rule,
  ruleSoft,
  courtGreen,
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
// offer an open spot, take an unpaid offer back, reorder, edit, remove. Shown
// per event on the Waitlist page and under the teams on a bracket's Teams tab.

export function EventQueue({
  event,
  regs,
  heldInvites,
  full,
  tournamentName,
  orgId,
  filter,
  onChanged,
}: {
  event: WaitlistEvent;
  regs: WaitlistReg[];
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

  const matches = (e: WaitlistEntry) =>
    !filter ||
    e.regs.some((r) => {
      const p = r.players;
      return `${p?.first_name ?? ""} ${p?.last_name ?? ""} ${p?.email ?? ""} ${p?.phone ?? ""}`
        .toLowerCase()
        .includes(filter);
    });

  const [adding, setAdding] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [removing, setRemoving] = useState<WaitlistEntry | null>(null);
  const [takingBack, setTakingBack] = useState<WaitlistEntry | null>(null);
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

  const offer = (e: WaitlistEntry) =>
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
  const moveTo = (e: WaitlistEntry, to: number) =>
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

  const takeBack = (e: WaitlistEntry) =>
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

  const remove = (e: WaitlistEntry) =>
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

  // A spot is open, nobody holds an offer, and someone is waiting.
  const head = line[0];
  const showOpenSpot = !full && event.max_teams != null && offered.length === 0 && head;

  const renderEntry = (e: WaitlistEntry, idx: number | null) => {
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
  event: WaitlistEvent;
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
