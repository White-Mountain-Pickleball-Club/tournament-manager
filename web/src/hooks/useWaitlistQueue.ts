import { useEffect, useRef, useState } from "react";
import { supabase } from "../supabase";
import {
  renumberWaitlist,
  takeBackWaitlistOffer,
  withdrawRegistration,
} from "../lib/registrations";
import {
  entryName,
  playerName,
  isEventFull,
  splitQueue,
  type WaitlistEntry,
  type WaitlistEvent,
  type WaitlistReg,
} from "../lib/waitlist";
import { endAction, sayLate, startAction, useRunningKey } from "../lib/offerActivity";
import { plainReason } from "../lib/refused";
import { readFnError } from "../pages/admin/contactsUi";

// Where on the screen an action was pressed, so its result shows there: in the
// queue itself, or above the list of teams on a bracket's Teams tab.
export type ActionPlace = "queue" | "teams";

// The offer function's answers, for an organizer.
const REASONS: Record<string, string> = {
  not_on_waitlist: "They no longer have a place on the waitlist or an unpaid offer. They may have just paid.",
  registration_not_found: "Their sign-up is gone.",
  unauthorized: "Your sign-in has run out. Sign in again.",
  forbidden_org_staff_only: "Only this club's staff can do that.",
};
function reason(message: string): string {
  if (REASONS[message]) return REASONS[message];
  if (/Failed to send a request/.test(message)) return "Check your connection and try again.";
  if (/^[a-z_]+$/.test(message) || /non-2xx/.test(message)) return "Something went wrong on our side. Try again.";
  return plainReason(message);
}
function whyNoEmail(detail: string | undefined): string {
  if (detail === "player has no email address") return "there's no email address for them";
  if (detail === "email not configured") return "email isn't set up on this site";
  console.error("waitlist offer email", detail);
  return "the email service turned it down";
}

export type WaitlistQueue = ReturnType<typeof useWaitlistQueue>;

// One event's queue and what an organizer does to it. Held outside the queue's
// own markup so a bracket's Teams tab can offer or take back a spot from
// beside its teams through the same code.
export function useWaitlistQueue({
  event,
  regs,
  onStart,
  onChanged,
  onStale,
}: {
  event: WaitlistEvent;
  regs: WaitlistReg[];
  // An action began: the last one's result no longer applies.
  onStart?: () => void;
  // `warn`: it went through, but not all of it.
  onChanged: (msg: string, at: ActionPlace, warn: boolean) => void;
  // What is on screen may be out of date: an action failed, or one started
  // before this screen was opened has finished.
  onStale: () => void;
}) {
  const { offered, line } = splitQueue(regs);
  const busyKey = useRunningKey(event.id);
  const [removing, setRemoving] = useState<WaitlistEntry | null>(null);
  const [takingBack, setTakingBack] = useState<{ entry: WaitlistEntry; at: ActionPlace } | null>(
    null,
  );
  const [overLimit, setOverLimit] = useState<{ entry: WaitlistEntry; at: ActionPlace } | null>(
    null,
  );
  const [error, setError] = useState<{ at: ActionPlace; text: string } | null>(null);

  // Is the screen that started an action still open when it answers?
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const mine = useRef(false);
  const stale = useRef(onStale);
  useEffect(() => {
    stale.current = onStale;
  });
  useEffect(() => {
    if (!busyKey) return;
    return () => {
      if (here.current && !mine.current) stale.current();
      mine.current = false;
    };
  }, [busyKey]);

  // `task` finishes the sentence "Couldn't …" when it fails.
  const run = async (
    key: string,
    at: ActionPlace,
    task: string,
    fn: () => Promise<string | { text: string; warn: boolean } | null>,
  ) => {
    if (!startAction(event.id, key)) return;
    mine.current = true;
    setError(null);
    onStart?.();
    try {
      const said = await fn();
      if (said) {
        const { text, warn } = typeof said === "string" ? { text: said, warn: false } : said;
        if (!here.current) sayLate(event.id, text, warn);
        onChanged(text, at, warn);
      }
    } catch (e) {
      const text = `Couldn't ${task}. ${reason((e as { message?: string })?.message ?? "Something went wrong.")}`;
      if (here.current) {
        setError({ at, text });
        stale.current();
      } else sayLate(event.id, text, true);
    } finally {
      endAction(event.id);
    }
  };

  const offerTask = (e: WaitlistEntry) =>
    e.lead.status === "waitlisted"
      ? `offer ${entryName(e)} a spot in ${event.name}`
      : `resend the ${event.name} offer to ${entryName(e)}`;

  // A full event asks first; `overLimit` is the organizer's yes to that. A
  // resend already holds its spot.
  const offer = (e: WaitlistEntry, at: ActionPlace = "queue", overLimit = false) =>
    run(e.key, at, offerTask(e), async () => {
      if (!overLimit && e.lead.status === "waitlisted" && (await isEventFull(event.id))) {
        if (!here.current) throw new Error("The event is full, so nothing was sent.");
        setOverLimit({ entry: e, at });
        return null;
      }
      const { data, error } = await supabase.functions.invoke(
        "offer-waitlist-spot",
        { body: { registrationId: e.lead.id } },
      );
      if (error) throw new Error(await readFnError(error));
      const d = data as { emailed?: boolean; email?: string; detail?: string };
      const name = entryName(e);
      const failed = !d?.emailed;
      const noEmail = failed ? `no email went out: ${whyNoEmail(d?.detail)}. Reach them another way.` : "";
      if (e.lead.status !== "waitlisted") {
        const text = failed
          ? `${name} still ${e.regs.length > 1 ? "have" : "has"} the ${event.name} spot, but ${noEmail}`
          : `Offer resent to ${name} — emailed ${d.email}.`;
        return { text, warn: failed };
      }
      // The offer takes them off the list being looked at: say where to.
      const moved = `Now with the ${event.name} teams.`;
      const text = failed
        ? `Spot reserved for ${name}, but ${noEmail} ${moved}`
        : `Spot offered to ${name} — emailed ${d.email}. ${moved}`;
      return { text, warn: failed };
    }).finally(() => {
      if (overLimit) setOverLimit(null);
    });

  // Move one entry to a new index in the line, then renumber 1..n.
  const moveTo = (e: WaitlistEntry, to: number) =>
    run(e.key, "queue", `move ${entryName(e)}`, async () => {
      const next = line.filter((x) => x.key !== e.key);
      next.splice(Math.max(0, Math.min(to, next.length)), 0, e);
      await renumberWaitlist(
        next.map((x) => ({
          regIds: x.regs.map((r) => r.id),
          position: x.lead.waitlist_position,
        })),
      );
      return `${entryName(e)} ${e.regs.length > 1 ? "are" : "is"} now #${next.indexOf(e) + 1} on the ${event.name} waitlist.`;
    });

  const takeBack = (e: WaitlistEntry, at: ActionPlace) =>
    run(e.key, at, `take back the ${event.name} offer to ${entryName(e)}`, async () => {
      const ids = e.regs.map((r) => r.id);
      const back = await takeBackWaitlistOffer(ids);
      const names = (regs: WaitlistReg[]) => regs.map(playerName).join(" & ");
      const kept = e.regs.filter((r) => !back.includes(r.id));
      const stayed = kept.length > 0 ? ` ${names(kept)} kept the spot and may have just paid.` : "";
      const text = `Offer taken back — ${names(e.regs.filter((r) => back.includes(r.id)))} ${back.length > 1 ? "are" : "is"} #1 on the ${event.name} waitlist again.${stayed}`;
      // Back at the front of the line, everyone else after them.
      try {
        await renumberWaitlist([
          { regIds: back, position: null },
          ...line.map((x) => ({
            regIds: x.regs.map((r) => r.id),
            position: x.lead.waitlist_position,
          })),
        ]);
      } catch {
        return { text: `${text} The numbers after that weren't all saved: check the order.`, warn: true };
      }
      return { text, warn: kept.length > 0 };
    }).finally(() => setTakingBack(null));

  const remove = (e: WaitlistEntry) =>
    run(e.key, "queue", `remove ${entryName(e)} from the ${event.name} waitlist`, async () => {
      const out: string[] = [];
      for (const r of e.regs) {
        try {
          await withdrawRegistration({
            regId: r.id,
            status: r.status,
            // A pair leaves together, so nobody is left 'seeking' behind.
            partnerRegId: e.regs.length === 1 ? r.partner_registration_id : null,
          });
        } catch (err) {
          if (out.length === 0) throw err;
          return {
            text: `${out.join(" & ")} removed from the ${event.name} waitlist, but ${playerName(r)} wasn't. Their place has changed since this page loaded, or your role may not allow it.`,
            warn: true,
          };
        }
        out.push(playerName(r));
      }
      return `${entryName(e)} removed from the ${event.name} waitlist.`;
    }).finally(() => setRemoving(null));

  return {
    offered,
    line,
    busyKey,
    error,
    clearError: () => setError(null),
    removing,
    setRemoving,
    takingBack,
    setTakingBack,
    overLimit,
    setOverLimit,
    offer,
    moveTo,
    takeBack,
    remove,
  };
}
