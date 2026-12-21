// supabase/functions/_shared/guardianRules.ts
//
// Who may be linked to whom as parent and child when an ORGANIZER makes the
// link (#1327). Pure, so web/src/lib/guardianRules.test.ts covers it.
//
// The link is an authorization, not a label: is_guardian_of() lets the parent
// edit the child's profile, register them and pay for them. So it is only ever
// made from an adult to a minor who has no login of their own — the same
// boundary add_dependent() draws by creating the child itself.

export type LinkPerson = {
  id: string;
  first_name: string | null;
  dob: string | null; // YYYY-MM-DD
  auth_user_id: string | null;
};

const ADULT_AGE = 18;
const DOB_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Whole years between a date of birth and today (both YYYY-MM-DD). */
export function ageOn(dob: string, today: string): number {
  const [by, bm, bd] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** A real calendar date, not in the future. */
export function isValidDob(dob: string, today: string): boolean {
  if (!DOB_RE.test(dob)) return false;
  const d = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dob) return false;
  return dob >= "1900-01-01" && dob <= today;
}

/**
 * Why this pair can't be linked, in words an organizer can act on; null when
 * it can. `child.dob` is the date that will be on file after the link.
 */
export function guardianLinkError(
  parent: LinkPerson,
  child: LinkPerson,
  today: string,
): string | null {
  const childName = child.first_name?.trim() || "This player";
  const parentName = parent.first_name?.trim() || "This player";
  if (parent.id === child.id) return "Someone can't be their own parent. Pick a different person.";
  if (child.auth_user_id) {
    return `${childName} has their own login, so a parent can't act for them. They manage their own registrations.`;
  }
  if (!child.dob) return `Enter ${childName}'s date of birth first. Only a player under 18 can be linked to a parent.`;
  if (!isValidDob(child.dob, today)) return "That date of birth isn't a real date. Check it and try again.";
  if (ageOn(child.dob, today) >= ADULT_AGE) {
    return `${childName} is 18 or older, so they can't be linked to a parent.`;
  }
  if (parent.dob && ageOn(parent.dob, today) < ADULT_AGE) {
    return `${parentName} is under 18, so they can't be linked as a parent.`;
  }
  return null;
}
