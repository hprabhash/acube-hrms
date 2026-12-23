"use client";
// Payroll › Settings › Reimbursements (IMP-167; IMP-166 API; owner decision 2026-12-16 item 13,
// BR-CLM-001): the bill threshold above which a claim needs an uploaded bill, whether every claim
// goes to the manager first, and whether tax-free benefit types may be claimed. A payroll setting
// (payroll.settings.manage), versioned, audited and lockable by an org admin in Admin › Policy
// settings, with the claim types; an approved payroll run dates a change forward, and claims
// already submitted keep the values they were submitted under.
import Link from "next/link";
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
import { dayLabel, lockLine } from "@/features/policy-settings/policy-settings-logic";
import { ApplyFrom, applyFromError, datedRefusal } from "@/features/policy-settings/apply-from";
import { todayIn } from "@/features/notifications/notifications-logic";
import {
  claimSettingsErrors,
  draftOf,
  getClaimSettings,
  putOf,
  saveClaimSettings,
  type ClaimSettingsDraft,
} from "./claim-settings-client";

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

export function ClaimSettingsForm({
  api,
  canManage,
  today: todayProp,
}: {
  api: ApiClient;
  canManage: boolean;
  /** The company's today (YYYY-MM-DD); India's by default, as the server's. */
  today?: string;
}) {
  const today = todayProp ?? todayIn("Asia/Kolkata");
  const [from, setFrom] = useState("");
  const [state, reload] = useLoad(() => getClaimSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [draft, setDraft] = useState<ClaimSettingsDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (state.kind === "loading")
    return <LoadingRows rows={3} label="Loading the reimbursement settings" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const etag = state.etag ?? s.version;
  const setting =
    area.kind === "ok"
      ? area.data.data.find((a) => a.area === "claims")
      : undefined;
  const locked = !!setting?.lock;
  const schedulable = !!setting?.schedulable;
  const editable = canManage && !locked;
  const off = !editable || busy;
  const d = draft ?? draftOf(s);
  const set = (p: Partial<ClaimSettingsDraft>) => setDraft({ ...d, ...p });

  async function save() {
    setMessage(null);
    setProblem(null);
    const e = claimSettingsErrors(d);
    const fromError = schedulable ? applyFromError(from, today, setting?.closedThrough) : undefined;
    if (fromError) e.applyFrom = fromError;
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setBusy(true);
    const r = await saveClaimSettings(api, putOf(d), etag, schedulable ? from : "");
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      setErrors({});
      setMessage(
        from && schedulable
          ? `Reimbursement settings saved. They apply from ${dayLabel(from)}; today's values stay until then. Admin › Policy settings lists the change.`
          : `Reimbursement settings saved. They apply to claims submitted from ${dayLabel(r.data.changesApplyFrom)}; claims already submitted keep their terms.`,
      );
      setFrom("");
      return reload();
    }
    const datedWords = from && schedulable ? datedRefusal(r) : null;
    if (datedWords) return setProblem(datedWords);
    if (r.kind === "invalid") {
      const fe: Record<string, string> = {};
      for (const f of Object.keys(r.fields)) fe[f] = "Check this value.";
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

  return (
    <section
      aria-labelledby="claim-settings-h"
      className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}
    >
      <div className="grid gap-1">
        <h2
          id="claim-settings-h"
          className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg"
        >
          Reimbursements
          <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">
            Provisional
          </span>
        </h2>
        <p className="text-[12px] text-ac-muted">Source: {s.source}.</p>
        <p className="text-[12px] text-ac-muted">
          How employees claim expenses on Reimbursements. Verified claims are
          paid with the next salary. Changes apply to claims submitted from{" "}
          {dayLabel(s.changesApplyFrom)}; claims already submitted keep their
          terms. The claim types are on{" "}
          <Link
            href="/payroll/reimbursements"
            className="font-medium text-ac-link underline-offset-2 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
          >
            Payroll › Reimbursements › Policy
          </Link>
          .
        </p>
        <p className="text-[12px] text-ac-muted">
          {s.effectiveFrom
            ? `The values below apply to claims submitted from ${dayLabel(s.effectiveFrom)}.`
            : "The values below apply from the start."}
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
            Bills
          </legend>
          <div className="sm:max-w-xs">
            <TextField
              label="Upload a bill above (₹)"
              hint="At or below it, the employee says they have kept the bill."
              inputMode="decimal"
              value={d.billThreshold}
              disabled={off}
              error={errors.billThreshold}
              onChange={(e) => set({ billThreshold: e.target.value })}
            />
          </div>
        </fieldset>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">
            Approval
          </legend>
          <Toggle
            label="Every claim goes to the manager first, then payroll"
            hint="Off: only the claim types marked for the manager go to them; the rest go straight to payroll."
            checked={d.managerFirst}
            disabled={off}
            onChange={(v) => set({ managerFirst: v })}
          />
        </fieldset>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">
            Tax-free benefits
          </legend>
          <Toggle
            label="Allow tax-free benefit claims"
            hint="Off until your CA sets the benefit types and their limits. While off, employees cannot claim them."
            checked={d.benefitTypesEnabled}
            disabled={off}
            onChange={(v) => set({ benefitTypesEnabled: v })}
          />
        </fieldset>
        {editable && schedulable && (
          <ApplyFrom value={from} onChange={setFrom} today={today} closedThrough={setting?.closedThrough} error={errors.applyFrom} disabled={busy} />
        )}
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

export function ClaimSettingsScreen({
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
  return <ClaimSettingsForm api={api} canManage={canManage} />;
}
