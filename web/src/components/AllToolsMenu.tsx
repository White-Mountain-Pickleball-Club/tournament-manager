import { useState } from "react";
import { Link } from "react-router-dom";
import { PublicPageLink } from "./PublicPageLink";
import { groupedTools, type Tool, type ToolId } from "../lib/tournamentStage";
import {
  currentBtn,
  dangerBtn,
  disclosureBtn,
  groupTitle,
  outlineBtn,
} from "./toolButtonStyles";

// The "All tools" disclosure. Mounted on the tournament home (with status
// actions) and, via TournamentHeaderRow, on every other tournament page
// (navigation tools only — status changes keep their confirms on the home).
export function AllToolsMenu({
  id,
  tools,
  publicPath,
  currentToolId,
  busy = false,
  onAction,
}: {
  /** Unique per instance — drives aria-controls. */
  id: string;
  tools: Tool[];
  publicPath: string;
  /** The page you are on: marked aria-current="page", not a link. */
  currentToolId?: ToolId;
  busy?: boolean;
  /** Present only on the tournament home; without it, status actions are left out. */
  onAction?: (a: NonNullable<Tool["action"]>) => void;
}) {
  const [open, setOpen] = useState(false);
  const shown = onAction ? tools : tools.filter((t) => !t.action);

  const render = (t: Tool) => {
    if (t.id === "public-page") return <PublicPageLink key={t.id} path={publicPath} tall />;
    if (t.id === currentToolId)
      return (
        <span key={t.id} aria-current="page" style={currentBtn}>
          {t.label}
        </span>
      );
    if (t.to)
      return (
        <Link key={t.id} to={t.to} style={outlineBtn}>
          {t.label}
        </Link>
      );
    return (
      <button
        key={t.id}
        type="button"
        disabled={busy}
        onClick={() => t.action && onAction?.(t.action)}
        style={{
          ...(t.danger ? dangerBtn : outlineBtn),
          opacity: busy ? 0.6 : 1,
          cursor: busy ? "not-allowed" : "pointer",
        }}
      >
        {t.label}
      </button>
    );
  };

  // display: contents lets a flex row place the button beside the back link
  // and drop the region onto its own full-width line.
  return (
    <div style={{ display: "contents" }}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        style={disclosureBtn}
      >
        {open ? "Hide all tools ▴" : "All tools ▾"}
      </button>
      {open && (
        <div id={id} role="region" aria-label="All tools" style={{ marginTop: 8, flex: "1 1 100%", minWidth: 0 }}>
          {groupedTools(shown).map((g) => (
            <div key={g.title} style={{ marginTop: 12 }}>
              <div style={groupTitle}>{g.title}</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{g.tools.map(render)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
