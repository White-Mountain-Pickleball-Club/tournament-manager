import type { CSSProperties } from "react";
import type { Standing } from "../lib/bracketTeams";
import {
  bg,
  bodyFontStack,
  courtGreen,
  courtRed,
  courtYellow,
  creamDeep,
  ink,
  inkMuted,
  monoFontStack,
  ruleSoft,
} from "../lib/publicTheme";

// One pool's standings — # / Team / W / L / PF / PA / Diff — as the public
// live results page and the per-bracket tab both show it. Rows arrive already
// ranked (computeStandings), so the row index is the place. At phone width
// the PF / PA columns drop out so the team column keeps room for two names
// (five numeric columns left it wrapping one letter per line at 390px).
//
// variant "tv" is the same table for the dark TV board: sized in em so the
// board can scale it to the screen, no PF / PA, and playoff position comes as
// a set of teams (`advancing`) because it's decided across pools, not by row.
// `startRank` numbers the second half of a long list split into two columns;
// `wrapNames` is for a phone, where there is no scaling to make a name fit.
export function StandingsTable({
  rows,
  highlightTop,
  variant = "default",
  advancing: advancingIds,
  stackNames = false,
  startRank = 1,
  wrapNames = false,
}: {
  rows: Standing[];
  highlightTop?: number;
  variant?: "default" | "tv";
  advancing?: Set<string> | null;
  stackNames?: boolean;
  startRank?: number;
  wrapNames?: boolean;
}) {
  if (variant === "tv") {
    return (
      <TvTable
        rows={rows}
        advancing={advancingIds ?? null}
        stackNames={stackNames}
        startRank={startRank}
        wrapNames={wrapNames}
      />
    );
  }
  return (
    <div>
      <style>{`@media (max-width: 479px) { .standings-wide { display: none; } }`}</style>
      <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: bodyFontStack, tableLayout: "auto" }}>
        <thead>
          <tr>
            <th style={{ ...thStyle, width: 28, textAlign: "left" }}>#</th>
            <th style={{ ...thStyle, textAlign: "left" }}>Team</th>
            <th style={numTh}>W</th>
            <th style={numTh}>L</th>
            <th style={numTh} className="standings-wide">PF</th>
            <th style={numTh} className="standings-wide">PA</th>
            <th style={numTh}>Diff</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s, i) => {
            const advancing = highlightTop != null && i < highlightTop;
            return (
              <tr
                key={s.team.captainRegId}
                style={{ borderTop: `1px solid ${ruleSoft}`, background: advancing ? "#f3f8f4" : undefined }}
              >
                <td style={{ ...tdStyle, color: inkMuted }}>{i + 1}</td>
                <td style={{ ...tdStyle, fontWeight: 500, color: ink }}>{s.team.label}</td>
                <td style={numTd}>{s.wins}</td>
                <td style={numTd}>{s.losses}</td>
                <td style={{ ...numTd, color: inkMuted }} className="standings-wide">{s.pf}</td>
                <td style={{ ...numTd, color: inkMuted }} className="standings-wide">{s.pa}</td>
                <td style={{ ...numTd, color: s.diff > 0 ? courtGreen : s.diff < 0 ? courtRed : inkMuted }}>
                  {s.diff > 0 ? `+${s.diff}` : s.diff}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function TvTable({
  rows,
  advancing,
  stackNames,
  startRank,
  wrapNames,
}: {
  rows: Standing[];
  advancing: Set<string> | null;
  stackNames: boolean;
  startRank: number;
  wrapNames: boolean;
}) {
  const th: CSSProperties = {
    fontSize: "max(0.55em, 12px)",
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: creamDeep,
    padding: "0.1em 0.4em 0.3em",
    textAlign: "right",
    whiteSpace: "nowrap",
  };
  const num: CSSProperties = {
    padding: "0.2em 0.22em",
    textAlign: "right",
    fontWeight: 700,
    fontSize: "1.1em",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  };
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: bodyFontStack, color: bg }}>
      <thead>
        <tr>
          <th scope="col" style={{ ...th, textAlign: "left" }}>#</th>
          <th scope="col" style={{ ...th, textAlign: "left" }}>Team</th>
          <th scope="col" style={th}>Won</th>
          <th scope="col" style={th}>Lost</th>
          <th scope="col" style={th}>+/−</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s, i) => {
          const isIn = advancing?.has(s.team.captainRegId) ?? false;
          const names = stackNames ? s.team.label.split(" / ") : [s.team.label];
          return (
            <tr key={s.team.captainRegId} style={{ borderTop: "1px solid rgba(250,250,247,0.22)" }}>
              <td
                style={{
                  ...num,
                  textAlign: "left",
                  width: "1.6em",
                  paddingLeft: "0.35em",
                  borderLeft: `0.16em solid ${isIn ? courtYellow : "transparent"}`,
                  color: isIn ? courtYellow : bg,
                }}
              >
                {startRank + i}
                {isIn && <span style={srOnly}> in playoff position</span>}
              </td>
              <td style={{ padding: "0.2em 0.3em", fontWeight: 600, lineHeight: 1.1, whiteSpace: wrapNames ? "normal" : "nowrap" }}>
                {names.map((n, ni) => (
                  <div key={ni}>{n}</div>
                ))}
              </td>
              <td style={num}>{s.wins}</td>
              <td style={num}>{s.losses}</td>
              <td style={{ ...num, minWidth: "2.6em" }}>{s.diff > 0 ? `+${s.diff}` : s.diff < 0 ? `−${-s.diff}` : 0}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const srOnly: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
};

const thStyle: CSSProperties = {
  fontSize: 11,
  textTransform: "uppercase",
  letterSpacing: 0.5,
  color: inkMuted,
  fontWeight: 700,
  padding: "6px 8px",
  fontFamily: monoFontStack,
};
const numTh: CSSProperties = { ...thStyle, textAlign: "right", width: 40, whiteSpace: "nowrap" };
const tdStyle: CSSProperties = { fontSize: 14, padding: "7px 8px", fontFamily: bodyFontStack };
const numTd: CSSProperties = {
  ...tdStyle,
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
  color: ink,
  whiteSpace: "nowrap",
};
