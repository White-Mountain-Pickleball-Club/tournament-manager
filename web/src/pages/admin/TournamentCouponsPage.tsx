import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../../supabase";
import { toLocalInput } from "../../lib/scheduleTime";
import { OffScreenNotice } from "../../components/OffScreenNotice";
import { useMovedOn } from "../../hooks/useMovedOn";
import { useCurrentOrg } from "../../hooks/useCurrentOrg";
import { ActionError } from "../../components/ActionError";
import { ConfirmModal } from "../../components/ConfirmModal";
import type { Database } from "../../types/supabase";

type Tournament = Database["public"]["Tables"]["tournaments"]["Row"];
type Coupon = Database["public"]["Tables"]["coupons"]["Row"];
type DiscountType = Database["public"]["Enums"]["coupon_discount_type"];

type DraftCoupon = {
  code: string;
  discount_type: DiscountType;
  discount_value: string;
  max_uses: string;
  starts_at: string;
  expires_at: string;
  active: boolean;
};

const emptyDraft = (): DraftCoupon => ({
  code: "",
  discount_type: "percent",
  discount_value: "",
  max_uses: "",
  starts_at: "",
  expires_at: "",
  active: true,
});

function validateDraft(draft: DraftCoupon): string | null {
  if (!draft.code.trim()) return "Code is required.";
  const val = parseFloat(draft.discount_value);
  if (isNaN(val) || val <= 0) return "Discount value must be greater than 0.";
  if (draft.discount_type === "percent" && (val < 1 || val > 100 || !Number.isInteger(val))) {
    return "Percent discount must be a whole number between 1 and 100.";
  }
  if (draft.max_uses !== "" && (isNaN(parseInt(draft.max_uses)) || parseInt(draft.max_uses) < 1)) {
    return "Max uses must be a positive number if set.";
  }
  return null;
}

function toPayload(draft: DraftCoupon, tournamentId: string) {
  const val =
    draft.discount_type === "fixed_amount"
      ? Math.round(parseFloat(draft.discount_value) * 100)
      : parseInt(draft.discount_value);
  return {
    tournament_id: tournamentId,
    code: draft.code.trim().toUpperCase(),
    discount_type: draft.discount_type,
    discount_value: val,
    max_uses: draft.max_uses !== "" ? parseInt(draft.max_uses) : null,
    starts_at: draft.starts_at ? new Date(draft.starts_at).toISOString() : null,
    expires_at: draft.expires_at ? new Date(draft.expires_at).toISOString() : null,
    active: draft.active,
  };
}

function couponToEditDraft(c: Coupon): DraftCoupon {
  const displayValue =
    c.discount_type === "fixed_amount"
      ? (c.discount_value / 100).toFixed(2)
      : String(c.discount_value);
  return {
    code: c.code,
    discount_type: c.discount_type,
    discount_value: displayValue,
    max_uses: c.max_uses != null ? String(c.max_uses) : "",
    starts_at: toLocalInput(c.starts_at),
    expires_at: toLocalInput(c.expires_at),
    active: c.active,
  };
}

type RowError = { message: string; quiet: boolean };

// `embedded` is set when rendered inside the tournament edit wizard as a
// step pane — drops the breadcrumb + page padding so it sits cleanly in the
// wizard's content area instead of as a standalone page.
export default function TournamentCouponsPage({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const { org, role } = useCurrentOrg();
  const { tournamentSlug } = useParams<{ tournamentSlug: string }>();
  const outerStyle: CSSProperties = embedded ? {} : pageStyle;
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  // The list has loaded at least once, so an empty one really is empty.
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showAdd, setShowAdd] = useState(false);
  const [addDraft, setAddDraft] = useState<DraftCoupon>(emptyDraft());
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<RowError | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<DraftCoupon>(emptyDraft());
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<RowError | null>(null);

  const [pendingDelete, setPendingDelete] = useState<Coupon | null>(null);

  // Rows whose own action failed, each shown on its row.
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, RowError>>({});
  // Only that row's: another row's reason may not have been read yet.
  const clearRowError = (id: string) =>
    setRowErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([row]) => row !== id)));
  const mark = useMovedOn();
  // The organizer has gone on to something else: a late refresh failure is
  // shown after the list and leaves the page where it is.
  const [errorQuiet, setErrorQuiet] = useState(false);

  const isAdmin = role === "owner" || role === "admin";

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
      .from("coupons")
      .select("*")
      .eq("tournament_id", tData.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });

    if (cErr) return fail(cErr.message);
    if (outdated()) return null;
    setError(null);
    setCoupons(cData ?? []);
    setLoaded(true);
    setLoading(false);
    return null;
  }, [org, tournamentSlug]);

  useEffect(() => { void load("Couldn't load your coupons."); }, [load]);

  // The save worked. Show it at once, so a failed refresh can't hide it.
  const refreshAfterSave = (movedOn: () => boolean, change: (list: Coupon[]) => Coupon[]) => {
    setCoupons(change);
    setError(null);
    return load("Saved, but this list couldn't refresh.", movedOn);
  };
  // The row just changed: bring it into view, or say so at the foot of the
  // screen if the organizer has scrolled on.
  const [saved, setSaved] = useState<{ id: string; message: string; follow: boolean; run: number } | null>(null);
  const savedRuns = useRef(0);
  const sayResult = (id: string, message: string, movedOn: () => boolean) =>
    setSaved({ id, message, follow: !movedOn(), run: ++savedRuns.current });
  const savedRow = useCallback(() => document.getElementById(`coupon-${saved?.id}`), [saved]);
  useEffect(() => {
    if (saved?.follow) savedRow()?.scrollIntoView({ block: "nearest" });
  }, [saved, savedRow]);
  const [retrying, setRetrying] = useState(false);
  const retry = async () => {
    setRetrying(true);
    await load(loaded ? undefined : "Couldn't load your coupons.");
    setRetrying(false);
  };

  const handleAdd = async () => {
    if (!tournament) return;
    const validErr = validateDraft(addDraft);
    if (validErr) { setAddError({ message: validErr, quiet: false }); return; }
    const movedOn = mark();
    setAddBusy(true);
    setAddError(null);
    const id = crypto.randomUUID();
    const payload = toPayload(addDraft, tournament.id);
    const { error: err } = await supabase.from("coupons").insert({ id, ...payload });
    setAddBusy(false);
    if (err) { setAddError({ message: `Couldn't save this coupon. ${err.message}`, quiet: movedOn() }); return; }
    setShowAdd(false);
    setAddDraft(emptyDraft());
    sayResult(id, `Added ${payload.code}.`, movedOn);
    const now = new Date().toISOString();
    void refreshAfterSave(movedOn, (list) => [
      { id, ...payload, uses_count: 0, created_at: now, updated_at: now, deleted_at: null },
      ...list,
    ]);
  };

  const startEdit = (c: Coupon) => {
    setEditingId(c.id);
    setEditDraft(couponToEditDraft(c));
    setEditError(null);
    clearRowError(c.id);
  };

  const handleSaveEdit = async () => {
    if (!editingId || !tournament) return;
    const validErr = validateDraft(editDraft);
    if (validErr) { setEditError({ message: validErr, quiet: false }); return; }
    const movedOn = mark();
    setEditBusy(true);
    setEditError(null);
    const payload = toPayload(editDraft, tournament.id);
    const { error: err } = await supabase
      .from("coupons")
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq("id", editingId);
    setEditBusy(false);
    if (err) { setEditError({ message: `Couldn't save this coupon. ${err.message}`, quiet: movedOn() }); return; }
    setEditingId(null);
    if (editingId) sayResult(editingId, `Saved ${payload.code}.`, movedOn);
    void refreshAfterSave(movedOn, (list) => list.map((x) => (x.id === editingId ? { ...x, ...payload } : x)));
  };

  const handleToggleActive = async (c: Coupon) => {
    clearRowError(c.id);
    const movedOn = mark();
    setTogglingId(c.id);
    const { error: err } = await supabase
      .from("coupons")
      .update({ active: !c.active, updated_at: new Date().toISOString() })
      .eq("id", c.id);
    if (!err) sayResult(c.id, `${c.active ? "Deactivated" : "Activated"} ${c.code}.`, movedOn);
    if (!err) void refreshAfterSave(movedOn, (list) => list.map((x) => (x.id === c.id ? { ...x, active: !c.active } : x)));
    setTogglingId((prev) => (prev === c.id ? null : prev));
    if (err) {
      setRowErrors((prev) => ({ ...prev, [c.id]: { message: `Couldn't ${c.active ? "deactivate" : "activate"} ${c.code}. ${err.message}`, quiet: movedOn() } }));
      return;
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    clearRowError(pendingDelete.id);
    const { error: err } = await supabase
      .from("coupons")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", pendingDelete.id);
    const movedOn = mark(); // the dialog was open until now
    setPendingDelete(null);
    if (err) {
      setRowErrors((prev) => ({ ...prev, [pendingDelete.id]: { message: `Couldn't delete ${pendingDelete.code}. ${err.message}`, quiet: movedOn() } }));
      return;
    }
    void refreshAfterSave(movedOn, (list) => list.filter((x) => x.id !== pendingDelete.id));
  };

  if (!org || loading) return <div className="tm-taps tm-page" style={outerStyle}>Loading…</div>;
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
        <nav style={{ fontSize: 13, color: "#6b7280", marginBottom: 16 }}>
          <Link
            to={`/admin/${org.slug}/tournaments/${tournament.slug}`}
            style={{ color: "#2563eb", textDecoration: "none" }}
          >
            {tournament.name}
          </Link>
          {" / Coupons"}
        </nav>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>Coupons</h1>
        {isAdmin && loaded && !showAdd && (
          <button
            onClick={() => { setShowAdd(true); setAddDraft(emptyDraft()); setAddError(null); }}
            style={primaryBtn}
          >
            + New coupon
          </button>
        )}
      </div>

      {!isAdmin && (
        <div style={noticeStyle}>
          Only tournament admins can manage coupons.
        </div>
      )}

      {isAdmin && showAdd && (
        <div style={formCardStyle}>
          <h2 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 600 }}>New coupon</h2>
          <CouponForm
            draft={addDraft}
            onChange={setAddDraft}
            error={addError}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
            <button onClick={handleAdd} disabled={addBusy} style={primaryBtn}>
              {addBusy ? "Saving…" : "Create coupon"}
            </button>
            <button
              onClick={() => { setShowAdd(false); setAddError(null); }}
              disabled={addBusy}
              style={secondaryBtn}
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
      ) : coupons.length === 0 && !showAdd ? (
        <div style={emptyStyle}>
          {isAdmin ? "No coupons yet. Create one to offer discounts at checkout." : "No coupons."}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {coupons.map((c) =>
            isAdmin && editingId === c.id ? (
              <div key={c.id} style={formCardStyle}>
                <h2 style={{ margin: "0 0 16px", fontSize: 15, fontWeight: 600 }}>Edit coupon</h2>
                <CouponForm
                  draft={editDraft}
                  onChange={setEditDraft}
                  error={editError}
                />
                <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                  <button onClick={handleSaveEdit} disabled={editBusy} style={primaryBtn}>
                    {editBusy ? "Saving…" : "Save"}
                  </button>
                  <button
                    onClick={() => { setEditingId(null); setEditError(null); }}
                    disabled={editBusy}
                    style={secondaryBtn}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <CouponRow
                key={c.id}
                coupon={c}
                isAdmin={isAdmin}
                toggling={togglingId === c.id}
                error={rowErrors[c.id] ?? null}
                editDisabled={editBusy || togglingId === c.id}
                onEdit={() => startEdit(c)}
                onToggleActive={() => handleToggleActive(c)}
                onDelete={() => setPendingDelete(c)}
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

      {saved && <OffScreenNotice key={saved.run} message={saved.message} element={savedRow} />}

      {pendingDelete && (
        <ConfirmModal
          title={`Delete coupon "${pendingDelete.code}"?`}
          body="It stops working at checkout right away."
          confirmLabel="Delete coupon"
          onCancel={() => setPendingDelete(null)}
          onConfirm={handleDelete}
        />
      )}
    </div>
  );
}

function CouponForm({
  draft,
  onChange,
  error,
}: {
  draft: DraftCoupon;
  onChange: (d: DraftCoupon) => void;
  error: RowError | null;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <label className="tm-field-row" style={fieldRowStyle}>
        <span style={labelStyle}>Code *</span>
        <input
          style={inputStyle}
          value={draft.code}
          onChange={(e) => onChange({ ...draft, code: e.target.value.toUpperCase() })}
          placeholder="e.g. SUMMER20"
          autoFocus
        />
      </label>
      <label className="tm-field-row" style={fieldRowStyle}>
        <span style={labelStyle}>Type *</span>
        <select
          style={inputStyle}
          value={draft.discount_type}
          onChange={(e) => onChange({ ...draft, discount_type: e.target.value as DiscountType, discount_value: "" })}
        >
          <option value="percent">Percent off (%)</option>
          <option value="fixed_amount">Fixed amount ($)</option>
        </select>
      </label>
      <label className="tm-field-row" style={fieldRowStyle}>
        <span style={labelStyle}>
          {draft.discount_type === "percent" ? "% off *" : "$ off *"}
        </span>
        <input
          style={inputStyle}
          type="number"
          min={draft.discount_type === "percent" ? 1 : 0.01}
          max={draft.discount_type === "percent" ? 100 : undefined}
          step={draft.discount_type === "percent" ? 1 : 0.01}
          value={draft.discount_value}
          onChange={(e) => onChange({ ...draft, discount_value: e.target.value })}
          placeholder={draft.discount_type === "percent" ? "1–100" : "e.g. 10.00"}
        />
      </label>
      <label className="tm-field-row" style={fieldRowStyle}>
        <span style={labelStyle}>Max uses</span>
        <input
          style={inputStyle}
          type="number"
          min={1}
          step={1}
          value={draft.max_uses}
          onChange={(e) => onChange({ ...draft, max_uses: e.target.value })}
          placeholder="Unlimited"
        />
      </label>
      <label className="tm-field-row" style={fieldRowStyle}>
        <span style={labelStyle}>Starts at</span>
        <input
          style={inputStyle}
          type="datetime-local"
          value={draft.starts_at}
          onChange={(e) => onChange({ ...draft, starts_at: e.target.value })}
        />
      </label>
      <label className="tm-field-row" style={fieldRowStyle}>
        <span style={labelStyle}>Expires at</span>
        <input
          style={inputStyle}
          type="datetime-local"
          value={draft.expires_at}
          onChange={(e) => onChange({ ...draft, expires_at: e.target.value })}
        />
      </label>
      <div style={{ marginTop: 4 }}>
        <label style={checkboxLabelStyle}>
          <input
            type="checkbox"
            checked={draft.active}
            onChange={(e) => onChange({ ...draft, active: e.target.checked })}
          />
          {" Active (can be used at checkout)"}
        </label>
      </div>
      {/* Last, so it is beside the button that was pressed. */}
      {error && <ActionError {...error} />}
    </div>
  );
}

function fmtDiscount(c: Coupon): string {
  if (c.discount_type === "percent") return `${c.discount_value}% off`;
  return `$${(c.discount_value / 100).toFixed(2)} off`;
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function CouponRow({
  coupon,
  isAdmin,
  toggling,
  error,
  editDisabled,
  onEdit,
  onToggleActive,
  onDelete,
}: {
  coupon: Coupon;
  isAdmin: boolean;
  toggling: boolean;
  error: RowError | null;
  // A form is still saving, or this row is.
  editDisabled: boolean;
  onEdit: () => void;
  onToggleActive: () => void;
  onDelete: () => void;
}) {
  const usesLabel =
    coupon.max_uses != null
      ? `${coupon.uses_count} / ${coupon.max_uses} uses`
      : `${coupon.uses_count} uses`;

  return (
    <div id={`coupon-${coupon.id}`} className="tm-row-card" style={rowCardStyle}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontWeight: 700, fontSize: 14, fontFamily: "monospace", letterSpacing: "0.05em" }}>
            {coupon.code}
          </span>
          <span style={{ fontSize: 13, color: "#555" }}>{fmtDiscount(coupon)}</span>
          {coupon.active ? (
            <span style={activeBadgeStyle}>Active</span>
          ) : (
            <span style={inactiveBadgeStyle}>Inactive</span>
          )}
        </div>
        <div style={{ display: "flex", gap: 16, marginTop: 4, flexWrap: "wrap", fontSize: 12, color: "#6b7280" }}>
          <span>{usesLabel}</span>
          {coupon.starts_at && <span>Starts {fmtDate(coupon.starts_at)}</span>}
          {coupon.expires_at && <span>Expires {fmtDate(coupon.expires_at)}</span>}
        </div>
        {error && <ActionError {...error} />}
      </div>

      {isAdmin && (
        <div style={{ display: "flex", gap: 8, flexShrink: 0, alignItems: "center" }}>
          <button onClick={onEdit} disabled={editDisabled} style={rowActionBtn}>Edit</button>
          <button onClick={onToggleActive} disabled={toggling} style={rowActionBtn}>
            {toggling ? "Saving…" : coupon.active ? "Deactivate" : "Activate"}
          </button>
          <button onClick={onDelete} style={rowDeleteBtn}>Delete</button>
        </div>
      )}
    </div>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

const pageStyle: CSSProperties = {
  padding: "24px 32px",
  maxWidth: 720,
};

const emptyStyle: CSSProperties = {
  padding: "24px 0",
  color: "#6b7280",
  fontSize: 13,
};

const noticeStyle: CSSProperties = {
  padding: "10px 14px",
  background: "#f9fafb",
  border: "1px solid #e5e7eb",
  borderRadius: 6,
  fontSize: 13,
  color: "#6b7280",
  marginBottom: 16,
};

const formCardStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #e2e8f0",
  borderRadius: 8,
  padding: 20,
  marginBottom: 8,
};

const rowCardStyle: CSSProperties = {
  background: "#fff",
  border: "1px solid #e2e8f0",
  borderRadius: 8,
  padding: "12px 16px",
  display: "flex",
  gap: 12,
  alignItems: "center",
};

const fieldRowStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "120px 1fr",
  gap: 8,
  alignItems: "center",
};

const labelStyle: CSSProperties = {
  fontSize: 13,
  color: "#555",
  fontWeight: 500,
};

const checkboxLabelStyle: CSSProperties = {
  fontSize: 13,
  color: "#444",
  display: "flex",
  alignItems: "center",
  gap: 6,
  cursor: "pointer",
};

const inputStyle: CSSProperties = {
  padding: "6px 10px",
  border: "1px solid #e2e2e2",
  borderRadius: 4,
  fontSize: 13,
  fontFamily: "inherit",
  width: "100%",
  boxSizing: "border-box",
};

const primaryBtn: CSSProperties = {
  padding: "6px 14px",
  background: "#2563eb",
  color: "#fff",
  border: "none",
  borderRadius: 6,
  fontSize: 13,
  fontWeight: 500,
  cursor: "pointer",
  fontFamily: "inherit",
};

const secondaryBtn: CSSProperties = {
  padding: "6px 14px",
  background: "#fff",
  color: "#555",
  border: "1px solid #6b7280",
  borderRadius: 6,
  fontSize: 13,
  cursor: "pointer",
  fontFamily: "inherit",
};

const rowActionBtn: CSSProperties = {
  padding: "4px 10px",
  background: "#fff",
  color: "#2563eb",
  border: "1px solid #2563eb",
  borderRadius: 4,
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "inherit",
};

const rowDeleteBtn: CSSProperties = {
  padding: "4px 10px",
  background: "#fff",
  color: "#dc2626",
  border: "1px solid #dc2626",
  borderRadius: 4,
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "inherit",
};

const activeBadgeStyle: CSSProperties = {
  padding: "2px 6px",
  background: "#dcfce7",
  color: "#166534",
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 500,
};

const inactiveBadgeStyle: CSSProperties = {
  padding: "2px 6px",
  background: "#f3f4f6",
  color: "#4b5563",
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 500,
};
