"use client";
// Settings › Data retention (IMP-186; owner decision 2026-12-16 F7, amending item 18; BR-DATA-001;
// Settings.dc.html "Security › Data" for the look). Every category is kept indefinitely until an org
// admin gives it a period; each shows what it covers, its legal basis note and its source. Statutory
// records are listed with no erase option, and the Aadhaar rule as fixed. Area retention of IMP-152:
// versioned, audited, lockable. Provisional: the legal adviser confirms; no compliance is claimed.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Lock, ShieldCheck, Check, Save } from "lucide-react";
import { Busy, ErrorState, FormDialog, LoadingRows, TextField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { lockLine } from "@/features/policy-settings/policy-settings-logic";
import {
  CONFLICTS,
  DOCUMENT_LABELS,
  PERIOD_FIELDS,
  confirmTerms,
  saveErasureDocuments,
  saveTerms,
  type ErasableDocumentType,
  type RetentionTerms,
  fieldOf,
  getRetention,
  monthsError,
  periodLabel,
  runCounts,
  saveRetention,
  type RetentionCategory,
  type RetentionPeriods,
  type RetentionSettings,
} from "./privacy-client";
import { plainSource } from "@/lib/plain-source";

type Row = { on: boolean; months: string };

const refusal = (r: Fail) => (r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : failMessage(r));

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">{children}</p>;
}

/** What the page needs to edit a category's terms (Z-42; D-19). */
type TermsEdit = { api: ApiClient; terms: RetentionTerms; onSaved: () => void };

const LOCKED_LINE = "Locked by the legal adviser: only they may change these terms.";

function CategoryText({ c, edit }: { c: RetentionCategory; edit?: TermsEdit }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="grid gap-1 text-[13px]">
      <p className="text-ac-fg">{c.covers}</p>
      {c.countsFrom && <p className="text-[12px] text-ac-muted">Counts from: {c.countsFrom}.</p>}
      <p className="text-[12px] text-ac-muted">Legal basis: {plainSource(c.legalBasis)}</p>
      {c.recommendedMonths != null && (
        <p className="text-[12px] text-ac-muted">Suggested period: {periodLabel(c.recommendedMonths).toLowerCase()} (a suggestion only; it never applies by itself).</p>
      )}
      <p className="text-[12px] text-ac-muted">Source: {plainSource(c.source)}{c.customised ? "; the company's own terms" : ""}.</p>
      {edit?.terms.canEdit && (
        <div>
          <button type="button" className={cn(buttonClass, "mt-1")} aria-label={`Edit terms: ${c.title}`} onClick={() => setOpen(true)}>
            Edit terms
          </button>
          {open && (
            // The dialog renders in a portal, but React still passes its submit up this tree to the
            // periods form around it: stop it here.
            <div onSubmit={(e) => e.stopPropagation()}>
              <EditTermsDialog c={c} edit={edit} onClose={() => setOpen(false)} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EditTermsDialog({ c, edit, onClose }: { c: RetentionCategory; edit: TermsEdit; onClose: () => void }) {
  const setting = c.kind === "setting";
  const [covers, setCovers] = useState(c.covers);
  const [basis, setBasis] = useState(c.legalBasis);
  const [countsFrom, setCountsFrom] = useState(c.countsFrom ?? "");
  const [months, setMonths] = useState(c.recommendedMonths != null ? String(c.recommendedMonths) : "");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit() {
    const e: Record<string, string | undefined> = {
      covers: covers.trim() ? (covers.trim().length > 500 ? "Keep it to 500 characters." : undefined) : "Say what the category covers.",
      basis: basis.trim() ? (basis.trim().length > 600 ? "Keep it to 600 characters." : undefined) : "Write the legal basis.",
      countsFrom: setting && !countsFrom.trim() ? "Say the date a period counts from." : undefined,
      months: setting && months.trim() ? monthsError(months) : undefined,
    };
    setErrors(e);
    setProblem(null);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    const r = await saveTerms(edit.api, c.key, {
      covers: covers.trim(),
      legalBasis: basis.trim(),
      ...(setting ? { countsFrom: countsFrom.trim(), recommendedMonths: months.trim() ? Number(months) : null } : {}),
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      onClose();
      return edit.onSaved();
    }
    setProblem(refusal(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Edit terms: ${c.title}`}
      description="The texts the legal adviser confirms. The period itself stays the company's setting."
      submitLabel="Save terms"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="What it covers" value={covers} error={errors.covers} onChange={(e) => setCovers(e.target.value)} />
      <TextField label="Legal basis" value={basis} error={errors.basis} onChange={(e) => setBasis(e.target.value)} />
      {setting && (
        <>
          <TextField label="Counts from" value={countsFrom} error={errors.countsFrom} onChange={(e) => setCountsFrom(e.target.value)} />
          <TextField
            label="Suggested period (months)"
            inputMode="numeric"
            value={months}
            error={errors.months}
            hint="Optional; shown as a suggestion only."
            onChange={(e) => setMonths(e.target.value)}
          />
        </>
      )}
    </FormDialog>
  );
}

/** The legal adviser's confirmation of the terms (Z-42; D-19). */
function TermsStatus({ edit }: { edit: TermsEdit }) {
  const t = edit.terms;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function confirm() {
    setBusy(true);
    setProblem(null);
    const r = await confirmTerms(edit.api, t.termsSha);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return edit.onSaved();
    setProblem(refusal(r));
  }
  return (
    <div className="grid gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
      {t.confirmedBy ? (
        <p className="flex items-start gap-2">
          <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          Confirmed by {t.confirmedBy} on {t.confirmedAt ? new Date(t.confirmedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"}.
        </p>
      ) : (
        <p>Owner-approved; awaiting legal adviser confirmation</p>
      )}
      {t.confirmedBy && !t.canConfirm && <p className="text-[12px] text-ac-muted">{LOCKED_LINE}</p>}
      {problem && (
        <p role="alert" className="text-ac-error">
          {problem}
        </p>
      )}
      {t.canConfirm && !t.confirmedBy && (
        <div>
          <button type="button" className={primaryClass} disabled={busy} onClick={() => void confirm()}>
            <Busy icon={Check} busy={busy} label="Confirming…">
              Confirm and lock the terms
            </Busy>
          </button>
        </div>
      )}
    </div>
  );
}

/** The document types an erasure removes (Z-42; D-19); never the Aadhaar card. */
function ErasureDocuments({ edit }: { edit: TermsEdit }) {
  const t = edit.terms;
  const [chosen, setChosen] = useState<ErasableDocumentType[]>([...t.erasureDocumentTypes]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setProblem(null);
    const ordered = t.erasableDocumentTypes.filter((d) => chosen.includes(d));
    const r = await saveErasureDocuments(edit.api, ordered);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return edit.onSaved();
    setProblem(refusal(r));
  }
  return (
    <section aria-labelledby="erasure-docs-h" className={cn(cardClass, "grid gap-3 px-5 py-4")}>
      <h2 id="erasure-docs-h" className="text-[15px] font-semibold text-ac-fg">
        Documents an erasure removes
      </h2>
      <p className="text-[13px] text-ac-muted">
        The uploads an approved erasure and the former employees&apos; documents period remove. The Aadhaar card follows its own rule.
      </p>
      <fieldset className="grid gap-2 sm:grid-cols-2" disabled={!t.canEdit || busy}>
        <legend className="sr-only">Documents an erasure removes</legend>
        {t.erasableDocumentTypes.map((d) => (
          <label key={d} className="flex items-center gap-2 text-[13px] text-ac-fg">
            <input
              type="checkbox"
              className="size-4 accent-ac-primary"
              checked={chosen.includes(d)}
              onChange={(e) => setChosen(e.target.checked ? [...chosen, d] : chosen.filter((x) => x !== d))}
            />
            {DOCUMENT_LABELS[d]}
          </label>
        ))}
      </fieldset>
      {t.canEdit ? (
        <div>
          {problem && (
            <p role="alert" className="text-[13px] text-ac-error">
              {problem}
            </p>
          )}
          <button type="button" className={primaryClass} disabled={busy} onClick={() => void save()}>
            <Busy icon={Save} busy={busy} label="Saving…">
              Save the document list
            </Busy>
          </button>
        </div>
      ) : (
        t.confirmedBy && <p className="text-[12px] text-ac-muted">{LOCKED_LINE}</p>
      )}
    </section>
  );
}

function PeriodsForm({
  api,
  s,
  etag,
  readOnly,
  onSaved,
  edit,
}: {
  api: ApiClient;
  s: RetentionSettings;
  etag: string;
  readOnly: boolean;
  onSaved: () => void;
  edit: TermsEdit;
}) {
  const settings = s.categories.filter((c) => c.kind === "setting");
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(settings.map((c) => [c.key, { on: c.months != null, months: c.months != null ? String(c.months) : "" }])),
  );
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const off = busy || readOnly;

  async function submit() {
    const e: Record<string, string | undefined> = {};
    for (const c of settings) if (rows[c.key]!.on) e[c.key] = monthsError(rows[c.key]!.months);
    setErrors(e);
    setProblem(null);
    if (Object.values(e).some(Boolean)) return;
    const body = Object.fromEntries(
      PERIOD_FIELDS.map(({ key, field }) => [field, rows[key]?.on ? Number(rows[key]!.months) : null]),
    ) as RetentionPeriods;
    setBusy(true);
    const r = await saveRetention(api, body, etag);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved();
    if (r.kind === "invalid") {
      const fe: Record<string, string> = {};
      for (const { key, field } of PERIOD_FIELDS) if (r.fields[field]) fe[key] = "Choose 1 to 1200 months.";
      return setErrors(fe);
    }
    setProblem(r.kind === "stale" ? "Someone else changed the settings. Reload the page to see them." : refusal(r));
  }

  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <ul className="grid gap-3">
        {settings.map((c) => {
          const row = rows[c.key]!;
          const field = fieldOf(c.key) ?? c.key;
          return (
            <li key={c.key} className="grid gap-3 rounded-lg border border-ac-border px-4 py-3 md:grid-cols-[minmax(0,1fr)_16rem]">
              <div className="grid gap-1">
                <h3 className="text-[14px] font-semibold text-ac-fg">{c.title}</h3>
                <CategoryText c={c} edit={edit} />
              </div>
              <fieldset className="grid content-start gap-2">
                <legend className="sr-only">{c.title}: how long it is kept</legend>
                <label className="flex items-start gap-2 text-[13px] text-ac-fg">
                  <input
                    type="checkbox"
                    name={`${field}-on`}
                    className="mt-0.5 size-4 shrink-0 accent-ac-primary"
                    checked={row.on}
                    disabled={off}
                    onChange={(e) => setRows({ ...rows, [c.key]: { ...row, on: e.target.checked } })}
                  />
                  Delete after a period
                </label>
                {row.on ? (
                  <TextField
                    label={`${c.title}: months kept`}
                    inputMode="numeric"
                    value={row.months}
                    disabled={off}
                    error={errors[c.key]}
                    hint={
                      c.recommendedMonths != null
                        ? `1 to 1200 months; the terms suggest ${periodLabel(c.recommendedMonths).toLowerCase()}.`
                        : "1 to 1200 months; no period is suggested: the legal adviser confirms it."
                    }
                    onChange={(e) => setRows({ ...rows, [c.key]: { ...row, months: e.target.value } })}
                  />
                ) : (
                  <p className="text-[12px] text-ac-muted">Kept indefinitely.</p>
                )}
              </fieldset>
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <div>
          {problem && (
            <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
              {problem}
            </p>
          )}
          <button type="submit" className={primaryClass} disabled={off}>
            <Busy busy={busy} label="Saving…">
              Save retention periods
            </Busy>
          </button>
        </div>
      )}
    </form>
  );
}

export function RetentionSettingsPage({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => getRetention(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const lock = area.kind === "ok" ? area.data.data.find((x) => x.area === "retention")?.lock : undefined;
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the data retention settings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const kept = s.categories.filter((c) => c.kind === "kept");
  const fixed = s.categories.filter((c) => c.kind === "fixed");
  const titles = Object.fromEntries(s.categories.map((c) => [c.key, c.title]));
  const edit: TermsEdit = { api, terms: s.terms, onSaved: reload };
  return (
    <div className="grid gap-5">
      <section aria-labelledby="retention-h" className={cn(cardClass, "grid gap-4 px-5 py-4")}>
        <h2 id="retention-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
          Data retention
          <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">Provisional</span>
        </h2>
        <Notice>
          Everything is kept indefinitely until you give a category a period. A new period applies only after it has been in force for{" "}
          {s.safetyDelayDays} days, so a mistake can be undone before anything is deleted. These settings are not legal advice: the legal adviser
          confirms each category and period, and nothing here claims compliance with the DPDP Act or any other law.
        </Notice>
        <p className="text-[12px] text-ac-muted">Source: {plainSource(s.source)}.</p>
        <TermsStatus edit={edit} />
        {lock && (
          <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
            <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {lockLine(lock)}. These settings are read-only until an org admin unlocks them in Admin › Policy settings.
          </p>
        )}
        <PeriodsForm
          key={s.version}
          api={api}
          s={s}
          etag={state.etag ?? s.version}
          readOnly={!canManage || !!lock}
          edit={edit}
          onSaved={() => {
            // The outcome is a toast (D-68).
            toasts.success({ title: "Retention periods saved", description: `Saved as a new version. It applies after ${s.safetyDelayDays} days.` });
            reload();
          }}
        />
      </section>

      <section aria-labelledby="kept-h" className={cn(cardClass, "grid gap-3 px-5 py-4")}>
        <h2 id="kept-h" className="flex items-center gap-2 text-[15px] font-semibold text-ac-fg">
          <ShieldCheck aria-hidden="true" className="size-4" />
          Statutory records: no erase option
        </h2>
        <p className="text-[13px] text-ac-muted">These are kept, and an erasure request never removes them.</p>
        <ul className="grid gap-3">
          {kept.map((c) => (
            <li key={c.key} className="grid gap-1 border-t border-ac-border pt-3 first:border-t-0 first:pt-0">
              <h3 className="text-[14px] font-semibold text-ac-fg">{c.title}</h3>
              <CategoryText c={c} edit={edit} />
            </li>
          ))}
        </ul>
      </section>

      <ErasureDocuments key={s.terms.termsSha} edit={edit} />

      {fixed.map((c) => (
        <section key={c.key} aria-labelledby={`fixed-${c.key}`} className={cn(cardClass, "grid gap-2 px-5 py-4")}>
          <h2 id={`fixed-${c.key}`} className="text-[15px] font-semibold text-ac-fg">
            Fixed rule: {c.title}
          </h2>
          <CategoryText c={c} edit={edit} />
        </section>
      ))}

      <section aria-labelledby="runs-h" className={cn(cardClass, "grid gap-3 px-5 py-4")}>
        <h2 id="runs-h" className="text-[15px] font-semibold text-ac-fg">
          Recent runs
        </h2>
        {s.objectsWaiting > 0 && (
          <p className="text-[13px] text-ac-muted">
            {s.objectsWaiting} deleted {s.objectsWaiting === 1 ? "file waits" : "files wait"} for the worker to remove the stored copy
            {s.objectsStuck > 0 ? `; ${s.objectsStuck} need the operator` : ""}.
          </p>
        )}
        {s.runs.length === 0 ? (
          <p className="text-[13px] text-ac-muted">The daily job has not run yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <caption className="sr-only">The latest retention runs</caption>
              <thead className="text-[12px] text-ac-muted">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Day
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Removed
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    State
                  </th>
                </tr>
              </thead>
              <tbody>
                {s.runs.map((r) => (
                  <tr key={r.runOn} className="border-t border-ac-border">
                    <td className="py-2 pr-4 whitespace-nowrap">{r.runOn}</td>
                    <td className="py-2 pr-4">{runCounts(r.counts, titles)}</td>
                    <td className="py-2">{r.complete ? "Complete" : "Continuing"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[12px] text-ac-muted">Periods in force: {s.categories.filter((c) => c.kind === "setting").map((c) => `${c.title} ${periodLabel(c.months).toLowerCase()}`).join("; ")}.</p>
      </section>
    </div>
  );
}
