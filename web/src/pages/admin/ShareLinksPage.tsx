import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { useResults } from "../../hooks/useResults";
import { loadReason, refusal } from "../../lib/refused";
import { ActionError } from "../../components/ActionError";
import { ConfirmModal } from "../../components/ConfirmModal";
import { ActionMenu } from "../../components/ActionMenu";
import {
  DESTINATIONS,
  cleanSlug,
  destinationOf,
  facebookShareUrl,
  shortUrl,
  slugProblem,
  targetPathFor,
  textShareUrl,
  type DestinationId,
} from "../../lib/shareLinks";
import type { Database } from "../../types/supabase";

type ShareLink = Database["public"]["Tables"]["share_links"]["Row"];
type Tournament = Pick<Database["public"]["Tables"]["tournaments"]["Row"], "id" | "name" | "slug">;

type Draft = { slug: string; label: string; destination: DestinationId; keepPath: string | null };
const emptyDraft = (): Draft => ({ slug: "", label: "", destination: "register", keepPath: null });

// Admin: make a short /s/<name> link for a page of this tournament, share it,
// and repoint it later — every post already out follows the new destination.
export default function ShareLinksPage() {
  const { org } = useCurrentOrg();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const { say, notices } = useResults();
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [loading, setLoading] = useState(true);
  const loadedOnce = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ShareLink | null>(null);
  const [busy_, setBusy_] = useState<Record<string, string>>({});
  const busyRows = Object.keys(busy_);
  const setBusyRow = (id: string, what: string | null) =>
    setBusy_((p) => {
      const n = { ...p };
      if (what) n[id] = what;
      else delete n[id];
      return n;
    });
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!org || !tournamentSlug) return;
    setError(null);
    const t = await supabase
      .from("tournaments")
      .select("id, name, slug")
      .eq("organization_id", org.id)
      .eq("slug", tournamentSlug)
      .is("deleted_at", null)
      .maybeSingle();
    if ((t.error || !t.data) && loadedOnce.current) {
      say("The list couldn't refresh. Check your connection.", undefined, true);
      return;
    }
    if (t.error || !t.data) {
      if (t.error) console.warn(t.error.message);
      setError(t.error ? loadReason(t.error.message) : "Tournament not found.");
      setLoading(false);
      return;
    }
    setTournament(t.data);
    const l = await supabase
      .from("share_links")
      .select("*")
      .eq("tournament_id", t.data.id)
      .order("created_at", { ascending: false });
    if (l.error) {
      console.warn(l.error.message);
      // After the first load, keep the list on screen and say the refresh failed.
      if (loadedOnce.current) say(`The list couldn't refresh. ${loadReason(l.error.message)}`, undefined, true);
      else setError(loadReason(l.error.message));
    } else {
      loadedOnce.current = true;
      const rows = l.data ?? [];
      setLinks(rows);
      // The row being edited was deleted by someone else: close the form and say so.
      setEditing((cur) => {
        if (cur && cur !== "new" && !rows.some((r) => r.id === cur)) {
          say("That shortcut was deleted by someone else.", undefined, true);
          return null;
        }
        return cur;
      });
    }
    setLoading(false);
  }, [org, tournamentSlug, say]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  if (!org || loading) return <div style={pageStyle}>Loading…</div>;
  if (error) return <div style={pageStyle}><ActionError message={error} onRetry={async () => { await load(); }} /></div>;
  if (!tournament) return null;

  const origin = window.location.origin;
  const pathFor = (d: Draft) =>
    d.keepPath ?? targetPathFor(org.slug, tournament.slug, d.destination);

  // Hand focus back to the row's own button once its form closes.
  const closeForm = () => {
    const id = editing;
    setEditing(null);
    if (id && id !== "new") window.setTimeout(() => document.querySelector<HTMLElement>(`.share-more-${id}`)?.focus(), 0);
  };
  const startNew = () => { setDraft(emptyDraft()); setFormError(null); setEditing("new"); };
  const startEdit = (l: ShareLink) => {
    const dest = destinationOf(org.slug, tournament.slug, l.target_path);
    setDraft({ slug: l.slug, label: l.label, destination: dest ?? "home", keepPath: dest ? null : l.target_path });
    setFormError(null);
    setRowErrors((p) => ({ ...p, [l.id]: "" }));
    setEditing(l.id);
  };

  const save = async () => {
    const slug = cleanSlug(draft.slug);
    if (editing === "new") {
      const problem = slugProblem(slug);
      if (problem) { setFormError(problem); return; }
    }
    setBusy(true);
    setFormError(null);
    const reply =
      editing === "new"
        ? await supabase
            .from("share_links")
            .insert({
              organization_id: org.id,
              tournament_id: tournament.id,
              slug,
              label: draft.label.trim(),
              target_path: pathFor(draft),
            })
            .select("id")
        : await supabase
            .from("share_links")
            .update({ label: draft.label.trim(), target_path: pathFor(draft) })
            .eq("id", editing as string)
            .select("id");
    setBusy(false);
    const duplicate = reply.error?.code === "23505";
    const refused = duplicate ? { message: "That name is taken. Pick another." } : refusal(reply);
    if (refused) { setFormError(refused.message); return; }
    const moved = editing !== "new" && links.find((x) => x.id === editing)?.target_path !== pathFor(draft);
    if (editing !== "new") setRowErrors((p) => ({ ...p, [editing as string]: "" }));
    say(editing === "new" ? "Shortcut created." : moved ? "Destination changed. Posts already out follow it now." : "Saved.");
    closeForm();
    void load();
  };

  const setActive = async (l: ShareLink, active: boolean) => {
    setRowErrors((p) => ({ ...p, [l.id]: "" }));
    setBusyRow(l.id, active ? "Turning on…" : "Turning off…");
    const reply = await supabase.from("share_links").update({ active }).eq("id", l.id).select("id");
    setBusyRow(l.id, null);
    const refused = refusal(reply);
    if (refused) { setRowErrors((p) => ({ ...p, [l.id]: refused.message })); return; }
    say(active ? "Shortcut turned on." : "Shortcut turned off. It now opens the tournament page.");
    void load();
  };

  const remove = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    setRowErrors((p) => ({ ...p, [target.id]: "" }));
    setBusyRow(target.id, "Deleting…");
    const reply = await supabase.from("share_links").delete().eq("id", target.id).select("id");
    setBusyRow(target.id, null);
    const refused = refusal(reply);
    if (refused) { setRowErrors((p) => ({ ...p, [target.id]: refused.message })); return; }
    say("Shortcut deleted.");
    void load();
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      say("Link copied.");
    } catch {
      say("Couldn't copy. Select the link and copy it by hand.", undefined, true);
    }
  };

  const form = (
    <form style={cardStyle} onSubmit={(e) => { e.preventDefault(); if (!busy) void save(); }}>
      <h2 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 600 }}>
        {editing === "new" ? "New shortcut" : "Edit shortcut"}
      </h2>
      {formError && <ActionError message={formError} />}
      <fieldset disabled={busy} style={{ border: 0, margin: 0, padding: 0, minWidth: 0, display: "flex", flexDirection: "column", gap: 12 }}>
        <label style={labelStyle}>
          Name (the web address)
          {editing === "new" ? (
            <input
              style={inputStyle}
              value={draft.slug}
              onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
              placeholder="fall-open-signup"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
            />
          ) : (
            <input style={{ ...inputStyle, background: "#f3f4f6" }} value={draft.slug} readOnly tabIndex={-1} />
          )}
          <span style={hintStyle}>
            {shortUrl(origin, editing === "new" ? cleanSlug(draft.slug) || "your-name" : draft.slug)}
            {editing !== "new" && " — the name can't change once it's shared."}
          </span>
        </label>
        <label style={labelStyle}>
          Where it goes
          <select
            style={inputStyle}
            autoFocus={editing !== "new"}
            value={draft.keepPath ? "keep" : draft.destination}
            onChange={(e) =>
              e.target.value === "keep"
                ? undefined
                : setDraft({ ...draft, destination: e.target.value as DestinationId, keepPath: null })
            }
          >
            {draft.keepPath && <option value="keep">{draft.keepPath}</option>}
            {DESTINATIONS.map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Note to yourself (optional)
          <input
            style={inputStyle}
            value={draft.label}
            onChange={(e) => setDraft({ ...draft, label: e.target.value })}
            placeholder="Facebook post, Dec 28"
            maxLength={120}
          />
        </label>
      </fieldset>
      <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
        <button type="submit" disabled={busy} style={primaryBtn}>
          {busy ? "Saving…" : editing === "new" ? "Create shortcut" : "Save destination"}
        </button>
        <button type="button" onClick={closeForm} disabled={busy} style={secondaryBtn}>Cancel</button>
      </div>
    </form>
  );

  return (
    <div style={pageStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 6 }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Share shortcuts</h1>
        {editing === null && <button onClick={startNew} style={primaryBtn}>+ New shortcut</button>}
      </div>
      <p style={{ margin: "0 0 20px", fontSize: 13, color: "#6b7280" }}>
        {links.length === 0
          ? "Make a short link for this tournament. Once it's made you can copy it, share it on Facebook or by text, and change where it goes later."
          : "Use Copy link, Share on Facebook or Share by text to post it. Use Manage to change its destination, turn it off or on, or delete it. Posts already out follow the new destination."}
      </p>

      {(editing !== null || busyRows.length > 0) && links.length > 0 && (
        <p style={{ margin: "0 0 12px", fontSize: 13, color: "#6b7280" }}>
          {editing !== null
            ? "Finish or cancel the open form before changing another shortcut."
            : "Change destination is available again once the current change finishes."}
        </p>
      )}
      {editing === "new" && form}

      {links.length === 0 && editing === null ? (
        <div style={{ padding: "24px 0", color: "#6b7280", fontSize: 13 }}>
          No shortcuts yet. Make one, then share it on Facebook, by text, or anywhere.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {links.map((l) => {
            if (editing === l.id) return <div key={l.id}>{form}</div>;
            const url = shortUrl(origin, l.slug);
            const dest = destinationOf(org.slug, tournament.slug, l.target_path);
            const destLabel = DESTINATIONS.find((d) => d.id === dest)?.label ?? l.target_path;
            const message = `${tournament.name}:`;
            return (
              <div key={l.id} style={cardStyle}>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 700, fontSize: 14, overflowWrap: "anywhere" }}>/s/{l.slug}</span>
                  <span style={l.active ? onBadge : offBadge}>{l.active ? "On" : "Off"}</span>
                </div>
                <div style={{ fontSize: 13, color: "#555", margin: "4px 0" }}>
                  {l.active ? <>Goes to: <strong>{destLabel}</strong></> : <>Turned off. Opens the tournament page, not <strong>{destLabel}</strong>.</>}
                </div>
                <div style={{ fontSize: 12, color: "#6b7280" }}>
                  {l.click_count} {l.click_count === 1 ? "click" : "clicks"}
                  {l.label ? ` · ${l.label}` : ""}
                </div>
                {busy_[l.id] && <div role="status" style={{ fontSize: 13, color: "#555", marginTop: 6 }}>{busy_[l.id]}</div>}
                {rowErrors[l.id] && <ActionError message={rowErrors[l.id]} />}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                  <a href={facebookShareUrl(url)} target="_blank" rel="noopener noreferrer" style={{ ...secondaryBtn, ...linkBtn }}>
                    Share on Facebook
                  </a>
                  <button onClick={() => copy(url)} style={secondaryBtn}>Copy link</button>
                  <a href={textShareUrl(url, message)} style={{ ...secondaryBtn, ...linkBtn }}>Share by text</a>
                  <ActionMenu
                    label="Manage"
                    triggerClassName={`share-more-${l.id}`}
                    triggerStyle={rowActionBtn}
                    items={[
                      { kind: "action", label: "Change destination", onSelect: () => startEdit(l), disabled: editing !== null || busyRows.length > 0 },
                      { kind: "action", label: l.active ? "Turn off" : "Turn on", onSelect: () => void setActive(l, !l.active), disabled: busyRows.includes(l.id) },
                      { kind: "separator" },
                      { kind: "action", label: "Delete", danger: true, onSelect: () => setPendingDelete(l), disabled: busyRows.includes(l.id) },
                    ]}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {notices}
      {pendingDelete && (
        <ConfirmModal
          title={`Delete /s/${pendingDelete.slug}?`}
          body="Posts that already use this link will open the site home page instead. Turn it off if you want them to open the tournament page."
          confirmLabel="Delete shortcut"
          onCancel={() => setPendingDelete(null)}
          onConfirm={remove}
        />
      )}
    </div>
  );
}

const pageStyle: CSSProperties = { padding: "24px 16px", maxWidth: 720 };
const cardStyle: CSSProperties = { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: 16, marginBottom: 8 };
const labelStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: 13, color: "#555", fontWeight: 500 };
const hintStyle: CSSProperties = { fontSize: 12, color: "#6b7280", fontWeight: 400, overflowWrap: "anywhere" };
const inputStyle: CSSProperties = { minHeight: 44, padding: "6px 10px", border: "1px solid #8a8a8a", borderRadius: 4, fontSize: 16, fontFamily: "inherit", width: "100%", boxSizing: "border-box" };
const btnBase: CSSProperties = { minHeight: 44, padding: "6px 16px", borderRadius: 6, fontSize: 13, cursor: "pointer", fontFamily: "inherit" };
const primaryBtn: CSSProperties = { ...btnBase, background: "#2563eb", color: "#fff", border: "none", fontWeight: 500 };
const secondaryBtn: CSSProperties = { ...btnBase, background: "#fff", color: "#555", border: "1px solid #8a8a8a" };
const linkBtn: CSSProperties = { display: "inline-flex", alignItems: "center", textDecoration: "none" };
const rowActionBtn: CSSProperties = { ...btnBase, padding: "4px 12px", background: "#fff", color: "#2563eb", border: "1px solid #2563eb", fontSize: 12 };
const onBadge: CSSProperties = { padding: "2px 6px", background: "#dcfce7", color: "#166534", borderRadius: 4, fontSize: 11, fontWeight: 500 };
const offBadge: CSSProperties = { padding: "2px 6px", background: "#f3f4f6", color: "#4b5563", borderRadius: 4, fontSize: 11, fontWeight: 500 };
