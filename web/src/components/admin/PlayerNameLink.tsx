import { useState, type MouseEvent } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { courtBlue } from "../../lib/publicTheme";

/** Where to send the admin back to from the player manage page. */
export type PlayerNameFrom = { path: string; label?: string };

/**
 * A player's name that opens their admin manage page. One way to do it
 * everywhere in the admin (#1325). With no `playerId` (guest / placeholder
 * slot) it renders plain text — never a broken link. `stopPropagation`
 * keeps drag / click-to-select rows working.
 */
export function PlayerNameLink({
  playerId,
  name,
  orgSlug,
  backLabel,
  style,
}: {
  playerId?: string | null;
  name: string;
  orgSlug?: string | null;
  /** e.g. "Teams" — shown on the manage page as "Back to Teams". */
  backLabel?: string;
  style?: React.CSSProperties;
}) {
  const location = useLocation();
  // Inside /admin/:orgSlug/… the org comes from the URL unless overridden.
  const urlOrg = useParams<{ orgSlug?: string }>().orgSlug;
  const org = orgSlug ?? urlOrg;
  const [hover, setHover] = useState(false);
  if (!playerId) return <>{name}</>;
  const to = `/admin/players/${playerId}${org ? `?org=${encodeURIComponent(org)}` : ""}`;
  const from: PlayerNameFrom = {
    path: location.pathname + location.search,
    label: backLabel,
  };
  const stop = (e: MouseEvent) => e.stopPropagation();
  return (
    <Link
      to={to}
      state={{ from }}
      onClick={stop}
      onPointerDown={stop}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      draggable={false}
      style={{
        color: courtBlue,
        fontWeight: 500,
        textDecoration: hover ? "underline" : "none",
        ...style,
      }}
    >
      {name}
    </Link>
  );
}

type TeamPlayer = { id: string; first_name: string; last_name: string };

/** "A B / C D" with each name its own link. */
export function TeamNameLinks({
  captain,
  partner,
  orgSlug,
  backLabel,
}: {
  captain: TeamPlayer;
  partner?: TeamPlayer | null;
  orgSlug?: string | null;
  backLabel?: string;
}) {
  const nm = (p: TeamPlayer) => `${p.first_name} ${p.last_name}`.trim();
  return (
    <>
      <PlayerNameLink playerId={captain.id} name={nm(captain)} orgSlug={orgSlug} backLabel={backLabel} />
      {partner && (
        <>
          {" / "}
          <PlayerNameLink playerId={partner.id} name={nm(partner)} orgSlug={orgSlug} backLabel={backLabel} />
        </>
      )}
    </>
  );
}
