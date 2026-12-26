import type { CSSProperties } from "react";
import { cream, creamDeep, rule, ruleSoft } from "../lib/publicTheme";
import { trackStyle, segmentStyle } from "./sectionTabsStyles";

// Loading placeholder for the public tournament page: the page's own shape
// (header band, tab bar, detail cards) in grey so a slow load reads as "on its
// way", not broken. Footprints match the loaded page to avoid a layout jump.

const visuallyHidden: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
};

function Bar({ w, h, onCream }: { w: string; h: number; onCream?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="skeleton-pulse"
      style={{
        width: w,
        maxWidth: "100%",
        height: h,
        borderRadius: 6,
        background: onCream ? rule : ruleSoft,
      }}
    />
  );
}

export function TournamentPageSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite">
      <span style={visuallyHidden}>Loading tournament…</span>
      <div
        aria-hidden="true"
        style={{
          background: `linear-gradient(180deg, ${cream} 0%, ${creamDeep} 100%)`,
          borderRadius: 10,
          padding: "clamp(24px, 6vw, 40px) clamp(20px, 5vw, 32px)",
          marginBottom: 24,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <Bar w="90px" h={11} onCream />
        <Bar w="88%" h={32} onCream />
        <Bar w="55%" h={32} onCream />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 24, marginTop: 8 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ display: "flex", flexDirection: "column", gap: 6, width: 120, maxWidth: "100%" }}>
              <Bar w="70%" h={11} onCream />
              <Bar w="100%" h={16} onCream />
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden="true" style={trackStyle}>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            style={{
              ...segmentStyle,
              cursor: "default",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: i === 0 ? "rgba(20, 24, 31, 0.12)" : "transparent",
            }}
          >
            <Bar w="60%" h={12} />
          </div>
        ))}
      </div>
      <div aria-hidden="true" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            style={{
              border: `1px solid ${rule}`,
              borderRadius: 10,
              padding: 16,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <Bar w="40%" h={14} />
            <Bar w="100%" h={12} />
            <Bar w="92%" h={12} />
            <Bar w="70%" h={12} />
          </div>
        ))}
      </div>
    </div>
  );
}
