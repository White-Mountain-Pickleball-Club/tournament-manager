import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { supabase } from "../supabase";
import { readFnError } from "../pages/admin/contactsUi";
import { fileToBase64 } from "../lib/emailAttachments";
import { emptyContent, hasWords, nothingWasSent, sameContent, sendErrorText, type DraftContent } from "../lib/emailDraftRules";
import {
  createDraft, deleteDraft, fetchDraft, noteSendEnded, sendingUntil, updateDraft, type EmailDraft, type Missed, type WriteResult,
} from "../lib/emailDrafts";

const FN = "send-contact-broadcast";
// Recipients per request when attachments force one-at-a-time sending.
const SEND_WINDOW = 25;
type SendReply = {
  broadcastId: string;
  recipientCount: number;
  sent?: number;
  failed?: number;
  /** Some of the failed ones may have gone out. */
  uncertain?: boolean;
  nextCursor?: number | null;
};

export type SendProgress = { sent: number; failed: number; total: number };
// A sent email whose draft couldn't be deleted. `draft` is the draft as it was
// last seen; someone may have renamed it since it went out as `sentAs`.
export type Leftover = { draft: EmailDraft; sentAs: string; count: number; changed: boolean; failed: boolean };
export type SaveOutcome = "saved" | "failed" | "missed";

// The email being written on the Email page: its words, the saved draft behind
// it (if any), and saving and sending it. Lives above the tabs, so looking at
// History doesn't lose what was typed. `draftId` is the draft in the address.
export function useEmailDraft({
  orgId,
  draftId,
  onDraftId,
  defaultReplyTo,
}: {
  orgId: string;
  draftId: string | null;
  onDraftId: (id: string | null) => void;
  defaultReplyTo: string;
}) {
  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const [baseline, setBaseline] = useState<DraftContent>(() => emptyContent(defaultReplyTo));
  // attachmentNames in here are the ones still to be attached again.
  const [words, setWords] = useState<DraftContent>(baseline);
  const [files, setFiles] = useState<File[]>([]);
  // Changes whenever different words are put in the form, so per-send answers
  // (permission, preview) start over.
  const [formKey, setFormKey] = useState(0);

  const [loadProblem, setLoadProblem] = useState<{ id: string; why: "failed" | "gone" } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [missed, setMissed] = useState<{ why: Missed; onSend: boolean; until?: string } | null>(null);

  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState<SendProgress | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentMsg, setSentMsg] = useState<string | null>(null);
  // The email in the form, saved or not, may already have reached someone.
  // `text` says what failed, when that is known. Goes when the form is replaced.
  const [doubt, setDoubt] = useState<{ at: string; text: string | null } | null>(null);
  // Drafts that were sent but couldn't be removed; one notice each.
  const [leftovers, setLeftovers] = useState<Leftover[]>([]);
  const dropLeftover = (id: string) => setLeftovers((all) => all.filter((l) => l.draft.id !== id));
  // Goes up when a draft is saved or a leftover one removed, so an open list reads again.
  const [listVersion, setListVersion] = useState(0);

  // A save or send can finish after the person changed tab or left the page:
  // use the address as it is then, and none at all once this is gone.
  const setAddress = useRef(onDraftId);
  useEffect(() => {
    setAddress.current = onDraftId;
  });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // For work that finishes later: the form as it is then, not when it began.
  const latest = useRef<{
    formKey: number;
    changed: boolean;
    save: (asNew?: boolean) => Promise<SaveOutcome>;
    forget: (id: string) => void;
  }>({ formKey: 0, changed: false, save: async () => "failed", forget: () => {} });
  const running = useRef<{ run: Promise<SaveOutcome>; formKey: number } | null>(null);

  // What a save records of the contact list; null until it has loaded.
  const listed = useRef<Pick<DraftContent, "known" | "others"> | null>(null);
  const setListed = useCallback((now: Pick<DraftContent, "known" | "others"> | null) => {
    listed.current = now;
  }, []);

  const attached = files.map((f) => f.name);
  const missingFiles = words.attachmentNames.filter((n) => !attached.includes(n));
  const content: DraftContent = { ...words, attachmentNames: [...attached, ...missingFiles] };
  const changed = !sameContent(content, baseline);
  const canSave = changed && (hasWords(content) || draft !== null);

  const show = (c: DraftContent, d: EmailDraft | null) => {
    setWords(c);
    setBaseline(c);
    setDraft(d);
    setFiles([]);
    setSavedAt(null);
    setSaveFailed(false);
    setSendError(null);
    setDoubt(null);
    setFormKey((k) => k + 1);
  };
  const startNew = () => {
    show(emptyContent(defaultReplyTo), null);
    setLoadProblem(null);
    onDraftId(null);
  };

  // The address lost its draft (the sidebar's Email link): start a new one.
  const [lastId, setLastId] = useState(draftId);
  if (lastId !== draftId && !sending) {
    setLastId(draftId);
    if (draftId === null && draft) show(emptyContent(defaultReplyTo), null);
  }

  const waiting = draftId !== null && draft?.id !== draftId;
  const problem = waiting && loadProblem?.id === draftId ? loadProblem.why : null;
  useEffect(() => {
    if (!waiting || !draftId) return;
    let cancelled = false;
    fetchDraft(orgId, draftId).then(
      (d) => {
        if (cancelled) return;
        setRetrying(false);
        if (!d) setLoadProblem({ id: draftId, why: "gone" });
        else {
          setLoadProblem(null);
          show(d.content, d);
        }
      },
      () => {
        if (cancelled) return;
        setRetrying(false);
        setLoadProblem({ id: draftId, why: "failed" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [orgId, draftId, waiting, attempt]);

  /** Put a draft in the form. The caller has already dealt with unsaved words. */
  const open = (id: string) => {
    setSentMsg(null);
    setLoadProblem(null);
    setAttempt((n) => n + 1); // the one that failed may be tapped again
    // The old email goes now, not when the new one arrives, so nothing that
    // finishes in between acts on it. The same draft is read again; someone may
    // have changed it.
    show(emptyContent(defaultReplyTo), null);
    onDraftId(id);
  };

  // Records who it would go to now, so anyone who fits its filters later is
  // asked about. People not decided on aren't in it, so they still are too.
  const toSave = (): DraftContent => ({ ...content, ...listed.current });
  const settle = (d: EmailDraft, c: DraftContent) => {
    setDraft(d);
    dropLeftover(d.id); // it has moved on
    setBaseline(c);
    // Unless they were changed while it was being saved.
    setWords((w) => ({
      ...w,
      ...(w.known === content.known && w.others === content.others ? { known: c.known, others: c.others } : {}),
      excluded: w.excluded === content.excluded ? c.excluded : w.excluded,
    }));
  };
  const accept = (d: EmailDraft, c: DraftContent) => {
    settle(d, c);
    setSavedAt(d.version);
    if (mounted.current) setAddress.current(d.id);
  };

  const save = async (asNew = false): Promise<SaveOutcome> => {
    if (running.current) {
      // Let that one finish, then save whatever it didn't have. How it went only
      // matters here if it was saving this same email.
      const { run, formKey: its } = running.current;
      if ((await run) === "missed" && its === latest.current.formKey) return "missed";
      return asNew || latest.current.changed ? latest.current.save(asNew) : "saved";
    }
    const run = saveNow(asNew);
    running.current = { run, formKey };
    try {
      return await run;
    } finally {
      if (running.current?.run === run) running.current = null;
    }
  };
  const saveNow = async (asNew: boolean): Promise<SaveOutcome> => {
    setSaving(true);
    setSentMsg(null);
    setSendError(null);
    setSaveFailed(false);
    const c = toSave();
    // Different words may be in the form by the time this lands. The save still
    // counts, but it is not about them.
    const replaced = () => latest.current.formKey !== formKey;
    let after = () => {};
    let outcome: SaveOutcome = "saved";
    try {
      let r: WriteResult;
      if (draft && !asNew) r = await updateDraft(orgId, draft, c);
      else {
        let mark = draft?.sendStartedAt ?? doubt?.at ?? null;
        if (draft && asNew) {
          const theirs = await fetchDraft(orgId, draft.id);
          if (theirs) {
            // Being sent there, this copy waits for that send too.
            mark = theirs.sendStartedAt ?? mark;
            // Keep out anyone removed there meanwhile.
            const before = baseline.excluded;
            c.excluded = [...new Set([...c.excluded, ...theirs.content.excluded.filter((id) => !before.includes(id))])];
          } else if (!mark) {
            // Sent or deleted. Either way nobody is still sending it.
            mark = new Date().toISOString();
            noteSendEnded(mark);
          }
        }
        r = { ok: true, draft: await createDraft(orgId, c, mark) };
      }
      if (r.ok) after = () => accept(r.draft, c);
      else {
        outcome = "missed";
        after = () => setMissed({ why: r.why, onSend: false });
      }
    } catch {
      outcome = "failed";
      after = () => setSaveFailed(true);
    }
    // Drawn before this returns, so whoever waited for it sees the saved form.
    flushSync(() => {
      if (!replaced()) after();
      setSaving(false);
      setListVersion((n) => n + 1);
    });
    return outcome;
  };

  /** The draft in the form was deleted from the list. Unsaved words stay, as a new email. */
  const forget = (id: string) => {
    dropLeftover(id);
    if (id !== draftId && id !== draft?.id) return;
    if (changed) {
      const at = draft?.sendStartedAt;
      if (at) setDoubt((d) => d ?? { at, text: null }); // the words may still have gone out
      setBaseline(emptyContent(defaultReplyTo));
      setDraft(null);
      setSavedAt(null);
      onDraftId(null);
    } else startNew();
  };

  const removeLeftover = async (l: Leftover, first = false) => {
    const d = l.draft;
    // By the time this is back the draft may have been sent again or opened and
    // saved; then its notice is gone, and stays gone.
    const say = (now: Leftover) =>
      setLeftovers((all) => all.map((x) => (x.draft.id === d.id && x.draft.version === d.version ? now : x)));
    if (!first) setSentMsg(null);
    let gone = false;
    let left: Leftover = { ...l, failed: !first };
    try {
      gone = await deleteDraft(orgId, d);
      if (!gone) {
        // Deleting it from here on means the draft as it is now.
        const now = await fetchDraft(orgId, d.id);
        gone = !now;
        if (now) left = { ...l, draft: now, changed: true, failed: false };
      }
    } catch {
      /* said by the notice */
    }
    if (gone) dropLeftover(d.id);
    else if (first) setLeftovers((all) => [...all.filter((x) => x.draft.id !== d.id), left]);
    else say(left);
    if (gone && !first && mounted.current) {
      latest.current.forget(d.id);
      // Not over the result of a send that finished meanwhile.
      setSentMsg((m) => m ?? `Draft “${d.content.subject.trim() || "No subject"}” deleted.`);
    }
    setListVersion((n) => n + 1);
    return gone;
  };

  /** True when how it went is said at the top of the page, not by the button. */
  const send = async (playerIds: string[]): Promise<boolean> => {
    if (playerIds.length === 0) return false; // the function reads none as everyone
    const until = sendingUntil(draft?.sendStartedAt ?? doubt?.at);
    if (until) {
      setMissed({ why: "sending", onSend: true, until });
      return false;
    }
    const startedAt = new Date().toISOString();
    const sentContent = toSave();
    const replyTo = content.replyTo.trim();
    setSendError(null);
    setSentMsg(null);
    setSaveFailed(false);
    setDoubt((d) => d && { ...d, text: null }); // that was the last try
    setProgress(null);
    setSending(true);
    let claimed: EmailDraft | null = null;
    let sent = 0;
    let failed = 0;
    let uncertain = false;
    let removed = true;
    let total = playerIds.length;

    // Said after a send that stopped. `clean`: known that nothing went out.
    const stopped = async (message: string, clean: boolean) => {
      if (claimed && clean) {
        try {
          const r = await updateDraft(orgId, claimed, sentContent, draft?.sendStartedAt ?? null);
          if (r.ok) setDraft(r.draft);
        } catch {
          /* it stays marked, which only makes the page warn */
        }
      }
      if (!clean) setDoubt({ at: startedAt, text: null });
      setSendError(
        clean
          ? `${message} Nothing was sent.`
          : `${message} ${
              sent > 0
                ? `At least ${sent} of ${total} emails went out.`
                : "Some of these emails may have gone out."
            } Check History before sending again.`,
      );
    };

    try {
      // Read before the claim, so a file that can't be read isn't taken for a send.
      let encoded: { filename: string; contentBase64: string }[];
      try {
        encoded = await Promise.all(
          files.map(async (f) => ({ filename: f.name, contentBase64: await fileToBase64(f) })),
        );
      } catch {
        setSendError(`${sendErrorText("attachment_invalid")} Nothing was sent.`);
        return false;
      }
      if (draft) {
        // Save it and claim it in one step: only one person's claim can match.
        try {
          const r = await updateDraft(orgId, draft, sentContent, startedAt);
          if (!r.ok) {
            setMissed({ why: r.why, onSend: true });
            return false;
          }
          claimed = r.draft;
          settle(r.draft, sentContent);
        } catch {
          setSendError("Couldn't reach the server, so nothing was sent. Try again.");
          return false;
        }
      }

      const base = {
        organizationId: orgId,
        subject: content.subject.trim(),
        body: content.body,
        consent: true,
        playerIds,
        bodyIsHtml: content.bodyIsHtml,
        ...(replyTo ? { replyTo } : {}),
      };
      // Without attachments one call sends to everyone; with them the function
      // sends a window at a time until nextCursor is null.
      let cursor: number | null = 0;
      let broadcastId: string | undefined;
      if (files.length > 0) setProgress({ sent, failed, total });
      while (cursor !== null) {
        const { data, error } = await supabase.functions.invoke(FN, {
          body: files.length > 0 ? { ...base, attachments: encoded, cursor, limit: SEND_WINDOW, broadcastId } : base,
        });
        if (error) {
          const reason = await readFnError(error);
          const status = (error as { context?: { status?: number } }).context?.status;
          const clean = sent === 0 && failed === 0 && nothingWasSent(status, reason, broadcastId !== undefined);
          await stopped(sendErrorText(reason), clean);
          return false;
        }
        const r = data as SendReply;
        total = r.recipientCount ?? total;
        failed += r.failed ?? 0;
        uncertain ||= !!r.uncertain;
        sent += r.sent ?? total;
        broadcastId = r.broadcastId;
        cursor = r.nextCursor ?? null;
        if (files.length > 0) setProgress({ sent, failed, total });
      }

      if (failed > 0) {
        // Keep the email and its draft, marked: some people still don't have it.
        setDoubt({
          at: startedAt,
          text: `${failed} of ${total} emails ${uncertain ? "couldn't be confirmed and may have gone out" : "failed"}. The other ${sent} went out.`,
        });
        return true;
      }
      if (claimed) {
        const d = claimed;
        removed = await removeLeftover({ draft: d, sentAs: d.content.subject.trim(), count: sent, changed: false, failed: false }, true);
      }
      const people = `${sent} contact${sent === 1 ? "" : "s"}`;
      // Otherwise the notice about the draft still listed says it was sent.
      if (removed) setSentMsg(`Your message is being sent to ${people}. Track it on the History tab.`);
      show(emptyContent(defaultReplyTo), null);
      if (mounted.current) setAddress.current(null);
      return true;
    } catch (e) {
      await stopped(sendErrorText((e as { message?: string })?.message ?? ""), false);
      return false;
    } finally {
      noteSendEnded(startedAt);
      setSending(false);
      setProgress(null);
    }
  };

  useLayoutEffect(() => {
    latest.current = { formKey, changed, save, forget };
  });

  return {
    words, setWords, files, setFiles, formKey, missingFiles,
    draft, changed, canSave,
    loading: waiting && problem === null,
    problem, retrying,
    retry: () => {
      setRetrying(true);
      setAttempt((n) => n + 1);
    },
    open, startNew, forget,
    save, saving, saveFailed, savedAt,
    setListed,
    missed, clearMissed: () => setMissed(null),
    maybeSentAt: draft?.sendStartedAt ?? doubt?.at ?? null,
    failedText: doubt?.text ?? null,
    send, sending, progress, sendError, sentMsg,
    leftovers, removeLeftover, listVersion,
  };
}
export type EmailDraftState = ReturnType<typeof useEmailDraft>;
