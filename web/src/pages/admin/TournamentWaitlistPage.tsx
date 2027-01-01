import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { useReturnPlace } from "../../hooks/useReturnPlace";
import {
  loadWaitlists,
  type PendingInviteNames,
  type WaitlistEvent,
  type WaitlistReg,
} from "../../lib/waitlist";
import { LoadRetry } from "../../components/LoadRetry";
import { OffScreenNotice } from "../../components/OffScreenNotice";
import { EventQueue } from "./EventQueue";
import { displayHeading } from "./contactsUi";
import {
  ink,
  inkSoft,
  inkMuted,
  cream,
  rule,
  bodyFontStack,
  inputStyle,
  statusPanelStyle,
} from "../../lib/publicTheme";

// Waitlist view for ONE tournament: every event's queue in order, with
// capacity, contact details, and everything an organizer does with it — add
// someone who asked, reorder the line, edit a waiting registration (change
// player, partner, or move to another event's waitlist — the shared
// RegistrationEditorModal), offer an open spot (emails the player via
// offer-waitlist-spot), and remove someone. Once offered they hold a spot, so
// they leave this page for the event's Teams tab.
// A waiting doubles pair is ONE entry that moves together.

type Tournament = { id: string; name: string; slug: string };

export default function TournamentWaitlistPage() {
  const { org } = useCurrentOrg();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();

  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [events, setEvents] = useState<WaitlistEvent[]>([]);
  const [regs, setRegs] = useState<WaitlistReg[]>([]);
  // Who each registrant invited, by "eventId|playerId"; null when the lookup failed.
  const [pendingInvites, setPendingInvites] = useState<PendingInviteNames | null>(null);
  const [full, setFull] = useState<Map<string, boolean | null>>(new Map());
  const [loading, setLoading] = useState(true);
  useReturnPlace(!loading);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: string; text: string; warn: boolean } | null>(null);
  // The pressed row can be far down the page, and an offered player leaves it.
  const noticeRef = useRef<HTMLDivElement | null>(null);
  const noticeEl = useCallback(() => noticeRef.current, []);
  const [filter, setFilter] = useState("");
  // Bump to refetch after an add / offer / remove (same pattern as Attendees).
  const [reloadKey, setReloadKey] = useState(0);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!org || !tournamentSlug) return;
    let cancelled = false;
    (async () => {
      const { data: t, error: tErr } = await supabase
        .from("tournaments")
        .select("id, name, slug")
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
        setError("Tournament not found.");
        setLoading(false);
        return;
      }
      const evRes = await supabase
        .from("events")
        .select("id, name, format, max_teams")
        .eq("tournament_id", t.id)
        .is("deleted_at", null)
        .order("name");
      if (cancelled) return;
      if (evRes.error) {
        setError(evRes.error.message);
        setLoading(false);
        return;
      }
      let waitlists;
      try {
        waitlists = await loadWaitlists(evRes.data.map((e) => e.id));
      } catch (e) {
        if (cancelled) return;
        setError((e as { message?: string })?.message ?? "Could not load the waitlist.");
        setLoading(false);
        return;
      }
      if (cancelled) return;
      setFull(waitlists.full);
      setPendingInvites(waitlists.pendingInvites);
      setRetrying(false);
      setTournament(t);
      setEvents(evRes.data);
      setRegs(waitlists.regs);
      setError(null);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [org, tournamentSlug, reloadKey]);

  const regsByEvent = useMemo(() => {
    const m = new Map<string, WaitlistReg[]>();
    for (const r of regs) {
      const list = m.get(r.event_id) ?? [];
      list.push(r);
      m.set(r.event_id, list);
    }
    return m;
  }, [regs]);

  const totalWaiting = useMemo(
    () =>
      new Set(
        regs.filter((r) => r.status === "waitlisted").map((r) => r.player_id),
      ).size,
    [regs],
  );

  if (!org) return null;
  if (error) {
    return (
      <div style={{ fontFamily: bodyFontStack, color: ink }}>
        <div style={statusPanelStyle("danger")} role="alert">
          {error}
        </div>
      </div>
    );
  }
  if (loading || !tournament)
    return <div style={{ color: inkMuted }}>Loading…</div>;

  const q = filter.trim().toLowerCase();

  return (
    <div style={{ fontFamily: bodyFontStack, color: ink }}>
      <h1 style={displayHeading}>Waitlist</h1>
      <p
        style={{
          color: inkSoft,
          fontSize: 15,
          margin: "0 0 18px",
          maxWidth: 620,
          lineHeight: 1.55,
        }}
      >
        <strong>{totalWaiting}</strong> player{totalWaiting === 1 ? "" : "s"}{" "}
        waiting across {events.length} event{events.length === 1 ? "" : "s"}.
        Offer a spot, edit, reorder or remove anyone in line, or resend a
        partner invite that hasn't been answered. An offered player gets an
        email with a link to pay, and moves to the event's Teams tab, where you
        can resend the offer, or take it back until games are made.
      </p>

      {notice && (
        <div
          ref={noticeRef}
          style={{ ...statusPanelStyle(notice.warn ? "warn" : "success"), marginBottom: 16 }}
          role="status"
        >
          {notice.text}
          <OffScreenNotice key={notice.id} message={notice.text} element={noticeEl} failed={notice.warn} />
        </div>
      )}

      <input
        type="search"
        placeholder="Search name, email, phone…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        style={{ ...inputStyle, maxWidth: 320, marginBottom: 20 }}
        aria-label="Search the waitlist"
      />

      {events.length === 0 && (
        <div
          style={{
            border: `1px dashed ${rule}`,
            borderRadius: 10,
            padding: 28,
            textAlign: "center",
            color: inkMuted,
            background: cream,
          }}
        >
          This tournament has no events yet.
        </div>
      )}

      {pendingInvites === null && events.some((ev) => ev.format === "doubles") && (
        <LoadRetry
          text="Couldn't load partner invites."
          retrying={retrying}
          onRetry={() => {
            setRetrying(true);
            setReloadKey((k) => k + 1);
          }}
        />
      )}

      {events.map((ev) => (
        <EventQueue
          key={ev.id}
          event={ev}
          regs={regsByEvent.get(ev.id) ?? []}
          pendingInvites={pendingInvites}
          full={full.get(ev.id) ?? null}
          tournamentName={tournament.name}
          orgId={org.id}
          filter={q}
          teamsHref={`/admin/${org.slug}/tournaments/${tournament.slug}/events/${ev.id}?tab=teams`}
          onStale={() => setReloadKey((k) => k + 1)}
          onChanged={(msg, warn) => {
            setNotice({ id: crypto.randomUUID(), text: msg, warn });
            setReloadKey((k) => k + 1);
          }}
        />
      ))}
    </div>
  );
}
