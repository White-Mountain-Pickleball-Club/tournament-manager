import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { supabase } from "../supabase";
import { useCurrentOrg } from "../hooks/useCurrentOrg";
import { AllToolsMenu } from "./AllToolsMenu";
import { tdVars } from "./tdTheme";
import { allTools, type ToolContext, type ToolId } from "../lib/tournamentStage";

// Back link + All tools on one row, for every tournament admin page except
// the setup wizard (#1348). It reads :tournamentSlug itself and builds the
// ToolContext from a small tournament lookup, so a page only says where
// "back" goes and which tool it is. Hidden when printing. The menu is the same
// one the tournament home uses (#1392).
export function TournamentHeaderRow({
  backTo,
  backLabel,
  currentToolId,
}: {
  backTo: string;
  backLabel: string;
  currentToolId?: ToolId;
}) {
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const { org, role } = useCurrentOrg();
  const [ctx, setCtx] = useState<ToolContext | null>(null);

  useEffect(() => {
    if (!org || !tournamentSlug) return;
    let cancelled = false;
    (async () => {
      const { data: t } = await supabase
        .from("tournaments")
        .select("id, slug, status, accepts_donations")
        .eq("organization_id", org.id)
        .eq("slug", tournamentSlug)
        .is("deleted_at", null)
        .maybeSingle();
      if (!t || cancelled) return;
      const { count } = await supabase
        .from("events")
        .select("id", { count: "exact", head: true })
        .eq("tournament_id", t.id)
        .is("deleted_at", null);
      if (cancelled) return;
      setCtx({
        base: `/admin/${org.slug}/tournaments/${t.slug}`,
        publicPath: `/t/${org.slug}/${t.slug}`,
        status: t.status,
        isOwnerOrAdmin: role === "owner" || role === "admin",
        acceptsDonations: !!t.accepts_donations,
        eventCount: count ?? 0,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [org, role, tournamentSlug]);

  return (
    <div
      className="td-hdr"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 8,
        marginBottom: 6,
        maxWidth: "100%",
        ...tdVars,
      }}
    >
      <Link
        to={backTo}
        style={{
          color: "var(--td-blue)",
          textDecoration: "none",
          fontSize: 13,
          minHeight: 44,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          minWidth: 0,
          overflowWrap: "anywhere",
        }}
      >
        <ArrowLeft size={16} aria-hidden="true" /> {backLabel}
      </Link>
      {ctx && <AllToolsMenu tools={allTools(ctx)} publicPath={ctx.publicPath} currentToolId={currentToolId} />}
    </div>
  );
}
