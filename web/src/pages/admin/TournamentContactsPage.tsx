import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { useResults } from "../../hooks/useResults";
import { refusal } from "../../lib/refused";
import { ActionError } from "../../components/ActionError";
import { TournamentHeaderRow } from "../../components/TournamentHeaderRow";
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

// 44px tap targets on phones.
const tapStyle = (style: CSSProperties): CSSProperties => ({ ...style, minHeight: 44, padding: "0 18px" });

const emptyDraft = (): DraftContact => ({
  name: "",
  role: "",
  phone: "",
  email: "",
  is_public: true,
  receives_form_messages: false,
});

// `embedded` is set when this page is rendered inside the tournament edit
// wizard as a step pane — it drops the breadcrumb + page padding so it sits
// cleanly in the wizard's content area instead of as a standalone page.
export default function TournamentContactsPage({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const { org, role } = useCurrentOrg();
  const isStaff = role === "staff";
  const canChange = role === "owner" || role === "admin";
  const { say, notices } = useResults();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const outerStyle = embedded
    ? { fontFamily: bodyFontStack }
    : { padding: "24px 32px", maxWidth: 720, fontFamily: bodyFontStack };
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add form state
  const [showAdd, setShowAdd] = useState(false);
  const [addDraft, setAddDraft] = useState<DraftContact>(emptyDraft());
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Edit state — id of contact being edited
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<DraftContact>(emptyDraft());
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete state
  const [pendingDelete, setPendingDelete] = useState<Contact | null>(null);

  // Reorder busy
  const [reorderBusy, setReorderBusy] = useState<string | null>(null);

  // Why a delete or reorder was refused, shown on the contact's own row.
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const setRowError = (id: string, message: string | null) =>
    setRowErrors((prev) => {
      const next = { ...prev };
      if (message) next[id] = message;
      else delete next[id];
      return next;
    });
  const rowElement = (id: string) => () => document.getElementById(`contact-${id}`);

  const load = useCallback(async () => {
    if (!org || !tournamentSlug) return;
    setError(null);

    const { data: tData, error: tErr } = await supabase
      .from("tournaments")
      .select("*")
      .eq("organization_id", org.id)
      .eq("slug", tournamentSlug)
      .is("deleted_at", null)
      .maybeSingle();

    if (tErr) { setError(tErr.message); setLoading(false); return; }
    if (!tData) { setError("Tournament not found."); setLoading(false); return; }
    setTournament(tData);

    const { data: cData, error: cErr } = await supabase
      .from("tournament_contacts")
      .select("*")
      .eq("tournament_id", tData.id)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (cErr) { setError(cErr.message); setLoading(false); return; }
    setContacts(cData ?? []);
    setLoading(false);
  }, [org, tournamentSlug]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const handleAdd = async () => {
    if (!tournament) return;
    if (!addDraft.name.trim()) { setAddError("Name is required."); return; }
    setAddBusy(true);
    setAddError(null);
    const maxOrder = contacts.reduce((m, c) => Math.max(m, c.sort_order), -1);
    const reply = await supabase.from("tournament_contacts").insert({
      tournament_id: tournament.id,
      name: addDraft.name.trim(),
      role: addDraft.role.trim() || null,
      phone: addDraft.phone.trim() || null,
      email: addDraft.email.trim() || null,
      is_public: addDraft.is_public,
      receives_form_messages: addDraft.receives_form_messages,
      sort_order: maxOrder + 1,
    }).select("id");
    setAddBusy(false);
    const refused = refusal(reply);
    if (refused) { setAddError(refused.message); return; }
    setShowAdd(false);
    setAddDraft(emptyDraft());
    void load();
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
  };

  const handleSaveEdit = async () => {
    if (!editingId) return;
    if (!editDraft.name.trim()) { setEditError("Name is required."); return; }
    setEditBusy(true);
    setEditError(null);
    const reply = await supabase
      .from("tournament_contacts")
      .update({
        name: editDraft.name.trim(),
        role: editDraft.role.trim() || null,
        phone: editDraft.phone.trim() || null,
        email: editDraft.email.trim() || null,
        is_public: editDraft.is_public,
        receives_form_messages: editDraft.receives_form_messages,
        updated_at: new Date().toISOString(),
      })
      .eq("id", editingId)
      .select("id");
    setEditBusy(false);
    const refused = refusal(reply);
    if (refused) { setEditError(refused.message); return; }
    setEditingId(null);
    void load();
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    const target = pendingDelete;
    setPendingDelete(null);
    setRowError(target.id, null);
    const reply = await supabase
      .from("tournament_contacts")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", target.id)
      .select("id");
    const refused = refusal(reply);
    if (refused) {
      setRowError(target.id, `"${target.name}" was not removed. ${refused.message}`);
      say(`"${target.name}" was not removed. ${refused.message}`, rowElement(target.id), true, target.id);
      return;
    }
    say(`Removed "${target.name}".`);
    void load();
  };

  const moveContact = async (idx: number, dir: -1 | 1) => {
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= contacts.length) return;
    const a = contacts[idx];
    const b = contacts[swapIdx];
    setReorderBusy(a.id);
    setRowError(a.id, null);
    const replies = await Promise.all([
      supabase
        .from("tournament_contacts")
        .update({ sort_order: b.sort_order, updated_at: new Date().toISOString() })
        .eq("id", a.id)
        .select("id"),
      supabase
        .from("tournament_contacts")
        .update({ sort_order: a.sort_order, updated_at: new Date().toISOString() })
        .eq("id", b.id)
        .select("id"),
    ]);
    setReorderBusy(null);
    const refused = replies.map(refusal).find(Boolean);
    if (refused) {
      setRowError(a.id, `"${a.name}" was not moved. ${refused.message}`);
      say(`"${a.name}" was not moved. ${refused.message}`, rowElement(a.id), true, a.id);
    }
    void load();
  };

  if (!org || loading) return <div style={{ ...outerStyle, color: inkSoft }}>Loading…</div>;
  if (error) return <div style={outerStyle}><ActionError message={error} onRetry={async () => { await load(); }} /></div>;
  if (!tournament) return null;

  return (
    <div style={outerStyle}>
      {!embedded && (
        <TournamentHeaderRow backTo={`/admin/${org.slug}/tournaments/${tournament.slug}`} backLabel={tournament.name} currentToolId="contacts" />
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: isStaff ? 4 : 20 }}>
        <h1 style={{ ...pageH1Style, margin: 0 }}>Tournament Contacts</h1>
        {canChange && !showAdd && (
          <button
            onClick={() => { setShowAdd(true); setAddDraft(emptyDraft()); setAddError(null); }}
            style={tapStyle(ctaPrimaryStyle)}
          >
            + Add contact
          </button>
        )}
      </div>
      {isStaff && (
        <p style={{ margin: "0 0 20px", fontSize: 13, color: inkMuted }}>Owners and admins can change this.</p>
      )}

      {canChange && showAdd && (
        <div style={{ ...panelStyle, marginBottom: 8 }}>
          <h2 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 600, color: ink }}>New contact</h2>
          <ContactForm
            draft={addDraft}
            onChange={setAddDraft}
            error={addError}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <button onClick={handleAdd} disabled={addBusy} style={tapStyle(addBusy ? { ...ctaPrimaryStyle, opacity: 0.7 } : ctaPrimaryStyle)}>
              {addBusy ? "Saving…" : "Save contact"}
            </button>
            <button
              onClick={() => { setShowAdd(false); setAddError(null); }}
              disabled={addBusy}
              style={tapStyle(ctaSecondaryStyle)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {contacts.length === 0 && !showAdd ? (
        <div style={{ padding: "24px 0", color: inkMuted, fontSize: 13 }}>No contacts yet.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {contacts.map((c, idx) =>
            canChange && editingId === c.id ? (
              <div key={c.id} style={{ ...panelStyle, marginBottom: 8 }}>
                <h2 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 600, color: ink }}>Edit contact</h2>
                <ContactForm
                  draft={editDraft}
                  onChange={setEditDraft}
                  error={editError}
                />
                <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                  <button onClick={handleSaveEdit} disabled={editBusy} style={tapStyle(editBusy ? { ...ctaPrimaryStyle, opacity: 0.7 } : ctaPrimaryStyle)}>
                    {editBusy ? "Saving…" : "Save"}
                  </button>
                  <button
                    onClick={() => { setEditingId(null); setEditError(null); }}
                    disabled={editBusy}
                    style={tapStyle(ctaSecondaryStyle)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <ContactRow
                key={c.id}
                canChange={canChange}
                error={rowErrors[c.id] ?? null}
                contact={c}
                idx={idx}
                total={contacts.length}
                reorderBusy={reorderBusy}
                onEdit={() => startEdit(c)}
                onDelete={() => setPendingDelete(c)}
                onMove={(dir) => moveContact(idx, dir)}
              />
            )
          )}
        </div>
      )}

      {notices}

      {canChange && pendingDelete && (
        <ConfirmModal
          title={`Remove "${pendingDelete.name}"?`}
          body="This contact will be removed from the tournament. This action can be reversed by an admin via the database."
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
  error: string | null;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {error && <ActionError message={error} />}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 110px) minmax(0, 1fr)", gap: 8, alignItems: "center" }}>
        <label style={{ fontSize: 13, color: inkSoft, fontWeight: 500 }}>Name *</label>
        <input
          style={{ ...inputStyle, minHeight: 44, boxSizing: "border-box" }}
          value={draft.name}
          onChange={(e) => onChange({ ...draft, name: e.target.value })}
          placeholder="e.g. Tournament Director"
          autoFocus
        />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 110px) minmax(0, 1fr)", gap: 8, alignItems: "center" }}>
        <label style={{ fontSize: 13, color: inkSoft, fontWeight: 500 }}>Role</label>
        <input
          style={{ ...inputStyle, minHeight: 44, boxSizing: "border-box" }}
          value={draft.role}
          onChange={(e) => onChange({ ...draft, role: e.target.value })}
          placeholder="e.g. Registration, On-site contact"
        />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 110px) minmax(0, 1fr)", gap: 8, alignItems: "center" }}>
        <label style={{ fontSize: 13, color: inkSoft, fontWeight: 500 }}>Phone</label>
        <input
          style={{ ...inputStyle, minHeight: 44, boxSizing: "border-box" }}
          value={draft.phone}
          onChange={(e) => onChange({ ...draft, phone: e.target.value })}
          placeholder="e.g. (555) 123-4567"
          type="tel"
        />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 110px) minmax(0, 1fr)", gap: 8, alignItems: "center" }}>
        <label style={{ fontSize: 13, color: inkSoft, fontWeight: 500 }}>Email</label>
        <input
          style={{ ...inputStyle, minHeight: 44, boxSizing: "border-box" }}
          value={draft.email}
          onChange={(e) => onChange({ ...draft, email: e.target.value })}
          placeholder="e.g. director@example.com"
          type="email"
        />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
        <label style={{ fontSize: 13, color: inkSoft, display: "flex", alignItems: "center", gap: 8, minHeight: 44, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={draft.is_public}
            onChange={(e) => onChange({ ...draft, is_public: e.target.checked })}
          />
          {" Show on public tournament page"}
        </label>
        <label style={{ fontSize: 13, color: inkSoft, display: "flex", alignItems: "center", gap: 8, minHeight: 44, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={draft.receives_form_messages}
            onChange={(e) => onChange({ ...draft, receives_form_messages: e.target.checked })}
          />
          {" Receives contact form messages"}
        </label>
      </div>
    </div>
  );
}

function ContactRow({
  canChange,
  error,
  contact,
  idx,
  total,
  reorderBusy,
  onEdit,
  onDelete,
  onMove,
}: {
  canChange: boolean;
  error: string | null;
  contact: Contact;
  idx: number;
  total: number;
  reorderBusy: string | null;
  onEdit: () => void;
  onDelete: () => void;
  onMove: (dir: -1 | 1) => void;
}) {
  const busy = reorderBusy === contact.id;
  return (
    <div id={`contact-${contact.id}`} style={{ scrollMarginBlock: 12 }}>
    <div style={{ ...panelMutedStyle, display: "flex", gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
      {canChange && (
      <div style={{ display: "flex", gap: 4, flexDirection: "column" }}>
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
      </div>
      )}

      <div style={{ flex: "1 1 160px", minWidth: 0, overflowWrap: "anywhere" }}>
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
      </div>

      {canChange && (
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          <button onClick={onEdit} style={rowEditBtnStyle}>Edit</button>
          <button onClick={onDelete} style={rowDeleteBtnStyle}>Remove</button>
        </div>
      )}
    </div>
    {error && <ActionError message={error} />}
    </div>
  );
}

function reorderBtnStyle(disabled: boolean) {
  return {
    minWidth: 44,
    minHeight: 44,
    padding: "2px 6px",
    background: "transparent",
    color: disabled ? "#ddd" : inkMuted,
    border: "none",
    borderRadius: 3,
    fontSize: 14,
    cursor: disabled ? "default" : "pointer",
    fontFamily: "inherit",
    lineHeight: 1,
  } as const;
}

const privateBadgeStyle = {
  padding: "2px 6px",
  background: "#f3f4f6",
  color: inkMuted,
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
  minHeight: 44,
  padding: "4px 12px",
  background: "transparent",
  color: courtBlue,
  border: `1px solid ${courtBlue}`,
  borderRadius: 4,
  fontSize: 13,
  cursor: "pointer",
  fontFamily: "inherit",
};

const rowDeleteBtnStyle = {
  minHeight: 44,
  padding: "4px 12px",
  background: "transparent",
  color: courtRed,
  border: `1px solid ${courtRed}`,
  borderRadius: 4,
  fontSize: 13,
  cursor: "pointer",
  fontFamily: "inherit",
};

