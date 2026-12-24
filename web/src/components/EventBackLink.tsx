import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { bodyFontStack, courtBlue } from "../lib/publicTheme";

// The way back to an event from a page inside it (its courts, scorecards, pool
// sheets, pairing, settings). Sits under the tournament's header (#1396).
export function EventBackLink({ to, name }: { to: string; name: string }) {
  return (
    <Link
      to={to}
      className="no-print"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        minHeight: 44,
        maxWidth: "100%",
        color: courtBlue,
        fontFamily: bodyFontStack,
        fontSize: 14,
        textDecoration: "none",
        overflowWrap: "anywhere",
      }}
    >
      <ArrowLeft size={16} aria-hidden="true" style={{ flex: "none" }} /> {name}
    </Link>
  );
}
