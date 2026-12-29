import { useState } from "react";
import { supabase } from "../../supabase";
import { ActionError } from "../../components/ActionError";
import { filesToAttachments } from "../../lib/emailAttachments";
import { listNames, sendErrorText, testErrorText, testResultText, type DraftContent, type TestReply } from "../../lib/emailDraftRules";
import { EMAIL_RE, fieldLabel, fieldStyle, readFnError } from "./contactsUi";
import { ctaSecondaryStyle, dangerFg, ink, inkSoft, rule, statusPanelStyle } from "../../lib/publicTheme";

// "Send a test": the email as it stands in the form, saved or not, to the
// sender, the club's admins and/or one typed address. Never to contacts.
export function EmailTestSend({
  orgId,
  words,
  files,
  replyToValid,
  senderEmail,
  sending,
}: {
  orgId: string;
  words: DraftContent;
  files: File[];
  replyToValid: boolean;
  senderEmail: string;
  /** The real email is going out. */
  sending: boolean;
}) {
  const [me, setMe] = useState(true);
  const [admins, setAdmins] = useState(false);
  const [other, setOther] = useState("");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const typed = other.trim();
  const typedValid = !typed || EMAIL_RE.test(typed);
  const needs = [
    !words.subject.trim() && "a subject",
    !words.body.trim() && "a message",
    !replyToValid && "a valid reply-to address",
    !me && !admins && !typed && "someone to send to",
    !typedValid && "a valid other address",
  ].filter((n): n is string => !!n);
  const off = needs.length > 0 || testing || sending;

  const sendTest = async () => {
    setTesting(true);
    setResult(null);
    try {
      let attachments: Awaited<ReturnType<typeof filesToAttachments>>;
      try {
        attachments = await filesToAttachments(files);
      } catch {
        setResult({ ok: false, text: sendErrorText("attachment_invalid") });
        return;
      }
      const replyTo = words.replyTo.trim();
      const { data, error } = await supabase.functions.invoke("send-contact-broadcast", {
        // Never add `consent` here: without it, a server that doesn't know
        // `test` refuses instead of emailing the whole club.
        body: {
          organizationId: orgId,
          subject: words.subject.trim(),
          body: words.body,
          bodyIsHtml: words.bodyIsHtml,
          test: { me, admins, ...(typed ? { email: typed } : {}) },
          ...(replyTo ? { replyTo } : {}),
          ...(attachments.length > 0 ? { attachments } : {}),
        },
      });
      setResult(error ? { ok: false, text: testErrorText(await readFnError(error)) } : testResultText(data as TestReply, typed));
    } catch {
      setResult({ ok: false, text: testErrorText("") });
    } finally {
      setTesting(false);
    }
  };

  const check = (label: string, hint: string, on: boolean, set: (v: boolean) => void) => (
    <label style={{ display: "flex", gap: 10, alignItems: "center", minHeight: 44, fontSize: 14, color: ink, cursor: "pointer" }}>
      <input type="checkbox" checked={on} disabled={testing || sending} onChange={(e) => set(e.target.checked)} style={{ width: 16, height: 16, flexShrink: 0 }} />
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        {label} <span style={{ color: inkSoft, fontSize: 13 }}>· {hint}</span>
      </span>
    </label>
  );

  return (
    <fieldset style={{ border: `1px solid ${rule}`, borderRadius: 8, padding: "4px 14px 14px", margin: "0 0 14px", minWidth: 0 }}>
      <legend style={{ ...fieldLabel, marginBottom: 0, padding: "0 6px" }}>Send a test first</legend>
      {check("Me", senderEmail || "your sign-in email", me, setMe)}
      {check("Club admins", "every owner and admin", admins, setAdmins)}
      <label style={{ ...fieldLabel, marginTop: 6 }} htmlFor="email-test-other">Another address (optional)</label>
      <input
        id="email-test-other"
        type="email"
        value={other}
        disabled={testing || sending}
        onChange={(e) => setOther(e.target.value)}
        placeholder="name@example.com"
        autoComplete="off"
        style={{ ...fieldStyle, marginBottom: 10, ...(typedValid ? null : { borderColor: dangerFg }) }}
      />
      <button
        type="button"
        // Not `disabled`: sending would drop keyboard focus.
        aria-disabled={off}
        aria-describedby="email-test-note"
        onClick={() => {
          if (!off) void sendTest();
        }}
        style={{ ...ctaSecondaryStyle, minHeight: 44, ...(off ? { opacity: 0.6, cursor: "not-allowed" } : null) }}
      >
        {testing ? "Sending test…" : "Send test"}
      </button>
      <p id="email-test-note" style={{ margin: "8px 0 0", fontSize: 13, color: inkSoft, lineHeight: 1.5 }}>
        {needs.length > 0 ? `A test needs ${listNames(needs)}.` : "Your contacts don't get this. The subject starts with [TEST]."}
      </p>
      <div role="status">
        {result?.ok && <div style={{ ...statusPanelStyle("success"), marginTop: 10 }}>{result.text}</div>}
      </div>
      {result && !result.ok && <ActionError message={result.text} />}
    </fieldset>
  );
}
