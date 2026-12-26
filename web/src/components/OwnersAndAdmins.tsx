import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useCurrentOrg } from "../hooks/useCurrentOrg";
import { bodyFontStack, courtBlue, ink, inkSoft } from "../lib/publicTheme";

// Wraps a page whose whole job is a change the database takes from owners and
// admins only. Staff who reach it by a shared link are told so, instead of
// filling in a form that would save nothing.
export function OwnersAndAdmins({ children }: { children: ReactNode }) {
  const { role, loading } = useCurrentOrg();
  const { orgSlug, tournamentSlug } = useParams<{ orgSlug: string; tournamentSlug: string }>();
  if (loading) return <div style={{ color: inkSoft, fontSize: 14, fontFamily: bodyFontStack }}>Loading…</div>;
  if (role !== "staff") return children;
  return (
    <div style={{ fontFamily: bodyFontStack, color: ink, fontSize: 15 }}>
      <p style={{ margin: "0 0 4px" }}>Only owners and admins can use this page.</p>
      <Link
        to={`/admin/${orgSlug}/tournaments${tournamentSlug ? `/${tournamentSlug}` : ""}`}
        style={{ display: "inline-flex", alignItems: "center", minHeight: 44, color: courtBlue }}
      >
        ← {tournamentSlug ? "Back to the tournament" : "Tournaments"}
      </Link>
    </div>
  );
}
