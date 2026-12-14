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
