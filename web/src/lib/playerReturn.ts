// Opening a person's manage page from anywhere in the admin, and getting back
// to the same place (#1326).
//
// The origin travels in the URL as `return=` (the convention ProfilePage and
// ResetPasswordPage already use) so it survives a refresh and a new tab. Only
// in-app admin paths are honoured, and the back link's words come from the
// path, never from the URL, so a crafted link can't send or tell anyone
// anything.

export function playerManagePath(
  playerId: string,
  orgSlug: string | null | undefined,
  from?: string,
  newTab = false,
): string {
  const params = new URLSearchParams();
  if (orgSlug) params.set("org", orgSlug);
  const back = safeAdminPath(from);
  if (back) params.set("return", back);
  // Tells the page its origin is still open, unsaved work and all, in the tab
  // it came from: "back" there means closing this one.
  if (back && newTab) params.set("tab", "new");
  const qs = params.toString();
  return `/admin/players/${playerId}${qs ? `?${qs}` : ""}`;
}

export function safeAdminPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, "https://app.invalid");
    if (url.origin !== "https://app.invalid" || !url.pathname.startsWith("/admin/")) return null;
    return url.pathname + url.search;
  } catch {
    return null;
  }
}

const TOURNAMENT_PAGES: Record<string, string> = {
  attendees: "Attendees",
  checkin: "Check-in",
  waitlist: "Waitlist",
  "change-requests": "Change requests",
  courts: "Court manager",
};

/** Where the back link on a person's page goes, and what it says. */
export function backFromPlayer(
  returnParam: string | null,
  orgSlug: string | null,
): { to: string; label: string } {
  const to = safeAdminPath(returnParam);
  if (!to) {
    // The site-wide list is platform-admin only, so an organizer goes to
    // their own contacts instead.
    return orgSlug
      ? { to: `/admin/${orgSlug}/contacts`, label: "Contacts" }
      : { to: "/admin/attendees", label: "All players" };
  }
  return { to, label: labelFor(to) };
}

function labelFor(path: string): string {
  const parts = path.split("?")[0].split("/").filter(Boolean).slice(1);
  if (parts[0] === "attendees") return "All players";
  if (parts[0] === "unregistered") return "Unregistered accounts";
  if (parts[0] === "merge-accounts") return "Merge accounts";
  if (parts[0] === "players") return "Previous person";
  if (parts[1] === "contacts") return "Contacts";
  if (parts[1] === "email") return "Email";
  if (parts[1] === "tournaments" && parts[2]) {
    if (parts[3] === "events" && parts[4]) {
      if (parts[5] === "courts") return "Court manager";
      if (parts[5] === "pair-teams") return "Pair teams";
      return "Event console";
    }
    if (!parts[3]) return "Tournament";
    return TOURNAMENT_PAGES[parts[3]] ?? "Back";
  }
  return "Back";
}
