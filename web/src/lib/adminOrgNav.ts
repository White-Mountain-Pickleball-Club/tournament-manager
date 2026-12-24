// The organization admin's page list — the ONE copy. The desktop sidebar
// (AdminLayout) renders it as links, and on phones the site header's single
// menu renders the same list (#1393), so the two can never drift apart.
export type OrgNavItem = { to: string; label: string; end?: boolean };
export type OrgSummary = { slug: string; name: string };

export function buildOrgNavItems(
  slug: string,
  role: string | null | undefined,
  isPlatformAdmin: boolean,
): OrgNavItem[] {
  const base = `/admin/${slug}`;
  const items: OrgNavItem[] = [
    { to: `${base}/tournaments`, label: "Tournaments" },
    { to: `${base}/locations`, label: "Venues" },
    { to: `${base}/contacts`, label: "Contacts", end: true },
    { to: `${base}/email`, label: "Email" },
  ];
  // Managing people is an admin-or-above job (the edge function refuses
  // staff outright), so don't offer staff the door.
  if (role === "owner" || role === "admin") {
    items.push({ to: `${base}/settings/users`, label: "Users and Roles" });
  }
  items.push({ to: `${base}/settings/stripe`, label: "Stripe Connect" });
  // Dev/test tools and org deletion — platform-admin only.
  if (isPlatformAdmin) {
    items.push(
      { to: `${base}/tools/seed-event`, label: "Seed test data" },
      { to: `${base}/tools/seed-scenarios`, label: "Seed scenarios" },
      { to: `${base}/tools/test-players`, label: "Test players" },
      { to: `${base}/settings/danger`, label: "Danger zone" },
    );
  }
  return items;
}

// What AdminLayout publishes so the global SiteHeader can fold the org's
// pages into its single phone menu. null when not inside an org's admin.
export type OrgNavState = {
  orgName: string;
  orgSlug: string;
  items: OrgNavItem[];
  // Platform admins only: orgs they can switch to.
  switchOrgs: { mine: OrgSummary[]; override: OrgSummary[] } | null;
};

