// supabase/functions/_shared/oneBracketPerDay.ts
//
// The "one bracket per day" tournament rule (#1369). Pure, so
// web/src/lib/oneBracketPerDay.test.ts covers it; the database trigger
// enforce_one_bracket_per_day applies the same rule on every insert, and the
// bracket-site import (which must not drop a paid entry) uses this to FLAG.
//
// A bracket's "day" is the calendar day of its scheduled start in the club's
// timezone. A bracket with no scheduled start has no day, so never conflicts.

export const BRACKET_DAY_TIMEZONE = "America/New_York";

export type DayEntry = {
  eventId: string;
  eventName: string;
  startsAt: string | null;
};

/** YYYY-MM-DD in the club timezone, or null when there is no start. */
export function bracketDay(startsAt: string | null | undefined): string | null {
  if (!startsAt) return null;
  const d = new Date(startsAt);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BRACKET_DAY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** The bracket the player is already in on `target`'s day, or null. */
export function findSameDayConflict(
  enabled: boolean,
  target: DayEntry,
  existing: DayEntry[],
): DayEntry | null {
  if (!enabled) return null;
  const day = bracketDay(target.startsAt);
  if (!day) return null;
  return (
    existing.find(
      (e) => e.eventId !== target.eventId && bracketDay(e.startsAt) === day,
    ) ?? null
  );
}

/** Every same-day pair in one player's entries (each pair once). */
export function sameDayConflicts(
  enabled: boolean,
  entries: DayEntry[],
): [DayEntry, DayEntry][] {
  if (!enabled) return [];
  const out: [DayEntry, DayEntry][] = [];
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      if (entries[i].eventId === entries[j].eventId) continue;
      const a = bracketDay(entries[i].startsAt);
      if (a && a === bracketDay(entries[j].startsAt)) out.push([entries[i], entries[j]]);
    }
  }
  return out;
}

export function conflictMessage(otherEventName: string): string {
  return `This tournament allows one bracket per day, and you are already entered in "${otherEventName}" that day.`;
}
