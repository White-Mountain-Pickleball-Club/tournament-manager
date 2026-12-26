import { Fragment, useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../supabase";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { useResults } from "../../hooks/useResults";
import { refusal } from "../../lib/refused";
import {
  compactTierPriceLabel,
  groupTiersByTournament,
  type PricingTier,
} from "../../lib/pricingTiers";
import { ActionError } from "../../components/ActionError";
import { ConfirmModal } from "../../components/ConfirmModal";
import type { Database } from "../../types/supabase";
import {
  ink,
  inkSoft,
  inkMuted,
  bg,
  cream,
  rule,
  courtBlue,
  bodyFontStack,
  headingFontStack,
  displayFontStack,
  ctaPrimaryStyle,
  dangerBg,
  dangerFg,
  successBg,
  successFg,
  warnBg,
  warnFg,
  infoBg,
  infoFg,
} from "../../lib/publicTheme";

type Tournament = Database["public"]["Tables"]["tournaments"]["Row"];
type TournamentStatus = Database["public"]["Enums"]["tournament_status"];
type View = "current" | "archived";

interface DeleteCandidate {
  tournament: Tournament;
  paidRegCount: number | null; // null: the count couldn't be read
}

export default function TournamentsListPage() {
  const { org, role } = useCurrentOrg();
  // The database takes tournament changes from owners and admins only.
  const canManage = role === "owner" || role === "admin";
  const [view, setView] = useState<View>("current");
  const [tournaments, setTournaments] = useState<Tournament[] | null>(null);
  // Pricing tiers for the listed tournaments, keyed by tournament id.
  // Batch-loaded in one query to avoid N+1 across the table.
  const [tiersByTournament, setTiersByTournament] = useState<
    Map<string, PricingTier[]>
  >(new Map());
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  // Rows that have left this list since it loaded. Each keeps its place, and
  // says what happened to it, until the list is opened again: Archive has no
  // confirmation, so the next row must never slide under the organizer's finger.
  const [gone, setGone] = useState<Record<string, string>>({});
  const { say, notices } = useResults();
  // Why a row's last change was refused, shown on that row.
  const [rowFailure, setRowFailure] = useState<Record<string, string>>({});
  const clearRowFailure = (id: string) =>
    setRowFailure((prev) => {
      const rest = { ...prev };
      delete rest[id];
      return rest;
    });
  // A reply can arrive after the organizer has opened the other tab.
  const shownView = useRef(view);
  const showView = (next: View) => {
    if (next === view) return;
    shownView.current = next;
    setView(next);
    setTournaments(null);
    setError(null);
    setGone({});
    setRowFailure({});
  };
  const [loadingAction, setLoadingAction] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] =
    useState<DeleteCandidate | null>(null);

  useEffect(() => {
    if (!org) return;
    let cancelled = false;
    (async () => {
      let query = supabase
        .from("tournaments")
        .select("*")
        .eq("organization_id", org.id)
        .is("deleted_at", null)
        .order("starts_at", { ascending: false });

      // Current = not archived; Archived = archived.
      if (view === "current") {
        query = query.is("archived_at", null);
      } else {
        query = query.not("archived_at", "is", null);
      }

      const { data, error } = await query;

      if (cancelled) return;
      if (error) {
        setError(`Couldn't load your tournaments. ${error.message}`);
        return;
      }
      setError(null);
      const rows = data ?? [];
      setTournaments(rows);

      if (rows.length > 0) {
        const { data: tierRows } = await supabase
          .from("tournament_pricing_tiers")
          .select("*")
          .in(
            "tournament_id",
            rows.map((t) => t.id),
          );
        if (cancelled) return;
        setTiersByTournament(groupTiersByTournament(tierRows ?? []));
      } else {
        setTiersByTournament(new Map());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [org, view, reload]);

  // Said on the row, or at the foot of the screen while that is off screen. A
  // refusal goes to the foot, where it moves nothing, and stays until dismissed.
  function finish(
    t: Tournament,
    from: View,
    err: { message: string } | null,
    words: { row: string; done: string; failed: string },
  ) {
    const row = () => document.getElementById(`tournament-${t.id}`);
    if (err) {
      const message = `${words.failed} ${err.message}`;
      // On the row that was pressed, which stays in the list. If the organizer
      // has opened the other list, say it at the foot of the screen instead.
      if (shownView.current === from && row()) setRowFailure((prev) => ({ ...prev, [t.id]: message }));
      else say(message, undefined, true, t.id);
      return;
    }
    if (shownView.current === from && row()) {
      setGone((prev) => ({ ...prev, [t.id]: words.row }));
      say(words.done, row, false, t.id);
      // The pressed button is gone, so the keyboard carries on from its row.
      if (document.activeElement === document.body) row()?.focus({ preventScroll: true });
    } else {
      // The other list is open now. Adding the row to it would move the rest.
      say(words.row === "Deleted" ? words.done : `${words.done} Open this list again to see it.`, undefined, false, t.id);
    }
  }

  async function setArchived(t: Tournament, archived: boolean) {
    const from = view;
    clearRowFailure(t.id);
    setLoadingAction(t.id);
    const err = refusal(await supabase
      .from("tournaments")
      .update({ archived_at: archived ? new Date().toISOString() : null })
      .eq("id", t.id)
      .select("id"));
    setLoadingAction((prev) => (prev === t.id ? null : prev));
    finish(t, from, err, archived
      ? { row: "Archived", done: `Archived ${t.name}.`, failed: `Couldn't archive ${t.name}.` }
      : { row: "Unarchived", done: `Unarchived ${t.name}.`, failed: `Couldn't unarchive ${t.name}.` });
  }

  async function initiateDelete(t: Tournament) {
    setPendingDeleteId(t.id);
    const { count, error } = await supabase
      .from("registrations")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", t.id)
      .in("status", ["paid", "pending_payment"]);
    setPendingDeleteId(null);
    setDeleteCandidate({ tournament: t, paidRegCount: error ? null : (count ?? 0) });
  }

  async function executeDelete(t: Tournament) {
    const from = view;
    clearRowFailure(t.id);
    const err = refusal(await supabase
      .from("tournaments")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", t.id)
      .select("id"));
    setDeleteCandidate(null);
    finish(t, from, err, { row: "Deleted", done: `Deleted ${t.name}.`, failed: `Couldn't delete ${t.name}.` });
  }

  if (!org) return null;

  return (
    <div style={{ fontFamily: bodyFontStack, color: ink }}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 24,
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <h1
          style={{
            margin: 0,
            fontFamily: displayFontStack,
            fontSize: "clamp(22px, 3.5vw, 32px)",
            lineHeight: 1.05,
            letterSpacing: "-0.2px",
            color: ink,
          }}
        >
          Tournaments
        </h1>
        {canManage && <Link to={`/admin/${org.slug}/tournaments/new`} style={ctaPrimaryStyle}>
          + New tournament
        </Link>}
      </header>
      {!canManage && (
        <p style={{ color: inkMuted, margin: "-16px 0 16px", fontSize: 13 }}>Owners and admins can change this.</p>
      )}

      <div
        role="tablist"
        style={{
          display: "flex",
          borderBottom: `1px solid ${rule}`,
          marginBottom: 20,
        }}
      >
        {(["current", "archived"] as const).map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            onClick={() => showView(v)}
            style={tabBtnStyle(view === v)}
          >
            {v === "current" ? "Current" : "Archived"}
          </button>
        ))}
      </div>

      {notices}
      {error && (
        <div style={{ marginBottom: 16 }}>
          <ActionError message={error} onRetry={async () => { setError(null); setReload((n) => n + 1); }} quiet />
        </div>
      )}

      {tournaments === null ? error ? null : (
        <div style={{ color: inkMuted, fontSize: 14 }}>Loading…</div>
      ) : tournaments.length === 0 ? (
        <div
          style={{
            padding: 32,
            textAlign: "center",
            background: bg,
            border: `1px dashed ${rule}`,
            borderRadius: 8,
            color: inkSoft,
            fontSize: 14,
          }}
        >
          {view === "current"
            ? `No active tournaments.${canManage ? " Create your first one to get started." : ""}`
            : "No archived tournaments."}
        </div>
      ) : (
        <table
          style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}
        >
          <thead>
            <tr style={{ background: cream, borderBottom: `1px solid ${rule}` }}>
              <th style={thStyle}>Name</th>
              <th style={thStyle}>Status</th>
              <th style={thStyle}>Dates</th>
              <th style={thStyle}>Entry fee</th>
              {canManage && <th style={thStyle}></th>}
            </tr>
          </thead>
          <tbody>
            {tournaments.map((t) => {
              const busy = loadingAction === t.id || pendingDeleteId === t.id;
              return (
                <Fragment key={t.id}>
                <tr id={`tournament-${t.id}`} tabIndex={-1} style={{ borderBottom: `1px solid ${rule}`, background: gone[t.id] ? cream : undefined }}>
                  <td style={{ ...tdStyle, fontWeight: 500 }}>
                    {gone[t.id] === "Deleted" ? t.name : <Link
                      to={`/admin/${org.slug}/tournaments/${t.slug}`}
                      style={{
                        color: courtBlue,
                        textDecoration: "none",
                        fontWeight: 500,
                      }}
                    >
                      {t.name}
                    </Link>}
                  </td>
                  <td style={tdStyle}>
                    {/* Said here and by the buttons: a phone shows only one of the two. */}
                    <div style={{ position: "relative" }}>
                      {gone[t.id] && <span style={{ position: "absolute", left: 0, fontSize: 13, fontWeight: 600, color: inkSoft }}>{gone[t.id]}</span>}
                      <div style={{ visibility: gone[t.id] ? "hidden" : undefined }}><StatusBadge status={t.status} /></div>
                    </div>
                  </td>
                  <td style={{ ...tdStyle, color: inkSoft }}>
                    {fmtDate(t.starts_at)} – {fmtDate(t.ends_at)}
                  </td>
                  <td style={{ ...tdStyle, color: inkSoft }}>
                    {compactTierPriceLabel(tiersByTournament.get(t.id) ?? [])}
                  </td>
                  {canManage && <td
                    style={{
                      ...tdStyle,
                      textAlign: "right",
                      padding: "12px 4px",
                    }}
                  >
                    {/* The buttons keep their space, so no column or row shifts. */}
                    <div style={{ position: "relative" }}>
                    {gone[t.id] && <span aria-hidden style={{ position: "absolute", right: 0, fontWeight: 600, color: inkSoft }}>{gone[t.id]}</span>}
                    <div style={{ visibility: gone[t.id] ? "hidden" : undefined, display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
                    {view === "current" ? (
                      <button
                        onClick={() => void setArchived(t, true)}
                        disabled={busy}
                        style={rowActionBtn(busy, false)}
                      >
                        {loadingAction === t.id ? "…" : "Archive"}
                      </button>
                    ) : (
                      <button
                        onClick={() => void setArchived(t, false)}
                        disabled={busy}
                        style={rowActionBtn(busy, false)}
                      >
                        {loadingAction === t.id ? "…" : "Unarchive"}
                      </button>
                    )}
                    <button
                      onClick={() => initiateDelete(t)}
                      disabled={busy}
                      style={rowActionBtn(busy, true)}
                    >
                      {pendingDeleteId === t.id ? "…" : "Delete"}
                    </button>
                    </div>
                    </div>
                  </td>}
                </tr>
                {rowFailure[t.id] && (
                  <tr style={{ borderBottom: `1px solid ${rule}` }}>
                    <td colSpan={canManage ? 5 : 4} style={{ ...tdStyle, paddingTop: 0 }}>
                      <ActionError message={rowFailure[t.id]} />
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}

      {deleteCandidate && (
        <ConfirmModal
          title="Delete tournament?"
          body={
            deleteCandidate.paidRegCount === null ? (
              <div>
                <p style={{ margin: "0 0 12px", fontWeight: 600, color: dangerFg }}>
                  Couldn't check for paid registrations. This tournament may have some.
                </p>
                <p style={{ margin: 0 }}>
                  Deleting <strong>{deleteCandidate.tournament.name}</strong> will hide it from all views. Its records
                  are preserved and remain recoverable by an admin.
                </p>
              </div>
            ) : deleteCandidate.paidRegCount > 0 ? (
              <div>
                <p
                  style={{ margin: "0 0 12px", fontWeight: 600, color: dangerFg }}
                >
                  Warning: {deleteCandidate.paidRegCount} paid or pending
                  registration
                  {deleteCandidate.paidRegCount !== 1 ? "s" : ""} exist for this
                  tournament.
                </p>
                <p style={{ margin: "0 0 8px" }}>
                  Deleting <strong>{deleteCandidate.tournament.name}</strong>{" "}
                  will hide it from all views. Payment and registration records
                  are preserved and remain recoverable by an admin.
                </p>
                <p style={{ margin: 0 }}>
                  Consider archiving instead — it hides the tournament without
                  affecting any records.
                </p>
              </div>
            ) : (
              <>
                Delete <strong>{deleteCandidate.tournament.name}</strong>? This
                is a soft delete — the tournament is hidden but its data remains
                recoverable.
              </>
            )
          }
          confirmLabel={
            deleteCandidate.paidRegCount === 0 ? "Delete" : "Delete anyway"
          }
          onCancel={() => setDeleteCandidate(null)}
          onConfirm={() => executeDelete(deleteCandidate.tournament)}
        />
      )}
    </div>
  );
}

const thStyle: CSSProperties = {
  textAlign: "left",
  padding: "10px 12px",
  fontSize: 11,
  color: inkMuted,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  fontWeight: 600,
  fontFamily: headingFontStack,
};

const tdStyle: CSSProperties = {
  padding: "12px 8px",
};

function tabBtnStyle(selected: boolean): CSSProperties {
  return {
    padding: "0 16px",
    minHeight: 44,
    background: "none",
    border: "none",
    borderBottom: selected
      ? `2px solid ${courtBlue}`
      : "2px solid transparent",
    color: selected ? courtBlue : inkMuted,
    fontSize: 14,
    fontWeight: selected ? 600 : 400,
    cursor: "pointer",
    fontFamily: "inherit",
    marginBottom: -1,
  };
}

function rowActionBtn(busy: boolean, destructive: boolean): CSSProperties {
  return {
    background: "none",
    border: "none",
    color: destructive ? dangerFg : inkMuted,
    fontSize: 13,
    cursor: busy ? "not-allowed" : "pointer",
    padding: "0 8px",
    minHeight: 44,
    fontFamily: "inherit",
    opacity: busy ? 0.5 : 1,
  };
}

function StatusBadge({ status }: { status: TournamentStatus }) {
  const palette: Record<TournamentStatus, { bg: string; fg: string }> = {
    draft: { bg: cream, fg: inkSoft },
    published: { bg: successBg, fg: successFg },
    closed: { bg: warnBg, fg: warnFg },
    completed: { bg: infoBg, fg: infoFg },
    cancelled: { bg: dangerBg, fg: dangerFg },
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
        fontSize: 12,
        fontWeight: 600,
        fontFamily: bodyFontStack,
      }}
    >
      {status}
    </span>
  );
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
