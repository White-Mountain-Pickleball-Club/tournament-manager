import { useEffect, useState } from "react";
import { ConfirmModal } from "../../components/ConfirmModal";
import { ErrorBox } from "../../components/ActionError";
import { LoadRetry } from "../../components/LoadRetry";
import { draftPreview, draftTime } from "../../lib/emailDraftRules";
import { deleteDraft, fetchDrafts, type EmailDraft } from "../../lib/emailDrafts";
import {
  bodyFontStack, cream, dangerFg, ink, inkSoft, inlineActionStyle, rule, ruleSoft, statusPanelStyle,
} from "../../lib/publicTheme";
import { EmailEmptyBox } from "./EmailEmptyBox";

// The club's saved, unsent emails (the "Drafts" tab of the Email page).
export function EmailDrafts({
  orgId,
  openId,
  busy,
  sendingId,
  version,
  onOpen,
  onDeleted,
  onCompose,
}: {
  orgId: string;
  /** The draft in the form right now. */
  openId: string | null;
  /** An email is being sent or saved; opening another would replace it. */
  busy: boolean;
  /** The draft going out right now. */
  sendingId: string | null;
  /** Changes when the list should be read again. */
  version: number;
  onOpen: (id: string) => void;
  onDeleted: (id: string) => void;
  onCompose: () => void;
}) {
  const [drafts, setDrafts] = useState<EmailDraft[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [asking, setAsking] = useState<EmailDraft | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const [deleted, setDeleted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchDrafts(orgId).then(
      (d) => {
        if (cancelled) return;
        setDrafts(d);
        setFailed(false);
        setRetrying(false);
      },
      () => {
        if (cancelled) return;
        setFailed(true);
        setRetrying(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [orgId, attempt, version]);

  const remove = async (d: EmailDraft) => {
    setProblem(null);
    setDeleted(false);
    try {
      if (await deleteDraft(orgId, d)) {
        setDrafts((list) => (list ?? []).filter((x) => x.id !== d.id));
        setDeleted(true);
        onDeleted(d.id);
      } else {
        setProblem({ id: d.id, text: "Someone just changed this draft, so it was kept. Look at it again before deleting." });
        setAttempt((n) => n + 1);
      }
    } catch {
      setProblem({ id: d.id, text: "Couldn't delete this draft. It's still here. Try again." });
    } finally {
      setAsking(null);
    }
  };

  if (failed) {
    return (
      <LoadRetry
        text="Couldn't load your drafts."
        retrying={retrying}
        onRetry={() => {
          setRetrying(true);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  if (drafts === null) {
    return (
      <div role="status" aria-label="Loading drafts" style={{ display: "grid", gap: 12 }}>
        {[0, 1].map((i) => (
          <div key={i} className="skeleton-pulse" style={{ height: 132, borderRadius: 10, background: ruleSoft }} />
        ))}
      </div>
    );
  }

  return (
    <div>
      <div role="status">
        {deleted && <div style={{ ...statusPanelStyle("success"), marginBottom: 12 }}>Draft deleted.</div>}
      </div>
      {drafts.length === 0 ? (
        <EmailEmptyBox action="Write an email" onAction={onCompose}>
          No drafts yet. Save an email while you're writing and it shows here.
        </EmailEmptyBox>
      ) : (
        <>
          <p style={{ margin: "0 0 12px", fontSize: 13, color: inkSoft, lineHeight: 1.5 }}>
            {busy
              ? "An email is being sent or saved. You can open or delete drafts when it finishes."
              : "Drafts are shared with your club's staff. Tap one to open it, or delete it."}
          </p>
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 12 }}>
            {drafts.map((d) => (
              <li key={d.id} style={{ border: `1px solid ${rule}`, borderRadius: 10, overflow: "hidden", minWidth: 0 }}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onOpen(d.id)}
                  style={{
                    display: "block", width: "100%", minHeight: 44, textAlign: "left", background: cream, border: "none",
                    cursor: busy ? "default" : "pointer", padding: "14px 16px", fontFamily: bodyFontStack, color: ink,
                    overflowWrap: "anywhere",
                  }}
                >
                  <span style={{ display: "block", fontWeight: 700, fontSize: 15 }}>
                    {d.content.subject.trim() || "No subject"}
                  </span>
                  <span style={{ ...clampTwo, fontSize: 14, marginTop: 2 }}>
                    {draftPreview(d.content.body, d.content.bodyIsHtml) || "No message yet"}
                  </span>
                  <span style={{ display: "block", fontSize: 12, color: inkSoft, marginTop: 4 }}>
                    Saved {draftTime(d.version)}
                    {d.id === openId && " · open in Compose"}
                  </span>
                  {d.id === sendingId ? (
                    <span style={{ display: "block", fontSize: 13, fontWeight: 600, marginTop: 8 }}>Sending now…</span>
                  ) : d.sendStartedAt && (
                    <span style={{ ...statusPanelStyle("warn"), display: "block", fontSize: 13, marginTop: 8, padding: "8px 12px" }}>
                      May already have been sent. Check History before sending it again.
                    </span>
                  )}
                </button>
                <div style={{ borderTop: `1px solid ${ruleSoft}`, padding: "0 16px" }}>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Delete draft: ${d.content.subject.trim() || "No subject"}`}
                    onClick={() => setAsking(d)}
                    style={{ ...inlineActionStyle, minWidth: 44, color: dangerFg, opacity: busy ? 0.6 : 1 }}
                  >
                    Delete
                  </button>
                  {problem?.id === d.id && (
                    <div style={{ paddingBottom: 12 }}>
                      <ErrorBox message={problem.text} />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {asking && (
        <ConfirmModal
          title="Delete this draft?"
          body={<>“{asking.content.subject.trim() || "No subject"}” will be removed for all staff. This can't be undone.</>}
          cancelLabel="Keep draft"
          confirmLabel="Delete draft"
          onCancel={() => setAsking(null)}
          onConfirm={() => remove(asking)}
        />
      )}
    </div>
  );
}

const clampTwo = {
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
} as const;
