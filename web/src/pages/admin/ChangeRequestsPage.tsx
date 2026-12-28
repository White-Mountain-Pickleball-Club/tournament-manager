import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { useAuth } from "../../auth/AuthProvider";
import type { Database } from "../../types/supabase";
import {
  ink,
  inkSoft,
  inkMuted,
  rule,
  ruleSoft,
  bg,
  cream,
  courtBlue,
  successBg,
  successFg,
  dangerBg,
  dangerFg,
  warnBg,
  warnFg,
  pageH1Style,
  ctaPrimaryStyle,
  ctaSecondaryStyle,
  inlineActionStyle,
  statusPanelStyle,
  bodyFontStack,
} from "../../lib/publicTheme";
import { PlayerLink } from "../../components/PlayerLink";

type Tournament = Database["public"]["Tables"]["tournaments"]["Row"];
type ChangeRequest =
  Database["public"]["Tables"]["tournament_change_requests"]["Row"];
type ChangeRequestKind =
  Database["public"]["Enums"]["change_request_kind"];
type ChangeRequestStatus =
  Database["public"]["Enums"]["change_request_status"];

type RequestRow = ChangeRequest & {
  player: { first_name: string; last_name: string; email: string | null } | null;
};

const KIND_LABELS: Record<ChangeRequestKind, string> = {
  division_change: "Division change",
  partner_change: "Partner change",
  withdrawal: "Withdrawal",
  other: "Other",
};

// `approved` is the database's word for "the organizer dealt with it".
const STATUS_LABELS: Record<ChangeRequestStatus, string> = {
  open: "Open",
  approved: "Done",
  denied: "Denied",
  cancelled: "Cancelled",
};

const STATUS_COLORS: Record<
  ChangeRequestStatus,
  { bg: string; fg: string }
> = {
  open: { bg: warnBg, fg: warnFg },
  approved: { bg: successBg, fg: successFg },
  denied: { bg: dangerBg, fg: dangerFg },
  cancelled: { bg: bg, fg: inkMuted },
};

function StatusBadge({ status }: { status: ChangeRequestStatus }) {
  const c = STATUS_COLORS[status];
  return (
    <span
      style={{
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 600,
        background: c.bg,
        color: c.fg,
        whiteSpace: "nowrap",
      }}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

function KindBadge({ kind }: { kind: ChangeRequestKind }) {
  return (
    <span
      style={{
        padding: "2px 8px",
        borderRadius: 4,
        fontSize: 11,
        fontWeight: 600,
        background: bg,
        color: inkSoft,
        whiteSpace: "nowrap",
        border: `1px solid ${ruleSoft}`,
      }}
    >
      {KIND_LABELS[kind]}
    </span>
  );
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function extractNote(payload: unknown): string {
  if (
    payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    "note" in payload &&
    typeof (payload as Record<string, unknown>).note === "string"
  ) {
    return (payload as Record<string, string>).note;
  }
  return "";
}

const rowBtn: CSSProperties = {
  flex: "1 1 120px",
  maxWidth: 200,
  minHeight: 44,
  padding: "8px 14px",
  borderRadius: 8,
  border: `1px solid ${inkMuted}`,
  background: "#fff",
  color: inkSoft,
  fontSize: 14,
  fontWeight: 500,
  fontFamily: bodyFontStack,
  cursor: "pointer",
  whiteSpace: "nowrap",
};
const doneBtn: CSSProperties = { ...rowBtn, border: `1px solid ${ink}`, color: ink, fontWeight: 600 };
const busyStyle: CSSProperties = { opacity: 0.7, cursor: "not-allowed" };
const fieldStyle: CSSProperties = {
  display: "block",
  width: "100%",
  minHeight: 44,
  marginTop: 6,
  padding: "8px 10px",
  border: `1px solid ${inkMuted}`,
  borderRadius: 6,
  fontSize: 16,
  fontFamily: bodyFontStack,
  background: "#fff",
  color: ink,
  boxSizing: "border-box",
};

const TAKEN = "Someone else already changed this request, so yours wasn't saved.";

export default function ChangeRequestsPage() {
  const { org } = useCurrentOrg();
  const { user } = useAuth();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // In the URL so coming back from a player's page keeps the tab.
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get("tab") === "all" ? "all" : "open";
  const setTab = (t: "open" | "all") => {
    setJustClosed(new Set());
    setFocusRow(null);
    setSearchParams(t === "all" ? { tab: "all" } : {}, { replace: true });
  };

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");
  const [resolutionStatus, setResolutionStatus] = useState<"approved" | "denied">("approved");
  // Per row, so one slow save never blocks another request.
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());
  const [rowErrors, setRowErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const setRowError = (id: string, text: string | null) =>
    setRowErrors((errs) => {
      const next = new Map(errs);
      if (text) next.set(id, text);
      else next.delete(id);
      return next;
    });
  // Closed since the Open tab was shown: each keeps its place as a line with
  // Undo, so the answer is where the button was.
  const [justClosed, setJustClosed] = useState<ReadonlySet<string>>(new Set());
  // The pressed button is replaced by what comes next, so focus moves there.
  const nextRef = useRef<(HTMLDivElement & HTMLButtonElement) | null>(null);
  const [focusRow, setFocusRow] = useState<{ id: string } | null>(null);
  useEffect(() => {
    const typing = document.activeElement?.matches("textarea, select, input");
    if (focusRow && !typing) nextRef.current?.focus();
  }, [focusRow]);

  useEffect(() => {
    if (!org || !tournamentSlug) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);

      const { data: t, error: tErr } = await supabase
        .from("tournaments")
        .select("*")
        .eq("organization_id", org.id)
        .eq("slug", tournamentSlug)
        .is("deleted_at", null)
        .maybeSingle();
      if (cancelled) return;
      if (tErr) { setError(tErr.message); setLoading(false); return; }
      if (!t) { setError("Tournament not found."); setLoading(false); return; }
      setTournament(t);

      const { data, error: rErr } = await supabase
        .from("tournament_change_requests")
        .select("*, player:players!player_id(first_name, last_name, email)")
        .eq("tournament_id", t.id)
        .order("created_at", { ascending: false });
      if (cancelled) return;
      if (rErr) { setError(rErr.message); setLoading(false); return; }

      setRows((data ?? []) as unknown as RequestRow[]);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [org, tournamentSlug]);

  // `note` is only passed when the organizer edited it, so closing or reopening
  // a request in one tap keeps whatever was written before.
  const save = async (
    req: RequestRow,
    status: "open" | "approved" | "denied",
    note?: string,
  ) => {
    if (!user || savingIds.has(req.id)) return;
    const otherOpen = expandedId !== null && expandedId !== req.id;
    setSavingIds((ids) => new Set(ids).add(req.id));
    setRowError(req.id, null);
    const now = new Date().toISOString();
    const closing = status !== "open";
    const { data, error: err } = await supabase
      .from("tournament_change_requests")
      .update({
        status,
        ...(note === undefined ? {} : { organizer_resolution: note.trim() || null }),
        resolved_by: closing ? user.id : null,
        resolved_at: closing ? now : null,
        updated_at: now,
      })
      .eq("id", req.id)
      // Only if nobody else changed it since this page loaded.
      .eq("status", req.status)
      .select("*");
    const { data: current } =
      !err && !data?.length
        ? await supabase.from("tournament_change_requests").select("*").eq("id", req.id).maybeSingle()
        : { data: null };
    setSavingIds((ids) => {
      const next = new Set(ids);
      next.delete(req.id);
      return next;
    });
    // Without permission the update changes nothing and reports no error.
    const saved = data?.[0];
    if (current && current.status !== req.status) {
      setRows((rs) => rs.map((r) => (r.id === req.id ? { ...r, ...current } : r)));
      setJustClosed((prev) => new Set(prev).add(req.id));
      setRowError(req.id, TAKEN);
      return;
    }
    if (err || !saved) {
      setRowError(
        req.id,
        closing
          ? `Couldn't mark this as ${status === "denied" ? "denied" : "done"}. It's still open. Try again.`
          : "Couldn't reopen this request. It's still closed. Try again.",
      );
      return;
    }
    setRows((rs) => rs.map((r) => (r.id === req.id ? { ...r, ...saved } : r)));
    // A note being typed on another row stays open.
    setExpandedId((id) => (id === req.id ? null : id));
    setJustClosed((prev) => {
      const next = new Set(prev);
      if (closing) next.add(req.id);
      else next.delete(req.id);
      return next;
    });
    setFocusRow(otherOpen ? null : { id: req.id });
  };

  if (!org) return null;

  if (loading)
    return <div style={{ color: inkMuted, fontSize: 14, fontFamily: bodyFontStack }}>Loading…</div>;

  if (error) {
    return (
      <div
        style={{
          padding: 12,
          background: dangerBg,
          border: `1px solid ${dangerFg}40`,
          borderRadius: 6,
          color: dangerFg,
          fontSize: 14,
          fontFamily: bodyFontStack,
        }}
      >
        {error}
      </div>
    );
  }

  if (!tournament) return null;

  const visible =
    tab === "open"
      ? rows.filter((r) => r.status === "open" || justClosed.has(r.id))
      : rows;

  const openCount = rows.filter((r) => r.status === "open").length;

  const tabBtnStyle = (active: boolean): CSSProperties => ({
    minHeight: 44,
    padding: "6px 16px",
    borderRadius: 6,
    border: "1px solid",
    borderColor: active ? ink : inkMuted,
    background: active ? ink : "#fff",
    color: active ? bg : inkSoft,
    fontSize: 13,
    fontWeight: 500,
    cursor: "pointer",
    fontFamily: bodyFontStack,
  });

  return (
    <div style={{ fontFamily: bodyFontStack }}>

      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 12,
          margin: openCount > 0 ? "16px 0 8px" : "16px 0 20px",
          flexWrap: "wrap",
        }}
      >
        <h1 style={{ ...pageH1Style, fontSize: 22, margin: 0 }}>
          Change requests
        </h1>
        {openCount > 0 && (
          <span
            style={{
              padding: "2px 10px",
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 700,
              background: warnBg,
              color: warnFg,
            }}
          >
            {openCount} open
          </span>
        )}
      </div>

      {openCount > 0 && (
        <p style={{ margin: "0 0 16px", fontSize: 13, color: inkSoft, lineHeight: 1.5, maxWidth: 620 }}>
          Tap Mark as done once you've handled a request, or Respond to add a note.
          Neither changes the player's registration.
        </p>
      )}

      <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
        <button type="button" aria-pressed={tab === "open"} style={tabBtnStyle(tab === "open")} onClick={() => setTab("open")}>
          Open ({openCount})
        </button>
        <button type="button" aria-pressed={tab === "all"} style={tabBtnStyle(tab === "all")} onClick={() => setTab("all")}>
          All ({rows.length})
        </button>
      </div>

      {visible.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {visible.map((req) => {
            const expanded = expandedId === req.id;
            const playerName = req.player
              ? `${req.player.first_name} ${req.player.last_name}`.trim()
              : "Unknown player";
            const note = extractNote(req.payload);
            const saving = savingIds.has(req.id);
            const nextFocus = focusRow?.id === req.id ? nextRef : undefined;
            const dim = saving ? busyStyle : undefined;
            const errorLine = rowErrors.has(req.id) && (
              <div role="alert" style={{ fontSize: 13, color: dangerFg, padding: "0 16px 8px" }}>
                {rowErrors.get(req.id)}
              </div>
            );

            // Closed by someone else: the full card shows what they decided.
            const mine = rowErrors.get(req.id) !== TAKEN;
            if (mine && tab === "open" && justClosed.has(req.id) && req.status !== "open") {
              return (
                <div key={req.id}>
                  <div
                    ref={nextFocus}
                    tabIndex={-1}
                    role="status"
                    style={{
                      ...statusPanelStyle("success"),
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      outline: "none",
                    }}
                  >
                    <span style={{ flex: "1 1 200px", minWidth: 0, overflowWrap: "anywhere" }}>
                      Marked {req.player ? `${playerName}'s` : "this"} request as{" "}
                      {req.status === "denied" ? "denied" : "done"}.
                    </span>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void save(req, "open")}
                      style={{ ...inlineActionStyle, alignSelf: "center", color: successFg, minWidth: 44, ...dim }}
                    >
                      {saving ? "Saving…" : "Undo"}
                    </button>
                  </div>
                  {errorLine && <div style={{ marginTop: 8 }}>{errorLine}</div>}
                </div>
              );
            }

            return (
              <div
                key={req.id}
                style={{
                  border: `1px solid ${req.status === "open" ? `${courtBlue}40` : rule}`,
                  borderRadius: 8,
                  background: req.status === "open" ? cream : "#fff",
                  overflow: "hidden",
                }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "12px 16px" }}>
                  <div style={{ flex: "1 1 240px", minWidth: 0, overflowWrap: "anywhere" }}>
                    <div style={{ fontWeight: 600, fontSize: 14, color: ink, marginBottom: 2 }}>
                      <PlayerLink
                        playerId={req.player ? req.player_id : null}
                        name={playerName}
                        tap
                        // A note being typed would be lost.
                        newTab={expanded}
                      />
                    </div>
                    {req.player?.email && (
                      <div style={{ fontSize: 12, color: inkSoft }}>{req.player.email}</div>
                    )}
                    {note && (
                      <div style={{ fontSize: 13, color: inkSoft, marginTop: 4, lineHeight: 1.45 }}>
                        {note}
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                    <KindBadge kind={req.kind} />
                    <StatusBadge status={req.status} />
                    <span style={{ fontSize: 11, color: inkSoft, whiteSpace: "nowrap" }}>
                      {fmtDate(req.created_at)}
                    </span>
                  </div>
                </div>

                {!(expanded && req.status === "open") && errorLine}
                {req.status !== "cancelled" && (
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      gap: 8,
                      justifyContent: "flex-end",
                      padding: "0 16px 12px",
                    }}
                  >
                    {req.status !== "open" ? (
                      <button
                        type="button"
                        disabled={saving}
                        ref={nextFocus}
                        onClick={() => void save(req, "open")}
                        style={{ ...rowBtn, ...dim }}
                      >
                        {saving ? "Saving…" : "Reopen"}
                      </button>
                    ) : expanded ? (
                      <button type="button" disabled={saving} onClick={() => setExpandedId(null)} style={{ ...rowBtn, ...dim }}>
                        Close
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            setExpandedId(req.id);
                            setResolution(req.organizer_resolution ?? "");
                            setResolutionStatus("approved");
                            setRowError(req.id, null);
                          }}
                          style={{ ...rowBtn, ...dim }}
                        >
                          Respond
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          ref={nextFocus}
                          onClick={() => void save(req, "approved")}
                          style={{ ...doneBtn, ...dim }}
                        >
                          {saving ? "Saving…" : "Mark as done"}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {/* Resolution panel */}
                {req.status !== "open" && req.organizer_resolution && (
                  <div
                    style={{
                      borderTop: `1px solid ${rule}`,
                      padding: "10px 16px",
                      background: bg,
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 600, color: inkMuted, marginBottom: 2 }}>
                      Organizer note
                    </div>
                    <div style={{ fontSize: 13, color: inkSoft }}>
                      {req.organizer_resolution}
                    </div>
                  </div>
                )}

                {expanded && req.status === "open" && (
                  <div
                    style={{
                      borderTop: `1px solid ${rule}`,
                      padding: "14px 16px",
                      background: "#fff",
                    }}
                  >
                    <label
                      htmlFor={`outcome-${req.id}`}
                      style={{ fontSize: 12, fontWeight: 600, color: inkSoft }}
                    >
                      Outcome
                    </label>
                    <select
                      id={`outcome-${req.id}`}
                      value={resolutionStatus}
                      disabled={saving}
                      onChange={(e) =>
                        setResolutionStatus(e.target.value as "approved" | "denied")
                      }
                      style={fieldStyle}
                    >
                      <option value="approved">Done</option>
                      <option value="denied">Denied</option>
                    </select>

                    <label
                      htmlFor={`note-${req.id}`}
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color: inkSoft,
                        display: "block",
                        marginTop: 12,
                      }}
                    >
                      Note (optional)
                    </label>
                    <textarea
                      id={`note-${req.id}`}
                      aria-describedby={`note-help-${req.id}`}
                      value={resolution}
                      readOnly={saving}
                      onChange={(e) => setResolution(e.target.value)}
                      rows={3}
                      placeholder="What did you decide?"
                      style={{ ...fieldStyle, resize: "vertical" }}
                    />
                    <div
                      id={`note-help-${req.id}`}
                      style={{ marginTop: 6, fontSize: 12, color: inkSoft }}
                    >
                      Saved with this request. The player isn't emailed.
                    </div>
                    {errorLine && <div style={{ margin: "8px -16px 0" }}>{errorLine}</div>}
                    <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void save(req, resolutionStatus, resolution)}
                        style={{ ...ctaPrimaryStyle, minHeight: 44, ...(saving && busyStyle) }}
                      >
                        {saving ? "Saving…" : "Save"}
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => setExpandedId(null)}
                        style={{ ...ctaSecondaryStyle, minHeight: 44, ...(saving && busyStyle) }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {(tab === "open" ? openCount : rows.length) === 0 && (
        <div
          style={{
            padding: "32px 0",
            textAlign: "center",
            color: inkSoft,
            fontSize: 14,
          }}
        >
          {tab === "open" ? "No open requests." : "No requests yet."}
        </div>
      )}
    </div>
  );
}
