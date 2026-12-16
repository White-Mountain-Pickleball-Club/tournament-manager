import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import EnvBanner from "../../components/EnvBanner";
import { Podium } from "../../components/Podium";
import { StandingsTable } from "../../components/StandingsTable";
import { useFitText } from "../../hooks/useFitText";
import { usePolledResults } from "../../hooks/usePolledResults";
import { poolLabel, type PoolGroup } from "../../lib/bracketTeams";
import { deriveTvBoard, findTvEvent, type TvBoard, type TvGame } from "../../lib/tvBoard";
import { bg, bodyFontStack, courtYellow, creamDeep, headingFontStack, ink } from "../../lib/publicTheme";

// TV standings board: one bracket, full screen, read from across the club and
// never touched. Everything scales with the screen and nothing scrolls. Below
// TV size (a phone, or a narrow window) the same board stacks and scrolls.

const REFRESH_MS = 15_000;
const POOL_PAGE_MS = 15_000;
const TV_QUERY = "(min-width: 900px) and (orientation: landscape)";

// n% of the screen height on a 16:9 screen, smaller when the screen is squarer.
const u = (n: number) => `calc(${n} * min(1vh, 0.5625vw))`;
const uPx = (n: number) => (n * Math.min(window.innerHeight, window.innerWidth * 0.5625)) / 100;

function useIsTv(): boolean {
  const [tv, setTv] = useState(() => window.matchMedia(TV_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(TV_QUERY);
    const on = () => setTv(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return tv;
}

// Re-render on resize so sizes computed in px follow the screen.
function useWindowSize() {
  const [, set] = useState(0);
  useEffect(() => {
    const on = () => set((n) => n + 1);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
}

// Ask the browser to keep the screen on. Best effort: unsupported or refused
// just leaves the device's own sleep setting in charge.
function useKeepAwake() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let gone = false;
    const request = async () => {
      if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      try {
        const l = await navigator.wakeLock.request("screen");
        if (gone) void l.release();
        else lock = l;
      } catch {
        // Refused (battery saver, policy): nothing to do.
      }
    };
    void request();
    document.addEventListener("visibilitychange", request);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release();
    };
  }, []);
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export default function TvStandingsPage() {
  const { orgSlug, tournamentSlug, bracket } = useParams<{
    orgSlug: string;
    tournamentSlug: string;
    bracket?: string;
  }>();
  const { payload, updatedAt, loaded, failed, stale } = usePolledResults(orgSlug, tournamentSlug, REFRESH_MS);
  const isTv = useIsTv();
  useWindowSize();
  useKeepAwake();

  const base = `/t/${orgSlug}/${tournamentSlug}`;
  const event = payload ? findTvEvent(payload.events, bracket) : null;

  const title = event && payload ? `${event.name} standings · ${payload.tournament.name}` : "TV standings";
  useEffect(() => {
    const prev = document.title;
    document.title = title;
    return () => {
      document.title = prev;
    };
  }, [title]);

  let content: ReactNode;
  if (!loaded) {
    content = (
      <Message isTv={isTv} title={failed ? "Can't reach the standings" : "Loading standings…"}>
        {failed && "Check this screen's internet connection. It keeps trying by itself."}
      </Message>
    );
  } else if (!payload) {
    content = (
      <Message isTv={isTv} title="Standings aren't public yet" link={{ to: "/", label: "Go to Bert & Erne" }}>
        They appear here by themselves once the organizer publishes this tournament. If that has already
        happened, check the link.
      </Message>
    );
  } else if (payload.events.length === 0) {
    content = (
      <Message isTv={isTv} title="No brackets yet" link={{ to: base, label: "Tournament page" }}>
        {payload.tournament.name} has no brackets to show.
      </Message>
    );
  } else if (!event) {
    content = (
      <Picker
        isTv={isTv}
        title={bracket ? "That bracket isn't here. Pick one to show" : "Pick a bracket to show"}
        tournament={payload.tournament.name}
        rows={payload.events.map((e) => ({ id: e.id, name: e.name, to: `${base}/tv/${e.id}` }))}
        back={`${base}/results`}
      />
    );
  } else {
    content = (
      <Board
        key={event.id}
        isTv={isTv}
        name={event.name}
        tournament={payload.tournament.name}
        board={deriveTvBoard(event, payload)}
        staleSince={stale ? updatedAt : null}
        gamesHref={`${base}?tab=brackets&event=${event.id}`}
        backHref={`${base}/results`}
      />
    );
  }

  return (
    <main
      style={{
        background: ink,
        color: bg,
        fontFamily: bodyFontStack,
        ...(isTv
          ? { position: "fixed", inset: 0, overflow: "hidden", display: "flex", flexDirection: "column" }
          : { minHeight: "100vh" }),
      }}
    >
      <EnvBanner />
      {content}
    </main>
  );
}

const STATUS: Record<TvBoard["phase"], string | null> = {
  teams: "Games haven't been drawn yet",
  ready: "Play hasn't started",
  pool_play: null,
  pool_done: "Pool play complete. Playoffs next.",
  playoffs: "Playoffs",
  final: "Final",
};

function Board({
  isTv,
  name,
  tournament,
  board,
  staleSince,
  gamesHref,
  backHref,
}: {
  isTv: boolean;
  name: string;
  tournament: string;
  board: TvBoard;
  staleSince: number | null;
  gamesHref: string;
  backHref: string;
}) {
  const showStandings = board.phase !== "playoffs" && board.medals.length === 0;
  const status = board.bronzePending ? "Bronze game still to play" : STATUS[board.phase];
  return (
    <div
      style={
        isTv
          ? {
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              gap: u(1.4),
              padding: `${u(2.5)} ${u(4.4)}`,
            }
          : { display: "flex", flexDirection: "column", gap: 20, padding: "8px 16px 32px" }
      }
    >
      {!isTv && (
        <Link to={backHref} style={phoneLink}>
          ← Back to live results
        </Link>
      )}
      <header
        style={{
          display: "flex",
          flexDirection: isTv ? "row" : "column",
          justifyContent: "space-between",
          alignItems: isTv ? "flex-end" : "stretch",
          gap: isTv ? u(4) : 10,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: isTv ? u(2.6) : 14, color: creamDeep, lineHeight: 1.2 }}>{tournament}</div>
          <h1
            style={{
              margin: 0,
              fontFamily: headingFontStack,
              fontWeight: 400,
              // A long bracket name steps down a size instead of being cut off.
              fontSize: isTv ? u(name.length > 34 ? 4.4 : 6) : 30,
              lineHeight: 1.12,
              letterSpacing: "0.02em",
            }}
          >
            {name}
          </h1>
        </div>
        <div
          style={{
            flexShrink: 0,
            textAlign: isTv ? "right" : "left",
            fontSize: isTv ? u(3) : 15,
            lineHeight: 1.3,
            fontWeight: 600,
          }}
        >
          {staleSince != null && (
            <div
              role="status"
              style={{
                width: "fit-content",
                marginLeft: isTv ? "auto" : 0,
                background: courtYellow,
                color: ink,
                padding: "0.15em 0.6em",
                borderRadius: 6,
                marginBottom: "0.2em",
              }}
            >
              Not updating. Last update {clock(staleSince)}
            </div>
          )}
          {status && <div>{status}</div>}
          {board.total > 0 && (
            <Link
              to={gamesHref}
              style={{
                color: creamDeep,
                textDecoration: isTv ? "none" : "underline",
                display: "inline-flex",
                alignItems: "center",
                minHeight: isTv ? undefined : 44,
              }}
            >
              {board.played} of {board.total} games played
            </Link>
          )}
        </div>
      </header>

      {!isTv && showStandings && <CourtStrip isTv={false} board={board} />}

      {board.medals.length > 0 ? (
        <Medals isTv={isTv} board={board} />
      ) : board.phase === "playoffs" ? (
        <Playoffs isTv={isTv} board={board} />
      ) : (
        <Standings isTv={isTv} board={board} />
      )}

      {isTv && showStandings && board.phase !== "teams" && <CourtStrip isTv board={board} />}
    </div>
  );
}

// ── Standings ────────────────────────────────────────────────────────

function Standings({ isTv, board }: { isTv: boolean; board: TvBoard }) {
  // Two columns at most keep names readable: two pools side by side (more
  // pools take turns), or one long list split in half.
  type Column = PoolGroup & { startRank: number };
  const columns: Column[] = board.groups.map((g) => ({ ...g, startRank: 1 }));
  if (isTv && columns.length === 1 && columns[0].rows.length > 6) {
    const { pool, rows } = columns[0];
    const half = Math.ceil(rows.length / 2);
    columns.splice(0, 1, { pool, rows: rows.slice(0, half), startRank: 1 }, { pool, rows: rows.slice(half), startRank: half + 1 });
  }
  const pages: Column[][] = [];
  if (isTv) for (let i = 0; i < columns.length; i += 2) pages.push(columns.slice(i, i + 2));
  else pages.push(columns);
  const [tick, setTick] = useState(0);
  const many = pages.length > 1;
  useEffect(() => {
    if (!many) return;
    const t = setInterval(() => setTick((n) => n + 1), POOL_PAGE_MS);
    return () => clearInterval(t);
  }, [many]);
  const page = tick % pages.length;
  const shown = pages[page];
  const ref = useFitText<HTMLDivElement>(isTv, uPx(5.2));

  if (board.groups.every((g) => g.rows.length === 0)) {
    return (
      <div style={{ flex: 1, fontSize: isTv ? u(4) : 16, color: creamDeep }}>No teams in this bracket yet.</div>
    );
  }

  return (
    <>
      <div
        ref={ref}
        style={{
          ...(isTv ? { flex: 1, minHeight: 0, overflow: "hidden" } : { fontSize: 16 }),
          display: "grid",
          gridTemplateColumns: isTv && many ? "repeat(2, minmax(0, 1fr))" : isTv ? `repeat(${shown.length}, minmax(0, 1fr))` : "minmax(0, 1fr)",
          gap: isTv ? u(5) : 24,
          alignContent: "start",
        }}
      >
        {shown.map((g) => (
          <section key={`${g.pool ?? "all"}-${g.startRank}`} data-fit style={{ minWidth: 0 }}>
            {board.multiPool && (
              <h2 style={{ ...groupHead, fontSize: isTv ? "1em" : 20 }}>
                {g.pool == null ? "Not yet pooled" : poolLabel(g.pool)}
              </h2>
            )}
            <StandingsTable
              variant="tv"
              rows={g.rows}
              advancing={board.advancing}
              stackNames={!isTv || shown.length > 1}
              startRank={g.startRank}
              wrapNames={!isTv}
            />
          </section>
        ))}
      </div>
      {!isTv && <PlayoffLegend isTv={false} board={board} />}
      {many && (
        <div style={{ fontSize: u(2.6), lineHeight: 1.3, color: creamDeep, textAlign: "right" }}>
          {shown.map((g) => (g.pool == null ? "Not yet pooled" : poolLabel(g.pool))).join(" and ")}, {page + 1} of{" "}
          {pages.length}
        </div>
      )}
    </>
  );
}

function PlayoffLegend({ isTv, board }: { isTv: boolean; board: TvBoard }) {
  if (!board.advancing) return null;
  return (
    <span style={{ fontSize: isTv ? u(2.6) : 14, lineHeight: 1.3, color: creamDeep }}>
      <span aria-hidden style={{ borderLeft: `0.3em solid ${courtYellow}`, marginRight: "0.5em" }} />
      Yellow bar: in playoff position (top {board.advancingCount}
      {board.multiPool ? " overall" : ""})
    </span>
  );
}

// ── On court now / results ───────────────────────────────────────────

function CourtStrip({ isTv, board }: { isTv: boolean; board: TvBoard }) {
  const live = board.live.length > 0;
  const all = live ? board.live : board.results;
  const games = all.slice(0, 4);
  const ref = useFitText<HTMLDivElement>(isTv, uPx(3.3));
  if (games.length === 0 && !isTv) return null;
  return (
    <section
      aria-label={live ? "On court now" : "Results"}
      style={
        isTv
          ? {
              height: u(15),
              flexShrink: 0,
              display: "flex",
              flexDirection: "column",
              borderTop: "2px solid rgba(250,250,247,0.4)",
              paddingTop: u(1),
            }
          : { borderTop: "1px solid rgba(250,250,247,0.4)", paddingTop: 12 }
      }
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 16 }}>
        <h2 style={{ ...groupHead, fontSize: isTv ? u(2.8) : 18 }}>
          {live ? "On court now" : games.length ? "Results" : "On court now"}
          {live && all.length > games.length ? ` (and ${all.length - games.length} more)` : ""}
        </h2>
        {isTv && <PlayoffLegend isTv board={board} />}
      </div>
      {games.length === 0 ? (
        <div style={{ fontSize: u(3), color: creamDeep }}>Games show here when they go on court.</div>
      ) : (
        <div
          ref={ref}
          style={{
            ...(isTv ? { flex: 1, minHeight: 0, overflow: "hidden" } : { fontSize: 16 }),
            display: "grid",
            gridTemplateColumns: isTv ? "repeat(4, minmax(0, 1fr))" : "minmax(0, 1fr)",
            columnGap: isTv ? u(3) : 0,
            rowGap: 14,
            alignContent: "start",
          }}
        >
          {games.map((g) => (
            <div key={g.id} data-fit style={{ minWidth: 0, lineHeight: 1.2 }}>
              {g.court && <div style={{ fontSize: "max(0.8em, 13px)", color: courtYellow, fontWeight: 700 }}>{g.court}</div>}
              <GameSides game={g} isTv={isTv} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// `stack` puts partners on separate lines, for cards with height to spare.
function GameSides({ game, isTv, stack = false }: { game: TvGame; isTv: boolean; stack?: boolean }) {
  return (
    <>
      {game.sides.map((s, i) => (
        <div
          key={i}
          data-fit
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: stack ? "center" : undefined,
            gap: "0.6em",
            whiteSpace: isTv ? "nowrap" : "normal",
            fontWeight: s.won ? 700 : 500,
            color: s.decided ? bg : creamDeep,
            ...(stack && i === 1
              ? { borderTop: "1px solid rgba(250,250,247,0.22)", marginTop: "0.15em", paddingTop: "0.15em" }
              : null),
          }}
        >
          <span>
            {stack ? s.names.map((n, ni) => <span key={ni} style={{ display: "block" }}>{n}</span>) : s.names.join(" / ")}
            {s.won && !stack && <span aria-label="won"> ✓</span>}
          </span>
          {s.score != null && game.status !== "pending" && (
            <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>
              {s.won && stack && <span aria-label="won">✓ </span>}
              {s.score}
            </span>
          )}
        </div>
      ))}
    </>
  );
}

// ── Playoffs ─────────────────────────────────────────────────────────

function Playoffs({ isTv, board }: { isTv: boolean; board: TvBoard }) {
  const stack = isTv && board.playoffColumns.every((c) => c.games.length <= 2);
  const ref = useFitText<HTMLDivElement>(isTv, uPx(6));
  return (
    <div
      ref={ref}
      style={{
        ...(isTv ? { flex: 1, minHeight: 0, overflow: "hidden" } : { fontSize: 16 }),
        display: "grid",
        gridTemplateColumns: isTv ? `repeat(${board.playoffColumns.length}, minmax(0, 1fr))` : "minmax(0, 1fr)",
        gap: isTv ? u(5) : 24,
        alignContent: "start",
      }}
    >
      {board.playoffColumns.map((c) => (
        <section key={c.title} data-fit style={{ minWidth: 0 }}>
          <h2 style={{ ...groupHead, fontSize: isTv ? "1em" : 20 }}>{c.title}</h2>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "0.5em" }}>
            {c.games.map((g) => (
              <div
                key={g.id}
                data-fit
                style={{
                  border: `2px solid ${g.status === "live" ? courtYellow : "rgba(250,250,247,0.4)"}`,
                  borderRadius: 8,
                  padding: "0.35em 0.5em 0.45em",
                  lineHeight: stack ? 1.12 : 1.3,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "0.6em",
                    fontSize: "max(0.62em, 13px)",
                    fontWeight: 700,
                    color: creamDeep,
                    whiteSpace: "nowrap",
                  }}
                >
                  <span>{g.label}</span>
                  <span style={{ color: g.status === "live" ? courtYellow : creamDeep }}>
                    {g.status === "done"
                      ? "Final"
                      : g.status === "live"
                        ? g.court
                          ? `Now on ${g.court}`
                          : "Playing now"
                        : ""}
                  </span>
                </div>
                <GameSides game={g} isTv={isTv} stack={stack} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Medals({ isTv, board }: { isTv: boolean; board: TvBoard }) {
  const ref = useFitText<HTMLDivElement>(isTv, uPx(6.4));
  return (
    <div
      ref={ref}
      style={
        isTv
          ? { flex: 1, minHeight: 0, overflow: "hidden", display: "grid", alignContent: "center" }
          : { fontSize: 16 }
      }
    >
      <Podium medals={board.medals} variant="tv" />
    </div>
  );
}

// ── Messages + picker ────────────────────────────────────────────────

function Message({
  isTv,
  title,
  children,
  link,
}: {
  isTv: boolean;
  title: string;
  children?: ReactNode;
  link?: { to: string; label: string };
}) {
  return (
    <div
      role="status"
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: isTv ? u(8) : "96px 20px 40px",
        gap: isTv ? u(2) : 12,
      }}
    >
      <h1 style={{ margin: 0, fontFamily: headingFontStack, fontWeight: 400, fontSize: isTv ? u(7) : 30, lineHeight: 1.15 }}>
        {title}
      </h1>
      {children && (
        <p style={{ margin: 0, fontSize: isTv ? u(3.3) : 16, lineHeight: 1.45, color: creamDeep, maxWidth: "48em" }}>
          {children}
        </p>
      )}
      {link && (
        <Link to={link.to} style={{ ...phoneLink, fontSize: isTv ? u(3) : 16 }}>
          {link.label}
        </Link>
      )}
    </div>
  );
}

function Picker({
  isTv,
  title,
  tournament,
  rows,
  back,
}: {
  isTv: boolean;
  title: string;
  tournament: string;
  rows: { id: string; name: string; to: string }[];
  back: string;
}) {
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        padding: isTv ? `${u(4)} ${u(6)}` : "8px 16px 32px",
      }}
    >
      <Link to={back} style={{ ...phoneLink, fontSize: isTv ? u(2.6) : 15 }}>
        ← Back to live results
      </Link>
      <div style={{ fontSize: isTv ? u(2.6) : 14, color: creamDeep, marginTop: 8 }}>{tournament}</div>
      <h1 style={{ margin: "0 0 0.5em", fontFamily: headingFontStack, fontWeight: 400, fontSize: isTv ? u(6) : 30, lineHeight: 1.15 }}>
        {title}
      </h1>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: isTv ? u(1.5) : 10 }}>
        {rows.map((r) => (
          <li key={r.id}>
            <Link
              to={r.to}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 16,
                minHeight: 52,
                padding: isTv ? `${u(1.4)} ${u(2.5)}` : "10px 16px",
                border: "2px solid rgba(250,250,247,0.5)",
                borderRadius: 8,
                color: bg,
                textDecoration: "none",
                fontWeight: 600,
                fontSize: isTv ? u(3.6) : 17,
                overflowWrap: "anywhere",
              }}
            >
              <span>{r.name}</span>
              <span aria-hidden>→</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const groupHead: CSSProperties = {
  margin: "0 0 0.15em",
  fontFamily: headingFontStack,
  fontWeight: 400,
  letterSpacing: "0.03em",
  lineHeight: 1.2,
  color: creamDeep,
};

const phoneLink: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  color: creamDeep,
  fontSize: 15,
  alignSelf: "flex-start",
};
