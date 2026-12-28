import { rule } from "../lib/publicTheme";

/** A paper sheet that is still loading. */
export function SheetSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      style={{
        display: "grid",
        gap: 16,
        maxWidth: 820,
        minHeight: 480,
        alignContent: "start",
        padding: "clamp(18px, 4vw, 36px)",
        border: `1px solid ${rule}`,
        borderRadius: 12,
        background: "#fff",
      }}
    >
      {[60, 90, 40, 100, 100, 100].map((w, i) => (
        <div key={i} style={{ width: `${w}%`, height: 20, borderRadius: 6, background: rule }} />
      ))}
    </div>
  );
}
