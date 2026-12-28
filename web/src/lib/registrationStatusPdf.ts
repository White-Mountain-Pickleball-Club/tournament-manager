import type { ReportHeader } from "./tournamentSummary";
import {
  createSheet,
  drawMasthead,
  drawPageFooters,
  drawTiles,
  saveSheet,
  sectionTitle,
  sheetFilename,
  wrap,
  BODY,
  CONTENT_W,
  FINE,
  LABEL,
  MARGIN,
  SMALL,
  Sheet,
} from "./pdfSheet";
import {
  eventHeadline,
  fmtWhen,
  spotsText,
  teamsText,
  waitlistTitle,
  whosInTitle,
  LINE_ORDER,
  REPEATS,
  type EventLine,
  type StatusSheet,
} from "./registrationStatusSheet";

// The registration status sheet as a file to attach to an email: the same
// content, in the same order, as the screen (RegistrationStatusReport).
// Written to survive a black-and-white printer: state is always a word.

const ROW = { size: 10, lh: 13 };
const PAD = 5; // above and below a row's text

export async function renderStatusPdf(header: ReportHeader, status: StatusSheet): Promise<Uint8Array<ArrayBuffer>> {
  const s = await createSheet({
    title: `${header.tournamentName} — Registration status`,
    subject: `Registration status as of ${fmtWhen(status.asOf)}`,
    author: header.orgName,
  });
  const { regular, bold } = s.fonts;

  drawMasthead(s, header, "Registration status");
  s.flow(wrap(status.statusLine, bold, 11.5, CONTENT_W), MARGIN, 11.5, 15, bold, s.c.ink);
  s.flow([`As of ${fmtWhen(status.asOf)}`], MARGIN, BODY.size, BODY.lh, regular, s.c.inkSoft);
  s.space(12);

  const t = status.totals;
  drawTiles(
    s,
    "Totals",
    [
      { label: "Players", value: String(t.players) },
      { label: "Teams", value: String(t.teams) },
      { label: status.unpaidLabel, value: String(t.unpaid) },
      { label: "Need a partner", value: String(t.needPartner) },
      { label: "On the waitlist", value: String(t.waitlist) },
    ],
    5,
  );

  drawEvents(s, status);

  if (t.players > 0) {
    for (const f of status.followUps) {
      const rows = f.rows.map((r) => ({ name: r.name, detail: r.detail }));
      drawRows(s, `${f.title} · ${f.rows.length}`, rows, f.empty);
    }
  }

  if (status.events.length > 0) {
    sectionTitle(s, whosInTitle(status), 60);
    if (status.overlap) s.flow([REPEATS], MARGIN, SMALL.size, 16, regular, s.c.inkSoft);
  }
  for (const e of status.events) {
    drawRows(
      s,
      e.name,
      e.teams.map((team) => ({ name: team.name, detail: team.notes.join(" · ") })),
      "Nobody has signed up yet.",
      eventHeadline(e),
    );
  }
  const lines = status.events.filter((x) => x.line.length > 0);
  if (lines.length > 0) {
    sectionTitle(s, waitlistTitle(status), 60);
    // Nobody is offered anything once it is called off.
    if (!status.cancelled) s.flow([LINE_ORDER], MARGIN, SMALL.size, 16, regular, s.c.inkSoft);
  }
  for (const e of lines) {
    drawRows(
      s,
      e.name,
      e.line.map((name, i) => ({ name: `${i + 1}. ${name}`, detail: "" })),
      "",
      undefined,
      "waitlist, continued",
    );
  }

  drawPageFooters(s, `${header.tournamentName} · Registration status as of ${fmtWhen(status.asOf)}`);
  return saveSheet(s);
}

export function statusPdfFilename(header: ReportHeader, asOf: Date): string {
  return sheetFilename(header.tournamentName, asOf, "registration-status");
}

function drawEvents(s: Sheet, status: StatusSheet): void {
  const { regular, bold } = s.fonts;
  if (status.events.length === 0) {
    drawRows(s, "Events", [], "This tournament has no events yet.");
    return;
  }
  const NUM_W = 68;
  const heads = ["Teams", "Spots left", "Need partner", status.unpaidLabel, "Waitlist"];
  const nameW = CONTENT_W - NUM_W * heads.length;
  const right = (i: number) => MARGIN + nameW + NUM_W * (i + 1) - 3;
  const headLines = heads.map((h) => wrap(h.toUpperCase(), bold, LABEL.size, NUM_W - 8));
  const headH = Math.max(...headLines.map((l) => l.length)) * 9 + 5;

  const head = () => {
    s.text("EVENT", MARGIN, Sheet.baseline(s.y, LABEL.size, 9), LABEL.size, bold, s.c.inkSoft);
    headLines.forEach((lines, i) =>
      lines.forEach((line, n) =>
        s.text(line, right(i), Sheet.baseline(s.y - n * 9, LABEL.size, 9), LABEL.size, bold, s.c.inkSoft, "right"),
      ),
    );
    s.y -= headH;
    s.hr(s.y, 1, s.c.ink);
    s.y -= 1;
  };

  const cells = (e: EventLine) => [teamsText(e), spotsText(e), String(e.needPartner), String(e.unpaid), String(e.waitlist)];
  const rows = status.events.map((e) => {
    const lines = wrap(e.name, bold, ROW.size, nameW - 8);
    return { e, lines, h: lines.length * ROW.lh + PAD * 2 };
  });
  sectionTitle(s, "By event", headH + rows[0].h);
  head();
  for (const { e, lines, h } of rows) {
    if (h > s.remaining) {
      s.newPage();
      head();
    }
    const top = s.y - PAD;
    s.lines(lines, MARGIN, top, ROW.size, ROW.lh, bold, s.c.ink);
    cells(e).forEach((v, i) => {
      const font = i === 1 && e.full ? bold : regular;
      s.text(v, right(i), Sheet.baseline(top, ROW.size, ROW.lh), ROW.size, font, s.c.ink, "right");
    });
    s.y -= h;
    s.hr(s.y, 0.5, s.c.inkMuted);
  }
  s.space(4);
  if (status.overlap) {
    s.flow(
      wrap("Some players are in more than one event, so the columns can add up to more than the totals.", regular, FINE.size, CONTENT_W),
      MARGIN,
      FINE.size,
      FINE.lh,
      regular,
      s.c.inkSoft,
    );
  }
  s.space(18);
}

// A titled list: a name on the left, what it needs on the right. Neither side
// is ever cut short; long ones wrap, and a row never splits across pages.
function drawRows(
  s: Sheet,
  title: string,
  rows: { name: string; detail: string }[],
  empty: string,
  sub?: string,
  more = "continued",
): void {
  const { regular, bold } = s.fonts;
  const nameW = CONTENT_W * 0.52;
  const detailW = CONTENT_W - nameW - 10;
  const laid = rows.map((r) => {
    const wide = !r.detail;
    const name = wrap(r.name, regular, ROW.size, wide ? CONTENT_W : nameW);
    const detail = r.detail ? wrap(r.detail, bold, SMALL.size, detailW) : [];
    return { name, detail, h: Math.max(name.length, detail.length) * ROW.lh + PAD * 2 };
  });

  // Titles wrap here (event names can be long), unlike the kit's one-liner.
  const titleLines = wrap(title, bold, 12.5, CONTENT_W);
  s.ensure(titleLines.length * 16 + (sub ? 13 : 0) + 6 + (laid[0]?.h ?? BODY.lh));
  s.flow(titleLines, MARGIN, 12.5, 16, bold, s.c.ink);
  if (sub) s.flow([sub], MARGIN, SMALL.size, 13, regular, s.c.inkSoft);
  s.space(3);
  s.hr(s.y, 1, s.c.ink);
  s.space(1);

  if (laid.length === 0) {
    s.space(4);
    s.flow([empty], MARGIN, ROW.size, ROW.lh, regular, s.c.inkSoft);
  }
  laid.forEach((r, i) => {
    // The last two rows stay together, and a new page says whose list it is.
    const need = r.h + (i > 0 && i === laid.length - 2 ? laid[i + 1].h : 0);
    if (i > 0 && need > s.remaining) {
      s.newPage();
      s.flow(wrap(`${title} (${more})`, bold, 12.5, CONTENT_W), MARGIN, 12.5, 16, bold, s.c.ink);
      s.space(3);
      s.hr(s.y, 1, s.c.ink);
      s.space(1);
    }
    s.ensure(r.h);
    const top = s.y - PAD;
    s.lines(r.name, MARGIN, top, ROW.size, ROW.lh, regular, s.c.ink);
    s.lines(r.detail, MARGIN + nameW + 10, top, SMALL.size, ROW.lh, bold, s.c.ink);
    s.y -= r.h;
    s.hr(s.y, 0.5, s.c.inkMuted);
  });
  s.space(18);
}
