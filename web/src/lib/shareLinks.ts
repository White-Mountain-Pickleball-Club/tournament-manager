// Share shortcuts (#1502): /s/<name> → a stored in-app destination.

export const DESTINATIONS = [
  { id: "home", label: "Tournament page", suffix: "" },
  { id: "register", label: "Sign-up", suffix: "/register" },
  { id: "start-times", label: "Start times", suffix: "/start-times" },
  { id: "results", label: "Brackets & results", suffix: "/results" },
  { id: "recap", label: "Recap", suffix: "/recap" },
] as const;

export type DestinationId = (typeof DESTINATIONS)[number]["id"];

export const tournamentBase = (orgSlug: string, tournamentSlug: string) =>
  `/t/${orgSlug}/${tournamentSlug}`;

export const targetPathFor = (orgSlug: string, tournamentSlug: string, id: DestinationId) =>
  tournamentBase(orgSlug, tournamentSlug) + (DESTINATIONS.find((d) => d.id === id)?.suffix ?? "");

// Which destination a stored path is, or null when it is something else
// (kept as-is when editing, shown as its path).
export function destinationOf(orgSlug: string, tournamentSlug: string, path: string): DestinationId | null {
  return DESTINATIONS.find((d) => targetPathFor(orgSlug, tournamentSlug, d.id) === path)?.id ?? null;
}

// Mirrors the table's slug check: 3–60 chars, lower-case letters, digits and
// hyphens, not starting or ending with a hyphen.
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;

export const cleanSlug = (raw: string) =>
  raw.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-+/, "").slice(0, 60).replace(/-+$/, "");

export function slugProblem(slug: string): string | null {
  if (!slug) return "Give the shortcut a name.";
  if (!SLUG_RE.test(slug)) return "Use 3–60 letters, numbers or hyphens.";
  return null;
}

export const shortUrl = (origin: string, slug: string) => `${origin}/s/${slug}`;

export const facebookShareUrl = (url: string) =>
  `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;

export const textShareUrl = (url: string, message: string) =>
  `sms:?&body=${encodeURIComponent(`${message} ${url}`.trim())}`;
