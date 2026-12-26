// Says when this tab has changed something the tournament's header counts
// (#1396). Writes happen in dozens of places, so it is told from the one spot
// they all pass through instead of asking each page to remember.

const COUNTED =
  /\/rest\/v1\/(tournaments|events|event_registrations|tournament_change_requests|rpc\/merge_events)(\?|$)|\/functions\/v1\//;

const listeners = new Set<() => void>();
export function onCountedWrite(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export const isCountedWrite = (method: string, url: string) =>
  !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase()) && COUNTED.test(url);

/** fetch for the database client: the same request and answer, plus the signal. */
export const signallingFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  if (res.ok && isCountedWrite(method, url)) listeners.forEach((fn) => fn());
  return res;
};
