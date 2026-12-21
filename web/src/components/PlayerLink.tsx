import { Link, useLocation, useParams } from "react-router-dom";
import { playerManagePath } from "../lib/playerReturn";
import { fullName, type NamedPlayer } from "../lib/playerName";
import { rememberPlace } from "../hooks/useReturnPlace";

// A person's name anywhere in the admin: opens their manage page, whose back
// link returns here (#1326). The one component for this, so every name looks
// and behaves the same. Styling is .player-link in index.css (inline styles
// can't do hover, focus or print).
//
// Public pages and the TV board never use it; they print names as text.

export function PlayerLink({
  playerId,
  name,
  newTab = false,
  tap = false,
  skipTab = false,
}: {
  /** Missing → plain text (a removed player, or one this organizer can't open). */
  playerId: string | null | undefined;
  name: string;
  /** For screens holding typed, unsaved work: a score, an email draft. */
  newTab?: boolean;
  /** The name is on a line of its own: give it a full 44px tap height. */
  tap?: boolean;
  /** Score cards only: keep the Tab key going from score to score. */
  skipTab?: boolean;
}) {
  const { orgSlug: routeOrg } = useParams<{ orgSlug: string }>();
  const { pathname, search } = useLocation();
  // A person's page sits outside the org routes and carries its org as ?org=.
  const orgSlug = routeOrg ?? new URLSearchParams(search).get("org");
  if (!playerId) return <>{name}</>;
  return (
    <Link
      to={playerManagePath(playerId, orgSlug, pathname + search, newTab)}
      className={tap ? "player-link player-link-tap" : "player-link"}
      // Lets a draggable row still be dragged by the name.
      draggable={false}
      tabIndex={skipTab ? -1 : undefined}
      title={newTab ? `Manage ${name}. Opens in a new tab` : `Manage ${name}`}
      onClick={(e) => {
        if (!newTab && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
          rememberPlace(pathname, window.scrollY);
        }
      }}
      {...(newTab ? { target: "_blank", rel: "noopener" } : {})}
    >
      {name}
    </Link>
  );
}

/** Both partners of a team, each their own link. */
export function TeamLinks({
  team,
  empty = "TBD",
  ...link
}: {
  team: { captain: NamedPlayer; partner: NamedPlayer | null } | null | undefined;
  empty?: string;
  newTab?: boolean;
  skipTab?: boolean;
}) {
  if (!team) return <>{empty}</>;
  // Each partner is an inline-block, so on a phone they stack one per line and
  // the slash stays with the first name.
  return (
    <>
      <span style={partnerStyle}>
        <PlayerLink playerId={team.captain.id} name={fullName(team.captain)} {...link} />
        {team.partner && "\u00a0/"}
      </span>
      {team.partner && (
        <>
          {" "}
          <span style={partnerStyle}>
            <PlayerLink playerId={team.partner.id} name={fullName(team.partner)} {...link} />
          </span>
        </>
      )}
    </>
  );
}

const partnerStyle = { display: "inline-block", maxWidth: "100%" } as const;
