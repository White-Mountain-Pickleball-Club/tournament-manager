// supabase/functions/_shared/playerDirectory.ts
//
// What one player may see of another: name, starred email, whether they have
// an account, gender and self ratings. Pure, so the web unit tests cover it.
// Nothing else on the record is ever returned (no phone, no birth date).

export type DirectoryPlayer = {
  id: string;
  first_name: string;
  last_name: string;
  // Display only. Never save it, compare it or send to it.
  masked_email: string | null;
  has_account: boolean;
  gender: "M" | "F" | "X" | null;
  self_rating_doubles: number | null;
  self_rating_mixed: number | null;
  self_rating_singles: number | null;
};

// The columns the function reads; toDirectoryPlayer decides what leaves.
export const DIRECTORY_COLUMNS =
  "id, first_name, last_name, email, auth_user_id, gender, " +
  "self_rating_doubles, self_rating_mixed, self_rating_singles";

type Row = Omit<DirectoryPlayer, "masked_email" | "has_account"> & {
  email: string | null;
  auth_user_id: string | null;
};

// ronwest@gmail.com -> r*****t@gmail.com. The first and last letters before
// the @ stay, everything between is starred. With one or two letters, showing
// both ends would show the whole thing, so at least one is always starred.
export function maskEmail(email: string | null | undefined): string | null {
  const value = (email ?? "").trim();
  if (!value) return null;
  const at = value.lastIndexOf("@");
  if (at < 1 || at === value.length - 1) return "***";
  const local = Array.from(value.slice(0, at));
  const domain = value.slice(at);
  if (local.length === 1) return `*${domain}`;
  if (local.length === 2) return `${local[0]}*${domain}`;
  return `${local[0]}${"*".repeat(local.length - 2)}${local[local.length - 1]}${domain}`;
}

export function toDirectoryPlayer(row: Row): DirectoryPlayer {
  return {
    id: row.id,
    first_name: row.first_name,
    last_name: row.last_name,
    masked_email: maskEmail(row.email),
    has_account: row.auth_user_id != null,
    gender: row.gender ?? null,
    self_rating_doubles: row.self_rating_doubles ?? null,
    self_rating_mixed: row.self_rating_mixed ?? null,
    self_rating_singles: row.self_rating_singles ?? null,
  };
}

export type DirectorySearch =
  | { kind: "email"; email: string }
  | { kind: "names"; terms: string[] }
  | { kind: "none" };

// A search matches names, or one complete email address. Part of an address, or
// a phone number, matches nothing.
export function parseDirectorySearch(query: string): DirectorySearch {
  const q = query.trim();
  if (q.length < 2) return { kind: "none" };
  if (q.includes("@")) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q)
      ? { kind: "email", email: q }
      : { kind: "none" };
  }
  const terms = q
    .split(/\s+/)
    // Pattern and filter characters would widen the match or break the query.
    .map((t) => t.replace(/[%_*,()"\\]/g, ""))
    .filter(Boolean)
    .slice(0, 4);
  return terms.length > 0 ? { kind: "names", terms } : { kind: "none" };
}
