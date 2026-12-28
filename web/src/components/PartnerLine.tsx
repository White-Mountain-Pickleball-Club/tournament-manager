import { inkSoft } from "../lib/publicTheme";

// The line under a doubles player who has no confirmed partner (lib/partnerLine).
export function PartnerLine({ text }: { text: string }) {
  return (
    <div
      style={{
        fontSize: 12,
        fontWeight: 400,
        color: inkSoft,
        marginTop: 2,
        overflowWrap: "anywhere",
      }}
    >
      {text}
    </div>
  );
}
