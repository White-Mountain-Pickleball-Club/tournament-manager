import { useCallback, useEffect, useRef } from "react";

const SIGNS = ["click", "keydown", "wheel", "touchmove", "mousedown"] as const;

// A reply can arrive seconds after the action it belongs to. By then the
// organizer may be reading or doing something else, and the page must not jump
// away from that. Call `mark()` when an action starts; the function it returns
// says whether anything was pressed, typed or scrolled since. The page's own
// scrolling fires none of these, so it doesn't count.
export function useMovedOn() {
  const count = useRef(0);
  useEffect(() => {
    const bump = () => {
      count.current += 1;
    };
    const options = { capture: true, passive: true };
    SIGNS.forEach((sign) => window.addEventListener(sign, bump, options));
    return () => SIGNS.forEach((sign) => window.removeEventListener(sign, bump, options));
  }, []);
  return useCallback(() => {
    const at = count.current;
    return () => count.current !== at;
  }, []);
}
