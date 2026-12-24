import type { CSSProperties } from "react";
import {
  bg,
  bodyFontStack,
  courtBlue,
  cream,
  dangerFg,
  displayFontStack,
  headingFontStack,
  ink,
  inkMuted,
  inkSoft,
  monoFontStack,
  rule,
  warnBg,
  warnFg,
} from "../lib/publicTheme";

// The design tokens the tournament admin home's stylesheet (.td-* in
// index.css) reads. Set on the page root (and the header row on the other
// tournament pages) so publicTheme.ts stays the one source of colour and type.
export const tdVars = {
  "--td-ink": ink,
  "--td-bg": bg,
  "--td-cream": cream,
  "--td-rule": rule,
  "--td-soft": inkSoft,
  "--td-muted": inkMuted,
  "--td-blue": courtBlue,
  "--td-red": dangerFg,
  "--td-warn": warnBg,
  "--td-warnfg": warnFg,
  "--td-body": bodyFontStack,
  "--td-heading": headingFontStack,
  "--td-display": displayFontStack,
  "--td-mono": monoFontStack,
} as CSSProperties;
