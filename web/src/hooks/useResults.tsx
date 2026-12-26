import { useCallback, useState } from "react";
import { OffScreenNotice } from "../components/OffScreenNotice";

type Result = { id: string; message: string; element?: () => HTMLElement | null; failed?: boolean; about?: string };

// What an action did, said at the foot of the screen. With `element`, only
// while that is off screen. Without one (the row is gone), it is always said.
// Render `notices` once on the page.
export function useResults() {
  const [results, setResults] = useState<Result[]>([]);
  const say = useCallback(
    (message: string, element?: Result["element"], failed = false, about?: string) =>
      setResults((prev) => {
        // The newest word about a thing replaces the last one. Past three, the
        // oldest successes go; a refusal stays until it is dismissed.
        const kept = prev.filter((r) => !about || r.about !== about);
        const recent = kept.slice(-2);
        return [
          ...kept.filter((r) => r.failed || recent.includes(r)),
          { id: crypto.randomUUID(), message, element, failed, about },
        ];
      }),
    [],
  );
  const drop = useCallback((id: string) => setResults((prev) => prev.filter((r) => r.id !== id)), []);
  const notices = results.map((r) => (
    <OffScreenNotice key={r.id} message={r.message} element={r.element} failed={r.failed} onDone={() => drop(r.id)} />
  ));
  return { say, notices };
}
