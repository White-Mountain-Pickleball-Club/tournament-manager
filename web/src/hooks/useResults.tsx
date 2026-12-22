import { useCallback, useState } from "react";
import { OffScreenNotice } from "../components/OffScreenNotice";

type Result = { id: string; message: string; element?: () => HTMLElement | null };

// What an action did, said at the foot of the screen. With `element`, only
// while that is off screen. Without one (the row is gone), it is always said.
// Render `notices` once on the page.
export function useResults() {
  const [results, setResults] = useState<Result[]>([]);
  const say = useCallback(
    (message: string, element?: Result["element"]) =>
      setResults((prev) => [...prev.slice(-2), { id: crypto.randomUUID(), message, element }]),
    [],
  );
  const drop = useCallback((id: string) => setResults((prev) => prev.filter((r) => r.id !== id)), []);
  const notices = results.map((r) => (
    <OffScreenNotice key={r.id} message={r.message} element={r.element} onDone={() => drop(r.id)} />
  ));
  return { say, notices };
}
