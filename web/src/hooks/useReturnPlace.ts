import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

// Coming back from a person's page should land on the same spot in the list
// (#1326). PlayerLink records the scroll position as it leaves; a list screen
// calls this hook to put it back once its rows have loaded. Typed search text
// is kept here rather than in the URL because it can be somebody's name.
//
// Applies only on a return (our back link, or the browser's), and only once,
// so an ordinary visit starts at the top with an empty search box.

type Place = { scrollY: number; query?: string };
const keyFor = (path: string) => `return-place:${path}`;

export function rememberPlace(path: string, scrollY: number) {
  try {
    const query = sessionStorage.getItem(`${keyFor(path)}:query`) ?? undefined;
    sessionStorage.setItem(keyFor(path), JSON.stringify({ scrollY, query } satisfies Place));
  } catch {
    // Storage blocked: the back link still works, it just starts at the top.
  }
}

export function useReturnPlace(ready: boolean) {
  const { pathname, state } = useLocation();
  const navType = useNavigationType();
  const [place] = useState<Place | null>(() => {
    const returning =
      navType === "POP" || !!(state as { restorePlace?: boolean } | null)?.restorePlace;
    try {
      const raw = sessionStorage.getItem(keyFor(pathname));
      return returning && raw ? (JSON.parse(raw) as Place) : null;
    } catch {
      return null;
    }
  });
  const done = useRef(false);

  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    try {
      sessionStorage.removeItem(keyFor(pathname));
      // Start this visit's search memory from what is on screen now, so an
      // old search can't come back later.
      sessionStorage.setItem(`${keyFor(pathname)}:query`, place?.query ?? "");
    } catch {
      // nothing to clear
    }
    if (!place) return;
    // Panels above the list can finish loading after the rows and push the
    // spot down, so hold it until the page settles or the person takes over.
    const restore = () => window.scrollTo(0, place.scrollY);
    const observer = new ResizeObserver(restore);
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    const stop = () => {
      observer.disconnect();
      events.forEach((e) => window.removeEventListener(e, stop));
      window.clearTimeout(timer);
    };
    const timer = window.setTimeout(stop, 2500);
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    observer.observe(document.body);
    restore();
    return stop;
  }, [ready, place, pathname]);

  return {
    initialQuery: place?.query ?? "",
    rememberQuery: (q: string) => {
      try {
        sessionStorage.setItem(`${keyFor(pathname)}:query`, q);
      } catch {
        // see above
      }
    },
  };
}
