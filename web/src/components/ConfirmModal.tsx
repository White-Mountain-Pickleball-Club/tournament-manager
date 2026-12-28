import {
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useDialogKeys } from "../hooks/useDialogKeys";
import { bodyFontStack } from "../lib/publicTheme";

// Shared confirmation modal — every "are you sure?" prompt in the app
// goes through this. Native window.confirm/alert/prompt are explicitly
// banned (see docs/DESIGN_PREFERENCES.md): native chrome breaks the
// app's visual language, blocks the JS event loop, and can't carry
// rich copy / multi-line bodies.
//
// Pass `destructive={false}` for non-destructive confirmations (apply
// changes, etc.) — flips the primary button from red to blue.
export function ConfirmModal({
  title,
  body,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive = true,
  alternate,
  returnTo,
  onCancel,
  onConfirm,
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  // A second way to go ahead, shown between Cancel and the main button.
  alternate?: { label: string; onClick: () => void | Promise<void> };
  // Where focus goes on close, when that isn't the button that opened it.
  returnTo?: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  // Which button is working, so only that one says so.
  const [working, setWorking] = useState<"confirm" | "alternate" | null>(null);
  const busy = working !== null;

  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogKeys(dialogRef, true, () => {
    if (!busy) onCancel();
  }, returnTo);

  const act = async (which: "confirm" | "alternate", fn: () => void | Promise<void>) => {
    setWorking(which);
    try {
      await fn();
    } finally {
      setWorking(null);
    }
  };

  // Drawn at page level: inside the raised sign-up card (transformed) the scrim
  // and dialog would be pinned to the card, which can be off screen (#1417).
  return createPortal(
    <div
      style={overlayStyle}
      onClick={(e) => {
        // Backdrop click cancels.
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        style={modalStyle}
      >
        <h2
          id="confirm-modal-title"
          style={{
            margin: "0 0 12px",
            fontSize: 16,
            fontWeight: 600,
          }}
        >
          {title}
        </h2>
        <div style={{ fontSize: 13, color: "#444", lineHeight: 1.5 }}>
          {body}
        </div>
        <div
          style={{
            marginTop: 20,
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            justifyContent: "flex-end",
          }}
        >
          <button
            onClick={onCancel}
            disabled={busy}
            style={secondaryBtn(busy)}
          >
            {cancelLabel}
          </button>
          {alternate && (
            <button
              onClick={() => act("alternate", alternate.onClick)}
              disabled={busy}
              style={secondaryBtn(busy)}
            >
              {working === "alternate" ? "Working…" : alternate.label}
            </button>
          )}
          <button
            onClick={() => act("confirm", onConfirm)}
            disabled={busy}
            style={
              destructive ? destructiveBtn(busy) : primaryBtn(busy)
            }
          >
            {working === "confirm" ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const overlayStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "var(--overlay)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 16,
  zIndex: 1500, // over the Need help? button (1400)
  fontFamily: bodyFontStack,
};

const modalStyle: CSSProperties = {
  background: "var(--surface)",
  borderRadius: 8,
  padding: 24,
  outline: "none",
  boxSizing: "border-box",
  maxWidth: 480,
  width: "100%",
  // Taller than the screen (large text, a short phone): scroll, so its buttons stay reachable.
  maxHeight: "calc(100dvh - 32px)",
  overflowY: "auto",
  boxShadow: "0 10px 40px rgba(0, 0, 0, 0.2)",
};

// 44px minimum on all three: these buttons measured 34px tall, under the
// touch floor, and this modal is where the app asks for destructive
// confirmations. Fixed here so every confirm in the app clears it.
function primaryBtn(busy: boolean): CSSProperties {
  return {
    padding: "11px 16px",
    minHeight: 44,
    background: busy ? "var(--text-subtle)" : "var(--primary)",
    color: "var(--primary-contrast)",
    border: "none",
    borderRadius: 6,
    fontSize: 13,
    fontWeight: 500,
    cursor: busy ? "not-allowed" : "pointer",
    fontFamily: "inherit",
  };
}

function destructiveBtn(busy: boolean): CSSProperties {
  return {
    padding: "11px 16px",
    minHeight: 44,
    background: busy ? "var(--text-subtle)" : "var(--danger)",
    color: "var(--primary-contrast)",
    border: "none",
    borderRadius: 6,
    fontSize: 13,
    fontWeight: 500,
    cursor: busy ? "not-allowed" : "pointer",
    fontFamily: "inherit",
  };
}

function secondaryBtn(busy: boolean): CSSProperties {
  return {
    padding: "11px 16px",
    minHeight: 44,
    background: "var(--surface)",
    color: "var(--text-muted)",
    border: "1px solid var(--border-strong)",
    borderRadius: 6,
    fontSize: 13,
    cursor: busy ? "not-allowed" : "pointer",
    fontFamily: "inherit",
    opacity: busy ? 0.6 : 1,
  };
}
