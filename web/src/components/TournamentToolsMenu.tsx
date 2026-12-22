import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { TOURNAMENT_STAGES } from "../lib/tournamentStage";
import type { TournamentTool } from "../lib/tournamentTools";
import { ctaSecondaryStyle, headingFontStack, ink, inkMuted, cream, rule } from "../lib/publicTheme";

// Every tool for one tournament, grouped by stage, one tap away. Same list and
// order wherever it is mounted. A disclosure of plain links rather than an ARIA
// "menu": they navigate, so Tab and Enter already do the right thing.
export function TournamentToolsMenu({ tools }: { tools: readonly TournamentTool[] }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="no-print"
      style={{ position: "relative" }}
      onBlur={(e) => {
        // Tabbing past the last link closes it instead of leaving it over the page.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls="tournament-tools"
        onClick={() => setOpen((o) => !o)}
        style={buttonStyle}
      >
        All tools <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <nav id="tournament-tools" aria-label="Tournament tools" style={panelStyle}>
          {/* Columns sit inside the scroller: a height limit on the columns
              themselves would push the last groups off sideways. */}
          <div style={{ columns: "220px 2", columnGap: 12 }}>
            {TOURNAMENT_STAGES.map(({ key, label }) => {
              const group = tools.filter((t) => t.stage === key);
              if (group.length === 0) return null;
              return (
                <div key={key} style={{ breakInside: "avoid", paddingBottom: 8 }}>
                  <div style={groupLabelStyle}>{label}</div>
                  {group.map((tool) => {
                    const here = pathname === tool.to;
                    return (
                      <Link
                        key={tool.key}
                        to={tool.to}
                        aria-current={here ? "page" : undefined}
                        onClick={() => setOpen(false)}
                        style={{ ...itemStyle, background: here ? cream : "transparent", fontWeight: here ? 600 : 500 }}
                      >
                        {tool.label}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}

const buttonStyle: CSSProperties = {
  ...ctaSecondaryStyle,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  minHeight: 44,
  padding: "0 14px",
};

const panelStyle: CSSProperties = {
  position: "absolute",
  right: 0,
  top: "calc(100% + 6px)",
  zIndex: 60,
  width: "min(520px, calc(100vw - 32px))",
  maxHeight: "70vh",
  overflowY: "auto",
  padding: 12,
  background: "#ffffff",
  border: `1px solid ${rule}`,
  borderRadius: 10,
  boxShadow: "0 8px 24px rgba(20, 24, 31, 0.18)",
};

const groupLabelStyle: CSSProperties = {
  padding: "8px 8px 4px",
  fontFamily: headingFontStack,
  fontSize: 12,
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  color: inkMuted,
};

const itemStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  minHeight: 44,
  padding: "0 8px",
  borderRadius: 6,
  color: ink,
  fontSize: 14,
  textDecoration: "none",
};
