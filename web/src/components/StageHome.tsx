import { useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { SectionTabs } from "./SectionTabs";
import { PublicPageLink } from "./PublicPageLink";
import {
  STAGES,
  groupedTools,
  stageFocus,
  stageTools,
  type Stage,
  type Tool,
  type ToolContext,
} from "../lib/tournamentStage";
import {
  bg,
  bodyFontStack,
  courtBlue,
  dangerBg,
  dangerFg,
  headingFontStack,
  ink,
  inkMuted,
  inkSoft,
  rule,
  warnBg,
  warnFg,
} from "../lib/publicTheme";

// Stage area of the tournament admin home (#1347, brief
// docs/design/tournament-admin-stages.md): five stage tabs, the one filled
// button for the stage, a "Needs you" slot, a short tool list, and an
// All tools disclosure that lists every tool from the old header.

export function StageHome({
  stage,
  nowStage,
  onStage,
  tools,
  ctx,
  readyToPublish,
  statusLine,
  busy,
  onAction,
  needsYou,
}: {
  stage: Stage;
  /** The stage the tournament is actually at (tagged "Now"). */
  nowStage: Stage;
  onStage: (s: Stage) => void;
  tools: Tool[];
  ctx: ToolContext;
  readyToPublish: boolean;
  /** Plain text for what's missing on Build ("Needs a venue"). */
  statusLine: ReactNode;
  busy: boolean;
  onAction: (a: NonNullable<Tool["action"]>) => void;
  needsYou: ReactNode;
}) {
  const [allOpen, setAllOpen] = useState(false);
  const focus = stageFocus(stage, ctx, readyToPublish);
  const filled = tools.find((t) => t.id === focus.id);
  const secondary = stageTools(stage, tools, focus.id);

  const renderTool = (t: Tool, kind: "filled" | "outline" | "danger", disabledReason?: string) => {
    const style = kind === "filled" ? filledBtn : kind === "danger" ? dangerBtn : outlineBtn;
    if (t.id === "public-page") return <PublicPageLink key={t.id} path={ctx.publicPath} tall />;
    if (t.to) {
      return disabledReason ? (
        <button key={t.id} type="button" disabled style={{ ...style, opacity: 0.5, cursor: "not-allowed" }}>
          {t.label}
        </button>
      ) : (
        <Link key={t.id} to={t.to} style={style}>
          {t.label}
        </Link>
      );
    }
    return (
      <button
        key={t.id}
        type="button"
        disabled={busy}
        onClick={() => t.action && onAction(t.action)}
        style={{ ...style, opacity: busy ? 0.6 : 1, cursor: busy ? "not-allowed" : "pointer" }}
      >
        {t.label}
      </button>
    );
  };

  return (
    <section aria-label="Tournament stage" style={{ marginTop: 20 }}>
      <SectionTabs
        compact
        tabs={STAGES.map((s) => ({
          key: s.key,
          label: s.label,
          badge: s.key === nowStage ? "Now" : undefined,
        }))}
        value={stage}
        onChange={onStage}
        idPrefix="stage"
        ariaLabel="Tournament stage"
      />
      <div role="tabpanel" id={`stage-panel-${stage}`} aria-labelledby={`stage-tab-${stage}`}>
        {filled ? (
          <div className="stage-filled">{renderTool(filled, "filled", focus.disabledReason)}</div>
        ) : null}
        {focus.disabledReason && <p style={noteStyle}>{focus.disabledReason}</p>}
        {stage === "build" && statusLine && <p style={noteStyle}>{statusLine}</p>}

        {needsYou}

        {secondary.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
            {secondary.map((t) => renderTool(t, "outline"))}
          </div>
        )}
      </div>

      <div style={{ marginTop: 16 }}>
        <button
          type="button"
          aria-expanded={allOpen}
          aria-controls="stage-all-tools"
          onClick={() => setAllOpen((o) => !o)}
          style={disclosureBtn}
        >
          {allOpen ? "Hide all tools ▴" : "All tools ▾"}
        </button>
        {allOpen && (
          <div id="stage-all-tools" role="region" aria-label="All tools" style={{ marginTop: 8 }}>
            {groupedTools(tools).map((g) => (
              <div key={g.title} style={{ marginTop: 12 }}>
                <div style={groupTitle}>{g.title}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {g.tools.map((t) => renderTool(t, t.danger ? "danger" : "outline"))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// "Needs you" band: people waiting on the organizer. Hidden when empty.
export function NeedsYou({
  empty,
  error,
  children,
}: {
  empty: boolean;
  error: boolean;
  children: ReactNode;
}) {
  if (empty && !error) return null;
  return (
    <section
      role="region"
      aria-labelledby="needs-you-h"
      style={{
        marginTop: 12,
        border: `1px solid ${warnFg}`,
        background: warnBg,
        borderRadius: 8,
        padding: "12px 14px",
      }}
    >
      <h2 id="needs-you-h" style={{ margin: "0 0 4px", fontFamily: headingFontStack, fontSize: 14, textTransform: "uppercase", letterSpacing: "0.06em", color: ink }}>
        Needs you
      </h2>
      {error && (
        <p style={{ margin: "4px 0", fontSize: 13, color: dangerFg }}>Couldn't load requests. Reload the page to try again.</p>
      )}
      {children}
    </section>
  );
}

export function NeedsRow({ count, to, label, linkLabel }: { count: number; to: string; label: string; linkLabel: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", minHeight: 44, fontSize: 14, color: ink }}>
      <strong>{count}</strong>
      <span style={{ flex: 1, minWidth: 120 }}>{label}</span>
      <Link to={to} style={{ ...linkBtn }}>
        {linkLabel}
      </Link>
    </div>
  );
}

const base: CSSProperties = {
  boxSizing: "border-box",
  minHeight: 44,
  padding: "0 16px",
  borderRadius: 6,
  fontSize: 13,
  fontWeight: 600,
  fontFamily: headingFontStack,
  letterSpacing: "0.04em",
  textTransform: "uppercase",
  textDecoration: "none",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  whiteSpace: "nowrap",
};

// Exported so the events section can use the same 44px button language.
export const filledBtn: CSSProperties = { ...base, background: ink, color: bg, border: `2px solid ${ink}` };
export const outlineBtn: CSSProperties = { ...base, background: "transparent", color: ink, border: `2px solid ${ink}` };
const dangerBtn: CSSProperties = { ...base, background: dangerBg, color: dangerFg, border: `1px solid ${dangerFg}`, fontWeight: 500 };
const linkBtn: CSSProperties = { ...base, border: `1px solid ${rule}`, color: courtBlue, background: bg, fontWeight: 600 };

const noteStyle: CSSProperties = { margin: "8px 0 0", fontSize: 13, color: inkSoft, lineHeight: 1.5, fontFamily: bodyFontStack };
const disclosureBtn: CSSProperties = {
  ...base,
  background: "transparent",
  color: inkSoft,
  border: `1px solid ${rule}`,
  fontWeight: 500,
};
const groupTitle: CSSProperties = {
  fontSize: 11,
  color: inkMuted,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  fontFamily: headingFontStack,
  marginBottom: 6,
};
