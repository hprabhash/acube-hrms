"use client";
// A leave request's Details sheet (Leave.dc.html sheetVals L2274-2287; UX-C-037): the type as the
// title, the status as the badge, the dates and the day count, then two tabs. Overview: a note when
// the request was rejected, the approval steps and the request's facts. Activity: the history.
// The steps and the history come from the request's approval (GET /approvals/requests/{id}): who
// approves each step, who decided it, when, and with what comment. When that read is refused or
// fails, the sheet falls back to what the leave request itself says (its status and the comment).
// Not drawn: the design's "Attendance updated" step and "Visible to" line (the API returns neither),
// and the branch chip (a leave request carries no branch).
import type { ReactNode } from "react";
import { CalendarDays, Plus, X } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, LoadingRows, buttonClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { cn } from "@/lib/utils";
import { RecordSheet, SheetAlert, SheetKv, SheetSection, SheetSteps, sheetButton, type SheetStep } from "@/features/assets/record-sheet";
import { dateRange, daysLabel, getApproval, leaveFlags, type ApprovalRequest, type LeaveRequest } from "./leave-client";
import { LeaveDocumentLinks } from "./leave-documents";

const STATUS_WORDS: Record<LeaveRequest["status"], string> = { pending: "Pending", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" };

/** "10 Dec 2026" in the company's time zone. */
export function stampDay(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone }).format(new Date(iso));
}
/** "10 Dec 2026, 18:00" in the company's time zone. */
export function stampTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(new Date(iso));
}

/** The approval as the sheet's steps: Submitted, then one step per approver. Without the approval
 * (not read, or refused) the one step says what the leave request itself says. */
export function approvalSteps(r: LeaveRequest, approval: ApprovalRequest | null, timeZone: string): SheetStep[] {
  const first: SheetStep = { label: "Submitted", sub: "By you", when: stampDay(r.createdAt, timeZone), state: "done" };
  if (!approval || approval.steps.length === 0) {
    const state = r.status === "approved" ? "done" : r.status === "rejected" ? "fail" : r.status === "pending" ? "current" : "todo";
    const sub = r.status === "pending" ? (r.secondStep ? "Waiting for HR" : "Waiting for approval") : STATUS_WORDS[r.status];
    return [first, { label: "Approval", sub, state }];
  }
  const steps = [...approval.steps].sort((a, b) => a.stepNumber - b.stepNumber);
  const waiting = r.status === "pending" ? steps.find((s) => s.status === "pending") : undefined;
  return [
    first,
    ...steps.map((s): SheetStep => {
      const label = steps.length > 1 ? `Approval, step ${s.stepNumber}` : "Approval";
      const by = s.decidedBy?.displayName ?? s.approver.displayName;
      const when = s.decidedAt ? stampDay(s.decidedAt, timeZone) : undefined;
      if (s.status === "approved") return { label, sub: `Approved by ${by}`, when, state: "done" };
      if (s.status === "rejected") return { label, sub: `Rejected by ${by}`, when, state: "fail" };
      if (s.status === "skipped") return { label, sub: "Skipped", state: "todo" };
      if (s === waiting)
        // An escalated step may be decided by its approver or by the HR holder it went to (IMP-158).
        return { label, sub: `Waiting for ${s.approver.displayName}${s.escalatedTo ? ` or ${s.escalatedTo.displayName}` : ""}`, state: "current" };
      return { label, sub: s.approver.displayName, state: "todo" };
    }),
  ];
}

export type HistoryLine = { text: string; note?: string; when?: string };

/** What happened to the request, oldest first, from the times the API returns. */
export function requestHistory(r: LeaveRequest, approval: ApprovalRequest | null, timeZone: string): HistoryLine[] {
  const timed: { at: string; text: string; note?: string }[] = [{ at: r.createdAt, text: "Submitted by you", ...(r.reason ? { note: r.reason } : {}) }];
  const untimed: HistoryLine[] = [];
  if (approval && approval.steps.length > 0) {
    for (const s of approval.steps) {
      if (s.remindedAt) timed.push({ at: s.remindedAt, text: `Reminder sent to ${s.approver.displayName}` });
      if (s.escalatedAt) timed.push({ at: s.escalatedAt, text: s.escalatedTo ? `Escalated to ${s.escalatedTo.displayName}` : "Escalated to HR" });
      if ((s.status === "approved" || s.status === "rejected") && s.decidedAt)
        timed.push({
          at: s.decidedAt,
          text: `${s.status === "approved" ? "Approved" : "Rejected"} by ${s.decidedBy?.displayName ?? s.approver.displayName}`,
          ...(s.comment ? { note: s.comment } : {}),
        });
    }
    // A pending request that was cancelled closes its approval at that moment; leave cancelled after
    // it was approved has no time of its own in what the API returns.
    if (r.status === "cancelled") {
      if (approval.status === "cancelled" && approval.decidedAt) timed.push({ at: approval.decidedAt, text: "Cancelled" });
      else untimed.push({ text: "Cancelled" });
    }
  } else if (r.status !== "pending") {
    untimed.push({ text: STATUS_WORDS[r.status], ...(r.decisionComment ? { note: r.decisionComment } : {}) });
  }
  timed.sort((a, b) => a.at.localeCompare(b.at));
  return [...timed.map((t): HistoryLine => ({ text: t.text, note: t.note, when: stampTime(t.at, timeZone) })), ...untimed];
}

export function LeaveRequestSheet({
  api,
  request: r,
  badge,
  timeZone,
  cancellable,
  cancelling,
  onCancel,
  onApplyAgain,
  onClose,
}: {
  api: ApiClient;
  request: LeaveRequest;
  /** The status pill, as the row's. */
  badge: ReactNode;
  timeZone: string;
  /** The row's own rule: pending, or approved and not yet started. */
  cancellable: boolean;
  cancelling: boolean;
  onCancel: () => void;
  onApplyAgain: () => void;
  onClose: () => void;
}) {
  const approvalId = r.approvalRequestId;
  const [loaded] = useLoad(() => (approvalId ? getApproval(api, approvalId) : Promise.resolve({ kind: "not_found" as const })), [api, approvalId]);
  const approval = loaded.kind === "ok" ? loaded.data : null;
  const loading = loaded.kind === "loading";
  const flags = leaveFlags(r);
  const history = requestHistory(r, approval, timeZone);

  const overview = (
    <>
      {r.status === "rejected" && (
        <SheetAlert tone="error" title="Rejected">
          {r.decisionComment ? `Reason: ${r.decisionComment}` : undefined}
        </SheetAlert>
      )}
      {loading ? (
        <>
          <SheetSteps label="Approval steps" steps={approvalSteps(r, null, timeZone).slice(0, 1)} />
          <LoadingRows rows={1} label="Loading the approval steps" />
        </>
      ) : (
        <SheetSteps label="Approval steps" steps={approvalSteps(r, approval, timeZone)} />
      )}
      <SheetSection title="Request">
        <SheetKv k="Type" v={r.leaveType.name} />
        <SheetKv k="Dates" v={dateRange(r)} />
        <SheetKv k="Days" v={daysLabel(r.days)} />
        <SheetKv k="Reason" v={r.reason ?? "No reason given"} />
        {flags.length > 0 && <SheetKv k="Flags" v={flags.join(", ")} />}
        {r.documents && r.documents.length > 0 && <SheetKv k="Documents" v={<LeaveDocumentLinks api={api} documents={r.documents} />} />}
      </SheetSection>
    </>
  );
  const activity = loading ? (
    <LoadingRows rows={2} label="Loading the history" />
  ) : (
    <div className="grid gap-1">
      <h3 className="text-[13px] font-semibold text-ac-fg">History</h3>
      <ol aria-label="History" className="grid gap-0.5 text-[13px]">
        {history.map((h, i) => (
          <li key={`${i}-${h.text}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b border-ac-border py-2 last:border-0">
            <span className="font-medium break-words text-ac-fg">{h.text}</span>
            {h.when && <span className="text-[12px] whitespace-nowrap text-ac-muted tabular-nums">{h.when}</span>}
            {h.note && <span className="col-span-full text-[12px] break-words whitespace-pre-wrap text-ac-muted">{h.note}</span>}
          </li>
        ))}
      </ol>
    </div>
  );

  return (
    <RecordSheet
      label="Request"
      icon={CalendarDays}
      title={r.leaveType.name}
      badge={badge}
      meta={<span>{`${dateRange(r)} · ${daysLabel(r.days)}`}</span>}
      actions={
        cancellable || r.status !== "pending" ? (
          <>
            {cancellable && (
              <button type="button" className={cn(buttonClass, sheetButton)} disabled={cancelling} onClick={onCancel}>
                <Busy busy={cancelling} label="Cancelling" icon={X}>
                  Cancel request
                </Busy>
              </button>
            )}
            {r.status !== "pending" && (
              <button type="button" className={cn(buttonClass, sheetButton)} onClick={onApplyAgain}>
                <Plus aria-hidden="true" />
                Apply again
              </button>
            )}
          </>
        ) : undefined
      }
      tabs={[
        { id: "overview", label: "Overview", icon: "info", content: overview },
        { id: "activity", label: "Activity", icon: "clock", ...(loading ? {} : { count: history.length }), content: activity },
      ]}
      onClose={onClose}
    />
  );
}
