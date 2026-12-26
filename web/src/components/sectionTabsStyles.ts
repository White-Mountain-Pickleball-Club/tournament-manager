import type { CSSProperties } from "react";
import { cream, rule, headingFontStack } from "../lib/publicTheme";

// Capped rather than full-bleed: at 1280px an uncapped control stretched to
// ~1000px and read as slack. Below the cap it stays full width, so mobile is
// unaffected and no media query is needed.
export const trackStyle: CSSProperties = {
  display: "flex",
  gap: 4,
  maxWidth: 440,
  background: cream,
  border: `1px solid ${rule}`,
  borderRadius: 12,
  padding: 4,
  marginBottom: 24,
};

export const segmentStyle: CSSProperties = {
  flex: 1,
  minHeight: 46,
  border: "none",
  borderRadius: 9,
  cursor: "pointer",
  fontFamily: headingFontStack,
  fontSize: 15,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
};

// Admin stage tabs: five labels in one row on a 390px phone. Full width, the
// track scrolls inside itself only if five labels still do not fit.
export const compactTrackStyle: CSSProperties = {
  ...trackStyle,
  maxWidth: "none",
  overflowX: "auto",
  scrollSnapType: "x proximity",
};

export const compactSegmentStyle: CSSProperties = {
  ...segmentStyle,
  flex: "1 0 64px",
  minHeight: 48,
  fontSize: 12,
  letterSpacing: "0.02em",
  padding: "0 4px",
  scrollSnapAlign: "center",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 2,
  whiteSpace: "nowrap",
};

export const badgeStyle: CSSProperties = {
  fontSize: 9,
  letterSpacing: "0.06em",
  fontWeight: 600,
  opacity: 0.85,
};
