import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "../supabase";
import { useAuth } from "../auth/AuthProvider";
import { fetchDependents, playerName } from "../lib/guardians";

export type PendingPartnerInvite = {
  inviteId: string;
  eventId: string;
  eventName: string;
  tournamentSlug: string;
  tournamentName: string;
  orgSlug: string;
  inviterName: string;
  token: string;
  // Set when the invite is addressed to a child on my account, not to me
  // (#1258). A child has no login, so the parent is who sees and accepts it.
  forChildName: string | null;
};

type PartnerInvitesContextValue = {
  // null until first load; [] once loaded with zero results.
  invites: PendingPartnerInvite[] | null;
  refresh: () => Promise<void>;
};

const PartnerInvitesContext =
  createContext<PartnerInvitesContextValue | null>(null);

export function PartnerInvitesProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { user, loading: authLoading } = useAuth();
  const [invites, setInvites] = useState<PendingPartnerInvite[] | null>(null);

  const refresh = useCallback(async () => {
    // While the session is still restoring, stay "loading" (null). Reporting
    // an empty list here made a cold load of /invites — the page the invite
    // email and the banner point at — redirect away before the invites were
    // ever fetched (#1258).
    if (authLoading) return;
    if (!user) {
      setInvites([]);
      return;
    }

    const { data: me } = await supabase
      .from("players")
      .select("id")
      .eq("auth_user_id", user.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (!me) {
      setInvites([]);
      return;
    }

    // Children on my account: their invites are mine to act on.
    const { dependents: family } = await fetchDependents(me.id);
    const childNameById = new Map(
      family.map((d) => [d.player.id, playerName(d.player)]),
    );

    type Row = {
      id: string;
      event_id: string;
      invitee_player_id: string;
      token: string;
      event: {
        name: string;
        tournament: {
          slug: string;
          name: string;
          organization: { slug: string } | null;
        } | null;
      } | null;
      inviter: { first_name: string; last_name: string } | null;
    };

    const { data, error } = await supabase
      .from("partner_invites")
      .select(
        `id, event_id, invitee_player_id, token,
         event:events!event_id (
           name,
           tournament:tournaments!tournament_id (
             slug,
             name,
             organization:organizations!organization_id (slug)
           )
         ),
         inviter:players!inviter_player_id (first_name, last_name)`,
      )
      .in("invitee_player_id", [me.id, ...childNameById.keys()])
      .eq("status", "pending");

    if (error || !data) {
      setInvites([]);
      return;
    }

    const rows = data as unknown as Row[];
    const out: PendingPartnerInvite[] = [];
    for (const r of rows) {
      const ev = r.event;
      const tournament = ev?.tournament;
      const org = tournament?.organization;
      if (!ev || !tournament || !org) continue;
      out.push({
        inviteId: r.id,
        eventId: r.event_id,
        eventName: ev.name,
        tournamentSlug: tournament.slug,
        tournamentName: tournament.name,
        orgSlug: org.slug,
        inviterName: r.inviter
          ? `${r.inviter.first_name} ${r.inviter.last_name}`
          : "Someone",
        token: r.token,
        forChildName: childNameById.get(r.invitee_player_id) ?? null,
      });
    }
    setInvites(out);
  }, [user, authLoading]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  return (
    <PartnerInvitesContext.Provider value={{ invites, refresh }}>
      {children}
    </PartnerInvitesContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePartnerInvites(): PartnerInvitesContextValue {
  const ctx = useContext(PartnerInvitesContext);
  if (!ctx) {
    throw new Error(
      "usePartnerInvites must be used inside <PartnerInvitesProvider>",
    );
  }
  return ctx;
}
