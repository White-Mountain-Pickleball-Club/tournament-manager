import type { Database } from "../types/supabase";
import type { ReportHeader } from "./tournamentSummary";

// What the tournament's printed sheets (summary, registration status) load the
// same way: every row past the 1000-row cap, and the masthead's venue.

export type TournamentRow = Database["public"]["Tables"]["tournaments"]["Row"] & {
  locations: {
    name: string | null;
    address: string | null;
    address_line2: string | null;
    city: string | null;
    state: string | null;
    postal_code: string | null;
  } | null;
};

const PAGE = 1000;

// supabase-js caps a select at 1000 rows; a big tournament can carry more
// matches (or registrations) than that, so page through in order.
export async function fetchAll<T>(
  query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ rows: T[]; error: string | null }> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) return { rows, error: error.message };
    const chunk = data ?? [];
    rows.push(...chunk);
    if (chunk.length < PAGE) return { rows, error: null };
  }
}

function composeAddress(loc: NonNullable<TournamentRow["locations"]>): string | null {
  const parts: string[] = [];
  if (loc.address) parts.push(loc.address);
  if (loc.address_line2) parts.push(loc.address_line2);
  const stateZip =
    loc.state && loc.postal_code ? `${loc.state} ${loc.postal_code}` : (loc.state ?? loc.postal_code ?? null);
  const cityStateZip = [loc.city, stateZip].filter(Boolean).join(", ");
  if (cityStateZip) parts.push(cityStateZip);
  return parts.length > 0 ? parts.join(", ") : null;
}

export const TOURNAMENT_WITH_VENUE =
  "*, locations(name, address, address_line2, city, state, postal_code)" as const;

export function reportHeader(t: TournamentRow, orgName: string): ReportHeader {
  const loc = t.locations;
  return {
    tournamentName: t.name,
    orgName,
    startsAt: t.starts_at,
    endsAt: t.ends_at,
    venueName: loc?.name ?? t.location_name ?? null,
    venueAddress: (loc && composeAddress(loc)) ?? t.location_address ?? null,
  };
}
