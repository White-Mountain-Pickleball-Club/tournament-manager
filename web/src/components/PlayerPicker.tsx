import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { supabase } from "../supabase";
import { searchPlayers } from "../lib/playerSearch";
import { inkMuted, inkSoft, rule, successFg } from "../lib/publicTheme";
import type { Database } from "../types/supabase";

type Player = Database["public"]["Tables"]["players"]["Row"];

// Three states a slot can be in: empty, an existing player picked
// (with optional draft updates to fill missing email/phone), or a new
// player being entered inline. Stored on the parent so the consuming
// form can submit / validate / reset the whole shape at once.
export type PlayerSelection =
  | { mode: "empty" }
  | {
      mode: "existing";
      player: Player;
      // Drafts let the organizer fill in missing email/phone (or
      // overwrite stale values) at registration time. Empty string =
      // no change to that field.
      emailDraft: string;
      phoneDraft: string;
    }
  | {
      mode: "new";
      firstName: string;
      lastName: string;
      email: string;
      phone: string;
    };

export const emptySelection: PlayerSelection = { mode: "empty" };

// ─── "Which record is this?" mark (#1258) ───────────────────────────
//
// Shared by every picker's result rows and selected chip (this component and
// PartnerSearch); the matching shared query is lib/playerSearch.ts.
// The mark shown on its own line under a player's name, in result rows and on
// the selected chip. The WORDS carry the difference, not the colour.
export function AccountMark({ player }: { player: Player }) {
  if (player.auth_user_id) {
    return <span style={accountTagStyle}>Has an account</span>;
  }
  return <span style={noAccountTextStyle}>No account yet</span>;
}

// Same pill shape as the "linked" badge on the site attendees page.
const accountTagStyle: CSSProperties = {
  display: "inline-block",
  fontSize: 11,
  fontWeight: 500,
  padding: "2px 8px",
  borderRadius: 10,
  color: successFg,
  background: "#fff",
  border: `1px solid ${rule}`,
  whiteSpace: "nowrap",
};

// inkSoft, not inkMuted: at 11px the muted grey falls under 4.5:1 on the
// tinted selected-partner chip.
const noAccountTextStyle: CSSProperties = {
  fontSize: 11,
  color: inkSoft,
};

// Player picker: typeahead search over the global players table.
//   - Type a name / email / phone → live results.
//   - Click a result → switches to "existing" mode with editable
//     contact-info drafts (only relevant if missing or being updated).
//   - "+ Add new …" creates an inline new-player form pre-filled
//     with the typed query.
//
// Excludes any player whose id appears in `excludePlayerIds` (used to
// stop a doubles partner from being picked twice).
//
// `alwaysShowContactFields` forces the email/phone inputs to render
// even when the existing player already has values — useful for
// "edit team" flows where the organizer may want to correct stored
// contact info.
//
// `existingOnly` is for linking two people who are already in the system: no
// "Add new player", no contact fields, and `noMatches` says what to do next. As a
// function it is given the people who matched but were excluded.
export function PlayerPicker({
  label,
  selection,
  onChange,
  excludePlayerIds = [],
  alwaysShowContactFields = false,
  existingOnly = false,
  requireEmail = false,
  hidePhone = false,
  noMatches = "No matches.",
}: {
  label: string;
  selection: PlayerSelection;
  onChange: (s: PlayerSelection) => void;
  excludePlayerIds?: string[];
  alwaysShowContactFields?: boolean;
  existingOnly?: boolean;
  // The caller needs an email for this person (e.g. to send a sign-in link):
  // the email inputs say so instead of "(optional)".
  requireEmail?: boolean;
  // The caller never uses a phone number, so don't render an input that can't take effect.
  hidePhone?: boolean;
  noMatches?: ReactNode | ((excluded: Player[]) => ReactNode);
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Player[]>([]);
  const [excluded, setExcluded] = useState<Player[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Debounced typeahead. Each space-separated token must match SOME
  // field — supports searching by full name even with the schema's
  // separate first/last columns.
  useEffect(() => {
    if (selection.mode !== "empty") return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const handle = setTimeout(async () => {
      const { players: data, error } = await searchPlayers(q, 8);
      if (cancelled) return;
      setSearching(false);
      setSearchFailed(!!error);
      if (error) {
        setResults([]);
        return;
      }
      setResults(data.filter((p) => !excludePlayerIds.includes(p.id)));
      setExcluded(data.filter((p) => excludePlayerIds.includes(p.id)));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, selection.mode, excludePlayerIds]);

  // Click outside to close the dropdown.
  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  // ─── EXISTING / NEW modes: collapsed chip + contact fields ─────────
  if (selection.mode === "existing") {
    const p = selection.player;
    const showEmail = !existingOnly && (alwaysShowContactFields || !p.email);
    const showPhone = !existingOnly && !hidePhone && (alwaysShowContactFields || !p.phone);
    return (
      <div style={slotStyle}>
        <SlotLabel label={label} />
        <div style={chipRow}>
          <div style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
            <div style={{ fontWeight: 500, fontSize: 13 }}>
              {p.first_name} {p.last_name}
            </div>
            <div style={{ marginTop: 2 }}>
              <AccountMark player={p} />
            </div>
            {!alwaysShowContactFields && (p.email || p.phone) && (
              <div style={{ fontSize: 11, color: inkMuted, marginTop: 2, overflowWrap: "anywhere" }}>
                {[p.email, p.phone].filter(Boolean).join(" · ")}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              onChange(emptySelection);
              setQuery("");
            }}
            style={clearBtn}
            aria-label="Clear selection"
          >
            <span aria-hidden="true" style={clearGlyph}>×</span>
          </button>
        </div>
        {(showEmail || showPhone) && (
          <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
            {showEmail && (
              <input
                type="email"
                placeholder={requireEmail ? "Email *" : "Email (optional)"}
                aria-label="Email"
                value={selection.emailDraft}
                onChange={(e) =>
                  onChange({ ...selection, emailDraft: e.target.value })
                }
                style={miniInput}
              />
            )}
            {showPhone && (
              <input
                type="tel"
                placeholder="Phone (optional)"
                value={selection.phoneDraft}
                onChange={(e) =>
                  onChange({ ...selection, phoneDraft: e.target.value })
                }
                style={miniInput}
              />
            )}
          </div>
        )}
      </div>
    );
  }

  if (selection.mode === "new") {
    return (
      <div style={slotStyle}>
        <SlotLabel label={`${label} (new)`} />
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              type="text"
              placeholder="First name *"
              value={selection.firstName}
              onChange={(e) =>
                onChange({ ...selection, firstName: e.target.value })
              }
              style={miniInput}
            />
            <input
              type="text"
              placeholder="Last name *"
              value={selection.lastName}
              onChange={(e) =>
                onChange({ ...selection, lastName: e.target.value })
              }
              style={miniInput}
            />
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              type="email"
              placeholder={requireEmail ? "Email *" : "Email (optional)"}
              aria-label="Email"
              value={selection.email}
              onChange={(e) =>
                onChange({ ...selection, email: e.target.value })
              }
              style={miniInput}
            />
            {!hidePhone && (
              <input
                type="tel"
                placeholder="Phone (optional)"
                value={selection.phone}
                onChange={(e) =>
                  onChange({ ...selection, phone: e.target.value })
                }
                style={miniInput}
              />
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              onChange(emptySelection);
              setQuery("");
            }}
            style={{ ...clearBtnInline, alignSelf: "flex-start" }}
          >
            ← Search instead
          </button>
        </div>
      </div>
    );
  }

  // ─── EMPTY mode: search input + dropdown ──────────────────────────
  const trimmed = query.trim();
  const canSearch = trimmed.length >= 2;
  const showCreate = canSearch && !existingOnly;
  return (
    <div style={slotStyle} ref={containerRef}>
      <SlotLabel label={label} />
      <div style={{ position: "relative" }}>
        <input
          type="text"
          aria-label={`${label}: search by name, email, or phone`}
          placeholder="Search by name, email, or phone…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          style={miniInput}
        />
        {open && (results.length > 0 || canSearch) && (
          <div style={dropdownStyle}>
            {searching && results.length === 0 && (
              <div style={dropdownEmptyStyle}>Searching…</div>
            )}
            {results.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onChange({
                    mode: "existing",
                    player: p,
                    // Seed drafts from the picked player's stored
                    // contact info — see PartnerSearch for the
                    // detailed why. Defaulting to "" forces an UPDATE
                    // on submit that RLS blocks for cross-user writes.
                    emailDraft: p.email ?? "",
                    phoneDraft: p.phone ?? "",
                  });
                  setOpen(false);
                  setQuery("");
                }}
                style={dropdownItemStyle}
              >
                <div style={{ fontSize: 13, fontWeight: 500 }}>
                  {p.first_name} {p.last_name}
                </div>
                <div style={{ marginTop: 2 }}>
                  <AccountMark player={p} />
                </div>
                {(p.email || p.phone) && (
                  <div
                    style={{
                      fontSize: 11,
                      color: inkMuted,
                      marginTop: 2,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {[p.email, p.phone].filter(Boolean).join(" · ")}
                  </div>
                )}
              </button>
            ))}
            {!searching && results.length === 0 && trimmed.length >= 2 && (
              <div style={dropdownEmptyStyle} role="status">
                {searchFailed
                  ? "Search didn't work. Try again."
                  : typeof noMatches === "function"
                    ? noMatches(excluded)
                    : noMatches}
              </div>
            )}
            {showCreate && (
              <button
                type="button"
                onClick={() => {
                  // Pre-fill first/last from the query — split on the
                  // first whitespace so "John Doe" → John, Doe and
                  // "John" → John, "" lets the organizer fill the
                  // last name.
                  const parts = trimmed.split(/\s+/);
                  onChange({
                    mode: "new",
                    firstName: parts[0] ?? "",
                    lastName: parts.slice(1).join(" "),
                    email: "",
                    phone: "",
                  });
                  setOpen(false);
                  setQuery("");
                }}
                style={dropdownCreateStyle}
              >
                + Add new player{trimmed ? `: "${trimmed}"` : ""}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Persists the selected player to the database, returning the canonical
// Player row. Pulled out of the form so call sites don't repeat it.
//   - existing mode: applies any draft email/phone updates to the
//     existing row.
//   - new mode:      inserts a new players row.
//   - empty mode:    returns null (caller should reject before this).
export async function persistPlayerSelection(
  s: PlayerSelection,
): Promise<{ player: Player | null; error: string | null }> {
  if (s.mode === "empty") {
    return { player: null, error: "No player selected." };
  }
  if (s.mode === "existing") {
    // Compare drafts (trimmed; empty string means "clear it") against
    // the stored values so editors can both add missing contact info
    // and overwrite/clear stale info.
    const newEmail = s.emailDraft.trim() || null;
    const newPhone = s.phoneDraft.trim() || null;
    const updates: { email?: string | null; phone?: string | null } = {};
    if (newEmail !== (s.player.email ?? null)) updates.email = newEmail;
    if (newPhone !== (s.player.phone ?? null)) updates.phone = newPhone;
    if (Object.keys(updates).length === 0) {
      return { player: s.player, error: null };
    }
    const { data, error } = await supabase
      .from("players")
      .update(updates)
      .eq("id", s.player.id)
      .select()
      .maybeSingle();
    if (error) {
      return { player: null, error: error.message };
    }
    // data is null when RLS blocked the UPDATE (0 rows affected — e.g.
    // picking someone else's player record as a partner). Fall back to
    // the existing player row rather than failing the registration.
    return { player: data ?? s.player, error: null };
  }
  // new
  const first = s.firstName.trim();
  const last = s.lastName.trim();
  if (!first || !last) {
    return { player: null, error: "First and last name are required." };
  }
  const { data, error } = await supabase
    .from("players")
    .insert({
      first_name: first,
      last_name: last,
      email: s.email.trim() || null,
      phone: s.phone.trim() || null,
    })
    .select()
    .single();
  if (error || !data) {
    return { player: null, error: error?.message ?? "Insert failed." };
  }
  return { player: data, error: null };
}

// ─────────────────────────────────────────────────────────────────────
// Bits + styles
// ─────────────────────────────────────────────────────────────────────

function SlotLabel({ label }: { label: string }) {
  return (
    <div
      style={{
        fontSize: 11,
        color: inkSoft,
        textTransform: "uppercase",
        letterSpacing: 0.5,
        marginBottom: 4,
      }}
    >
      {label}
    </div>
  );
}

const slotStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
};

const chipRow: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "6px 8px",
  background: "#fff",
  border: "1px solid #e2e2e2",
  borderRadius: 6,
};

const miniInput: CSSProperties = {
  flex: 1,
  width: "100%",
  padding: "6px 10px",
  border: "1px solid #e2e2e2",
  borderRadius: 6,
  fontSize: 13,
  fontFamily: "inherit",
};

// 44px to tap, 22px of layout: two pickers sit side by side on a phone in the
// event console, where a full-size box pushes out of its chip.
const clearBtn: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: 44,
  height: 44,
  margin: -11,
  flexShrink: 0,
  padding: 0,
  background: "transparent",
  border: "none",
  cursor: "pointer",
  fontFamily: "inherit",
};

const clearGlyph: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: 22,
  height: 22,
  boxSizing: "border-box",
  border: "1px solid #e2e2e2",
  borderRadius: 4,
  fontSize: 14,
  lineHeight: 1,
  color: "#666",
};

const clearBtnInline: CSSProperties = {
  padding: "2px 6px",
  background: "transparent",
  border: "none",
  fontSize: 12,
  color: "#2563eb",
  cursor: "pointer",
  fontFamily: "inherit",
};

const dropdownStyle: CSSProperties = {
  position: "absolute",
  top: "calc(100% + 4px)",
  left: 0,
  right: 0,
  background: "#fff",
  border: "1px solid #e2e2e2",
  borderRadius: 6,
  boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
  zIndex: 50,
  maxHeight: 280,
  overflowY: "auto",
};

const dropdownItemStyle: CSSProperties = {
  display: "block",
  width: "100%",
  minHeight: 44,
  padding: "8px 12px",
  textAlign: "left",
  background: "transparent",
  border: "none",
  borderBottom: "1px solid #f3f4f6",
  cursor: "pointer",
  fontFamily: "inherit",
};

const dropdownCreateStyle: CSSProperties = {
  display: "block",
  width: "100%",
  padding: "8px 12px",
  textAlign: "left",
  background: "#fafafa",
  border: "none",
  cursor: "pointer",
  fontSize: 12,
  color: "#2563eb",
  fontWeight: 500,
  fontFamily: "inherit",
};

const dropdownEmptyStyle: CSSProperties = {
  padding: "8px 12px",
  fontSize: 12,
  color: inkSoft,
};
