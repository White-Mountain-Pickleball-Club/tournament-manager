import type { PDFFont } from "pdf-lib";
import type { ReportHeader } from "./tournamentSummary";
import {
  clean,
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
  numbered,
  waitlistName,
  waitlistTitle,
  whosInTitle,
  LINE_ORDER,
  REPEATS,
  FOR_ORGANIZERS,
  NO_CONTACT,
  BEFORE_AT,
  type EventLine,
  type Person,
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
  s.flow(wrap(FOR_ORGANIZERS, regular, SMALL.size, CONTENT_W), MARGIN, SMALL.size, SMALL.lh, regular, s.c.inkSoft);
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
      drawRows(s, `${f.title} · ${f.rows.length}`, f.rows, f.empty);
    }
  }

  // A section's heading always goes with the start of its first list.
  const who = (need: number) => {
    sectionTitle(s, whosInTitle(status), need + (status.overlap ? 16 : 0));
    if (status.overlap) s.flow([REPEATS], MARGIN, SMALL.size, 16, regular, s.c.inkSoft);
  };
  for (const [i, e] of status.events.entries()) {
    drawRows(
      s,
      e.name,
      e.teams,
      "Nobody has signed up yet.",
      eventHeadline(e),
      i === 0 ? who : undefined,
    );
  }
  const lines = status.events.filter((x) => x.line.length > 0);
  const queue = (need: number) => {
    // Nobody is offered anything once it is called off.
    sectionTitle(s, waitlistTitle(status), need + (status.cancelled ? 0 : 16));
    if (!status.cancelled) s.flow([LINE_ORDER], MARGIN, SMALL.size, 16, regular, s.c.inkSoft);
  };
  for (const [i, e] of lines.entries()) {
    drawRows(
      s,
      waitlistName(e),
      e.line.map((people, i) => ({ people: numbered(people, i) })),
      "",
      undefined,
      i === 0 ? queue : undefined,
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

// A titled list: each person and how to reach them, then what the row needs. No part
// is ever cut short; long ones wrap, and a row never splits across pages.
function drawRows(
  s: Sheet,
  title: string,
  rows: { people: Person[] }[],
  empty: string,
  sub?: string,
  /** Draws the section's heading, given the room the start of this list needs. */
  heading?: (need: number) => void,
): void {
  const { regular, bold } = s.fonts;
  // One set of columns for every list, so they line up all the way down.
  const nameW = CONTENT_W * 0.28 - 10;
  const contactX = MARGIN + CONTENT_W * 0.28;
  const contactW = CONTENT_W * 0.44 - 10;
  const noteX = MARGIN + CONTENT_W * 0.72;
  const noteW = CONTENT_W * 0.28;
  // Only what stops a team being complete is bold; an event name isn't.
  const noteFont = sub ? bold : regular;
  const laid = rows.map((r) => {
    const people = r.people.map((p) => {
      const name = wrap(p.name, regular, ROW.size, nameW);
      const contact = contactLines(p, regular, contactW);
      const note = p.note ? wrap(p.note, noteFont, SMALL.size, noteW) : [];
      return { name, contact, note, h: Math.max(name.length, contact.length, note.length) * ROW.lh };
    });
    return { people, h: people.reduce((sum, p) => sum + p.h, 0) + PAD * 2 };
  });

  // Titles wrap here (event names can be long), unlike the kit's one-liner.
  const titleLines = wrap(title, bold, 12.5, CONTENT_W);
  const need = titleLines.length * 16 + (sub ? 13 : 0) + 6 + (laid[0]?.h ?? BODY.lh) + (laid.length === 2 ? laid[1].h : 0);
  heading?.(need);
  s.ensure(need);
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
      s.flow(wrap(`${title} (continued)`, bold, 12.5, CONTENT_W), MARGIN, 12.5, 16, bold, s.c.ink);
      s.space(3);
      s.hr(s.y, 1, s.c.ink);
      s.space(1);
    }
    s.ensure(r.h);
    const top = s.y - PAD;
    let at = top;
    for (const p of r.people) {
      s.lines(p.name, MARGIN, at, ROW.size, ROW.lh, regular, s.c.ink);
      s.lines(p.contact, contactX, at, SMALL.size, ROW.lh, regular, s.c.inkSoft);
      s.lines(p.note, noteX, at, SMALL.size, ROW.lh, noteFont, s.c.ink);
      at -= p.h;
    }
    s.y -= r.h;
    s.hr(s.y, 0.5, s.c.inkMuted);
  });
  s.space(18);
}

// Phone and email side by side when they fit. An email that doesn't goes whole
// to the next line, and is only broken (before the @ first) when it must be.
function contactLines(p: Person, font: PDFFont, width: number): string[] {
  const fits = (t: string) => font.widthOfTextAtSize(clean(t), SMALL.size) <= width;
  if (!p.phone && !p.email) return [NO_CONTACT];
  if (!p.email) return wrap(p.phone!, font, SMALL.size, width);
  const both = p.phone ? `${p.phone}    ${p.email}` : p.email;
  if (fits(both)) return [both];
  const email = fits(p.email) ? [p.email] : p.email.split(BEFORE_AT).flatMap((x) => wrap(x, font, SMALL.size, width));
  return p.phone ? [...wrap(p.phone, font, SMALL.size, width), ...email] : email;
}
