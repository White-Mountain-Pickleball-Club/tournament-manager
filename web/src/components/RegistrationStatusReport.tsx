import { Fragment, type CSSProperties, type MouseEvent } from "react";
import { ink, inkMuted, inkSoft } from "../lib/publicTheme";
import { eventCard, eventName, h2, sheet, td, th, tile, tileLabel, tileValue } from "../lib/sheetStyles";
import type { ReportHeader } from "../lib/tournamentSummary";
import {
  eventExceptions,
  eventHeadline,
  fmtWhen,
  spotsText,
  BEFORE_AT,
  teamsText,
  waitlistName,
  waitlistTitle,
  whosInTitle,
  FOR_ORGANIZERS,
  LINE_ORDER,
  NO_CONTACT,
  numbered,
  telHref,
  REPEATS,
  type Person,
  type StatusSheet,
} from "../lib/registrationStatusSheet";
import { SheetMasthead } from "./SheetMasthead";

// The registration status sheet itself: what prints, and what the PDF
// (lib/registrationStatusPdf) mirrors. No controls beyond jump links and ways
// to reach somebody, and no colour that carries meaning.

export function RegistrationStatusReport({ header, status }: { header: ReportHeader; status: StatusSheet }) {
  const t = status.totals;
  const totals = [
    { label: "Players", value: t.players, to: "status-teams" },
    { label: "Teams", value: t.teams, to: "status-teams" },
    { label: status.unpaidLabel, value: t.unpaid, to: "status-unpaid" },
    { label: "Need a partner", value: t.needPartner, to: "status-partner" },
    { label: "On the waitlist", value: t.waitlist, to: "status-waitlist" },
  ];
  const lines = status.events.filter((e) => e.line.length > 0);

  return (
    <article style={sheet} className="status-sheet">
      <SheetMasthead header={header} eyebrow="Registration status">
        <p style={{ margin: "10px 0 0", fontSize: 15, fontWeight: 700 }}>{status.statusLine}</p>
        <p style={{ margin: "2px 0 0", fontSize: 14, color: inkSoft }}>As of {fmtWhen(status.asOf)}</p>
        <p style={{ margin: "2px 0 0", fontSize: 13, color: inkSoft, overflowWrap: "anywhere" }}>Prepared by {header.orgName}</p>
        <p style={{ margin: "2px 0 0", fontSize: 13, color: inkSoft }}>{FOR_ORGANIZERS}</p>
      </SheetMasthead>

      <section style={section}>
        <h2 style={h2}>Totals</h2>
        <div className="status-totals">
          {totals.map((x) => {
            const body = (
              <>
                <span style={{ ...tileValue, display: "block" }}>{x.value}</span>
                <span style={{ ...tileLabel, display: "block" }}>{x.label}</span>
              </>
            );
            return x.value > 0 ? (
              <a key={x.label} href={`#${x.to}`} onClick={jump} className="status-row" style={totalLink}>
                {body}
              </a>
            ) : (
              <div key={x.label} className="status-row" style={tile}>
                {body}
              </div>
            );
          })}
        </div>
      </section>

      <section style={section}>
        <h2 style={h2}>By event</h2>
        {status.events.length === 0 ? (
          <p style={quiet}>This tournament has no events yet.</p>
        ) : (
          <>
            <table className="status-table" style={{ borderCollapse: "collapse", width: "100%", fontSize: 14 }}>
              <thead>
                <tr style={{ borderBottom: `2px solid ${ink}` }}>
                  <th style={{ ...th, paddingLeft: 0 }}>Event</th>
                  <th style={thNum}>Teams</th>
                  <th style={thNum}>Spots left</th>
                  <th style={thNum}>Need partner</th>
                  <th style={thNum}>{status.unpaidLabel}</th>
                  <th style={{ ...thNum, paddingRight: 0 }}>Waitlist</th>
                </tr>
              </thead>
              <tbody>
                {status.events.map((e) => (
                  <tr key={e.id} className="status-row" style={line}>
                    <td style={{ ...td, paddingLeft: 0, fontWeight: 700, overflowWrap: "anywhere" }}>
                      <a href={`#status-event-${e.id}`} onClick={jump} style={plainLink}>{e.name}</a>
                    </td>
                    <td style={{ ...tdNum, whiteSpace: "nowrap" }}>{teamsText(e)}</td>
                    <td style={{ ...tdNum, fontWeight: e.full ? 700 : 400 }}>{spotsText(e)}</td>
                    <td style={tdNum}>{e.needPartner}</td>
                    <td style={tdNum}>{e.unpaid}</td>
                    <td style={{ ...tdNum, paddingRight: 0 }}>{e.waitlist}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="status-cards">
              {status.events.map((e) => {
                const extra = eventExceptions(e, status.unpaidLabel);
                return (
                  <a key={e.id} href={`#status-event-${e.id}`} onClick={jump} style={cardLink}>
                    <span style={{ ...eventName, display: "block" }}>{e.name}</span>
                    <span style={{ display: "block", fontSize: 14, marginTop: 2 }}>{eventHeadline(e)}</span>
                    {extra.length > 0 && (
                      <span style={{ display: "block", fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                        {extra.join(" · ")}
                      </span>
                    )}
                  </a>
                );
              })}
            </div>
            {status.overlap && (
              <p style={{ ...quiet, fontSize: 13, marginTop: 8 }}>
                Some players are in more than one event, so the columns can add up to more than the totals.
              </p>
            )}
          </>
        )}
      </section>

      {t.players > 0 &&
        status.followUps.map((f) => (
          <section key={f.key} id={`status-${f.key}`} tabIndex={-1} className="status-list" style={section}>
            <div className="status-list-title"><h2 style={h2}>{f.title} · {f.rows.length}</h2></div>
            {f.rows.length === 0 ? (
              <p style={quiet}>{f.empty}</p>
            ) : (
              <ul style={list}>
                {f.rows.map((r) => (
                  <PeopleRow key={r.key} people={r.people} />
                ))}
              </ul>
            )}
          </section>
        ))}

      {status.events.length > 0 && (
        <section id="status-teams" tabIndex={-1} style={section}>
          <h2 style={h2}>{whosInTitle(status)}</h2>
          {status.overlap && <p style={{ ...quiet, margin: "0 0 8px" }}>{REPEATS}</p>}
          {status.events.map((e) => (
            <div key={e.id} id={`status-event-${e.id}`} tabIndex={-1} className="status-list" style={{ marginBottom: 20 }}>
              <div className="status-list-title">
                <h3 style={h3}>{e.name}</h3>
                <p style={{ ...quiet, margin: "0 0 4px" }}>{eventHeadline(e)}</p>
              </div>
              {e.teams.length === 0 ? (
                <p style={quiet}>Nobody has signed up yet.</p>
              ) : (
                <ul style={list}>
                  {e.teams.map((team) => (
                    <PeopleRow key={team.key} people={team.people} strong />
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>
      )}

      {lines.length > 0 && (
        <section id="status-waitlist" tabIndex={-1} style={section}>
          <h2 style={h2}>{waitlistTitle(status)}</h2>
          {!status.cancelled && <p style={{ ...quiet, margin: "0 0 8px" }}>{LINE_ORDER}</p>}
          {lines.map((e) => (
            <div key={e.id} className="status-list" style={{ marginBottom: 16 }}>
              <div className="status-list-title"><h3 style={h3}>{waitlistName(e)}</h3></div>
              <ol style={list}>
                {e.line.map((people, i) => (
                  <PeopleRow key={i} people={numbered(people, i)} />
                ))}
              </ol>
            </div>
          ))}
        </section>
      )}

      {/* Contact details switch off the font's habit of drawing "x12" as "×12". */}
      {/* Print: everything that isn't the sheet or around it leaves the layout
          (hiding it would still print as blank pages), and what is around it
          gives up its spacing. Paper always gets the table. */}
      <style>{`
        .status-totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(92px, 1fr)); gap: 8px; }
        .status-sheet a:focus-visible { outline: 3px solid ${ink}; outline-offset: 2px; }
        .status-sheet [id] { scroll-margin-top: 80px; outline: none; }
        .status-cards { display: none; gap: 8px; }
        .status-person { display: grid; grid-template-columns: 28fr 44fr 28fr; column-gap: 12px; }
        .status-person + .status-person { margin-top: 4px; }
        .status-person > * { min-width: 0; overflow-wrap: anywhere; }
        .status-contact { display: flex; flex-wrap: wrap; align-content: flex-start; column-gap: 12px; font-variant-ligatures: no-contextual; }
        .status-contact > * { min-width: 0; }
        @media (max-width: 599px) {
          .status-table { display: none; }
          .status-cards { display: grid; }
          .status-person { grid-template-columns: minmax(0, 1fr); row-gap: 2px; }
          .status-person + .status-person { margin-top: 8px; }
        }
        @media print {
          body *:not(:has(.status-sheet)):not(.status-sheet):not(.status-sheet *) { display: none !important; }
          body, body *:has(.status-sheet) {
            display: block !important;
            position: static !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            width: auto !important;
            max-width: none !important;
            min-height: 0 !important;
            height: auto !important;
            overflow: visible !important;
            background: none !important;
          }
          .status-sheet { border: none !important; border-radius: 0 !important; padding: 0 !important; max-width: none !important; }
          .status-totals { grid-template-columns: repeat(5, 1fr); }
          .status-table { display: table !important; }
          .status-table thead { display: table-header-group; }
          .status-cards { display: none !important; }
          .status-person { grid-template-columns: 28fr 44fr 28fr; column-gap: 12px; row-gap: 0; }
          .status-person + .status-person { margin-top: 4px; }
          .status-sheet a { text-decoration: none !important; }
          .status-row { break-inside: avoid; }
          /* Laid out as a table so a list's title repeats on every page it runs to. */
          .status-list { display: table; width: 100%; }
          .status-list-title { display: table-header-group; break-inside: avoid; }
          .status-sheet li:nth-last-child(2), .status-sheet tr:nth-last-child(2) { break-after: avoid; }
          .status-sheet > :last-child, .status-sheet > section:last-of-type > :last-child { margin-bottom: 0 !important; }
          .status-sheet h2, .status-sheet h3, .status-sheet h2 + p, .status-sheet h3 + p { break-after: avoid; }
          @page {
            size: letter;
            margin: 0.5in 0.5in 0.7in;
            @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 11px sans-serif; }
          }
        }
      `}</style>
    </article>
  );
}

function Phone({ phone }: { phone: string }) {
  const href = telHref(phone);
  if (!href) return <span>{phone}</span>;
  return <a href={href} style={plainLink}>{phone}</a>;
}

// One team, or one person: each on their own line, with how to reach them.
function PeopleRow({ people, strong = false }: { people: Person[]; strong?: boolean }) {
  return (
    <li className="status-row" style={{ ...line, padding: "7px 0" }}>
      {people.map((p, i) => (
        <div key={i} className="status-person">
          <span>{p.name}</span>
          <span className="status-contact" style={{ fontSize: 13, lineHeight: "20px", color: inkSoft }}>
            {p.phone && <Phone phone={p.phone} />}
            {p.email && (
              <a href={`mailto:${p.email}`} style={plainLink}>
                {p.email.split(BEFORE_AT).map((part, n) => <Fragment key={n}>{n > 0 && <wbr />}{part}</Fragment>)}
              </a>
            )}
            {!p.phone && !p.email && NO_CONTACT}
          </span>
          {p.note && <span style={{ fontWeight: strong ? 700 : 400 }}>{p.note}</span>}
        </div>
      ))}
    </li>
  );
}

// Scroll without putting the jump in the address: Back should leave the page.
function jump(e: MouseEvent<HTMLAnchorElement>) {
  const to = document.getElementById(e.currentTarget.hash.slice(1));
  if (!to) return;
  e.preventDefault();
  to.scrollIntoView();
  to.focus({ preventScroll: true });
}

const section: CSSProperties = { marginBottom: 26 };
const line: CSSProperties = { borderBottom: `1px solid ${inkMuted}` };
const list: CSSProperties = { listStyle: "none", margin: 0, padding: 0, fontSize: 14, lineHeight: 1.45 };
const quiet: CSSProperties = { margin: 0, fontSize: 14, color: inkSoft, lineHeight: 1.5 };
const h3: CSSProperties = { margin: 0, fontSize: 15, fontWeight: 700, overflowWrap: "anywhere" };
const thNum: CSSProperties = { ...th, textAlign: "right", verticalAlign: "bottom" };
const tdNum: CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
const plainLink: CSSProperties = { color: "inherit", textUnderlineOffset: 3 };
const totalLink: CSSProperties = { ...tile, display: "block", color: "inherit", textDecoration: "underline", textUnderlineOffset: 3, borderColor: inkMuted };
const cardLink: CSSProperties = { ...eventCard, display: "block", color: "inherit", textDecoration: "none", borderColor: inkMuted };
