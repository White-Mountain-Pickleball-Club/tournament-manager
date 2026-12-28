import type { PendingInviteNames } from "./waitlist";
import type { PartnerStatus, RegistrationStatus } from "./registrationStatus";

// Why a doubles player has no partner, in one line. The Teams tab, the bracket
// wizard and the waitlist all say it with these words.
//
// `invites`: undefined while loading, null when the lookup failed. Neither is
// "nobody invited", so neither may read as "Looking for a partner".
export function partnerLine(
  reg: {
    event_id: string;
    player_id: string;
    status: RegistrationStatus;
    partner_status: PartnerStatus;
  },
  firstName: string | null | undefined,
  invites: PendingInviteNames | null | undefined,
): string {
  if (invites === undefined) return "Checking for invites…";
  if (invites === null) {
    return reg.partner_status === "pending"
      ? "Invited a partner · couldn't load who"
      : "Couldn't check for invites";
  }
  const invite = invites.get(`${reg.event_id}|${reg.player_id}`);
  if (invite) {
    const invitee = invite.name;
    if (invite.sent) return `Invited ${invitee} · hasn't accepted yet`;
    // Paying online sends the held invite (sendDeferredInvites). A payment an
    // organizer records doesn't, so "paid" alone never means it went out.
    return reg.status === "paid"
      ? `Invited ${invitee} · invite not emailed yet`
      : `Invite to ${invitee} goes out when ${firstName ? `${firstName} pays` : "they pay"}`;
  }
  return reg.partner_status === "seeking" ? "Looking for a partner" : "No partner yet";
}
