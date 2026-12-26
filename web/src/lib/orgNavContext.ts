import { createContext, useContext, useEffect } from "react";
import type { OrgNavState } from "./adminOrgNav";

export type OrgNavCtx = {
  nav: OrgNavState | null;
  setNav: (n: OrgNavState | null) => void;
};
export const OrgNavContext = createContext<OrgNavCtx>({
  nav: null,
  setNav: () => {},
});

export function useOrgNav(): OrgNavState | null {
  return useContext(OrgNavContext).nav;
}

// Called by AdminLayout; clears on unmount so pages outside an org's admin
// get the plain site menu.
export function usePublishOrgNav(state: OrgNavState | null) {
  const { setNav } = useContext(OrgNavContext);
  const key = state
    ? JSON.stringify([state.orgSlug, state.orgName, state.items, state.switchOrgs])
    : "";
  useEffect(() => {
    setNav(state);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, setNav]);
  useEffect(() => () => setNav(null), [setNav]);
}
