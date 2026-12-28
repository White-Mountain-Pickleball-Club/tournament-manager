import { useState } from "react";
import {
  bg,
  bodyFontStack,
  headingFontStack,
  ink,
  inkMuted,
  inkSoft,
  inputStyle,
  successBg,
  successFg,
} from "../lib/publicTheme";

// Paired "Open ↗" + "Copy link" buttons for a public-facing route —
// shared so an admin page that wants to hand someone a public URL
// (the public tournament page, the recap page, …) never grows its own
// copy of this (D-0049). "Open" launches a new tab so the admin keeps
// their workspace; "Copy" puts the full URL on the clipboard, with a
// brief "Copied!" flash. If the browser refuses (non-secure context,
// iframe), the address shows in a field to copy by hand.
export function PublicPageLink({
  path,
  label = "Public page ↗",
  copyLabel = "Copy link",
  tall = false,
}: {
  path: string;
  label?: string;
  copyLabel?: string;
  /** 44px-tall buttons (admin tournament home, phone tap targets). */
  tall?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [refused, setRefused] = useState(false);
  const fullUrl =
    typeof window !== "undefined" ? `${window.location.origin}${path}` : path;

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setRefused(false);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setRefused(true);
    }
  };

  return (
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      <a
        href={path}
        target="_blank"
        rel="noreferrer"
        title={`Open ${fullUrl}`}
        style={{
          padding: "8px 14px",
          background: "transparent",
          color: ink,
          textDecoration: "none",
          border: `2px solid ${ink}`,
          borderRadius: 6,
          fontSize: 13,
          fontWeight: 600,
          fontFamily: headingFontStack,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
          whiteSpace: "nowrap",
          display: "inline-flex",
          alignItems: "center",
          ...(tall ? { minHeight: 44, boxSizing: "border-box" as const } : {}),
        }}
      >
        {label}
      </a>
      <button
        onClick={onCopy}
        title={`Copy ${fullUrl}`}
        style={{
          padding: "8px 12px",
          background: copied ? successBg : bg,
          color: copied ? successFg : inkSoft,
          border: `1px solid ${copied ? successFg : inkMuted}`,
          borderRadius: 6,
          fontSize: 13,
          fontWeight: 500,
          cursor: "pointer",
          fontFamily: bodyFontStack,
          whiteSpace: "nowrap",
          ...(tall ? { minHeight: 44 } : {}),
        }}
      >
        {copied ? "Copied!" : copyLabel}
      </button>
      {refused && (
        <label role="status" style={{ flexBasis: "100%", fontSize: 13, color: inkSoft }}>
          Your browser didn't allow copying. Copy this address:
          <input
            readOnly
            value={fullUrl}
            onFocus={(e) => e.currentTarget.select()}
            style={{ ...inputStyle, boxSizing: "border-box", minHeight: 44, marginTop: 4, borderColor: inkMuted }}
          />
        </label>
      )}
    </div>
  );
}
