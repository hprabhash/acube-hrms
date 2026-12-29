"use client";
// Payroll's full-and-final settlements (HR-011; IMP-125, IMP-126b). The design draws settlements as
// runs of kind "Settlement" in the runs list (spec point 12); the API keeps them in their own list
// (IMP-125), so they sit on a Settlements tab beside the runs. The list shows the exits ready to
// settle (confirmed, last working day passed) with "Start settlement", and every settlement with
// its status, net, receivable and due date. One settlement's page shows its lines with how each
// was worked out, and the run's maker-checker steps: Compute again (payroll.runs.manage), Approve
// (payroll.runs.approve; never who computed it, never the leaver), the statement PDF, then the
// bank advice and Mark paid through the runs' own endpoints, which close the exit. Every amount,
// date and refusal is the API's; this screen only asks and words them.
import { useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Banknote, Check, Download, RefreshCw } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, buttonClass, cardClass, EmptyState, ErrorState, FormDialog, inputClass, LoadingRows, primaryClass, SelectField, TextField } from "@/components/app/kit";
import { Label } from "@/components/ui/label";
import { useFirstErrorFocus } from "@/components/app/first-error-focus";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { EMPLOYMENT_WORDS, formatDate, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { TYPE_WORDS, statusWords } from "@/features/exits/exits-logic";
import { SOFT } from "@/features/helpdesk/helpdesk-parts";
import {
  approveSettlement,
  bankAdvice,
  computeSettlement,
  createSettlement,
  getSettlement,
  listSettlements,
  markPaid,
  settlementStatementPdf,
  type GratuityNominee,
  type SettlementCandidate,
  type SettlementDetail,
} from "./payroll-client";
import { isZero, money } from "./payroll-logic";
import { downloadLink } from "@/features/files/documents-client";
import { isWebUrl } from "@/features/files/file-parts";
import { RunStatus } from "./run";
import { FfChip, OverdueBadge, PdfButton, SettlementStatement } from "./settlement-parts";
import {
  dateWords,
  employerInitiated,
  GROUND_WORDS,
  gratuityErrors,
  gratuityInputsOf,
  gratuityWorkedWords,
  INPUT_WORDS,
  inputErrors,
  settlementRefusal,
  startErrors,
  type ForfeitureGround,
  type GratuityDraft,
  type GratuityErrors,
  type StartErrors,
} from "./settlement-logic";

const linkClass = "font-semibold break-words text-ac-link outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50";

export function PayrollSettlements({ api, canManage, today }: { api: ApiClient; canManage: boolean; today: string }) {
  const [state, reload] = useLoad(() => listSettlements(api), [api]);
  const [starting, setStarting] = useState<SettlementCandidate | null>(null);

  if (state.kind === "loading") return <LoadingRows label="Loading settlements" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const { data, toSettle } = state.data;

  return (
    <div className="grid gap-6">
      <section aria-labelledby="settle-ready" className="grid gap-3">
        <h2 id="settle-ready" className="text-[15px] font-semibold text-ac-fg">
          Ready to settle
        </h2>
        {toSettle.length === 0 ? (
          <EmptyState title="No exits are ready to settle">An exit appears here once HR has confirmed it and its last working day has passed.</EmptyState>
        ) : (
          <div className={cn(cardClass, "overflow-hidden")}>
            <ScrollRegion label="Ready to settle, scrollable">
              <table aria-label="Ready to settle" className="w-full min-w-[640px] border-collapse text-[13px]">
                <thead className="border-b border-ac-border bg-ac-surface-2">
                  <tr>
                    <th scope="col" className={thClass}>Employee</th>
                    <th scope="col" className={thClass}>Type</th>
                    <th scope="col" className={thClass}>Exit status</th>
                    <th scope="col" className={thClass}>Last working day</th>
                    <th scope="col" className={thClass}>
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {toSettle.map((c) => {
                    const [word, tone] = statusWords(c.status);
                    return (
                      <tr key={c.exitId} className="border-b border-ac-border last:border-0">
                        <td className={tdClass}>
                          <span className="grid gap-0.5">
                            <span className="font-semibold break-words text-ac-fg">{c.employee.displayName}</span>
                            <span className="text-[12px] text-ac-muted tabular-nums">{c.employee.employeeCode}</span>
                          </span>
                        </td>
                        <td className={tdClass}>{TYPE_WORDS[c.separationType]}</td>
                        <td className={tdClass}>
                          <span className={cn("inline-flex h-[22px] items-center rounded px-2 text-[12px] font-semibold whitespace-nowrap", SOFT[tone])}>{word}</span>
                        </td>
                        <td className={cn(tdClass, "whitespace-nowrap tabular-nums")}>{dateWords(c.lastWorkingDay)}</td>
                        <td className={cn(tdClass, "text-right")}>
                          {canManage && (
                            <button
                              type="button"
                              className={cn(primaryClass, "h-8")}
                              aria-label={`Start settlement for ${c.employee.displayName}`}
                              onClick={() => setStarting(c)}
                            >
                              Start settlement
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollRegion>
          </div>
        )}
      </section>

      <section aria-labelledby="settle-list" className="grid gap-3">
        <h2 id="settle-list" className="text-[15px] font-semibold text-ac-fg">
          Settlements
        </h2>
        {data.length === 0 ? (
          <EmptyState title="No settlements yet">A settlement appears here once payroll starts one for an exit ready to settle.</EmptyState>
        ) : (
          <div className={cn(cardClass, "overflow-hidden")}>
            <ScrollRegion label="Settlements, scrollable">
              <table aria-label="Settlements" className="w-full min-w-[820px] border-collapse text-[13px]">
                <thead className="border-b border-ac-border bg-ac-surface-2">
                  <tr>
                    <th scope="col" className={thClass}>Employee</th>
                    <th scope="col" className={thClass}>Status</th>
                    <th scope="col" className={thClass}>Last working day</th>
                    <th scope="col" className={cn(thClass, "text-right")}>Net payable</th>
                    <th scope="col" className={cn(thClass, "text-right")}>Receivable</th>
                    <th scope="col" className={thClass}>Settlement due</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((s) => (
                    <tr key={s.runId} className="border-b border-ac-border last:border-0 hover:bg-ac-hover">
                      <td className={cn(tdClass, "max-w-[320px]")}>
                        <span className="grid gap-0.5">
                          <Link href={`/payroll/settlements/${s.runId}`} className={linkClass}>
                            {s.employee.displayName}
                          </Link>
                          <span className="text-[12px] text-ac-muted tabular-nums">{s.employee.employeeCode}</span>
                        </span>
                      </td>
                      <td className={tdClass}>
                        <FfChip status={s.status} runStatus={s.runStatus} />
                      </td>
                      <td className={cn(tdClass, "whitespace-nowrap tabular-nums")}>{dateWords(s.lastWorkingDay)}</td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{s.net === null ? "—" : money(s.net)}</td>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{s.receivable === null ? "—" : money(s.receivable)}</td>
                      <td className={cn(tdClass, "whitespace-nowrap tabular-nums")}>
                        {s.due ? (
                          <>
                            {dateWords(s.due.settlement)}
                            {s.due.settlementOverdue && <OverdueBadge />}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          </div>
        )}
      </section>

      {starting && <StartDialog api={api} candidate={starting} today={today} onClose={() => setStarting(null)} />}
    </div>
  );
}

/** Reads the optional inputs as the API takes them: null when empty. */
const inputsOf = (inLieu: string, leave: string) => ({
  noticePayInLieuDays: inLieu.trim() ? Number(inLieu.trim()) : null,
  earnedLeaveDays: leave.trim() ? leave.trim() : null,
});

/** The words for a 422 on the settlement's fields. */
function serverErrors(fields: Record<string, string>, lastWorkingDay?: string): StartErrors {
  const e: StartErrors = {};
  if (fields.payDate && lastWorkingDay) e.payDate = startErrors({ payDate: "0000-00-00", inLieu: "", leave: "" }, lastWorkingDay).payDate;
  if (fields.noticePayInLieuDays)
    e.inLieu =
      fields.noticePayInLieuDays === "employer_only"
        ? "Notice pay in lieu is paid on a termination, end of contract or retirement only."
        : "Enter at most the days of notice not served.";
  if (fields.earnedLeaveDays) e.leave = INPUT_WORDS.leave;
  return e;
}

/** The words for a 422 on the gratuity inputs (Z-22a). */
function gratuityServerErrors(fields: Record<string, string>): GratuityErrors {
  const e: GratuityErrors = {};
  if (fields.gratuityDaysWorked) e.days = "Enter whole days from 0 to 366.";
  if (fields.gratuityForfeiture) e.ground = "Gratuity is forfeited on a termination only.";
  if (fields["gratuityForfeiture/forfeited"]) e.forfeited = "Forfeit at most the gratuity worked out.";
  if (fields["gratuityForfeiture/reason"]) e.reason = "Give the reason in 3 to 500 characters.";
  return e;
}

// Z-27c: how payroll records a termination: a retrenchment pays retrenchment compensation (IR Code
// s.70); a dismissal for misconduct pays no statutory bonus (Code on Wages s.29) and no Telangana
// service compensation.
type TerminationRecord = "" | "retrenchment" | "misconduct";
const RECORD_WORDS: Record<Exclude<TerminationRecord, "">, string> = {
  retrenchment: "A retrenchment: retrenchment compensation is paid",
  misconduct: "A dismissal for misconduct: no statutory bonus",
};
const RECORD_OPTIONS = [
  { value: "", label: "A termination" },
  { value: "retrenchment", label: "A retrenchment (IR Code s.70)" },
  { value: "misconduct", label: "A dismissal for misconduct (Code on Wages s.29)" },
];

const GROUND_OPTIONS = [
  { value: "", label: "No forfeiture" },
  ...(Object.keys(GROUND_WORDS) as ForfeitureGround[]).map((g) => ({ value: g, label: GROUND_WORDS[g][0]!.toUpperCase() + GROUND_WORDS[g].slice(1) })),
];

/**
 * The gratuity inputs (Z-22a): the days actually worked in the 12 months before exit, for the
 * fifth-year rule, and on a termination a manual forfeiture under s.53(6) with its ground and reason.
 */
function GratuityFields({
  s,
  d,
  errors,
  set,
}: {
  s: SettlementDetail;
  d: GratuityDraft;
  errors: GratuityErrors;
  set: (k: keyof GratuityDraft, v: string) => void;
}) {
  const reasonId = useId();
  return (
    <fieldset className="grid gap-4">
      <legend className="mb-1 text-[13px] font-semibold text-ac-fg">Gratuity</legend>
      <TextField
        label="Days worked in the 12 months before exit (optional)"
        inputMode="numeric"
        value={d.days}
        error={errors.days}
        hint={`Leave empty to use attendance: ${gratuityWorkedWords({ gratuityDaysCounted: s.gratuityDaysCounted, gratuityDaysEntered: null }).toLowerCase()}. Decides the fifth year with 240 days (190 below a six-day week).`}
        onChange={(e) => set("days", e.target.value)}
      />
      {s.separationType === "termination" && (
        <>
          <SelectField
            label="Forfeit gratuity (SS Code s.53(6))"
            value={d.ground}
            error={errors.ground}
            hint="Only for a termination on one of these grounds; for damage, at most the loss. Recorded in the audit log."
            options={GROUND_OPTIONS}
            onChange={(e) => set("ground", e.target.value)}
          />
          {d.ground && (
            <>
              <TextField label="Amount forfeited (₹)" inputMode="decimal" value={d.forfeited} error={errors.forfeited} onChange={(e) => set("forfeited", e.target.value)} />
              <div className="grid gap-1.5">
                <Label htmlFor={reasonId} className="text-[13px] text-ac-fg">
                  Reason
                </Label>
                <textarea
                  id={reasonId}
                  value={d.reason}
                  maxLength={500}
                  onChange={(e) => set("reason", e.target.value)}
                  aria-invalid={errors.reason ? true : undefined}
                  aria-describedby={errors.reason ? `${reasonId}-e` : undefined}
                  className={cn(inputClass, "h-auto max-h-[200px] min-h-20 resize-y py-2")}
                />
                {errors.reason && (
                  <span id={`${reasonId}-e`} className="text-[12px] text-ac-error">
                    {errors.reason}
                  </span>
                )}
              </div>
            </>
          )}
        </>
      )}
    </fieldset>
  );
}

function InputFields({
  employer,
  inLieu,
  leave,
  errors,
  setInLieu,
  setLeave,
}: {
  employer: boolean;
  inLieu: string;
  leave: string;
  errors: StartErrors;
  setInLieu: (v: string) => void;
  setLeave: (v: string) => void;
}) {
  return (
    <>
      {employer && (
        <TextField
          label="Notice pay in lieu (days, optional)"
          inputMode="numeric"
          value={inLieu}
          error={errors.inLieu}
          hint="Days of notice the company pays instead of the employee serving them."
          onChange={(e) => setInLieu(e.target.value)}
        />
      )}
      <TextField
        label="Earned leave to encash (days, optional)"
        inputMode="decimal"
        value={leave}
        error={errors.leave}
        hint="Leave empty to use the balance in the leave records."
        onChange={(e) => setLeave(e.target.value)}
      />
    </>
  );
}

function StartDialog({ api, candidate, today, onClose }: { api: ApiClient; candidate: SettlementCandidate; today: string; onClose: () => void }) {
  const router = useRouter();
  const [payDate, setPayDate] = useState(today);
  const [inLieu, setInLieu] = useState("");
  const [leave, setLeave] = useState("");
  const [errors, setErrors] = useState<StartErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const focusError = useFirstErrorFocus(root);
  const employer = employerInitiated(candidate.separationType);

  async function submit() {
    const e = startErrors({ payDate, inLieu: employer ? inLieu : "", leave }, candidate.lastWorkingDay);
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return focusError();
    setBusy(true);
    const r = await createSettlement(api, { exitId: candidate.exitId, payDate, ...inputsOf(employer ? inLieu : "", leave) });
    setBusy(false);
    if (r.kind === "ok") return router.push(`/payroll/settlements/${r.data.runId}`);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      setErrors(serverErrors(r.fields, candidate.lastWorkingDay));
      return focusError();
    }
    setProblem(settlementRefusal(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Start the settlement for ${candidate.employee.displayName}`}
      description={`Opens the full-and-final settlement for the month of the last working day, ${dateWords(candidate.lastWorkingDay)}, and computes it from the records. Someone other than you approves it.`}
      submitLabel="Start and compute"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <div ref={root} className="grid gap-4">
        <TextField
          label="Pay date"
          type="date"
          value={payDate}
          error={errors.payDate}
          hint="The day the money reaches the bank account."
          onChange={(e) => setPayDate(e.target.value)}
          required
        />
        <InputFields employer={employer} inLieu={inLieu} leave={leave} errors={errors} setInLieu={setInLieu} setLeave={setLeave} />
      </div>
    </FormDialog>
  );
}

function ComputeDialog({ api, s, onClose, onDone }: { api: ApiClient; s: SettlementDetail; onClose: () => void; onDone: (ok: boolean, problem?: string) => void }) {
  const [inLieu, setInLieu] = useState(s.noticePayInLieuDays === null ? "" : String(s.noticePayInLieuDays));
  const [leave, setLeave] = useState(s.earnedLeaveEntered ?? "");
  const f = s.gratuityForfeiture;
  const [g, setG] = useState<GratuityDraft>({
    days: s.gratuityDaysEntered === null ? "" : String(s.gratuityDaysEntered),
    ground: f?.ground ?? "",
    forfeited: f?.forfeited.replace(/\.00$/, "") ?? "",
    reason: f?.reason ?? "",
  });
  const [errors, setErrors] = useState<StartErrors>({});
  const [gErrors, setGErrors] = useState<GratuityErrors>({});
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const focusError = useFirstErrorFocus(root);
  const employer = employerInitiated(s.separationType);
  const draft: GratuityDraft = s.separationType === "termination" ? g : { ...g, ground: "" };
  const [record, setRecord] = useState<TerminationRecord>(s.retrenchment ? "retrenchment" : s.misconduct ? "misconduct" : "");
  const [recordError, setRecordError] = useState<string | undefined>();

  async function submit() {
    const e = inputErrors({ inLieu: employer ? inLieu : "", leave });
    const ge = gratuityErrors(draft);
    setErrors(e);
    setGErrors(ge);
    if (Object.keys(e).length || Object.keys(ge).length) return focusError();
    setBusy(true);
    const termination = s.separationType === "termination" ? { retrenchment: record === "retrenchment", misconduct: record === "misconduct" } : {};
    const r = await computeSettlement(api, s.runId, { ...inputsOf(employer ? inLieu : "", leave), ...gratuityInputsOf(draft), ...termination });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      setErrors(serverErrors(r.fields));
      setGErrors(gratuityServerErrors(r.fields));
      setRecordError(r.fields.retrenchment || r.fields.misconduct ? "Record a retrenchment or a dismissal for misconduct on a termination only, not both." : undefined);
      return focusError();
    }
    onDone(r.kind === "ok", r.kind === "ok" ? undefined : settlementRefusal(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Compute the settlement again"
      description="Works the settlement out again from today's records. The fields show what was last entered; an empty field uses the records."
      submitLabel="Compute"
      busy={busy}
      onSubmit={submit}
    >
      <div ref={root} className="grid gap-4">
        <InputFields employer={employer} inLieu={inLieu} leave={leave} errors={errors} setInLieu={setInLieu} setLeave={setLeave} />
        <GratuityFields s={s} d={g} errors={gErrors} set={(k, v) => setG((x) => ({ ...x, [k]: v }))} />
        {s.separationType === "termination" && (
          <SelectField
            label="Termination recorded as"
            value={record}
            error={recordError}
            hint="A retrenchment pays retrenchment compensation (IR Code s.70); a dismissal for misconduct pays no statutory bonus (Code on Wages s.29) and no Telangana service compensation."
            options={RECORD_OPTIONS}
            onChange={(e) => setRecord(e.target.value as TerminationRecord)}
          />
        )}
      </div>
    </FormDialog>
  );
}

const RELATION_WORDS: Record<GratuityNominee["relation"], string> = { spouse: "Spouse", child: "Child", father: "Father", mother: "Mother", sibling: "Sibling", other: "Other" };

/** On a death, whom the gratuity is paid to and in what shares (SS Code s.53(2), s.55; Z-22c). */
function GratuityNominees({ nominees }: { nominees: readonly GratuityNominee[] }) {
  return (
    <section aria-labelledby="settlement-nominees" className={cn(cardClass, "grid gap-2 p-5 text-[13px] lg:col-start-2")}>
      <h2 id="settlement-nominees" className="text-[15px] font-semibold text-ac-fg">
        Gratuity nominees
      </h2>
      {nominees.length === 0 ? (
        <p className="text-ac-fg-2">No gratuity nominee is on file. The gratuity is paid to the legal heirs; check with the adviser before paying.</p>
      ) : (
        <>
          <p className="text-ac-fg-2">The gratuity is paid to the nominees in these shares. A minor's share is deposited with the competent authority (SS Code s.53(2)).</p>
          <ul className="divide-y divide-ac-border">
            {nominees.map((n) => (
              <li key={`${n.fullName}-${n.relation}`} className="flex items-start justify-between gap-4 py-1.5">
                <span className="text-ac-fg">
                  {n.fullName} · {RELATION_WORDS[n.relation]}
                </span>
                <span className="text-right text-ac-fg-2 tabular-nums">
                  {`${Number(n.sharePercent)}%${n.minor ? ` · under 18, guardian ${n.guardianName ?? "—"}${n.guardianRelation ? ` (${n.guardianRelation})` : ""}` : ""}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Fact({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <dt className="text-ac-fg-2">{k}</dt>
      <dd className="text-right text-ac-fg tabular-nums">{v}</dd>
    </div>
  );
}

const when = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10)) : "—");

export function SettlementPage({
  api,
  runId,
  canManage,
  canApprove,
  canBank,
  canExportBankAdvice = false,
  openUrl = (url) => window.location.assign(url),
}: {
  api: ApiClient;
  runId: string;
  canManage: boolean;
  canApprove: boolean;
  /** Holds employees.bank.view or .manage: the bank advice needs it for everyone paid (the API's rule). */
  canBank: boolean;
  /** payroll.bank_advice.export for all branches (D-08). */
  canExportBankAdvice?: boolean;
  openUrl?: (url: string) => void;
}) {
  const [state, reload] = useLoad(() => getSettlement(api, runId), [api, runId]);
  const [busy, setBusy] = useState<"approve" | "paid" | "bank" | null>(null);
  const [modal, setModal] = useState<"approve" | "paid" | "compute" | null>(null);

  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the settlement" />;
  if (state.kind === "not_found") return <EmptyState title="This settlement doesn't exist">It may belong to another company, or the link is wrong.</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={settlementRefusal(state)} onRetry={reload} />;
  const s = state.data;
  const name = s.employee.displayName;
  const open = s.runStatus === "draft" || s.runStatus === "computed";
  const approved = s.runStatus === "approved" || s.runStatus === "disbursed";
  const approveBlock =
    !canApprove || s.runStatus !== "computed"
      ? null
      : s.youComputed
        ? "You computed this settlement, so someone else approves it."
        : s.problems.includes("no_bank")
          ? "Record the employee's bank account, compute the settlement again, then approve."
          : (s.openClaims ?? 0) > 0
            ? `${s.openClaims === 1 ? "One" : s.openClaims} of ${name}'s expense claims ${s.openClaims === 1 ? "waits" : "wait"} for a decision. Verify, send back or reject each in Reimbursements, compute the settlement again, then approve.`
            : null;

  async function act(what: "approve" | "paid") {
    setBusy(what);
    // One toast per action (D-68): loading, then the outcome in place.
    const id = toasts.loading({ title: what === "approve" ? "Approving the settlement…" : "Marking the settlement paid…" }, `settlement-${what}`);
    const r = await (what === "approve" ? approveSettlement(api, runId) : markPaid(api, runId));
    setBusy(null);
    setModal(null);
    if (r.kind === "signed_out") return (toasts.dismiss(id), goToSignIn());
    if (r.kind !== "ok") {
      toasts.error({ title: what === "approve" ? "Couldn't approve the settlement" : "Couldn't mark the settlement paid", description: settlementRefusal(r) }, `settlement-${what}`);
      return reload();
    }
    toasts.success({
      title: what === "approve" ? "Settlement approved" : "Settlement marked paid",
      description: what === "approve" ? "Approved and locked. Pay it with the next bank advice, then mark it paid." : "Marked paid. The exit is closed.",
    }, `settlement-${what}`);
    reload();
  }

  async function saveBankAdvice() {
    setBusy("bank");
    const r = await bankAdvice(api, runId);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    const failed = "Bank advice wasn't generated. Nothing was exported and no file was sent to the bank.";
    if (r.kind !== "ok") return void toasts.error({ title: "Bank advice not generated", description: `${failed} ${settlementRefusal(r)}` }, "settlement-bank");
    // D-08: the API made the file, a private export file of the caller's, opened through a 5-minute link.
    toasts.success({
      title: "Bank advice saved",
      description: `Bank advice saved as ${r.data.fileName}: ${money(r.data.total)}, batch ${r.data.reference}. Only you can download it; it is deleted after 24 hours.`,
    }, "settlement-bank");
    const l = await downloadLink(api, r.data.fileId);
    if (l.kind === "signed_out") return goToSignIn();
    if (l.kind === "ok" && isWebUrl(l.data.url)) return openUrl(l.data.url);
    toasts.error({
      title: "The file didn't open",
      description: `The bank advice file did not open. ${failMessage(l.kind === "ok" ? { kind: "error" } : l)} You can try Bank advice again: it repeats the same batch.`,
    });
  }

  const [exitWord] = statusWords(s.status);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Link
        href="/payroll/settlements"
        className="inline-flex w-fit items-center gap-1.5 text-[13px] text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All settlements
      </Link>

      <section className={cn(cardClass, "grid gap-4 p-5 shadow-sm")} aria-labelledby="settlement-title">
        <div className="flex flex-wrap items-end gap-4">
          <div className="grid min-w-0 flex-[1_1_320px] gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 id="settlement-title" className="min-w-0 text-[24px] leading-8 font-semibold tracking-tight break-words text-ac-fg">
                {`Settlement · ${name}`}
              </h1>
              <RunStatus status={s.runStatus} />
            </div>
            <p className="text-[12.5px] text-ac-muted tabular-nums">{`${s.employee.employeeCode} · ${TYPE_WORDS[s.separationType]} · last working day ${dateWords(s.lastWorkingDay)} · pay date ${dateWords(s.payDate)}`}</p>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <PdfButton
              label="Statement (PDF)"
              name={`Settlement_statement_${s.employee.employeeCode}.pdf`}
              get={() => settlementStatementPdf(api, runId)}
              refuse={settlementRefusal}
              disabled={!approved}
              describedBy={approved ? undefined : "statement-why"}
            />
            {canManage && canBank && canExportBankAdvice && approved && (
              <button
                type="button"
                className={buttonClass}
                disabled={busy !== null}
                aria-label="Bank advice (CSV download)"
                onClick={() => void saveBankAdvice()}
              >
                <Busy busy={busy === "bank"} label="Downloading" icon={Download}>
                  Bank advice
                </Busy>
              </button>
            )}
            {canManage && open && (
              <button type="button" className={buttonClass} disabled={busy !== null} onClick={() => setModal("compute")}>
                <RefreshCw aria-hidden="true" className="size-4" />
                Compute again
              </button>
            )}
            {canApprove && s.runStatus === "computed" && (
              <button
                type="button"
                className={primaryClass}
                disabled={busy !== null || approveBlock !== null}
                aria-describedby={approveBlock ? "approve-why" : undefined}
                onClick={() => setModal("approve")}
              >
                <Check aria-hidden="true" className="size-4" />
                Approve
              </button>
            )}
            {canManage && s.runStatus === "approved" && (
              <button type="button" className={primaryClass} disabled={busy !== null} onClick={() => setModal("paid")}>
                <Banknote aria-hidden="true" className="size-4" />
                Mark paid
              </button>
            )}
          </div>
        </div>
        {!approved && (
          <p id="statement-why" className="text-[12.5px] text-ac-muted">
            The statement is issued once the settlement is approved.
          </p>
        )}
        {approveBlock && (
          <p id="approve-why" className="text-[12.5px] text-ac-muted">
            {approveBlock}
          </p>
        )}
      </section>


      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className={cn(cardClass, "p-5")}>
          <SettlementStatement s={s} level={2} runStatus={s.runStatus} />
        </div>
        <section aria-labelledby="settlement-inputs" className={cn(cardClass, "grid gap-1 p-5 text-[13px]")}>
          <h2 id="settlement-inputs" className="text-[15px] font-semibold text-ac-fg">
            Worked out from
          </h2>
          <dl>
            <Fact k="Exit status" v={exitWord} />
            <Fact k="Fixed monthly gross" v={money(s.fixedGross)} />
            <Fact k="Earned leave encashed" v={`${s.earnedLeaveDays} days${s.earnedLeaveEntered !== null ? " (entered by payroll)" : ""}`} />
            <Fact k="Notice shortfall" v={`${s.shortfallDays} days, ${money(s.shortfallValue)}`} />
            <Fact k="Notice paid" v={`${s.noticePayDays} days`} />
            {s.noticePayInLieuDays !== null && <Fact k="Notice pay in lieu" v={`${s.noticePayInLieuDays} days`} />}
            <Fact k="Employment type" v={EMPLOYMENT_WORDS[s.employmentType]} />
            <Fact k="Days worked in the 12 months before exit" v={gratuityWorkedWords(s)} />
            {s.gratuityForfeiture && (
              <Fact k="Gratuity forfeited" v={`${money(s.gratuityForfeiture.forfeited)} · ${GROUND_WORDS[s.gratuityForfeiture.ground]}`} />
            )}
            {!isZero(s.gratuityInterest) && <Fact k="Interest on late gratuity" v={money(s.gratuityInterest)} />}
            {(s.retrenchment || s.misconduct) && <Fact k="Termination recorded as" v={RECORD_WORDS[s.retrenchment ? "retrenchment" : "misconduct"]} />}
            <Fact k="Set-off base" v={money(s.capBase)} />
            <Fact k="Set-off limit" v={money(s.cap)} />
            <Fact k="Computed on" v={when(s.computedAt)} />
            <Fact k="Approved on" v={when(s.approvedAt)} />
            <Fact k="Paid on" v={when(s.disbursedAt)} />
          </dl>
        </section>
        {s.separationType === "death" && <GratuityNominees nominees={s.gratuityNominees} />}
      </div>

      {modal === "approve" && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setModal(null)}
          title={`Approve the settlement for ${name}?`}
          description={`Net payable ${money(s.net)}. Approval locks the settlement and settles the exit; it is paid with the next bank advice.`}
          submitLabel="Approve and lock"
          busy={busy !== null}
          onSubmit={() => void act("approve")}
        >
          {null}
        </FormDialog>
      )}
      {modal === "paid" && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setModal(null)}
          title={`Mark the settlement for ${name} paid?`}
          description="Do this once the bank has paid it. Marking it paid closes the exit."
          submitLabel="Mark paid"
          busy={busy !== null}
          onSubmit={() => void act("paid")}
        >
          {null}
        </FormDialog>
      )}
      {modal === "compute" && (
        <ComputeDialog
          api={api}
          s={s}
          onClose={() => setModal(null)}
          onDone={(ok, why) => {
            setModal(null);
            if (ok) toasts.success({ title: "Settlement computed", description: "Computed again from today's records. Someone else approves it." }, "settlement-compute");
            else if (why) toasts.error({ title: "Couldn't compute the settlement", description: why }, "settlement-compute");
            reload();
          }}
        />
      )}
    </div>
  );
}
