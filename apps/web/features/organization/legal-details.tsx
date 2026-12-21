"use client";
// Admin › Settings › Organisation (IMP-175 on the IMP-174 API; owner decision 2026-12-16 item 28,
// BR-ORG-002; Settings.dc.html "Company profile" › "Legal details"): the company's legal details that
// payslips, letters and statutory outputs print, "Not set" until entered. The org admin (all-branch
// organisation settings manager) edits them; viewers and a lock see them read-only. Each save is a new
// version from today; payslips of runs approved earlier keep theirs. Formats are checked, not verified,
// and no compliance is claimed.
import { useEffect, useId, useMemo, useState } from "react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { CircleAlert, Lock } from "lucide-react";
import { Busy, ErrorState, LoadingRows, buttonClass, cardClass, inputClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { dayLabel, lockLine } from "@/features/policy-settings/policy-settings-logic";
import { LetterheadImages } from "./letterhead-images";
import {
  BRANCH_KEYS,
  LEGAL_FIELDS,
  LEGAL_GROUPS,
  asText,
  branchField,
  branchesAsText,
  branchesToBody,
  fieldError,
  getLegalDetails,
  saveLegalDetails,
  toBody,
  type BranchText,
  type LegalDetails,
  type LegalField,
  type LegalKey,
} from "./legal-details-client";

type Text = Record<LegalKey, string>;

function Field({ f, value, error, readOnly, disabled, onChange }: { f: LegalField; value: string; error?: string; readOnly: boolean; disabled: boolean; onChange: (v: string) => void }) {
  const id = useId();
  const hint = f.hint ?? (f.example ? `Like ${f.example}.` : undefined);
  const describedBy = [hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined;
  const common = {
    id,
    value,
    readOnly,
    disabled,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
  };
  return (
    <div className={cn("grid min-w-0 gap-1.5", f.kind === "address" && "md:col-span-2")}>
      <label htmlFor={id} className="text-[13px] text-ac-fg">
        {f.label}
      </label>
      {f.kind === "address" ? (
        <textarea {...common} rows={3} maxLength={1000} className={cn(inputClass, "h-auto min-h-20 resize-y py-2")} />
      ) : (
        <input
          {...common}
          type="text"
          maxLength={f.kind === "text" ? f.max : 40}
          autoCapitalize={f.kind === "identifier" || f.kind === "registration" ? "characters" : undefined}
          spellCheck={f.kind === "identifier" || f.kind === "registration" ? false : undefined}
          className={cn(inputClass, (f.kind === "identifier" || f.kind === "registration") && "font-mono tabular-nums")}
        />
      )}
      {hint && (
        <p id={`${id}-h`} className="text-[12px] text-ac-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-e`} className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </div>
  );
}

/** The legal details form: groups of fields, the version and source, the lock. */
export function LegalDetailsForm({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => getLegalDetails(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [draft, setDraft] = useState<Text | null>(null);
  // Z-28b (D-28 (4)): each branch's own PT, LWF and Shops Act numbers; errors keyed "index:field".
  const [branchDraft, setBranchDraft] = useState<BranchText[] | null>(null);
  const [branchErrors, setBranchErrors] = useState<Record<string, string | undefined>>({});
  const [errors, setErrors] = useState<Partial<Record<LegalKey, string>>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const saved = state.kind === "ok" ? state.data : null;
  const text = useMemo(() => draft ?? (saved ? asText(saved) : null), [draft, saved]);
  const branchText = useMemo(() => branchDraft ?? (saved ? branchesAsText(saved) : []), [branchDraft, saved]);
  const dirty =
    !!(draft && saved && LEGAL_FIELDS.some((f) => draft[f.key] !== (saved[f.key] ?? ""))) ||
    !!(branchDraft && saved && JSON.stringify(branchDraft) !== JSON.stringify(branchesAsText(saved)));

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (state.kind === "loading") return <LoadingRows rows={6} label="Loading the legal details" />;
  if (state.kind !== "ok" || !text) return <ErrorState message={failMessage(state.kind === "ok" ? { kind: "error" } : state)} onRetry={reload} />;
  const d: LegalDetails = state.data;
  const etag = state.etag ?? d.version;
  const setting = area.kind === "ok" ? area.data.data.find((x) => x.area === "legal_details") : undefined;
  const locked = !!setting?.lock;
  const editable = d.canChange && !locked;

  async function save() {
    if (!text) return;
    setMessage(null);
    setProblem(null);
    const found: Partial<Record<LegalKey, string>> = {};
    for (const f of LEGAL_FIELDS) {
      const e = fieldError(f, text[f.key], d.formats);
      if (e) found[f.key] = e;
    }
    setErrors(found);
    const foundBranch: Record<string, string> = {};
    branchText.forEach((row, i) => {
      for (const k of BRANCH_KEYS) {
        const e = fieldError(branchField(k, row.label), row[k], d.formats);
        if (e) foundBranch[`${i}:${k}`] = e;
      }
    });
    setBranchErrors(foundBranch);
    const count = Object.keys(found).length + Object.keys(foundBranch).length;
    if (count) return setProblem(`${count} ${count === 1 ? "field needs" : "fields need"} attention. Fix the highlighted fields, then save.`);
    setBusy(true);
    const body = branchText.length ? { ...toBody(text), branchRegistrations: branchesToBody(branchText) } : toBody(text);
    const r = await saveLegalDetails(api, body, etag);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      setBranchDraft(null);
      setMessage(
        r.data.detailsVersion === d.detailsVersion
          ? "Nothing changed."
          : `Saved as version ${r.data.detailsVersion}, from ${r.data.effectiveFrom ? dayLabel(r.data.effectiveFrom) : "today"}. Payslips of runs approved earlier keep the details they were issued with.`,
      );
      return reload();
    }
    if (r.kind === "invalid") {
      const byField: Partial<Record<LegalKey, string>> = {};
      for (const f of LEGAL_FIELDS) if (r.fields[f.key]) byField[f.key] = fieldError(f, text[f.key], d.formats) ?? f.message;
      // Z-28a (D-28 (3)): the GSTIN must carry the company's PAN.
      if (r.fields.gstin === "pan_mismatch") byField.gstin = "The GSTIN's 3rd to 12th characters are the company's PAN; check both.";
      setErrors(byField);
      const byBranch: Record<string, string> = {};
      branchText.forEach((row, i) => {
        for (const k of BRANCH_KEYS) {
          const f = branchField(k, row.label);
          if (r.fields[`branchRegistrations/${i}/${k}`]) byBranch[`${i}:${k}`] = fieldError(f, row[k], d.formats) ?? f.message;
        }
      });
      setBranchErrors(byBranch);
      if (r.fields.branchRegistrations === "unknown_branch") {
        setBranchDraft(null);
        reload();
        return setProblem("A branch is no longer the company's. The list is reloaded; check the numbers, then save.");
      }
      return setProblem("A field is not in its format. Fix the highlighted fields, then save.");
    }
    setProblem(r.kind === "conflict" && r.code === "setting_locked" ? "An org admin has locked the legal details." : failMessage(r));
    if (r.kind === "stale" || r.kind === "conflict") {
      setDraft(null);
      setBranchDraft(null);
      reload();
    }
  }

  return (
    <section aria-labelledby="legal-h" className={cn(cardClass, "grid min-w-0 gap-5 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id="legal-h" className="text-[15px] font-semibold text-ac-fg">
          Company legal details
        </h2>
        <p className="text-[13px] text-ac-fg-2">Shown on payslips, letters and statutory outputs. A field left empty prints as &ldquo;Not set&rdquo;.</p>
        <p className="text-[12px] text-ac-muted">
          Source: {d.source}. Version {d.detailsVersion} is in force{d.effectiveFrom ? ` from ${dayLabel(d.effectiveFrom)}` : " from the start"}. Formats are checked; the values are not
          verified with any department.
        </p>
      </div>
      {locked && setting?.lock && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy settings.
        </p>
      )}
      {!d.canChange && !locked && <p className="text-[13px] text-ac-muted">Only an organisation administrator for all branches changes these.</p>}
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}
      <form
        noValidate
        className="grid gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && editable) void save();
        }}
      >
        {LEGAL_GROUPS.map((g) => (
          <fieldset key={g.title} className="grid min-w-0 gap-3">
            <legend className="mb-2 grid gap-0.5">
              <span className="text-[13px] font-semibold text-ac-fg">{g.title}</span>
              <span className="text-[12px] text-ac-muted">{g.description}</span>
            </legend>
            <div className="grid min-w-0 gap-4 md:grid-cols-2">
              {g.fields.map((f) => (
                <Field
                  key={f.key}
                  f={f}
                  value={text[f.key]}
                  error={errors[f.key]}
                  readOnly={!editable}
                  disabled={busy}
                  onChange={(v) => {
                    setDraft({ ...text, [f.key]: v });
                    if (errors[f.key]) setErrors({ ...errors, [f.key]: undefined });
                  }}
                />
              ))}
            </div>
          </fieldset>
        ))}
        {branchText.length > 0 && (
          <fieldset className="grid min-w-0 gap-3">
            <legend className="mb-2 grid gap-0.5">
              <span className="text-[13px] font-semibold text-ac-fg">Registrations by branch</span>
              <span className="text-[12px] text-ac-muted">
                A branch&rsquo;s number replaces the company&rsquo;s on its employees&rsquo; payslips, settlement statements and letters, and on its PT register. Leave it empty to use the
                company&rsquo;s.
              </span>
            </legend>
            {branchText.map((row, i) => (
              <div key={row.branchId} className="grid min-w-0 gap-3 border-t border-ac-border pt-3 first:border-t-0 first:pt-0">
                <p className="text-[13px] font-medium text-ac-fg">{row.label}</p>
                <div className="grid min-w-0 gap-4 md:grid-cols-3">
                  {BRANCH_KEYS.map((k) => (
                    <Field
                      key={k}
                      f={branchField(k, row.label)}
                      value={row[k]}
                      error={branchErrors[`${i}:${k}`]}
                      readOnly={!editable}
                      disabled={busy}
                      onChange={(v) => {
                        setBranchDraft(branchText.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
                        if (branchErrors[`${i}:${k}`]) setBranchErrors({ ...branchErrors, [`${i}:${k}`]: undefined });
                      }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
        )}
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…">
                Save legal details
              </Busy>
            </button>
            {dirty && (
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                onClick={() => {
                  setDraft(null);
                  setErrors({});
                }}
              >
                Undo changes
              </button>
            )}
          </div>
        )}
      </form>
      {/* Z-27e (D-14 (4)): saved on their own, as each image is chosen. */}
      <LetterheadImages api={api} details={d} etag={etag} editable={editable} onSaved={reload} />
    </section>
  );
}

export function LegalDetailsScreen({ csrfToken }: { csrfToken: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <LegalDetailsForm api={api} />;
}
