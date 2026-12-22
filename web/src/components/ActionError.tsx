import { useCallback, useEffect, useRef, type CSSProperties } from "react";
import { bodyFontStack, ctaSecondaryStyle, dangerBg, dangerFg } from "../lib/publicTheme";
import { OffScreenNotice } from "./OffScreenNotice";

const retryStyle: CSSProperties = {
  ...ctaSecondaryStyle,
  display: "inline-flex",
  alignItems: "center",
  minHeight: 44,
  padding: "0 14px",
  whiteSpace: "nowrap",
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
  // say it where they are too. A failed refresh (the one with a retry) lost
  // nothing and can wait.
  const refusedLate = quiet && !onRetry;
  const element = useCallback(() => box.current, []);
  // The browser's own words for "no connection" mean nothing to an organizer.
  const words = message.replace(/(TypeError: )?(Failed to fetch|Load failed|NetworkError).*$/, "Check your connection.");
  return (
    <div ref={box} style={{ scrollMarginBlock: 12 }}>
      <ErrorBox message={words} />
      {refusedLate && <OffScreenNotice message={words} element={element} failed />}
      {onRetry && (
        <button type="button" onClick={() => void onRetry()} disabled={retrying} style={{ ...retryStyle, marginTop: 8 }}>
          {retrying ? "Trying…" : "Try again"}
        </button>
      )}
    </div>
  );
}
