import { useEffect, useMemo, useRef, useState, type DragEvent, type RefObject } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../../supabase";
import type { EmailDraftState } from "../../hooks/useEmailDraft";
import { ActionError } from "../../components/ActionError";
import { ConfirmModal } from "../../components/ConfirmModal";
import { LoadRetry } from "../../components/LoadRetry";
import { PlayerLink } from "../../components/PlayerLink";
import { fetchOrgContacts, matchesSource, type OrgContact, type SourceFilter } from "../../lib/orgContacts";
import { firstNames, joinedSince, listAtSave, listNames, withFilters, type DraftContent, type RecipientFilters } from "../../lib/emailDraftRules";
import {
  MAX_ATTACHMENT_FILES,
  MAX_ATTACHMENT_TOTAL_BYTES,
  validateAttachmentSelection,
  formatBytes,
  type AttachmentRejection,
} from "../../lib/emailAttachments";
import { EmailTestSend } from "./EmailTestSend";
import { EMAIL_RE, fieldLabel, fieldStyle, modeBtnStyle } from "./contactsUi";
import {
  ink,
  inkSoft,
  inkMuted,
  cream,
  rule,
  ruleSoft,
  successFg,
  courtBlue,
  dangerFg,
  bodyFontStack,
  ctaPrimaryStyle,
  ctaPrimaryDisabledStyle,
  ctaSecondaryStyle,
  inlineActionStyle,
  statusPanelStyle,
} from "../../lib/publicTheme";

// The Compose tab: filters pick the recipients, then write, save or send. The
// words themselves live in useEmailDraft, above the tabs.
export function EmailCompose({
  orgId,
  email,
  resultRef,
  senderEmail,
  savedDefaultTo,
  onDefaultReplyTo,
  canEditDefault,
}: {
  orgId: string;
  email: EmailDraftState;
  /** Where the page says how a send went. */
  resultRef: RefObject<HTMLElement | null>;
  senderEmail: string;
  savedDefaultTo: string | null;
  onDefaultReplyTo: (address: string) => void;
  canEditDefault: boolean;
}) {
  const [contacts, setContacts] = useState<OrgContact[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Recipient filters. (No "subscribed only" here — unsubscribed contacts can
  // never be emailed, so `emailable` already excludes them.)
  const { words, setWords } = email;
  const { source: sourceFilter, addedSince, search } = words.filters;
  const excluded = useMemo(() => new Set(words.excluded), [words.excluded]);
  const [showList, setShowList] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await fetchOrgContacts(orgId);
        if (cancelled) return;
        setContacts(data);
        setLoadFailed(false);
      } catch {
        if (cancelled) return;
        setLoadFailed(true);
      }
      setRetrying(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [orgId, attempt]);

  const emailable = useMemo(
    () => (contacts ?? []).filter((c) => c.email && !c.unsubscribed),
    [contacts],
  );
  // Why someone on the contact list isn't a recipient — shown so a short list
  // is explainable rather than mysterious.
  const noEmailCount = useMemo(() => (contacts ?? []).filter((c) => !c.email).length, [contacts]);
  const unsubscribedCount = useMemo(
    () => (contacts ?? []).filter((c) => c.email && c.unsubscribed).length,
    [contacts],
  );

  const matched = useMemo(() => {
    const q = search.trim().toLowerCase();
    return emailable.filter((c) => {
      if (q && !`${c.firstName} ${c.lastName} ${c.email ?? ""} ${c.city ?? ""}`.toLowerCase().includes(q))
        return false;
      if (!matchesSource(c, sourceFilter)) return false;
      if (addedSince) {
        if (!c.addedAt || c.addedAt.slice(0, 10) < addedSince) return false;
      }
      return true;
    });
  }, [emailable, search, sourceFilter, addedSince]);

  // People the filters didn't match when the draft was saved are left out until
  // the sender says so.
  const { known, others } = words;
  const joined = useMemo(() => {
    const ids = new Set(joinedSince({ known, excluded: [...excluded] }, matched.map((c) => c.playerId)));
    return matched.filter((c) => ids.has(c.playerId));
  }, [matched, known, excluded]);
  const recipients = useMemo(() => {
    const undecided = new Set(joined.map((c) => c.playerId));
    return matched.filter((c) => !excluded.has(c.playerId) && !undecided.has(c.playerId));
  }, [matched, excluded, joined]);
  const joinedIds = joined.map((c) => c.playerId);
  const { setListed } = email;
  useEffect(() => {
    const ids = (cs: OrgContact[]) => cs.map((c) => c.playerId);
    setListed(contacts && !loadFailed ? listAtSave({ known, others, excluded: words.excluded }, ids(emailable), ids(matched)) : null);
  }, [contacts, loadFailed, emailable, matched, known, others, words.excluded, setListed]);
  const setFilter = (f: Partial<RecipientFilters>) =>
    setWords((w) => withFilters(w, f, joinedIds));
  const joinedWord = joined.length === 1 ? "person" : "people";
  const recipientIds = useMemo(() => recipients.map((c) => c.playerId), [recipients]);

  // Someone removed from a draft who has since left the list isn't counted.
  const removedCount = useMemo(() => emailable.filter((c) => excluded.has(c.playerId)).length, [emailable, excluded]);

  const toggleExclude = (id: string) =>
    setWords((w) => ({
      ...w,
      excluded: w.excluded.includes(id) ? w.excluded.filter((x) => x !== id) : [...w.excluded, id],
    }));

  const hasFilter = sourceFilter !== "all" || addedSince !== "" || search.trim() !== "";

  return (
    <div>
      {loadFailed ? (
        <LoadRetry
          text="Couldn't load your contacts, so this can't be sent yet. You can still write and save it."
          retrying={retrying}
          onRetry={() => {
            setRetrying(true);
            setAttempt((n) => n + 1);
          }}
        />
      ) : contacts === null ? (
        <div role="status" style={{ ...panelWrap, marginBottom: 16, color: inkSoft }}>Loading contacts…</div>
      ) : emailable.length === 0 ? (
        <div style={{ border: `1px dashed ${rule}`, borderRadius: 10, padding: 20, marginBottom: 16, textAlign: "center", color: inkSoft, background: cream }}>
          No contacts with an email address yet. <Link to="../contacts" style={{ color: ink, fontWeight: 600 }}>Add or import contacts</Link> before sending. You can still write and save an email.
        </div>
      ) : (
          <div style={{ ...panelWrap, marginBottom: 16 }}>
            <div style={{ ...fieldLabel, marginBottom: 10 }}>Recipients</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <select
                value={sourceFilter}
                disabled={email.sending}
                onChange={(e) => setFilter({ source: e.target.value as SourceFilter })}
                style={{ ...fieldStyle, maxWidth: 180 }}
                aria-label="Filter by source"
              >
                <option value="all">All sources</option>
                <option value="registrant">Registrants</option>
                <option value="import">Imported</option>
                <option value="manual">Added manually</option>
              </select>
              <label style={{ fontSize: 13, color: inkSoft, display: "flex", gap: 6, alignItems: "center" }}>
                Added since
                <input type="date" value={addedSince} disabled={email.sending} onChange={(e) => setFilter({ addedSince: e.target.value })} style={{ ...fieldStyle, maxWidth: 160 }} />
              </label>
              <input
                type="search"
                placeholder="Search name, email, city…"
                aria-label="Search recipients"
                value={search}
                disabled={email.sending}
                onChange={(e) => setFilter({ search: e.target.value })}
                style={{ ...fieldStyle, width: "auto", flex: "1 1 240px", maxWidth: 360, minWidth: 0 }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 12, flexWrap: "wrap" }}>
              <div style={{ fontSize: 14, color: ink }}>
                This email will go to <strong>{recipientIds.length}</strong> contact{recipientIds.length === 1 ? "" : "s"}
                {hasFilter && matched.length !== emailable.length && (
                  <span style={{ color: inkMuted }}> · {emailable.length} total emailable</span>
                )}
                {removedCount > 0 && <span style={{ color: inkMuted }}> · {removedCount} removed</span>}
                {(noEmailCount > 0 || unsubscribedCount > 0) && (
                  <div style={{ fontSize: 12, color: inkMuted, marginTop: 4 }}>
                    Not included:
                    {noEmailCount > 0 && <> {noEmailCount} contact{noEmailCount === 1 ? "" : "s"} with no email address</>}
                    {noEmailCount > 0 && unsubscribedCount > 0 && <>,</>}
                    {unsubscribedCount > 0 && <> {unsubscribedCount} unsubscribed</>}
                  </div>
                )}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {removedCount > 0 && (
                  <button style={inlineActionStyle} disabled={email.sending} onClick={() => setWords((w) => ({ ...w, excluded: [] }))}>
                    Reset removed
                  </button>
                )}
                <button style={inlineActionStyle} onClick={() => setShowList((s) => !s)}>
                  {showList ? "Hide recipients" : "Review recipients"}
                </button>
              </div>
            </div>

            {email.draft?.content.known === null && (
              <div style={{ ...statusPanelStyle("warn"), marginTop: 12 }} role="status">
                Your contacts hadn't loaded when this draft was saved, so anyone new since then is included. Check the recipients before sending.
              </div>
            )}

            {joined.length > 0 && (
              <div style={{ ...statusPanelStyle("warn"), marginTop: 12, overflowWrap: "anywhere" }} role="status">
                <strong>{joined.length} new {joinedWord}</strong> {joined.length === 1 ? "is" : "are"} on this list since this draft was saved. They won't get it unless you add them:{" "}
                {firstNames(joined.map((c) => `${c.firstName} ${c.lastName}`.trim() || c.email || "Unnamed player"))}.
                <div style={{ display: "flex", flexWrap: "wrap", columnGap: 20 }}>
                  <button
                    type="button"
                    disabled={email.sending}
                    onClick={() => setWords((w) => ({ ...w, known: [...(w.known ?? []), ...joinedIds] }))}
                    style={{ ...inlineActionStyle, color: "inherit" }}
                  >
                    Add {joined.length === 1 ? "them" : `all ${joined.length}`}
                  </button>
                  <button
                    type="button"
                    disabled={email.sending}
                    onClick={() => setWords((w) => ({ ...w, excluded: [...w.excluded, ...joinedIds] }))}
                    style={{ ...inlineActionStyle, color: "inherit" }}
                  >
                    Leave {joined.length === 1 ? "them" : "all"} out
                  </button>
                </div>
              </div>
            )}

            {showList && (
              <div style={{ marginTop: 12, maxHeight: 260, overflowY: "auto", border: `1px solid ${rule}`, borderRadius: 8 }}>
                {matched.length === 0 ? (
                  <div style={{ padding: 14, color: inkMuted, fontSize: 13 }}>No emailable contacts match these filters.</div>
                ) : (
                  matched.map((c) => {
                    const isNew = joinedIds.includes(c.playerId);
                    const isOut = isNew || excluded.has(c.playerId);
                    return (
                      <div
                        key={c.playerId}
                        style={{
                          display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10,
                          padding: "2px 12px", borderTop: `1px solid ${ruleSoft}`, fontSize: 13,
                          
                        }}
                      >
                        <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                          <PlayerLink playerId={c.playerId} name={`${c.firstName} ${c.lastName}`.trim() || "Unnamed player"} newTab />{" "}
                          <span style={{ color: inkSoft }}>· {c.email}</span>
                          {isOut && <strong> · {isNew ? "New, not included" : "Removed"}</strong>}
                        </span>
                        <button
                          disabled={email.sending}
                          style={{ ...inlineActionStyle, flexShrink: 0, minWidth: 44, justifyContent: "flex-end" }}
                          onClick={() =>
                            isNew
                              ? setWords((w) => ({ ...w, known: [...(w.known ?? []), c.playerId] }))
                              : toggleExclude(c.playerId)
                          }
                        >
                          {isNew ? "Add" : isOut ? "Add back" : "Remove"}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

      )}

      <ComposeForm
        key={email.formKey}
        orgId={orgId}
        email={email}
        recipientIds={recipientIds}
        resultRef={resultRef}
        undecided={joined.length}
        senderEmail={senderEmail}
        savedDefaultTo={savedDefaultTo}
        onDefaultReplyTo={onDefaultReplyTo}
        canEditDefault={canEditDefault}
      />
    </div>
  );
}

// ── Compose form (subject / message / reply-to / send) ─────────────────
function ComposeForm({
  orgId,
  email,
  recipientIds,
  resultRef,
  undecided,
  senderEmail,
  savedDefaultTo,
  onDefaultReplyTo,
  canEditDefault,
}: {
  orgId: string;
  email: EmailDraftState;
  recipientIds: string[];
  resultRef: RefObject<HTMLElement | null>;
  /** People who joined since the draft was saved and aren't included. */
  undecided: number;
  senderEmail: string;
  savedDefaultTo: string | null;
  onDefaultReplyTo: (address: string) => void;
  canEditDefault: boolean;
}) {
  const recipientCount = recipientIds.length;
  const { words, setWords, files: attachments, setFiles: setAttachments, missingFiles, sending, progress, draft } = email;
  const { subject, body, bodyIsHtml, replyTo } = words;
  const set = (w: Partial<DraftContent>) => setWords((prev) => ({ ...prev, ...w }));
  const [showPreview, setShowPreview] = useState(false);
  const [consent, setConsent] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const returnTo = useRef<HTMLElement | null>(null);

  // PDF attachments go one recipient at a time (see useEmailDraft).
  const [attachRejections, setAttachRejections] = useState<AttachmentRejection[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachmentBytes = attachments.reduce((sum, f) => sum + f.size, 0);

  const addFiles = (picked: FileList | File[] | null | undefined) => {
    const files = picked ? Array.from(picked) : [];
    if (files.length === 0) return;
    const { accepted, rejected } = validateAttachmentSelection(attachments, files);
    if (accepted.length > 0) setAttachments((prev) => [...prev, ...accepted]);
    setAttachRejections(rejected);
  };
  const removeAttachment = (name: string) => {
    setAttachments((prev) => prev.filter((f) => f.name !== name));
    setAttachRejections([]);
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (sending || !Array.from(e.dataTransfer.types).includes("Files")) return;
    e.preventDefault();
    if (!dragOver) setDragOver(true);
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragOver(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    setDragOver(false);
    if (sending) return;
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  };

  // Reply-to: club default if set, else the sending admin's email. Editable per send.
  const [savingDefault, setSavingDefault] = useState(false);
  const [savedDefault, setSavedDefault] = useState(false);
  const [defaultFailed, setDefaultFailed] = useState(false);

  const replyToTrimmed = replyTo.trim();
  const replyToValid = replyToTrimmed.length === 0 || EMAIL_RE.test(replyToTrimmed);
  const canSaveDefault =
    canEditDefault && replyToValid && replyToTrimmed.length > 0 &&
    replyToTrimmed !== (savedDefaultTo ?? "").trim();

  const canSend =
    subject.trim().length > 0 && body.trim().length > 0 && consent &&
    recipientCount > 0 && replyToValid;

  // Why Send is off, in the order the form asks for things.
  const needs = [
    recipientCount === 0 && "someone to send to",
    !subject.trim() && "a subject",
    !body.trim() && "a message",
    !replyToValid && "a valid reply-to address",
    !consent && "the permission box ticked",
  ].filter((n): n is string => !!n);

  const saveAsDefault = async () => {
    setSavingDefault(true);
    setDefaultFailed(false);
    try {
      const { error: upErr } = await supabase
        .from("organizations")
        .update({ contact_email: replyToTrimmed })
        .eq("id", orgId);
      if (upErr) {
        setDefaultFailed(true);
        return;
      }
      onDefaultReplyTo(replyToTrimmed);
      setSavedDefault(true);
    } finally {
      setSavingDefault(false);
    }
  };

  return (
    <div
      style={{ ...panelWrap, ...(dragOver ? { borderColor: courtBlue, boxShadow: `inset 0 0 0 1px ${courtBlue}` } : null) }}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <label style={fieldLabel} htmlFor="email-subject">Subject</label>
      <input
        id="email-subject"
        type="text"
        value={subject}
        onChange={(e) => set({ subject: e.target.value })}
        placeholder="e.g. Summer league sign-ups are open"
        style={{ ...fieldStyle, marginBottom: 14 }}
        maxLength={200}
        disabled={sending}
      />

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <label style={{ ...fieldLabel, marginBottom: 0 }} htmlFor="email-message">Message</label>
        <div style={{ display: "flex", gap: 4 }} role="tablist" aria-label="Message format">
          <button type="button" role="tab" aria-selected={!bodyIsHtml} disabled={sending} onClick={() => { set({ bodyIsHtml: false }); setShowPreview(false); }} style={modeBtnStyle(!bodyIsHtml)}>
            Plain text
          </button>
          <button type="button" role="tab" aria-selected={bodyIsHtml} disabled={sending} onClick={() => set({ bodyIsHtml: true })} style={modeBtnStyle(bodyIsHtml)}>
            HTML
          </button>
        </div>
      </div>
      <textarea
        id="email-message"
        value={body}
        onChange={(e) => set({ body: e.target.value })}
        disabled={sending}
        placeholder={
          bodyIsHtml
            ? "Paste your HTML here — e.g. <h2>Big news</h2><p>…</p>. It's sent inside the club's branded header, footer, and unsubscribe link."
            : "Write your message… Blank lines start a new paragraph."
        }
        rows={bodyIsHtml ? 12 : 8}
        spellCheck={!bodyIsHtml}
        style={{
          ...fieldStyle,
          marginBottom: bodyIsHtml ? 8 : 14,
          resize: "vertical",
          fontFamily: bodyIsHtml ? "ui-monospace, SFMono-Regular, Menlo, monospace" : bodyFontStack,
          fontSize: 16,
        }}
      />
      {bodyIsHtml && (
        <div style={{ marginBottom: 14 }}>
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            disabled={!body.trim()}
            style={{ ...ctaSecondaryStyle, padding: "5px 12px", fontSize: 12, minHeight: 44, opacity: body.trim() ? 1 : 0.5 }}
          >
            {showPreview ? "Hide preview" : "Show preview"}
          </button>
          {showPreview && body.trim() && (
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={body}
              style={{ width: "100%", height: 340, marginTop: 10, border: `1px solid ${rule}`, borderRadius: 6, background: "#fff" }}
            />
          )}
        </div>
      )}

      {/* Attachments */}
      <div style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
          <label style={{ ...fieldLabel, marginBottom: 0 }} id="broadcast-attachments-label">Attachments (PDF)</label>
          {attachments.length > 0 && (
            <span style={{ fontSize: 12, color: inkMuted }}>
              {attachments.length} of {MAX_ATTACHMENT_FILES} · {formatBytes(attachmentBytes)} of {formatBytes(MAX_ATTACHMENT_TOTAL_BYTES)}
            </span>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        {attachments.length > 0 && (
          <ul aria-labelledby="broadcast-attachments-label" style={{ listStyle: "none", margin: "0 0 8px", padding: 0, display: "flex", flexWrap: "wrap", gap: 8 }}>
            {attachments.map((f) => (
              <li key={f.name} style={attachmentChipStyle}>
                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 13 }}>
                  {f.name} <span style={{ color: inkSoft }}>· {formatBytes(f.size)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => removeAttachment(f.name)}
                  disabled={sending}
                  aria-label={`Remove ${f.name}`}
                  title="Remove"
                  style={{ ...chipRemoveStyle, opacity: sending ? 0.4 : 1, cursor: sending ? "default" : "pointer" }}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        {missingFiles.length > 0 && (
          <div style={{ ...statusPanelStyle("warn"), marginBottom: 8, overflowWrap: "anywhere" }}>
            This draft had {listNames(missingFiles)}. Attach {missingFiles.length === 1 ? "it" : "them"} again before sending.
            <button
              type="button"
              disabled={sending}
              onClick={() => set({ attachmentNames: [] })}
              style={{ ...inlineActionStyle, display: "flex", color: "inherit" }}
            >
              Leave {missingFiles.length === 1 ? "it" : "them"} off
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={sending || attachments.length >= MAX_ATTACHMENT_FILES}
          style={{
            ...ctaSecondaryStyle, padding: "8px 14px", fontSize: 12, minHeight: 44,
            opacity: sending || attachments.length >= MAX_ATTACHMENT_FILES ? 0.5 : 1,
            cursor: sending || attachments.length >= MAX_ATTACHMENT_FILES ? "default" : "pointer",
          }}
        >
          Attach PDF…
        </button>
        <p style={{ fontSize: 12, color: inkSoft, margin: "8px 0 0", lineHeight: 1.5 }}>
          Up to {MAX_ATTACHMENT_FILES} PDFs, {formatBytes(MAX_ATTACHMENT_TOTAL_BYTES)} total. With attachments, emails go out one at a time
          (about 2 per second), so a big list takes a few minutes — keep this page open.
        </p>
        {attachRejections.length > 0 && (
          <div role="alert" style={{ marginTop: 8, fontSize: 12, color: dangerFg, lineHeight: 1.5 }}>
            {attachRejections.map((r, i) => (
              <div key={`${r.name}-${i}`}>
                <strong>{r.name}</strong> — {r.reason}
              </div>
            ))}
            <button type="button" style={{ ...inlineActionStyle, }} onClick={() => setAttachRejections([])}>
              Dismiss
            </button>
          </div>
        )}
      </div>

      <label style={fieldLabel} htmlFor="email-reply-to">Reply-to address</label>
      <input
        id="email-reply-to"
        type="email"
        value={replyTo}
        onChange={(e) => { set({ replyTo: e.target.value }); setSavedDefault(false); setDefaultFailed(false); }}
        placeholder={senderEmail || "replies@yourclub.com"}
        disabled={sending}
        style={{ ...fieldStyle, marginBottom: 6, ...(replyToValid ? null : { borderColor: dangerFg }) }}
      />
      <p style={{ fontSize: 12, color: inkSoft, margin: "0 0 6px", lineHeight: 1.5 }}>
        Where recipient replies go.{" "}
        {!draft && (savedDefaultTo ? "Prefilled with this club's default — edit to override just this send." : "Defaults to your email — edit to override just this send.")}
      </p>
      {!replyToValid && (
        <p style={{ fontSize: 12, color: dangerFg, margin: "0 0 6px" }} role="alert">
          Enter a valid email address (or leave blank to use the club default).
        </p>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        {canEditDefault && (
          <button
            type="button"
            onClick={saveAsDefault}
            disabled={!canSaveDefault || savingDefault}
            style={{
              ...ctaSecondaryStyle, padding: "5px 12px", fontSize: 12, minHeight: 44,
              opacity: canSaveDefault && !savingDefault ? 1 : 0.5,
              cursor: canSaveDefault && !savingDefault ? "pointer" : "default",
            }}
          >
            {savingDefault ? "Saving…" : "Save as club default"}
          </button>
        )}
        {savedDefault && <span style={{ fontSize: 12, color: successFg, fontWeight: 600 }}>✓ Saved as club default</span>}
        {defaultFailed && <span role="alert" style={{ fontSize: 12, color: dangerFg }}>Couldn't save the club default. Try again.</span>}
      </div>

      <EmailTestSend orgId={orgId} words={words} files={attachments} replyToValid={replyToValid} senderEmail={senderEmail} sending={sending} />

      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, color: inkSoft, marginBottom: 14, cursor: "pointer" }}>
        <input type="checkbox" checked={consent} disabled={sending} onChange={(e) => setConsent(e.target.checked)} style={{ width: 16, height: 16, marginTop: 2, flexShrink: 0 }} />
        <span>I have permission to email these contacts. They are members, registrants, or people who opted in to hear from this club.</span>
      </label>

      {email.sendError && (
        <div style={{ marginBottom: 12 }}>
          <ActionError message={email.sendError} />
        </div>
      )}
      <div id="email-actions" style={{ display: "flex", flexWrap: "wrap", gap: 10, scrollMarginBlock: 90 }}>
        <button
          type="button"
          style={{ ...(canSend && !sending && !email.saving ? ctaPrimaryStyle : ctaPrimaryDisabledStyle), minHeight: 44 }}
          disabled={!canSend || sending || email.saving}
          onClick={() => setConfirming(true)}
        >
          {sending ? "Sending…" : `Send to ${recipientCount} contact${recipientCount === 1 ? "" : "s"}`}
        </button>
        <button
          type="button"
          // Not `disabled`: saving would drop keyboard focus.
          aria-disabled={!email.canSave || email.saving || sending}
          aria-describedby="email-save-note"
          onClick={() => {
            if (email.canSave && !email.saving && !sending) void email.save();
          }}
          style={{
            ...ctaSecondaryStyle,
            minHeight: 44,
            ...(!email.canSave || email.saving || sending ? { opacity: 0.6, cursor: "not-allowed" } : null),
          }}
        >
          {email.saving ? "Saving…" : "Save draft"}
        </button>
      </div>
      <div id="email-save-note" role="status" style={{ marginTop: 8, fontSize: 13, color: inkSoft, lineHeight: 1.5 }}>
        {email.saveFailed || sending ? null : !email.changed && email.savedAt ? (
          attachments.length > 0
            ? `Draft saved without your PDF${attachments.length === 1 ? "" : "s"}. If you leave this page, attach ${attachments.length === 1 ? "it" : "them"} again before sending.`
            : "Draft saved."
        ) : !email.canSave && !draft ? (
          "Write a subject or message to save a draft."
        ) : null}
      </div>
      {needs.length > 0 && !sending && (
        <p style={{ margin: "4px 0 0", fontSize: 13, color: inkSoft, lineHeight: 1.5 }}>To send, this needs {listNames(needs)}.</p>
      )}
      {email.saveFailed && <ActionError message="Couldn't save. Your words are still here. Try again." />}

      {confirming && (
        <ConfirmModal
          title={sending ? "Sending your email…" : "Send this email?"}
          destructive={false}
          returnTo={returnTo}
          body={sending ? (
            <div role="status" aria-live="polite">
              Keep this page open until it finishes.
              {progress && (
                <>
                  {" "}<strong>{progress.sent} of {progress.total} sent{progress.failed > 0 ? `, ${progress.failed} failed` : ""}.</strong>
                </>
              )}
            </div>
          ) : (
            <>
              Send “{subject.trim()}”
              {attachments.length > 0 && (
                <> with <strong>{attachments.length}</strong> PDF{attachments.length === 1 ? "" : "s"} attached</>
              )}
              {" "}to <strong>{recipientCount}</strong> contact{recipientCount === 1 ? "" : "s"}? This can't be unsent.
              {undecided > 0 && <> <strong>{undecided} new {undecided === 1 ? "person isn't" : "people aren't"} included.</strong></>}
              {missingFiles.length > 0 && <> <strong>{listNames(missingFiles)} {missingFiles.length === 1 ? "is" : "are"} not attached.</strong></>}
              {email.maybeSentAt && <> <strong>Some people may already have this email.</strong></>}
              {attachments.length > 0 && <> With attachments, sending takes a while — keep this page open until it finishes.</>}
            </>
          )}
          confirmLabel="Send now"
          onCancel={() => setConfirming(false)}
          // Stays open while it sends, so nobody wanders off before the result.
          onConfirm={async () => {
            const resultOnTop = await email.send(recipientIds);
            returnTo.current = resultOnTop ? resultRef.current : null;
            setConfirming(false);
          }}
        />
      )}
    </div>
  );
}

const panelWrap = {
  border: `1px solid ${rule}`,
  borderRadius: 12,
  padding: 20,
  background: "#fff",
} as const;

// Attachment chip: name · size · remove. 44px tall so it's a real touch target
// at phone width; chips wrap and each is capped to the row so a long filename
// truncates instead of pushing the remove button off-screen.
const attachmentChipStyle = {
  display: "flex",
  alignItems: "center",
  gap: 4,
  minHeight: 44,
  maxWidth: "100%",
  padding: "0 0 0 12px",
  border: `1px solid ${rule}`,
  borderRadius: 8,
  background: cream,
  color: ink,
} as const;

const chipRemoveStyle = {
  width: 44,
  height: 44,
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  background: "transparent",
  border: "none",
  borderRadius: 8,
  color: inkSoft,
  fontSize: 14,
  lineHeight: 1,
  fontFamily: bodyFontStack,
} as const;
