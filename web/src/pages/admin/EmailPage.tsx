import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../auth/AuthProvider";
import { ConfirmModal } from "../../components/ConfirmModal";
import { LoadRetry } from "../../components/LoadRetry";
import { SectionTabs } from "../../components/SectionTabs";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { useEmailDraft, type Leftover } from "../../hooks/useEmailDraft";
import { useLeaveGuard } from "../../hooks/useLeaveGuard";
import { clockTime, draftTime } from "../../lib/emailDraftRules";
import { bodyFontStack, dangerFg, ink, inkSoft, inlineActionStyle, statusPanelStyle } from "../../lib/publicTheme";
import { displayHeading } from "./contactsUi";
import { EmailCompose } from "./EmailCompose";
import { DeleteDraftModal, EmailDrafts } from "./EmailDrafts";
import { EmailEmptyBox } from "./EmailEmptyBox";
import { EmailHistory } from "./EmailHistory";

const TABS = [
  { key: "compose", label: "Compose" },
  { key: "drafts", label: "Drafts" },
  { key: "history", label: "History" },
] as const;
type Tab = (typeof TABS)[number]["key"];
// What to do once unsaved words are dealt with.
type Next = { kind: "open"; id: string } | { kind: "new" } | { kind: "leave"; to: string };

// Email a club's contact list: write it (Compose), come back to one that isn't
// finished (Drafts), and see how sent ones landed (History).
export default function EmailPage() {
  const { org, role } = useCurrentOrg();
  const { user } = useAuth();
  if (!org) return null;
  return (
    <EmailWorkspace
      key={org.id}
      orgId={org.id}
      clubReplyTo={org.contact_email ?? null}
      senderEmail={user?.email ?? ""}
      canEditDefault={role === "owner" || role === "admin"}
    />
  );
}

function EmailWorkspace({
  orgId,
  clubReplyTo,
  senderEmail,
  canEditDefault,
}: {
  orgId: string;
  clubReplyTo: string | null;
  senderEmail: string;
  canEditDefault: boolean;
}) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((t) => t.key === params.get("tab"))?.key ?? "compose";
  const go = (tabTo: Tab | null, draft?: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tabTo) {
          next.delete("type");
          if (tabTo === "compose") next.delete("tab");
          else next.set("tab", tabTo);
        }
        if (draft === null) next.delete("draft");
        else if (draft !== undefined) next.set("draft", draft);
        return next;
      },
      { replace: true },
    );

  const [savedDefaultTo, setSavedDefaultTo] = useState(clubReplyTo);
  const draftId = params.get("draft");
  const email = useEmailDraft({
    orgId,
    draftId,
    onDraftId: (id) => go(null, id),
    defaultReplyTo: (savedDefaultTo || senderEmail).trim(),
  });

  const [asking, setAsking] = useState<Next | null>(null);
  const [deleting, setDeleting] = useState<Leftover | null>(null);
  const unsaved = email.canSave;
  const proceed = (next: Next) => {
    setAsking(null);
    if (next.kind === "open") {
      email.open(next.id);
      go("compose", next.id);
    } else {
      email.startNew();
      if (next.kind === "leave") navigate(next.to);
      else go("compose", null);
    }
  };
  const request = (next: Next) => {
    if (!unsaved) proceed(next);
    else if (next.kind === "open" && next.id === draftId) go("compose");
    else setAsking(next);
  };
  useLeaveGuard(
    unsaved || email.sending,
    useCallback((to: string) => setAsking({ kind: "leave", to }), []),
    unsaved && !email.sending,
  );

  // A send's result is at the top; the button that sent it is at the bottom.
  // The send dialog puts focus here when it closes, which scrolls it into view.
  const result = useRef<HTMLDivElement>(null);
  const { sentMsg, missed, leftovers, failedText } = email;

  // One dialog at a time. A save still running when the question came up can end
  // under it: a conflict takes the question's place, and once everything is
  // saved there is nothing to ask, so the page goes where it was asked to.
  const [answering, setAnswering] = useState(false);
  if (missed && asking) setAsking(null);
  const settled = unsaved || answering ? null : asking;
  const carryOn = useRef(proceed);
  useEffect(() => {
    carryOn.current = proceed;
  });
  useEffect(() => {
    if (settled) carryOn.current(settled);
  }, [settled]);
  const afterMissed = useRef<HTMLElement | null>(null);

  const stateLine = email.changed
    ? email.draft ? "Unsaved changes" : "Not saved"
    : email.draft ? `Saved ${draftTime(email.draft.version)}` : "New email";

  const historyFirst = (
    <>
      Check who got it before sending it again.
      <button type="button" onClick={() => go("history")} style={{ ...inlineActionStyle, display: "flex", color: "inherit" }}>
        Open History
      </button>
    </>
  );

  return (
    <div style={{ fontFamily: bodyFontStack, color: ink }}>
      <h1 style={{ ...displayHeading, marginBottom: 14 }}>Email</h1>

      <SectionTabs tabs={TABS} value={tab} onChange={(t) => go(t)} idPrefix="email" ariaLabel="Email" />

      <div ref={result} tabIndex={-1} style={{ scrollMarginBlock: 80, outline: "none" }}>
        <div role="status">
          {sentMsg && <div style={{ ...statusPanelStyle("success"), marginBottom: 16 }}>{sentMsg}</div>}
        </div>
        {/* A save can fail after a move to another tab. */}
        {tab !== "compose" && email.saveFailed && (
          <div role="alert" style={{ ...statusPanelStyle("warn"), marginBottom: 16 }}>
            Couldn't save your email. Your words are still here.
            <button type="button" onClick={() => go("compose")} style={{ ...inlineActionStyle, display: "flex", color: "inherit" }}>
              Open the email
            </button>
          </div>
        )}
        {leftovers.map((leftover) => (
          <div key={leftover.draft.id} role="alert" style={{ ...statusPanelStyle("warn"), marginBottom: 16, overflowWrap: "anywhere" }}>
            “{leftover.sentAs}” was sent to {leftover.count} contact{leftover.count === 1 ? "" : "s"}, but its draft is still listed. Don't send it again.
            {leftover.changed && <strong> Someone changed it since, so it was kept. Look at it before deleting it.</strong>}
            {leftover.failed && <strong> Couldn't delete it. Try again.</strong>}
            <div style={{ display: "flex", flexWrap: "wrap", columnGap: 20 }}>
              {leftover.changed && (
                <button
                  type="button"
                  disabled={email.saving}
                  onClick={() => request({ kind: "open", id: leftover.draft.id })}
                  style={{ ...inlineActionStyle, color: "inherit" }}
                >
                  Open draft
                </button>
              )}
              <button
                type="button"
                disabled={email.saving}
                aria-label={`Delete draft: ${leftover.draft.content.subject.trim() || "No subject"}`}
                onClick={() => setDeleting(leftover)}
                style={{ ...inlineActionStyle, minWidth: 44, color: dangerFg }}
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Kept while another tab is open, so nothing typed is lost. */}
      <div role="tabpanel" id="email-panel-compose" aria-labelledby="email-tab-compose" hidden={tab !== "compose"}>
        {email.problem === "gone" ? (
          <EmailEmptyBox action="Write an email" onAction={() => proceed({ kind: "new" })}>
            This draft was sent or deleted.
          </EmailEmptyBox>
        ) : email.problem === "failed" ? (
          <LoadRetry text="Couldn't open this draft." retrying={email.retrying} onRetry={email.retry} />
        ) : email.loading ? (
          <div role="status" style={{ color: inkSoft }}>Opening draft…</div>
        ) : (
          <>
            <p style={{ color: inkSoft, fontSize: 14, margin: "0 0 4px", maxWidth: 620, lineHeight: 1.5 }}>
              Choose who gets it, write it, then{" "}
              <a href="#email-actions" onClick={jumpToActions} style={{ color: ink, fontWeight: 600 }}>
                save a draft or send
              </a>
              .
            </p>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, minHeight: 44, marginBottom: 8 }}>
              <span style={{ fontSize: 13, color: inkSoft }}>{stateLine}</span>
              {(email.draft || unsaved) && (
                <button type="button" onClick={() => request({ kind: "new" })} style={{ ...inlineActionStyle, alignSelf: "center" }}>
                  New email
                </button>
              )}
            </div>
            {email.maybeSentAt && !email.sending && (
              <div role={failedText ? "alert" : undefined} style={{ ...statusPanelStyle("warn"), marginBottom: 16 }}>
{failedText ? (
                  <>
                    <strong>{failedText}</strong> Your email is still here.{" "}
                  </>
                ) : (
                  <>This may already have been sent ({draftTime(email.maybeSentAt)}). </>
                )}
                {historyFirst}
              </div>
            )}
            <EmailCompose
              orgId={orgId}
              email={email}
              resultRef={result}
              senderEmail={senderEmail}
              savedDefaultTo={savedDefaultTo}
              onDefaultReplyTo={setSavedDefaultTo}
              canEditDefault={canEditDefault}
            />
          </>
        )}
      </div>
      {tab === "drafts" && (
        <div role="tabpanel" id="email-panel-drafts" aria-labelledby="email-tab-drafts">
          <EmailDrafts
            orgId={orgId}
            openId={email.draft?.id ?? null}
            busy={email.saving}
            version={email.listVersion}
            onOpen={(id) => request({ kind: "open", id })}
            onDeleted={email.forget}
            onCompose={() => go("compose")}
          />
        </div>
      )}
      {tab === "history" && (
        <div role="tabpanel" id="email-panel-history" aria-labelledby="email-tab-history">
          <EmailHistory onCompose={() => go("compose")} />
        </div>
      )}

      {asking && !settled && (
        <ConfirmModal
          title="Save your changes first?"
          body={`${email.saveFailed ? "The last save didn't work. " : ""}This email has changes that aren't saved.${email.files.length > 0 ? " A draft doesn't keep attached PDFs, so attach them again before sending." : ""}`}
          destructive={false}
          cancelLabel="Keep editing"
          alternate={{ label: "Don't save", onClick: () => proceed(asking) }}
          confirmLabel="Save draft"
          onCancel={() => setAsking(null)}
          onConfirm={async () => {
            const next = asking;
            setAnswering(true);
            const how = await email.save();
            setAnswering(false);
            if (how === "saved") proceed(next);
            else {
              setAsking(null);
              go("compose");
            }
          }}
        />
      )}
      {deleting && (
        <DeleteDraftModal
          draft={deleting.draft}
          returnTo={result}
          onCancel={() => setDeleting(null)}
          onConfirm={async () => {
            await email.removeLeftover(deleting);
            setDeleting(null);
          }}
        />
      )}
      {missed && (
        <ConfirmModal
          title={
            missed.why === "gone" ? "This draft was sent or deleted"
            : missed.why === "sending" ? "Someone started sending this draft"
            : "Someone changed this draft"
          }
          body={
            <>
              {missed.onSend && <strong>Nothing was sent just now. </strong>}
              Your words are still here. Save them as a new draft, or keep editing.
              {missed.why !== "changed" && " Check History to see if it went out."}
              {missed.until && ` If it didn't, you can send it after ${clockTime(missed.until)}.`}
            </>
          }
          destructive={false}
          cancelLabel="Keep editing"
          alternate={missed.why === "changed" ? undefined : {
            label: "See History",
            onClick: () => {
              afterMissed.current = result.current; // Send is on the tab this leaves
              email.clearMissed();
              go("history");
            },
          }}
          confirmLabel="Save as new draft"
          returnTo={afterMissed}
          onCancel={() => {
            afterMissed.current = null;
            email.clearMissed();
          }}
          onConfirm={async () => {
            afterMissed.current = null;
            go("compose"); // where it says whether it saved
            await email.save(true);
            email.clearMissed();
          }}
        />
      )}
    </div>
  );
}

// Scrolls without putting a hash in the address, which holds the draft.
function jumpToActions(e: { preventDefault: () => void }) {
  e.preventDefault();
  const el = document.getElementById("email-actions");
  el?.scrollIntoView({ block: "center" });
  el?.querySelector<HTMLElement>("[aria-describedby]")?.focus({ preventScroll: true });
}
