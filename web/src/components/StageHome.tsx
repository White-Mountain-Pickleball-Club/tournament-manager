import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { AllToolsPanel } from "./AllToolsPanel";
import { AllToolsIcon, ROW_ICON, STAGE_ICON } from "./stageIcons";
import { fitPanelOnScreen, movePanelFocus, useMenuDismiss } from "../hooks/useMenuDismiss";
import {
  STAGES,
  stageRow,
  type RowFacts,
  type RowItem,
  type Stage,
  type Tool,
  type ToolContext,
  type ToolId,
} from "../lib/tournamentStage";
import { dangerFg, headingFontStack, ink, warnBg, warnFg } from "../lib/publicTheme";

// The button row of a tournament, the same on every one of its pages (#1392,
// #1396; built from mockups/tournament-admin-stages.html; TournamentLayout mounts it): the stage's main tool,
// up to two more, All tools, then the stage picker. Every button looks the same:
// a line along the top marks the open page, and nothing else is marked (#1412). The stage picker only changes the view; the
// tournament's own stage ("Now") never moves from browsing.

type Open = "stage" | "tools" | null;

export function StageHome({
  stage,
  nowStage,
  onStage,
  tools,
  ctx,
  facts,
  currentToolId,
  busy,
  onAction,
}: {
  stage: Stage;
  /** The stage the tournament is actually at (tagged "Now"). */
  nowStage: Stage;
  onStage: (s: Stage) => void;
  tools: Tool[];
  ctx: ToolContext;
  facts: RowFacts;
  /** The page that is open; its button is marked. Absent on the home. */
  currentToolId?: ToolId;
  busy: boolean;
  onAction: (a: NonNullable<Tool["action"]>) => void;
}) {
  const [open, setOpen] = useState<Open>(null);
  // On a computer the stage list hangs under its own button.
  const [pickerX, setPickerX] = useState(0);
  const wrapRef = useRef<HTMLElement | null>(null);
  const stageBtn = useRef<HTMLButtonElement | null>(null);
  const toolsBtn = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(
    (refocus: boolean) => {
      setOpen(null);
      if (refocus) (open === "stage" ? stageBtn : toolsBtn).current?.focus();
    },
    [open],
  );
  useMenuDismiss(open !== null, close, wrapRef);
  useEffect(() => {
    if (open) fitPanelOnScreen(wrapRef.current);
  }, [open]);

  const row = stageRow(stage, ctx, facts, tools);
  const items = [row.main, ...row.others];
  const StageIcon = STAGE_ICON[stage];
  const stageLabel = STAGES.find((s) => s.key === stage)?.label ?? "";

  const renderItem = (it: RowItem) => {
    const tool = tools.find((t) => t.id === it.toolId);
    const Icon = ROW_ICON[it.icon];
    const cls = "td-b";
    const inner = (
      <>
        {it.number != null ? (
          <b className="td-num">{it.number}</b>
        ) : (
          <Icon aria-hidden="true" />
        )}
        <span>{it.label}</span>
      </>
    );
    if (it.disabledReason || !tool)
      return (
        <button key={it.toolId} type="button" className={cls} disabled title={it.disabledReason}>
          {inner}
        </button>
      );
    if (tool.to)
      return (
        <Link
          key={it.toolId}
          to={tool.to}
          className={cls}
          aria-current={it.toolId === currentToolId ? "page" : undefined}
        >
          {inner}
        </Link>
      );
    return (
      <button
        key={it.toolId}
        type="button"
        className={cls}
        disabled={busy}
        onClick={() => tool.action && onAction(tool.action)}
      >
        {inner}
      </button>
    );
  };

  return (
    <section id="stage-home" aria-label="Tournament stage" className="td-bar" ref={wrapRef}>
      <div className="td-row" style={{ ["--td-n" as string]: items.length + 2 }}>
        {items.map((it) => renderItem(it))}
        <button
          ref={toolsBtn}
          type="button"
          className="td-b"
          aria-expanded={open === "tools"}
          aria-controls="stage-all-tools"
          onClick={() => setOpen(open === "tools" ? null : "tools")}
        >
          <AllToolsIcon aria-hidden="true" />
          <span>All tools</span>
        </button>
        <button
          ref={stageBtn}
          type="button"
          className="td-b st"
          aria-expanded={open === "stage"}
          aria-controls="stage-picker"
          aria-label={`Stage: ${stageLabel}. Look at another stage`}
          onClick={(e) => {
            setPickerX(e.currentTarget.offsetLeft);
            setOpen(open === "stage" ? null : "stage");
          }}
        >
          <StageIcon aria-hidden="true" />
          <span>{stageLabel}</span>
          <ChevronDown className="td-ch" aria-hidden="true" />
        </button>
        {open === "stage" && (
          <div id="stage-picker" role="region" aria-label="Stages" className="td-pn s" style={{ ["--td-x" as string]: `${pickerX}px` }} onKeyDown={movePanelFocus}>
            <p>Look at another stage. This doesn&rsquo;t change the tournament.</p>
            {STAGES.map((s) => {
              const Icon = STAGE_ICON[s.key];
              return (
                <button
                  key={s.key}
                  type="button"
                  className="td-mi"
                  aria-current={s.key === stage ? "true" : undefined}
                  onClick={() => {
                    close(true);
                    onStage(s.key);
                  }}
                >
                  <Icon aria-hidden="true" />
                  <span>
                    {s.label}
                    <small>{s.desc}</small>
                  </span>
                  {s.key === nowStage && <em>Now</em>}
                  {s.key === stage && <em>Viewing</em>}
                </button>
              );
            })}
          </div>
        )}
        {open === "tools" && (
          <AllToolsPanel
            id="stage-all-tools"
            tools={tools}
            publicPath={ctx.publicPath}
            currentStage={tools.find((t) => t.id === currentToolId)?.group ?? stage}
            currentToolId={currentToolId}
            busy={busy}
            onAction={onAction}
            onPick={() => setOpen(null)}
          />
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
        marginBottom: 18,
        border: `1px solid ${warnFg}`,
        background: warnBg,
        borderRadius: 8,
        padding: "10px 14px",
      }}
    >
      <h2 id="needs-you-h" style={{ margin: "0 0 4px", fontFamily: headingFontStack, fontSize: 15, fontWeight: 400, textTransform: "uppercase", letterSpacing: "0.06em", color: ink }}>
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
      <Link to={to} className="td-bt q">
        {linkLabel}
      </Link>
    </div>
  );
}
