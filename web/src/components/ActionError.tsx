import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { bodyFontStack, ctaSecondaryStyle, dangerBg, dangerFg } from "../lib/publicTheme";

const retryStyle: CSSProperties = {
  ...ctaSecondaryStyle,
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  padding: "0 14px",
  whiteSpace: "nowrap",
};

// One place for all of them, so two at once stack: bottom left, clear of the
// Feedback button at the bottom right.
function lateHost() {
  const existing = document.getElementById("late-refusals");
  if (existing) return existing;
  const host = document.createElement("div");
  host.id = "late-refusals";
  host.style.cssText =
    "position:fixed;left:12px;bottom:12px;z-index:900;width:min(440px,calc(100vw - 24px));display:flex;flex-direction:column;gap:8px";
  document.body.append(host);
  return host;
}

const lateStyle: CSSProperties = {
  boxSizing: "border-box",
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 8,
  padding: "10px 14px",
  background: dangerBg,
  border: `1px solid ${dangerFg}`,
  borderRadius: 8,
  boxShadow: "0 4px 16px rgba(20,24,31,0.25)",
  color: dangerFg,
  fontSize: 13,
  fontFamily: bodyFontStack,
};

export function ErrorBox({ message }: { message: string }) {
  return (
    <div
      role="alert"
      style={{
        marginTop: 8,
        padding: "10px 14px",
        background: dangerBg,
        border: `1px solid ${dangerFg}`,
        borderRadius: 6,
        color: dangerFg,
        fontSize: 13,
        fontFamily: bodyFontStack,
      }}
    >
      {message}
    </div>
  );
}

// A failed action's reason. Scrolls itself into view, because the button that
// was pressed may have moved or gone.
export function ActionError({
  message,
  onRetry,
  retrying = false,
  quiet = false,
}: {
  message: string;
  onRetry?: () => Promise<void>;
  retrying?: boolean;
  // Set when the organizer has moved on: show it, but leave the page where it is.
  quiet?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!quiet) box.current?.scrollIntoView({ block: "nearest" });
  }, [message, quiet]);

  // A refusal that arrives after the organizer moved on may be off screen, so
  // say it where they are until they have seen it. A failed refresh (the one
  // with a retry) lost nothing and can wait.
  const refusedLate = quiet && !onRetry;
  const [offScreen, setOffScreen] = useState(false);
  const watching = useRef<IntersectionObserver | null>(null);
  useEffect(() => {
    if (!refusedLate || !box.current) return;
    const watcher = new IntersectionObserver(
      ([entry]) => {
        const seen = entry.intersectionRatio > 0.95;
        setOffScreen(!seen);
        if (seen) watcher.disconnect();
      },
      { threshold: [0, 0.96, 1] },
    );
    watching.current = watcher;
    watcher.observe(box.current);
    return () => watcher.disconnect();
  }, [refusedLate, message]);
  // The browser's own words for "no connection" mean nothing to an organizer.
  const words = message.replace(/(TypeError: )?(Failed to fetch|Load failed|NetworkError).*$/, "Check your connection.");
  return (
    <div ref={box} style={{ scrollMarginBlock: 12 }}>
      <ErrorBox message={words} />
      {refusedLate &&
        offScreen &&
        createPortal(
          <div className="late-refusal" style={lateStyle}>
            <span style={{ flex: "1 1 180px", overflowWrap: "anywhere" }}>{words}</span>
            <span style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={() => box.current?.scrollIntoView({ block: "center" })} style={retryStyle}>
              Show
            </button>
            <button type="button" onClick={() => {
                watching.current?.disconnect();
                setOffScreen(false);
              }} style={retryStyle}>
              Dismiss
            </button>
            </span>
          </div>,
          lateHost(),
        )}
      {onRetry && (
        <button type="button" onClick={() => void onRetry()} disabled={retrying} style={{ ...retryStyle, marginTop: 8 }}>
          {retrying ? "Trying…" : "Try again"}
        </button>
      )}
    </div>
  );
}
