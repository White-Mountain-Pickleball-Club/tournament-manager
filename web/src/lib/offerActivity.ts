import { useSyncExternalStore } from "react";

// What is being done to an event's waitlist right now, and results that arrived
// after the organizer left the screen they pressed. Kept outside the screens,
// so leaving and coming back neither frees a running button nor loses its answer.

export type LateResult = { id: string; eventId: string; text: string; failed: boolean };

const running = new Map<string, string>();
let late: LateResult[] = [];
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** False when something is already running for this event. */
export function startAction(eventId: string, key: string): boolean {
  if (running.has(eventId)) return false;
  running.set(eventId, key);
  // A new action retires what the last one said.
  late = late.filter((r) => r.eventId !== eventId);
  tell();
  return true;
}

export function endAction(eventId: string) {
  running.delete(eventId);
  tell();
}

export function sayLate(eventId: string, text: string, failed: boolean) {
  late = [...late.filter((r) => r.eventId !== eventId), { id: crypto.randomUUID(), eventId, text, failed }];
  tell();
}

export function dropLate(id: string) {
  late = late.filter((r) => r.id !== id);
  tell();
}

/** Which entry is being worked on in this event, if any. */
export const useRunningKey = (eventId: string) =>
  useSyncExternalStore(subscribe, () => running.get(eventId) ?? null);

export const useLateResults = () => useSyncExternalStore(subscribe, () => late);
