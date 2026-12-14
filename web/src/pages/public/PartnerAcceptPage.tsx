import {
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { useAuth } from "../../auth/AuthProvider";
import { ConfirmModal } from "../../components/ConfirmModal";
import { usePendingPayments } from "../../components/PendingPaymentsContext";
import { usePartnerInvites } from "../../components/PartnerInvitesContext";
import {
  contentColStyle,
  courtBlue,
  courtRed,
  cream,
  ctaPrimaryStyle,
  ctaPrimaryDisabledStyle,
  ctaSecondaryStyle,
  displayFontStack,
  headingFontStack,
  ink,
  inkSoft,
  pageH1Style,
  pageWrapStyle,
  rule,
  ruleSoft,
  statusPanelStyle,
} from "../../lib/publicTheme";
import { fetchDependents, playerName, type Dependent } from "../../lib/guardians";
import type { Database } from "../../types/supabase";

type PartnerInviteStatus =
  Database["public"]["Enums"]["partner_invite_status"];
type Player = Database["public"]["Tables"]["players"]["Row"];

// Shape returned by the get_invite_context RPC. Anon-readable —
// enough context to render the pre-auth "you've been invited" page
// without exposing the full invite row to the public.
type InviteContext = {
  invite_id: string;
  invite_status: PartnerInviteStatus;
  invitee_email: string | null;
  inviter_first_name: string;
  inviter_last_name: string;
  // Inviter contact info — exposed so the invitee can verify
  // they actually know the person who picked them before
  // accepting. Names alone collide in busy tournaments.
  inviter_email: string | null;
  inviter_phone: string | null;
  // The inviter's live registration status for this event (null if they no
  // longer hold one). Drives where the invitee lands on accept: a free
  // 'waitlisted' inviter gets a free 'waitlisted' partner, not a paid spot.
  inviter_reg_status: Database["public"]["Enums"]["registration_status"] | null;
  event_id: string;
  event_name: string;
  event_format: Database["public"]["Enums"]["event_format"];
  event_fee_cents: number;
  tournament_id: string;
  tournament_name: string;
  tournament_slug: string;
  org_slug: string;
};

// Partner accept page at /t/:orgSlug/:tournamentSlug/invites/:token.
//
// Reached two ways:
//   * From the invite email — the most common path. Bob clicks the
//     link, lands here. May be signed in already (if he previously
//     registered for something) or may need to sign up.
//   * Manually pasted by the inviter ("Alice copied the link from
//     the done screen and texted it to Bob").
//
// The page handles every state internally rather than wrapping in
// RequireAuth / RequireProfile, because the pre-auth view still
// needs to render the "you've been invited" context banner so Bob
// understands why he's being asked to sign in.
//
// State machine:
//
//   loading              — fetching the invite context.
//   context-error        — token not found / DB error. Dead-end.
//   already-responded    — invite.status is accepted / declined /
//                          expired / cancelled. Shows the state and
//                          links back to the tournament.
//   unauth               — user not signed in. Context banner + "Sign
//                          in to accept" button.
//   need-profile         — user signed in but no profile yet. Hard
//                          redirect to /profile?return=current.
//   ready                — user signed in + profile complete. Accept
//                          / Decline buttons.
//   accepting / declining — in-flight.
//   accepted / declined  — confirmation screens.
//
// On accept: insert the invitee's event_registration if it doesn't
// already exist, then call accept_partner_invite which links both
// registrations atomically.
export default function PartnerAcceptPage() {
  const { user, loading: authLoading } = useAuth();
  const { refresh: refreshPending } = usePendingPayments();
  const { refresh: refreshInvites } = usePartnerInvites();
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const [context, setContext] = useState<InviteContext | null>(null);
  // The signed-in player's row, remembered WITH the auth user it was loaded
  // for. `meChecked` is derived from that pairing rather than kept as a flag:
  // the old flag was set true while auth was still restoring the session, so
  // on a cold load of the emailed link a signed-in player was briefly treated
  // as "signed in, no profile" and bounced to /profile instead of seeing the
  // invite (#1258).
  const [meState, setMeState] = useState<{
    userId: string;
    player: Player | null;
  } | null>(null);
  const me = user && meState?.userId === user.id ? meState.player : null;
  const meChecked = !authLoading && (!user || meState?.userId === user.id);
  const [loading, setLoading] = useState(true);
  // Two kinds of error, kept apart: a LOAD error (bad link, DB down) is a
  // dead end and replaces the page; an ACTION error (Accept/Decline refused,
  // e.g. "Not eligible") shows inline so the "Who is accepting?" choice stays
  // on screen. One shared state used to turn every refused Accept into
  // "Invite unavailable" — a parent who tapped Accept as themselves on a
  // kids' event could never get back to pick their child.
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Set to the player refused as "Not eligible" on an invite addressed to the
  // parent's OWN entry. Retrying can only fail the same way, so while that
  // player is the one accepting, Accept is hidden and contacting the inviter
  // becomes the one primary action.
  const [ownEntryIneligibleId, setOwnEntryIneligibleId] = useState<string | null>(null);
  const [phase, setPhase] = useState<
    "ready" | "accepting" | "declining" | "accepted" | "declined"
  >("ready");
  const [showDeclineModal, setShowDeclineModal] = useState(false);
  // A parent may accept for a child (#1258): children have no login, so a
  // child's invite can only ever be completed by their guardian.
  const [dependents, setDependents] = useState<Dependent[]>([]);
  // The player being paired — the signed-in player, or one of their children.
  // null until the player row has loaded; then defaults to whoever the invite
  // is addressed to when that is readable, else the signed-in player.
  const [acceptForId, setAcceptForId] = useState<string | null>(null);
  // Set to the player id the server refused ("not the invitee"). The refusal
  // panel shows — and Accept/Decline hide — while that player is still the one
  // selected; picking someone else clears it.
  const [refusedForId, setRefusedForId] = useState<string | null>(null);
  // True when the invite is readable and addressed to me or one of my
  // children — then there is nothing to choose.
  const [addresseeKnown, setAddresseeKnown] = useState(false);
  const [declineRefused, setDeclineRefused] = useState(false);
  const [canDecline, setCanDecline] = useState(true);

  // ─── Load invite context (anon-callable RPC) ──────────────────────
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      const { data, error: rpcErr } = await supabase.rpc(
        "get_invite_context",
        { p_token: token },
      );
      if (cancelled) return;
      if (rpcErr) {
        setError(rpcErr.message);
        setLoading(false);
        return;
      }
      const rows = (data ?? []) as InviteContext[];
      if (rows.length === 0) {
        setError(
          "This invite link doesn't match any invite. It may have been revoked, or the URL is mistyped.",
        );
        setLoading(false);
        return;
      }
      setContext(rows[0]);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  // ─── Resolve the auth user's player row (post-signin only) ────────
  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("players")
        .select("*")
        .eq("auth_user_id", user.id)
        .is("deleted_at", null)
        .maybeSingle();
      if (cancelled) return;
      setMeState({ userId: user.id, player: data ?? null });
    })();
    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  // ─── Who can this player accept for, and who is the invite for? ───
  useEffect(() => {
    if (!me || !context) return;
    let cancelled = false;
    (async () => {
      const { dependents: deps } = await fetchDependents(me.id);
      // RLS lets the invitee — or the invitee's guardian — read the invite, so
      // when this comes back we know exactly who it is addressed to. When it
      // doesn't (the invite went to some other record), fall back to "me".
      const { data: invite, error: inviteErr } = await supabase
        .from("partner_invites")
        .select("invitee_player_id")
        .eq("id", context.invite_id)
        .maybeSingle();
      if (cancelled) return;
      // Can this account decline? The server allows it for the invited player
      // (by id) or when the invite's email is this sign-in email — the link
      // alone does not count. Decide it now so Decline is never offered only
      // to be refused after the confirm sheet promised the inviter would be
      // told. If the lookup itself failed we don't know, so leave Decline on.
      const emailMatches =
        !!context.invitee_email &&
        !!user?.email &&
        context.invitee_email.toLowerCase() === user.email.toLowerCase();
      setCanDecline(
        !!inviteErr || invite?.invitee_player_id === me.id || emailMatches,
      );
      setDependents(deps);
      const addressedTo = invite?.invitee_player_id ?? null;
      const mine = [me.id, ...deps.map((d) => d.player.id)];
      const known = addressedTo !== null && mine.includes(addressedTo);
      setAddresseeKnown(known);
      setAcceptForId(known ? addressedTo : me.id);
    })();
    return () => {
      cancelled = true;
    };
  }, [me, context, user]);

  // Stay on "Loading…" until we know who the invite is for. Showing the page
  // earlier let a parent tap Accept as themselves on a child's invite, and
  // made the buttons jump when the answer arrived.
  const whoPending =
    !!me && !!context && context.invite_status === "pending" && acceptForId === null;
  if (loading || authLoading || !meChecked || whoPending) {
    return (
      <Shell>
        <p style={{ color: inkSoft, fontSize: 14, margin: 0 }}>Loading…</p>
      </Shell>
    );
  }

  if (error || !context) {
    return (
      <Shell>
        <h1 style={pageH1Style}>Invite unavailable</h1>
        <p style={{ color: inkSoft, fontSize: 14, margin: 0 }}>
          {error ?? "Unknown error."}
        </p>
        {context && <BackToTournament context={context} />}
      </Shell>
    );
  }

  // Invite already responded to — short-circuit with an explanation.
  if (context.invite_status !== "pending") {
    return (
      <Shell>
        <InviteContextHeader context={context} />
        <div
          style={{
            ...statusPanelStyle("info"),
            marginTop: 16,
          }}
        >
          <strong>This invite was already {context.invite_status}.</strong>
          {context.invite_status === "accepted" && (
            <p style={{ margin: "6px 0 0", fontSize: 13 }}>
              You're already locked in as a partner. See you on the courts!
            </p>
          )}
        </div>
        <BackToTournament context={context} />
      </Shell>
    );
  }

  // Pre-auth: show the context banner + a "Sign in" button that
  // round-trips through /login back to this same URL.
  if (!user) {
    return (
      <Shell>
        <InviteContextHeader context={context} highlight />
        <div
          style={{
            ...statusPanelStyle("info"),
            marginTop: 16,
          }}
        >
          <strong>Sign in to confirm you'll play with them.</strong>
          {context.invitee_email && (
            <p style={{ margin: "6px 0 0", fontSize: 13 }}>
              Use the email we sent this invite to:{" "}
              <strong>{context.invitee_email}</strong>
            </p>
          )}
        </div>
        <button
          onClick={() =>
            navigate("/login", { state: { from: location } })
          }
          style={{
            ...primaryBtnLarge,
            marginTop: 20,
            width: "100%",
            textAlign: "center",
          }}
        >
          Sign in to accept →
        </button>
      </Shell>
    );
  }

  // Auth'd but no profile yet — bounce to /profile with this page
  // as the return.
  const hasCompleteProfile = !!(me && me.first_name && me.last_name);
  if (!hasCompleteProfile) {
    const returnTo = location.pathname + location.search;
    return (
      <Navigate
        to={`/profile?return=${encodeURIComponent(returnTo)}`}
        replace
      />
    );
  }

  // ─── Accept / decline ─────────────────────────────────────────────
  // The child being accepted for, when the parent picked one (null = myself).
  const actingChild =
    dependents.find((d) => d.player.id === acceptForId)?.player ?? null;
  const isRefused = refusedForId !== null && refusedForId === (acceptForId ?? me.id);
  const isOwnEntryIneligible =
    ownEntryIneligibleId !== null && ownEntryIneligibleId === (acceptForId ?? me.id);
  // What the inviter will actually SEE on the right entry in their partner
  // list, so the advice can be followed: the mark, plus the email stored on
  // the player (which is what the list shows — not the sign-in email).
  const refusedHint = `Your entry says "Has an account"${
    me.email || user?.email ? ` and shows ${me.email || user?.email}` : ""
  }.`;

  const onAccept = async () => {
    if (!me) return;
    const actorId = acceptForId ?? me.id;
    setActionError(null);
    setPhase("accepting");

    // One call. accept_partner_invite authorizes FIRST and then creates the
    // accepting player's registration itself, in the same transaction — so a
    // refusal leaves nothing behind (this page used to insert a registration
    // and then call the function, which stranded a row on every refusal).
    //   * p_token      — the link the invitee was emailed. Lets the person
    //                    holding it accept when the inviter picked a record
    //                    with no login (e.g. an imported duplicate).
    //   * p_for_player — set when a parent accepts for a child.
    // Where the new registration lands (free waitlist beside a waitlisted
    // inviter, otherwise awaiting payment) is decided server-side too.
    const { error: rpcErr } = await supabase.rpc("accept_partner_invite", {
      p_invite_id: context.invite_id,
      p_token: token,
      ...(actorId !== me.id ? { p_for_player: actorId } : {}),
    });
    if (rpcErr) {
      if (rpcErr.message?.includes("caller is not the invitee")) {
        setRefusedForId(actorId);
      } else if (terminalMessage(rpcErr.message)) {
        // The invite can no longer be accepted by anyone here: end state.
        setError(terminalMessage(rpcErr.message));
      } else {
        if (rpcErr.message.startsWith("Not eligible") && addresseeKnown && actorId === me.id) {
          setOwnEntryIneligibleId(actorId);
        }
        setActionError(rpcErr.message);
      }
      setPhase("ready");
      return;
    }

    setPhase("accepted");
    // Refresh the global bars so they're up to date when the user navigates
    // back to the tournament page without a hard reload: the pending-payments
    // bar AND the partner-invites banner (this invite is no longer pending).
    void refreshPending();
    void refreshInvites();
  };

  const onDecline = async () => {
    setActionError(null);
    setPhase("declining");
    const { error: rpcErr } = await supabase.rpc(
      "decline_partner_invite",
      { p_invite_id: context.invite_id },
    );
    if (rpcErr) {
      if (rpcErr.message.includes("caller is not the invitee")) {
        // Decline is stricter than accept on the server (id or email only —
        // the link doesn't count), so a refused decline says nothing about
        // whether this player can still ACCEPT. Give it its own message and
        // leave Accept where it is.
        setDeclineRefused(true);
      } else if (terminalMessage(rpcErr.message)) {
        setError(terminalMessage(rpcErr.message));
      } else {
        setActionError(rpcErr.message);
      }
      setPhase("ready");
      setShowDeclineModal(false);
      return;
    }
    setPhase("declined");
    // Drop the now-declined invite from the global banner so it doesn't
    // linger when the user navigates back without a hard reload.
    void refreshInvites();
  };

  if (phase === "accepted") {
    return (
      <Shell>
        <div style={successStyle}>
          <h1
            style={{
              ...pageH1Style,
              margin: "0 0 6px",
              fontSize: "clamp(22px, 3.4vw, 28px)",
              color: "inherit",
            }}
          >
            Partner confirmed!
          </h1>
          <p style={{ margin: 0, fontSize: 14 }}>
            {actingChild ? `${actingChild.first_name} is` : "You're"} paired with{" "}
            <strong>
              {context.inviter_first_name} {context.inviter_last_name}
            </strong>{" "}
            for <strong>{context.event_name}</strong>.{" "}
            {context.inviter_reg_status === "waitlisted"
              ? `${actingChild ? "They're" : "You're"} on the waitlist together — nothing to pay until a spot opens.`
              : `Complete checkout to lock in ${actingChild ? "their" : "your"} spot.`}
          </p>
        </div>
        <div style={whatsNextCard}>
          <h3
            style={{
              margin: "0 0 10px",
              fontFamily: headingFontStack,
              fontSize: 13,
              textTransform: "uppercase",
              letterSpacing: "0.08em",
            }}
          >
            What's next
          </h3>
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              fontSize: 13,
              color: inkSoft,
              lineHeight: 1.7,
            }}
          >
            {context.inviter_reg_status === "waitlisted" ? (
              <li>
                <strong>Watch for a spot to open</strong> — when your team is
                promoted off the waitlist you'll both be asked to pay to claim
                it.
              </li>
            ) : (
              <li>
                <strong>Complete checkout</strong> to pay and confirm your
                registration — the banner at the bottom of the tournament page
                will guide you.
              </li>
            )}
            <li>Schedule will be posted closer to the event.</li>
            <li>
              You can register for more events in{" "}
              <strong>{context.tournament_name}</strong> from the
              tournament page.
            </li>
          </ul>
        </div>
        <BackToTournament context={context} />
      </Shell>
    );
  }

  if (phase === "declined") {
    return (
      <Shell>
        <div style={statusPanelStyle("info")}>
          <strong>Declined.</strong>
          <p style={{ margin: "6px 0 0", fontSize: 13 }}>
            We let {context.inviter_first_name} know. They'll need to find
            another partner or play solo if the event allows.
          </p>
        </div>
        <BackToTournament context={context} />
      </Shell>
    );
  }

  // ─── Ready: accept / decline buttons ──────────────────────────────
  const inviterFull = `${context.inviter_first_name} ${context.inviter_last_name}`;
  const isBusy = phase === "accepting" || phase === "declining";
  return (
    <Shell>
      <h1 style={pageH1Style}>
        Join {context.inviter_first_name}'s team?
      </h1>

      <div style={contextCard}>
        <div style={metaGrid}>
          <Meta label="Tournament" value={context.tournament_name} bold large />
          <Meta label="Event" value={context.event_name} />
          {context.event_fee_cents > 0 && (
            <Meta
              label="Entry fee"
              value={`$${(context.event_fee_cents / 100).toFixed(2)}`}
            />
          )}
        </div>
        <div style={{ height: 1, background: ruleSoft, margin: "16px 0" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Avatar
            first={context.inviter_first_name}
            last={context.inviter_last_name}
          />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: 14, color: ink }}>
              {inviterFull}
            </div>
            <div style={{ fontSize: 12, color: inkSoft }}>
              invited {actingChild ? actingChild.first_name : "you"} to be their
              partner
            </div>
            {/* Contact info — surfaced so the invitee can verify it's
                someone they actually know before committing. Hidden
                gracefully when the inviter hasn't put any contact on
                file (uncommon but possible for admin-pre-created
                players). */}
            {(context.inviter_email || context.inviter_phone) && (
              <div
                style={{
                  marginTop: 6,
                  display: "flex",
                  gap: 12,
                  fontSize: 12,
                  color: inkSoft,
                  flexWrap: "wrap",
                }}
              >
                {context.inviter_email && (
                  <a
                    href={`mailto:${context.inviter_email}`}
                    style={contactLinkStyle}
                  >
                    ✉ {context.inviter_email}
                  </a>
                )}
                {context.inviter_phone && (
                  <a
                    href={`tel:${context.inviter_phone}`}
                    style={contactLinkStyle}
                  >
                    ☎ {context.inviter_phone}
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* When we can read who the invite is addressed to, say so — there is
          nothing to choose. The chooser is only for the case where the invite
          went to some other entry (a duplicate) and a parent has to tell us
          whether it was meant for them or for a child. */}
      {addresseeKnown && actingChild && (
        <p style={{ margin: "16px 0 0", fontSize: 14, color: ink, lineHeight: 1.5 }}>
          You're accepting for <strong>{playerName(actingChild)}</strong>, who
          is on your account.
        </p>
      )}
      {!addresseeKnown && dependents.length > 0 && (
        <fieldset style={whoFieldsetStyle}>
          <legend style={whoLegendStyle}>Who is accepting?</legend>
          {[
            { id: me.id, label: `Me — ${playerName(me)}` },
            ...dependents.map((d) => ({
              id: d.player.id,
              label: `My child — ${playerName(d.player)}`,
            })),
          ].map((opt) => (
            <label key={opt.id} style={whoOptionStyle}>
              <input
                type="radio"
                name="accept-for"
                checked={(acceptForId ?? me.id) === opt.id}
                disabled={isBusy}
                onChange={() => {
                  setAcceptForId(opt.id);
                  setActionError(null);
                }}
                style={{ margin: 0, width: 18, height: 18, flexShrink: 0 }}
              />
              <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{opt.label}</span>
            </label>
          ))}
        </fieldset>
      )}

      {actionError && (
        <div style={{ ...statusPanelStyle("danger"), marginTop: 16 }}>
          {actionError}
          {/* Refused as the parent on an event they can't play (age,
              gender, rating): the invite is almost always for a child. */}
          {actionError.startsWith("Not eligible") && !actingChild && !addresseeKnown && (
            <p style={{ margin: "6px 0 0", fontSize: 13 }}>
              {dependents.length > 0 ? (
                <>If this invite is for your child, choose them under{" "}
                <strong>Who is accepting?</strong> and tap Accept again.</>
              ) : (
                <>If this invite is for your child, add them to your
                account on <Link to={`/profile?return=${encodeURIComponent(
                  `${location.pathname}${location.search}`,
                )}`} style={declineForChildLinkStyle}>your profile</Link>, then come back to this link and
                choose them.</>
              )}
            </p>
          )}
          {/* Sent to the parent's OWN entry: picking a child can't help (the
              server only lets a parent accept for a child on an unowned
              entry), so point at the people who can re-pair them. */}
          {actionError.startsWith("Not eligible") && !actingChild && addresseeKnown && (
            <>
              <p style={{ margin: "6px 0 0", fontSize: 13 }}>
                This invite was sent to your own entry. If it's meant for your
                child, ask {context.inviter_first_name} to change their partner
                to your child — or go back to the tournament and use{" "}
                <strong>Need help?</strong> so the organizer can pair them.
              </p>
              {(context.inviter_email || context.inviter_phone) && (
                <a
                  href={
                    context.inviter_email
                      ? `mailto:${context.inviter_email}?subject=${encodeURIComponent(
                          `Partner invite for ${context.event_name}`,
                        )}&body=${encodeURIComponent(
                          `Hi ${context.inviter_first_name},\n\nYour partner invite for ${context.event_name} came to my own entry, but it's meant for my child. Could you change your partner to my child and send it again?\n\nThanks!`,
                        )}`
                      : `tel:${context.inviter_phone}`
                  }
                  style={{ ...primaryBtnLarge, display: "block", marginTop: 14, textAlign: "center", textDecoration: "none" }}
                >
                  {context.inviter_email ? "Email" : "Call"} {context.inviter_first_name}
                </a>
              )}
            </>
          )}
        </div>
      )}

      {/* Refused: this invite belongs to an account the signed-in player
          can't act for. Say so plainly and give ONE way forward — the inviter
          is the person who can fix it. Accept and Decline are removed: both
          would be refused the same way. */}
      {isRefused && (
        <div style={{ ...statusPanelStyle("warn"), marginTop: 16 }}>
          <strong style={{ display: "block", marginBottom: 6 }}>
            This invite belongs to someone else's account
          </strong>
          {actingChild ? (
            // A parent is refused for a child only when the invited entry
            // already belongs to someone — possibly another family's child of
            // the same name, which the inviter cannot tell apart by eye. So
            // don't send them back to re-pick: the organizer can pair them.
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, overflowWrap: "anywhere" }}>
              It can't be accepted from yours. The tournament organizer can
              pair {actingChild.first_name} with {context.inviter_first_name}{" "}
              for you — go back to the tournament and use{" "}
              <strong>Need help?</strong>
              {!addresseeKnown &&
                " If the invite is for someone else in your family, choose them above."}
            </p>
          ) : (
            <>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, overflowWrap: "anywhere" }}>
                It can't be accepted from yours. If {context.inviter_first_name}{" "}
                meant to pick you, ask them to change their partner and choose
                again. {refusedHint}
                {!addresseeKnown &&
                  dependents.length > 0 &&
                  " If the invite is for someone else in your family, choose them above."}
              </p>
              {context.inviter_email ? (
                <a
                  href={`mailto:${context.inviter_email}?subject=${encodeURIComponent(
                    `Partner invite for ${context.event_name}`,
                  )}&body=${encodeURIComponent(
                    `Hi ${context.inviter_first_name},\n\nI couldn't accept your partner invite for ${context.event_name} — it went to someone else's account. Could you change your partner and choose me again? ${refusedHint}\n\nThanks!`,
                  )}`}
                  style={{ ...primaryBtnLarge, display: "block", marginTop: 14, textAlign: "center", textDecoration: "none" }}
                >
                  Email {context.inviter_first_name}
                </a>
              ) : context.inviter_phone ? (
                <a
                  href={`tel:${context.inviter_phone}`}
                  style={{ ...primaryBtnLarge, display: "block", marginTop: 14, textAlign: "center", textDecoration: "none" }}
                >
                  Call {context.inviter_first_name}
                </a>
              ) : (
                <p style={{ margin: "10px 0 0", fontSize: 14, lineHeight: 1.5 }}>
                  We don't have contact details for {context.inviter_first_name} —
                  reach them however you normally would.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {declineRefused && !isRefused && (
        <div style={{ ...statusPanelStyle("warn"), marginTop: 16 }}>
          <strong style={{ display: "block", marginBottom: 6 }}>
            This invite can't be declined from your account
          </strong>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            You can still accept it below. If you can't play,{" "}
            {context.inviter_email || context.inviter_phone ? (
              <a
                href={
                  context.inviter_email
                    ? `mailto:${context.inviter_email}?subject=${encodeURIComponent(
                        `Partner invite for ${context.event_name}`,
                      )}`
                    : `tel:${context.inviter_phone}`
                }
                style={declineForChildLinkStyle}
              >
                let {context.inviter_first_name} know
              </a>
            ) : (
              <>let {context.inviter_first_name} know</>
            )}{" "}
            so they can pick another partner.
          </p>
        </div>
      )}

      {(isRefused || isOwnEntryIneligible) && <BackToTournament context={context} />}

      {!isRefused && (
      <div style={{ display: "flex", gap: 8, marginTop: 20 }}>
        {!isOwnEntryIneligible && (
        <button
          onClick={() => void onAccept()}
          disabled={isBusy}
          style={{
            ...(isBusy ? primaryBtnLargeDisabled : primaryBtnLarge),
            flex: 1,
            textAlign: "center",
          }}
        >
          {phase === "accepting"
            ? "Accepting…"
            : actingChild
              ? `Accept — ${actingChild.first_name} will be ${context.inviter_first_name}'s partner`
              : `Accept — I'll be ${context.inviter_first_name}'s partner`}
        </button>
        )}
        {/* Declining is the invited player's own act; the server does not yet
            let a parent decline for a child, so the way out is offered as a
            line under the buttons instead. */}
        {!actingChild && canDecline && !declineRefused && (
        <button
          onClick={() => setShowDeclineModal(true)}
          disabled={isBusy}
          style={{
            ...secondaryBtn,
            cursor: isBusy ? "not-allowed" : "pointer",
            opacity: isBusy ? 0.6 : 1,
          }}
        >
          Decline
        </button>
        )}
      </div>
      )}

      {!isRefused && !declineRefused && (actingChild || !canDecline) && (
        <p style={{ margin: "14px 0 0", fontSize: 14, color: inkSoft, lineHeight: 1.5 }}>
          {actingChild ? `${actingChild.first_name} can't play?` : "Can't play?"}{" "}
          {context.inviter_email || context.inviter_phone ? (
            <a
              href={
                context.inviter_email
                  ? `mailto:${context.inviter_email}?subject=${encodeURIComponent(
                      `Partner invite for ${context.event_name}`,
                    )}`
                  : `tel:${context.inviter_phone}`
              }
              style={declineForChildLinkStyle}
            >
              Let {context.inviter_first_name} know
            </a>
          ) : (
            <>Let {context.inviter_first_name} know</>
          )}{" "}
          so they can pick another partner.
        </p>
      )}

      {showDeclineModal && (
        <ConfirmModal
          title="Decline this partner invite?"
          body={
            <>
              You are about to decline this partner invite.{" "}
              <strong>{inviterFull}</strong> will be notified.
            </>
          }
          confirmLabel="Confirm decline"
          cancelLabel="Cancel"
          onCancel={() => setShowDeclineModal(false)}
          onConfirm={onDecline}
        />
      )}
    </Shell>
  );
}

// ─────────────────────────────────────────────────────────────────────
// Bits
// ─────────────────────────────────────────────────────────────────────

// Inline link, padded so the tap area reaches 44px without moving the text.
const declineForChildLinkStyle: CSSProperties = {
  color: ink,
  fontWeight: 600,
  textDecoration: "underline",
  display: "inline-block",
  padding: "12px 0",
  margin: "-12px 0",
};

const whoFieldsetStyle: CSSProperties = {
  margin: "16px 0 0",
  padding: "10px 14px 6px",
  border: `1px solid ${rule}`,
  borderRadius: 10,
  background: "#fff",
  minWidth: 0,
};

const whoLegendStyle: CSSProperties = {
  padding: "0 6px",
  fontSize: 12,
  fontWeight: 600,
  color: inkSoft,
};

// 44px rows so each choice is a comfortable tap target on a phone.
const whoOptionStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  minHeight: 44,
  fontSize: 14,
  color: ink,
  cursor: "pointer",
};

function Shell({ children }: { children: ReactNode }) {
  return (
    <div style={pageWrapStyle}>
      <main style={contentColStyle(560)}>{children}</main>
    </div>
  );
}

function InviteContextHeader({
  context,
  highlight,
}: {
  context: InviteContext;
  highlight?: boolean;
}) {
  return (
    <div
      style={{
        padding: 18,
        borderRadius: 10,
        background: highlight ? cream : "#ffffff",
        border: `1px solid ${highlight ? ruleSoft : rule}`,
      }}
    >
      <div
        style={{
          fontFamily: headingFontStack,
          fontSize: 11,
          color: courtRed,
          textTransform: "uppercase",
          letterSpacing: "0.14em",
        }}
      >
        You've been invited
      </div>
      <div
        style={{
          fontFamily: displayFontStack,
          fontSize: 20,
          marginTop: 8,
          lineHeight: 1.2,
        }}
      >
        {context.inviter_first_name} {context.inviter_last_name} wants you
        as their partner
      </div>
      <div style={{ fontSize: 14, color: inkSoft, marginTop: 6 }}>
        In <strong>{context.event_name}</strong> at{" "}
        <strong>{context.tournament_name}</strong>.
      </div>
    </div>
  );
}

// Server refusals that mean the invite is over for this page — no button here
// can succeed — mapped to plain words for the end-state screen. null = not one.
function terminalMessage(raw: string): string | null {
  if (raw.includes("invite is not pending"))
    return "This invite has already been answered or withdrawn, so it can't be accepted or declined any more.";
  if (raw.includes("invite not found"))
    return "This invite no longer exists. It may have been withdrawn.";
  if (raw.includes("inviter has no registration"))
    return "The person who invited you is no longer registered for this event, so this invite can't be accepted.";
  if (raw.includes("caller is the inviter"))
    return "This is your own invite — it's waiting for your partner to answer.";
  return null;
}

function BackToTournament({ context }: { context: InviteContext }) {
  return (
    <div style={{ marginTop: 20, display: "flex", gap: 8 }}>
      <Link
        to={`/t/${context.org_slug}/${context.tournament_slug}`}
        style={{
          ...secondaryBtn,
          textDecoration: "none",
          display: "inline-block",
        }}
      >
        ← Back to {context.tournament_name}
      </Link>
    </div>
  );
}

function Meta({
  label,
  value,
  bold,
  large,
}: {
  label: string;
  value: string;
  bold?: boolean;
  large?: boolean;
}) {
  return (
    <div>
      <div
        style={{
          fontFamily: headingFontStack,
          fontSize: 10,
          color: courtRed,
          textTransform: "uppercase",
          letterSpacing: "0.16em",
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: large ? 16 : 14,
          marginTop: 4,
          fontWeight: bold ? 600 : 400,
          color: ink,
        }}
      >
        {value}
      </div>
    </div>
  );
}

function Avatar({ first, last }: { first: string; last: string }) {
  const initials = `${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase() || "?";
  return (
    <div
      style={{
        width: 40,
        height: 40,
        background: ink,
        color: cream,
        borderRadius: "50%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: headingFontStack,
        fontWeight: 600,
        fontSize: 14,
        letterSpacing: "0.04em",
        flexShrink: 0,
      }}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}

// ─── Styles — V5 palette ──────────────────────────────────────────────
// All sourced from publicTheme.ts. Only page-specific layout
// adjustments live here; colors / typography / button shape come from
// the shared module so this page stays in sync with the rest of the
// public flow.

const primaryBtnLarge: CSSProperties = {
  ...ctaPrimaryStyle,
  padding: "14px 22px",
  fontSize: 13,
};

const primaryBtnLargeDisabled: CSSProperties = {
  ...ctaPrimaryDisabledStyle,
  padding: "14px 22px",
  fontSize: 13,
};

const secondaryBtn: CSSProperties = {
  ...ctaSecondaryStyle,
  padding: "12px 18px",
  fontSize: 13,
};

const successStyle: CSSProperties = {
  ...statusPanelStyle("success"),
  padding: "16px 18px",
};

const whatsNextCard: CSSProperties = {
  marginTop: 16,
  padding: 18,
  background: cream,
  border: `1px solid ${ruleSoft}`,
  borderRadius: 10,
};

const contextCard: CSSProperties = {
  padding: 18,
  background: cream,
  border: `1px solid ${ruleSoft}`,
  borderRadius: 10,
};

const metaGrid: CSSProperties = {
  display: "flex",
  gap: 16,
  flexWrap: "wrap",
};

const contactLinkStyle: CSSProperties = {
  color: courtBlue,
  textDecoration: "none",
  fontWeight: 500,
};
