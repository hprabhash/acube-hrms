"use client";
// One payroll run (PAY-005, WF-19; Payroll.dc.html): the month's header with its lock, the
// six steps, the totals, and four tabs (Review, Employees, This month's changes, Statutory).
// Compute, approve (maker-checker, X-35) and mark paid are the API's; this screen only asks.
// The register and the journal download as CSV once the run is approved (PAY-010, PAY-011;
// IMP-087, IMP-089), and run managers export the bank advice (IMP-088, Q-28). The month is
// compared with the one before (IMP-091). An off-cycle run (IMP-092) is headed by its name and
// takes one-time pay and holds only. A monthly run lists the arrears it pays for earlier months
// from back-dated salary revisions, worked out when it is computed (IMP-093).
import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Banknote,
  Calculator,
  Building,
  CalendarDays,
  Check,
  CircleAlert,
  CircleCheck,
  Clock,
  Download,
  Hash,
  IndianRupee,
  LockKeyhole,
  LockKeyholeOpen,
  Minus,
  Plus,
  Trash2,
  TriangleAlert,
  Users,
  Wallet,
} from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { TextAreaField } from "@/components/app/form-drawer";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  Busy,
  buttonClass,
  cardClass,
  dangerClass,
  EmptyState,
  NoMatch,
  ErrorState,
  FormDialog,
  IconTip,
  LoadingRows,
  primaryClass,
  SelectField,
  TabCount,
  TabIcon,
  tabClass,
  tabStripClass,
  TextField,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  addVariable,
  approve,
  approveUnlock,
  relockAttendance,
  unlockAttendance,
  bankAdvice,
  declineUnlock,
  clearLossOfPay,
  components,
  compute,
  getRun,
  hold,
  markPaid,
  payrollEmployees,
  release,
  releaseHeld,
  removeVariable,
  requestUnlock,
  runInputs,
  runLine,
  runLines,
  runRefusal,
  exportPayrollReport,
  runVariance,
  setLossOfPay,
  unlockRefusal,
  type PayrollRun,
  type PayrollRunDetail,
  type PayrollRunInputs,
  type PayrollRunLine,
  type PayrollRunLineDetail,
  type PayrollRunVariance,
} from "./payroll-client";
import { downloadLink } from "@/features/files/documents-client";
import { exportRefusal } from "@/features/files/export-messages";
import { exportFailure } from "@/features/files/export-button";
import { isWebUrl } from "@/features/files/file-parts";
import { OpenRunDialog } from "./open-run";
import { afterCutoffKind, afterCutoffReference } from "./pay-cycle-logic";
import { formatDateTime } from "@/features/security/format";
import {
  arrearsCalc,
  arrearsTaxYear,
  changePercent,
  days,
  unpaidLeaveText,
  FLAG_WORDS,
  LINE_PROBLEM_WORDS,
  money,
  monthName,
  employedIn,
  paidToLine,
  paise,
  pfPartText,
  previousPeriod,
  reviewChecks,
  runSteps,
  shortMonth,
  signedMoney,
  STATUS_WORDS,
  STATUTORY_WORDS,
  type Check as ReviewCheck,
} from "./payroll-logic";

const refusal = (r: Fail) =>
  (r.kind === "conflict" || r.kind === "forbidden"
    ? runRefusal(r.code)
    : r.kind === "invalid" && Object.values(r.fields).includes("too_many_rows")
      ? exportRefusal("too_many_rows", "payments") // D-08
      : "") || failMessage(r);

export function RunStatus({ status }: { status: PayrollRun["status"] }) {
  const tone =
    status === "disbursed"
      ? "bg-ac-success-soft text-ac-success"
      : status === "approved"
        ? "bg-ac-surface-2 text-ac-fg-2"
        : status === "computed"
          ? "bg-ac-info-soft text-ac-info"
          : "bg-ac-warning-soft text-ac-warning";
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold whitespace-nowrap", tone)}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {STATUS_WORDS[status]}
    </span>
  );
}

/** Marks an off-cycle run in lists (IMP-092). */
export function OffCycleTag() {
  return <span className="ml-2 rounded-md bg-ac-surface-2 px-1.5 py-0.5 text-[11px] font-semibold text-ac-fg-2">Off-cycle</span>;
}

type Tab = "review" | "employees" | "changes" | "statutory";

export function PayrollRunPage({
  api,
  runId,
  canManage,
  canApprove,
  canExportBankAdvice = false,
  canExportReports = false,
  canManageAttendance = false,
  openUrl = (url) => window.location.assign(url),
}: {
  api: ApiClient;
  runId: string;
  canManage: boolean;
  canApprove: boolean;
  /** payroll.bank_advice.export for all branches (D-08): without it no bank advice is offered. */
  canExportBankAdvice?: boolean;
  /** payroll.reports.export (D-08): the register and the journal. */
  canExportReports?: boolean;
  /** UX-D-023 (D-80 (11)): attendance.manage for all branches unlocks and locks again the month's attendance. */
  canManageAttendance?: boolean;
  openUrl?: (url: string) => void;
}) {
  const [state, reload] = useLoad(() => getRun(api, runId), [api, runId]);
  const [lines, reloadLines] = useLoad(() => runLines(api, runId), [api, runId]);
  const [tab, setTab] = useState<Tab>("review");
  const [busy, setBusy] = useState<"compute" | "approve" | "paid" | "register" | "journal" | "bank" | null>(null);
  const [confirm, setConfirm] = useState<"approve" | "paid" | null>(null);
  const [offCycleOpen, setOffCycleOpen] = useState(false);
  const [unlockStep, setUnlockStep] = useState<"request" | "approve" | "decline" | null>(null);

  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the payroll run" />;
  if (state.kind === "not_found") return <EmptyState title="This payroll run doesn't exist">It may belong to another company, or the link is wrong.</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const run = state.data;
  const open = run.status === "draft" || run.status === "computed";
  const editable = canManage && open;
  const offCycle = run.kind === "off_cycle";
  // "November 2026 payroll", or an off-cycle run's own name.
  const title = offCycle ? (run.label ?? "Off-cycle run") : `${monthName(run.period)} payroll`;

  // Outcomes are toasts (D-68): one per action, loading first, then the outcome in place; a
  // refusal is an error toast that stays until dismissed.
  async function act(what: "compute" | "approve" | "paid") {
    setBusy(what);
    const id = toasts.loading({ title: what === "compute" ? "Computing the run…" : what === "approve" ? "Approving the run…" : "Marking the run paid…" }, `run-${what}`);
    const r = await (what === "compute" ? compute : what === "approve" ? approve : markPaid)(api, runId);
    setBusy(null);
    setConfirm(null);
    if (r.kind === "signed_out") return (toasts.dismiss(id), goToSignIn());
    if (r.kind !== "ok") {
      toasts.error({
        title: what === "compute" ? "Couldn't compute the run" : what === "approve" ? "Couldn't approve the run" : "Couldn't mark the run paid",
        description: refusal(r),
      }, `run-${what}`);
      reload();
      return;
    }
    toasts.success({
      title: what === "compute" ? "Run computed" : what === "approve" ? "Run approved" : "Run marked paid",
      description: what === "compute"
        ? "Computed. Review the problems and changes before approval."
        : what === "approve"
          ? offCycle
            ? "Approved. The run is locked."
            : "Approved. The month is locked."
          : "Marked paid. Employees can now see their payslips.",
    }, `run-${what}`);
    reload();
    reloadLines();
  }

  // The bank advice: the API fixes batch 1 on the first export and repeats the latest batch on
  // a retry; salaries released since make the next batch (IMP-090).
  async function saveBankAdvice() {
    setBusy("bank");
    const r = await bankAdvice(api, runId);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    const failed = "Bank advice wasn't generated. Nothing was exported and no file was sent to the bank.";
    if (r.kind !== "ok") {
      toasts.error({ title: "Bank advice not generated", description: `${failed} ${refusal(r)} You can try Bank advice again.` }, "run-bank");
      return;
    }
    // D-08: the API made the file, a private export file of the caller's, opened through a
    // 5-minute link. The batch is recorded even if the link fails: a retry repeats it.
    const later = (r.data.sequence ?? 1) > 1;
    toasts.success({
      title: "Bank advice saved",
      description: `Bank advice${later ? ` batch ${r.data.sequence}` : ""} saved as ${r.data.fileName}: ${r.data.count} ${r.data.count === 1 ? "payment" : "payments"}, ${money(r.data.total)}, batch ${r.data.reference}. Only you can download it; it is deleted after 24 hours.`,
    }, "run-bank");
    const l = await downloadLink(api, r.data.fileId);
    if (l.kind === "signed_out") return goToSignIn();
    if (l.kind === "ok" && isWebUrl(l.data.url)) return openUrl(l.data.url);
    toasts.error({ title: "The file didn't open", description: `The bank advice file did not open. ${failMessage(l.kind === "ok" ? { kind: "error" } : l)} You can try Bank advice again: it repeats the same batch.` });
  }

  // The register and the journal (D-08, Z-09b3b): the API makes each from the run's register, with
  // its checks, as a private export file of the caller's, opened through a 5-minute link.
  async function saveExport(what: "register" | "journal") {
    const word = what === "register" ? "Register" : "Journal";
    setBusy(what);
    const r = await exportPayrollReport(api, { report: what, runId });
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      toasts.error({
        title: `Couldn't export the ${what}`,
        description:
          r.kind === "conflict" && r.code === "not_approved"
            ? `The ${what} is ready once the run is approved.`
            : `Nothing was exported. ${exportFailure(r, "You need the payroll reports export permission to export. Ask an administrator.", "lines")} Try ${word} again.`,
      }, `run-${what}`);
      return;
    }
    toasts.success({
      title: `${word} saved`,
      description: `${word} saved as ${r.data.fileName}: ${r.data.rows} ${r.data.rows === 1 ? "row" : "rows"}. Only you can download it; it is deleted after 24 hours.`,
    }, `run-${what}`);
    const l = await downloadLink(api, r.data.fileId);
    if (l.kind === "signed_out") return goToSignIn();
    if (l.kind === "ok" && isWebUrl(l.data.url)) return openUrl(l.data.url);
    toasts.error({ title: "The file didn't open", description: `The ${what} file did not open. ${failMessage(l.kind === "ok" ? { kind: "error" } : l)} Try ${word} again.` });
  }

  // The lock chip's title, as the design's "November locked · unlock needs admin approval";
  // unlocking is asked for by payroll and decided by another approver (IMP-098).
  const locked = `${offCycle ? "Run" : monthName(run.period).split(" ")[0]} locked`;
  const lockTitle = open
    ? "Open for changes"
    : run.status === "disbursed"
      ? `${locked} · a paid run is corrected through arrears or an off-cycle run`
      : `${locked} · unlock needs an approver`;

  function unlocked(what: "request" | "approve" | "decline") {
    setUnlockStep(null);
    toasts.success({
      title: what === "request" ? "Unlock requested" : what === "approve" ? "Run unlocked" : "Unlock declined",
      description: what === "request"
        ? "Unlock requested. An approver who didn't ask decides it."
        : what === "approve"
          ? "Unlocked. The run is open for changes: compute it again, then approve."
          : "Unlock declined. The run stays locked.",
    });
    reload();
    reloadLines();
  }

  const checks = reviewChecks(run);
  const lineCount = lines.kind === "ok" ? lines.data.length : undefined;
  const approveBlock = !canApprove
    ? null
    : run.status !== "computed"
      ? null
      : run.youComputed
        ? "You computed this run, so someone else must approve it."
        : run.problems.length
          ? "Fix the problems under Review, then compute again."
          : run.inputsChanged.length
            ? "Inputs changed since this run was computed. Compute it again, then approve."
            : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Link href="/payroll" className="inline-flex w-fit items-center gap-1.5 text-[13px] text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
        <ArrowLeft aria-hidden="true" className="size-4" />
        All payroll runs
      </Link>

      <section className={cn(cardClass, "grid gap-4 p-5 shadow-sm")}>
        <div className="flex flex-wrap items-end gap-4">
          <div className="grid min-w-0 flex-[1_1_280px] gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[24px] leading-8 font-semibold tracking-tight text-ac-fg">{title}</h1>
              <span
                className={cn(
                  "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold",
                  open ? "bg-ac-info-soft text-ac-info" : "bg-ac-surface-2 text-ac-fg-2",
                )}
                title={lockTitle}
              >
                {open ? <LockKeyholeOpen aria-hidden="true" className="size-3.5" /> : <LockKeyhole aria-hidden="true" className="size-3.5" />}
                {open ? "Open for changes" : "Locked"}
              </span>
              <RunStatus status={run.status} />
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ac-muted">
              {/* UX-D-023 (D-80 (11)): the run's reference, PR-<period>-<nn>, first (.pr-meta L1008). */}
              <span className="inline-flex items-center gap-1.5 font-medium text-ac-fg-2 num">
                <Hash aria-hidden="true" className="size-3.5" />
                {run.reference}
              </span>
              {offCycle && <span>Off-cycle · {monthName(run.period)}</span>}
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays aria-hidden="true" className="size-3.5" />
                Pay date {formatDate(run.payDate)}
                {run.disbursedAt && ` · paid out ${formatDate(run.disbursedAt.slice(0, 10))}`}
              </span>
              {run.status !== "draft" && (
                <span className="inline-flex items-center gap-1.5">
                  <Users aria-hidden="true" className="size-3.5" />
                  {run.totals.employees} {run.totals.employees === 1 ? "employee" : "employees"}
                  {/* The branches the run's people belong to (.pr-meta L1008; UX-D-023), when the API counts them. */}
                  {run.counts.branches !== undefined && ` · ${run.counts.branches} ${run.counts.branches === 1 ? "branch" : "branches"}`}
                </span>
              )}
              {run.attendanceLock && (
                <AttendanceLockItem api={api} period={run.period} lock={run.attendanceLock} canManage={canManageAttendance} onChanged={reload} />
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <button type="button" className={buttonClass} disabled={busy !== null} onClick={() => setOffCycleOpen(true)}>
                <Plus aria-hidden="true" className="size-4" />
                Off-cycle
              </button>
            )}
            {canExportReports && (run.status === "approved" || run.status === "disbursed") && (
              <button
                type="button"
                className={buttonClass}
                disabled={busy !== null}
                aria-label="Register (CSV download)"
                onClick={() => saveExport("register")}
              >
                <Busy busy={busy === "register"} label="Downloading" icon={Download}>
                  Register
                </Busy>
              </button>
            )}
            {canExportReports && (run.status === "approved" || run.status === "disbursed") && (
              <button
                type="button"
                className={buttonClass}
                disabled={busy !== null}
                aria-label="Journal (CSV download)"
                onClick={() => saveExport("journal")}
              >
                <Busy busy={busy === "journal"} label="Downloading" icon={Download}>
                  Journal
                </Busy>
              </button>
            )}
            {canManage && canExportBankAdvice && (run.status === "approved" || run.status === "disbursed") && (
              <button
                type="button"
                className={buttonClass}
                disabled={busy !== null}
                aria-label="Bank advice (CSV download)"
                onClick={saveBankAdvice}
              >
                <Busy busy={busy === "bank"} label="Downloading" icon={Download}>
                  Bank advice
                </Busy>
              </button>
            )}
            {canManage && open && (
              <button type="button" className={run.status === "draft" ? primaryClass : buttonClass} disabled={busy !== null} onClick={() => act("compute")}>
                <Busy busy={busy === "compute"} label="Computing the run" icon={Calculator}>
                  {run.computedAt ? "Compute again" : "Compute"}
                </Busy>
              </button>
            )}
            {canApprove && run.status === "computed" && (
              <button
                type="button"
                className={primaryClass}
                disabled={busy !== null || approveBlock !== null}
                aria-describedby={approveBlock ? "approve-why" : undefined}
                onClick={() => setConfirm("approve")}
              >
                <Check aria-hidden="true" className="size-4" />
                Approve and lock
              </button>
            )}
            {canManage && run.status === "approved" && !run.unlock && (
              <button type="button" className={buttonClass} disabled={busy !== null} onClick={() => setUnlockStep("request")}>
                <LockKeyholeOpen aria-hidden="true" className="size-4" />
                Request unlock
              </button>
            )}
            {canManage && run.status === "approved" && (
              <button type="button" className={primaryClass} disabled={busy !== null} onClick={() => setConfirm("paid")}>
                <Banknote aria-hidden="true" className="size-4" />
                Mark paid
              </button>
            )}
          </div>
        </div>
        {approveBlock && (
          <p id="approve-why" className="text-[12.5px] text-ac-muted">
            {approveBlock}
          </p>
        )}
        <div role="tablist" aria-label="Run sections" className={cn(tabStripClass, "border-t border-b-0")}>
          {(
            [
              ["review", "Review", checks.length || undefined, "approve"],
              ["employees", "Employees", lineCount, "users"],
              ["changes", offCycle ? "One-time pay and holds" : "This month's changes", undefined, "sliders"],
              ["statutory", "Statutory", run.statutory.length || undefined, "rupee"],
            ] as const
          ).map(([id, label, n, icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`pane-${id}`}
              onClick={() => setTab(id)}
              className={tabClass(tab === id)}
            >
              <TabIcon icon={icon} />
              {label}
              {n !== undefined && <TabCount n={n} />}
            </button>
          ))}
        </div>
      </section>

      {run.unlock && run.status === "approved" && (
        <section
          aria-label="Unlock request"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-ac-warning/40 bg-ac-warning-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          <LockKeyholeOpen aria-hidden="true" className="size-4 shrink-0 text-ac-warning" />
          <p className="min-w-0 flex-[1_1_320px]">
            {run.unlock.youRequested ? "You" : run.unlock.requestedBy} asked to unlock this run on {formatDate(run.unlock.requestedAt.slice(0, 10))}:{" "}
            {run.unlock.reason}.{" "}
            <span className="text-ac-muted">
              {run.unlock.youRequested ? "Another approver decides it." : canApprove ? "Approving returns it to draft." : "An approver decides it."}
            </span>
          </p>
          {canApprove && !run.unlock.youRequested && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonClass} onClick={() => setUnlockStep("decline")}>
                Decline
              </button>
              <button type="button" className={primaryClass} onClick={() => setUnlockStep("approve")}>
                Approve unlock
              </button>
            </div>
          )}
        </section>
      )}

      <Steps run={run} />
      <Totals run={run} />

      <div role="tabpanel" id={`pane-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "review" && <Review run={run} checks={checks} onEmployees={() => setTab("employees")} />}
        {tab === "employees" && <Employees api={api} runId={runId} lines={lines} reload={reloadLines} computed={run.status !== "draft" || !!run.computedAt} />}
        {tab === "changes" && (
          <Changes
            api={api}
            runId={runId}
            editable={editable}
            canRelease={canApprove && !open}
            period={run.period}
            offCycle={offCycle}
            computed={run.status !== "draft"}
            lines={lines.kind === "ok" ? lines.data : []}
            onChanged={reload}
          />
        )}
        {tab === "statutory" && <Statutory run={run} />}
      </div>

      {confirm && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setConfirm(null)}
          title={confirm === "approve" ? `Approve ${title}?` : `Mark ${title} paid?`}
          description={
            confirm === "approve"
              ? `Net pay of ${money(run.totals.net)} for ${run.totals.employees} employees. Approval locks the ${offCycle ? "run" : "month"}: nothing in it can change afterwards.`
              : "Do this once the bank has paid the salaries. Employees then see their payslips."
          }
          submitLabel={confirm === "approve" ? "Approve and lock" : "Mark paid"}
          busy={busy !== null}
          onSubmit={() => act(confirm)}
        >
          {null}
        </FormDialog>
      )}
      {offCycleOpen && <OpenRunDialog api={api} offCycle suggested={run.period} onClose={() => setOffCycleOpen(false)} />}
      {unlockStep && (
        <UnlockDialog api={api} runId={runId} title={title} step={unlockStep} onClose={() => setUnlockStep(null)} onDone={() => unlocked(unlockStep)} />
      )}
    </div>
  );
}

/** Asking for, approving or declining the unlock of an approved run (IMP-098). */
function UnlockDialog({
  api,
  runId,
  title,
  step,
  onClose,
  onDone,
}: {
  api: ApiClient;
  runId: string;
  title: string;
  step: "request" | "approve" | "decline";
  onClose: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = step === "request" ? "reason" : "note";

  async function submit() {
    const why = text.trim();
    if (step !== "approve" && (why.length < 3 || why.length > 300)) return setError("Give a reason of 3 to 300 characters.");
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const r = await (step === "request" ? requestUnlock(api, runId, why) : step === "approve" ? approveUnlock(api, runId) : declineUnlock(api, runId, why));
    setBusy(false);
    if (r.kind === "ok") return onDone();
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid" && r.fields[field]) return setError("Give a reason of 3 to 300 characters.");
    setProblem(((r.kind === "conflict" || r.kind === "forbidden") && unlockRefusal(r.code)) || failMessage(r));
  }

  const copy = {
    request: {
      title: `Ask to unlock ${title}`,
      description: "An approver who didn't ask decides. If it is approved, the run returns to draft to be computed and approved again.",
      submit: "Request unlock",
    },
    approve: {
      title: `Unlock ${title}?`,
      description: "The run returns to draft. Compute it again, then it is approved again by someone who didn't compute it.",
      submit: "Unlock run",
    },
    decline: {
      title: "Decline the unlock?",
      description: "The run stays locked. Your reason is kept with the request.",
      submit: "Decline unlock",
    },
  }[step];

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={copy.title}
      description={copy.description}
      submitLabel={copy.submit}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {step === "approve" ? null : (
        <TextField
          label={step === "request" ? "Reason" : "Reason for declining"}
          value={text}
          error={error}
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
        />
      )}
    </FormDialog>
  );
}

function Steps({ run }: { run: PayrollRunDetail }) {
  return (
    <section className={cn(cardClass, "overflow-hidden shadow-sm")}>
      <ol aria-label="Payroll run progress" className="grid grid-cols-6 max-lg:grid-cols-3 max-sm:grid-cols-2">
        {runSteps(run).map((s, i) => (
          <li
            key={s.label}
            aria-current={s.state === "current" ? "step" : undefined}
            className={cn(
              "flex items-center gap-2.5 border-r border-b border-ac-border px-4 py-3.5 last:border-r-0",
              s.state === "current" && "bg-ac-primary-soft shadow-[inset_0_-2px_0_var(--color-ac-primary)]",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "grid size-[22px] shrink-0 place-items-center rounded-full border text-[11px] font-bold",
                s.state === "done"
                  ? "border-ac-primary bg-ac-primary text-ac-primary-fg"
                  : s.state === "current"
                    ? "border-ac-primary-soft-fg text-ac-primary-soft-fg"
                    : "border-ac-border-strong text-ac-muted",
              )}
            >
              {s.state === "done" ? <Check className="size-3" /> : i + 1}
            </span>
            <span className="min-w-0">
              <span className={cn("block text-[13px] text-ac-fg", s.state === "current" ? "font-semibold" : "font-medium")}>
                {s.label}
                <span className="sr-only">{s.state === "done" ? ", done" : s.state === "current" ? ", current step" : ""}</span>
              </span>
              <span className="block text-[11px] text-ac-muted">{s.sub}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Stat({ icon, tone, label, value, sub }: { icon: ReactNode; tone: string; label: string; value: string; sub: string }) {
  return (
    <div className="flex min-w-0 items-start gap-3 border-r border-b border-ac-border p-4 last:border-r-0">
      <span aria-hidden="true" className={cn("grid size-9 shrink-0 place-items-center rounded-lg", tone)}>
        {icon}
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className="text-[12px] text-ac-muted">{label}</span>
        <span className="text-[20px] leading-7 font-semibold text-ac-fg tabular-nums">{value}</span>
        <span className="text-[12px] text-ac-muted">{sub}</span>
      </span>
    </div>
  );
}

function Totals({ run }: { run: PayrollRunDetail }) {
  const t = run.totals;
  const none = run.status === "draft" && !run.computedAt;
  const v = (x: string) => (none ? "—" : money(x));
  return (
    <section aria-label="Run totals" className={cn(cardClass, "grid grid-cols-4 overflow-hidden shadow-sm max-lg:grid-cols-2 max-sm:grid-cols-1")}>
      <Stat icon={<IndianRupee className="size-4" />} tone="bg-ac-primary-soft text-ac-primary" label="Gross earnings" value={v(t.gross)} sub={`${t.employees} ${t.employees === 1 ? "employee" : "employees"}`} />
      <Stat icon={<Minus className="size-4" />} tone="bg-ac-warning-soft text-ac-warning" label="Employee deductions" value={v(t.deductions)} sub="EPF, ESI, PT, LWF, TDS and one-time deductions" />
      <Stat
        icon={<Wallet className="size-4" />}
        tone="bg-ac-success-soft text-ac-success"
        label="Net pay"
        value={v(t.net)}
        sub={paidToLine(t)}
      />
      <Stat icon={<Building className="size-4" />} tone="bg-ac-info-soft text-ac-info" label="Employer contributions" value={v(t.employerContributions)} sub="EPF, EPS, EDLI, PF admin, ESI and LWF" />
    </section>
  );
}

/** What each input category is called in the stale-run warning (IMP-101). */
const INPUT_NAMES: Record<PayrollRunDetail["inputsChanged"][number], string> = {
  people: "people in the run",
  salaries: "salaries",
  leave: "unpaid leave",
  bank: "bank accounts",
  tax_ids: "PAN or professional-tax exemptions",
  earlier_pay: "pay already approved this tax year",
  declarations: "tax declarations submitted",
  loans: "loans or advances approved or settled",
  claims: "reimbursement claims verified or paid",
  settings: "payroll settings",
};

const TONES: Record<ReviewCheck["tone"], string> = {
  error: "bg-ac-error-soft text-ac-error",
  warning: "bg-ac-warning-soft text-ac-warning",
  info: "bg-ac-info-soft text-ac-info",
};

function Review({ run, checks, onEmployees }: { run: PayrollRunDetail; checks: ReviewCheck[]; onEmployees: () => void }) {
  const [title, sub, tone] =
    run.status === "disbursed"
      ? ["Run paid", "Employees can see their payslips.", "success"]
      : run.status === "approved"
        ? ["Run approved · ready to pay", "Pay through the bank, then mark the run paid.", "success"]
        : run.status === "draft"
          ? run.computedAt
            ? ["Changed since the last compute", "Compute again to review the new figures.", "warning"]
            : ["Not computed yet", "Add this month's changes, then compute.", "warning"]
          : run.problems.length
            ? [`${run.problems.length} ${run.problems.length === 1 ? "problem" : "problems"} to fix before you can approve`, "Fix the employee's record or hold their salary, then compute again.", "error"]
            : run.inputsChanged.length
              ? ["Inputs changed since this run was computed", `Changed: ${run.inputsChanged.map((c) => INPUT_NAMES[c]).join(", ")}. Compute again before approving.`, "warning"]
              : ["Ready for approval", "Someone other than the person who computed it approves the run.", "success"];
  // UX-F-033: one icon per meaning: error, warning, success.
  const ToneIcon = tone === "error" ? CircleAlert : tone === "warning" ? TriangleAlert : CircleCheck;
  return (
    <div className="grid gap-4">
      <div
        role="status"
        className={cn(
          "flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3",
          tone === "error" ? "border-ac-error/30 bg-ac-error-soft" : tone === "warning" ? "border-ac-warning/30 bg-ac-warning-soft" : "border-ac-success/30 bg-ac-success-soft",
        )}
      >
        <ToneIcon aria-hidden="true" className={cn("size-5 shrink-0", tone === "error" ? "text-ac-error" : tone === "warning" ? "text-ac-warning" : "text-ac-success")} />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <strong className="text-[14px] text-ac-fg">{title}</strong>
          <small className="text-[12.5px] text-ac-fg-2">{sub}</small>
        </span>
        {run.status !== "draft" && (
          <button type="button" className={buttonClass} onClick={onEmployees}>
            See employees
          </button>
        )}
      </div>
      {checks.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 max-md:grid-cols-1" aria-label="Checks">
          {checks.map((c) => (
            <li key={c.tag} className={cn(cardClass, "flex items-start gap-3 p-4")}>
              <span className={cn("rounded-md px-2 py-0.5 text-[11px] font-bold", TONES[c.tone])}>{c.tag}</span>
              <span className="grid min-w-0 gap-0.5">
                <span className="text-[13px] font-semibold text-ac-fg">{c.text}</span>
                <span className="text-[12px] text-ac-muted">{c.sub}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <AfterCutoff run={run} />
    </div>
  );
}

/** Inputs recorded after the month's cutoff (IMP-163; owner decision 2026-12-16 item 8): listed for
 * review, not moved to the next month. */
function AfterCutoff({ run }: { run: PayrollRunDetail }) {
  if (!run.inputCutoff) return null;
  const late = run.afterCutoff;
  return (
    <section aria-labelledby="cutoff-h" className={cn(cardClass, "grid min-w-0 gap-3 p-4")}>
      <div className="grid gap-0.5">
        <h2 id="cutoff-h" className="text-[14px] font-semibold text-ac-fg">
          Inputs after the cutoff
        </h2>
        <p className="text-[12.5px] text-ac-muted">
          This month&apos;s inputs were due by {formatDate(run.inputCutoff)}. Anything recorded later is listed here for review; it is in this
          run, not moved to next month.
        </p>
      </div>
      {late.length === 0 ? (
        <p className="text-[13px] text-ac-fg-2">{run.computedAt ? "Nothing was recorded after the cutoff." : "Compute the run to see inputs recorded after the cutoff."}</p>
      ) : (
        <ul className="grid gap-2" aria-label="Inputs after the cutoff">
          {late.map((a) => (
            <li key={`${a.kind}-${a.employee.id}-${a.reference}-${a.recordedAt}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[13px]">
              <span className="font-semibold text-ac-fg">{a.employee.name}</span>
              <span className="font-mono text-[12px] text-ac-muted">{a.employee.code}</span>
              <span className="text-ac-fg">
                {afterCutoffKind(a.kind)} · {afterCutoffReference(a)}
              </span>
              <span className="text-[12px] text-ac-muted">recorded {formatDateTime(a.recordedAt, Intl.DateTimeFormat().resolvedOptions().timeZone)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Employees({
  api,
  runId,
  lines,
  reload,
  computed,
}: {
  api: ApiClient;
  runId: string;
  lines: ReturnType<typeof useLoad<PayrollRunLine[]>>[0];
  reload: () => void;
  computed: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<PayrollRunLine | null>(null);
  if (!computed) return <EmptyState title="No payslips yet">Compute the run to see each employee&apos;s pay.</EmptyState>;
  if (lines.kind === "loading") return <LoadingRows label="Loading employees" />;
  if (lines.kind !== "ok") return <ErrorState message={failMessage(lines)} onRetry={reload} />;
  const q = query.trim().toLowerCase();
  const shown = q ? lines.data.filter((l) => `${l.employee.name} ${l.employee.code} ${l.branch ?? ""}`.toLowerCase().includes(q)) : lines.data;
  return (
    <div className="grid gap-3">
      <TextField label="Find an employee" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, code or branch" className="max-w-[360px]" />
      {shown.length === 0 ? (
        <section className={cn(cardClass, "overflow-hidden")} aria-label="Employees in this run">
          <NoMatch title="No one matches">Try another name or code.</NoMatch>
        </section>
      ) : (
        <section className={cn(cardClass, "overflow-hidden")} aria-label="Employees in this run">
          <ScrollRegion label="Employees table">
            <table className="w-full min-w-[900px] border-collapse text-[13px]">
              <thead className="border-b border-ac-border bg-ac-surface-2">
                <tr>
                  <th scope="col" className={thClass}>Employee</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Paid days</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Gross</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Deductions</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Net pay</th>
                  <th scope="col" className={thClass}>Notes</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => (
                  <tr key={l.id} className="border-b border-ac-border last:border-0 hover:bg-ac-hover">
                    <td className={tdClass}>
                      <button
                        type="button"
                        className="grid text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                        onClick={() => setOpen(l)}
                      >
                        <span className="font-semibold text-ac-link hover:underline">{l.employee.name}</span>
                        <span className="text-[12px] text-ac-muted">
                          {l.employee.code}
                          {l.branch ? ` · ${l.branch}` : ""}
                        </span>
                        <span className="sr-only">, open pay</span>
                      </button>
                    </td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>
                      {days(l.paidDays)} of {l.periodDays}
                    </td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{l.problem === "no_salary" ? "—" : money(l.gross)}</td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{l.problem === "no_salary" ? "—" : money(l.deductions)}</td>
                    <td className={cn(tdClass, "text-right font-semibold tabular-nums")}>{l.problem === "no_salary" ? "—" : money(l.net)}</td>
                    <td className={tdClass}>
                      <span className="flex flex-wrap gap-1">
                        {l.problem && <span className="rounded-md bg-ac-error-soft px-1.5 py-0.5 text-[11px] font-semibold text-ac-error">{LINE_PROBLEM_WORDS[l.problem]}</span>}
                        {l.flags.map((f) => (
                          <span key={f} className="rounded-md bg-ac-surface-2 px-1.5 py-0.5 text-[11px] font-semibold text-ac-fg-2">
                            {FLAG_WORDS[f]}
                          </span>
                        ))}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </section>
      )}
      {open && <LineDetail api={api} runId={runId} line={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function LineDetail({ api, runId, line, onClose }: { api: ApiClient; runId: string; line: PayrollRunLine; onClose: () => void }) {
  const [state, reload] = useLoad(() => runLine(api, runId, line.id), [api, runId, line.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[560px]">
        <DialogTitle>{line.employee.name}</DialogTitle>
        <DialogDescription>
          {line.employee.code} · paid {days(line.paidDays)} of {line.periodDays} days
          {line.lopDays ? ` · ${days(line.lopDays)} days loss of pay` : ""}
        </DialogDescription>
        {state.kind === "loading" ? (
          <LoadingRows rows={3} label="Loading pay" />
        ) : state.kind !== "ok" ? (
          <ErrorState message={failMessage(state)} onRetry={reload} />
        ) : (
          <>
            <PayBreakdown
              items={state.data.items}
              parts={state.data.salaryParts}
              gross={state.data.gross}
              deductions={state.data.deductions}
              net={state.data.net}
              employer={[
                ["EPF (employer)", state.data.employer.epf],
                ["EPS", state.data.employer.eps],
                ["EDLI", state.data.employer.edli],
                ["PF admin charges", state.data.employer.pfAdmin],
                ["ESI (employer)", state.data.employer.esi],
                ["LWF (employer)", state.data.employer.lwf],
              ]}
              taxable={state.data.taxable}
              projected={state.data.projectedTaxable}
              perquisite={state.data.loanPerquisite}
            />
            {state.data.pfWages && <PfWages pf={state.data.pfWages} />}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The PF wages a line charged (IMP-187): both sides of a month whose ceiling changed, and the
 * government's 1.16% EPS base, kept for reconciliation and charged to no one. */
function PfWages({ pf }: { pf: NonNullable<PayrollRunLineDetail["pfWages"]> }) {
  if (pf.parts.length === 0 && /^0+(\.0+)?$/.test(pf.epf)) return null;
  const row = (name: string, value: string, strong = false) => (
    <tr key={name} className="border-b border-ac-border last:border-0">
      <th scope="row" className={cn("py-1.5 text-left text-ac-fg", strong ? "font-semibold" : "font-normal")}>
        {name}
      </th>
      <td className={cn("py-1.5 text-right text-ac-fg tabular-nums", strong && "font-semibold")}>{money(value)}</td>
    </tr>
  );
  return (
    <div className="grid gap-1.5">
      <table className="w-full border-collapse text-[13px]">
        <caption className="pb-1.5 text-left text-[12px] font-semibold tracking-wide text-ac-muted uppercase">PF wages</caption>
        <tbody>
          {pf.parts.map((p) => row(pfPartText(p), p.wages))}
          {row("EPF wages", pf.epf, pf.parts.length > 0)}
          {pf.epsGovernment != null && row("Central Government's EPS base (1.16%)", pf.epsGovernment)}
        </tbody>
      </table>
      {(pf.parts.length > 0 || pf.epsGovernment != null) && (
        <p className="text-[12px] text-ac-muted">
          {pf.parts.length > 0 && "The wage ceiling changed this month, so each side is paid on its calendar days. "}
          {pf.epsGovernment != null && "The government's EPS base is for reconciliation only and is not charged to anyone. "}
          Owner-approved; awaiting adviser confirmation.
        </p>
      )}
    </div>
  );
}

/** Earnings, deductions, net pay and the employer's share: shared with the payslip. */
export function PayBreakdown({
  items,
  gross,
  deductions,
  net,
  employer,
  taxable,
  projected,
  perquisite,
  parts = [],
  netBand,
}: {
  items: readonly { code: string; name: string; kind: "earning" | "deduction"; value: string }[];
  /** The salary revisions the month paid (Z-23e, D-16 (5)); shown when there are two or more. */
  parts?: readonly { from: string; to: string; paidDays: number; value: string | null }[];
  gross: string;
  deductions: string;
  net: string;
  employer: [string, string][];
  taxable: string;
  projected: string;
  /** The month's perquisite on loans from the company: in taxable pay, not paid (Z-25c, D-17 (7)). */
  perquisite?: string;
  /** The payslip's own net pay band (UX-D-005), drawn in place of the plain one. */
  netBand?: ReactNode;
}) {
  const group = (kind: "earning" | "deduction") => items.filter((i) => i.kind === kind);
  const table = (caption: string, rows: { code: string; name: string; value: string }[], total: [string, string]) => (
    <table className="w-full border-collapse text-[13px]">
      <caption className="pb-1 text-left text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">{caption}</caption>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td className="py-2 text-ac-muted">None</td>
          </tr>
        ) : (
          rows.map((i) => (
            <tr key={`${i.code} ${i.name}`} className="border-b border-ac-border">
              <th scope="row" className="py-2 text-left font-normal text-ac-fg">
                {i.name}
              </th>
              <td className="py-2 text-right text-ac-fg tabular-nums">{money(i.value)}</td>
            </tr>
          ))
        )}
        <tr>
          <th scope="row" className="py-2 text-left font-semibold text-ac-fg">
            {total[0]}
          </th>
          <td className="py-2 text-right font-semibold text-ac-fg tabular-nums">{money(total[1])}</td>
        </tr>
      </tbody>
    </table>
  );
  const shown = employer.filter(([, v]) => !/^0+(\.0+)?$/.test(v));
  return (
    <div className="grid gap-5">
      {/* UX-D-004 (Payslips.dc.html L1310-1317): the 260px auto-fit columns, 32px apart. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] items-start gap-x-8 gap-y-5">
        {table("Earnings", group("earning"), ["Gross earnings", gross])}
        {table("Deductions", group("deduction"), ["Total deductions", deductions])}
      </div>
      {parts.length > 1 && (
        <div className="grid gap-1.5">
          <table className="w-full border-collapse text-[13px]">
            <caption className="pb-1.5 text-left text-[12px] font-semibold tracking-wide text-ac-muted uppercase">Salary in parts</caption>
            <tbody>
              {parts.map((p) => (
                <tr key={p.from} className="border-b border-ac-border">
                  <th scope="row" className="py-1.5 text-left font-normal text-ac-fg">
                    {`${formatDate(p.from)} to ${formatDate(p.to)} · ${p.paidDays} ${p.paidDays === 1 ? "day" : "days"} paid`}
                  </th>
                  <td className="py-1.5 text-right text-ac-fg tabular-nums">{p.value == null ? "—" : money(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[12px] text-ac-muted">The salary changed during the month, so each revision paid its own part.</p>
        </div>
      )}
      {netBand ?? (
        <div className="flex items-center justify-between rounded-lg bg-ac-primary-soft px-4 py-3">
          <span className="text-[14px] font-semibold text-ac-primary-soft-fg">Net pay</span>
          <span className="text-[20px] font-semibold text-ac-primary-soft-fg tabular-nums">{money(net)}</span>
        </div>
      )}
      {/* The company's share, with how the tax is worked out beside it. */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] items-start gap-x-8 gap-y-4">
        {shown.length > 0 && (
          <table className="w-full border-collapse text-[13px]">
            <caption className="pb-1.5 text-left text-[12px] font-semibold tracking-wide text-ac-muted uppercase">Paid by the company, on top</caption>
            <tbody>
              {shown.map(([name, value]) => (
                <tr key={name} className="border-b border-ac-border last:border-0">
                  <th scope="row" className="py-1.5 text-left font-normal text-ac-fg">
                    {name}
                  </th>
                  <td className="py-1.5 text-right text-ac-fg tabular-nums">{money(value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="text-[12px] text-ac-muted">
          Taxable pay this month {money(taxable)}
          {perquisite && paise(perquisite) > 0n ? `, which includes ${money(perquisite)} perquisite on loans from the company, taxed and not paid` : ""}. Income tax is worked out on a projected taxable salary of {money(projected)} for the tax year (provisional rules).
        </p>
      </div>
    </div>
  );
}

function Statutory({ run }: { run: PayrollRunDetail }) {
  if (run.statutory.length === 0)
    return <EmptyState title="Nothing to deposit yet">{run.status === "draft" ? "Compute the run to see what is due." : "No statutory amounts this month."}</EmptyState>;
  return (
    <section className={cn(cardClass, "overflow-hidden")} aria-label="Statutory dues">
      <ScrollRegion label="Statutory dues table">
        <table className="w-full min-w-[760px] border-collapse text-[13px]">
          <thead className="border-b border-ac-border bg-ac-surface-2">
            <tr>
              <th scope="col" className={thClass}>Deposit</th>
              <th scope="col" className={cn(thClass, "text-right")}>Employees</th>
              <th scope="col" className={cn(thClass, "text-right")}>Employee share</th>
              <th scope="col" className={cn(thClass, "text-right")}>Employer share</th>
              <th scope="col" className={cn(thClass, "text-right")}>Total</th>
              <th scope="col" className={thClass}>Due by</th>
            </tr>
          </thead>
          <tbody>
            {run.statutory.map((s) => (
              <tr key={s.code} className="border-b border-ac-border last:border-0">
                <th scope="row" className={cn(tdClass, "text-left font-semibold text-ac-fg")}>
                  {STATUTORY_WORDS[s.code]}
                </th>
                <td className={cn(tdClass, "text-right tabular-nums")}>{s.employees}</td>
                <td className={cn(tdClass, "text-right tabular-nums")}>{money(s.employeeShare)}</td>
                <td className={cn(tdClass, "text-right tabular-nums")}>{money(s.employerShare)}</td>
                <td className={cn(tdClass, "text-right font-semibold tabular-nums")}>{money(s.total)}</td>
                <td className={tdClass}>{s.dueBy ? formatDate(s.dueBy) : "Depends on the state"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">Due dates are provisional defaults; confirm them before filing.</p>
    </section>
  );
}

type Sub = "variable" | "lop" | "holds";

function Changes({
  api,
  runId,
  editable,
  canRelease,
  period,
  offCycle,
  computed,
  lines,
  onChanged,
}: {
  api: ApiClient;
  runId: string;
  editable: boolean;
  /** An approver on a locked run: held salaries can be released for payment (IMP-090). */
  canRelease: boolean;
  period: string;
  /** An off-cycle run (IMP-092): one-time pay and holds only, people from the payroll employee list. */
  offCycle: boolean;
  /** Computed since its last change, so it can be compared with the month before (IMP-091). */
  computed: boolean;
  lines: PayrollRunLine[];
  onChanged: () => void;
}) {
  const [state, reload] = useLoad(() => runInputs(api, runId), [api, runId]);
  const [view, setView] = useState<Sub | "arrears" | "variance">("variable");
  // Arrears and the comparison are worked out by the API: nothing to add by hand.
  const worked = view === "arrears" || view === "variance";
  const sub: Sub = view === "arrears" || view === "variance" ? "variable" : view;
  const [adding, setAdding] = useState(false);
  const [releasing, setReleasing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  // An off-cycle run has no lines until someone is paid in it, so its people come from the
  // payroll employee list (audited), filtered to those employed in the month.
  const [staff] = useLoad(
    () => (offCycle ? payrollEmployees(api) : Promise.resolve({ kind: "ok" as const, data: [] })),
    [api, offCycle],
  );
  const people = useMemo(() => {
    const from = offCycle
      ? staff.kind === "ok"
        ? staff.data.filter((e) => employedIn(period, e.joiningDate, e.exitDate ?? null)).map((e) => ({ id: e.id, name: e.name, code: e.code }))
        : []
      : lines.map((l) => l.employee);
    return [...from].sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ value: p.id, label: `${p.name} · ${p.code}` }));
  }, [offCycle, staff, period, lines]);

  if (state.kind === "loading") return <LoadingRows label="Loading this month's changes" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const inputs = state.data;

  async function remove(id: string, fn: () => ReturnType<typeof release>) {
    setRemoving(id);
    const r = await fn();
    setRemoving(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't remove the change", description: refusal(r) });
    reload();
    onChanged();
  }

  const counts: Record<Sub | "arrears", number> = {
    variable: inputs.variable.length,
    arrears: inputs.arrears.length,
    lop: inputs.lossOfPay.length,
    holds: inputs.holds.length,
  };
  const addLabel = { variable: "Add one-time pay", lop: "Record loss of pay", holds: "Hold a salary" }[sub];

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Kind of change" className="inline-flex rounded-lg border border-ac-border bg-ac-card p-0.5">
          {(
            [
              ["variable", "One-time pay"],
              ...(offCycle ? [] : ([["arrears", "Arrears"], ["lop", "Loss of pay"]] as const)),
              ["holds", "On hold"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={pillClass(view === id)}>
              {label} <span className="tabular-nums">{counts[id]}</span>
            </button>
          ))}
          {!offCycle && (
            <button type="button" aria-pressed={view === "variance"} onClick={() => setView("variance")} className={pillClass(view === "variance")}>
              Variance vs {shortMonth(previousPeriod(period)).slice(0, 3)}
            </button>
          )}
        </div>
        {editable && !worked && (
          <button type="button" className={primaryClass} onClick={() => setAdding(true)} disabled={people.length === 0}>
            {addLabel}
          </button>
        )}
      </div>
      {view === "variance" && <Variance api={api} runId={runId} period={period} computed={computed} />}
      {/* UX-F-044: the employees load behind a row placeholder, not a line of text. */}
      {editable && !worked && people.length === 0 && offCycle && staff.kind === "loading" && <LoadingRows rows={1} label="Loading employees" />}
      {editable && !worked && people.length === 0 && !(offCycle && staff.kind === "loading") && (
        <p className="text-[12.5px] text-ac-muted">
          {!offCycle
            ? "Compute the run once to list its employees, then record changes."
            : staff.kind === "forbidden"
              ? "Choosing people for an off-cycle run needs access to employee salaries. Ask your organisation administrator."
              : staff.kind === "ok"
                ? "No one was employed in this month."
                : staff.kind === "loading"
                  ? null
                  : `Employees could not be loaded. ${failMessage(staff)}`
          }
        </p>
      )}
      {!editable && !worked && (
        <p className="text-[12.5px] text-ac-muted">
          {canRelease
            ? `This ${offCycle ? "run" : "month"} is locked. A held salary can still be released: it is paid in the next bank advice batch.`
            : `This ${offCycle ? "run" : "month"} is locked, or you can only view it.`}
        </p>
      )}

      {view === "variable" &&
        (inputs.variable.length === 0 ? (
          <EmptyState title={offCycle ? "No one-time pay yet" : "No one-time pay this month"}>
            {offCycle ? "Add the bonus or correction for each person paid in this run." : "Bonuses, incentives or one-time deductions. They are not prorated."}
          </EmptyState>
        ) : (
          <InputTable
            head={["Employee", "Component", "Amount", "Note"]}
            rows={inputs.variable.map((v) => ({
              id: v.id,
              cells: [
                v.employee.name,
                `${v.component.name} (${v.component.kind === "earning" ? "earning" : "deduction"})`,
                money(v.value),
                v.note ?? "—",
              ],
              remove: editable ? () => remove(v.id, () => removeVariable(api, runId, v.id)) : undefined,
              label: `Remove ${v.component.name} for ${v.employee.name}`,
            }))}
            removing={removing}
          />
        ))}
      {view === "arrears" && <ArrearsList period={period} arrears={inputs.arrears} />}
      {view === "lop" &&
        (inputs.lossOfPay.length === 0 ? (
          <EmptyState title="No loss of pay this month">Approved unpaid leave is counted when the run is computed. Enter other absences here.</EmptyState>
        ) : (
          <InputTable
            name="Loss of pay"
            head={["Employee", "Unpaid leave", "Entered", "Total"]}
            rows={inputs.lossOfPay.map((l) => ({
              id: l.employee.id,
              cells: [
                l.employee.name,
                l.leave.length === 0
                  ? "—"
                  : l.leave.map((x) => (
                      <span key={`${x.startDate}-${x.endDate}-${x.leaveType}`} className="block">
                        {unpaidLeaveText(x)}
                      </span>
                    )),
                l.days > 0 ? days(l.days) : "—",
                days(l.days + l.leaveDays),
              ],
              remove: editable && l.days > 0 ? () => remove(`lop-${l.employee.id}`, () => clearLossOfPay(api, runId, l.employee.id)) : undefined,
              removeId: `lop-${l.employee.id}`,
              label: `Clear entered loss of pay for ${l.employee.name}`,
            }))}
            removing={removing}
          />
        ))}
      {view === "holds" &&
        (inputs.holds.length === 0 ? (
          <EmptyState title="No salaries on hold">A held salary is computed and taxed, but not paid.</EmptyState>
        ) : (
          <InputTable
            head={["Employee", "Reason", "Since", "Status"]}
            rows={inputs.holds.map((h) => ({
              id: h.employee.id,
              cells: [
                h.employee.name,
                h.reason,
                formatDate(h.createdAt.slice(0, 10)),
                h.release ? `Released ${formatDate(h.release.releasedAt.slice(0, 10))} by ${h.release.releasedBy}: ${h.release.reason}` : "Held",
              ],
              ...(editable
                ? {
                    remove: () => remove(`hold-${h.employee.id}`, () => release(api, runId, h.employee.id)),
                    removeId: `hold-${h.employee.id}`,
                    label: `Remove the hold on ${h.employee.name}'s salary`,
                    removeText: "Remove hold",
                  }
                : canRelease && !h.release
                  ? {
                      remove: () => setReleasing({ id: h.employee.id, name: h.employee.name }),
                      label: `Release ${h.employee.name}'s salary for payment`,
                      removeText: "Release",
                      tone: "neutral" as const,
                    }
                  : { label: "" }),
            }))}
            removing={removing}
          />
        ))}

      {releasing && (
        <ReleaseHeld
          api={api}
          runId={runId}
          employee={releasing}
          onClose={() => setReleasing(null)}
          onReleased={() => {
            toasts.success({ title: "Salary released", description: `${releasing.name}'s salary is released. It is paid in the next bank advice batch.` });
            setReleasing(null);
            reload();
            onChanged();
          }}
        />
      )}
      {adding && (
        <AddChange
          api={api}
          runId={runId}
          kind={sub}
          people={people}
          inputs={inputs}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
            onChanged();
          }}
        />
      )}
    </div>
  );
}

const pillClass = (on: boolean) =>
  cn(
    "h-8 rounded-md px-3 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
    on ? "bg-ac-primary-soft font-semibold text-ac-primary-soft-fg" : "text-ac-muted hover:text-ac-fg",
  );

const VARIANCE_WORDS: Record<PayrollRunVariance["categories"][number]["kind"], string> = {
  joiners: "New joiners",
  revisions: "Salary revisions",
  variable: "One-time pay",
  arrears: "Arrears",
  paid_days: "Loss of pay and part months",
  leavers: "Leavers",
};

/** The run against the approved month before (PAY-005, IMP-091; the design's "Variance vs
 * Oct"). The API splits the change; the bars only show each cause's size against the largest. */
function Variance({ api, runId, period, computed }: { api: ApiClient; runId: string; period: string; computed: boolean }) {
  if (!computed) return <EmptyState title="Not computed yet">{`Compute the run to compare it with ${monthName(previousPeriod(period))}.`}</EmptyState>;
  return <VarianceView api={api} runId={runId} period={period} />;
}

function VarianceView({ api, runId, period }: { api: ApiClient; runId: string; period: string }) {
  const before = monthName(previousPeriod(period));
  const [state, reload] = useLoad(() => runVariance(api, runId), [api, runId]);
  if (state.kind === "loading") return <LoadingRows rows={3} label={`Comparing with ${before}`} />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const v = state.data;
  if (!v.previous || !v.change) return <EmptyState title="Nothing to compare with">{`${before} has no approved payroll run.`}</EmptyState>;
  const fall = v.change.startsWith("-");
  const size = (s: string) => Math.abs(Number(s));
  const largest = Math.max(...v.categories.map((c) => size(c.value)), 0);
  const tiles = [
    { k: `${monthName(v.previous.period).split(" ")[0]} gross`, value: money(v.previous.gross), tone: "text-ac-fg" },
    { k: `${monthName(v.period).split(" ")[0]} gross`, value: money(v.gross), tone: "text-ac-fg" },
    {
      k: "Change",
      value: `${signedMoney(v.change)}${changePercent(v.change, v.previous.gross) ? ` (${changePercent(v.change, v.previous.gross)})` : ""}`,
      tone: fall ? "text-ac-error" : signedMoney(v.change) === "₹0" ? "text-ac-fg-2" : "text-ac-success",
    },
  ];
  return (
    <section className={cn(cardClass, "overflow-hidden")}>
      <ul aria-label={`Gross pay against ${before}`} className="grid grid-cols-1 sm:grid-cols-3">
        {tiles.map((t) => (
          <li key={t.k} className="border-b border-ac-border px-5 py-3 sm:border-r sm:last:border-r-0">
            <div className="text-[12px] text-ac-muted">{t.k}</div>
            <div className={cn("text-[18px] font-bold tabular-nums", t.tone)}>{t.value}</div>
          </li>
        ))}
      </ul>
      <ScrollRegion label="Causes of the change">
        <table aria-label="Causes of the change" className="w-full min-w-[560px] border-collapse text-[13px]">
          <thead className="sr-only">
            <tr>
              <th scope="col">Cause</th>
              <th scope="col">People</th>
              <th scope="col">Share of the largest cause</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {v.categories.map((c) => {
              const down = c.value.startsWith("-") && size(c.value) > 0;
              const width = largest > 0 ? Math.round((size(c.value) / largest) * 100) : 0;
              return (
                <tr key={c.kind} className="border-t border-ac-border first:border-t-0">
                  <td className="w-[45%] px-5 py-2.5 font-semibold">{VARIANCE_WORDS[c.kind]}</td>
                  <td className="w-[110px] px-3 py-2.5 text-ac-fg-2 tabular-nums">{`${c.people} ${c.people === 1 ? "person" : "people"}`}</td>
                  <td className="px-3 py-2.5">
                    <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-ac-surface-2">
                      <span className={cn("block h-full rounded-full transition-[width] duration-(--duration-slow) ease-(--ease-out) motion-reduce:transition-none", down ? "bg-ac-error" : "bg-ac-success")} style={{ width: `${width}%` }} />
                    </span>
                  </td>
                  <td className={cn("w-[130px] px-5 py-2.5 text-right font-semibold tabular-nums", down ? "text-ac-error" : size(c.value) > 0 ? "text-ac-success" : "text-ac-fg-2")}>
                    {signedMoney(c.value)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollRegion>
      <p className="border-t border-ac-border px-5 py-2.5 text-[12px] text-ac-muted">
        Each employee&apos;s change is split by its cause, so the rows add up to the change in gross. Reimbursements are not paid through
        payroll runs yet, so they have no row.
      </p>
    </section>
  );
}

/** Arrears the run pays for earlier months (PAY-005, IMP-093; the design's "Arrears" tab). */
function ArrearsList({ period, arrears }: { period: string; arrears: PayrollRunInputs["arrears"] }) {
  return (
    <>
      {arrears.length === 0 ? (
        <EmptyState title="No arrears this month">
          Arrears appear here when a salary revision saved after a month was approved takes effect from that month or earlier.
        </EmptyState>
      ) : (
        <section className={cn(cardClass, "overflow-hidden")}>
          <ScrollRegion label="Arrears table">
            <table aria-label="Arrears" className="w-full min-w-[760px] border-collapse text-[13px]">
              <thead className="border-b border-ac-border bg-ac-surface-2">
                <tr>
                  {["Employee", "Revision", "Worked out", "Amount", "Tax year"].map((h) => (
                    <th key={h} scope="col" className={thClass}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {arrears.map((a) => {
                  const tag = arrearsTaxYear(period, a.months);
                  return (
                    <tr key={a.employee.id} className="border-b border-ac-border last:border-0">
                      <td className={cn(tdClass, "font-semibold text-ac-fg")}>{a.employee.name}</td>
                      <td className={tdClass}>{`Saved ${formatDate(a.recordedAt.slice(0, 10))}, effective ${formatDate(a.effectiveFrom)}`}</td>
                      <td className={tdClass}>{arrearsCalc(a.months)}</td>
                      <td className={cn(tdClass, "font-bold tabular-nums")}>{money(a.value)}</td>
                      <td className={tdClass}>
                        <span
                          className={cn(
                            "inline-flex h-[22px] items-center rounded-full px-2 text-[12px] font-semibold",
                            tag.startsWith("Earlier") ? "bg-ac-info-soft text-ac-info" : "bg-ac-surface-2 text-ac-fg-2",
                          )}
                        >
                          {tag}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
        </section>
      )}
      <p className="text-[12px] text-ac-muted">
        Arrears are worked out when the run is computed, from a salary revision saved with an earlier effective date, and paid as an earning
        for each month, named with the month and its tax year. Arrears for an earlier tax year can reduce the employee&apos;s tax through relief under section 89, which
        they claim with Form 10E before filing their return. A revision that lowers pay for months already paid is recovered as
        &ldquo;Excess salary recovered&rdquo;, at most half the net pay a month; the rest is recovered in later runs.
      </p>
    </>
  );
}

function InputTable({
  name,
  head,
  rows,
  removing,
}: {
  name?: string;
  head: string[];
  rows: { id: string; cells: ReactNode[]; remove?: () => void; removeId?: string; label: string; removeText?: string; tone?: "neutral" }[];
  removing: string | null;
}) {
  const canRemove = rows.some((r) => r.remove);
  return (
    <section className={cn(cardClass, "overflow-hidden")}>
      <ScrollRegion label="Changes table">
        <table aria-label={name} className="w-full min-w-[640px] border-collapse text-[13px]">
          <thead className="border-b border-ac-border bg-ac-surface-2">
            <tr>
              {head.map((h) => (
                <th key={h} scope="col" className={thClass}>
                  {h}
                </th>
              ))}
              {canRemove && (
                <th scope="col" className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-ac-border last:border-0">
                {r.cells.map((c, i) => (
                  <td key={i} className={cn(tdClass, i === 0 && "font-semibold text-ac-fg")}>
                    {c}
                  </td>
                ))}
                {canRemove && (
                  <td className={cn(tdClass, "text-right")}>
                    {r.remove && (
                      r.removeText ? (
                        <button type="button" className={r.tone === "neutral" ? buttonClass : dangerClass} aria-label={r.label} disabled={removing !== null} onClick={r.remove}>
                          <Busy busy={removing === (r.removeId ?? r.id)} label="Removing">
                            {r.removeText}
                          </Busy>
                        </button>
                      ) : (
                        // UX-F-032, UX-F-051: an icon-only remove has its tooltip, and its icon turns into the spinner.
                        <IconTip tip={r.label}>
                          <button type="button" className={r.tone === "neutral" ? buttonClass : dangerClass} aria-label={r.label} disabled={removing !== null} onClick={r.remove}>
                            <Busy busy={removing === (r.removeId ?? r.id)} label="Removing" icon={Trash2}>
                              {null}
                            </Busy>
                          </button>
                        </IconTip>
                      )
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  );
}

function AddChange({
  api,
  runId,
  kind,
  people,
  inputs,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  runId: string;
  kind: Sub;
  people: { value: string; label: string }[];
  inputs: PayrollRunInputs;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [comps] = useLoad(() => (kind === "variable" ? components(api) : Promise.resolve({ kind: "ok" as const, data: [] })), [api, kind]);
  const [employeeId, setEmployeeId] = useState("");
  const [componentId, setComponentId] = useState("");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [dayCount, setDayCount] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const active = comps.kind === "ok" ? comps.data.filter((c) => c.active) : [];

  async function submit() {
    const e: Record<string, string> = {};
    if (!employeeId) e.employeeId = "Choose the employee.";
    if (kind === "variable") {
      if (!componentId) e.componentId = "Choose the component.";
      if (!/^\d{1,10}(\.\d{1,2})?$/.test(value) || Number(value) <= 0) e.value = "Enter an amount in rupees, more than zero.";
      if (note.length > 200) e.note = "Keep the note to 200 characters.";
    } else if (kind === "lop") {
      const n = Number(dayCount);
      if (!dayCount || Number.isNaN(n) || n <= 0 || n > 31 || (n * 2) % 1 !== 0) e.days = "Enter days in halves, from 0.5 to 31.";
    } else if (reason.trim().length < 3 || reason.trim().length > 300) e.reason = "Give a reason of 3 to 300 characters.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const r =
      kind === "variable"
        ? await addVariable(api, runId, { employeeId, componentId, value: Number(value).toFixed(2), note: note.trim() || null })
        : kind === "lop"
          ? await setLossOfPay(api, runId, employeeId, Number(dayCount))
          : await hold(api, runId, employeeId, reason.trim());
    setBusy(false);
    if (r.kind === "ok") return onSaved();
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const f = r.fields;
      setErrors({
        employeeId: f.employeeId ? "This employee isn't employed in the month." : undefined,
        componentId: f.componentId ? "Choose an active component." : undefined,
        value: f.value ? "Enter a valid amount." : undefined,
        days: f.days ? "More days than the employee was employed this month." : undefined,
        reason: f.reason ? "Give a reason of 3 to 300 characters." : undefined,
      });
      if (!Object.values(f).length) setProblem(failMessage(r));
      return;
    }
    setProblem(refusal(r));
  }

  const title = { variable: "Add one-time pay", lop: "Record loss of pay", holds: "Hold a salary" }[kind];
  const existing = kind === "lop" ? new Set(inputs.lossOfPay.filter((l) => l.days > 0).map((l) => l.employee.id)) : kind === "holds" ? new Set(inputs.holds.map((h) => h.employee.id)) : null;

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={
        kind === "variable"
          ? "Added to this month only, and not prorated."
          : kind === "lop"
            ? "Unpaid days this month, in halves. Recording again replaces the days."
            : "The salary is computed and taxed, but not paid to the bank."
      }
      submitLabel="Save"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <SelectField
        label="Employee"
        value={employeeId}
        error={errors.employeeId}
        onChange={(e) => setEmployeeId(e.target.value)}
        options={[
          { value: "", label: "Choose an employee" },
          ...people.map((p) => (existing?.has(p.value) ? { ...p, label: `${p.label} (recorded)` } : p)),
        ]}
      />
      {kind === "variable" &&
        (comps.kind === "loading" ? (
          <LoadingRows rows={1} label="Loading components" />
        ) : comps.kind !== "ok" ? (
          <p role="alert" className="text-[13px] text-ac-error">
            Salary components could not be loaded. {failMessage(comps)}
          </p>
        ) : (
          <SelectField
            label="Component"
            value={componentId}
            error={errors.componentId}
            onChange={(e) => setComponentId(e.target.value)}
            options={[
              { value: "", label: "Choose a component" },
              ...active.map((c) => ({ value: c.id, label: `${c.name} (${c.kind === "earning" ? "earning" : "deduction"})` })),
            ]}
          />
        ))}
      {kind === "variable" && (
        <>
          <TextField label="Amount (₹)" inputMode="decimal" value={value} error={errors.value} onChange={(e) => setValue(e.target.value)} />
          <TextField label="Note (optional)" value={note} error={errors.note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </>
      )}
      {kind === "lop" && (
        <TextField label="Days" inputMode="decimal" value={dayCount} error={errors.days} hint="For example 2 or 1.5." onChange={(e) => setDayCount(e.target.value)} />
      )}
      {kind === "holds" && <TextField label="Reason" value={reason} error={errors.reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}
    </FormDialog>
  );
}

/** Releasing a salary held in a locked run, with a reason (IMP-090). */
function ReleaseHeld({
  api,
  runId,
  employee,
  onClose,
  onReleased,
}: {
  api: ApiClient;
  runId: string;
  employee: { id: string; name: string };
  onClose: () => void;
  onReleased: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const why = reason.trim();
    if (why.length < 3 || why.length > 300) return setError("Give a reason of 3 to 300 characters.");
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const r = await releaseHeld(api, runId, employee.id, why);
    setBusy(false);
    if (r.kind === "ok") return onReleased();
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid" && r.fields.reason) return setError("Give a reason of 3 to 300 characters.");
    setProblem(
      r.kind === "forbidden" && r.code === "maker_checker" ? "You computed this run, so another approver releases its held salaries." : refusal(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Release ${employee.name}'s salary`}
      description="It is paid in the next bank advice batch. The payslip and the run's totals stay as approved."
      submitLabel="Release salary"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Reason" value={reason} error={error} maxLength={300} onChange={(e) => setReason(e.target.value)} />
    </FormDialog>
  );
}

/** UX-D-023 (D-80 (11); 00277): an approved monthly run's month is locked for attendance
 * corrections from the approval ("Attendance locked 26 Nov", .pr-meta L1011). HR with
 * attendance.manage for all branches unlocks it with a reason, and locks it again; the outcome is a
 * toast and the header is read again in place. */
function AttendanceLockItem({
  api,
  period,
  lock,
  canManage,
  onChanged,
}: {
  api: ApiClient;
  period: string;
  lock: NonNullable<Schemas["PayrollRunDetail"]["attendanceLock"]>;
  canManage: boolean;
  onChanged: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const month = monthName(period);
  const link = "inline-flex items-center rounded-sm font-medium text-ac-link outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50";

  async function unlock() {
    if (!reason.trim()) return setError("Give the reason for unlocking.");
    setError(undefined);
    setProblem(null);
    setBusy(true);
    const r = await unlockAttendance(api, period, reason.trim());
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(lockProblem(r));
    setAsking(false);
    setReason("");
    toasts.success({ title: "Attendance unlocked", description: `${month} attendance can be corrected again until you lock it.` });
    onChanged();
  }
  async function relock() {
    setBusy(true);
    const r = await relockAttendance(api, period);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't lock attendance again", description: lockProblem(r) });
    toasts.success({ title: "Attendance locked again", description: `No corrections for ${month} until it is unlocked.` });
    onChanged();
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Clock aria-hidden="true" className="size-3.5" />
      {lock.unlock ? (
        <span title={lock.unlock.reason}>{`Attendance unlocked by ${lock.unlock.unlockedBy ?? "HR"}`}</span>
      ) : (
        <span>{`Attendance locked ${formatDate(lock.lockedAt.slice(0, 10))}`}</span>
      )}
      {canManage && <span aria-hidden="true">·</span>}
      {canManage &&
        (lock.unlock ? (
          <button type="button" className={link} aria-disabled={busy || undefined} onClick={() => !busy && void relock()}>
            Lock again
          </button>
        ) : (
          <button type="button" className={link} onClick={() => setAsking(true)}>
            Unlock attendance
          </button>
        ))}
      {asking && (
        <FormDialog
          open
          onOpenChange={(o) => {
            if (!o) {
              setAsking(false);
              setError(undefined);
              setProblem(null);
            }
          }}
          title={`Unlock ${month} attendance`}
          description="Corrections for the month's days can be asked for and approved again until you lock it. Payroll already approved is not changed. Recorded in the audit log."
          submitLabel="Unlock"
          busy={busy}
          problem={problem}
          onSubmit={() => void unlock()}
        >
          <TextAreaField label="Reason" value={reason} onChange={setReason} error={error} maxLength={300} rows={3} required />
        </FormDialog>
      )}
    </span>
  );
}

function lockProblem(f: Fail): string {
  if (f.kind === "conflict" && f.code === "not_locked") return "This month's attendance is not locked: no payroll is approved for it, or it is already unlocked. Refresh the page.";
  if (f.kind === "conflict" && f.code === "not_unlocked") return "This month's attendance is not unlocked. Refresh the page.";
  if (f.kind === "forbidden") return "Only HR with attendance rights for every branch can do this.";
  return failMessage(f);
}
