import type { CSSProperties } from "react";
import { inkSoft, panelStyle } from "./publicTheme";

// Shared by Getting Started and Organizers public pages.
export const ctaCardStyle: CSSProperties = {
  ...panelStyle,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 20,
  flexWrap: "wrap",
  marginBottom: 28,
};


export const bodyStyle: CSSProperties = {
  fontSize: 15,
  lineHeight: 1.65,
  color: inkSoft,
  margin: "0 0 16px",
};

