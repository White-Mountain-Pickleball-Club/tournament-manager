import { useEffect, type KeyboardEvent, type RefObject } from "react";

// Shared close rules for the stage picker and All tools: a tap outside closes
// (focus stays where the person tapped), Escape closes and hands focus back to
// the button that opened it.
export function useMenuDismiss(
  open: boolean,
  close: (refocus: boolean) => void,
  wrapRef: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) close(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, wrapRef]);
}

// Arrow keys, Home and End move between the controls inside an open panel.
export function movePanelFocus(e: KeyboardEvent<HTMLElement>) {
  const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
  if (!keys.includes(e.key)) return;
  const els = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"),
  ).filter((el) => el.offsetParent !== null);
  if (!els.length) return;
  const i = els.indexOf(document.activeElement as HTMLElement);
  let next = i;
  if (e.key === "ArrowDown") next = (i + 1) % els.length;
  else if (e.key === "ArrowUp") next = (i - 1 + els.length) % els.length;
  else if (e.key === "Home") next = 0;
  else next = els.length - 1;
  e.preventDefault();
  els[next].focus();
}

// An opened menu takes focus on its first choice. On a phone it can hang below
// the screen: bring the row to the top so the menu (which scrolls inside its own
// box) fits; no-op when it already fits.
export function fitPanelOnScreen(bar: HTMLElement | null) {
  if (!bar) return;
  const panel = bar.querySelector<HTMLElement>(".td-pn");
  if (panel && panel.getBoundingClientRect().bottom > window.innerHeight) {
    bar.scrollIntoView({ block: "start" });
  }
  // Keyboard: land on the first choice so arrow keys have somewhere to start.
  Array.from(panel?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])") ?? [])
    .find((el) => el.offsetParent !== null)
    ?.focus({ preventScroll: true });
}
