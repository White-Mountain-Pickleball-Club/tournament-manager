import { useEffect, useRef, type CSSProperties } from "react";
import { bodyFontStack, ctaSecondaryStyle, dangerBg, dangerFg } from "../lib/publicTheme";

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
  return (
    <div ref={box} style={{ scrollMarginBlock: 12 }}>
      {/* The browser's own words for "no connection" mean nothing to an organizer. */}
      <ErrorBox message={message.replace(/(TypeError: )?(Failed to fetch|Load failed|NetworkError).*$/, "Check your connection.")} />
      {onRetry && (
        <button type="button" onClick={() => void onRetry()} disabled={retrying} style={{ ...retryStyle, marginTop: 8 }}>
          {retrying ? "Trying…" : "Try again"}
        </button>
      )}
    </div>
  );
}
