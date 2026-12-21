// One person's parents and children, as admin-get-player returns them (#1327).
export type FamilyMember = {
  linkId: string;
  role: "parent" | "child";
  playerId: string;
  firstName: string;
  name: string;
  dob: string | null;
  canOpen: boolean;
};

/** "1 parent", "2 children", "none linked", for the line under the name. */
export function familySummary(family: FamilyMember[] | null): string {
  if (!family) return "couldn't load";
  const parents = family.filter((f) => f.role === "parent").length;
  const children = family.length - parents;
  const parts = [
    parents && `${parents} parent${parents === 1 ? "" : "s"}`,
    children && `${children} ${children === 1 ? "child" : "children"}`,
  ].filter(Boolean);
  return parts.join(", ") || "none linked";
}
