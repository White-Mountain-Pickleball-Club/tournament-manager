import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { supabase } from "../../supabase";
import { ConfirmModal } from "../../components/ConfirmModal";
import { PlayerLink } from "../../components/PlayerLink";
import {
  PlayerPicker,
  emptySelection,
  type PlayerSelection,
} from "../../components/PlayerPicker";
import { ageAt } from "../../lib/eligibility";
import type { FamilyMember } from "../../lib/family";
import {
  courtBlue,
  ctaPrimaryStyle,
  ctaSecondaryStyle,
  dangerFg,
  infoBg,
  infoFg,
  ink,
  inkMuted,
  inkSoft,
  inputStyle,
  ruleSoft,
  statusPanelStyle,
} from "../../lib/publicTheme";

// Parents and children of one person, on their admin manage page (#1327).
// Linking is done by the admin-link-guardian function, which owns every rule
// about who may be linked: this panel asks it (dryRun) as soon as somebody is
// picked rather than keeping a second copy of the rules here.

type Person = {
  id: string;
  first_name: string;
  last_name: string;
  dob: string | null;
  auth_user_id: string | null;
};

type Role = FamilyMember["role"];
type Outcome = { ok: true } | { ok: false; error: string; needsDob: boolean; retryable: boolean; status?: number };

async function callLink(body: Record<string, unknown>, fallback: string): Promise<Outcome> {
  const { error } = await supabase.functions.invoke("admin-link-guardian", { body });
  if (!error) return { ok: true };
  const res = (error as { context?: Response }).context;
  // 4xx carries a sentence written for the organizer; anything else doesn't.
  if (res && res.status >= 400 && res.status < 500) {
    try {
      const b = (await res.json()) as { error?: string; needsDob?: boolean };
      if (b.error) return { ok: false, error: b.error, needsDob: !!b.needsDob, retryable: false, status: res.status };
    } catch {
      // fall through to the general sentence
    }
  }
  return { ok: false, error: fallback, needsDob: false, retryable: true, status: res?.status };
}

const LINK_FAILED = "Couldn't link them. Nothing was changed. Try again.";
const REMOVE_FAILED = "Couldn't remove the link. Nothing was changed. Try again.";

export function FamilyPanel({
  player,
  family,
  orgSlug,
  reload,
}: {
  player: Person;
  family: FamilyMember[] | null;
  orgSlug: string | null;
  reload: () => Promise<void>;
}) {
  // What the person being added is to this one; "ask" = we can't tell yet.
  const [adding, setAdding] = useState<Role | "ask" | null>(null);
  const [removing, setRemoving] = useState<FamilyMember | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const messageRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const [cancelled, setCancelled] = useState(false);

  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  // Cancel removes the focused button; hand focus back to what opened the form.
  useEffect(() => {
    if (cancelled) openerRef.current?.focus();
  }, [cancelled]);

  const first = player.first_name;

  if (!family) {
    return (
      <div style={statusPanelStyle("danger")} role="alert">
        Couldn't load family.
        <button
          type="button"
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);
            await reload();
            setRetrying(false);
          }}
          style={{ ...ctaSecondaryStyle, display: "block", minHeight: 44, marginTop: 10 }}
        >
          {retrying ? "Loading…" : "Try again"}
        </button>
      </div>
    );
  }

  const parents = family.filter((f) => f.role === "parent");
  const children = family.filter((f) => f.role === "child");
  const opener = openerFor(player, parents.length, children.length);

  const remove = async (f: FamilyMember) => {
    setMessage(null);
    setError(null);
    const res = await callLink(
      { action: "unlink", linkId: f.linkId, playerId: player.id, orgSlug: orgSlug ?? undefined },
      REMOVE_FAILED,
    );
    setRemoving(null);
    if (!res.ok) {
      setError(res.error);
      if (res.status === 404) await reload();
      return;
    }
    await reload();
    setMessage(
      f.role === "parent"
        ? `${f.firstName} is no longer linked to ${first}.`
        : `${first} is no longer linked to ${f.firstName}.`,
    );
  };

  const removingNames = removing && {
    parent: removing.role === "parent" ? removing.firstName : first,
    child: removing.role === "parent" ? first : removing.firstName,
  };

  return (
    <div>
      {message && (
        <div
          ref={messageRef}
          tabIndex={-1}
          role="status"
          style={{ ...statusPanelStyle("success"), marginBottom: 12 }}
        >
          {message}
        </div>
      )}
      {error && (
        <div role="alert" style={{ ...statusPanelStyle("danger"), marginBottom: 12 }}>
          {error}
        </div>
      )}

      <FamilyGroup title="Parents" members={parents} of={first} onRemove={setRemoving} />
      <FamilyGroup title="Children" members={children} of={first} onRemove={setRemoving} />

      {!adding && opener.empty && (
        <p style={{ margin: "0 0 12px", fontSize: 13, color: inkSoft }}>{opener.empty}</p>
      )}
      {!adding && opener.role && (
        <button
          ref={openerRef}
          type="button"
          onClick={() => {
            setMessage(null);
            setError(null);
            setCancelled(false);
            setAdding(opener.role);
          }}
          style={{ ...ctaSecondaryStyle, minHeight: 44 }}
        >
          {opener.role === "ask"
            ? "Link a family member"
            : opener.role === "parent"
              ? "Link a parent"
              : "Link a child"}
        </button>
      )}

      {adding && (
        <LinkForm
          player={player}
          startAs={adding}
          family={family}
          orgSlug={orgSlug}
          reload={reload}
          onCancel={() => {
            setAdding(null);
            setCancelled(true);
          }}
          onLinked={(text) => {
            setAdding(null);
            setMessage(text);
          }}
        />
      )}

      {removing && removingNames && (
        <ConfirmModal
          title={`Remove ${removingNames.parent} as ${removingNames.child}'s parent?`}
          body={
            <>
              {removingNames.parent} will no longer be able to edit {removingNames.child}'s
              profile, register them or pay for them. Existing registrations stay as they are.
              {removing.role === "parent" && parents.length === 1 && (
                <> {first} will have no parent linked.</>
              )}
            </>
          }
          confirmLabel="Remove link"
          onCancel={() => setRemoving(null)}
          onConfirm={() => remove(removing)}
        />
      )}
    </div>
  );
}

// Which single "add" button fits this person, and what to say when nobody is
// linked yet.
function openerFor(
  player: Person,
  parentCount: number,
  childCount: number,
): { role: Role | "ask" | null; empty: string | null } {
  const first = player.first_name;
  const none = parentCount + childCount === 0;
  const age = ageAt(player.dob);
  const asParent = {
    role: "child" as const,
    empty: none
      ? `No children linked. Link a child so ${first} can register and pay for them.`
      : null,
  };
  if (age != null && age < 18) {
    return player.auth_user_id
      ? { role: null, empty: `${first} has their own login, so a parent can't be linked.` }
      : {
          role: "parent",
          empty: none
            ? `No parent linked. A linked parent can register and pay for ${first}.`
            : null,
        };
  }
  if (age != null || player.auth_user_id || childCount > 0) return asParent;
  if (parentCount > 0) return { role: "parent", empty: null };
  return {
    role: "ask",
    empty: `No family linked. We don't have a date of birth for ${first}.`,
  };
}

function FamilyGroup({
  title,
  members,
  of,
  onRemove,
}: {
  title: string;
  members: FamilyMember[];
  of: string;
  onRemove: (f: FamilyMember) => void;
}) {
  if (members.length === 0) return null;
  return (
    <div style={{ marginBottom: 16 }}>
      <h3 style={{ margin: "0 0 4px", fontSize: 13, fontWeight: 600, color: inkSoft }}>{title}</h3>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {members.map((f) => {
          const age = ageAt(f.dob);
          return (
            <li
              key={f.linkId}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "8px 0",
                borderBottom: `1px solid ${ruleSoft}`,
              }}
            >
              <div style={{ flex: 1, minWidth: 0, fontSize: 14, color: ink }}>
                <PlayerLink playerId={f.canOpen ? f.playerId : null} name={f.name} tap />
                <div style={{ fontSize: 12, color: inkMuted }}>
                  {age != null ? `Age ${age}` : "No date of birth"}
                </div>
              </div>
              <button
                type="button"
                aria-label={`Remove ${f.name} from ${of}'s family`}
                onClick={() => onRemove(f)}
                style={{
                  flexShrink: 0,
                  minHeight: 44,
                  minWidth: 44,
                  padding: "0 4px",
                  background: "transparent",
                  border: "none",
                  color: dangerFg,
                  fontSize: 13,
                  fontWeight: 600,
                  fontFamily: "inherit",
                  cursor: "pointer",
                }}
              >
                Remove
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function LinkForm({
  player,
  startAs,
  family,
  orgSlug,
  reload,
  onCancel,
  onLinked,
}: {
  player: Person;
  startAs: Role | "ask";
  family: FamilyMember[];
  orgSlug: string | null;
  reload: () => Promise<void>;
  onCancel: () => void;
  onLinked: (message: string) => void;
}) {
  const [role, setRole] = useState<Role | null>(startAs === "ask" ? null : startAs);
  const [selection, setSelection] = useState<PlayerSelection>(emptySelection);
  const [dob, setDob] = useState("");
  const [needsDob, setNeedsDob] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // A failed call can be tried again as is; a refusal needs a different answer.
  const [retryable, setRetryable] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, []);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Only the latest check may speak: picks and role changes can overlap.
  const checkSeq = useRef(0);

  const exclude = useMemo(() => [player.id, ...family.map((f) => f.playerId)], [player.id, family]);
  const picked: Person | null = selection.mode === "existing" ? selection.player : null;
  const parent = role === "parent" ? picked : player;
  const child = role === "parent" ? player : picked;

  const check = async (who: Person, as: Role, childDob: string): Promise<boolean> => {
    const seq = ++checkSeq.current;
    setChecking(true);
    setProblem(null);
    const res = await callLink(
      {
        action: "link",
        dryRun: true,
        parentId: as === "parent" ? who.id : player.id,
        childId: as === "parent" ? player.id : who.id,
        childDob: childDob || undefined,
        orgSlug: orgSlug ?? undefined,
      },
      "Couldn't check this person. Try again.",
    );
    if (seq !== checkSeq.current) return false;
    setChecking(false);
    if (res.ok) return true;
    if (res.needsDob) setNeedsDob(true);
    else {
      setProblem(res.error);
      setRetryable(res.retryable);
    }
    return false;
  };

  const choose = (next: PlayerSelection, as: Role | null = role) => {
    checkSeq.current++;
    setSelection(next);
    setChecking(false);
    setProblem(null);
    setNeedsDob(false);
    setDob("");
    if (next.mode === "existing" && as) void check(next.player, as, "");
  };

  const link = async () => {
    if (!parent || !child) return;
    const res = await callLink(
      {
        action: "link",
        parentId: parent.id,
        childId: child.id,
        childDob: dob || undefined,
        orgSlug: orgSlug ?? undefined,
      },
      LINK_FAILED,
    );
    setConfirming(false);
    if (!res.ok) {
      setProblem(res.error);
      setRetryable(res.retryable);
      if (res.status === 409) await reload();
      return;
    }
    await reload();
    onLinked(
      parent.auth_user_id
        ? `${parent.first_name} can now register and pay for ${child.first_name}.`
        : `${parent.first_name} is now linked to ${child.first_name}. ${parent.first_name} has no account yet, and needs to sign up before registering or paying for ${child.first_name}.`,
    );
  };

  const submitLabel = role === "parent" ? "Link parent" : "Link child";
  // A bad typed date is fixable, so the button stays live once it's edited.
  const canSubmit = !!picked && !!role && !checking && (!problem || retryable) && (!needsDob || !!dob);

  return (
    <form
      ref={formRef}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!canSubmit || !picked || !role) return;
        if (await check(picked, role, dob)) setConfirming(true);
      }}
      style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 420 }}
    >
      {startAs === "ask" && (
        <div
          role="radiogroup"
          aria-label={`Is ${player.first_name} the child or the parent?`}
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}
        >
          {(["parent", "child"] as const).map((r) => {
            const active = role === r;
            return (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setRole(r);
                  choose(selection, r);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  minHeight: 44,
                  padding: active ? "9px 11px" : "10px 12px",
                  border: `${active ? 2 : 1}px solid ${active ? courtBlue : inkMuted}`,
                  borderRadius: 8,
                  background: active ? infoBg : "#fff",
                  color: active ? infoFg : ink,
                  fontSize: 13,
                  fontWeight: active ? 600 : 500,
                  fontFamily: "inherit",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <span aria-hidden="true" style={{ width: 16, flexShrink: 0 }}>
                  {active && <Check size={16} strokeWidth={3} />}
                </span>
                {player.first_name} is the {r === "parent" ? "child" : "parent"}
              </button>
            );
          })}
        </div>
      )}

      {role && (
        <PlayerPicker
          label={role === "parent" ? "Parent" : "Child"}
          selection={selection}
          onChange={(s) => choose(s)}
          excludePlayerIds={exclude}
          existingOnly
          noMatches={(excluded) => {
            const linked = excluded.find((p) => p.id !== player.id);
            if (linked) {
              return `${linked.first_name} ${linked.last_name} is already linked to ${player.first_name}.`;
            }
            if (excluded.length > 0) return "That's the person whose page you're on.";
            return (
              <>
                No one found. Add them from{" "}
                {orgSlug ? (
                  <Link to={`/admin/${orgSlug}/contacts`} className="player-link">
                    Contacts
                  </Link>
                ) : (
                  "Contacts"
                )}{" "}
                first, then come back. For a child who uses a parent's email, leave the email blank.
              </>
            );
          }}
        />
      )}

      {needsDob && child && (
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, color: inkSoft }}>
          {child.first_name}'s date of birth
          <input
            type="date"
            required
            value={dob}
            onChange={(e) => {
              checkSeq.current++;
              setChecking(false);
              setProblem(null);
              setDob(e.target.value);
            }}
            style={{ ...inputStyle, minHeight: 44 }}
          />
          <span style={{ fontSize: 12, color: inkMuted }}>
            Saved to their profile. Used to check age limits.
          </span>
        </label>
      )}

      {problem && (
        <div role="alert" style={statusPanelStyle("danger")}>
          {problem}
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {role && (
          <button
            type="submit"
            disabled={!canSubmit}
            style={{
              ...ctaPrimaryStyle,
              minHeight: 44,
              opacity: canSubmit ? 1 : 0.5,
              cursor: canSubmit ? "pointer" : "not-allowed",
            }}
          >
            {checking ? "Checking…" : submitLabel}
          </button>
        )}
        <button type="button" onClick={onCancel} style={{ ...ctaSecondaryStyle, minHeight: 44 }}>
          Cancel
        </button>
      </div>

      {confirming && parent && child && (
        <ConfirmModal
          destructive={false}
          title={`Link ${parent.first_name} as ${child.first_name}'s parent?`}
          body={
            <>
              {parent.first_name} {parent.last_name} will be able to{" "}
              <strong>
                edit {child.first_name}'s profile, register them for events, and pay for them
              </strong>
              . Only do this if you know {parent.first_name} is their parent or guardian.
              {needsDob && dob && (
                <>
                  {" "}
                  {child.first_name}'s date of birth will be saved as {formatDob(dob)}.
                </>
              )}
            </>
          }
          confirmLabel={submitLabel}
          onCancel={() => setConfirming(false)}
          onConfirm={link}
        />
      )}
    </form>
  );
}

function formatDob(dob: string): string {
  return new Date(`${dob}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}
