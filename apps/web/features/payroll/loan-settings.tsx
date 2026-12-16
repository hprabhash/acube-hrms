"use client";
// Payroll › Settings › Loans and advances (IMP-165; IMP-164 API; owner decision 2026-12-16 item 12,
// BR-LOAN-001): which products employees may request and their values. Salary advances are on
// (up to one month's net pay, interest-free, 2 to 6 months); personal loans are off and can be
// turned on later, with IMP-108's values kept. A payroll setting (payroll.settings.manage),
// versioned, audited and lockable by an org admin in Admin › Policy settings; a change applies to
// requests made after it, and loans already requested keep their terms.
import { useMemo, useState } from "react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { CircleAlert, Lock } from "lucide-react";
import {
  Busy,
  ErrorState,
  LoadingRows,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { lockLine } from "@/features/policy-settings/policy-settings-logic";
import {
  FIELD_OF,
  draftOf,
  getLoanSettings,
  loanSettingsErrors,
  putOf,
  saveLoanSettings,
  type LoanSettingsDraft,
} from "./loan-settings-client";

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-[13px] text-ac-fg">
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-ac-primary"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {label}
        <span className="block text-[12px] text-ac-muted">{hint}</span>
      </span>
    </label>
  );
}

export function LoanSettingsForm({
  api,
  canManage,
}: {
  api: ApiClient;
  canManage: boolean;
}) {
  const [state, reload] = useLoad(() => getLoanSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [draft, setDraft] = useState<LoanSettingsDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the loan settings" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const etag = state.etag ?? s.version;
  const setting =
    area.kind === "ok"
      ? area.data.data.find((a) => a.area === "loans")
      : undefined;
  const locked = !!setting?.lock;
  const editable = canManage && !locked;
  const off = !editable || busy;
  const d = draft ?? draftOf(s);
  const set = (p: Partial<LoanSettingsDraft>) => setDraft({ ...d, ...p });

  async function save() {
    setMessage(null);
    setProblem(null);
    const e = loanSettingsErrors(d);
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setBusy(true);
    const r = await saveLoanSettings(api, putOf(d), etag);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      setErrors({});
      setMessage(
        "Loan settings saved. They apply to requests made from now on; loans already requested keep their terms.",
      );
      return reload();
    }
    if (r.kind === "invalid") {
      const fe: Record<string, string> = {};
      for (const f of Object.keys(r.fields))
        fe[FIELD_OF[f] ?? f] = "Check this value.";
      setErrors(fe);
    }
    setProblem(
      r.kind === "conflict" && r.code === "setting_locked"
        ? "An org admin has locked these settings."
        : failMessage(r),
    );
    if (r.kind === "stale" || r.kind === "conflict") {
      setDraft(null);
      reload();
    }
  }

  const field = (
    key: keyof LoanSettingsDraft,
    label: string,
    hint: string,
    disabled: boolean,
    inputMode: "numeric" | "decimal" = "numeric",
  ) => (
    <TextField
      label={label}
      hint={hint}
      inputMode={inputMode}
      value={d[key] as string}
      disabled={disabled}
      error={errors[key]}
      onChange={(e) => set({ [key]: e.target.value })}
    />
  );
  const loansOff = off || !d.personalLoansEnabled;
  const advancesOff = off || !d.advancesEnabled;

  return (
    <section
      aria-labelledby="loan-settings-h"
      className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}
    >
      <div className="grid gap-1">
        <h2
          id="loan-settings-h"
          className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg"
        >
          Loans and advances
          <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">
            Provisional
          </span>
        </h2>
        <p className="text-[12px] text-ac-muted">Source: {s.source}.</p>
        <p className="text-[12px] text-ac-muted">
          What employees can ask for on Loans &amp; gratuity. Payroll approves
          each request, and it is recovered from salary in equal monthly
          instalments. Changes apply to requests made from now on; loans already
          requested keep their terms.
        </p>
      </div>
      {locked && setting?.lock && (
        <p
          role="note"
          className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg"
        >
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy
          settings.
        </p>
      )}
      {message && (
        <p
          role="status"
          className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          {message}
        </p>
      )}
      {problem && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          <CircleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-ac-error"
          />
          {problem}
        </p>
      )}
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void save();
        }}
      >
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">
            Salary advances
          </legend>
          <Toggle
            label="Offer salary advances"
            hint="Interest-free, up to a share of the employee's latest paid net pay."
            checked={d.advancesEnabled}
            disabled={off}
            onChange={(v) => set({ advancesEnabled: v })}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            {field("advanceNetPercent", "Limit (% of a month's net pay)", "100 is one month's net pay.", advancesOff)}
            {field("advanceMinMonths", "Shortest recovery (months)", "1 to 60.", advancesOff)}
            {field("advanceMaxMonths", "Longest recovery (months)", "1 to 60.", advancesOff)}
          </div>
        </fieldset>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">
            Personal loans
          </legend>
          <Toggle
            label="Offer personal loans"
            hint="Off by default. Switching it never changes loans already requested; a pending request can still be decided."
            checked={d.personalLoansEnabled}
            disabled={off}
            onChange={(v) => set({ personalLoansEnabled: v })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {field("loanLimit", "Largest loan (₹)", "Whole rupees.", loansOff)}
            {field("loanMinServiceYears", "Years of service needed", "0 to 40.", loansOff)}
            {field("loanMinMonths", "Shortest recovery (months)", "1 to 60.", loansOff)}
            {field("loanMaxMonths", "Longest recovery (months)", "1 to 60.", loansOff)}
            {field("interestFreeUpTo", "Interest-free up to (₹)", "Larger loans pay interest on the whole amount.", loansOff)}
            {field("annualRatePercent", "Interest (% a year)", "Above the interest-free amount, like 6.", loansOff, "decimal")}
          </div>
        </fieldset>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">
            Repayment guide
          </legend>
          <div className="sm:max-w-xs">
            {field("shareGuidelinePct", "Flag instalments above (% of net pay)", "Shown as a warning on the plan, never refused.", off)}
          </div>
        </fieldset>
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…">
                Save
              </Busy>
            </button>
            {draft && (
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
    </section>
  );
}

export function LoanSettingsScreen({
  csrfToken,
  canManage,
}: {
  csrfToken: string;
  canManage: boolean;
}) {
  const api = useMemo(
    () => createApiClient({ getCsrfToken: () => csrfToken }),
    [csrfToken],
  );
  return <LoanSettingsForm api={api} canManage={canManage} />;
}
