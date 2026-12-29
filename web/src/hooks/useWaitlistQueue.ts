import { useState } from "react";
import { supabase } from "../supabase";
import {
  renumberWaitlist,
  takeBackWaitlistOffer,
  withdrawRegistration,
} from "../lib/registrations";
import {
  entryName,
  isEventFull,
  splitQueue,
  type WaitlistEntry,
  type WaitlistEvent,
  type WaitlistReg,
} from "../lib/waitlist";
import { readFnError } from "../pages/admin/contactsUi";

// Where on the screen an action was pressed, so its result shows there: in the
// queue itself, or above the list of teams on a bracket's Teams tab.
export type ActionPlace = "queue" | "teams";

export type WaitlistQueue = ReturnType<typeof useWaitlistQueue>;

// One event's queue and what an organizer does to it. Held outside the queue's
// own markup so a bracket's Teams tab can offer or take back a spot from
// beside its teams through the same code.
export function useWaitlistQueue({
  event,
  regs,
  onStart,
  onChanged,
  onFailed,
}: {
  event: WaitlistEvent;
  regs: WaitlistReg[];
  // An action began: the last one's result no longer applies.
  onStart?: () => void;
  onChanged: (msg: string, at: ActionPlace) => void;
  // Also told of a failure, for a screen that can be left while one is running.
  onFailed?: (msg: string) => void;
}) {
  const { offered, line } = splitQueue(regs);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [removing, setRemoving] = useState<WaitlistEntry | null>(null);
  const [takingBack, setTakingBack] = useState<{ entry: WaitlistEntry; at: ActionPlace } | null>(
    null,
  );
  const [overLimit, setOverLimit] = useState<{ entry: WaitlistEntry; at: ActionPlace } | null>(
    null,
  );
  const [error, setError] = useState<{ at: ActionPlace; text: string } | null>(null);

  const run = async (key: string, at: ActionPlace, fn: () => Promise<string | null>) => {
    setBusyKey(key);
    setError(null);
    onStart?.();
    try {
      const msg = await fn();
      if (msg) onChanged(msg, at);
    } catch (e) {
      const text = (e as { message?: string })?.message ?? "Something went wrong.";
      setError({ at, text });
      onFailed?.(text);
    } finally {
      setBusyKey(null);
    }
  };

  // A full event asks first; `overLimit` is the organizer's yes to that. A
  // resend already holds its spot.
  const offer = (e: WaitlistEntry, at: ActionPlace = "queue", overLimit = false) =>
    run(e.key, at, async () => {
      if (!overLimit && e.lead.status === "waitlisted" && (await isEventFull(event.id))) {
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
      const noEmail = `no email went out (${d?.detail ?? "unknown reason"}). Reach them another way.`;
      if (e.lead.status !== "waitlisted") {
        return d?.emailed
          ? `Offer resent to ${name} — emailed ${d.email}.`
          : `${name} still has the spot, but ${noEmail}`;
      }
      // The offer takes them off the list being looked at: say where to.
      const moved = `Now with the ${event.name} teams.`;
      return d?.emailed
        ? `Spot offered to ${name} — emailed ${d.email}. ${moved}`
        : `Spot reserved for ${name}, but ${noEmail} ${moved}`;
    }).finally(() => {
      if (overLimit) setOverLimit(null);
    });

  // Move one entry to a new index in the line, then renumber 1..n.
  const moveTo = (e: WaitlistEntry, to: number) =>
    run(e.key, "queue", async () => {
      const next = line.filter((x) => x.key !== e.key);
      next.splice(Math.max(0, Math.min(to, next.length)), 0, e);
      await renumberWaitlist(
        next.map((x) => ({
          regIds: x.regs.map((r) => r.id),
          position: x.lead.waitlist_position,
        })),
      );
      return `${entryName(e)} is now #${next.indexOf(e) + 1} on the ${event.name} waitlist.`;
    });

  const takeBack = (e: WaitlistEntry, at: ActionPlace) =>
    run(e.key, at, async () => {
      const ids = e.regs.map((r) => r.id);
      await takeBackWaitlistOffer(ids);
      // Back at the front of the line, everyone else after them.
      await renumberWaitlist([
        { regIds: ids, position: null },
        ...line.map((x) => ({
          regIds: x.regs.map((r) => r.id),
          position: x.lead.waitlist_position,
        })),
      ]);
      return `Offer taken back — ${entryName(e)} is #1 on the ${event.name} waitlist again.`;
    }).finally(() => setTakingBack(null));

  const remove = (e: WaitlistEntry) =>
    run(e.key, "queue", async () => {
      for (const r of e.regs) {
        await withdrawRegistration({
          regId: r.id,
          status: r.status,
          // A pair leaves together, so nobody is left 'seeking' behind.
          partnerRegId: e.regs.length === 1 ? r.partner_registration_id : null,
        });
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
