import { useEffect } from "react";

// Stops unsaved words being dropped. Closing or refreshing shows the browser's
// own warning while `active`. While `links` is on, a tap on a link inside the
// app calls onLink instead of following it. The browser's Back button isn't
// covered: BrowserRouter has no way to hold it.
export function useLeaveGuard(active: boolean, onLink: (to: string) => void, links = active) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);

  useEffect(() => {
    if (!links) return;
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || a.origin !== location.origin) return;
      if (a.getAttribute("href")!.startsWith("#")) return;
      // Not stopped: the link's own click handler still runs (the phone menu
      // closes itself in it), and the router skips a prevented click.
      e.preventDefault();
      onLink(a.pathname + a.search + a.hash);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [links, onLink]);
}
