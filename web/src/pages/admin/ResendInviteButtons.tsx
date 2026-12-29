import { useState } from "react";
import { resendPartnerInvite } from "../../lib/partnerInvites";
import type { PendingInvite } from "../../lib/waitlist";
import { ctaSecondaryStyle, inkSoft, successFg, warnFg } from "../../lib/publicTheme";

// Under a waitlist row: one "Resend invite to X" button per partner invite that
// was emailed and hasn't been answered. Invites held until the player pays get
// nothing (they haven't gone out); one with no address says so instead of
// offering a send that would fail.
export function ResendInviteButtons({ invites }: { invites: PendingInvite[] }) {
  const [state, setState] = useState<Record<string, "sending" | "sent" | string>>({});
  const emailed = invites.filter((i) => i.sent);
  if (emailed.length === 0) return null;

  async function resend(inv: PendingInvite) {
    setState((s) => ({ ...s, [inv.id]: "sending" }));
    try {
      await resendPartnerInvite(inv.id, window.location.origin);
      setState((s) => ({ ...s, [inv.id]: "sent" }));
    } catch (e) {
      const why = (e as { message?: string })?.message || "it didn't go through";
      setState((s) => ({ ...s, [inv.id]: `error:${why}` }));
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
      {emailed.map((inv) => {
        const st = state[inv.id];
        if (!inv.email) {
          return (
            <div key={inv.id} style={{ fontSize: 12, color: inkSoft }}>
              Can't resend to {inv.name} — no email address on file. Add one to their profile first.
            </div>
          );
        }
        return (
          <div key={inv.id}>
            <button
              type="button"
              disabled={st === "sending"}
              onClick={() => resend(inv)}
              style={{
                ...ctaSecondaryStyle,
                padding: "7px 12px",
                fontSize: 13,
                minHeight: 44,
                maxWidth: "100%",
                display: "inline-flex",
                alignItems: "center",
                textAlign: "left",
                overflowWrap: "anywhere",
                opacity: st === "sending" ? 0.6 : 1,
              }}
            >
              {st === "sending" ? `Sending to ${inv.name}…` : `Resend invite to ${inv.name}`}
            </button>
            {st === "sent" && (
              <div role="status" style={{ fontSize: 12, color: successFg, marginTop: 4 }}>
                Invite sent to {inv.email}.
              </div>
            )}
            {st?.startsWith("error:") && (
              <div role="alert" style={{ fontSize: 12, color: warnFg, marginTop: 4 }}>
                Not sent to {inv.name}: {st.slice(6)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
