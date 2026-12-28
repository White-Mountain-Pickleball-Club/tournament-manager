import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../supabase";
import { PdfLettersNotice } from "./PdfLettersNotice";
import { LoadRetry } from "./LoadRetry";
import { readFnError as readRawFnError } from "../pages/admin/contactsUi";
import {
  inkSoft,
  rule,
  ctaPrimaryStyle,
  ctaPrimaryDisabledStyle,
  ctaSecondaryStyle,
  inputStyle,
  inlineActionStyle,
  statusPanelStyle,
} from "../lib/publicTheme";
import type { ReportHeader, TournamentSummary } from "../lib/tournamentSummary";
import { renderSummaryPdf, summaryPdfFilename, bytesToBase64 } from "../lib/summaryPdf";

// "Email the summary to attendees" — sends the end-of-tournament report as a
// PDF attachment to every spot-holding registrant of the tournament, via the
// `send-tournament-summary` edge function. Resend can't attach files on its
// batch endpoint, so the function mails one recipient at a time in windows of
// ~25 and this modal loops until `remaining` is 0, showing progress.
//
// A send that stops partway (error, lost connection, closed tab) can be finished
// without emailing anyone twice: the function logs each email as it goes, this
// modal remembers the send's id in localStorage, and on reopening it asks the
// function what is left and offers "Finish sending". Emails that fail are
// named, with a button to send to just them.
//
// Same shape as the tournament briefing page: live recipient count, a
// send-test-to-me button, an explicit consent checkbox, and a confirm step.
// The PDF is built once (client-side, pdf-lib) and reused for every window.

const FN = "send-tournament-summary";

const PLAIN_ERRORS: Record<string, string> = {
  unauthorized: "Your session has expired — sign in again",
  forbidden_org_staff_only: "Only organization staff can email the summary",
  missing_resend_config: "Email sending isn't set up for this site yet",
  subject_required: "The subject is empty",
  subject_too_long: "The subject is too long",
  consent_required: "Tick the box to confirm before sending",
  tournament_not_found: "This tournament couldn't be found",
  organization_not_found: "This organization couldn't be found",
  no_sender_email: "There is no sender email address on file",
  broadcast_not_found: "The earlier send couldn't be found",
};

const PERMANENT_ERRORS = new Set(Object.values(PLAIN_ERRORS));

// What to do about an error that retrying cannot fix. Null when a retry may help.
function permanentHelp(why: string): string | null {
  if (!PERMANENT_ERRORS.has(why)) return null;
  return why === PLAIN_ERRORS.unauthorized
    ? "Sign in again, then reopen this dialog."
    : "Nothing went to attendees. Ask an organization owner to fix this, then reopen this dialog.";
}

// Plain words for the edge function's error codes; the raw code goes to the console.
// Never ends in punctuation, so callers can join sentences safely.
async function readFnError(err: unknown): Promise<string> {
  const raw = await readRawFnError(err);
  console.error("summary email", raw);
  const plain = PLAIN_ERRORS[raw];
  if (plain) return plain;
  if (/^[a-z0-9_]+$/.test(raw) || /non-2xx|Failed to fetch|NetworkError/i.test(raw)) return "Something went wrong on our side";
  return raw.replace(/[.\s]+$/, "");
}
const WINDOW = 25;
const storeKey = (tournamentId: string) => `summary-send:${tournamentId}`;

type Resume = { broadcastId: string; subject: string; message: string; sent: number; pending: number };
type Preview = { total: number; missingEmail: number; sample: string[]; fromAddress: string; resume: Resume | null };
type SendResult = {
  total: number;
  sent: number;
  failed: number;
  failedEmails: string[];
  alreadySent: number;
  remaining: number;
  broadcastId: string;
};

export function SummaryEmailModal({
  tournamentId,
  header,
  summary,
  note,
  onClose,
}: {
  tournamentId: string;
  header: ReportHeader;
  summary: TournamentSummary;
  note: string;
  onClose: () => void;
}) {
  const { orgSlug, tournamentSlug } = useParams<{ orgSlug: string; tournamentSlug: string }>();
  const [subject, setSubject] = useState(`${header.tournamentName} — results & summary`);
  const [message, setMessage] = useState(
    "Thanks for playing with us! The full summary — every bracket, every podium and the headline numbers — is attached as a PDF.",
  );
  const [consent, setConsent] = useState(false);

  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<{ sent: number; failed: number; total: number } | null>(null);
  // The id of the send in progress (kept across closes), and who the last pass missed.
  const broadcastRef = useRef<string | null>(null);
  const [resume, setResume] = useState<Resume | null>(null);
  const [missed, setMissed] = useState<string[]>([]);
  // True once a send has begun: the subject + message are then fixed to what went out.
  const [started, setStarted] = useState(false);
  const [previewTry, setPreviewTry] = useState(0);
  const [sendError, setSendError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // Built lazily on first send/test and cached — the report doesn't change
  // while the modal is open.
  const pdfRef = useRef<{ filename: string; contentBase64: string } | null>(null);
  const [pdfSize, setPdfSize] = useState<number | null>(null);

  const busy = testing || sending;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busy) return;
      if (confirming) setConfirming(false);
      else onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [busy, confirming, onClose]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setPreviewError(null);
      const saved = readSaved(tournamentId);
      const { data, error } = await supabase.functions.invoke(FN, {
        body: { tournamentId, mode: "preview", ...(saved ? { broadcastId: saved } : {}) },
      });
      if (cancelled) return;
      if (error) {
        setPreviewError(await readFnError(error));
        return;
      }
      const p = data as Preview;
      setPreview(p);
      if (saved && p.resume && p.resume.pending > 0) {
        // Carry on the send that stopped: same subject + message as the first emails.
        broadcastRef.current = saved;
        setResume(p.resume);
        setSubject(p.resume.subject);
        setMessage(p.resume.message);
      } else if (saved) {
        forgetSaved(tournamentId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tournamentId, previewTry]);

  const buildPdf = async () => {
    if (pdfRef.current) return pdfRef.current;
    const bytes = await renderSummaryPdf({ header, summary, note });
    const built = { filename: summaryPdfFilename(header), contentBase64: bytesToBase64(bytes) };
    pdfRef.current = built;
    setPdfSize(bytes.byteLength);
    return built;
  };

  const total = preview?.total ?? 0;
  // How many this button will email: what is left of a stopped send, just the
  // missed ones after a pass with failures, otherwise everyone.
  const toSend = missed.length > 0 ? missed.length : resume ? resume.pending : total;
  const carryingOn = !!resume || missed.length > 0 || started;
  // Fields lock while loading, sending, after a send has begun, and when the count failed.
  const nobody = !!preview && total === 0 && !resume && !started;
  const locked = busy || !!done || carryingOn || !!previewError || !preview || nobody;
  const lockReason = busy
    ? null
    : done
      ? "This send is finished, so the subject and message are fixed."
    : previewError
      ? PERMANENT_ERRORS.has(previewError)
        ? "The subject and message are fixed because this can't be sent from here."
        : "The subject and message unlock once the attendee count loads."
      : !preview
        ? "Loading the attendee count…"
        : nobody
          ? "There is nobody to send to, so the subject and message are fixed."
        : resume || missed.length > 0
          ? "The subject and message are fixed to what the first emails said."
          : started
            ? "The subject and message are fixed once sending has started."
            : null;
  // A send began, then stopped, and we could not read how far it got.
  const interrupted = started && !sending && !done && !resume && missed.length === 0;
  const subjectOk = subject.trim().length > 0 && subject.trim().length <= 200;
  const canSend = !!preview && total > 0 && subjectOk && consent && !busy && !done;

  const sendTest = async () => {
    setTesting(true);
    setTestMsg(null);
    setSendError(null);
    try {
      const attachment = await buildPdf();
      const { data, error } = await supabase.functions.invoke(FN, {
        body: { tournamentId, mode: "test", subject: subject.trim(), message, attachment },
      });
      if (error) {
        const why = await readFnError(error);
        setSendError(`The test email didn't send: ${why}. ${permanentHelp(why) ?? "Nothing went to attendees; check the details and try again."}`);
        return;
      }
      setTestMsg(`Test sent to ${(data as { sentTo?: string })?.sentTo ?? "you"} — check your inbox for the PDF.`);
    } catch (e) {
      setSendError(`The test email didn't send: ${e instanceof Error ? e.message : "the PDF couldn't be built"}. Nothing went to attendees; try again.`);
    } finally {
      setTesting(false);
    }
  };

  const send = async () => {
    setSending(true);
    setSendError(null);
    setMissed([]);
    setTestMsg(null);
    // The id is chosen and saved BEFORE the first window, so even a first window
    // whose reply is lost can be carried on later.
    const alreadyBefore = resume ? resume.sent : 0;
    setProgress({ sent: alreadyBefore, failed: 0, total });
    let began = false; // true once a send request may have gone out in this session
    try {
      // Built first: if the PDF can't be made, nothing has started and nothing is locked.
      const attachment = await buildPdf();
      const broadcastId = broadcastRef.current ?? crypto.randomUUID();
      broadcastRef.current = broadcastId;
      setStarted(true);
      began = true;
      writeSaved(tournamentId, broadcastId);
      const failedEmails: string[] = [];
      let remaining = 1;
      let delivered = alreadyBefore;
      while (remaining > 0) {
        const { data, error } = await supabase.functions.invoke(FN, {
          body: {
            tournamentId,
            mode: "send",
            consent: true,
            subject: subject.trim(),
            message,
            attachment,
            limit: WINDOW,
            broadcastId,
            skip: failedEmails,
          },
        });
        if (error) {
          // Ask what actually went out, so the dialog can say who is left.
          const place = await refreshResume(broadcastId);
          const why = await readFnError(error);
          if (place === "finished") {
            // The last reply was lost, but the log shows everyone was reached.
            forgetSaved(tournamentId);
            broadcastRef.current = null;
            setResume(null);
            setDone(`Your summary is on its way to ${total} attendee${total === 1 ? "" : "s"}.`);
            setConsent(false);
          } else if (place === "none") {
            // Nothing reached anyone: unlock, so a bad subject can be fixed and retried.
            forgetSaved(tournamentId);
            broadcastRef.current = null;
            setStarted(false);
            setResume(null);
            setSendError(`${why} — nothing was sent. ${permanentHelp(why) ?? "You can change the subject or message and try again."}`);
          } else {
            setSendError(
              `${why} — the send stopped. ${
                permanentHelp(why)
                  ? permanentHelp(why)
                  : place === "found"
                  ? `Press “Finish sending” to continue; nothing already sent is sent again.`
                  : `Press “Finish sending”; anyone already reached is skipped.`
              }`,
            );
          }
          return;
        }
        const r = data as SendResult;
        failedEmails.push(...r.failedEmails);
        remaining = r.remaining;
        delivered = r.alreadySent;
        setProgress({ sent: delivered, failed: failedEmails.length, total: r.total });
      }
      if (failedEmails.length > 0) {
        setMissed(failedEmails);
        setResume({ broadcastId, subject: subject.trim(), message, sent: delivered, pending: failedEmails.length });
        setSendError(null);
        // Consent stays ticked: the retry is the same send, to the same people.
        return;
      } else {
        forgetSaved(tournamentId);
        broadcastRef.current = null;
        setResume(null);
        setDone(`Your summary is on its way to ${delivered} attendee${delivered === 1 ? "" : "s"}.`);
      }
      setConsent(false);
    } catch (e) {
      const why = e instanceof Error ? e.message : "the PDF couldn't be built";
      setSendError(
        began
          ? `The send stopped: ${why}. Press “Finish sending”; anyone already reached is skipped.`
          : resume
            ? `The PDF couldn't be built (${why}), so nothing new was sent. Press “Finish sending” to try again.`
            : `The send didn't start: ${why}. Nothing went to attendees; try again.`,
      );
    } finally {
      setSending(false);
    }
  };

  // After a stop: re-read the send's place from the log.
  const refreshResume = async (broadcastId: string): Promise<"found" | "finished" | "none" | "unknown"> => {
    const { data, error } = await supabase.functions.invoke(FN, { body: { tournamentId, mode: "preview", broadcastId } });
    if (error) return "unknown";
    const r = (data as Preview | null)?.resume;
    if (!r || r.sent === 0) return "none";
    if (r.pending === 0) return "finished";
    setResume(r);
    return "found";
  };

  return (
    <div
      style={overlayStyle}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="summary-email-title" style={modalStyle}>
        <h2 id="summary-email-title" style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 600 }}>
          Email the summary to attendees
        </h2>
        <p style={{ margin: "0 0 14px", fontSize: 13, color: inkSoft, lineHeight: 1.5 }}>
          {!!previewError && PERMANENT_ERRORS.has(previewError)
            ? "The summary can't be emailed from here."
            : !!preview && total === 0 && !resume && !started
            ? "There is nobody to email for this tournament yet."
            : missed.length > 0
            ? "The send finished, but some emails did not go through. Anyone already reached is skipped, so nobody gets this twice."
            : done
              ? "This send has finished."
              : interrupted
                ? "This send was interrupted. Anyone it already reached is skipped, so nobody gets this twice."
              : resume
              ? "An earlier send stopped partway. Anyone it already reached is skipped, so nobody gets this twice. The subject and message are the ones already sent."
              : `Every registered player gets this message with the report attached as a PDF${
                  pdfSize !== null ? ` (${Math.max(1, Math.round(pdfSize / 1024))} KB)` : ""
                }.`}
        </p>

        {previewError && (
          PERMANENT_ERRORS.has(previewError) ? (
            <div role="alert" style={{ ...statusPanelStyle("danger"), fontSize: 13, marginBottom: 14 }}>
              {previewError}. {permanentHelp(previewError)}
            </div>
          ) : (
            <LoadRetry text={`${previewError}. Try again in a moment.`} onRetry={() => setPreviewTry((n) => n + 1)} retrying={false} />
          )
        )}
        {!previewError && (
        <div style={{ ...statusPanelStyle("info"), fontSize: 13, marginBottom: 14 }} role="status">
          {preview ? (
            <>
              <strong>{total}</strong> attendee{total === 1 ? "" : "s"} with an email address
              {preview.missingEmail > 0 && (
                <span style={{ color: inkSoft }}>
                  {" "}· {preview.missingEmail} {preview.missingEmail === 1 ? "has" : "have"} no email and will be skipped
                </span>
              )}
              <span style={{ color: inkSoft }}> · from {preview.fromAddress}</span>
            </>
          ) : (
            "Counting attendees…"
          )}
        </div>
        )}
        {!previewError && !!preview && total === 0 && (
          <div style={{ margin: "0 0 14px" }}>
            <p style={{ fontSize: 13, color: inkSoft, margin: 0, lineHeight: 1.5 }}>
              {preview.missingEmail > 0
                ? "Everyone registered is missing an email address, so there is nobody to send to."
                : "No one has registered yet, so there is nobody to send to."}
            </p>
            {orgSlug && tournamentSlug && (
              <Link to={`/admin/${orgSlug}/tournaments/${tournamentSlug}/attendees`} style={{ ...ctaSecondaryStyle, display: "inline-flex", alignItems: "center", minHeight: 44, marginTop: 8 }}>
                Open the Attendees page
              </Link>
            )}
          </div>
        )}

        <PdfLettersNotice content={[header, summary, note]} style={{ fontSize: 13, marginBottom: 14 }}>
          Attendees will get it that way.
        </PdfLettersNotice>

        <label style={labelStyle} htmlFor="summary-email-subject">Subject</label>
        <input
          id="summary-email-subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={200}
          disabled={locked}
          style={{ ...inputStyle, ...(locked ? lockedStyle : null), marginBottom: 12 }}
        />

        <label style={labelStyle} htmlFor="summary-email-message">Message</label>
        <textarea
          id="summary-email-message"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={4}
          disabled={locked}
          style={{ ...inputStyle, ...(locked ? lockedStyle : null), resize: "vertical", lineHeight: 1.5, marginBottom: 6 }}
        />
        <p style={{ fontSize: 12, color: inkSoft, margin: "0 0 14px", lineHeight: 1.5 }}>
          {lockReason ? `${lockReason} ` : ""}Blank lines start a new paragraph. The note from the report page is included in the PDF, not here.
        </p>


        {sendError && (
          <div style={{ ...statusPanelStyle("danger"), fontSize: 13, marginBottom: 12 }} role="alert">{sendError}</div>
        )}
        {testMsg && !sendError && (
          <div style={{ ...statusPanelStyle("info"), fontSize: 13, marginBottom: 12 }} role="status">{testMsg}</div>
        )}
        {missed.length > 0 && !sending && (
          <div style={{ ...statusPanelStyle("danger"), fontSize: 13, marginBottom: 12 }} role="alert">
            <strong>
              {missed.length} email{missed.length === 1 ? " was" : "s were"} not delivered
            </strong>
            {" "}({resume ? resume.sent : 0} of {total} went out). Missed:
            <ul style={{ margin: "6px 0 0", paddingLeft: 18, maxHeight: 96, overflowY: "auto" }}>
              {missed.map((m) => (
                <li key={m} style={{ overflowWrap: "anywhere" }}>{m}</li>
              ))}
            </ul>
          </div>
        )}
        {progress && sending && (
          <div style={{ ...statusPanelStyle("info"), fontSize: 13, marginBottom: 12 }} role="status" aria-live="polite">
            Sending… {progress.sent} of {progress.total} sent
            {progress.failed > 0 ? ` (${progress.failed} failed)` : ""}. Keep this window open.
          </div>
        )}
        {done && (
          <div style={{ ...statusPanelStyle("success"), fontSize: 13, marginBottom: 12 }} role="status">
            {done}
            {orgSlug && (
              <div>
                <Link to={`/admin/${orgSlug}/email?tab=history`} style={{ ...inlineActionStyle, color: "inherit", textDecoration: "underline" }}>
                  Track delivery on Email → History
                </Link>
              </div>
            )}
          </div>
        )}

        <div style={stickyBar}>
        {!done && !previewError && !!preview && total > 0 && !confirming && (
          <label style={{ display: "flex", gap: 12, alignItems: "center", minHeight: 44, fontSize: 13, lineHeight: 1.5, marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              disabled={busy}
              style={{ width: 24, height: 24, flexShrink: 0 }}
            />
            <span>
              I've checked the report. This goes to {resume || missed.length > 0 || interrupted ? "the players it has not reached yet" : "every registered player"}{" "}
              and can't be unsent.
            </span>
          </label>
        )}

        {!done && !previewError && !!preview && total > 0 && !confirming && !busy && !canSend && (
          <p style={{ fontSize: 12, color: inkSoft, margin: "0 0 8px", lineHeight: 1.5 }}>
            {!subjectOk ? "Add a subject to send." : "Tick the box above to turn on sending."}
          </p>
        )}

        {confirming && !done ? (
          // The "are you sure" lives inside this dialog — no second dialog on top.
          <div role="group" aria-labelledby="summary-email-confirm" style={{ ...statusPanelStyle("info"), fontSize: 13, marginTop: 6 }}>
            <p id="summary-email-confirm" style={{ margin: "0 0 10px", lineHeight: 1.5 }}>
              <strong>Send the summary?</strong> “{subject.trim()}” with the PDF attached goes to{" "}
              {started && !resume && missed.length === 0 ? (
                "everyone it has not reached yet"
              ) : (
                <>
                  <strong>{toSend}</strong> attendee{toSend === 1 ? "" : "s"}
                </>
              )}
              . This can't be unsent.
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button type="button" onClick={() => setConfirming(false)} style={{ ...ctaSecondaryStyle, minHeight: 44 }}>
                Back
              </button>
              <button
                type="button"
                autoFocus
                onClick={async () => {
                  setConfirming(false);
                  await send();
                }}
                style={{ ...ctaPrimaryStyle, minHeight: 44 }}
              >
                Send now
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap", marginTop: 6 }}>
            <button type="button" onClick={onClose} disabled={busy} style={{ ...ctaSecondaryStyle, minHeight: 44, opacity: busy ? 0.6 : 1 }}>
              {done ? "Close" : carryingOn ? "Close for now" : "Cancel"}
            </button>
            {!done && !previewError && !(preview && total === 0) && (
              <>
                <button
                  type="button"
                  onClick={sendTest}
                  disabled={busy || !preview || !subjectOk}
                  style={{ ...ctaSecondaryStyle, minHeight: 44, opacity: busy || !preview || !subjectOk ? 0.6 : 1 }}
                >
                  {testing ? "Sending test…" : "Send a test to me"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  disabled={!canSend}
                  style={{ ...(canSend ? ctaPrimaryStyle : ctaPrimaryDisabledStyle), minHeight: 44 }}
                >
                  {sending
                    ? "Sending…"
                    : !preview
                      ? "Counting attendees…"
                      : missed.length > 0
                      ? `Send to just the ${toSend} missed`
                      : started && !resume
                        ? "Finish sending"
                        : resume
                        ? `Finish sending — ${toSend} left`
                        : `Send to ${toSend} attendee${toSend === 1 ? "" : "s"}`}
                </button>
              </>
            )}
          </div>
        )}
        </div>
      </div>
    </div>
  );
}

function readSaved(tournamentId: string): string | null {
  try {
    return localStorage.getItem(storeKey(tournamentId));
  } catch {
    return null;
  }
}
function writeSaved(tournamentId: string, id: string) {
  try {
    localStorage.setItem(storeKey(tournamentId), id);
  } catch {
    /* private mode: resume just won't survive a reload */
  }
}
function forgetSaved(tournamentId: string) {
  try {
    localStorage.removeItem(storeKey(tournamentId));
  } catch {
    /* ignore */
  }
}

// Keeps the buttons (and the inline confirm) in view however long the dialog grows.
// Locked, but still readable: it is the record of what went out. Tint + cursor, no fade.
const lockedStyle: CSSProperties = { cursor: "not-allowed", background: "#f1efe9", color: "#14181f", WebkitTextFillColor: "#14181f" };

const stickyBar: CSSProperties = { position: "sticky", bottom: -24, background: "var(--surface)", paddingBottom: 12, paddingTop: 8, borderTop: `1px solid ${rule}` };

const overlayStyle: CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "var(--overlay)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 16,
  zIndex: 1000,
};

const modalStyle: CSSProperties = {
  background: "var(--surface)",
  borderRadius: 8,
  padding: 24,
  maxWidth: 560,
  width: "100%",
  maxHeight: "calc(100vh - 32px)",
  overflowY: "auto",
  boxShadow: "0 10px 40px rgba(0, 0, 0, 0.2)",
  border: `1px solid ${rule}`,
};

const labelStyle: CSSProperties = {
  display: "block",
  fontSize: 12.5,
  fontWeight: 600,
  color: inkSoft,
  marginBottom: 4,
};
