import type { Medal } from "../lib/bracketTeams";
import { bodyFontStack, headingFontStack, ink, monoFontStack, ruleSoft } from "../lib/publicTheme";

const ORDER: Medal["place"][] = ["gold", "silver", "bronze"];
const PALETTE: Record<Medal["place"], { bg: string; fg: string; label: string }> = {
  gold: { bg: "#fbf3d0", fg: "#8a6500", label: "1st" },
  silver: { bg: "#eceef1", fg: "#5b6672", label: "2nd" },
  bronze: { bg: "#f4e6da", fg: "#8a5a2b", label: "3rd" },
};

// Medal winners, shown by the live results page, the public Brackets tab and
// (variant "tv", sized in em, one player per line) the TV standings board.
export function Podium({ medals, variant = "default" }: { medals: Medal[]; variant?: "default" | "tv" }) {
  const byPlace = new Map(medals.map((m) => [m.place, m]));
  const tv = variant === "tv";
  return (
    <div
      style={
        tv
          ? { display: "grid", gap: "0.35em" }
          : { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, margin: "14px 0" }
      }
    >
      {ORDER.filter((p) => byPlace.has(p)).map((p) => {
        const c = PALETTE[p];
        const team = byPlace.get(p)!.team;
        return (
          <div
            key={p}
            style={
              tv
                ? {
                    display: "flex",
                    alignItems: "center",
                    gap: "0.7em",
                    padding: "0.3em 0.6em",
                    background: c.bg,
                    borderRadius: 8,
                  }
                : { padding: "12px 14px", background: c.bg, borderRadius: 8, border: `1px solid ${ruleSoft}` }
            }
          >
            <div
              style={
                tv
                  ? { fontFamily: headingFontStack, fontSize: p === "gold" ? "1.8em" : "1.3em", color: c.fg, width: p === "gold" ? "1.75em" : "2.42em", flexShrink: 0 }
                  : {
                      fontSize: 10,
                      color: c.fg,
                      textTransform: "uppercase",
                      letterSpacing: 1,
                      fontWeight: 700,
                      fontFamily: monoFontStack,
                      marginBottom: 4,
                    }
              }
            >
              {c.label}
            </div>
            <div
              style={{
                fontSize: !tv ? 14 : p === "gold" ? "1.45em" : "1em",
                fontWeight: tv ? 700 : 600,
                lineHeight: tv ? 1.15 : undefined,
                color: ink,
                fontFamily: bodyFontStack,
                overflowWrap: "anywhere",
              }}
            >
              {tv ? team.label.split(" / ").map((n) => <div key={n}>{n}</div>) : team.label}
            </div>
          </div>
        );
      })}
    </div>
  );
}
