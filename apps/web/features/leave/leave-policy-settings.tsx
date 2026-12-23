"use client";
// Leave › Policy (IMP-155; owner decisions 2026-12-16 items 4, 5, 21, 30, F1 to F3): the leave law,
// the carry-forward caps, the encashment rate, sick leave on discharge, the special leave
// quantities and the work-from-home cap, each a company setting HR changes here (versioned,
// audited, lockable by an org admin in Admin › Policy settings). Values below the chosen law's
// minimum are shown with their source, never refused. Every value is provisional: the CA or legal
// adviser confirms them; nothing here claims compliance. Then the year's close: preview, confirm.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CircleAlert, Lock } from "lucide-react";
import { Busy, ErrorState, LoadingRows, SelectField, TextField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { useDated } from "@/features/policy-settings/apply-from";
import { closedLine, lockLine } from "@/features/policy-settings/policy-settings-logic";
import { closeYear, getPolicy, listClosings, savePolicy, type LeavePolicy, type LeavePolicyValues, type LeaveYearClosing } from "./leave-client";
import { HOUR_KEYS, POLICY_FIELDS, carryForwardLine, closingProblem, closingTotals, lawLabel, policyProblem } from "./leave-policy-logic";

function Notice({ message, problem }: { message: string | null; problem: string | null }) {
  return (
    <>
      {message && (
        <p role="status" className="mx-5 mb-4 rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="mx-5 mb-4 flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}
    </>
  );
}

export function LeavePolicySettings({
  api,
  canManage,
  thisYear,
  today,
}: {
  api: ApiClient;
  canManage: boolean;
  thisYear: number;
  /** The company's today (YYYY-MM-DD), for a change dated ahead; India's by default. */
  today?: string;
}) {
  return (
    <div className="grid gap-6">
      <PolicyForm api={api} canManage={canManage} today={today} />
      <YearClose api={api} canManage={canManage} thisYear={thisYear} />
    </div>
  );
}

type Draft = Record<keyof LeavePolicyValues, string>;

// The values only: the policy's source, warnings and version are read-only, and the API refuses
// unknown fields in the body.
const READ_ONLY = new Set(["source", "belowMinimum", "version"]);
// Yes-or-no settings, held in the form as "true" or "false".
const BOOLEAN_KEYS = new Set<string>(["sickPaidOnDischarge", "medicalBonusFreeCare", "compOffEnabled", "advanceAccrual", "prorateJoiners"]);

const toDraft = (p: LeavePolicyValues): Draft =>
  Object.fromEntries(
    Object.entries(p)
      .filter(([k]) => !READ_ONLY.has(k))
      .map(([k, v]) => [k, v == null ? "" : HOUR_KEYS.has(k) ? String(Math.round((Number(v) / 60) * 100) / 100) : String(v)]),
  ) as Draft;

const INT_KEYS = new Set<keyof LeavePolicyValues>(
  POLICY_FIELDS.filter((f) => !["carryForwardCapShopsAct", "carryForwardCapOsh", "medicalBonus", "encashRequestLimit"].includes(f.key)).map((f) => f.key),
);

function fromDraft(d: Draft): LeavePolicyValues {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d) as [keyof LeavePolicyValues, string][]) {
    if (BOOLEAN_KEYS.has(k)) out[k] = v === "true";
    else if (HOUR_KEYS.has(k)) out[k] = Math.round(Number(v) * 60);
    else if (k === "wfhMonthlyCap") out[k] = v.trim() === "" ? null : Number(v);
    else if (k === "encashRequestLimit") out[k] = v.trim() === "" ? null : v.trim();
    else if (INT_KEYS.has(k)) out[k] = Number(v);
    else out[k] = v.trim();
  }
  return out as LeavePolicyValues;
}

function PolicyForm({ api, canManage, today }: { api: ApiClient; canManage: boolean; today?: string }) {
  const [state, reload] = useLoad(() => getPolicy(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const areaSetting = area.kind === "ok" ? area.data.data.find((a) => a.area === "leave_policy") : undefined;
  const dated = useDated(areaSetting, today, canManage && !areaSetting?.lock);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the leave policy" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const p: LeavePolicy = state.data;
  const setting = area.kind === "ok" ? area.data.data.find((a) => a.area === "leave_policy") : undefined;
  const locked = !!setting?.lock;
  const editable = canManage && !locked;
  const d = draft ?? toDraft(p);
  const set = (k: keyof LeavePolicyValues, v: string) => setDraft({ ...d, [k]: v });
  const below = new Map(p.belowMinimum.map((w) => [w.field, w]));
  const closed = setting ? closedLine(setting.closedThrough, "leave_policy") : null;

  async function save() {
    setMessage(null);
    setProblem(null);
    setErrors({});
    const fromError = dated.error();
    if (fromError) return setErrors({ applyFrom: fromError });
    setBusy(true);
    const r = await savePolicy(api, fromDraft(d), state.kind === "ok" ? (state.etag ?? state.data.version) : "", dated.from);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    const datedWords = dated.refusal(r);
    if (datedWords) return setProblem(datedWords);
    if (r.kind === "ok") {
      setDraft(null);
      const later = dated.savedWords("Leave policy");
      dated.reset();
      setMessage(
        later ??
        (r.data.belowMinimum.length > 0
          ? `Leave policy saved. ${r.data.belowMinimum.length} ${r.data.belowMinimum.length === 1 ? "value is" : "values are"} below the leave law's minimum: check with the CA or legal adviser.`
          : "Leave policy saved. It applies from today, or after the last closed period."),
      );
      return reload();
    }
    if (r.kind === "invalid") {
      const e: Record<string, string> = {};
      for (const f of Object.keys(r.fields)) e[f] = "Check this value.";
      setErrors(e);
      return setProblem("Some values are out of range. Check the highlighted fields.");
    }
    setProblem(policyProblem(r) ?? failMessage(r));
    if (r.kind === "stale") {
      setDraft(null);
      reload();
    }
  }

  const field = (f: (typeof POLICY_FIELDS)[number]) => {
    const w = below.get(f.key);
    return (
      <div key={f.key} className="grid gap-1">
        <TextField
          label={`${f.label} (${f.unit})`}
          inputMode={f.key === "medicalBonus" || f.key === "encashRequestLimit" || f.key.startsWith("carry") || HOUR_KEYS.has(f.key) ? "decimal" : "numeric"}
          value={d[f.key]}
          disabled={!editable || busy}
          hint={f.hint}
          error={errors[f.key]}
          onChange={(e) => set(f.key, e.target.value)}
        />
        {w && (
          <p className="flex items-start gap-1.5 rounded-md bg-ac-warning-soft px-2 py-1 text-[12px] text-ac-fg">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-ac-warning" />
            <span>
              Below the minimum of {w.minimum} ({w.source})
            </span>
          </p>
        )}
      </div>
    );
  };

  return (
    <section aria-labelledby="lp-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div className="grid gap-1">
          <h2 id="lp-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
            Leave policy
            <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">Provisional</span>
          </h2>
          <p className="text-[12px] text-ac-muted">
            Company settings, to be confirmed by the CA or legal adviser. Source: {p.source}.
          </p>
          <p className="text-[12px] text-ac-muted">{carryForwardLine(p)}</p>
          {closed && <p className="text-[12px] text-ac-muted">{closed}</p>}
        </div>
      </div>
      {locked && setting?.lock && (
        <p role="note" className="mx-5 mb-4 flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy settings.
        </p>
      )}
      <Notice message={message} problem={problem} />
      <div className="grid gap-6 border-t border-ac-border px-5 py-4">
        <fieldset className="grid gap-4" disabled={!editable || busy}>
          <legend className="mb-2 text-[13px] font-semibold text-ac-fg">Leave law and the year's end</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <SelectField
              label="Leave law"
              value={d.leaveLaw}
              disabled={!editable || busy}
              onChange={(e) => set("leaveLaw", e.target.value)}
              options={[
                { value: "karnataka_shops_act", label: lawLabel("karnataka_shops_act") },
                { value: "osh_code", label: lawLabel("osh_code") },
              ]}
            />
            {POLICY_FIELDS.filter((f) => f.group === "carry").map(field)}
          </div>
        </fieldset>
        <fieldset className="grid gap-4" disabled={!editable || busy}>
          <legend className="mb-2 text-[13px] font-semibold text-ac-fg">Accrual</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label="Leave dated ahead"
              value={d.advanceAccrual}
              disabled={!editable || busy}
              onChange={(e) => set("advanceAccrual", e.target.value)}
              options={[
                { value: "true", label: "May use what will have accrued by its start" },
                { value: "false", label: "May use only what has accrued by today" },
              ]}
            />
            <SelectField
              label="Joiners during the year"
              value={d.prorateJoiners}
              disabled={!editable || busy}
              onChange={(e) => set("prorateJoiners", e.target.value)}
              options={[
                { value: "true", label: "Get yearly days for the months left, to the nearest half day" },
                { value: "false", label: "Get the whole year's days" },
              ]}
            />
          </div>
        </fieldset>
        <fieldset className="grid gap-4" disabled={!editable || busy}>
          <legend className="mb-2 text-[13px] font-semibold text-ac-fg">Pay on exit</legend>
          <div className="grid gap-4 sm:grid-cols-3">
            <SelectField
              label="Leave encashment rate"
              value={d.encashmentRate}
              disabled={!editable || busy}
              onChange={(e) => set("encashmentRate", e.target.value)}
              options={[
                { value: "higher_of_both", label: "Higher of fixed gross ÷ 26 and last month's daily average" },
                { value: "gross_26", label: "Fixed gross ÷ 26" },
              ]}
            />
            <TextField label="Sick leave type code" value={d.sickLeaveCode} maxLength={10} disabled={!editable || busy} error={errors.sickLeaveCode} onChange={(e) => set("sickLeaveCode", e.target.value.toUpperCase())} />
            <SelectField
              label="Sick leave on discharge"
              value={d.sickPaidOnDischarge}
              disabled={!editable || busy}
              onChange={(e) => set("sickPaidOnDischarge", e.target.value)}
              options={[
                { value: "true", label: "Paid when discharged while on sick leave" },
                { value: "false", label: "Not paid" },
              ]}
            />
            {POLICY_FIELDS.filter((f) => f.group === "pay").map(field)}
            <SelectField
              label="Free pre-natal and post-natal care"
              value={d.medicalBonusFreeCare}
              disabled={!editable || busy}
              onChange={(e) => set("medicalBonusFreeCare", e.target.value)}
              options={[
                { value: "false", label: "Not provided: payroll pays the medical bonus" },
                { value: "true", label: "Provided free: no medical bonus" },
              ]}
            />
          </div>
        </fieldset>
        <fieldset className="grid gap-4" disabled={!editable || busy}>
          <legend className="mb-2 text-[13px] font-semibold text-ac-fg">Special leave, per event</legend>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{POLICY_FIELDS.filter((f) => f.group === "special").map(field)}</div>
        </fieldset>
        <fieldset className="grid gap-4" disabled={!editable || busy}>
          <legend className="mb-2 text-[13px] font-semibold text-ac-fg">Work from home</legend>
          <div className="grid gap-4 sm:grid-cols-3">{POLICY_FIELDS.filter((f) => f.group === "wfh").map(field)}</div>
        </fieldset>
        <fieldset className="grid gap-4" disabled={!editable || busy}>
          <legend className="mb-2 text-[13px] font-semibold text-ac-fg">Compensatory off</legend>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SelectField
              label="Compensatory off requests"
              value={d.compOffEnabled}
              disabled={!editable || busy}
              onChange={(e) => set("compOffEnabled", e.target.value)}
              options={[
                { value: "true", label: "Taken: for a weekly off or holiday worked" },
                { value: "false", label: "Not taken" },
              ]}
            />
            {POLICY_FIELDS.filter((f) => f.group === "comp").map(field)}
          </div>
        </fieldset>
        <fieldset className="grid gap-4" disabled={!editable || busy}>
          <legend className="mb-2 text-[13px] font-semibold text-ac-fg">Optional holidays</legend>
          <div className="grid gap-4 sm:grid-cols-3">{POLICY_FIELDS.filter((f) => f.group === "optional").map(field)}</div>
        </fieldset>
      </div>
      {canManage && dated.control({ disabled: busy, error: errors.applyFrom }) && (
        <div className="border-t border-ac-border px-5 py-3">{dated.control({ disabled: busy, error: errors.applyFrom })}</div>
      )}
      {canManage && (
        <div className="flex flex-wrap justify-end gap-2 border-t border-ac-border px-5 py-3">
          <button type="button" className={buttonClass} disabled={!draft || busy} onClick={() => setDraft(null)}>
            Discard changes
          </button>
          <button type="button" className={primaryClass} disabled={!draft || busy || locked} onClick={() => void save()}>
            <Busy busy={busy} label="Saving…">
              Save leave policy
            </Busy>
          </button>
        </div>
      )}
    </section>
  );
}

function YearClose({ api, canManage, thisYear }: { api: ApiClient; canManage: boolean; thisYear: number }) {
  const [closings, reload] = useLoad(() => listClosings(api), [api]);
  const [year, setYear] = useState(String(thisYear - 1));
  const [preview, setPreview] = useState<LeaveYearClosing | null>(null);
  const [busy, setBusy] = useState<"preview" | "close" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function run(confirm: boolean) {
    setMessage(null);
    setProblem(null);
    setBusy(confirm ? "close" : "preview");
    const r = await closeYear(api, Number(year), confirm);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setPreview(r.data);
      if (confirm) {
        setMessage(`${r.data.year} is closed. The days carried forward show in ${r.data.year + 1}'s balances.`);
        reload();
      }
      return;
    }
    setPreview(null);
    setProblem(closingProblem(r) ?? failMessage(r));
  }

  const totals = preview ? closingTotals(preview.lines) : null;
  return (
    <section aria-labelledby="close-h" className={cn(cardClass, "min-w-0")}>
      <div className="grid gap-0.5 px-5 py-4">
        <h2 id="close-h" className="text-[15px] font-semibold text-ac-fg">
          Close a leave year
        </h2>
        <p className="text-[12px] text-ac-muted">
          Each balance carries forward up to the cap; days applied for and refused carry beyond it; the rest lapses or is encashed by the leave law. Preview first: closing can't be undone.
        </p>
      </div>
      <Notice message={message} problem={problem} />
      {canManage && (
        <div className="flex flex-wrap items-end gap-3 px-5 pb-4">
          <TextField label="Year" inputMode="numeric" className="w-28" value={year} onChange={(e) => (setYear(e.target.value.replace(/\D/g, "").slice(0, 4)), setPreview(null))} />
          <button type="button" className={buttonClass} disabled={busy != null || year.length !== 4} onClick={() => void run(false)}>
            <Busy busy={busy === "preview"} label="Working out…">
              Preview
            </Busy>
          </button>
          <button type="button" className={primaryClass} disabled={busy != null || !preview || preview.closed || String(preview.year) !== year} onClick={() => void run(true)}>
            <Busy busy={busy === "close"} label="Closing…">
              Close {year}
            </Busy>
          </button>
        </div>
      )}
      {preview && totals && (
        <div className="grid gap-2 border-t border-ac-border">
          <p className="px-5 pt-3 text-[13px] text-ac-fg">
            {preview.closed ? `Closed under the ${lawLabel(preview.leaveLaw)}` : `Preview under the ${lawLabel(preview.leaveLaw)}`}: {totals.carried} days carried, {totals.refusedCarried} refused days carried beyond the cap, {totals.lapsed} lapsed,{" "}
            {totals.encashed} encashed.
          </p>
          {preview.lines.length > 0 && (
            <ScrollRegion label="Year close lines, scrollable">
              <table aria-label={`Leave year ${preview.year} close`} className="w-full min-w-[720px] text-[13px]">
                <thead>
                  <tr className="border-b border-ac-border">
                    {["Employee", "Leave", "Balance", "Carried", "Refused, carried", "Lapsed", "Encashed"].map((h) => (
                      <th key={h} scope="col" className={thClass}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.lines.map((l) => (
                    <tr key={`${l.employee.id}-${l.leaveType.id}`} className="border-b border-ac-border last:border-0">
                      <td className={tdClass}>
                        <span className="font-medium text-ac-fg">{l.employee.displayName}</span>
                        <div className="font-mono text-[12px] text-ac-muted">{l.employee.employeeCode}</div>
                      </td>
                      <td className={tdClass}>{l.leaveType.name}</td>
                      <td className={tdClass}>{l.balance}</td>
                      <td className={tdClass}>{l.carried}</td>
                      <td className={tdClass}>{l.refusedCarried}</td>
                      <td className={tdClass}>{l.lapsed}</td>
                      <td className={tdClass}>{l.encashed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          )}
        </div>
      )}
      <div className="border-t border-ac-border px-5 py-3 text-[13px]">
        {closings.kind === "loading" ? (
          <LoadingRows rows={1} label="Loading closed years" />
        ) : closings.kind !== "ok" ? (
          <ErrorState message={failMessage(closings)} onRetry={reload} />
        ) : closings.data.data.length === 0 ? (
          <p className="text-ac-muted">No leave year is closed yet.</p>
        ) : (
          <ul aria-label="Closed leave years" className="grid gap-1">
            {closings.data.data.map((c) => (
              <li key={c.year} className="text-ac-fg">
                {c.year}: closed under the {lawLabel(c.leaveLaw)} by {c.closedBy}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
