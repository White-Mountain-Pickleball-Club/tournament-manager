import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Outlet, useLocation, useNavigate, useNavigationType, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { supabase } from "../supabase";
import { useCurrentOrg } from "../hooks/useCurrentOrg";
import { ActionError } from "./ActionError";
import { StageHome } from "./StageHome";
import { tdVars } from "./tdTheme";
import { allTools, defaultStage, parseStage, type Stage, type ToolContext } from "../lib/tournamentStage";
import {
  countPlayers,
  readStage,
  saveStage,
  toolForPath,
  TOURNAMENT_STATUS_LABEL,
  TournamentNavContext,
  type HomeHandle,
  type RegCountRow,
  type ToolAction,
  type TournamentFacts,
} from "../lib/tournamentNav";
import { bodyFontStack, courtBlue, ink } from "../lib/publicTheme";

// The one header of a tournament (#1396): title strip, then the row of buttons.
// Mounted once around every tournaments/:tournamentSlug/* page, so it stays put
// while the page under it changes. The row follows the stage being looked at,
// never the page that is open.

type Loaded = TournamentFacts | "missing" | "failed";

async function loadFacts(orgId: string, slug: string): Promise<Loaded> {
  const { data: t, error } = await supabase
    .from("tournaments")
    .select("id, slug, name, status, accepts_donations, location_id")
    .eq("organization_id", orgId)
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return "failed";
  if (!t) return "missing";
  const [ev, regs, requests] = await Promise.all([
    supabase.from("events").select("status").eq("tournament_id", t.id).is("deleted_at", null),
    supabase
      .from("event_registrations")
      .select("player_id, status, events!inner(tournament_id)")
      .eq("events.tournament_id", t.id)
      .is("deleted_at", null),
    supabase
      .from("tournament_change_requests")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", t.id)
      .eq("status", "open"),
  ]);
  // Without the events the real stage is unknown, so the row would be a guess.
  if (ev.error) return "failed";
  return {
    id: t.id,
    slug: t.slug,
    name: t.name,
    status: t.status,
    hasVenue: !!t.location_id,
    acceptsDonations: !!t.accepts_donations,
    eventStatuses: ev.data.map((e) => e.status),
    ...(regs.error ? { playerCount: null, waitlisted: null } : countPlayers(regs.data as unknown as RegCountRow[])),
    changeRequests: requests.error ? null : (requests.count ?? 0),
  };
}

export default function TournamentLayout() {
  const { org, role } = useCurrentOrg();
  const { orgSlug, tournamentSlug } = useParams<{ orgSlug: string; tournamentSlug: string }>();
  const { pathname, search } = useLocation();
  const navType = useNavigationType();
  const navigate = useNavigate();
  const base = `/admin/${orgSlug}/tournaments/${tournamentSlug}`;
  const rest = pathname.slice(base.length);
  const isHome = rest === "" || rest === "/";
  const urlStage = isHome ? parseStage(new URLSearchParams(search).get("stage")) : null;

  const [facts, setFacts] = useState<TournamentFacts | null>(null);
  const [problem, setProblem] = useState<"missing" | "failed" | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [home, setHome] = useState<HomeHandle | null>(null);
  // The stage picked in this tournament. Opening the home fresh starts at the
  // tournament's real stage; a reload or Back on an inner page keeps the pick.
  const [picked, setPicked] = useState<Stage | null>(
    () => urlStage ?? (isHome || navType !== "POP" ? null : parseStage(readStage(base))),
  );
  const stagePicked = urlStage ?? picked;

  if (urlStage && urlStage !== picked) setPicked(urlStage);
  useEffect(() => saveStage(base, stagePicked), [base, stagePicked]);
  // A plain link back to the home keeps the stage; put it in the address too.
  useEffect(() => {
    if (!isHome || urlStage || !picked) return;
    navigate({ pathname, search: withStage(search, picked) }, { replace: true, state: window.history.state?.usr });
  }, [isHome, urlStage, picked, pathname, search, navigate]);

  // Newest answer wins: the home's own data, or a later load.
  const turn = useRef(0);
  const loadedId = useRef<string | null>(null);
  const accept = useCallback(
    (f: TournamentFacts) => {
      if (loadedId.current && loadedId.current !== f.id) setPicked(null); // another tournament
      loadedId.current = f.id;
      setFacts(f);
      setProblem(null);
    },
    [],
  );
  const orgId = org?.id;
  const load = useCallback(async () => {
    if (!orgId || !tournamentSlug) return;
    const mine = ++turn.current;
    const r = await loadFacts(orgId, tournamentSlug);
    if (mine !== turn.current) return;
    if (typeof r === "object") accept(r);
    // A failed refresh keeps the last good bar.
    else if (r === "missing" || !loadedId.current) setProblem(r);
  }, [orgId, tournamentSlug, accept]);
  // The home reads the same rows itself and hands them over, so it is not read twice.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the read returns
    if (!isHome) void load();
  }, [isHome, pathname, load]);

  const refresh = useCallback(() => void load(), [load]);
  const publishFacts = useCallback(
    (f: TournamentFacts | "missing" | "failed") => {
      turn.current++;
      if (typeof f === "object") accept(f);
      else if (f === "missing" || !loadedId.current) setProblem(f);
    },
    [accept],
  );
  const nav = useMemo(
    () => ({ pickedStage: stagePicked, refresh, publishFacts, setHome }),
    [stagePicked, refresh, publishFacts],
  );

  const onAction = (a: ToolAction) => {
    if (home) return home.onAction(a);
    // Status changes happen on the home, where their result and any refusal show.
    navigate(`${base}${withStage("", stagePicked)}`, { state: { runAction: a } });
  };

  const listPath = `/admin/${orgSlug}/tournaments`;
  if (problem === "missing")
    return (
      <div role="alert" style={{ fontFamily: bodyFontStack, color: ink, fontSize: 15 }}>
        <p style={{ margin: "0 0 4px" }}>Tournament not found.</p>
        <Link to={listPath} style={{ display: "inline-flex", alignItems: "center", minHeight: 44, color: courtBlue }}>
          ← Tournaments
        </Link>
      </div>
    );

  let row: ReactNode;
  if (facts && org) {
    const ctx: ToolContext = {
      base: `/admin/${org.slug}/tournaments/${facts.slug}`,
      publicPath: `/t/${org.slug}/${facts.slug}`,
      status: facts.status,
      isOwnerOrAdmin: role === "owner" || role === "admin",
      acceptsDonations: facts.acceptsDonations,
      eventCount: facts.eventStatuses.length,
      changeRequests: facts.changeRequests,
    };
    const nowStage = defaultStage(facts.status, facts.eventStatuses);
    row = (
      <StageHome
        stage={stagePicked ?? nowStage}
        nowStage={nowStage}
        onStage={(next) => {
          const same = next === nowStage && !stagePicked;
          if (!same) setPicked(next);
          if (!isHome) navigate(`${base}${same ? "" : withStage("", next)}`);
          else if (!same) navigate({ pathname, search: withStage(search, next) }, { replace: true });
        }}
        tools={allTools(ctx)}
        ctx={ctx}
        facts={{
          hasVenue: facts.hasVenue,
          eventCount: facts.eventStatuses.length,
          playerCount: facts.playerCount,
          waitlisted: facts.waitlisted,
        }}
        currentToolId={toolForPath(rest)}
        busy={home?.busy ?? false}
        onAction={onAction}
      />
    );
  } else if (problem === "failed") {
    row = isHome ? null : (
      <ActionError
        message="Couldn't load the tournament buttons."
        retrying={retrying}
        onRetry={async () => {
          setRetrying(true);
          await load();
          setRetrying(false);
        }}
      />
    );
  } else {
    row = (
      <div className="td-bar" aria-hidden="true">
        <div className="td-row">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="td-b td-blank" />
          ))}
        </div>
      </div>
    );
  }

  const name = facts?.name ?? (problem ? "Tournament" : "\u00a0");
  const line = facts && org ? `${org.name} · ${TOURNAMENT_STATUS_LABEL[facts.status]}` : "\u00a0";
  const text = (
    <div>
      {isHome ? <h1 className="td-name">{name}</h1> : <p className="td-name">{name}</p>}
      <p className="td-line">{line}</p>
    </div>
  );
  const arrow = <ArrowLeft size={22} aria-hidden="true" />;

  return (
    <TournamentNavContext.Provider value={nav}>
      <div className="td-page td-top no-print" style={{ fontFamily: bodyFontStack, color: ink, ...tdVars }}>
        {isHome || !facts ? (
          <div className="td-sub">
            <Link to={listPath} className="td-ib" aria-label="Back to tournaments">
              {arrow}
            </Link>
            {text}
          </div>
        ) : (
          <div className="td-sub">
            <Link to={`${base}${withStage("", stagePicked)}`} className="td-up" aria-label={`Back to ${facts.name}`}>
              <span className="td-ib">{arrow}</span>
              {text}
            </Link>
          </div>
        )}
        {row}
      </div>
      <Outlet />
    </TournamentNavContext.Provider>
  );
}

function withStage(search: string, stage: Stage | null): string {
  const p = new URLSearchParams(search);
  if (stage) p.set("stage", stage);
  const s = p.toString();
  return s ? `?${s}` : "";
}
