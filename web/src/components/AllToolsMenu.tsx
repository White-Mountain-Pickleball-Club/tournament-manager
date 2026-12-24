import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { PublicPageLink } from "./PublicPageLink";
import { AllToolsIcon, STAGE_ICON } from "./stageIcons";
import { tdVars } from "./tdTheme";
import { fitPanelOnScreen, useMenuDismiss, movePanelFocus } from "../hooks/useMenuDismiss";
import { dangerTools, groupedTools, type Stage, type Tool, type ToolId } from "../lib/tournamentStage";

type PanelProps = {
  id: string;
  tools: Tool[];
  publicPath: string;
  /** The stage whose group opens first (and is highlighted when groups sit side by side). */
  currentStage?: Stage;
  /** The page you are on: marked aria-current="page", not a link. */
  currentToolId?: ToolId;
  busy?: boolean;
  /** Present only on the tournament home; without it, status actions are left out. */
  onAction?: (a: NonNullable<Tool["action"]>) => void;
  /** Called when a choice is made, so the menu can close. */
  onPick?: () => void;
};

// The panel behind "All tools": every tool, grouped Build, Sign-ups, Set up,
// Run, Wrap up on every page, with Cancel tournament last and on its own.
// Narrow: an accordion, current group open, one open at a time. Wide (page
// area 768px+): the five groups side by side.
export function AllToolsPanel({ id, tools, publicPath, currentStage, currentToolId, busy = false, onAction, onPick }: PanelProps) {
  const shown = onAction ? tools : tools.filter((t) => !t.action);
  const groups = groupedTools(shown);
  const danger = dangerTools(shown);
  const [openGroup, setOpenGroup] = useState<Stage | null>(
    currentStage && groups.some((g) => g.stage === currentStage) ? currentStage : (groups[0]?.stage ?? null),
  );

  const render = (t: Tool) => {
    if (t.id === "public-page") return <PublicPageLink key={t.id} path={publicPath} tall />;
    const label = t.count != null ? `${t.label} (${t.count})` : t.label;
    if (t.id === currentToolId)
      return (
        <span key={t.id} aria-current="page" className="td-t">
          {label}
        </span>
      );
    if (t.to)
      return (
        <Link key={t.id} to={t.to} className="td-t" onClick={onPick}>
          {label}
        </Link>
      );
    return (
      <button
        key={t.id}
        type="button"
        className="td-t"
        disabled={busy}
        onClick={() => {
          onPick?.();
          if (t.action) onAction?.(t.action);
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <div id={id} role="region" aria-label="All tools" className="td-pn tl" onKeyDown={movePanelFocus}>
      <div className="td-gs">
        {groups.map((g) => {
          const Icon = STAGE_ICON[g.stage];
          const o = openGroup === g.stage;
          return (
            <section key={g.stage} className={`td-g${o ? " o" : ""}${g.stage === currentStage ? " cur" : ""}`}>
              <h3>
                <button
                  type="button"
                  className="td-gh"
                  aria-expanded={o}
                  aria-controls={`${id}-${g.stage}`}
                  onClick={() => setOpenGroup(o ? null : g.stage)}
                >
                  <Icon size={22} aria-hidden="true" />
                  <span>{g.title}</span>
                  <ChevronDown className="td-ch2" size={20} aria-hidden="true" />
                </button>
              </h3>
              <div className="td-gw" aria-hidden="true">
                <Icon size={20} />
                {g.title}
              </div>
              <div id={`${id}-${g.stage}`} className="td-gt">
                {g.tools.map(render)}
              </div>
            </section>
          );
        })}
      </div>
      {danger.map((t) => (
        <button
          key={t.id}
          type="button"
          className="td-cx"
          disabled={busy}
          onClick={() => {
            onPick?.();
            if (t.action) onAction?.(t.action);
          }}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

// Self-contained "All tools" button + panel for the tournament pages that are
// not the home (via TournamentHeaderRow). Navigation tools only.
export function AllToolsMenu({
  tools,
  publicPath,
  currentToolId,
}: {
  tools: Tool[];
  publicPath: string;
  currentToolId?: ToolId;
}) {
  const id = `all-tools-${useId().replace(/:/g, "")}`;
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);
  useMenuDismiss(open, close, wrapRef);
  useEffect(() => {
    if (open) fitPanelOnScreen(wrapRef.current?.parentElement ?? null);
  }, [open]);
  const currentStage = tools.find((t) => t.id === currentToolId)?.group;

  return (
    <div ref={wrapRef} style={{ display: "contents", ...tdVars }}>
      <button
        ref={triggerRef}
        type="button"
        className="td-bt"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        style={{ gap: 8 }}
      >
        <AllToolsIcon size={18} aria-hidden="true" />
        All tools
        <ChevronDown size={16} aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : undefined }} />
      </button>
      {open && (
        <AllToolsPanel
          id={id}
          tools={tools}
          publicPath={publicPath}
          currentStage={currentStage}
          currentToolId={currentToolId}
          onPick={() => setOpen(false)}
        />
      )}
    </div>
  );
}
