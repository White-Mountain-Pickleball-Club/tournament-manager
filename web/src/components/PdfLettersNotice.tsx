import type { CSSProperties, ReactNode } from "react";
import { pdfLosesLetters } from "../lib/pdfSheet";
import { statusPanelStyle } from "../lib/publicTheme";

/** Says so when a PDF of `content` will print "?" for letters its font lacks. */
export function PdfLettersNotice({
  content,
  style,
  children,
}: {
  content: unknown;
  style?: CSSProperties;
  /** What to do about it. */
  children?: ReactNode;
}) {
  if (!pdfLosesLetters(JSON.stringify(content))) return null;
  return (
    <div role="status" style={{ ...statusPanelStyle("info"), marginBottom: 12, ...style }}>
      The PDF can't show some of the letters in these names and puts "?" in their place. {children}
    </div>
  );
}
