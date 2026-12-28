import { useEffect, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import {
  EMAIL_KINDS,
  deliveryAt,
  deliveryState,
  emailKindLabel,
  fetchBroadcasts,
  fetchBroadcastRecipients,
  type BroadcastSummary,
  type BroadcastRecipient,
} from "../../lib/contactBroadcasts";
import {
  ink,
  inkSoft,
  inkMuted,
  cream,
  rule,
  ruleSoft,
  successFg,
  infoFg,
  dangerFg,
  bodyFontStack,
  headingFontStack,
  inlineActionStyle,
  inputStyle,
  statusPanelStyle,
} from "../../lib/publicTheme";
import { PlayerLink } from "../../components/PlayerLink";

// Every email sent for a club and how it landed (see lib/contactBroadcasts).
// Rendered as the "History" tab of the Email page — the page supplies the
// heading/tab chrome, so this component is just the filter, loader + list.
export function EmailHistory() {
  const { org } = useCurrentOrg();
  const [params, setParams] = useSearchParams();
  const kind = EMAIL_KINDS.find((k) => k.value === params.get("type"))?.value ?? null;
  const [filtered, setFiltered] = useState(false);
  const setKind = (k: string | null) => {
    setFiltered(true);
    setParams(k ? { tab: "history", type: k } : { tab: "history" }, { replace: true });
  };

  if (!org) return null;
  return (
    <EmailList
      key={`${org.id}|${kind}`}
      orgId={org.id}
      kind={kind}
      focusFilter={filtered}
      onKind={setKind}
      onCompose={() => setParams({}, { replace: true })}
    />
  );
}

// Keyed by club and type, so changing the filter starts a fresh list.
function EmailList({
  orgId,
  kind,
  focusFilter,
  onKind,
  onCompose,
}: {
  orgId: string;
  kind: string | null;
  /** The list restarts on a new type; keep keyboard focus on the filter. */
  focusFilter: boolean;
  onKind: (kind: string | null) => void;
  onCompose: () => void;
}) {
  const [sends, setSends] = useState<BroadcastSummary[] | null>(null);
  const [more, setMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchBroadcasts(orgId, { kind }).then(
      (page) => {
        if (cancelled) return;
        setSends(page.sends);
        setMore(page.more);
      },
      () => {
        if (!cancelled) setLoadError(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [orgId, kind, attempt]);

  const retry = () => {
    setLoadError(false);
    setAttempt((n) => n + 1);
  };

  const showMore = async () => {
    if (!sends || loadingMore) return;
    setLoadingMore(true);
    setMoreError(false);
    try {
      const page = await fetchBroadcasts(orgId, { kind, offset: sends.length });
      // An email sent since the first page shifts the offset; skip repeats.
      const seen = new Set(sends.map((b) => b.id));
      setSends([...sends, ...page.sends.filter((b) => !seen.has(b.id))]);
      setMore(page.more);
    } catch {
      setMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div style={{ fontFamily: bodyFontStack, color: ink }}>
      {!!sends?.length && (
        <p style={{ margin: "0 0 12px", fontSize: 13, color: inkSoft, lineHeight: 1.5 }}>
          Every email sent for your club, newest first. Tap one to see who got it.
        </p>
      )}
      {(kind || sends === null || sends.length > 0) && !(loadError && !kind) && (
        <select
          aria-label="Filter by type"
          autoFocus={focusFilter}
          value={kind ?? ""}
          onChange={(e) => onKind(e.target.value || null)}
          style={{
            ...inputStyle,
            display: "block",
            minHeight: 44,
            maxWidth: 360,
            fontSize: 16,
            borderColor: inkMuted,
            marginBottom: 16,
          }}
        >
          <option value="">All emails</option>
          {EMAIL_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
      )}

      {loadError ? (
        <LoadFailed text="Couldn't load your email history." onRetry={retry} />
      ) : sends === null ? (
        <div role="status" style={{ color: inkSoft }}>
          Loading…
        </div>
      ) : sends.length === 0 ? (
        <div
          style={{
            border: `1px dashed ${rule}`,
            borderRadius: 10,
            padding: 28,
            textAlign: "center",
            color: inkSoft,
            background: cream,
            lineHeight: 1.5,
          }}
        >
          {kind
            ? "No emails of this type yet."
            : "No emails yet. Anything sent for your club shows here, including partner invites and waitlist offers."}
          <div style={{ marginTop: 14 }}>
            <button
              type="button"
              onClick={() => (kind ? onKind(null) : onCompose())}
              style={quietBtn}
            >
              {kind ? "Show all emails" : "Write an email"}
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {sends.map((b) => (
            <SendCard
              key={b.id}
              broadcast={b}
              open={openId === b.id}
              onToggle={() => setOpenId(openId === b.id ? null : b.id)}
            />
          ))}
          {moreError ? (
            <LoadFailed text="Couldn't load more emails." onRetry={() => void showMore()} />
          ) : (
            more && (
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void showMore()}
                style={{ ...quietBtn, width: "100%", maxWidth: 360, alignSelf: "center" }}
              >
                {loadingMore ? "Loading…" : "Show more"}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}

function LoadFailed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      style={{
        ...statusPanelStyle("danger"),
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
      }}
    >
      <span>{text}</span>
      <button type="button" onClick={onRetry} style={{ ...inlineActionStyle, alignSelf: "center", color: "inherit" }}>
        Try again
      </button>
    </div>
  );
}

function SendCard({
  broadcast,
  open,
  onToggle,
}: {
  broadcast: BroadcastSummary;
  open: boolean;
  onToggle: () => void;
}) {
  const c = broadcast.counts;
  const sent = broadcast.recipientCount;
  const only = broadcast.only;
  return (
    <div style={{ border: `1px solid ${rule}`, borderRadius: 10, overflow: "hidden" }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        style={{
          width: "100%",
          textAlign: "left",
          background: cream,
          border: "none",
          cursor: "pointer",
          padding: "14px 16px",
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontFamily: bodyFontStack,
          color: ink,
        }}
      >
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <span style={{ flex: "1 1 260px", minWidth: 0, overflowWrap: "anywhere" }}>
            <span style={{ display: "block", fontWeight: 700, fontSize: 15 }}>{broadcast.subject}</span>
            <span style={{ display: "block", fontSize: 14, marginTop: 2 }}>
              To {only ? only.playerName || only.email : `${sent} ${sent === 1 ? "person" : "people"}`}
            </span>
            <span style={{ display: "block", fontSize: 12, color: inkSoft, marginTop: 2 }}>
              <span style={{ fontWeight: 600 }}>{emailKindLabel(broadcast.kind)}</span> ·{" "}
              {fmtDateTime(broadcast.sentAt)}
            </span>
          </span>
          <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            {only ? (
              <Delivery r={only} />
            ) : (
              <>
                <Stat label="Delivered" value={c.delivered} total={sent} color={successFg} />
                <Stat label="Opened" value={c.opened} total={sent} color={infoFg} />
                <Stat label="Clicked" value={c.clicked} total={sent} color={infoFg} />
                {c.bounced > 0 && <Stat label="Bounced" value={c.bounced} total={sent} color={dangerFg} />}
                {c.complained > 0 && <Stat label="Spam" value={c.complained} total={sent} color={dangerFg} />}
                {c.unsubscribed > 0 && <Stat label="Unsub" value={c.unsubscribed} total={sent} color={inkSoft} />}
              </>
            )}
          </span>
        </span>
        <span aria-hidden style={{ flex: "0 0 20px", textAlign: "center", color: inkSoft, fontSize: 13 }}>
          {open ? "▲" : "▼"}
        </span>
      </button>
      {open && <RecipientList broadcastId={broadcast.id} />}
    </div>
  );
}

function Delivery({ r }: { r: BroadcastRecipient }) {
  const state = deliveryState(r);
  return (
    <>
      <StatusPill status={state} />
      {state === "sent" && !r.tracked && (
        <span style={{ fontSize: 12, color: inkSoft }}> · delivery not tracked</span>
      )}
    </>
  );
}

function Stat({ label, value, total, color }: { label: string; value: number; total: number; color: string }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <span
      title={`${value} of ${total} (${pct}%)`}
      style={{
        display: "inline-flex",
        gap: 5,
        alignItems: "baseline",
        fontSize: 12,
        padding: "3px 8px",
        borderRadius: 999,
        background: "#fff",
        border: `1px solid ${ruleSoft}`,
      }}
    >
      <strong style={{ color }}>{value}</strong>
      <span style={{ color: inkSoft }}>{label}</span>
    </span>
  );
}

function RecipientList({ broadcastId }: { broadcastId: string }) {
  const [rows, setRows] = useState<BroadcastRecipient[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchBroadcastRecipients(broadcastId);
        if (!cancelled) setRows(data);
      } catch {
        if (!cancelled) setErr("Couldn't load who got this. Close it and open it again.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [broadcastId]);

  if (err) {
    return (
      <div role="alert" style={{ ...statusPanelStyle("danger"), margin: 12 }}>
        {err}
      </div>
    );
  }
  if (rows === null) return <div role="status" style={{ padding: 14, color: inkSoft, fontSize: 13 }}>Loading recipients…</div>;

  return (
    <div style={{ borderTop: `1px solid ${ruleSoft}` }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ background: "#fff" }}>
            <th style={thStyle}>Recipient</th>
            <th style={thStyle}>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} style={{ borderTop: `1px solid ${ruleSoft}` }}>
              <td style={{ ...tdStyle, overflowWrap: "anywhere" }}>
                {r.playerName && (
                  <div>
                    <PlayerLink playerId={r.playerId} name={r.playerName} />
                  </div>
                )}
                <div style={{ color: r.playerName ? inkSoft : undefined }}>{r.email}</div>
              </td>
              <td style={tdStyle}>
                <Delivery r={r} />
                <div style={{ fontSize: 12, color: inkSoft, marginTop: 2 }}>
                  {fmtDateTime(deliveryAt(r))}
                </div>
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td style={{ ...tdStyle, color: inkSoft }} colSpan={2}>
                No recipient records for this send.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const map: Record<string, { bg: string; fg: string; label: string }> = {
    sent: { bg: "#f1f3f4", fg: inkSoft, label: "Sent" },
    delivery_delayed: { bg: "#fff7e6", fg: "#8a6d1a", label: "Delayed" },
    delivered: { bg: "#e8f5ea", fg: "#2c7a3d", label: "Delivered" },
    opened: { bg: "#e7f0fb", fg: "#1e5fb0", label: "Opened" },
    clicked: { bg: "#e7f0fb", fg: "#1e5fb0", label: "Clicked" },
    bounced: { bg: "#fdeaea", fg: "#b3352c", label: "Bounced" },
    complained: { bg: "#fdeaea", fg: "#b3352c", label: "Spam" },
    unsubscribed: { bg: "#f1f3f4", fg: inkSoft, label: "Unsubscribed" },
    failed: { bg: "#fdeaea", fg: "#b3352c", label: "Not sent" },
  };
  const s = map[status] ?? map.sent;
  return (
    <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, whiteSpace: "nowrap", background: s.bg, color: s.fg }}>
      {s.label}
    </span>
  );
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const quietBtn: CSSProperties = {
  minHeight: 44,
  padding: "8px 18px",
  borderRadius: 8,
  border: `1px solid ${inkMuted}`,
  background: "#fff",
  color: ink,
  fontSize: 14,
  fontWeight: 600,
  fontFamily: bodyFontStack,
  cursor: "pointer",
};
const thStyle: CSSProperties = {
  textAlign: "left",
  padding: "8px 12px",
  fontSize: 11,
  fontWeight: 700,
  color: inkSoft,
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  fontFamily: headingFontStack,
};
const tdStyle: CSSProperties = { padding: "8px 12px", color: ink, verticalAlign: "top" };
