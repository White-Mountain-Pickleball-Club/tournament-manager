import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { useResults } from "../../hooks/useResults";
import { refusal } from "../../lib/refused";
import { useMovedOn } from "../../hooks/useMovedOn";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { ActionError } from "../../components/ActionError";
import { ConfirmModal } from "../../components/ConfirmModal";
import type { Database } from "../../types/supabase";
import {
  ink,
  inkSoft,
  inkMuted,
  courtBlue,
  courtRed,
  pageH1Style,
  panelStyle,
  panelMutedStyle,
  ctaPrimaryStyle,
  ctaSecondaryStyle,
  inputStyle,
  bodyFontStack,
  breadcrumbLinkStyle,
} from "../../lib/publicTheme";

type Tournament = Database["public"]["Tables"]["tournaments"]["Row"];
type Contact = Database["public"]["Tables"]["tournament_contacts"]["Row"];

type DraftContact = {
  name: string;
  role: string;
  phone: string;
  email: string;
  is_public: boolean;
  receives_form_messages: boolean;
};

const emptyDraft = (): DraftContact => ({
  name: "",
  role: "",
  phone: "",
  email: "",
  is_public: true,
  receives_form_messages: false,
});

type RowError = { message: string; quiet: boolean };

// `embedded` is set when this page is rendered inside the tournament edit
// wizard as a step pane — it drops the breadcrumb + page padding so it sits
// cleanly in the wizard's content area instead of as a standalone page.
export default function TournamentContactsPage({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const { org, role } = useCurrentOrg();
  const isAdmin = role === "owner" || role === "admin";
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const outerStyle = embedded
    ? { fontFamily: bodyFontStack }
    : { padding: "24px 32px", maxWidth: 720, fontFamily: bodyFontStack };
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  // The list has loaded at least once, so an empty one really is empty.
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add form state
  const [showAdd, setShowAdd] = useState(false);
  const [addDraft, setAddDraft] = useState<DraftContact>(emptyDraft());
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<RowError | null>(null);

  // Edit state — id of contact being edited
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<DraftContact>(emptyDraft());
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<RowError | null>(null);

  // Delete state
  const [pendingDelete, setPendingDelete] = useState<Contact | null>(null);

  // Rows whose own action failed, each shown on its row.
  const [rowErrors, setRowErrors] = useState<Record<string, RowError>>({});
  // Only that row's: another row's reason may not have been read yet.
  const clearRowError = (id: string) =>
    setRowErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([row]) => row !== id)));
  const mark = useMovedOn();
  // The organizer has gone on to something else: a late refresh failure is
  // shown after the list and leaves the page where it is.
  const [errorQuiet, setErrorQuiet] = useState(false);

  // Reorder busy
  const [reorderBusy, setReorderBusy] = useState<string | null>(null);

  // Only the newest load may change the page: an offline one can take seconds
  // to give up, and must not land on top of a later change.
  const newestLoad = useRef(0);
  // Returns the reason it failed, or null. `failure` is what the page says then;
  // null leaves it to the caller.
  const load = useCallback(async (
    failure: string | null = "Couldn't refresh this list, so it may be out of date.",
    movedOn: () => boolean = () => false,
  ): Promise<string | null> => {
    if (!org || !tournamentSlug) return null;
    const turn = ++newestLoad.current;
    const outdated = () => turn !== newestLoad.current;
    const fail = (reason: string) => {
      if (outdated()) return null;
      if (failure) {
        setError(`${failure} ${reason}`);
        setErrorQuiet(movedOn());
      }
      setLoading(false);
      return reason;
    };

    const { data: tData, error: tErr } = await supabase
      .from("tournaments")
      .select("*")
      .eq("organization_id", org.id)
      .eq("slug", tournamentSlug)
      .is("deleted_at", null)
      .maybeSingle();

    if (tErr) return fail(tErr.message);
    if (!tData) return fail("Tournament not found.");
    if (outdated()) return null;
    setTournament(tData);

    const { data: cData, error: cErr } = await supabase
      .from("tournament_contacts")
      .select("*")
      .eq("tournament_id", tData.id)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (cErr) return fail(cErr.message);
    if (outdated()) return null;
    setError(null);
    setContacts(cData ?? []);
    setLoaded(true);
    setLoading(false);
    return null;
  }, [org, tournamentSlug]);

  useEffect(() => { void load("Couldn't load your contacts."); }, [load]);

  // The save worked. Show it at once, so a failed refresh can't hide it.
  const refreshAfterSave = (movedOn: () => boolean, change: (list: Contact[]) => Contact[]) => {
    setContacts(change);
    setError(null);
    return load("Saved, but this list couldn't refresh.", movedOn);
  };
  // The row just changed: bring it into view, or say so at the foot of the
  // screen if the organizer has scrolled on.
  const { say, notices } = useResults();
  const [follow, setFollow] = useState<{ id: string } | null>(null);
  useEffect(() => {
    if (follow) document.getElementById(`contact-${follow.id}`)?.scrollIntoView({ block: "nearest" });
  }, [follow]);
  const sayResult = (id: string, message: string, movedOn: () => boolean) => {
    if (movedOn()) say(message, () => document.getElementById(`contact-${id}`));
    else setFollow({ id });
  };
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    await load(loaded ? undefined : "Couldn't load your contacts.");
    setRetrying(false);
  };

  const handleAdd = async () => {
    if (!tournament) return;
    if (!addDraft.name.trim()) { setAddError({ message: "Name is required.", quiet: false }); return; }
    const movedOn = mark();
    setAddBusy(true);
    setAddError(null);
    const maxOrder = contacts.reduce((m, c) => Math.max(m, c.sort_order), -1);
    const row = {
      id: crypto.randomUUID(),
      tournament_id: tournament.id,
      name: addDraft.name.trim(),
      role: addDraft.role.trim() || null,
      phone: addDraft.phone.trim() || null,
      email: addDraft.email.trim() || null,
      is_public: addDraft.is_public,
      receives_form_messages: addDraft.receives_form_messages,
      sort_order: maxOrder + 1,
    };
    const { error: err } = await supabase.from("tournament_contacts").insert(row);
    setAddBusy(false);
    if (err) { setAddError({ message: `Couldn't save this contact. ${err.message}`, quiet: movedOn() }); return; }
    setShowAdd(false);
    setAddDraft(emptyDraft());
    sayResult(row.id, `Added ${row.name}.`, movedOn);
    const now = new Date().toISOString();
    void refreshAfterSave(movedOn, (list) => [...list, { ...row, created_at: now, updated_at: now, deleted_at: null }]);
  };

  const startEdit = (c: Contact) => {
    setEditingId(c.id);
    setEditDraft({
      name: c.name,
      role: c.role ?? "",
      phone: c.phone ?? "",
      email: c.email ?? "",
      is_public: c.is_public,
      receives_form_messages: c.receives_form_messages,
    });
    setEditError(null);
    clearRowError(c.id);
  };

  const handleSaveEdit = async () => {
    if (!editingId) return;
    if (!editDraft.name.trim()) { setEditError({ message: "Name is required.", quiet: false }); return; }
    const movedOn = mark();
    setEditBusy(true);
    setEditError(null);
    const changes = {
      name: editDraft.name.trim(),
      role: editDraft.role.trim() || null,
      phone: editDraft.phone.trim() || null,
      email: editDraft.email.trim() || null,
      is_public: editDraft.is_public,
      receives_form_messages: editDraft.receives_form_messages,
      updated_at: new Date().toISOString(),
    };
    const err = refusal(
      await supabase.from("tournament_contacts").update(changes).eq("id", editingId).select("id"),
    );
    setEditBusy(false);
    if (err) { setEditError({ message: `Couldn't save this contact. ${err.message}`, quiet: movedOn() }); return; }
    setEditingId(null);
    if (editingId) sayResult(editingId, `Saved ${changes.name}.`, movedOn);
    void refreshAfterSave(movedOn, (list) => list.map((x) => (x.id === editingId ? { ...x, ...changes } : x)));
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    clearRowError(pendingDelete.id);
    const err = refusal(
      await supabase.from("tournament_contacts").update({ deleted_at: new Date().toISOString() }).eq("id", pendingDelete.id).select("id"),
    );
    const movedOn = mark(); // the dialog was open until now
    setPendingDelete(null);
    if (err) {
      setRowErrors((prev) => ({ ...prev, [pendingDelete.id]: { message: `Couldn't remove ${pendingDelete.name}. ${err.message}`, quiet: movedOn() } }));
      return;
    }
    say(`Removed ${pendingDelete.name}.`);
    void refreshAfterSave(movedOn, (list) => list.filter((x) => x.id !== pendingDelete.id));
  };

  const moveContact = async (idx: number, dir: -1 | 1) => {
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= contacts.length) return;
    const movedOn = mark();
    const moved = contacts[idx];
    const next = [...contacts];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    // Number every row by its place and save the ones that change. Two rows, as
    // a rule; more when an earlier half-saved move left two on one number.
    const renumbered = next.map((c, i) => ({ ...c, sort_order: i }));
    const changed = renumbered.filter((c, i) => c.sort_order !== next[i].sort_order);
    setReorderBusy(moved.id);
    clearRowError(moved.id);
    const results = await Promise.all(
      changed.map((c) =>
        supabase
          .from("tournament_contacts")
          .update({ sort_order: c.sort_order, updated_at: new Date().toISOString() })
          .eq("id", c.id)
          .select("id"),
      ),
    );
    setReorderBusy(null);
    const failed = results.map(refusal).find((err) => err !== null);
    if (failed) {
      // Some may have saved, so check. If that fails as well, the same message
      // says so.
      const say = (extra = "") => ({ message: `Couldn't move ${moved.name}.${extra} ${failed.message}`, quiet: movedOn() });
      const first = say();
      setRowErrors((prev) => ({ ...prev, [moved.id]: first }));
      if (await load(null)) {
        const more = say(" The order shown may be out of date.");
        setRowErrors((prev) => (prev[moved.id] === first ? { ...prev, [moved.id]: more } : prev));
      }
      return;
    }
    sayResult(moved.id, `Moved ${moved.name}.`, movedOn);
    void refreshAfterSave(movedOn, (list) => {
      const place = new Map(renumbered.map((c) => [c.id, c.sort_order]));
      return list
        .map((c) => ({ ...c, sort_order: place.get(c.id) ?? c.sort_order }))
        .sort((x, y) => x.sort_order - y.sort_order);
    });
  };

  if (!org || loading) return <div style={{ ...outerStyle, color: inkSoft }}>Loading…</div>;
  if (error && !tournament)
    return (
      <div className="tm-taps tm-page" style={outerStyle}>
        {!embedded && (
          <nav style={{ fontSize: 13, marginBottom: 16 }}>
            <Link to={`/admin/${org.slug}/tournaments/${tournamentSlug}`}>Back to tournament</Link>
          </nav>
        )}
        <ActionError message={error} onRetry={retry} retrying={retrying} />
      </div>
    );
  if (!tournament) return <div className="tm-taps tm-page" style={outerStyle}>Loading…</div>;

  return (
    <div className="tm-taps tm-page" style={outerStyle}>
      {!embedded && (
        <nav style={{ fontSize: 13, color: inkMuted, marginBottom: 16 }}>
          <Link
            to={`/admin/${org.slug}/tournaments/${tournament.slug}`}
            style={breadcrumbLinkStyle}
          >
            {tournament.name}
          </Link>
          {" / Tournament Contacts"}
        </nav>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
        <h1 style={{ ...pageH1Style, margin: 0 }}>Tournament Contacts</h1>
        {isAdmin && loaded && !showAdd && (
          <button
            onClick={() => { setShowAdd(true); setAddDraft(emptyDraft()); setAddError(null); }}
            style={ctaPrimaryStyle}
          >
            + Add contact
          </button>
        )}
      </div>

      {!isAdmin && <p style={{ margin: "0 0 16px", fontSize: 14, color: inkSoft }}>Only owners and admins can change contacts.</p>}

      {isAdmin && showAdd && (
        <div style={{ ...panelStyle, marginBottom: 8 }}>
          <h2 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 600, color: ink }}>New contact</h2>
          <ContactForm
            draft={addDraft}
            onChange={setAddDraft}
            error={addError}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <button onClick={handleAdd} disabled={addBusy} style={addBusy ? { ...ctaPrimaryStyle, opacity: 0.7 } : ctaPrimaryStyle}>
              {addBusy ? "Saving…" : "Save contact"}
            </button>
            <button
              onClick={() => { setShowAdd(false); setAddError(null); }}
              disabled={addBusy}
              style={ctaSecondaryStyle}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && !errorQuiet && (
        <div style={{ marginBottom: 16 }}>
          <ActionError message={error} onRetry={retry} retrying={retrying} />
        </div>
      )}

      {!loaded ? (
        !error && <div style={{ fontSize: 13 }}>Loading…</div>
      ) : contacts.length === 0 && !showAdd ? (
        <div style={{ padding: "24px 0", color: inkMuted, fontSize: 13 }}>No contacts yet.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {contacts.map((c, idx) =>
            isAdmin && editingId === c.id ? (
              <div key={c.id} style={{ ...panelStyle, marginBottom: 8 }}>
                <h2 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 600, color: ink }}>Edit contact</h2>
                <ContactForm
                  draft={editDraft}
                  onChange={setEditDraft}
                  error={editError}
                />
                <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                  <button onClick={handleSaveEdit} disabled={editBusy} style={editBusy ? { ...ctaPrimaryStyle, opacity: 0.7 } : ctaPrimaryStyle}>
                    {editBusy ? "Saving…" : "Save"}
                  </button>
                  <button
                    onClick={() => { setEditingId(null); setEditError(null); }}
                    disabled={editBusy}
                    style={ctaSecondaryStyle}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <ContactRow
                key={c.id}
                isAdmin={isAdmin}
                contact={c}
                idx={idx}
                total={contacts.length}
                reorderBusy={reorderBusy}
                error={rowErrors[c.id] ?? null}
                editDisabled={editBusy || reorderBusy === c.id}
                onEdit={() => startEdit(c)}
                onDelete={() => setPendingDelete(c)}
                onMove={(dir) => moveContact(idx, dir)}
              />
            )
          )}
        </div>
      )}

      {error && errorQuiet && (
        <div style={{ marginTop: 16 }}>
          <ActionError message={error} onRetry={retry} retrying={retrying} quiet />
        </div>
      )}

      {notices}

      {pendingDelete && (
        <ConfirmModal
          title={`Remove "${pendingDelete.name}"?`}
          body="They will no longer be listed as a contact for this tournament."
          confirmLabel="Remove contact"
          onCancel={() => setPendingDelete(null)}
          onConfirm={handleDelete}
        />
      )}
    </div>
  );
}

function ContactForm({
  draft,
  onChange,
  error,
}: {
  draft: DraftContact;
  onChange: (d: DraftContact) => void;
  error: RowError | null;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <label className="tm-field-row" style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 13, color: inkSoft, fontWeight: 500 }}>Name *</span>
        <input
          style={inputStyle}
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
          placeholder="e.g. Tournament Director"
          autoFocus
        />
      </label>
      <label className="tm-field-row" style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 13, color: inkSoft, fontWeight: 500 }}>Role</span>
        <input
          style={inputStyle}
          value={draft.role}
          onChange={(e) => onChange({ ...draft, role: e.target.value })}
          placeholder="e.g. Registration, On-site contact"
        />
      </label>
      <label className="tm-field-row" style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 13, color: inkSoft, fontWeight: 500 }}>Phone</span>
        <input
          style={inputStyle}
          value={draft.phone}
          onChange={(e) => onChange({ ...draft, phone: e.target.value })}
          placeholder="e.g. (555) 123-4567"
          type="tel"
        />
      </label>
      <label className="tm-field-row" style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 13, color: inkSoft, fontWeight: 500 }}>Email</span>
        <input
          style={inputStyle}
          value={draft.email}
          onChange={(e) => onChange({ ...draft, email: e.target.value })}
          placeholder="e.g. director@example.com"
          type="email"
        />
      </label>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
        <label style={{ fontSize: 13, color: inkSoft, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={draft.is_public}
            onChange={(e) => onChange({ ...draft, is_public: e.target.checked })}
          />
          {" Show on public tournament page"}
        </label>
        <label style={{ fontSize: 13, color: inkSoft, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={draft.receives_form_messages}
            onChange={(e) => onChange({ ...draft, receives_form_messages: e.target.checked })}
          />
          {" Receives contact form messages"}
        </label>
      </div>
      {/* Last, so it is beside the button that was pressed. */}
      {error && <ActionError {...error} />}
    </div>
  );
}

function ContactRow({
  isAdmin,
  contact,
  idx,
  total,
  reorderBusy,
  error,
  editDisabled,
  onEdit,
  onDelete,
  onMove,
}: {
  isAdmin: boolean;
  contact: Contact;
  idx: number;
  total: number;
  reorderBusy: string | null;
  error: RowError | null;
  // A form is still saving, or this row is.
  editDisabled: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  const busy = reorderBusy !== null;
  return (
    <div id={`contact-${contact.id}`} className="tm-contact-row" style={{ ...panelMutedStyle, display: "flex", gap: 12, alignItems: "flex-start" }}>
      {isAdmin && <div style={{ display: "flex", gap: 4, flexDirection: "column" }}>
        <button
          onClick={() => onMove(-1)}
          disabled={idx === 0 || busy}
          title="Move up"
          style={reorderBtnStyle(idx === 0 || busy)}
          aria-label="Move up"
        >
          ▲
        </button>
        <button
          onClick={() => onMove(1)}
          disabled={idx === total - 1 || busy}
          title="Move down"
          style={reorderBtnStyle(idx === total - 1 || busy)}
          aria-label="Move down"
        >
          ▼
        </button>
      </div>}

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontWeight: 600, fontSize: 14, color: ink }}>{contact.name}</span>
          {contact.role && (
            <span style={{ fontSize: 12, color: inkSoft }}>{contact.role}</span>
          )}
          {!contact.is_public && (
            <span style={privateBadgeStyle}>Private</span>
          )}
          {contact.receives_form_messages && (
            <span style={msgBadgeStyle}>Receives messages</span>
          )}
        </div>
        <div style={{ display: "flex", gap: 16, marginTop: 4, flexWrap: "wrap" }}>
          {contact.phone && (
            <span style={{ fontSize: 12, color: inkSoft }}>{contact.phone}</span>
          )}
          {contact.email && (
            <span style={{ fontSize: 12, color: inkSoft }}>{contact.email}</span>
          )}
        </div>
        {error && <ActionError {...error} />}
      </div>

      {isAdmin && <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
        <button onClick={onEdit} disabled={editDisabled} style={rowEditBtnStyle}>Edit</button>
        <button onClick={onDelete} style={rowDeleteBtnStyle}>Remove</button>
      </div>}
    </div>
  );
}

function reorderBtnStyle(disabled: boolean) {
  return {
    padding: "2px 6px",
    background: "transparent",
    color: disabled ? "#ddd" : inkMuted,
    border: "none",
    borderRadius: 3,
    fontSize: 10,
    cursor: disabled ? "default" : "pointer",
    fontFamily: "inherit",
    lineHeight: 1,
  } as const;
}

const privateBadgeStyle = {
  padding: "2px 6px",
  background: "#f3f4f6",
  color: inkSoft,
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 500,
};

const msgBadgeStyle = {
  padding: "2px 6px",
  background: "#eff6ff",
  color: courtBlue,
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 500,
};

const rowEditBtnStyle = {
  padding: "4px 10px",
  background: "transparent",
  color: courtBlue,
  border: `1px solid ${courtBlue}`,
  borderRadius: 4,
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "inherit",
};

const rowDeleteBtnStyle = {
  padding: "4px 10px",
  background: "transparent",
  color: courtRed,
  border: `1px solid ${courtRed}`,
  borderRadius: 4,
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "inherit",
};

