import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { LoadRetry } from "../../components/LoadRetry";
import { RegistrationStatusReport } from "../../components/RegistrationStatusReport";
import { downloadFile } from "../../lib/downloadFile";
import type { PricingTier } from "../../lib/pricingTiers";
import { SPOT_HOLDING_STATUSES } from "../../lib/registrationStatus";
import { buildStatusSheet, type SheetEvent, type SheetInvite, type StatusSheet } from "../../lib/registrationStatusSheet";
import { fetchAll, reportHeader, TOURNAMENT_WITH_VENUE, type TournamentRow } from "../../lib/reportData";
import { pdfLosesLetters } from "../../lib/pdfSheet";
import { plainReason } from "../../lib/refused";
import { REG_COLUMNS, type WaitlistReg } from "../../lib/waitlist";
import { displayHeading } from "./contactsUi";
import {
  bodyFontStack,
  ctaPrimaryDisabledStyle,
  ctaPrimaryStyle,
  ctaSecondaryStyle,
  ink,
  inkSoft,
  rule,
  statusPanelStyle,
  tapTarget,
} from "../../lib/publicTheme";

// One sheet that answers "how are sign-ups going?", to print or to email as a
// PDF. Anything that fails to load stops the page: a sheet with some of the
// numbers missing looks just like a finished one once it is on paper.

type Loaded = { key: string; tournament: TournamentRow; status: StatusSheet };
type Failed = { key: string; page: string; error: string };

async function load(orgId: string, slug: string): Promise<{ tournament: TournamentRow; status: StatusSheet }> {
  const { data, error } = await supabase
    .from("tournaments")
    .select(TOURNAMENT_WITH_VENUE)
    .eq("organization_id", orgId)
    .eq("slug", slug)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Tournament not found.");
  const tournament = data as unknown as TournamentRow;

  const [events, tiers] = await Promise.all([
    supabase
      .from("events")
      .select("id, name, format, max_teams, schedule_order, event_fee_cents")
      .eq("tournament_id", tournament.id)
      .is("deleted_at", null),
    supabase.from("tournament_pricing_tiers").select("*").eq("tournament_id", tournament.id),
  ]);
  if (events.error) throw new Error(events.error.message);
  if (tiers.error) throw new Error(tiers.error.message);
  const eventRows = (events.data ?? []) as SheetEvent[];
  const ids = eventRows.map((e) => e.id);

  let regs: WaitlistReg[] = [];
  let invites: SheetInvite[] = [];
  if (ids.length > 0) {
    const [r, i] = await Promise.all([
      fetchAll<WaitlistReg>((from, to) =>
        supabase
          .from("event_registrations")
          .select(REG_COLUMNS)
          .in("event_id", ids)
          .in("status", [...SPOT_HOLDING_STATUSES, "waitlisted"])
          .is("deleted_at", null)
          .order("id")
          .range(from, to)
          .then(({ data, error }) => ({ data: data as unknown as WaitlistReg[] | null, error })),
      ),
      fetchAll<SheetInvite>((from, to) =>
        supabase
          .from("partner_invites")
          .select(
            "event_id, inviter_player_id, invitee_player_id, invitee:players!partner_invites_invitee_player_id_fkey(first_name, last_name)",
          )
          .in("event_id", ids)
          .eq("status", "pending")
          .order("id")
          .range(from, to)
          .then(({ data, error }) => ({ data: data as unknown as SheetInvite[] | null, error })),
      ),
    ]);
    const failed = r.error ?? i.error;
    if (failed) throw new Error(failed);
    regs = r.rows;
    invites = i.rows;
  }
  const status = buildStatusSheet({
    tournament,
    tiers: (tiers.data ?? []) as PricingTier[],
    events: eventRows,
    regs,
    invites,
    now: new Date(),
  });
  return { tournament, status };
}

// Phones and tablets that can hand a file to Mail or Messages. A computer
// saves the file instead, ready to attach.
const canShare = (file: File) =>
  window.matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [file] });

export default function RegistrationStatusPage() {
  const { org, role } = useCurrentOrg();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Loaded | Failed | null>(null);
  const [building, setBuilding] = useState(false);
  const [said, setSaid] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [shares] = useState(() => canShare(new File(["%PDF"], "a.pdf", { type: "application/pdf" })));

  const orgId = org?.id;
  const place = `${orgId}/${tournamentSlug}`;
  const key = `${place}/${attempt}`;
  useEffect(() => {
    if (!orgId || !tournamentSlug) return;
    let cancelled = false;
    load(orgId, tournamentSlug).then(
      (r) => !cancelled && setResult({ key, ...r }),
      (e: unknown) => !cancelled && setResult({ key, page: place, error: e instanceof Error ? e.message : "Unknown error" }),
    );
    // Fetched ahead: a phone only opens its share sheet right after a tap.
    void import("../../lib/registrationStatusPdf").catch(() => undefined);
    void import("pdf-lib").catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [orgId, tournamentSlug, place, key]);

  const now = result?.key === key ? result : null;
  const loaded = now && "status" in now ? now : null;
  // Stays up while a retry runs, so the button can say so and keep focus.
  const failed = result && "error" in result && result.page === place ? result : null;
  const header = useMemo(() => (loaded && org ? reportHeader(loaded.tournament, org.name) : null), [loaded, org]);

  if (!org) return null;

  const makePdf = async () => {
    if (!loaded || !header || building) return;
    setBuilding(true);
    setSaid(null);
    try {
      const { renderStatusPdf, statusPdfFilename } = await import("../../lib/registrationStatusPdf");
      const bytes = await renderStatusPdf(header, loaded.status);
      const file = new File([bytes], statusPdfFilename(header, loaded.status.asOf), { type: "application/pdf" });
      if (shares) {
        try {
          await navigator.share({ files: [file], title: `${header.tournamentName}: registration status` });
          return;
        } catch (e) {
          // Closed without choosing: nothing to say. Refused: save it instead.
          if (e instanceof DOMException && e.name === "AbortError") return;
        }
      }
      downloadFile(file.name, file);
      setSaid({ tone: "success", text: "PDF downloaded. Attach it to an email to send it." });
    } catch {
      setSaid({ tone: "danger", text: "Couldn't make the PDF. Try again, or use Print and choose Save as PDF." });
    } finally {
      setBuilding(false);
    }
  };

  const lossy = !!loaded && pdfLosesLetters(JSON.stringify([header, loaded.status]));
  const noEvents = loaded?.status.events.length === 0;
  const ready = !!loaded && !noEvents;
  const primary = shares ? "Share PDF" : "Download PDF";

  return (
    <div style={{ fontFamily: bodyFontStack, color: ink }}>
      <h1 style={displayHeading}>Registration status</h1>
      <p style={{ color: inkSoft, fontSize: 15, margin: "0 0 14px", maxWidth: 620, lineHeight: 1.5 }}>
        How sign-ups are going, to print or email. It names players but leaves out emails, phone numbers and prices.
      </p>

      {failed ? (
        <LoadRetry
          text={`Couldn't load the registrations: ${plainReason(failed.error)}`}
          onRetry={() => setAttempt((n) => n + 1)}
          retrying={!now}
        />
      ) : (
        <>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
            <button
              type="button"
              onClick={makePdf}
              disabled={!ready || building}
              style={{ ...(ready && !building ? ctaPrimaryStyle : ctaPrimaryDisabledStyle), minHeight: 44 }}
            >
              {building ? "Making PDF…" : primary}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!ready}
              style={{ ...ctaSecondaryStyle, minHeight: 44, opacity: ready ? 1 : 0.6 }}
            >
              Print
            </button>
          </div>
          {ready && lossy && (
            <div style={{ ...statusPanelStyle("info"), marginBottom: 12 }}>
              The PDF can't show some of the letters in these names and puts "?" in their place. Print shows them all,
              and its Save as PDF makes a file you can email.
            </div>
          )}
          <div aria-live="polite">
            {said && <div style={{ ...statusPanelStyle(said.tone), marginBottom: 16 }}>{said.text}</div>}
          </div>
          {noEvents ? (
            <div style={statusPanelStyle("info")}>
              There is nothing to print until this tournament has an event.
              {/* Only owners and admins can add one. */}
              {role === "staff" ? (
                " An owner or admin can add one."
              ) : (
                <Link
                  to={`/admin/${org.slug}/tournaments/${loaded.tournament.slug}/events/new`}
                  style={{ ...ctaSecondaryStyle, ...tapTarget, display: "flex", width: "fit-content", marginTop: 10 }}
                >
                  Add an event
                </Link>
              )}
            </div>
          ) : loaded && header ? (
            <RegistrationStatusReport header={header} status={loaded.status} />
          ) : (
            <div role="status" aria-label="Loading registrations" style={blank}>
              {[60, 90, 40, 100, 100, 100].map((w, i) => (
                <div key={i} style={{ width: `${w}%`, height: 20, borderRadius: 6, background: rule }} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const blank: CSSProperties = {
  display: "grid",
  gap: 16,
  maxWidth: 820,
  minHeight: 480,
  alignContent: "start",
  padding: "clamp(18px, 4vw, 36px)",
  border: `1px solid ${rule}`,
  borderRadius: 12,
  background: "#fff",
};
