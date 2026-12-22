import { useCallback, useRef, type HTMLAttributes } from "react";

// A lost connection is reported seconds after the action that met it. By then
// the organizer may be doing something else, and the page must not jump away
// from that. Spread `watch` on the page's root and call `mark()` when an action
// starts; the function it returns says whether anything was pressed or typed
// since. Scrolling doesn't count.
export function useMovedOn() {
  const count = useRef(0);
  const bump = useCallback(() => {
    count.current += 1;
  }, []);
  const mark = useCallback(() => {
    const at = count.current;
    return () => count.current !== at;
  }, []);
  const watch: Pick<HTMLAttributes<HTMLElement>, "onClickCapture" | "onKeyDownCapture"> = {
    onClickCapture: bump,
    onKeyDownCapture: bump,
  };
  return { watch, mark };
}
