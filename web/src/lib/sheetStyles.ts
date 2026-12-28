import type { CSSProperties } from "react";
import { ink, inkSoft, rule, courtGreen, bodyFontStack, displayFontStack, headingFontStack } from "./publicTheme";

// The look of the paper sheets organizers print and send (tournament summary,
// registration status), so they read as one family.

export const sheet: CSSProperties = {
  background: "#fff",
  color: ink,
  fontFamily: bodyFontStack,
  border: `1px solid ${rule}`,
  borderRadius: 12,
  padding: "clamp(18px, 4vw, 36px)",
  maxWidth: 820,
};

export const eyebrow: CSSProperties = {
  fontFamily: headingFontStack,
  fontSize: 12,
  letterSpacing: "0.14em",
  textTransform: "uppercase",
  color: courtGreen,
  marginBottom: 4,
};

export const title: CSSProperties = {
  fontFamily: displayFontStack,
  fontSize: "clamp(24px, 4.5vw, 34px)",
  lineHeight: 1.1,
  margin: "0 0 6px",
  overflowWrap: "anywhere",
};

export const h2: CSSProperties = {
  fontFamily: headingFontStack,
  fontSize: 17,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  margin: "0 0 10px",
  color: ink,
};

export const tileGrid: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
  gap: 10,
};

export const tile: CSSProperties = {
  border: `1px solid ${rule}`,
  borderRadius: 8,
  padding: "12px 12px 10px",
  background: "#fff",
  minWidth: 0,
};

export const tileValue: CSSProperties = {
  fontFamily: displayFontStack,
  fontSize: 26,
  lineHeight: 1.1,
  color: ink,
  overflowWrap: "anywhere",
};

export const tileLabel: CSSProperties = {
  fontFamily: headingFontStack,
  fontSize: 11,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: inkSoft,
  marginTop: 6,
};

export const eventCard: CSSProperties = {
  border: `1px solid ${rule}`,
  borderRadius: 8,
  padding: "12px 14px",
};

export const eventName: CSSProperties = {
  fontFamily: headingFontStack,
  fontSize: 17,
  letterSpacing: "0.02em",
  overflowWrap: "anywhere",
};

export const th: CSSProperties = {
  textAlign: "left",
  fontFamily: headingFontStack,
  fontSize: 11,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: inkSoft,
  padding: "4px 8px 6px",
  fontWeight: 500,
};

export const td: CSSProperties = { padding: "7px 8px", verticalAlign: "top" };
