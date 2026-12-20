"use client";
// Family members and nominations (Z-22c, IMP-251; Profile.dc.html "Family"). On My profile › Family
// and on HR's profile › Family tab: the members as cards (name, relation, birth, blood group,
// profession, nationality, mobile) and the EPF, gratuity and group insurance nominations, each
// purpose's shares adding up to 100% with a guardian for a nominee under 18 (SS Code s.55). Saving
// files the nomination for HR to verify within 30 days (Central Rules r.32); HR verifies, never their
// own. A nominee is not removed until the nomination changes. Nothing here is a compliance claim.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { HeartHandshake, Plus, Trash2 } from "lucide-react";
import { ErrorState, FormDialog, LoadingRows, SelectField, TextField, buttonClass, cardClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate as formatInstant } from "@/features/security/format";
import { formatDate } from "./employees";
import {
  BLOOD_GROUPS,
  PURPOSES,
  RELATIONS,
  addMember,
  getFamily,
  relationLabel,
  removeMember,
  saveNomination,
  sharesError,
  updateMember,
  verifyNomination,
  type Family,
  type FamilyMember,
  type FamilyMemberWrite,
  type FamilyScope,
  type Nomination,
  type NominationPurpose,
  type NomineeWrite,
} from "./family-client";

const smallButton =
  "inline-flex h-[26px] items-center gap-1 rounded-[6px] bg-ac-surface-2 px-2 text-[12px] font-semibold text-ac-link hover:bg-ac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ac-focus";

/** "Born 3 Feb 1992 · O+ · Architect · Indian · +91 98400 65432": what is on file, in the design's order. */
function memberLine(m: FamilyMember): string {
  return [`Born ${formatDate(m.birthDate)}`, m.bloodGroup, m.profession, m.nationality, m.mobile].filter(Boolean).join(" · ");
}

/** A purpose's nominees, as the design shows them: relation, share and the guardian. */
function nomineesLine(n: Nomination): string {
  return n.nominees
    .map((x) => {
      const share = `${Number(x.sharePercent)}%`;
      const guardian = x.minor ? `under 18, guardian ${x.guardianName ?? "—"}${x.guardianRelation ? ` (${x.guardianRelation})` : ""}` : "adult, no guardian needed";
      return `${relationLabel(x.relation)} · ${share} · ${guardian}`;
    })
    .join("; ");
}

function filingLine(n: Nomination, timeZone: string): string | null {
  if (!n.submittedAt) return null;
  const filed = `Filed ${formatInstant(n.submittedAt, timeZone)}${n.submittedBy ? ` by ${n.submittedBy}` : ""}`;
  if (n.verifiedAt) return `${filed} · Verified ${formatInstant(n.verifiedAt, timeZone)}${n.verifiedBy ? ` by ${n.verifiedBy}` : ""}`;
  return `${filed}${n.verifyBy ? ` · HR to verify by ${formatDate(n.verifyBy)}` : ""}`;
}

/** The Family tab: members and nominations, with the changes the caller may make. */
export function FamilyPanel({ api, scope, timeZone, canManage = false }: { api: ApiClient; scope: FamilyScope; timeZone: string; canManage?: boolean }) {
  const key = scope.kind === "me" ? "me" : scope.employeeId;
  const [state, reload] = useLoad(() => getFamily(api, scope), [api, key]);
  const [dialog, setDialog] = useState<
    { kind: "add" } | { kind: "edit"; member: FamilyMember } | { kind: "remove"; member: FamilyMember } | { kind: "nominate"; purpose: NominationPurpose } | null
  >(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Family | null>(null);
  const loaded = state.kind === "ok" ? state.data : null;
  const f = fresh ?? loaded;
  const canChange = scope.kind === "me" || canManage;
  const done = (text: string, next?: Family) => {
    setDialog(null);
    setProblem(null);
    setMessage(text);
    if (next) setFresh(next);
    else {
      setFresh(null);
      reload();
    }
  };
  async function verify(purpose: NominationPurpose) {
    if (scope.kind !== "employee") return;
    setMessage(null);
    setProblem(null);
    const r = await verifyNomination(api, scope.employeeId, purpose);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return done(`${PURPOSES[purpose]} nomination verified.`, r.data);
    if (r.kind === "forbidden" && r.code === "own_record") return setProblem("This is your own nomination: someone else in HR verifies it.");
    if (r.kind === "conflict") {
      setFresh(null);
      reload();
      return setProblem(r.code === "verified" ? "This nomination is already verified." : "There is no nomination to verify for this purpose.");
    }
    setProblem(failMessage(r));
  }

  if (state.kind === "loading" && !f) return <LoadingRows rows={4} label="Loading the family" />;
  if (!f)
    return (
      <ErrorState
        message={state.kind === "not_found" ? (scope.kind === "me" ? "No employee record is linked to this account." : "This employee can't be found, or is outside your branches.") : state.kind === "ok" || state.kind === "loading" ? "" : failMessage(state)}
        onRetry={reload}
      />
    );
  return (
    <div className="grid min-w-0 gap-4">
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          {problem}
        </p>
      )}
      <section aria-labelledby={`family-h-${key}`} className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ac-border px-5 py-4">
          <h3 id={`family-h-${key}`} className="text-[15px] font-semibold text-ac-fg">
            Family members
          </h3>
          {canChange && (
            <button type="button" className={buttonClass} onClick={() => (setMessage(null), setDialog({ kind: "add" }))}>
              <Plus aria-hidden="true" className="size-4" />
              Add a family member
            </button>
          )}
        </div>
        {f.members.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-ac-muted">No family members yet. Add them to name nominees and emergency contacts.</p>
        ) : (
          <ul className="divide-y divide-ac-border">
            {f.members.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-ac-fg">
                    {m.fullName} · {relationLabel(m.relation)}
                  </p>
                  <p className="mt-0.5 text-[13px] text-ac-muted [overflow-wrap:anywhere]">{memberLine(m)}</p>
                  {(m.minor || m.nominatedFor.length > 0) && (
                    <p className="mt-0.5 text-[12px] text-ac-muted">
                      {[m.minor ? "Under 18" : null, m.nominatedFor.length ? `Nominee for ${m.nominatedFor.map((p) => PURPOSES[p]).join(", ")}` : null].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>
                {canChange && (
                  <div className="flex gap-2">
                    <button type="button" className={smallButton} aria-label={`Change ${m.fullName}`} onClick={() => (setMessage(null), setDialog({ kind: "edit", member: m }))}>
                      Change
                    </button>
                    {m.nominatedFor.length === 0 && (
                      <button type="button" className={smallButton} aria-label={`Remove ${m.fullName}`} onClick={() => (setMessage(null), setDialog({ kind: "remove", member: m }))}>
                        <Trash2 aria-hidden="true" className="size-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby={`nominations-h-${key}`} className={cn(cardClass, "min-w-0")}>
        <div className="border-b border-ac-border px-5 py-4">
          <h3 id={`nominations-h-${key}`} className="flex items-center gap-2 text-[15px] font-semibold text-ac-fg">
            <HeartHandshake aria-hidden="true" className="size-4 text-ac-muted" />
            Nominations
          </h3>
          <p className="text-[13px] text-ac-muted">A guardian is required when a nominee is under 18</p>
        </div>
        <ul className="divide-y divide-ac-border">
          {f.nominations.map((n) => {
            const filed = filingLine(n, timeZone);
            return (
              <li key={n.purpose} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-ac-fg">
                    {n.nominees.length ? `${PURPOSES[n.purpose]} · ${n.nominees.map((x) => x.fullName).join(", ")}` : PURPOSES[n.purpose]}
                  </p>
                  <p className="mt-0.5 text-[13px] text-ac-muted [overflow-wrap:anywhere]">{n.nominees.length ? nomineesLine(n) : "No nominee yet"}</p>
                  {filed && <p className="mt-0.5 text-[12px] text-ac-muted">{filed}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  {f.canVerify && n.submittedAt && !n.verifiedAt && (
                    <button type="button" className={smallButton} aria-label={`Verify ${PURPOSES[n.purpose]} nomination`} onClick={() => void verify(n.purpose)}>
                      Verify
                    </button>
                  )}
                  {canChange && (
                    <button
                      type="button"
                      className={smallButton}
                      aria-label={`${n.nominees.length ? "Change" : "Add"} ${PURPOSES[n.purpose]} nominees`}
                      onClick={() => (setMessage(null), setDialog({ kind: "nominate", purpose: n.purpose }))}
                    >
                      {n.nominees.length ? "Change" : "Add"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {(dialog?.kind === "add" || dialog?.kind === "edit") && (
        <MemberDialog
          api={api}
          scope={scope}
          member={dialog.kind === "edit" ? dialog.member : undefined}
          onClose={() => setDialog(null)}
          onStale={() => (setFresh(null), reload())}
          onDone={(next, name) => done(dialog.kind === "add" ? `${name} added. You can now add them as a nominee.` : `${name}'s details saved.`, next)}
        />
      )}
      {dialog?.kind === "remove" && (
        <RemoveMemberDialog
          api={api}
          scope={scope}
          member={dialog.member}
          onClose={() => setDialog(null)}
          onDone={() => done(`${dialog.member.fullName} removed.`)}
        />
      )}
      {dialog?.kind === "nominate" && (
        <NominationDialog
          api={api}
          scope={scope}
          family={f}
          purpose={dialog.purpose}
          onClose={() => setDialog(null)}
          onDone={(next) =>
            done(
              scope.kind === "me"
                ? `${PURPOSES[dialog.purpose]} nominee saved. HR will file the updated nomination form.`
                : `${PURPOSES[dialog.purpose]} nominee saved. Verify it once the signed form is filed.`,
              next,
            )
          }
        />
      )}
    </div>
  );
}

type MemberForm = { fullName: string; relation: string; birthDate: string; gender: string; bloodGroup: string; profession: string; nationality: string; mobile: string; address: string };

const MOBILE = /^\+?[0-9 ()-]{6,20}$/;

function MemberDialog({
  api,
  scope,
  member,
  onClose,
  onDone,
  onStale,
}: {
  api: ApiClient;
  scope: FamilyScope;
  member?: FamilyMember;
  onClose: () => void;
  onDone: (next: Family, name: string) => void;
  onStale: () => void;
}) {
  const [f, setF] = useState<MemberForm>({
    fullName: member?.fullName ?? "",
    relation: member?.relation ?? "",
    birthDate: member?.birthDate ?? "",
    gender: member?.gender ?? "",
    bloodGroup: member?.bloodGroup ?? "",
    profession: member?.profession ?? "",
    nationality: member?.nationality ?? "",
    mobile: member?.mobile ?? "",
    address: member?.address ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof MemberForm, string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: keyof MemberForm) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function submit() {
    const e: Partial<Record<keyof MemberForm, string>> = {
      fullName: f.fullName.trim() ? undefined : "Enter the full name.",
      relation: f.relation ? undefined : "Choose the relation.",
      birthDate: f.birthDate ? undefined : "Enter the date of birth.",
      mobile: f.mobile.trim() && !MOBILE.test(f.mobile.trim()) ? "Enter a phone number: digits, spaces and hyphens, with an optional leading +." : undefined,
    };
    setErrors(e);
    setProblem(null);
    if (Object.values(e).some(Boolean)) return;
    const body: FamilyMemberWrite = { fullName: f.fullName.trim(), relation: f.relation as FamilyMemberWrite["relation"], birthDate: f.birthDate };
    const optional = { gender: f.gender, bloodGroup: f.bloodGroup, profession: f.profession.trim(), nationality: f.nationality.trim(), mobile: f.mobile.trim(), address: f.address.trim() };
    for (const [k, v] of Object.entries(optional)) if (v) Object.assign(body, { [k]: v });
    setBusy(true);
    const r = member ? await updateMember(api, scope, member, body) : await addMember(api, scope, body);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data, body.fullName);
    if (r.kind === "invalid") {
      if (r.fields.birthDate) return setErrors({ birthDate: "Enter a date of birth on or before today." });
      if (r.fields.mobile) return setErrors({ mobile: "Enter a phone number: digits, spaces and hyphens, with an optional leading +." });
      return setProblem("Some details need attention. Check them and try again.");
    }
    if (r.kind === "stale") {
      onStale();
      return setProblem("These details were changed elsewhere. Close this and try again.");
    }
    setProblem(r.kind === "not_found" ? "This family member can't be found." : failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={member ? `Change ${member.fullName}` : "Add a family member"}
      description="Used for insurance, nominations and emergencies"
      submitLabel={member ? "Save changes" : "Add member"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Full name" value={f.fullName} onChange={set("fullName")} error={errors.fullName} maxLength={120} autoComplete="off" />
      <SelectField label="Relation" value={f.relation} onChange={set("relation")} error={errors.relation} options={[{ value: "", label: "Choose" }, ...RELATIONS]} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Date of birth" type="date" value={f.birthDate} onChange={set("birthDate")} error={errors.birthDate} />
        <SelectField
          label="Gender"
          value={f.gender}
          onChange={set("gender")}
          options={[
            { value: "", label: "Not given" },
            { value: "female", label: "Female" },
            { value: "male", label: "Male" },
            { value: "other", label: "Other" },
          ]}
        />
        <SelectField label="Blood group" value={f.bloodGroup} onChange={set("bloodGroup")} options={[{ value: "", label: "Not given" }, ...BLOOD_GROUPS.map((b) => ({ value: b, label: b }))]} />
        <TextField label="Profession" value={f.profession} onChange={set("profession")} maxLength={80} />
        <TextField label="Nationality" value={f.nationality} onChange={set("nationality")} maxLength={60} />
        <TextField label="Mobile" type="tel" value={f.mobile} onChange={set("mobile")} error={errors.mobile} maxLength={20} autoComplete="off" />
      </div>
      <TextField label="Address" value={f.address} onChange={set("address")} maxLength={500} />
    </FormDialog>
  );
}

function RemoveMemberDialog({ api, scope, member, onClose, onDone }: { api: ApiClient; scope: FamilyScope; member: FamilyMember; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    setProblem(null);
    const r = await removeMember(api, scope, member);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" || r.kind === "not_found") return onDone();
    if (r.kind === "conflict") return setProblem("This family member is a nominee. Change the nomination first.");
    if (r.kind === "stale") return setProblem("These details were changed elsewhere. Close this and try again.");
    setProblem(failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Remove ${member.fullName}`}
      description="They are removed from the family details."
      submitLabel="Remove"
      tone="danger"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <p className="text-[13px] text-ac-muted">You can add them again later.</p>
    </FormDialog>
  );
}

type Row = { memberId: string; share: string; guardianName: string; guardianRelation: string };
type RowErrors = { memberId?: string; share?: string; guardianName?: string; guardianRelation?: string };

function NominationDialog({
  api,
  scope,
  family,
  purpose,
  onClose,
  onDone,
}: {
  api: ApiClient;
  scope: FamilyScope;
  family: Family;
  purpose: NominationPurpose;
  onClose: () => void;
  onDone: (next: Family) => void;
}) {
  const current = family.nominations.find((n) => n.purpose === purpose)?.nominees ?? [];
  const [rows, setRows] = useState<Row[]>(
    current.map((x) => ({ memberId: x.familyMemberId, share: String(Number(x.sharePercent)), guardianName: x.guardianName ?? "", guardianRelation: x.guardianRelation ?? "" })),
  );
  const [errors, setErrors] = useState<RowErrors[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const minor = (id: string) => family.members.find((m) => m.id === id)?.minor ?? false;
  const setRow = (i: number, k: keyof Row) => (e: { target: { value: string } }) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r)));
  async function submit() {
    setProblem(null);
    const seen = new Set<string>();
    const e: RowErrors[] = rows.map((r) => {
      const x: RowErrors = {};
      if (!r.memberId) x.memberId = "Choose a family member.";
      else if (seen.has(r.memberId)) x.memberId = "Choose each family member once.";
      seen.add(r.memberId);
      if (!r.share.trim()) x.share = "Enter the share.";
      return x;
    });
    setErrors(e);
    if (e.some((x) => Object.keys(x).length)) return;
    const total = sharesError(rows.map((r) => r.share));
    if (total) return setProblem(total);
    const g: RowErrors[] = rows.map((r) => {
      const name = r.guardianName.trim();
      const rel = r.guardianRelation.trim();
      if (minor(r.memberId) && !name) return { guardianName: "Add a guardian for a nominee under 18." };
      if (name && !rel) return { guardianRelation: "Give the guardian's relation to the nominee." };
      if (rel && !name) return { guardianName: "Give the guardian's name." };
      return {};
    });
    setErrors(g);
    if (g.some((x) => Object.keys(x).length)) return;
    const nominees: NomineeWrite[] = rows.map((r) => ({
      familyMemberId: r.memberId,
      sharePercent: r.share.trim(),
      ...(r.guardianName.trim() ? { guardianName: r.guardianName.trim(), guardianRelation: r.guardianRelation.trim() } : {}),
    }));
    setBusy(true);
    const r = await saveNomination(api, scope, purpose, nominees);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid") return setProblem("Some nominees need attention: check the shares and guardians, then try again.");
    setProblem(failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${PURPOSES[purpose]} nominees`}
      description="Each purpose's shares must add up to 100%"
      submitLabel="Save nominees"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {family.members.length === 0 && <p className="text-[13px] text-ac-muted">Add a family member first: nominees are chosen from the family.</p>}
      {rows.length === 0 && family.members.length > 0 && <p className="text-[13px] text-ac-muted">No nominees. Saving with none removes this nomination.</p>}
      {rows.map((r, i) => {
        const n = i + 1;
        return (
          <fieldset key={i} className="grid gap-3 rounded-lg border border-ac-border p-3 sm:grid-cols-2">
            <legend className="px-1 text-[13px] font-semibold text-ac-fg">Nominee {n}</legend>
            <SelectField
              label="Family member"
              aria-label={`Family member, nominee ${n}`}
              value={r.memberId}
              onChange={setRow(i, "memberId")}
              error={errors[i]?.memberId}
              options={[{ value: "", label: "Choose" }, ...family.members.map((m) => ({ value: m.id, label: `${m.fullName} (${relationLabel(m.relation).toLowerCase()})` }))]}
            />
            <TextField label="Share %" aria-label={`Share %, nominee ${n}`} inputMode="decimal" value={r.share} onChange={setRow(i, "share")} error={errors[i]?.share} maxLength={6} />
            <TextField
              label="Guardian's name (if under 18)"
              aria-label={`Guardian's name, nominee ${n}`}
              value={r.guardianName}
              onChange={setRow(i, "guardianName")}
              error={errors[i]?.guardianName}
              maxLength={120}
              hint={minor(r.memberId) ? "This nominee is under 18." : undefined}
            />
            <TextField label="Guardian's relation" aria-label={`Guardian's relation, nominee ${n}`} value={r.guardianRelation} onChange={setRow(i, "guardianRelation")} error={errors[i]?.guardianRelation} maxLength={60} />
            <div className="sm:col-span-2">
              <button
                type="button"
                className={smallButton}
                aria-label={`Remove nominee ${n}`}
                onClick={() => {
                  setRows((rs) => rs.filter((_, j) => j !== i));
                  setErrors([]);
                }}
              >
                <Trash2 aria-hidden="true" className="size-3.5" />
                Remove
              </button>
            </div>
          </fieldset>
        );
      })}
      {family.members.length > 0 && rows.length < 10 && (
        <div>
          <button type="button" className={buttonClass} onClick={() => setRows((rs) => [...rs, { memberId: "", share: "", guardianName: "", guardianRelation: "" }])}>
            <Plus aria-hidden="true" className="size-4" />
            Add a nominee
          </button>
        </div>
      )}
    </FormDialog>
  );
}
