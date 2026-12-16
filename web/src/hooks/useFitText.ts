import { useLayoutEffect, useRef } from "react";

// Sets the largest font size (px, up to `maxPx`) at which everything inside
// the returned element fits without scrolling. Content sizes itself in em.
// Boxes whose own width matters (a table in a grid column) opt in with
// `data-fit`. Runs after every render and whenever the box or fonts change.
export function useFitText<T extends HTMLElement>(enabled: boolean, maxPx: number, minPx = 10) {
  const ref = useRef<T>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!enabled) {
      el.style.fontSize = "";
      return;
    }
    // Height is judged on the whole box only: with tight line spacing a single
    // line's letters always reach a little past its own box.
    const fits = () =>
      el.scrollHeight <= el.clientHeight + 1 &&
      [el, ...el.querySelectorAll<HTMLElement>("[data-fit]")].every((n) => n.scrollWidth <= n.clientWidth + 1);
    const fit = () => {
      let lo = minPx;
      let hi = Math.max(minPx, maxPx);
      el.style.fontSize = `${hi}px`;
      if (fits()) return;
      while (hi - lo > 0.5) {
        const mid = (lo + hi) / 2;
        el.style.fontSize = `${mid}px`;
        if (fits()) lo = mid;
        else hi = mid;
      }
      el.style.fontSize = `${lo}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    let live = true;
    void document.fonts?.ready.then(() => live && fit());
    return () => {
      live = false;
      ro.disconnect();
    };
  });

  return ref;
}
