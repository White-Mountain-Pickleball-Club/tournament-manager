import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { SectionTabs } from "./SectionTabs";
import { PublicPageLink } from "./PublicPageLink";
import { AllToolsMenu } from "./AllToolsMenu";
import { dangerBtn, filledBtn, outlineBtn, toolBtnBase } from "./toolButtonStyles";

export { filledBtn, outlineBtn };
import {
  STAGES,
  stageFocus,
  stageTools,
  type Stage,
  type Tool,
  type ToolContext,
} from "../lib/tournamentStage";
import {
  bodyFontStack,
  courtBlue,
  dangerFg,
  headingFontStack,
  bg,
  ink,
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
  notice,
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
  /** Why the last action on this section was refused; shown where it was pressed. */
  notice?: ReactNode;
}) {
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
    <section id="stage-home" aria-label="Tournament stage" style={{ marginTop: 20 }}>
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

        {notice}

        {needsYou}

        {secondary.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
            {secondary.map((t) => renderTool(t, "outline"))}
          </div>
        )}
      </div>

      <div style={{ marginTop: 16 }}>
        <AllToolsMenu
          id="stage-all-tools"
          tools={tools}
          publicPath={ctx.publicPath}
          busy={busy}
          onAction={onAction}
        />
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

const linkBtn: CSSProperties = { ...toolBtnBase, border: `1px solid ${rule}`, color: courtBlue, background: bg, fontWeight: 600 };

const noteStyle: CSSProperties = { margin: "8px 0 0", fontSize: 13, color: inkSoft, lineHeight: 1.5, fontFamily: bodyFontStack };
