import type { CSSProperties } from "react";
import {
  bg,
  dangerBg,
  dangerFg,
  headingFontStack,
  ink,
  inkMuted,
  inkSoft,
  rule,
} from "../lib/publicTheme";

// 44px button language shared by the tournament home (StageHome) and the
// All tools menu that now sits on every tournament page (#1348).
export const toolBtnBase: CSSProperties = {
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

export const filledBtn: CSSProperties = { ...toolBtnBase, background: ink, color: bg, border: `2px solid ${ink}` };
export const outlineBtn: CSSProperties = { ...toolBtnBase, background: "transparent", color: ink, border: `2px solid ${ink}` };
export const dangerBtn: CSSProperties = { ...toolBtnBase, background: dangerBg, color: dangerFg, border: `1px solid ${dangerFg}`, fontWeight: 500 };
export const currentBtn: CSSProperties = { ...toolBtnBase, background: ink, color: bg, border: `2px solid ${ink}`, cursor: "default" };
export const disclosureBtn: CSSProperties = {
  ...toolBtnBase,
  background: "transparent",
  color: inkSoft,
  border: `1px solid ${rule}`,
  fontWeight: 500,
};
export const groupTitle: CSSProperties = {
  fontSize: 11,
  color: inkMuted,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  fontFamily: headingFontStack,
  marginBottom: 6,
};
