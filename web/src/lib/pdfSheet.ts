import type { PDFDocument, PDFFont, PDFPage, RGB } from "pdf-lib";
import { fmtDateRange, type ReportHeader } from "./tournamentSummary";
import {
  ink,
  inkSoft,
  inkMuted,
  bg,
  cream,
  creamDeep,
  rule,
  ruleSoft,
  courtRed,
  successFg,
  warnBg,
  warnFg,
  dangerBg,
  dangerFg,
} from "./publicTheme";

// The drawing kit behind the club's PDF sheets (the end-of-tournament summary
// and the registration status sheet): US Letter pages, a cursor, wrapping,
// masthead, number tiles and "Page n of N" footers. pdf-lib is imported
// dynamically so it stays out of the main bundle.

// ── Page geometry (points; 72/in) ────────────────────────────────────
export const PAGE_W = 612; // US Letter
export const PAGE_H = 792;
export const MARGIN = 36; // 0.5in
export const CONTENT_W = PAGE_W - MARGIN * 2; // 540
export const FOOTER_H = 18; // strip above the bottom margin for "Page n of N"
export const CONTENT_BOTTOM = MARGIN + FOOTER_H;
export const TOP = PAGE_H - MARGIN;

export type Fonts = { regular: PDFFont; bold: PDFFont };

export type Colors = {
  ink: RGB;
  inkSoft: RGB;
  inkMuted: RGB;
  bg: RGB;
  cream: RGB;
  creamDeep: RGB;
  rule: RGB;
  ruleSoft: RGB;
  courtRed: RGB;
  successFg: RGB;
  warnBg: RGB;
  warnFg: RGB;
  dangerBg: RGB;
  dangerFg: RGB;
  white: RGB;
};

// A blank document with the club's fonts, colors and PDF details set.
export async function createSheet(meta: { title: string; subject: string; author: string }): Promise<Sheet> {
  const lib = await import("pdf-lib");

  const doc = await lib.PDFDocument.create();
  doc.setTitle(meta.title);
  doc.setAuthor(meta.author);
  doc.setSubject(meta.subject);
  doc.setCreator("Bert & Erne");
  doc.setProducer("Bert & Erne · pdf-lib");
  doc.setCreationDate(new Date());
  doc.setModificationDate(new Date());

  const fonts: Fonts = {
    regular: await doc.embedFont(lib.StandardFonts.Helvetica),
    bold: await doc.embedFont(lib.StandardFonts.HelveticaBold),
  };
  const hex = (h: string): RGB => {
    const n = parseInt(h.replace("#", ""), 16);
    return lib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  };
  const colors: Colors = {
    ink: hex(ink),
    inkSoft: hex(inkSoft),
    inkMuted: hex(inkMuted),
    bg: hex(bg),
    cream: hex(cream),
    creamDeep: hex(creamDeep),
    rule: hex(rule),
    ruleSoft: hex(ruleSoft),
    courtRed: hex(courtRed),
    successFg: hex(successFg),
    warnBg: hex(warnBg),
    warnFg: hex(warnFg),
    dangerBg: hex(dangerBg),
    dangerFg: hex(dangerFg),
    white: lib.rgb(1, 1, 1),
  };
  return new Sheet(doc, fonts, colors);
}

// Copy onto a plain ArrayBuffer so callers can hand the bytes straight
// to `new Blob([...])` under TS's stricter typed-array generics.
export async function saveSheet(s: Sheet): Promise<Uint8Array<ArrayBuffer>> {
  const saved = await s.doc.save();
  const out = new Uint8Array(saved.byteLength);
  out.set(saved);
  return out;
}

// "nh-baners-2026-09-15-summary.pdf" — kebab tournament name, a local
// calendar day, and what the file is.
export function sheetFilename(tournamentName: string, day: Date, suffix: string): string {
  const slug = slugify(tournamentName) || "tournament";
  const date = Number.isNaN(day.getTime())
    ? ""
    : `-${day.getFullYear()}-${pad2(day.getMonth() + 1)}-${pad2(day.getDate())}`;
  return `${slug}${date}-${suffix}.pdf`;
}

export function slugify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

// ── Text encoding ────────────────────────────────────────────────────
// The standard 14 fonts only speak WinAnsi. Anything else (emoji in a
// team name, the narrow no-break space Intl puts before "AM") would make
// pdf-lib throw, so every string passes through here first: keep what
// WinAnsi has, decompose accented / compatibility characters to a
// printable base, and drop symbols. A letter with no base here (Cyrillic,
// Chinese) becomes "?", so a name never vanishes; `pdfLosesLetters` lets the
// page say so.

// Latin letters Unicode doesn't decompose.
const LATIN: Record<string, string> = { Ł: "L", ł: "l", Đ: "D", đ: "d", ı: "i", Ħ: "H", ħ: "h", Ŧ: "T", ŧ: "t", Ŋ: "N", ŋ: "n", ẞ: "SS", Ə: "E", ə: "e", ʻ: "'", ʼ: "'" };

export function pdfLosesLetters(s: string): boolean {
  return [...s].some((ch) => /\p{L}/u.test(ch) && clean(ch) === "?");
}

export const WINANSI_EXTRA = new Set(
  "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".split("").map((c) => c.codePointAt(0) as number),
);

export function encodable(cp: number): boolean {
  return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || WINANSI_EXTRA.has(cp);
}

export function clean(s: string): string {
  let out = "";
  for (const ch of s) {
    const cp = ch.codePointAt(0) as number;
    if (cp === 0x0a) {
      out += "\n";
      continue;
    }
    if (cp === 0x09 || cp === 0x0d) {
      out += " ";
      continue;
    }
    if (encodable(cp)) {
      out += ch;
      continue;
    }
    if (cp === 0x2b50 || cp === 0x2605) {
      out += "*"; // ⭐ / ★ home-club mark — Helvetica has no star glyph
      continue;
    }
    if (cp === 0xfe0f) continue; // emoji variation selector
    if (cp === 0x2192 || cp === 0x27a1) {
      out += "-"; // → (never used by our own copy, but a team name might)
      continue;
    }
    const base =
      LATIN[ch] ?? [...ch.normalize("NFKD")].filter((part) => encodable(part.codePointAt(0) as number)).join("");
    out += base || (/\p{L}/u.test(ch) ? "?" : "");
  }
  return out;
}

// Greedy word wrap; a single word wider than the column is broken by
// character so a long unbroken team name can't run off the page.
export function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  const width = (s: string) => font.widthOfTextAtSize(s, size);
  for (const para of clean(text).split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push("");
      continue;
    }
    let line = "";
    for (const w of words) {
      const candidate = line ? `${line} ${w}` : w;
      if (width(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) out.push(line);
      if (width(w) <= maxWidth) {
        line = w;
        continue;
      }
      let chunk = "";
      for (const ch of w) {
        if (chunk === "" || width(chunk + ch) <= maxWidth) chunk += ch;
        else {
          out.push(chunk);
          chunk = ch;
        }
      }
      line = chunk;
    }
    out.push(line);
  }
  return out;
}

// Cut a single line down to fit, with an ellipsis.
export function truncate(text: string, font: PDFFont, size: number, maxWidth: number): string {
  let s = clean(text);
  if (font.widthOfTextAtSize(s, size) <= maxWidth) return s;
  while (s.length > 1 && font.widthOfTextAtSize(`${s}…`, size) > maxWidth) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

// ── Type scale (mirrors the on-screen sheet, in points) ──────────────
export const EYEBROW = { size: 8, lh: 12, tracking: 1.1 };
export const LABEL = { size: 7, lh: 10, tracking: 0.7 }; // tile / highlight / th
export const TITLE = { size: 24, lh: 27 };
export const H2 = { size: 12.5, lh: 16, tracking: 0.6 };
export const BODY = { size: 10.5, lh: 15 };
export const SMALL = { size: 9, lh: 12 };
export const FINE = { size: 8, lh: 11 };

// ── Sheet: pages, cursor, primitives ─────────────────────────────────

export class Sheet {
  readonly doc: PDFDocument;
  readonly fonts: Fonts;
  readonly c: Colors;
  readonly pages: PDFPage[] = [];
  page!: PDFPage;
  // PDF y-coordinate of the top of the next block (decreases as we go).
  y = TOP;

  constructor(doc: PDFDocument, fonts: Fonts, c: Colors) {
    this.doc = doc;
    this.fonts = fonts;
    this.c = c;
    this.newPage();
  }

  newPage(): void {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);
    this.y = TOP;
  }

  get remaining(): number {
    return this.y - CONTENT_BOTTOM;
  }

  get atTop(): boolean {
    return this.y >= TOP;
  }

  // Start a new page unless `h` fits (a block taller than a whole page
  // is drawn anyway — callers that can flow line-by-line do so instead).
  ensure(h: number): void {
    if (h > this.remaining && !this.atTop) this.newPage();
  }

  space(h: number): void {
    this.y -= h;
  }

  // Baseline for a line of `size` type centred in a `lh`-tall line box
  // whose top edge is `top`.
  static baseline(top: number, size: number, lh: number): number {
    return top - lh / 2 - size * 0.3;
  }

  text(
    s: string,
    x: number,
    baseline: number,
    size: number,
    font: PDFFont,
    color: RGB,
    align: "left" | "right" = "left",
  ): void {
    const str = clean(s);
    if (!str) return;
    const dx = align === "right" ? font.widthOfTextAtSize(str, size) : 0;
    this.page.drawText(str, { x: x - dx, y: baseline, size, font, color });
  }

  // Letter-spaced uppercase label (pdf-lib has no character spacing, so
  // glyphs are placed one at a time). Used only for the small caps
  // labels so body copy stays a single selectable run.
  tracked(s: string, x: number, baseline: number, size: number, font: PDFFont, color: RGB, tracking: number): void {
    let cx = x;
    for (const ch of clean(s).toUpperCase()) {
      this.page.drawText(ch, { x: cx, y: baseline, size, font, color });
      cx += font.widthOfTextAtSize(ch, size) + tracking;
    }
  }

  trackedWidth(s: string, size: number, font: PDFFont, tracking: number): number {
    const str = clean(s).toUpperCase();
    return font.widthOfTextAtSize(str, size) + tracking * Math.max(0, str.length - 1);
  }

  // Draw pre-wrapped lines from `top`; returns the height used.
  lines(lines: string[], x: number, top: number, size: number, lh: number, font: PDFFont, color: RGB): number {
    let t = top;
    for (const line of lines) {
      this.text(line, x, Sheet.baseline(t, size, lh), size, font, color);
      t -= lh;
    }
    return lines.length * lh;
  }

  // Draw wrapped lines at the cursor, breaking pages between lines.
  flow(lines: string[], x: number, size: number, lh: number, font: PDFFont, color: RGB): void {
    for (const line of lines) {
      this.ensure(lh);
      this.text(line, x, Sheet.baseline(this.y, size, lh), size, font, color);
      this.y -= lh;
    }
  }

  hr(top: number, thickness: number, color: RGB, x = MARGIN, w = CONTENT_W): void {
    this.page.drawLine({
      start: { x, y: top - thickness / 2 },
      end: { x: x + w, y: top - thickness / 2 },
      thickness,
      color,
    });
  }

  // Rounded card: `top` is the top edge; fill may be omitted for a
  // border-only box.
  card(x: number, top: number, w: number, h: number, r: number, fill: RGB | undefined, border: RGB, borderWidth = 0.75): void {
    this.page.drawSvgPath(roundedRectPath(w, h, r), {
      x,
      y: top,
      color: fill,
      borderColor: border,
      borderWidth,
    });
  }

  // Small uppercase pill (medal badge, "not final" marker). Returns width.
  pill(label: string, x: number, top: number, minW: number, fill: RGB, fg: RGB, border: RGB): number {
    const size = LABEL.size;
    const tw = this.trackedWidth(label, size, this.fonts.bold, LABEL.tracking);
    const w = Math.max(minW, tw + 12);
    const h = 13;
    this.card(x, top, w, h, 2.5, fill, border, 0.6);
    this.tracked(label, x + (w - tw) / 2, top - h + 3.6, size, this.fonts.bold, fg, LABEL.tracking);
    return w;
  }
}

export function roundedRectPath(w: number, h: number, r: number): string {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  return (
    `M ${rr} 0 H ${w - rr} A ${rr} ${rr} 0 0 1 ${w} ${rr} V ${h - rr} ` +
    `A ${rr} ${rr} 0 0 1 ${w - rr} ${h} H ${rr} A ${rr} ${rr} 0 0 1 0 ${h - rr} ` +
    `V ${rr} A ${rr} ${rr} 0 0 1 ${rr} 0 Z`
  );
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function fmtTime(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

// A block that has been measured but not yet drawn — lets rows of cards
// be sized (tallest wins) and page-broken as a unit before any ink hits
// the page.
export type Block = { height: number; draw: (top: number) => void };

// Section heading; keeps the heading with its first block.
export function sectionTitle(s: Sheet, title: string, firstBlockHeight: number): void {
  const gapAfter = 8;
  s.ensure(H2.lh + gapAfter + firstBlockHeight);
  s.tracked(title, MARGIN, Sheet.baseline(s.y, H2.size, H2.lh), H2.size, s.fonts.bold, s.c.ink, H2.tracking);
  s.y -= H2.lh + gapAfter;
}

// ── Masthead ─────────────────────────────────────────────────────────

export function drawMasthead(s: Sheet, header: ReportHeader, eyebrow: string): void {
  const { regular, bold } = s.fonts;
  s.tracked(eyebrow, MARGIN, Sheet.baseline(s.y, EYEBROW.size, EYEBROW.lh), EYEBROW.size, bold, s.c.successFg, EYEBROW.tracking);
  s.y -= EYEBROW.lh + 2;

  s.flow(wrap(header.tournamentName, bold, TITLE.size, CONTENT_W), MARGIN, TITLE.size, TITLE.lh, bold, s.c.ink);
  s.y -= 4;

  const when = fmtDateRange(header.startsAt, header.endsAt) + (header.venueName ? ` · ${header.venueName}` : "");
  s.flow(wrap(when, regular, 11, CONTENT_W), MARGIN, 11, 15, regular, s.c.inkSoft);
  if (header.venueAddress) {
    s.flow(wrap(header.venueAddress, regular, 10, CONTENT_W), MARGIN, 10, 13, regular, s.c.inkMuted);
  }
  s.y -= 4;
  s.flow(wrap(`Prepared by ${header.orgName}`, regular, SMALL.size, CONTENT_W), MARGIN, SMALL.size, SMALL.lh, regular, s.c.inkMuted);

  s.y -= 8;
  s.hr(s.y, 2.25, s.c.ink);
  s.y -= 2.25 + 16;
}

// ── By the numbers ───────────────────────────────────────────────────

export type Tile = { label: string; value: string; sub?: string };

export function drawTiles(s: Sheet, title: string, tiles: Tile[], cols = 4): void {
  const { regular, bold } = s.fonts;
  const gap = 8;
  const tileW = (CONTENT_W - gap * (cols - 1)) / cols;
  const pad = 9;
  const innerW = tileW - pad * 2;
  const VALUE = { size: 19, lh: 22 };
  const SUB = { size: 8.5, lh: 11 };

  const rows: Block[] = [];
  for (let i = 0; i < tiles.length; i += cols) {
    const row = tiles.slice(i, i + cols).map((t) => {
      const valueLines = wrap(t.value, bold, VALUE.size, innerW);
      const subLines = t.sub ? wrap(t.sub, regular, SUB.size, innerW) : [];
      const height = pad + valueLines.length * VALUE.lh + 3 + LABEL.lh + (subLines.length ? 1 + subLines.length * SUB.lh : 0) + pad - 1;
      return { t, valueLines, subLines, height };
    });
    const rowH = Math.max(...row.map((r) => r.height));
    rows.push({
      height: rowH,
      draw: (top) => {
        row.forEach((r, col) => {
          const x = MARGIN + col * (tileW + gap);
          s.card(x, top, tileW, rowH, 6, s.c.white, s.c.rule);
          let t = top - pad;
          t -= s.lines(r.valueLines, x + pad, t, VALUE.size, VALUE.lh, bold, s.c.ink);
          t -= 3;
          s.tracked(r.t.label, x + pad, Sheet.baseline(t, LABEL.size, LABEL.lh), LABEL.size, bold, s.c.inkSoft, LABEL.tracking);
          t -= LABEL.lh;
          if (r.subLines.length) {
            t -= 1;
            s.lines(r.subLines, x + pad, t, SUB.size, SUB.lh, regular, s.c.inkMuted);
          }
        });
      },
    });
  }

  sectionTitle(s, title, rows[0]?.height ?? 0);
  rows.forEach((row, i) => {
    if (i > 0) s.y -= gap;
    s.ensure(row.height);
    row.draw(s.y);
    s.y -= row.height;
  });
  s.y -= 22;
}

// Second pass once every page exists: "Page n of N" plus the running
// title in the footer strip.
export function drawPageFooters(s: Sheet, running: string): void {
  const { regular } = s.fonts;
  const size = 7.5;
  const total = s.pages.length;
  const base = MARGIN + 4;
  s.pages.forEach((page, i) => {
    const label = `Page ${i + 1} of ${total}`;
    const labelW = regular.widthOfTextAtSize(label, size);
    page.drawLine({
      start: { x: MARGIN, y: CONTENT_BOTTOM - 4 },
      end: { x: MARGIN + CONTENT_W, y: CONTENT_BOTTOM - 4 },
      thickness: 0.5,
      color: s.c.ruleSoft,
    });
    page.drawText(label, { x: MARGIN + CONTENT_W - labelW, y: base, size, font: regular, color: s.c.inkMuted });
    const line = truncate(running, regular, size, CONTENT_W - labelW - 16);
    if (line) page.drawText(line, { x: MARGIN, y: base, size, font: regular, color: s.c.inkMuted });
  });
}
