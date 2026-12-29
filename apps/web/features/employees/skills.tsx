"use client";
// Skills and certifications (Z-41c1, IMP-341; Profile.dc.html "Skills & certifications"). On My
// profile › Skills, HR's profile › Skills tab and a team member's page: skills by category with the
// proficiency and the manager's endorsement ("Self-declared and endorsed by your manager"), and
// certifications with their status (Valid, Renew soon within the company's reminder days of expiry, 60 by default (Z-41c2), Expired) and HR's
// verification ("Upload the certificate so HR can verify it": the certificate is chosen from the
// person's own documents). What the caller may do comes from the server's canEdit, canEndorse and
// canVerify. A change of a skill's name, category or proficiency clears its endorsement; any change of
// a certification clears its verification.
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { BadgeCheck, Plus, Trash2 } from "lucide-react";
import { ErrorState, FormDialog, LoadingRows, SelectField, TextField, buttonClass, cardClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listDocuments } from "@/features/files/documents-client";
import { formatDate } from "./employees";
import {
  CATEGORIES,
  PROFICIENCY,
  STATUS_LABEL,
  addCertification,
  addSkill,
  categoryLabel,
  endorseSkill,
  getSkills,
  proficiencyLabel,
  removeCertification,
  removeSkill,
  updateCertification,
  updateSkill,
  verifyCertification,
  type Certification,
  type Skill,
  type SkillsScope,
  type SkillsView,
} from "./skills-client";

const smallButton =
  "inline-flex h-[26px] items-center gap-1 rounded-[6px] bg-ac-surface-2 px-2 text-[12px] font-semibold text-ac-link hover:bg-ac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ac-focus";
const STATUS_TONE: Record<string, string> = {
  valid: "bg-ac-success-soft text-ac-fg",
  expiring: "bg-ac-warning-soft text-ac-fg",
  expired: "bg-ac-error-soft text-ac-fg",
};

type Dialog = { kind: "skill"; skill: Skill | null } | { kind: "cert"; cert: Certification | null } | null;

/** The Skills tab: skills and certifications, with the changes the caller may make. */
export function SkillsPanel({
  api,
  scope,
  onChanged,
}: {
  api: ApiClient;
  scope: SkillsScope;
  /** Told the list a change answered with, so the profile's Skills count and Overview stay current (UX-B-018). */
  onChanged?: (next: SkillsView) => void;
}) {
  const key = scope.kind === "me" ? "me" : scope.employeeId;
  const [state, reload] = useLoad(() => getSkills(api, scope), [api, key]);
  const [fresh, setFresh] = useState<SkillsView | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const v = fresh ?? (state.kind === "ok" ? state.data : null);

  const fail = (description: string) => toasts.error({ title: "Couldn't make the change", description });
  const done = (title: string, text: string, next: SkillsView) => {
    setDialog(null);
    toasts.success({ title, description: text });
    setFresh(next);
    onChanged?.(next);
  };
  async function act(run: () => ReturnType<typeof getSkills>, title: string, text: string, conflict: string) {
    const r = await run();
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return done(title, text, r.data);
    if (r.kind === "conflict" || r.kind === "stale") {
      setFresh(null);
      reload();
      return fail(r.kind === "stale" ? "This changed meanwhile. The latest is shown; try again." : conflict);
    }
    fail(failMessage(r));
  }

  if (state.kind === "loading" && !v) return <LoadingRows rows={4} label="Loading skills" />;
  if (!v)
    return (
      <ErrorState
        message={
          state.kind === "not_found"
            ? scope.kind === "me"
              ? "No employee record is linked to this account."
              : "This employee can't be found, or is outside your branches."
            : state.kind === "ok" || state.kind === "loading"
              ? ""
              : failMessage(state)
        }
        onRetry={reload}
      />
    );
  const employeeId = v.employeeId;
  return (
    <div className="grid min-w-0 gap-4">
      <section aria-labelledby={`skills-h-${key}`} className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ac-border px-5 py-4">
          <div className="min-w-0">
            <h3 id={`skills-h-${key}`} className="text-[15px] font-semibold text-ac-fg">
              Skills
            </h3>
            <p className="text-[13px] text-ac-muted">Self-declared and endorsed by the reporting manager.</p>
          </div>
          {v.canEdit && (
            <button type="button" className={buttonClass} onClick={() => setDialog({ kind: "skill", skill: null })}>
              <Plus aria-hidden="true" className="size-4" />
              Add skill
            </button>
          )}
        </div>
        {v.skills.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-ac-muted">No skills listed yet.</p>
        ) : (
          <ul className="divide-y divide-ac-border">
            {v.skills.map((k) => (
              <li key={k.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-ac-fg [overflow-wrap:anywhere]">
                    {k.name} · {proficiencyLabel(k.proficiency)}
                  </p>
                  <p className="mt-0.5 text-[12px] text-ac-muted">
                    {[categoryLabel(k.category), k.years != null ? `${k.years} ${k.years === 1 ? "year" : "years"}` : null, k.endorsedBy ? `Endorsed by ${k.endorsedBy}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {v.canEndorse &&
                    (k.endorsedBy ? (
                      <button
                        type="button"
                        className={smallButton}
                        aria-label={`Withdraw endorsement of ${k.name}`}
                        onClick={() => void act(() => endorseSkill(api, employeeId, k.id, false), "Endorsement withdrawn", `Endorsement of ${k.name} withdrawn.`, "This skill has no endorsement to withdraw.")}
                      >
                        Withdraw endorsement
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={smallButton}
                        aria-label={`Endorse ${k.name}`}
                        onClick={() => void act(() => endorseSkill(api, employeeId, k.id, true), "Skill endorsed", `${k.name} endorsed.`, "You have already endorsed this skill.")}
                      >
                        <BadgeCheck aria-hidden="true" className="size-3.5" />
                        Endorse
                      </button>
                    ))}
                  {v.canEdit && (
                    <>
                      <button type="button" className={smallButton} aria-label={`Change ${k.name}`} onClick={() => setDialog({ kind: "skill", skill: k })}>
                        Change
                      </button>
                      <button
                        type="button"
                        className={smallButton}
                        aria-label={`Remove ${k.name}`}
                        onClick={() => void act(() => removeSkill(api, scope, k), "Skill removed", `${k.name} removed.`, "")}
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby={`certs-h-${key}`} className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ac-border px-5 py-4">
          <div className="min-w-0">
            <h3 id={`certs-h-${key}`} className="text-[15px] font-semibold text-ac-fg">
              Certifications
            </h3>
            <p className="text-[13px] text-ac-muted">Expiry reminders are sent {v.reminderDays} days ahead.</p>
          </div>
          {v.canEdit && (
            <button type="button" className={buttonClass} onClick={() => setDialog({ kind: "cert", cert: null })}>
              <Plus aria-hidden="true" className="size-4" />
              Add certification
            </button>
          )}
        </div>
        {v.certifications.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-ac-muted">No certifications listed yet.</p>
        ) : (
          <ul className="divide-y divide-ac-border">
            {v.certifications.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-ac-fg [overflow-wrap:anywhere]">
                    {c.name}
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS_TONE[c.status])}>{STATUS_LABEL[c.status] ?? c.status}</span>
                  </p>
                  <p className="mt-0.5 text-[12px] text-ac-muted [overflow-wrap:anywhere]">
                    {[
                      c.issuer,
                      `Issued ${formatDate(c.issuedOn)}`,
                      c.expiresOn ? `expires ${formatDate(c.expiresOn)}` : "does not expire",
                      c.credentialId ? `Credential ${c.credentialId}` : null,
                      c.documentId ? "Certificate attached" : null,
                      c.verifiedBy ? `Verified by ${c.verifiedBy}` : "Not verified yet",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {v.canVerify && !c.verifiedBy && (
                    <button
                      type="button"
                      className={smallButton}
                      aria-label={`Verify ${c.name}`}
                      onClick={() => void act(() => verifyCertification(api, employeeId, c.id), "Certification verified", `${c.name} verified.`, "This certification is already verified.")}
                    >
                      Verify
                    </button>
                  )}
                  {v.canEdit && (
                    <>
                      <button type="button" className={smallButton} aria-label={`Change ${c.name}`} onClick={() => setDialog({ kind: "cert", cert: c })}>
                        Change
                      </button>
                      <button
                        type="button"
                        className={smallButton}
                        aria-label={`Remove ${c.name}`}
                        onClick={() => void act(() => removeCertification(api, scope, c), "Certification removed", `${c.name} removed.`, "")}
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {dialog?.kind === "skill" && (
        <SkillDialog api={api} scope={scope} skill={dialog.skill} onClose={() => setDialog(null)} onSaved={(next, name) => done(dialog.skill ? "Skill saved" : "Skill added", dialog.skill ? `${name} saved.` : `${name} added.`, next)} />
      )}
      {dialog?.kind === "cert" && (
        <CertDialog api={api} scope={scope} cert={dialog.cert} onClose={() => setDialog(null)} onSaved={(next, name) => done(dialog.cert ? "Certification saved" : "Certification added", dialog.cert ? `${name} saved.` : `${name} added.`, next)} />
      )}
    </div>
  );
}

function SkillDialog({
  api,
  scope,
  skill,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  scope: SkillsScope;
  skill: Skill | null;
  onClose: () => void;
  onSaved: (next: SkillsView, name: string) => void;
}) {
  const [name, setName] = useState(skill?.name ?? "");
  const [category, setCategory] = useState(skill?.category ?? "languages_frameworks");
  const [proficiency, setProficiency] = useState(String(skill?.proficiency ?? 2));
  const [years, setYears] = useState(skill?.years != null ? String(skill.years) : "");
  const [errors, setErrors] = useState<{ name?: string; years?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    if (!name.trim()) e.name = "Enter the skill.";
    if (years.trim() && (!/^\d{1,2}$/.test(years.trim()) || Number(years) > 60)) e.years = "Enter the years of experience, from 0 to 60.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const body = { name: name.trim(), category, proficiency: Number(proficiency), years: years.trim() ? Number(years) : null };
    const r = skill ? await updateSkill(api, scope, skill, body) : await addSkill(api, scope, body);
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data, body.name);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict" && r.code === "skill_exists") return setErrors({ name: "This skill is already listed." });
    if (r.kind === "stale") return setProblem("This skill changed meanwhile. Close and open it again.");
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={skill ? `Change ${skill.name}` : "Add a skill"}
      description={skill ? "A new name, category or proficiency clears the manager's endorsement." : "The reporting manager can endorse it."}
      submitLabel={skill ? "Save skill" : "Add skill"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Skill" value={name} error={errors.name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <SelectField label="Category" value={category} onChange={(e) => setCategory(e.target.value)} options={CATEGORIES} />
      <SelectField label="Proficiency" value={proficiency} onChange={(e) => setProficiency(e.target.value)} options={PROFICIENCY.map((p, i) => ({ value: String(i + 1), label: p }))} />
      <TextField label="Years of experience (optional)" inputMode="numeric" value={years} error={errors.years} onChange={(e) => setYears(e.target.value)} />
    </FormDialog>
  );
}

function CertDialog({
  api,
  scope,
  cert,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  scope: SkillsScope;
  cert: Certification | null;
  onClose: () => void;
  onSaved: (next: SkillsView, name: string) => void;
}) {
  const [name, setName] = useState(cert?.name ?? "");
  const [issuer, setIssuer] = useState(cert?.issuer ?? "");
  const [issuedOn, setIssuedOn] = useState(cert?.issuedOn ?? "");
  const [expiresOn, setExpiresOn] = useState(cert?.expiresOn ?? "");
  const [credentialId, setCredentialId] = useState(cert?.credentialId ?? "");
  const [documentId, setDocumentId] = useState(cert?.documentId ?? "");
  const [docs, setDocs] = useState<{ value: string; label: string }[]>([]);
  const [errors, setErrors] = useState<{ name?: string; issuer?: string; issuedOn?: string; expiresOn?: string; documentId?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void listDocuments(api, scope.kind === "me" ? { kind: "me" } : { kind: "employee", employeeId: scope.employeeId }).then((r) => {
      if (live && r.kind === "ok") setDocs(r.data.filter((d) => d.status !== "rejected").map((d) => ({ value: d.id, label: d.file.originalName })));
    });
    return () => {
      live = false;
    };
  }, [api, scope]);

  async function submit() {
    const e: typeof errors = {};
    if (!name.trim()) e.name = "Enter the certification.";
    if (!issuer.trim()) e.issuer = "Enter who issued it.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(issuedOn)) e.issuedOn = "Choose the issue date.";
    else if (expiresOn && expiresOn < issuedOn) e.expiresOn = "The expiry date is on or after the issue date.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const body = {
      name: name.trim(),
      issuer: issuer.trim(),
      issuedOn,
      expiresOn: expiresOn || null,
      credentialId: credentialId.trim() || null,
      documentId: documentId || null,
    };
    const r = cert ? await updateCertification(api, scope, cert, body) : await addCertification(api, scope, body);
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data, body.name);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const f = r.fields;
      if (f.issuedOn) return setErrors({ issuedOn: "Enter an issue date on or before today." });
      if (f.expiresOn) return setErrors({ expiresOn: "The expiry date is on or after the issue date." });
      if (f.documentId) return setErrors({ documentId: "Choose one of the person's own documents." });
    }
    if (r.kind === "stale") return setProblem("This certification changed meanwhile. Close and open it again.");
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={cert ? `Change ${cert.name}` : "Add a certification"}
      description="Attach the certificate from Documents so HR can verify it. Any change clears HR's verification."
      submitLabel={cert ? "Save certification" : "Add certification"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Certification" value={name} error={errors.name} maxLength={150} onChange={(e) => setName(e.target.value)} />
      <TextField label="Issued by" value={issuer} error={errors.issuer} maxLength={150} onChange={(e) => setIssuer(e.target.value)} />
      <TextField label="Issue date" type="date" value={issuedOn} error={errors.issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
      <TextField
        label="Expiry date (optional)"
        type="date"
        value={expiresOn}
        error={errors.expiresOn}
        hint="Leave it empty if it doesn't expire."
        onChange={(e) => setExpiresOn(e.target.value)}
      />
      <TextField label="Credential ID (optional)" value={credentialId} maxLength={100} onChange={(e) => setCredentialId(e.target.value)} />
      <SelectField
        label="Certificate (optional)"
        value={documentId}
        error={errors.documentId}
        hint="One of the documents already in Documents."
        onChange={(e) => setDocumentId(e.target.value)}
        options={[{ value: "", label: "No certificate attached" }, ...docs]}
      />
    </FormDialog>
  );
}
