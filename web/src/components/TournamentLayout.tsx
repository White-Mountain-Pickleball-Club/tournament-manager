import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { supabase } from "../supabase";
import { useCurrentOrg } from "../hooks/useCurrentOrg";
import { ActionError } from "./ActionError";
import { StageHome } from "./StageHome";
import { tdVars } from "./tdTheme";
import { onCountedWrite } from "../lib/writeSignal";
import { allTools, defaultStage, parseStage, type Stage, type Tool, type ToolContext } from "../lib/tournamentStage";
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
  type StagePick,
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
    .select("id, slug, name, status, accepts_donations, location_id, starts_at, ends_at, registration_closes_at")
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
    basis: t,
    ...(regs.error ? { playerCount: null, waitlisted: null } : countPlayers(regs.data as unknown as RegCountRow[])),
    changeRequests: requests.error ? null : (requests.count ?? 0),
  };
}

export default function TournamentLayout() {
  const { org, role } = useCurrentOrg();
  const { orgSlug, tournamentSlug } = useParams<{ orgSlug: string; tournamentSlug: string }>();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const base = `/admin/${orgSlug}/tournaments/${tournamentSlug}`;
  const rest = pathname.slice(base.length);
  const isHome = rest === "" || rest === "/";
  const urlStage = isHome ? parseStage(new URLSearchParams(search).get("stage")) : null;

  const [facts, setFacts] = useState<TournamentFacts | null>(null);
  const [problem, setProblem] = useState<"missing" | "failed" | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [home, setHome] = useState<HomeHandle | null>(null);
  // The dates count, so the time is read again on each load and each time this
  // tab is looked at; never mid-look, so nothing moves under the organizer.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const onLook = () => {
      if (document.visibilityState === "visible") setNow(new Date());
    };
    document.addEventListener("visibilitychange", onLook);
    return () => document.removeEventListener("visibilitychange", onLook);
  }, []);
  const nowStage = facts ? defaultStage(facts.basis, facts.eventStatuses, now) : null;
  // The stage picked in this tournament. Opening the home fresh starts at the
  // tournament's real stage; an inner page keeps the pick through a reload,
  // Back, or a visit to a player's page.
  const [picked, setPicked] = useState<StagePick | null>(() => {
    const saved = readStage(base);
    if (!urlStage) return isHome ? null : saved;
    return saved?.stage === urlStage ? saved : { stage: urlStage, at: null };
  });
  if (urlStage && urlStage !== picked?.stage) setPicked({ stage: urlStage, at: nowStage });
  else if (picked && !picked.at && nowStage) setPicked({ ...picked, at: nowStage });
  // The tournament has moved to another stage since the pick: follow it.
  const outdated = !!(picked?.at && nowStage && picked.at !== nowStage);
  const stagePicked = outdated ? null : (urlStage ?? picked?.stage ?? null);

  useEffect(() => saveStage(base, picked), [base, picked]);
  useEffect(() => {
    if (!outdated) return;
    if (urlStage) navigate({ pathname, search: withStage(search, null) }, { replace: true });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is clear, so the pick can go
    else setPicked(null);
  }, [outdated, urlStage, pathname, search, navigate]);
  // A plain link back to the home keeps the stage; put it in the address too.
  useEffect(() => {
    if (!isHome || urlStage || !stagePicked) return;
    navigate({ pathname, search: withStage(search, stagePicked) }, { replace: true });
  }, [isHome, urlStage, stagePicked, pathname, search, navigate]);

  // Newest answer wins: the home's own data, or a later load.
  const turn = useRef(0);
  const loadedId = useRef<string | null>(null);
  const accept = useCallback(
    (f: TournamentFacts) => {
      if (loadedId.current && loadedId.current !== f.id) setPicked(null); // another tournament
      loadedId.current = f.id;
      setFacts(f);
      setNow(new Date());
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

  // A page changed something the header counts: read it again once it settles.
  useEffect(() => {
    if (isHome) return;
    let timer = 0;
    const off = onCountedWrite(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 250);
    });
    return () => {
      window.clearTimeout(timer);
      off();
    };
  }, [isHome, load]);

  // A status button pressed on another page. It runs when the home is ready,
  // where its result shows, and is forgotten if the organizer leaves first.
  const [asked, setAsked] = useState<{ action: ToolAction; label: string } | null>(null);
  const [notDone, setNotDone] = useState<string | null>(null);
  // The home is open but its own read failed, so it can't take a request yet.
  const [homeFailed, setHomeFailed] = useState(false);
  const publishFacts = useCallback(
    (f: TournamentFacts | "missing" | "failed") => {
      turn.current++;
      setHomeFailed(typeof f !== "object");
      if (typeof f === "object") accept(f);
      else {
        if (f === "missing" || !loadedId.current) setProblem(f);
        setAsked((a) => {
          if (a) setNotDone(couldNotLoad(a.label));
          return null;
        });
      }
    },
    [accept],
  );
  const nav = useMemo(
    () => ({ nowStage, pickedStage: stagePicked, publishFacts, setHome }),
    [nowStage, stagePicked, publishFacts],
  );

  const isAdmin = role === "owner" || role === "admin";
  useEffect(() => {
    if (!isHome) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- only on leaving the home
      setAsked(null);
      setNotDone(null);
      setHomeFailed(false);
    }
  }, [isHome]);
  useEffect(() => {
    if (!home || !asked || !facts) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- taken once, before it runs
    setAsked(null);
    // The status may have moved on since the button was drawn.
    const offered = allTools({
      base: "",
      publicPath: "",
      status: facts.status,
      isOwnerOrAdmin: isAdmin,
      acceptsDonations: false,
      eventCount: 0,
    }).some((t) => t.action === asked.action);
    if (offered) home.onAction(asked.action);
    else setNotDone(`"${asked.label}" wasn't done. The tournament's status has changed since.`);
  }, [home, asked, facts, isAdmin]);

  const onAction = (a: ToolAction) => {
    const label = tools.find((t) => t.action === a)?.label ?? "That change";
    // Never held for later: the page's own Try again must only load the page.
    if (!home && isHome && homeFailed) return setNotDone(couldNotLoad(label));
    setNotDone(null);
    if (home) return home.onAction(a);
    // Status changes happen on the home, where their result and any refusal show.
    setAsked({ action: a, label });
    if (!isHome) navigate(`${base}${withStage("", stagePicked)}`);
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

  let tools: Tool[] = [];
  let row: ReactNode;
  if (facts && nowStage && org) {
    const ctx: ToolContext = {
      base: `/admin/${org.slug}/tournaments/${facts.slug}`,
      publicPath: `/t/${org.slug}/${facts.slug}`,
      status: facts.status,
      isOwnerOrAdmin: isAdmin,
      acceptsDonations: facts.acceptsDonations,
      eventCount: facts.eventStatuses.length,
      changeRequests: facts.changeRequests,
    };
    tools = allTools(ctx);
    row = (
      <StageHome
        stage={stagePicked ?? nowStage}
        nowStage={nowStage}
        onStage={(next) => {
          // Choosing the stage tagged "Now" goes back to following the tournament.
          const pick = next === nowStage ? null : next;
          setPicked(pick && { stage: pick, at: nowStage });
          if (!isHome) navigate(`${base}${withStage("", pick)}`);
          else navigate({ pathname, search: withStage(search, pick) }, { replace: true });
        }}
        tools={tools}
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
      <div style={{ marginBottom: 18 }}>
      <ActionError
        message="Couldn't load the tournament buttons."
        retrying={retrying}
        onRetry={async () => {
          setRetrying(true);
          await load();
          setRetrying(false);
        }}
      />
      </div>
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
        {notDone && (
          <div style={{ marginBottom: 18 }}>
            <ActionError message={notDone} />
          </div>
        )}
      </div>
      {isHome ? (
        <Outlet />
      ) : (
        <div className="td-inner">
          <Outlet />
        </div>
      )}
    </TournamentNavContext.Provider>
  );
}

const couldNotLoad = (label: string) =>
  `"${label}" wasn't done, because the page couldn't load. Load it with "Try again", then press "${label}".`;

function withStage(search: string, stage: Stage | null): string {
  const p = new URLSearchParams(search);
  if (stage) p.set("stage", stage);
  else p.delete("stage");
  const s = p.toString();
  return s ? `?${s}` : "";
}
