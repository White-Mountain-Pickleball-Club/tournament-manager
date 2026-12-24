import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  bg,
  bodyFontStack,
  dangerFg,
  ink,
  inkMuted,
  rule,
} from "../lib/publicTheme";

// Small accessible "More" menu (Radix DropdownMenu behaviour, our tokens):
// trigger has aria-haspopup="menu" + aria-expanded; arrow keys move between
// items, Home/End jump, Esc closes and returns focus to the trigger, and a
// click outside closes. Items are at least 44px tall.

export type ActionMenuItem =
  | { kind: "action"; label: string; onSelect: () => void; disabled?: boolean; danger?: boolean }
  | { kind: "link"; label: string; render: (props: { style: CSSProperties; onClick: () => void; role: "menuitem" }) => ReactNode }
  | { kind: "separator" };

export function ActionMenu({
  label = "More",
  items,
  triggerStyle,
  triggerClassName,
}: {
  label?: string;
  items: ActionMenuItem[];
  triggerStyle?: CSSProperties;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    // Move focus to the first item when the menu opens.
    wrapRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const els = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'),
    );
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
      return;
    }
    let next = -1;
    if (e.key === "ArrowDown") next = (i + 1) % els.length;
    else if (e.key === "ArrowUp") next = (i - 1 + els.length) % els.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = els.length - 1;
    if (next >= 0) {
      e.preventDefault();
      els[next]?.focus();
    }
  };

  return (
    <div ref={wrapRef} style={{ position: "relative", display: "inline-block" }}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={triggerStyle}
        className={triggerClassName}
      >
        {label} ▾
      </button>
      {open && (
        <div
          role="menu"
          aria-label={`${label} actions`}
          onKeyDown={onMenuKey}
          style={menuStyle}
        >
          {items.map((it, idx) => {
            if (it.kind === "separator")
              return <div key={`sep-${idx}`} role="separator" style={{ borderTop: `1px solid ${rule}`, margin: "4px 0" }} />;
            if (it.kind === "link")
              return (
                <div key={it.label} role="none">
                  {it.render({ style: itemStyle(false), onClick: () => close(false), role: "menuitem" })}
                </div>
              );
            return (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={it.disabled}
                onClick={() => {
                  close(true);
                  it.onSelect();
                }}
                style={itemStyle(!!it.danger, it.disabled)}
              >
                {it.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const menuStyle: CSSProperties = {
  position: "absolute",
  right: 0,
  top: "calc(100% + 4px)",
  zIndex: 20,
  minWidth: 180,
  background: bg,
  border: `1px solid ${rule}`,
  borderRadius: 8,
  padding: 4,
  boxShadow: "0 6px 20px rgba(20,24,31,0.15)",
};

function itemStyle(danger: boolean, disabled?: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    width: "100%",
    minHeight: 44,
    padding: "0 12px",
    boxSizing: "border-box",
    background: "transparent",
    border: "none",
    borderRadius: 6,
    textAlign: "left",
    textDecoration: "none",
    fontSize: 14,
    fontFamily: bodyFontStack,
    color: disabled ? inkMuted : danger ? dangerFg : ink,
    cursor: disabled ? "not-allowed" : "pointer",
  };
}
