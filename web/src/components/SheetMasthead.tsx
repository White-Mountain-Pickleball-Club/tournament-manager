import type { ReactNode } from "react";
import { ink, inkMuted, inkSoft } from "../lib/publicTheme";
import { eyebrow as eyebrowStyle, title } from "../lib/sheetStyles";
import { fmtDateRange, type ReportHeader } from "../lib/tournamentSummary";

// The top of a printed sheet: what it is, which tournament, when and where.
export function SheetMasthead({
  header,
  eyebrow,
  children,
}: {
  header: ReportHeader;
  eyebrow: string;
  children?: ReactNode;
}) {
  return (
    <header style={{ borderBottom: `3px solid ${ink}`, paddingBottom: 14, marginBottom: 20 }}>
      <div style={eyebrowStyle}>{eyebrow}</div>
      <h1 className="keep-size" style={title}>{header.tournamentName}</h1>
      <div style={{ fontSize: 14, color: inkSoft, lineHeight: 1.5 }}>
        {fmtDateRange(header.startsAt, header.endsAt)}
        {header.venueName && <> · {header.venueName}</>}
        {header.venueAddress && (
          <div style={{ fontSize: 13, color: inkMuted }}>{header.venueAddress}</div>
        )}
      </div>
      {children}
    </header>
  );
}
