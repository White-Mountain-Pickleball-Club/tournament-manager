import { useCallback, useEffect, useRef, useState } from "react";
import { fetchPublicResults, type PublicResultsPayload } from "../lib/publicResults";

const TIMEOUT_MS = 10_000;

// Public results that keep themselves current on a screen nobody touches.
// A request that hangs is abandoned after TIMEOUT_MS so one bad connection
// can't stop every later refresh, and a failed refresh keeps the last good
// payload and reports `stale` instead of clearing the screen.
export function usePolledResults(orgSlug: string | undefined, tournamentSlug: string | undefined, intervalMs: number) {
  const [payload, setPayload] = useState<PublicResultsPayload | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [failures, setFailures] = useState(0);
  const inFlight = useRef(false);

  const load = useCallback(
    async (isCancelled: () => boolean) => {
      if (!orgSlug || !tournamentSlug || inFlight.current) return;
      inFlight.current = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<{ data: null; error: string }>((resolve) => {
        timer = setTimeout(() => resolve({ data: null, error: "Timed out" }), TIMEOUT_MS);
      });
      const { data, error } = await Promise.race([
        fetchPublicResults(orgSlug, tournamentSlug).catch((e: unknown) => ({ data: null, error: String(e) })),
        timedOut,
      ]);
      clearTimeout(timer);
      inFlight.current = false;
      if (isCancelled()) return;
      if (error) {
        setFailures((n) => n + 1);
        return;
      }
      setPayload(data);
      setUpdatedAt(Date.now());
      setFailures(0);
    },
    [orgSlug, tournamentSlug],
  );

  useEffect(() => {
    let cancelled = false;
    inFlight.current = false;
    const run = () => void load(() => cancelled);
    run();
    const poll = setInterval(run, intervalMs);
    window.addEventListener("online", run);
    document.addEventListener("visibilitychange", run);
    return () => {
      cancelled = true;
      clearInterval(poll);
      window.removeEventListener("online", run);
      document.removeEventListener("visibilitychange", run);
    };
  }, [load, intervalMs]);

  return { payload, updatedAt, loaded: updatedAt != null, failed: failures > 0, stale: updatedAt != null && failures >= 2 };
}
