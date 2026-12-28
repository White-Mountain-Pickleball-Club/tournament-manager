import { supabase } from "../supabase";
import type { Json, Tables } from "../types/supabase";
import { parseFilters, parseOthers, type DraftContent } from "./emailDraftRules";

// Saved, unsent club emails. RLS limits every call to the club's members.
//
// `version` (the row's updated_at) goes with every write. A write that matches
// no row means someone else changed, sent or deleted the draft since it was
// loaded, and nothing was written.

export type EmailDraft = {
  id: string;
  version: string;
  content: DraftContent;
  /** Set when a send began and wasn't known to have failed cleanly. */
  sendStartedAt: string | null;
};

export type Missed = "changed" | "sending" | "gone";
export type WriteResult = { ok: true; draft: EmailDraft } | { ok: false; why: Missed };

function toDraft(r: Tables<"email_drafts">): EmailDraft {
  return {
    id: r.id,
    version: r.updated_at,
    sendStartedAt: r.send_started_at,
    content: {
      subject: r.subject,
      body: r.body,
      bodyIsHtml: r.body_is_html,
      replyTo: r.reply_to,
      filters: parseFilters(r.recipient_filters),
      excluded: r.excluded_player_ids,
      known: r.known_player_ids,
      others: parseOthers(r.recipient_filters),
      attachmentNames: r.attachment_names,
    },
  };
}

const toRow = (c: DraftContent) => ({
  subject: c.subject,
  body: c.body,
  body_is_html: c.bodyIsHtml,
  reply_to: c.replyTo,
  recipient_filters: { ...c.filters, others: c.others } as unknown as Json,
  excluded_player_ids: c.excluded,
  known_player_ids: c.known,
  attachment_names: c.attachmentNames,
});

export async function fetchDrafts(orgId: string): Promise<EmailDraft[]> {
  const { data, error } = await supabase
    .from("email_drafts")
    .select("*")
    .eq("organization_id", orgId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data.map(toDraft);
}

/** Null when it was sent, deleted, or belongs to another club. */
export async function fetchDraft(orgId: string, id: string): Promise<EmailDraft | null> {
  const { data, error } = await supabase
    .from("email_drafts")
    .select("*")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  // 22P02: the address holds something that isn't an id.
  if (error && error.code !== "22P02") throw new Error(error.message);
  return data ? toDraft(data) : null;
}

/** `sendStartedAt`: set when these words may already have gone out. */
export async function createDraft(orgId: string, content: DraftContent, sendStartedAt: string | null = null): Promise<EmailDraft> {
  const { data, error } = await supabase
    .from("email_drafts")
    .insert({ organization_id: orgId, ...toRow(content), send_started_at: sendStartedAt })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return toDraft(data);
}

// Sends from this browser tab that have ended. Their marks don't mean someone
// else is still sending. Kept over a reload; by time, as the database writes
// the same moment differently.
const ENDED = "emailSendsEnded";
const ended = new Set<number>();
export function noteSendEnded(at: string): void {
  ended.add(Date.parse(at));
  try {
    sessionStorage.setItem(ENDED, JSON.stringify([...storedEnded(), Date.parse(at)]));
  } catch {
    /* storage is off: remembered until a reload */
  }
}
function storedEnded(): number[] {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(ENDED) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

// A send with PDFs to the most people allowed takes about 25 minutes, so a mark
// this recent may still be going out.
const MAY_RUN_MS = 60 * 60 * 1000;
/** When a send started elsewhere is surely over, to the next full minute; null
 *  when it is by now. */
export function sendingUntil(mark: string | null | undefined): string | null {
  if (!mark) return null;
  const at = Date.parse(mark);
  if (ended.has(at) || storedEnded().includes(at) || Date.now() - at >= MAY_RUN_MS) return null;
  return new Date(Math.ceil((at + MAY_RUN_MS) / 60_000) * 60_000).toISOString();
}

/** Why a write matched nothing. */
async function whyMissed(orgId: string, id: string): Promise<Missed> {
  const now = await fetchDraft(orgId, id);
  return !now ? "gone" : now.sendStartedAt ? "sending" : "changed";
}

/** Saves over the version that was loaded. `sendStartedAt` claims it for a
 *  send (only one person's claim can match) or, as null, releases it. */
export async function updateDraft(
  orgId: string,
  draft: EmailDraft,
  content: DraftContent,
  sendStartedAt: string | null = draft.sendStartedAt,
): Promise<WriteResult> {
  const { data, error } = await supabase
    .from("email_drafts")
    .update({ ...toRow(content), send_started_at: sendStartedAt })
    .eq("organization_id", orgId)
    .eq("id", draft.id)
    .eq("updated_at", draft.version)
    .select("*");
  if (error) throw new Error(error.message);
  return data.length > 0
    ? { ok: true, draft: toDraft(data[0]) }
    : { ok: false, why: await whyMissed(orgId, draft.id) };
}

/** True when the draft is gone; false when someone changed it, so it was kept. */
export async function deleteDraft(orgId: string, draft: Pick<EmailDraft, "id" | "version">): Promise<boolean> {
  const { data, error } = await supabase
    .from("email_drafts")
    .delete()
    .eq("organization_id", orgId)
    .eq("id", draft.id)
    .eq("updated_at", draft.version)
    .select("id");
  if (error) throw new Error(error.message);
  return data.length > 0 || (await whyMissed(orgId, draft.id)) === "gone";
}
