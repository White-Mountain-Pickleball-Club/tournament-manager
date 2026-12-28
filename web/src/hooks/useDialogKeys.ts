import { useEffect, useRef, type RefObject } from "react";

// Keyboard behavior every page-level dialog needs: focus moves in when it
// opens, Tab stays inside, Esc closes only it, and focus goes back on close.
// Listens in the capture phase and stops there, so a page's own key handling
// (the sign-up card has a Tab trap, and Esc there discards the sign-up)
// never acts on a key meant for the dialog.
let handedOn: HTMLElement | null = null;
export function useDialogKeys(
  dialog: RefObject<HTMLElement | null>,
  open: boolean,
  onEscape: () => void,
  /** Where focus goes on close, when the button that opened it was replaced. */
  returnTo?: RefObject<HTMLElement | null>,
) {
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  });
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const el = dialog.current;
      if (!el || (e.key !== "Escape" && e.key !== "Tab")) return;
      e.stopPropagation();
      if (e.key === "Escape") {
        escape.current();
        return;
      }
      const all = el.querySelectorAll<HTMLElement>(
        "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
      );
      const first = all[0];
      const last = all[all.length - 1];
      const at = document.activeElement;
      const inside = el.contains(at) && at !== el;
      if (!inside || at === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      requestAnimationFrame(() => {
        const behind = opener?.isConnected && opener !== document.body ? opener : handedOn;
        const to = returnTo?.current ?? behind;
        // Another dialog took over: leave focus there, and let it give focus
        // back to the button behind both when it closes.
        const taken = document.activeElement?.closest('[aria-modal="true"]');
        if (taken && !taken.contains(to)) handedOn = behind;
        else {
          handedOn = null;
          to?.focus();
        }
      });
    };
  }, [open, dialog, returnTo]);
}
