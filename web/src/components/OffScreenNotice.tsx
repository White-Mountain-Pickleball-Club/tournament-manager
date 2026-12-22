import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { bodyFontStack, ctaSecondaryStyle, dangerBg, dangerFg, ink, inkMuted } from "../lib/publicTheme";

const buttonStyle: CSSProperties = {
  ...ctaSecondaryStyle,
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  padding: "0 14px",
  whiteSpace: "nowrap",
};

// One place for all of them, so two at once stack: bottom left, clear of the
// Feedback button at the bottom right.
function noticeHost() {
  const existing = document.getElementById("off-screen-notices");
  if (existing) return existing;
  const host = document.createElement("div");
  host.id = "off-screen-notices";
  host.style.cssText =
    "position:fixed;left:12px;bottom:12px;z-index:900;width:min(440px,calc(100vw - 24px));display:flex;flex-direction:column;gap:8px;max-height:60vh;overflow-y:auto";
  document.body.append(host);
  // Room to scroll the end of the page clear of the notices. It only ever
  // grows: taking it away would slide the page under the organizer's finger.
  let room = 0;
  new ResizeObserver(() => {
    if (host.offsetHeight === 0) return;
    room = Math.max(room, host.offsetHeight + 24);
    document.body.style.paddingBottom = `${room}px`;
  }).observe(host);
  return host;
}

// The result of an action that finished after the organizer scrolled away from
// it. Shown at the foot of the screen while `element` is off screen, and gone
// for good once it has been seen or dismissed. With no `element` there is
// nothing left to show (a deleted row), so it is said for ten seconds, or
// until dismissed when it is a refusal.
export function OffScreenNotice({
  message,
  element,
  failed = false,
  onDone,
}: {
  message: string;
  element?: () => HTMLElement | null;
  failed?: boolean;
  onDone?: () => void;
}) {
  const [open, setOpen] = useState(!element);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (done) return;
    if (!element) {
      if (failed) return; // a reason nothing else on the page gives
      const timer = setTimeout(() => setDone(true), 10_000);
      return () => clearTimeout(timer);
    }
    const el = element();
    if (!el) return;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        // All of its height, or as much as the screen can hold. Not its width:
        // a table row can be wider than a phone.
        const seen =
          entry.intersectionRect.height > entry.boundingClientRect.height * 0.95 || entry.intersectionRect.height > (entry.rootBounds?.height ?? Infinity) * 0.6;
        setOpen(!seen);
        if (seen) setDone(true);
      },
      { threshold: Array.from({ length: 101 }, (_, i) => i / 100) },
    );
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [element, done, failed]);
  const finished = useRef(onDone);
  useEffect(() => {
    if (done) finished.current?.();
  }, [done]);
  if (!open || done) return null;
  return createPortal(
    <div
      className="off-screen-notice"
      role={!failed ? "status" : element ? undefined : "alert"}
      style={{
        boxSizing: "border-box",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
        padding: "10px 14px",
        background: failed ? dangerBg : "#ffffff",
        border: `1px solid ${failed ? dangerFg : inkMuted}`,
        borderRadius: 8,
        boxShadow: "0 4px 16px rgba(20,24,31,0.25)",
        color: failed ? dangerFg : ink,
        fontSize: 13,
        fontFamily: bodyFontStack,
      }}
    >
      <span style={{ flex: "1 1 180px", overflowWrap: "anywhere" }}>{message}</span>
      <span style={{ display: "flex", gap: 8 }}>
        {element && <button type="button" onClick={() => {
            element()?.scrollIntoView({ block: "center" });
            setDone(true);
          }} style={buttonStyle}>
          Show
        </button>}
        <button type="button" onClick={() => setDone(true)} style={buttonStyle}>
          Dismiss
        </button>
      </span>
    </div>,
    noticeHost(),
  );
}
