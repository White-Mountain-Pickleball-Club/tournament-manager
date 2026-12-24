import { useMemo, useState, type ReactNode } from "react";
import type { OrgNavState } from "../lib/adminOrgNav";
import { OrgNavContext } from "../lib/orgNavContext";

export default function OrgNavProvider({ children }: { children: ReactNode }) {
  const [nav, setNav] = useState<OrgNavState | null>(null);
  const value = useMemo(() => ({ nav, setNav }), [nav]);
  return (
    <OrgNavContext.Provider value={value}>{children}</OrgNavContext.Provider>
  );
}
