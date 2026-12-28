import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { SPOT_HOLDING_STATUSES } from "../../lib/registrationStatus";
import { fetchAll, reportHeader, TOURNAMENT_WITH_VENUE, type TournamentRow } from "../../lib/reportData";
import type { EventRegistration, Match, Player } from "../../lib/bracketTeams";
import {
  buildTournamentSummary,
  fmtDay,
  summaryAsText,
  type ReportHeader,
  type SummaryEvent,
  type TournamentSummary,
} from "../../lib/tournamentSummary";
import { TournamentSummaryReport } from "../../components/TournamentSummaryReport";
import { SheetSkeleton } from "../../components/SheetSkeleton";
import { SummaryEmailModal } from "../../components/SummaryEmailModal";
import { LoadRetry } from "../../components/LoadRetry";
import { PdfLettersNotice } from "../../components/PdfLettersNotice";
import { PublicPageLink } from "../../components/PublicPageLink";
import { renderSummaryPdf, summaryPdfFilename } from "../../lib/summaryPdf";
import { loadReason, NOT_FOUND } from "../../lib/refused";
import { downloadFile } from "../../lib/downloadFile";
import { fetchHomeClubPlayerIds } from "../../lib/clubAffiliations";
import { displayHeading, fieldLabel } from "./contactsUi";
import {
  ink,
  inkSoft,
  rule,
  bodyFontStack,
  ctaPrimaryStyle,
  ctaSecondaryStyle,
  inputStyle,
  statusPanelStyle,
} from "../../lib/publicTheme";

// End-of-tournament summary report — the "here's how it went" sheet the
// organizer sends the client: every bracket with its podium, headline
// numbers (players, teams, points, hours of play) and a handful of fun
// facts. Rendered from the tournament's own results; the organizer adds an
// optional note and prints / saves as PDF. Nothing here is persisted.

export default function TournamentSummaryPage() {
  const { org } = useCurrentOrg();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();

  const [tournament, setTournament] = useState<TournamentRow | null>(null);
  const [events, setEvents] = useState<SummaryEvent[]>([]);
  const [regs, setRegs] = useState<EventRegistration[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [homeClubIds, setHomeClubIds] = useState<Set<string>>(() => new Set());
  const [matches, setMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [emailing, setEmailing] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!org || !tournamentSlug) return;
    let cancelled = false;
    (async () => {
      // A failure stays up while a retry runs; LoadRetry shows it is trying.
      setLoading(true);
      const { data: t, error: tErr } = await supabase
        .from("tournaments")
        .select(TOURNAMENT_WITH_VENUE)
        .eq("organization_id", org.id)
        .eq("slug", tournamentSlug)
        .is("deleted_at", null)
        .maybeSingle();
      if (cancelled) return;
      if (tErr) {
        setError(tErr.message);
        setLoading(false);
        return;
      }
      if (!t) {
        setError(NOT_FOUND);
        setLoading(false);
        return;
      }
      const tRow = t as unknown as TournamentRow;

      const { data: evs, error: evErr } = await supabase
        .from("events")
        .select("*")
        .eq("tournament_id", tRow.id)
        .is("deleted_at", null);
      if (cancelled) return;
      if (evErr) {
        setError(evErr.message);
        setLoading(false);
        return;
      }
      const eventRows = (evs ?? []) as SummaryEvent[];
      const eventIds = eventRows.map((e) => e.id);

      let regRows: EventRegistration[] = [];
      let matchRows: Match[] = [];
      if (eventIds.length > 0) {
        const [r, m] = await Promise.all([
          fetchAll<EventRegistration>((from, to) =>
            supabase
              .from("event_registrations")
              .select("*")
              .in("event_id", eventIds)
              .in("status", SPOT_HOLDING_STATUSES)
              .is("deleted_at", null)
              .order("id")
              .range(from, to),
          ),
          fetchAll<Match>((from, to) =>
            supabase
              .from("matches")
              .select("*")
              .in("event_id", eventIds)
              .order("id")
              .range(from, to),
          ),
        ]);
        if (cancelled) return;
        const firstErr = r.error ?? m.error;
        if (firstErr) {
          setError(firstErr);
          setLoading(false);
          return;
        }
        regRows = r.rows;
        matchRows = m.rows;
      }

      let playerRows: Player[] = [];
      const playerIds = Array.from(new Set(regRows.map((r) => r.player_id)));
      if (playerIds.length > 0) {
        const p = await fetchAll<Player>((from, to) =>
          supabase.from("players").select("*").in("id", playerIds).order("id").range(from, to),
        );
        if (cancelled) return;
        if (p.error) {
          setError(p.error);
          setLoading(false);
          return;
        }
        playerRows = p.rows;
      }

      // Home-club members get a ⭐. Not fatal: without it the report just
      // shows no stars (e.g. before the affiliations table exists).
      let clubIds = new Set<string>();
      if (playerIds.length > 0) {
        const club = await fetchHomeClubPlayerIds(org.id, playerIds);
        if (cancelled) return;
        if (club.error) console.warn("home-club affiliations unavailable", club.error.message);
        else clubIds = club.ids;
      }

      setError(null);
      setTournament(tRow);
      setEvents(eventRows);
      setRegs(regRows);
      setPlayers(playerRows);
      setHomeClubIds(clubIds);
      setMatches(matchRows);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [org, tournamentSlug, attempt]);

  useEffect(() => {
    if (error) console.error("summary load", error);
  }, [error]);

  const summary = useMemo<TournamentSummary | null>(
    () =>
      tournament
        ? buildTournamentSummary({
            events,
            regs,
            players,
            matches,
            window: { startsAt: tournament.starts_at, endsAt: tournament.ends_at },
            homeClub: org ? { name: org.name, playerIds: homeClubIds } : undefined,
          })
        : null,
    [tournament, events, regs, players, matches, org, homeClubIds],
  );

  const header = useMemo<ReportHeader | null>(() => {
    return tournament && org ? reportHeader(tournament, org.name) : null;
  }, [tournament, org]);

  // The note sits under the buttons, often below the first screenful.
  const goToNote = () => {
    const field = document.getElementById("summary-note");
    field?.scrollIntoView({ block: "center" });
    field?.focus({ preventScroll: true });
  };

  const copyText = async () => {
    if (!summary || !header) return;
    const text = summaryAsText(header, summary, note);
    setFailure(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copied — paste it into your email.");
      window.setTimeout(() => setCopied(null), 4000);
    } catch {
      setFailure("Your browser didn't allow copying. Use Download PDF instead.");
    }
  };

  // Same PDF the email attaches — so what the organizer downloads is exactly
  // what attendees receive.
  const downloadPdf = async () => {
    if (!summary || !header || downloading) return;
    setDownloading(true);
    setFailure(null);
    try {
      const bytes = await renderSummaryPdf({ header, summary, note });
      downloadFile(summaryPdfFilename(header), new Blob([bytes], { type: "application/pdf" }));
    } catch {
      setFailure("Couldn't make the PDF. Try again, or use Print and choose Save as PDF.");
    } finally {
      setDownloading(false);
    }
  };

  if (!org) return null;

  if (error) {
    return (
      <div style={{ fontFamily: bodyFontStack, color: ink }}>
        <h1 style={displayHeading}>Summary report</h1>
        <LoadRetry
          text={`Couldn't load the results. ${loadReason(error)}`}
          onRetry={() => setAttempt((n) => n + 1)}
          retrying={loading}
        />
      </div>
    );
  }
  if (loading || !tournament || !summary || !header) {
    return (
      <div style={{ fontFamily: bodyFontStack, color: ink }}>
        <h1 style={displayHeading}>Summary report</h1>
        <SheetSkeleton label="Building the summary" />
      </div>
    );
  }

  const base = `/admin/${org.slug}/tournaments/${tournament.slug}`;
  const unscored = summary.headline.matchesTotal - summary.headline.matchesPlayed;
  const undecided = summary.events.filter((e) => e.podium.length === 0 && e.matchesTotal > 0);

  return (
    <div style={{ fontFamily: bodyFontStack, color: ink }}>
      <div className="no-print">
        <h1 style={displayHeading}>Summary report</h1>
        <p style={{ color: inkSoft, fontSize: 15, margin: "0 0 18px", maxWidth: 620, lineHeight: 1.55 }}>
          The end-of-tournament wrap-up for your client: every bracket and its
          winners, the headline numbers, and the fun facts.{" "}
          <button type="button" onClick={goToNote} style={noteLink}>Add a note</button>{" "}
          if you like, then email it to every attendee, download the PDF, print
          it or copy it as text.
        </p>

        {(unscored > 0 || undecided.length > 0) && (
          <div style={{ ...statusPanelStyle("warn"), marginBottom: 16, fontSize: 13 }} role="status">
            <strong>This report isn't final yet.</strong>{" "}
            {unscored > 0 && (
              <>
                {unscored} {unscored === 1 ? "match has" : "matches have"} no score recorded.{" "}
              </>
            )}
            {undecided.length > 0 && (
              <>
                {undecided.length === 1 ? "One bracket has" : `${undecided.length} brackets have`} no podium yet:{" "}
                {undecided.map((e) => e.name).join(", ")}.
              </>
            )}{" "}
            Finish scoring in the{" "}
            <Link to={`${base}/courts`} style={{ color: "inherit" }}>court manager</Link>{" "}
            and this page updates on reload.
          </div>
        )}

        {failure && (
          <div style={{ ...statusPanelStyle("danger"), marginBottom: 12 }} role="alert">{failure}</div>
        )}
        <div style={actionRow}>
          <button type="button" onClick={() => setEmailing(true)} style={ctaPrimaryStyle}>
            Email to attendees
          </button>
          <button
            type="button"
            onClick={downloadPdf}
            disabled={downloading}
            style={{ ...ctaSecondaryStyle, opacity: downloading ? 0.6 : 1 }}
          >
            {downloading ? "Building PDF…" : "Download PDF"}
          </button>
          <button type="button" onClick={() => window.print()} style={ctaSecondaryStyle}>
            Print
          </button>
          <button type="button" onClick={copyText} style={ctaSecondaryStyle}>
            Copy as text
          </button>
          {tournament.status === "completed" && (
            <PublicPageLink
              path={`/t/${org.slug}/${tournament.slug}/recap`}
              label="Recap page ↗"
              copyLabel="Copy recap link"
              tall
            />
          )}
          <span style={{ fontSize: 12.5, color: inkSoft }}>
            {copied ?? "Attendees get the same PDF as the download, attached to a short email."}
          </span>
        </div>
        <PdfLettersNotice content={[header, summary, note]}>
          Print shows them all, and its Save as PDF makes a file you can email.
        </PdfLettersNotice>

        {summary.lateScores > 0 && (
          <div style={{ ...statusPanelStyle("info"), marginBottom: 16, fontSize: 13 }} role="status">
            {summary.lateScores === 1 ? "One score was" : `${summary.lateScores} scores were`} recorded on{" "}
            {summary.lateDays.map(fmtDay).join(", ")}, outside the tournament dates
            {summary.playWindow && (
              <> ({fmtDay(summary.playWindow.startDay)}
                {summary.playWindow.endDay !== summary.playWindow.startDay && <> – {fmtDay(summary.playWindow.endDay)}</>})</>
            )}
            . {summary.lateScores === 1 ? "It counts" : "They count"} toward matches, points and podiums but not
            toward days or hours of play. If play really ran on{" "}
            {summary.lateDays.length === 1 ? "that day" : "those days"}, fix the dates under{" "}
            <Link to={`${base}/wizard`} style={{ color: "inherit" }}>Edit</Link> and this page updates on reload.
          </div>
        )}

        <div style={{ ...panelWrap, marginBottom: 16 }}>
          <label style={fieldLabel} htmlFor="summary-note">A note to the client (optional)</label>
          <textarea
            id="summary-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="Thanks for hosting us — what a weekend. A few numbers and every podium are below…"
            style={{ ...inputStyle, resize: "vertical", lineHeight: 1.5 }}
          />
          <p style={{ fontSize: 12, color: inkSoft, margin: "6px 0 0", lineHeight: 1.5 }}>
            Prints at the top of the report. It lives only on this page — it isn't saved.
          </p>
        </div>
      </div>

      <TournamentSummaryReport header={header} summary={summary} note={note} />

      {emailing && (
        <SummaryEmailModal
          tournamentId={tournament.id}
          header={header}
          summary={summary}
          note={note}
          onClose={() => setEmailing(false)}
        />
      )}

    </div>
  );
}

// Reads as part of the sentence. The padding makes it thumb-sized and the
// margin gives that height back, so the lines don't spread.
const noteLink: CSSProperties = {
  display: "inline-block",
  font: "inherit",
  fontWeight: 700,
  color: ink,
  background: "none",
  border: "none",
  textDecoration: "underline",
  textUnderlineOffset: 3,
  cursor: "pointer",
  padding: "11px 4px",
  margin: "-11px -4px",
};

const panelWrap: CSSProperties = {
  border: `1px solid ${rule}`,
  borderRadius: 12,
  padding: 20,
  background: "#fff",
};

const actionRow: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 12,
  flexWrap: "wrap",
  marginBottom: 20,
};
