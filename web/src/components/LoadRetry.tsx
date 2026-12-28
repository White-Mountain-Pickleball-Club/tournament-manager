import { ctaSecondaryStyle, statusPanelStyle } from "../lib/publicTheme";

/** A load that failed, with a retry that shows it was pressed. */
export function LoadRetry({
  text,
  onRetry,
  retrying,
}: {
  text: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  return (
    <div role="alert" style={{ ...statusPanelStyle("danger"), marginBottom: 12 }}>
      {text}
      <button
        type="button"
        onClick={() => {
          if (!retrying) onRetry();
        }}
        // Not `disabled`: that would drop keyboard focus mid-retry.
        aria-disabled={retrying}
        style={{
          ...ctaSecondaryStyle,
          display: "block",
          minHeight: 44,
          marginTop: 10,
          ...(retrying && { opacity: 0.6, cursor: "not-allowed" }),
        }}
      >
        {retrying ? "Trying again…" : "Try again"}
      </button>
    </div>
  );
}
