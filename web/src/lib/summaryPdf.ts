import type { RGB } from "pdf-lib";
import {
  fmtDay,
  fmtMinutes,
  type EventResult,
  type Highlight,
  type Podium,
  type ReportHeader,
  type TournamentSummary,
} from "./tournamentSummary";
import {
  BODY,
  CONTENT_BOTTOM,
  CONTENT_W,
  EYEBROW,
  FINE,
  LABEL,
  MARGIN,
  SMALL,
  TOP,
  Sheet,
  clean,
  createSheet,
  drawMasthead,
  drawPageFooters,
  drawTiles,
  fmtTime,
  plural,
  saveSheet,
  sectionTitle,
  sheetFilename,
  truncate,
  wrap,
  type Block,
  type Tile,
} from "./pdfSheet";


// The end-of-tournament summary as a real PDF — the same content the
// on-screen TournamentSummaryReport shows (masthead, note, tiles,
// podiums, highlights, day-by-day), laid out with pdf-lib so the file can
// be attached to an email without going through the browser's print
// dialog. Text-based (selectable), US Letter, half-inch margins, cards
// that never split across a page break, "Page n of N" footers.
//
// pdf-lib is imported dynamically so it stays out of the main bundle —
// only the summary page ever pays for it.


export async function renderSummaryPdf(input: {
  header: ReportHeader;
  summary: TournamentSummary;
  note: string;
}): Promise<Uint8Array<ArrayBuffer>> {
  const { header, summary, note } = input;
  const sheet = await createSheet({
    title: `${header.tournamentName} — Tournament summary`,
    subject: "End-of-tournament summary report",
    author: header.orgName,
  });

  drawMasthead(sheet, header, "Tournament summary");
  if (note.trim()) drawNote(sheet, note.trim());
  drawTiles(sheet, "By the numbers", tilesFor(summary));
  drawBrackets(sheet, summary.events, summary.homeClub);
  if (summary.highlights.length > 0) drawHighlights(sheet, summary.highlights);
  if (summary.days.length > 0) drawDays(sheet, summary);
  drawClosing(sheet, header, summary);
  drawPageFooters(sheet, `${header.tournamentName} · Tournament summary`);
  return saveSheet(sheet);
}

export function summaryPdfFilename(header: ReportHeader): string {
  return sheetFilename(header.tournamentName, new Date(header.startsAt), "summary");
}

// Browser-safe base64 (for an email attachment payload). Chunked so a
// multi-megabyte PDF never hits the argument-count limit that a single
// `String.fromCharCode(...bytes)` would.
export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    binary += String.fromCharCode.apply(null, slice as unknown as number[]);
  }
  return btoa(binary);
}
// ── Note from the tournament director ────────────────────────────────

function drawNote(s: Sheet, note: string): void {
  const { regular, bold } = s.fonts;
  const padX = 11;
  const padY = 10;
  const innerW = CONTENT_W - padX * 2;
  const lines = wrap(note, regular, BODY.size, innerW);
  const textH = lines.length * BODY.lh;
  const boxH = padY + EYEBROW.lh + 3 + textH + padY;

  if (boxH <= TOP - CONTENT_BOTTOM) {
    s.ensure(boxH);
    const top = s.y;
    s.card(MARGIN, top, CONTENT_W, boxH, 6, s.c.cream, s.c.ruleSoft);
    s.tracked("A note from your tournament director", MARGIN + padX, Sheet.baseline(top - padY, EYEBROW.size, EYEBROW.lh), EYEBROW.size, bold, s.c.courtGreen, EYEBROW.tracking);
    s.lines(lines, MARGIN + padX, top - padY - EYEBROW.lh - 3, BODY.size, BODY.lh, regular, s.c.ink);
    s.y = top - boxH;
  } else {
    // A note longer than a page can't sit in one card — flow it plain.
    s.ensure(EYEBROW.lh + BODY.lh * 2);
    s.tracked("A note from your tournament director", MARGIN, Sheet.baseline(s.y, EYEBROW.size, EYEBROW.lh), EYEBROW.size, bold, s.c.courtGreen, EYEBROW.tracking);
    s.y -= EYEBROW.lh + 3;
    s.flow(lines, MARGIN, BODY.size, BODY.lh, regular, s.c.ink);
  }
  s.y -= 18;
}

// ── By the numbers ───────────────────────────────────────────────────

// Same tile set as TournamentSummaryReport.
function tilesFor(summary: TournamentSummary): Tile[] {
  const h = summary.headline;
  const scoredEverything = h.matchesPlayed === h.matchesTotal;
  const tiles: Tile[] = [
    { label: "Players", value: h.players.toLocaleString() },
    { label: "Teams", value: h.teams.toLocaleString() },
    {
      label: "Brackets",
      value: h.events.toLocaleString(),
      sub: h.eventsDecided < h.events ? `${h.eventsDecided} decided` : undefined,
    },
    {
      label: "Matches played",
      value: h.matchesPlayed.toLocaleString(),
      sub: scoredEverything ? undefined : `of ${h.matchesTotal.toLocaleString()} scheduled`,
    },
    { label: "Points scored", value: h.pointsScored.toLocaleString() },
    { label: "Medals awarded", value: h.medalsAwarded.toLocaleString() },
  ];
  if (h.days > 0) {
    tiles.push({
      label: h.days === 1 ? "Hours of play" : "Days of play",
      value: h.days === 1 ? fmtMinutes(h.playMinutes) : String(h.days),
      sub: h.days === 1 ? undefined : `${fmtMinutes(h.playMinutes)} of play`,
    });
  }
  if (h.courtsUsed > 0) {
    tiles.push({ label: "Courts used", value: String(h.courtsUsed) });
  }
  return tiles;
}

// ── Brackets & winners ───────────────────────────────────────────────

function medalPalette(s: Sheet, place: Podium["place"]): { fill: RGB; fg: RGB; border: RGB; label: string } {
  switch (place) {
    case "gold":
      return { fill: s.c.warnBg, fg: s.c.warnFg, border: s.c.creamDeep, label: "Gold" };
    case "silver":
      return { fill: s.c.bg, fg: s.c.inkSoft, border: s.c.rule, label: "Silver" };
    case "bronze":
      return { fill: s.c.dangerBg, fg: s.c.dangerFg, border: s.c.courtRed, label: "Bronze" };
  }
}

function layoutEventCard(s: Sheet, e: EventResult): Block {
  const { regular, bold } = s.fonts;
  const padX = 11;
  const padY = 9;
  const innerW = CONTENT_W - padX * 2;
  const NAME = { size: 12, lh: 15 };
  const TEAM = { size: 10.5, lh: 13.5 };
  const BADGE_W = 52;
  const BADGE_H = 13;

  const meta =
    `${plural(e.teamCount, "team")} · ${plural(e.playerCount, "player")} · ${plural(e.matchesPlayed, "match", "matches")}` +
    (e.matchesPlayed < e.matchesTotal ? ` of ${e.matchesTotal}` : "") +
    (e.pointsScored > 0 ? ` · ${e.pointsScored.toLocaleString()} pts` : "");
  const metaW = regular.widthOfTextAtSize(clean(meta), SMALL.size);
  const metaInline = metaW <= innerW * 0.45;
  const nameLines = wrap(e.name, bold, NAME.size, metaInline ? innerW - metaW - 12 : innerW);
  const formatLines = wrap(e.formatLine, regular, SMALL.size, innerW);
  const undecided = e.podium.length === 0;

  const podiumRows = e.podium.map((p) => {
    const font = p.place === "gold" ? bold : regular;
    const lines = wrap(p.team, font, TEAM.size, innerW - BADGE_W - 8);
    return { p, font, lines, height: Math.max(BADGE_H + 2, lines.length * TEAM.lh) };
  });
  const undecidedText = undecided
    ? e.matchesTotal === 0
      ? "No matches were generated for this bracket."
      : "Results not final — medal matches still to be scored."
    : "";
  const undecidedLines = undecided ? wrap(undecidedText, regular, 9.5, innerW - BADGE_W - 8) : [];
  const rrNote = e.podiumSource === "round_robin" ? "Placed by round-robin record (wins, then point differential)." : "";

  let height = padY + nameLines.length * NAME.lh + formatLines.length * SMALL.lh;
  if (!metaInline) height += SMALL.lh;
  height += 7;
  if (undecided) height += Math.max(BADGE_H + 2, undecidedLines.length * 13);
  else height += podiumRows.reduce((sum, r) => sum + r.height, 0) + 4 * (podiumRows.length - 1);
  if (rrNote) height += 4 + FINE.lh;
  height += padY;

  return {
    height,
    draw: (top) => {
      s.card(MARGIN, top, CONTENT_W, height, 6, s.c.white, s.c.rule);
      const x = MARGIN + padX;
      let t = top - padY;
      if (metaInline) {
        s.text(meta, MARGIN + CONTENT_W - padX, Sheet.baseline(t, SMALL.size, NAME.lh), SMALL.size, regular, s.c.inkMuted, "right");
      }
      t -= s.lines(nameLines, x, t, NAME.size, NAME.lh, bold, s.c.ink);
      t -= s.lines(formatLines, x, t, SMALL.size, SMALL.lh, regular, s.c.inkSoft);
      if (!metaInline) {
        t -= s.lines([meta], x, t, SMALL.size, SMALL.lh, regular, s.c.inkMuted);
      }
      t -= 7;
      if (undecided) {
        const w = s.pill("Not final", x, t - 1, BADGE_W, s.c.warnBg, s.c.warnFg, s.c.creamDeep);
        s.lines(undecidedLines, x + w + 8, t, 9.5, 13, regular, s.c.inkMuted);
        t -= Math.max(BADGE_H + 2, undecidedLines.length * 13);
      } else {
        podiumRows.forEach((r, i) => {
          if (i > 0) t -= 4;
          const pal = medalPalette(s, r.p.place);
          s.pill(pal.label, x, t - 1, BADGE_W, pal.fill, pal.fg, pal.border);
          s.lines(r.lines, x + BADGE_W + 8, t, TEAM.size, TEAM.lh, r.font, s.c.ink);
          t -= r.height;
        });
      }
      if (rrNote) {
        t -= 4;
        s.text(rrNote, x, Sheet.baseline(t, FINE.size, FINE.lh), FINE.size, regular, s.c.inkMuted);
      }
    },
  };
}

function drawBrackets(s: Sheet, events: EventResult[], homeClub: TournamentSummary["homeClub"]): void {
  const gap = 8;
  if (events.length === 0) {
    sectionTitle(s, "Brackets & winners", BODY.lh);
    s.text("No brackets on this tournament yet.", MARGIN, Sheet.baseline(s.y, BODY.size, BODY.lh), BODY.size, s.fonts.regular, s.c.inkMuted);
    s.y -= BODY.lh + 22;
    return;
  }
  const cards = events.map((e) => layoutEventCard(s, e));
  const legendH = homeClub ? FINE.lh + 6 : 0;
  sectionTitle(s, "Brackets & winners", legendH + cards[0].height);
  if (homeClub) {
    s.text(`★ plays at ${homeClub.name}`, MARGIN, Sheet.baseline(s.y, FINE.size, FINE.lh), FINE.size, s.fonts.regular, s.c.inkMuted);
    s.y -= legendH;
  }
  cards.forEach((card, i) => {
    if (i > 0) s.y -= gap;
    s.ensure(card.height);
    card.draw(s.y);
    s.y -= card.height;
  });
  s.y -= 22;
}

// ── Highlights ───────────────────────────────────────────────────────

function drawHighlights(s: Sheet, highlights: Highlight[]): void {
  const { regular, bold } = s.fonts;
  const cols = 2;
  const gap = 8;
  const cardW = (CONTENT_W - gap * (cols - 1)) / cols;
  const padX = 10;
  const padY = 9;
  const innerW = cardW - padX * 2;
  const VALUE = { size: 12, lh: 15 };

  const rows: Block[] = [];
  for (let i = 0; i < highlights.length; i += cols) {
    const row = highlights.slice(i, i + cols).map((hl) => {
      const valueLines = wrap(hl.value, bold, VALUE.size, innerW);
      const detailLines = hl.detail ? wrap(hl.detail, regular, SMALL.size, innerW) : [];
      const height =
        padY + LABEL.lh + 2 + valueLines.length * VALUE.lh + (detailLines.length ? 2 + detailLines.length * SMALL.lh : 0) + padY;
      return { hl, valueLines, detailLines, height };
    });
    const rowH = Math.max(...row.map((r) => r.height));
    rows.push({
      height: rowH,
      draw: (top) => {
        row.forEach((r, col) => {
          const x = MARGIN + col * (cardW + gap);
          s.card(x, top, cardW, rowH, 6, s.c.cream, s.c.ruleSoft);
          let t = top - padY;
          s.tracked(r.hl.label, x + padX, Sheet.baseline(t, LABEL.size, LABEL.lh), LABEL.size, bold, s.c.inkSoft, LABEL.tracking);
          t -= LABEL.lh + 2;
          t -= s.lines(r.valueLines, x + padX, t, VALUE.size, VALUE.lh, bold, s.c.ink);
          if (r.detailLines.length) {
            t -= 2;
            s.lines(r.detailLines, x + padX, t, SMALL.size, SMALL.lh, regular, s.c.inkSoft);
          }
        });
      },
    });
  }

  sectionTitle(s, "Highlights", rows[0]?.height ?? 0);
  rows.forEach((row, i) => {
    if (i > 0) s.y -= gap;
    s.ensure(row.height);
    row.draw(s.y);
    s.y -= row.height;
  });
  s.y -= 22;
}

// ── Day by day ───────────────────────────────────────────────────────

function drawDays(s: Sheet, summary: TournamentSummary): void {
  const { regular, bold } = s.fonts;
  const cols: { label: string; w: number; align: "left" | "right" }[] = [
    { label: "Day", w: 110, align: "left" },
    { label: "Matches", w: 70, align: "right" },
    { label: "Points", w: 70, align: "right" },
    { label: "On court – last score", w: 190, align: "left" },
    { label: "Span", w: 100, align: "right" },
  ];
  const padX = 6;
  const headH = 16;
  const rowH = 18;
  const ROW = { size: 9.5 };

  const colX = (i: number): number => MARGIN + cols.slice(0, i).reduce((sum, c) => sum + c.w, 0);
  const cellX = (i: number): number => (cols[i].align === "right" ? colX(i) + cols[i].w - padX : colX(i) + padX);

  const drawHead = (): void => {
    const base = Sheet.baseline(s.y, LABEL.size, headH);
    cols.forEach((c, i) => {
      if (c.align === "right") {
        const w = s.trackedWidth(c.label, LABEL.size, bold, LABEL.tracking);
        s.tracked(c.label, cellX(i) - w, base, LABEL.size, bold, s.c.inkSoft, LABEL.tracking);
      } else {
        s.tracked(c.label, cellX(i), base, LABEL.size, bold, s.c.inkSoft, LABEL.tracking);
      }
    });
    s.y -= headH;
    s.hr(s.y, 0.75, s.c.rule);
  };

  sectionTitle(s, "Day by day", headH + rowH);
  drawHead();
  for (const d of summary.days) {
    if (rowH > s.remaining) {
      s.newPage();
      drawHead();
    }
    const cells = [
      fmtDay(d.date),
      String(d.matches),
      d.points.toLocaleString(),
      `${fmtTime(d.firstStart)} – ${fmtTime(d.lastFinish)}`,
      fmtMinutes(d.spanMinutes),
    ];
    const base = Sheet.baseline(s.y, ROW.size, rowH);
    cells.forEach((v, i) => {
      s.text(truncate(v, regular, ROW.size, cols[i].w - padX * 2), cellX(i), base, ROW.size, regular, s.c.ink, cols[i].align);
    });
    s.y -= rowH;
    s.hr(s.y, 0.5, s.c.ruleSoft);
  }
  s.y -= 6;
  s.flow(
    wrap("Each day runs from the first match going on court to the last score recorded, shown in the time zone this report was generated in.", regular, FINE.size, CONTENT_W),
    MARGIN,
    FINE.size,
    FINE.lh,
    regular,
    s.c.inkMuted,
  );
  s.y -= 16;
}

// ── Closing line + page footers ──────────────────────────────────────

function drawClosing(s: Sheet, header: ReportHeader, summary: TournamentSummary): void {
  const { regular } = s.fonts;
  const left = `Prepared by ${header.orgName} · Bert & Erne`;
  const right = summary.lastResultAt
    ? `Results as of ${summary.lastResultAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
    : "No results recorded yet";
  const size = 8.5;
  const lh = 12;
  const fits = regular.widthOfTextAtSize(clean(left), size) + regular.widthOfTextAtSize(clean(right), size) + 16 <= CONTENT_W;

  s.ensure(1 + 8 + lh * (fits ? 1 : 2));
  s.hr(s.y, 0.75, s.c.rule);
  s.y -= 0.75 + 8;
  const base = Sheet.baseline(s.y, size, lh);
  s.text(left, MARGIN, base, size, regular, s.c.inkMuted);
  if (fits) {
    s.text(right, MARGIN + CONTENT_W, base, size, regular, s.c.inkMuted, "right");
    s.y -= lh;
  } else {
    s.y -= lh;
    s.text(right, MARGIN, Sheet.baseline(s.y, size, lh), size, regular, s.c.inkMuted);
    s.y -= lh;
  }
}
