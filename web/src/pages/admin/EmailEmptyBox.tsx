import type { ReactNode } from "react";
import { cream, inkSoft, rule } from "../../lib/publicTheme";
import { quietBtn } from "./contactsUi";

/** An empty list on the Email page, with the button that gets out of it. */
export function EmailEmptyBox({ children, action, onAction }: { children: ReactNode; action: string; onAction: () => void }) {
  return (
    <div
      style={{
        border: `1px dashed ${rule}`,
        borderRadius: 10,
        padding: 28,
        textAlign: "center",
        color: inkSoft,
        background: cream,
        lineHeight: 1.5,
      }}
    >
      {children}
      <div style={{ marginTop: 14 }}>
        <button type="button" onClick={onAction} style={quietBtn}>
          {action}
        </button>
      </div>
    </div>
  );
}
