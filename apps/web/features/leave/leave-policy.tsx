"use client";
// Leave policy (06-03; LVE-007; IMP-155) for HR: the company's leave types with how each gives
// its days (monthly accrual or yearly, carry-forward or lapse, encashed on exit, or a special
// kind per request), the weekly off days that leave never counts, and everyone's requests in
// HR's branches. Allowances are company settings, not statutory entitlements; the leave policy's
// values are on the Policy tab (leave-policy-settings.tsx).
import { useCallback, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CircleAlert, Plus, Save } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { fieldMessage, goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  WEEKDAYS,
  createType,
  dateRange,
  daysLabel,
  leaveFlags,
  noticeText,
  getSettings,
  listRequests,
  listTypes,
  listWorkFromHome,
  saveSettings,
  saveThresholds,
  updateType,
  type LeaveAccrual,
  type LeaveKind,
  type LeaveRequest,
  type LeaveType,
  type Page,
} from "./leave-client";
import { LeaveDocumentLinks } from "./leave-documents";
import { typeRule } from "./leave-policy-logic";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { useDated } from "@/features/policy-settings/apply-from";

const KIND_LABEL: Record<LeaveKind, string> = {
  regular: "Regular, with a yearly allowance",
  unpaid: "Unpaid (leave without pay)",
  maternity: "Maternity",
  paternity: "Paternity",
  bereavement: "Bereavement",
  miscarriage: "Miscarriage or medical termination",
  tubectomy: "Tubectomy",
  pregnancy_illness: "Illness from pregnancy",
  comp_off: "Compensatory off, from approved requests",
  optional_holiday: "Optional holiday, chosen from the holiday calendar",
};
import { RequestStatus } from "./my-leave";

export function LeavePolicy({
  api,
  canManage,
  today,
}: {
  api: ApiClient;
  canManage: boolean;
  /** The company's today (YYYY-MM-DD), for a change dated ahead; India's by default. */
  today?: string;
}) {
  return (
    <div className="grid gap-6">
      <LeaveTypes api={api} canManage={canManage} />
      <WeeklyOffs api={api} canManage={canManage} today={today} />
      <Thresholds api={api} canManage={canManage} />
      <AllRequests api={api} />
      <AllWorkFromHome api={api} />
    </div>
  );
}

// A refusal that blocks the form stays here beside it; a saved outcome is a toast (D-68).
function Notice({ problem }: { problem: string | null }) {
  return (
    problem && (
      <p role="alert" className="mx-5 mb-4 flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
        <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
        {problem}
      </p>
    )
  );
}

function LeaveTypes({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => listTypes(api), [api]);
  const [editing, setEditing] = useState<LeaveType | "new" | null>(null);
  return (
    <section aria-labelledby="types-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="types-h" className="text-[15px] font-semibold text-ac-fg">
            Leave types
          </h2>
          <p className="text-[12px] text-ac-muted">How each type gives its days is the company's own setting. A rate change applies from the next month.</p>
        </div>
        {canManage && (
          <button type="button" className={primaryClass} onClick={() => setEditing("new")}>
            <Plus aria-hidden="true" className="size-4" />
            Add leave type
          </button>
        )}
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={3} label="Loading leave types" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No leave types yet">Add the company's leave types, such as casual leave, so people can apply.</EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Leave types, scrollable">
          <table aria-label="Leave types" className="w-full min-w-[560px] border-t border-ac-border text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Type
                </th>
                <th scope="col" className={thClass}>
                  Paid
                </th>
                <th scope="col" className={thClass}>
                  Days
                </th>
                <th scope="col" className={thClass}>
                  Status
                </th>
                {canManage && (
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Action</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {state.data.map((t) => (
                <tr key={t.id} className="border-b border-ac-border last:border-0">
                  <td className={tdClass}>
                    <div className="grid">
                      <span className="font-medium text-ac-fg">{t.name}</span>
                      <span className="font-mono text-[12px] text-ac-muted">{t.code}</span>
                    </div>
                  </td>
                  <td className={tdClass}>{t.paid ? "Paid" : "Unpaid"}</td>
                  <td className={tdClass}>
                    {typeRule(t)}
                    {t.encashOnExit && <div className="text-[12px] text-ac-muted">Encashed on exit</div>}
                    {noticeText(t.noticeDays) && <div className="text-[12px] text-ac-muted">{noticeText(t.noticeDays)}</div>}
                    {t.documentAfterDays != null && <div className="text-[12px] text-ac-muted">Certificate needed beyond {daysLabel(t.documentAfterDays)}</div>}
                    {t.hrStep && (
                      <div className="text-[12px] text-ac-muted">
                        {t.hrStepAboveDays != null ? `HR's second step above ${daysLabel(t.hrStepAboveDays)}` : "HR's second step"}
                      </div>
                    )}
                  </td>
                  <td className={tdClass}>
                    <StatusPill status={t.status} />
                  </td>
                  {canManage && (
                    <td className={cn(tdClass, "text-right")}>
                      <button type="button" className={buttonClass} aria-label={`Edit ${t.name}`} onClick={() => setEditing(t)}>
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {editing && (
        <TypeDialog
          api={api}
          type={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(t, created) => {
            setEditing(null);
            toasts.success({ title: created ? "Leave type added" : "Leave type saved", description: created ? `${t.name} added.` : `${t.name} saved.` });
            reload();
          }}
        />
      )}
    </section>
  );
}

function TypeDialog({ api, type, onClose, onSaved }: { api: ApiClient; type: LeaveType | null; onClose: () => void; onSaved: (t: LeaveType, created: boolean) => void }) {
  const [code, setCode] = useState(type?.code ?? "");
  const [name, setName] = useState(type?.name ?? "");
  const [kind, setKind] = useState<LeaveKind>(type?.kind ?? "regular");
  const [paid, setPaid] = useState(type?.paid ?? true);
  const [accrual, setAccrual] = useState<LeaveAccrual>(type?.accrual ?? "yearly_upfront");
  const [days, setDays] = useState(type?.annualDays ?? "");
  const [perMonth, setPerMonth] = useState(type?.accrualPerMonth ?? "");
  const [carry, setCarry] = useState<"lapse" | "law" | "cap">(type ? (type.lapseAtYearEnd ? "lapse" : type.carryForwardCap == null ? "law" : "cap") : "lapse");
  const [cap, setCap] = useState(type?.carryForwardCap ?? "");
  const [encash, setEncash] = useState(type?.encashOnExit ?? false);
  // Z-30a1 (D-20 (2), (3)): empty on a new type takes the defaults (earned leave 3 days' notice, sick leave a certificate beyond 2 days).
  const [notice, setNotice] = useState(type ? String(type.noticeDays) : "");
  const [docAfter, setDocAfter] = useState(type?.documentAfterDays ?? "");
  // Z-31a (D-21): HR's second step, off by default; optionally only above a number of days.
  const [hrStep, setHrStep] = useState<"off" | "all" | "above">(!type?.hrStep ? "off" : type.hrStepAboveDays != null ? "above" : "all");
  const [hrAbove, setHrAbove] = useState(type?.hrStepAboveDays ?? "");
  const [status, setStatus] = useState<LeaveType["status"]>(type?.status ?? "active");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Special kinds take their quantity per request from the leave policy; unpaid has no allowance.
  const special = kind !== "regular" && kind !== "unpaid";
  const isPaid = kind === "unpaid" ? false : special ? true : paid;
  const allowance = !special && kind !== "unpaid";

  async function submit() {
    setProblem(null);
    setErrors({});
    // Monthly accrual keeps any yearly figure already stored; no allowance (special, unpaid, none) has none.
    const annualDays = !allowance || accrual === "none" ? null : days.trim() || null;
    const rule = {
      accrual: special || kind === "unpaid" ? ("none" as const) : accrual,
      accrualPerMonth: allowance && accrual === "monthly" ? perMonth.trim() || null : null,
      carryForwardCap: allowance && carry === "cap" ? cap.trim() || null : null,
      lapseAtYearEnd: !allowance || carry === "lapse",
      encashOnExit: allowance && encash,
      ...(notice.trim() !== "" ? { noticeDays: Number(notice) } : type ? { noticeDays: 0 } : {}),
      ...(docAfter.trim() !== "" ? { documentAfterDays: docAfter.trim() } : type ? { documentAfterDays: null } : {}),
      hrStep: hrStep !== "off",
      hrStepAboveDays: hrStep === "above" ? hrAbove.trim() || null : null,
    };
    if (hrStep === "above" && !rule.hrStepAboveDays) return setErrors({ hrStepAboveDays: "Enter the days above which HR decides too." });
    if (notice.trim() !== "" && (!/^\d{1,2}$/.test(notice.trim()) || Number(notice) > 90)) return setErrors({ noticeDays: "Enter 0 to 90 days." });
    if (allowance && accrual === "monthly" && !rule.accrualPerMonth) return setErrors({ accrualPerMonth: "Enter the days credited each month." });
    if (allowance && accrual === "yearly_upfront" && isPaid && annualDays == null) return setErrors({ annualDays: "A paid leave type needs its days a year." });
    if (allowance && carry === "cap" && !rule.carryForwardCap) return setErrors({ carryForwardCap: "Enter the most days carried forward." });
    setBusy(true);
    const r = type
      ? await updateType(api, type.id, { name: name.trim(), annualDays, status, ...rule }, type.version)
      : await createType(api, { code: code.trim().toUpperCase(), name: name.trim(), paid: isPaid, kind, annualDays, ...rule });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data, !type);
    if (r.kind === "invalid") {
      const e: Record<string, string> = {};
      for (const [f, c] of Object.entries(r.fields))
        e[f] =
          f === "code"
            ? "Use 1 to 10 capital letters, digits or underscores, starting with a letter."
            : f === "annualDays" || f === "accrualPerMonth" || f === "carryForwardCap"
              ? "Enter whole or half days, up to 365."
              : (fieldMessage(c, f === "name" ? "Name" : "This field") ?? "Check this field.");
      setErrors(e);
      return setProblem(Object.keys(e).some((f) => !["code", "name", "annualDays", "accrualPerMonth", "carryForwardCap"].includes(f)) ? "These settings don't fit together. Check them." : null);
    }
    setProblem(
      r.kind === "conflict"
        ? r.code === "comp_off_type_exists"
          ? "The company already has a compensatory off leave type."
          : r.code === "optional_holiday_type_exists"
            ? "The company already has an optional holiday leave type."
            : "Another leave type already uses this code."
        : failMessage(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={type ? `Edit ${type.name}` : "Add leave type"}
      submitLabel={type ? "Save" : "Add"}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      {!type && (
        <TextField label="Code" value={code} maxLength={10} required hint="For example CL. It can't change later." error={errors.code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
      )}
      <TextField label="Name" value={name} maxLength={100} required error={errors.name} onChange={(e) => setName(e.target.value)} />
      {!type && (
        <SelectField
          label="Kind"
          value={kind}
          hint={special ? "Its days come per request from the leave policy." : undefined}
          onChange={(e) => setKind(e.target.value as LeaveKind)}
          options={(Object.keys(KIND_LABEL) as LeaveKind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))}
        />
      )}
      {!type && kind === "regular" && (
        <SelectField
          label="Pay"
          value={paid ? "paid" : "unpaid"}
          onChange={(e) => setPaid(e.target.value === "paid")}
          options={[
            { value: "paid", label: "Paid" },
            { value: "unpaid", label: "Unpaid (loss of pay)" },
          ]}
        />
      )}
      {allowance && (
        <>
          <SelectField
            label="How days are given"
            value={accrual}
            onChange={(e) => setAccrual(e.target.value as LeaveAccrual)}
            options={[
              { value: "yearly_upfront", label: "All the year's days in January" },
              { value: "monthly", label: "Some days each month (accrual)" },
              ...(!isPaid ? [{ value: "none", label: "No limit" }] : []),
            ]}
          />
          {accrual === "monthly" ? (
            <TextField
              label="Days each month"
              inputMode="decimal"
              value={perMonth}
              hint="Credited on the first of each month from the joining month, for example 1.5."
              error={errors.accrualPerMonth}
              onChange={(e) => setPerMonth(e.target.value)}
            />
          ) : accrual === "yearly_upfront" ? (
            <TextField
              label="Days a year"
              inputMode="decimal"
              value={days}
              hint={isPaid ? "Whole or half days, for example 12 or 7.5." : "Leave empty for no limit."}
              error={errors.annualDays}
              onChange={(e) => setDays(e.target.value)}
            />
          ) : null}
          {accrual !== "none" && (
            <SelectField
              label="At the year's end"
              value={carry}
              onChange={(e) => setCarry(e.target.value as typeof carry)}
              options={[
                { value: "lapse", label: "The balance lapses" },
                { value: "law", label: "Carry forward up to the leave law's cap" },
                { value: "cap", label: "Carry forward up to a set number of days" },
              ]}
            />
          )}
          {accrual !== "none" && carry === "cap" && (
            <TextField label="Most days carried forward" inputMode="decimal" value={cap} error={errors.carryForwardCap} onChange={(e) => setCap(e.target.value)} />
          )}
          {isPaid && (
            <label className="flex items-center gap-2 text-[13px] text-ac-fg">
              <input type="checkbox" className="accent-[var(--ac-primary)]" checked={encash} onChange={(e) => setEncash(e.target.checked)} />
              Pay the balance on exit (earned leave)
            </label>
          )}
        </>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Notice needed (days)"
          inputMode="numeric"
          value={notice}
          placeholder={type ? undefined : "Default"}
          hint={type ? "A request with less notice is flagged, never refused." : "A request with less notice is flagged, never refused. Empty: 3 for EL and PL, otherwise none."}
          error={errors.noticeDays}
          onChange={(e) => setNotice(e.target.value)}
        />
        <TextField
          label="Certificate needed beyond (days)"
          inputMode="decimal"
          value={docAfter}
          placeholder={type ? "Never" : "Default"}
          hint={type ? "A longer request is flagged until a document is attached. Leave empty for never." : "A longer request is flagged until a document is attached. Empty: 2 for the sick leave type, otherwise never."}
          error={errors.documentAfterDays}
          onChange={(e) => setDocAfter(e.target.value)}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="HR's second step"
          value={hrStep}
          hint="After the approver, an HR holder for all branches decides too. One person never decides both steps."
          onChange={(e) => setHrStep(e.target.value as "off" | "all" | "above")}
          options={[
            { value: "off", label: "Off: the approver decides" },
            { value: "all", label: "Every request" },
            { value: "above", label: "Only above a number of days" },
          ]}
        />
        {hrStep === "above" && (
          <TextField
            label="Second step above (days)"
            inputMode="decimal"
            value={hrAbove}
            hint="Requests of more days than this go to HR too."
            error={errors.hrStepAboveDays}
            onChange={(e) => setHrAbove(e.target.value)}
          />
        )}
      </div>
      {type && (
        <SelectField
          label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value as LeaveType["status"])}
          options={[
            { value: "active", label: "Active: people can apply" },
            { value: "inactive", label: "Inactive: no new requests" },
          ]}
        />
      )}
    </FormDialog>
  );
}
function WeeklyOffs({ api, canManage, today }: { api: ApiClient; canManage: boolean; today?: string }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  // Z-52b (KL-121): weekly offs may be dated ahead; the recount then runs on the day.
  const [areas] = useLoad(() => listPolicySettings(api), [api]);
  const area = areas.kind === "ok" ? areas.data.data.find((a) => a.area === "leave") : undefined;
  const dated = useDated(area, today, canManage && !area?.lock);
  const [fromError, setFromError] = useState<string | undefined>(undefined);
  const [chosen, setChosen] = useState<number[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (state.kind === "loading") return <LoadingRows rows={1} label="Loading weekly offs" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const days = chosen ?? state.data.weeklyOffDays.map(Number);
  const changed = chosen != null && [...chosen].sort().join() !== [...state.data.weeklyOffDays].map(Number).sort().join();

  async function save() {
    setProblem(null);
    if (state.kind !== "ok" || !chosen) return;
    if (chosen.length > 6) return setProblem("At least one day a week must be a working day.");
    const fe = dated.error();
    setFromError(fe);
    if (fe) return;
    setBusy(true);
    const r = await saveSettings(api, [...chosen].sort(), state.etag ?? state.data.version, dated.from);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    const datedWords = dated.refusal(r);
    if (datedWords) return setProblem(datedWords);
    if (r.kind === "ok") {
      setChosen(null);
      const later = dated.savedWords("Weekly offs");
      dated.reset();
      toasts.success({
        title: "Weekly offs saved",
        description: later
          ? `${later} Leave is counted again on that day.`
          : "Weekly offs saved. Pending leave and approved leave not yet started were counted again, and the people affected are told.",
      });
      return reload();
    }
    setProblem(failMessage(r));
    if (r.kind === "stale") reload();
  }

  return (
    <section aria-labelledby="offs-h" className={cn(cardClass, "min-w-0")}>
      <div className="grid gap-0.5 px-5 py-4">
        <h2 id="offs-h" className="text-[15px] font-semibold text-ac-fg">
          Weekly offs
        </h2>
        <p className="text-[12px] text-ac-muted">
          Leave never counts these days. Changing them counts pending leave and approved leave not yet started again, and tells the people affected.
        </p>
      </div>
      <Notice problem={problem} />
      <fieldset className="flex flex-wrap gap-2 px-5 pb-4" disabled={!canManage || busy}>
        <legend className="sr-only">Weekly off days</legend>
        {WEEKDAYS.map((d) => {
          const on = days.includes(d.n);
          return (
            <label
              key={d.n}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-[13px]",
                on ? "border-ac-primary bg-ac-primary-soft text-ac-fg" : "border-ac-border text-ac-muted",
              )}
            >
              <input
                type="checkbox"
                className="accent-[var(--ac-primary)]"
                checked={on}
                onChange={() => setChosen(on ? days.filter((x) => x !== d.n) : [...days, d.n])}
              />
              {d.long}
            </label>
          );
        })}
      </fieldset>
      {canManage && area?.schedulable && !area.lock && (
        <div className="border-t border-ac-border px-5 py-3">{dated.control({ disabled: busy, error: fromError })}</div>
      )}
      {canManage && (
        <div className="flex justify-end border-t border-ac-border px-5 py-3">
          <button type="button" className={primaryClass} disabled={!changed || busy} onClick={() => void save()}>
            <Busy busy={busy} label="Saving…" icon={Save}>
              Save weekly offs
            </Busy>
          </button>
        </div>
      )}
    </section>
  );
}

/** UX-A-035 and UX-A-033 (D-78 (2), (8)): the HR dashboard's thin-cover warning and long-leave stretch. */
function Thresholds({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  const [share, setShare] = useState<string | null>(null);
  const [long, setLong] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ share?: string; long?: string }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const body =
    state.kind === "loading" ? (
      <LoadingRows rows={1} label="Loading dashboard warnings" />
    ) : state.kind !== "ok" ? (
      <ErrorState message={failMessage(state)} onRetry={reload} />
    ) : null;
  const shareText = share ?? (state.kind === "ok" ? String(state.data.crowdWarnPercent) : "");
  const longText = long ?? (state.kind === "ok" ? String(state.data.longLeaveDays) : "");
  const changed = state.kind === "ok" && (shareText !== String(state.data.crowdWarnPercent) || longText !== String(state.data.longLeaveDays));

  async function save() {
    if (state.kind !== "ok") return;
    setProblem(null);
    const s = Number(shareText);
    const l = Number(longText);
    const e: { share?: string; long?: string } = {};
    if (!/^\d+$/.test(shareText.trim()) || s < 1 || s > 100) e.share = "Give a share of 1 to 100 percent.";
    if (!/^\d+$/.test(longText.trim()) || l < 2 || l > 365) e.long = "Give 2 to 365 days.";
    setErrors(e);
    if (e.share || e.long) return;
    setBusy(true);
    const r = await saveThresholds(api, state.data.weeklyOffDays.map(Number), s, l, state.etag ?? state.data.version);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setShare(null);
      setLong(null);
      toasts.success({ title: "Dashboard warnings saved", description: "The HR dashboard uses them from now on." });
      return reload();
    }
    const f: Record<string, string> = r.kind === "invalid" ? r.fields : {};
    setErrors({ share: f.crowdWarnPercent && "Give a share of 1 to 100 percent.", long: f.longLeaveDays && "Give 2 to 365 days." });
    setProblem(failMessage(r));
    if (r.kind === "stale") reload();
  }

  return (
    <section aria-labelledby="warn-h" className={cn(cardClass, "min-w-0")}>
      <div className="grid gap-0.5 px-5 py-4">
        <h2 id="warn-h" className="text-[15px] font-semibold text-ac-fg">
          Dashboard warnings
        </h2>
        <p className="text-[12px] text-ac-muted">
          The HR dashboard warns of thin cover in a branch, and counts long leave in its Active figure.
        </p>
      </div>
      <Notice problem={problem} />
      {body ?? (
        <div className="grid gap-4 px-5 pb-4 sm:grid-cols-2">
          <TextField
            label="Warn when this share of a branch is on leave on one day (%)"
            inputMode="numeric"
            value={shareText}
            disabled={!canManage || busy}
            error={errors.share}
            onChange={(e) => setShare(e.target.value)}
          />
          <TextField
            label="Long leave is a stretch of at least (days)"
            inputMode="numeric"
            value={longText}
            disabled={!canManage || busy}
            error={errors.long}
            onChange={(e) => setLong(e.target.value)}
          />
        </div>
      )}
      {canManage && (
        <div className="flex justify-end border-t border-ac-border px-5 py-3">
          <button type="button" className={primaryClass} disabled={!changed || busy} onClick={() => void save()}>
            <Busy busy={busy} label="Saving…" icon={Save}>
              Save warnings
            </Busy>
          </button>
        </div>
      )}
    </section>
  );
}

type Status = LeaveRequest["status"];
const STATUS_OPTIONS = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "cancelled", label: "Cancelled" },
  { value: "", label: "All" },
];

/** A list filtered by status, a page at a time, with later pages kept per status (review CL-S10-1 #2). */
function usePagedByStatus<T>(load: (q: { status?: Status; cursor?: string }) => Promise<Result<Page<T>>>) {
  const [status, setStatus] = useState<Status | "">("pending");
  const [state, reload] = useLoad(() => load(status ? { status } : {}), [load, status]);
  const [more, setMore] = useState<{ status: string; data: T[]; next: string | null; busy: boolean } | null>(null);
  const extra = more?.status === status ? more : null;
  const rows = state.kind === "ok" ? [...state.data.data, ...(extra?.data ?? [])] : [];
  const next = extra ? extra.next : state.kind === "ok" ? state.data.nextCursor : null;
  async function showMore() {
    if (!next) return;
    setMore({ status, data: extra?.data ?? [], next, busy: true });
    const r = await load({ ...(status ? { status } : {}), cursor: next });
    if (r.kind === "signed_out") return goToSignIn();
    setMore(r.kind === "ok" ? { status, data: [...(extra?.data ?? []), ...r.data.data], next: r.data.nextCursor, busy: false } : { status, data: extra?.data ?? [], next, busy: false });
  }
  return { status, setStatus, state, reload, rows, next, busy: !!extra?.busy, showMore };
}

function ShowMore({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <div className="flex justify-center border-t border-ac-border px-5 py-3">
      <button type="button" className={buttonClass} disabled={busy} onClick={onClick}>
        <Busy busy={busy} label="Loading…">
          Show more
        </Busy>
      </button>
    </div>
  );
}

function AllRequests({ api }: { api: ApiClient }) {
  const load = useCallback((q: { status?: Status; cursor?: string }) => listRequests(api, q), [api]);
  const { status, setStatus, state, reload, rows, next, busy, showMore } = usePagedByStatus(load);
  return (
    <section aria-labelledby="all-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-end justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="all-h" className="text-[15px] font-semibold text-ac-fg">
            Leave requests
          </h2>
          <p className="text-[12px] text-ac-muted">Everyone's requests in your branches. Managers decide them in Approvals.</p>
        </div>
        <SelectField
          label="Status"
          className="w-44"
          value={status}
          onChange={(e) => setStatus(e.target.value as Status | "")}
          options={STATUS_OPTIONS}
        />
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={3} label="Loading leave requests" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No requests">No leave requests have this status.</EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Leave requests, scrollable">
          <table aria-label="Leave requests" className="w-full min-w-[640px] border-t border-ac-border text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Employee
                </th>
                <th scope="col" className={thClass}>
                  Leave
                </th>
                <th scope="col" className={thClass}>
                  Dates
                </th>
                <th scope="col" className={thClass}>
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-ac-border last:border-0">
                  <td className={tdClass}>
                    <a href={`/hr/employees/${r.employee.id}`} className="font-medium text-ac-link hover:underline">
                      {r.employee.displayName}
                    </a>
                    <div className="font-mono text-[12px] text-ac-muted">{r.employee.employeeCode}</div>
                  </td>
                  <td className={tdClass}>
                    <div className="grid justify-items-start gap-1">
                      <span>{r.leaveType.name}</span>
                      {leaveFlags(r).length > 0 && (
                        <span className="flex flex-wrap gap-1.5">
                          {leaveFlags(r).map((f) => (
                            <span key={f} className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">
                              {f}
                            </span>
                          ))}
                        </span>
                      )}
                      <LeaveDocumentLinks api={api} documents={r.documents} />
                    </div>
                  </td>
                  <td className={tdClass}>
                    <div className="grid">
                      <span>{dateRange(r)}</span>
                      <span className="text-[12px] text-ac-muted">{daysLabel(r.days)}</span>
                    </div>
                  </td>
                  <td className={tdClass}>
                    <RequestStatus status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {state.kind === "ok" && next && <ShowMore busy={busy} onClick={() => void showMore()} />}
    </section>
  );
}

/** Everyone's work-from-home requests in HR's scope (KL-124); managers decide them in Approvals. */
function AllWorkFromHome({ api }: { api: ApiClient }) {
  const load = useCallback((q: { status?: Status; cursor?: string }) => listWorkFromHome(api, q), [api]);
  const { status, setStatus, state, reload, rows, next, busy, showMore } = usePagedByStatus(load);
  return (
    <section aria-labelledby="wfh-all-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-end justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="wfh-all-h" className="text-[15px] font-semibold text-ac-fg">
            Work-from-home requests
          </h2>
          <p className="text-[12px] text-ac-muted">Everyone's requests in your branches. Managers decide them in Approvals.</p>
        </div>
        <SelectField label="Work-from-home status" className="w-44" value={status} onChange={(e) => setStatus(e.target.value as Status | "")} options={STATUS_OPTIONS} />
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={3} label="Loading work-from-home requests" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No requests">No work-from-home requests have this status.</EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Work-from-home requests, scrollable">
          <table aria-label="Work-from-home requests" className="w-full min-w-[640px] border-t border-ac-border text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Employee
                </th>
                <th scope="col" className={thClass}>
                  Dates
                </th>
                <th scope="col" className={thClass}>
                  Reason
                </th>
                <th scope="col" className={thClass}>
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ employee, request: r }) => (
                <tr key={r.id} className="border-b border-ac-border last:border-0">
                  <td className={tdClass}>
                    <a href={`/hr/employees/${employee.id}`} className="font-medium text-ac-link hover:underline">
                      {employee.displayName}
                    </a>
                    <div className="font-mono text-[12px] text-ac-muted">{employee.employeeCode}</div>
                  </td>
                  <td className={tdClass}>
                    <div className="grid">
                      <span>{dateRange({ ...r, startHalf: "full", endHalf: "full" })}</span>
                      <span className="text-[12px] text-ac-muted">{daysLabel(String(r.days))}</span>
                    </div>
                  </td>
                  <td className={cn(tdClass, "max-w-[280px] break-words")}>{r.reason}</td>
                  <td className={tdClass}>
                    <RequestStatus status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {state.kind === "ok" && next && <ShowMore busy={busy} onClick={() => void showMore()} />}
    </section>
  );
}
