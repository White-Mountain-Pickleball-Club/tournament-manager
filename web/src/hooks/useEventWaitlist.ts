import { useCallback, useEffect, useState } from "react";
import { loadWaitlists, type WaitlistData } from "../lib/waitlist";

export type EventWaitlistState = {
  data: WaitlistData | null;
  error: string | null;
  retry: () => void;
  /** A retry was pressed and hasn't answered yet; the last failure stays up. */
  retrying: boolean;
};

// One event's waitlist. Refetches whenever `version` changes identity: pass
// whatever the caller refetches after a change, so the two never disagree.
export function useEventWaitlist(
  eventId: string | undefined,
  version: unknown,
): EventWaitlistState {
  const [data, setData] = useState<WaitlistData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (!eventId) return;
    let cancelled = false;
    (async () => {
      try {
        const next = await loadWaitlists([eventId]);
        if (cancelled) return;
        setData(next);
        setError(null);
        setRetrying(false);
      } catch (e) {
        if (cancelled) return;
        setError((e as { message?: string })?.message || "Unknown error.");
        setRetrying(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [eventId, version, attempt]);

  const retry = useCallback(() => {
    setRetrying(true);
    setAttempt((n) => n + 1);
  }, []);

  return { data, error, retry, retrying };
}
