"use client";
// Approvals inbox (05-01; APR-001, APR-002, APR-006): requests with a step waiting for the
// signed-in person: timesheet weeks (S12), leave requests (S10) and attendance corrections
// (S9), one tab each; work from home arrives with its module. Approve inline; rejecting needs a reason. Nobody sees their
// own requests here: the API never makes the requester an approver.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Check, CircleAlert, X } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Avatar } from "@/features/employees/employees";
import {
  getCorrection,
  shortDay,
  type Correction,
} from "@/features/attendance/attendance-client";
import {
  dayLabel,
  hrs,
  weekDays,
  weekLabel,
  type TimesheetWeek,
  getWeek,
} from "@/features/timesheets/timesheets-client";
import {
  allPages,
  dateRange,
  daysLabel,
  decide,
  getRequest,
  inbox,
  type ApprovalRequest,
  type LeaveRequest,
} from "./leave-client";

type Item = {
  approval: ApprovalRequest;
  leave: LeaveRequest | null;
  correction?: Correction | null;
  week?: TimesheetWeek | null;
};
type Kind = "timesheet.week" | "leave.request" | "attendance.correction";
const KINDS: { id: Kind; label: string; empty: string }[] = [
  {
    id: "leave.request",
    label: "Leave",
    empty:
      "When someone you approve for applies for leave, the request appears here.",
  },
  {
    id: "timesheet.week",
    label: "Timesheets",
    empty:
      "When someone you approve for submits a timesheet week, it appears here.",
  },
  {
    id: "attendance.correction",
    label: "Attendance corrections",
    empty:
      "When someone you approve for asks to correct a day, it appears here.",
  },
];

async function loadInbox(api: ApiClient): Promise<Result<Item[]>> {
  const r = await allPages((c) => inbox(api, c));
  if (r.kind !== "ok") return r;
  const items = await Promise.all(
    r.data.data.map(async (a): Promise<Item> => {
      if (a.requestType === "timesheet.week") {
        const w = await getWeek(api, a.subjectId);
        return {
          approval: a,
          leave: null,
          week: w.kind === "ok" ? w.data : null,
        };
      }
      if (a.requestType === "attendance.correction") {
        const c = await getCorrection(api, a.subjectId);
        return {
          approval: a,
          leave: null,
          correction: c.kind === "ok" ? c.data : null,
        };
      }
      if (a.requestType !== "leave.request")
        return { approval: a, leave: null };
      const l = await getRequest(api, a.subjectId);
      return { approval: a, leave: l.kind === "ok" ? l.data : null };
    }),
  );
  return { kind: "ok", data: items };
}

export function ApprovalsInbox({
  api,
  timeZone,
}: {
  api: ApiClient;
  timeZone: string;
}) {
  const [state, reload] = useLoad(() => loadInbox(api), [api]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Item | null>(null);
  const [kind, setKind] = useState<Kind>("leave.request");

  async function approve(item: Item) {
    const step = item.approval.steps.find((s) => s.status === "pending");
    if (!step) return;
    setMessage(null);
    setProblem(null);
    setBusy(item.approval.id);
    const r = await decide(api, item.approval.id, step.id, "approve");
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") setMessage(`Approved ${describe(item)}.`);
    else
      setProblem(
        r.kind === "conflict"
          ? "This request was already decided or withdrawn."
          : failMessage(r),
      );
    reload();
  }

  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading approvals" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const all = state.data;
  const items = all.filter((i) => i.approval.requestType === kind);
  const current = KINDS.find((k) => k.id === kind) ?? KINDS[0];

  return (
    <div className="grid gap-6">
      <div
        role="group"
        aria-label="Request types"
        className={cn(cardClass, "flex gap-1 overflow-x-auto px-3")}
      >
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            aria-pressed={kind === k.id}
            onClick={() => setKind(k.id)}
            className={cn(
              "-mb-px flex shrink-0 items-center gap-2 border-b-2 px-2 py-3 text-[13px]",
              kind === k.id
                ? "border-ac-primary font-semibold text-ac-fg"
                : "border-transparent text-ac-muted hover:text-ac-fg",
            )}
          >
            {k.label}{" "}
            <span className="text-[12px] text-ac-muted">
              {all.filter((i) => i.approval.requestType === k.id).length}
            </span>
          </button>
        ))}
      </div>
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
      {items.length === 0 ? (
        <EmptyState title="Nothing waiting for you">
          {current?.empty}
        </EmptyState>
      ) : (
        <ul aria-label="Waiting for your decision" className="grid gap-3">
          {items.map((item) => (
            <li
              key={item.approval.id}
              className={cn(
                cardClass,
                "grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center",
              )}
            >
              <div className="flex min-w-0 items-start gap-3">
                <Avatar name={who(item)} />
                <div className="grid min-w-0 gap-1">
                  <p className="font-semibold break-words text-ac-fg">
                    {who(item)}
                  </p>
                  {item.week ? (
                    <WeekDetail week={item.week} />
                  ) : item.correction ? (
                    <>
                      <p className="text-[13px] text-ac-fg">
                        Correction for {shortDay(item.correction.workDate)} ·{" "}
                        <strong>
                          {item.correction.checkIn} – {item.correction.checkOut}
                        </strong>
                      </p>
                      <p className="text-[12px] break-words text-ac-muted">
                        {item.correction.reason}
                      </p>
                    </>
                  ) : item.leave ? (
                    <>
                      <p className="text-[13px] text-ac-fg">
                        {item.leave.leaveType.name} · {dateRange(item.leave)} ·{" "}
                        <strong>{daysLabel(item.leave.days)}</strong>
                      </p>
                      <p className="text-[12px] break-words text-ac-muted">
                        {item.leave.reason ?? "No reason given"}
                      </p>
                    </>
                  ) : (
                    <p className="text-[13px] text-ac-muted">
                      A {item.approval.requestType} request
                    </p>
                  )}
                  <p className="text-[12px] text-ac-muted">
                    Submitted {submitted(item.approval.submittedAt, timeZone)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <button
                  type="button"
                  className={buttonClass}
                  disabled={busy === item.approval.id}
                  aria-label={`Reject ${describe(item)}`}
                  onClick={() => {
                    setMessage(null);
                    setProblem(null);
                    setRejecting(item);
                  }}
                >
                  <X aria-hidden="true" className="size-4" />
                  Reject
                </button>
                <button
                  type="button"
                  className={primaryClass}
                  disabled={busy === item.approval.id}
                  aria-label={`Approve ${describe(item)}`}
                  onClick={() => void approve(item)}
                >
                  <Busy busy={busy === item.approval.id} label="Approving…">
                    <Check aria-hidden="true" className="size-4" />
                    Approve
                  </Busy>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {rejecting && (
        <RejectDialog
          api={api}
          item={rejecting}
          onClose={() => setRejecting(null)}
          onDone={(text, ok) => {
            setRejecting(null);
            if (ok) setMessage(text);
            else setProblem(text);
            reload();
          }}
        />
      )}
    </div>
  );
}

function who(item: Item): string {
  return (
    item.leave?.employee.displayName ??
    item.correction?.employee.displayName ??
    item.week?.employee.displayName ??
    item.approval.requestedBy.displayName
  );
}

function describe(item: Item): string {
  if (item.week)
    return `${who(item)}'s timesheet for ${weekLabel(item.week.weekStart)}`;
  if (item.correction)
    return `${who(item)}'s correction for ${shortDay(item.correction.workDate)}`;
  return item.leave
    ? `${who(item)}'s ${item.leave.leaveType.name.toLowerCase()} for ${dateRange(item.leave)}`
    : `${who(item)}'s request`;
}

function submitted(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

function RejectDialog({
  api,
  item,
  onClose,
  onDone,
}: {
  api: ApiClient;
  item: Item;
  onClose: () => void;
  onDone: (text: string, ok: boolean) => void;
}) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  async function submit() {
    if (!comment.trim())
      return setError("Say why, so they can plan around it.");
    const step = item.approval.steps.find((s) => s.status === "pending");
    if (!step) return onClose();
    setBusy(true);
    const r = await decide(
      api,
      item.approval.id,
      step.id,
      "reject",
      comment.trim(),
    );
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(`Rejected ${describe(item)}.`, true);
    if (r.kind === "invalid")
      return setError("Keep the reason to 2,000 characters.");
    onDone(
      r.kind === "conflict"
        ? "This request was already decided or withdrawn."
        : failMessage(r),
      false,
    );
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Reject request"
      description={`Reject ${describe(item)}. The reason is shown to them.`}
      submitLabel="Reject"
      tone="danger"
      busy={busy}
      onSubmit={() => void submit()}
    >
      <TextField
        label="Reason"
        value={comment}
        required
        maxLength={2000}
        error={error}
        onChange={(e) => setComment(e.target.value)}
      />
    </FormDialog>
  );
}

/** A submitted week: totals by day, then its entries on request. */
function WeekDetail({ week }: { week: TimesheetWeek }) {
  const total = week.entries.reduce((n, e) => n + e.actualHours, 0);
  return (
    <>
      <p className="text-[13px] text-ac-fg">
        Timesheet for {weekLabel(week.weekStart)} ·{" "}
        <strong>{hrs(total)}</strong> · {week.entries.length}{" "}
        {week.entries.length === 1 ? "entry" : "entries"}
      </p>
      <ul
        aria-label={`Hours by day, ${weekLabel(week.weekStart)}`}
        className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ac-muted"
      >
        {weekDays(week.weekStart).map((d) => (
          <li key={d}>
            {dayLabel(d).slice(0, 3)}{" "}
            <span className="font-medium text-ac-fg">
              {hrs(
                week.entries
                  .filter((e) => e.workDate === d)
                  .reduce((n, e) => n + e.actualHours, 0),
              )}
            </span>
          </li>
        ))}
      </ul>
      <details className="text-[12px]">
        <summary className="w-fit cursor-pointer text-ac-link">
          Show entries
        </summary>
        <ul className="mt-1 grid gap-1">
          {week.entries.map((e) => (
            <li key={e.id} className="break-words text-ac-fg-2">
              {dayLabel(e.workDate)} · {e.project.name} ({e.client.name}) ·{" "}
              {e.jiraRef ? `${e.jiraRef} · ` : ""}
              {e.title} ·{" "}
              <strong className="text-ac-fg">{hrs(e.actualHours)}</strong>{" "}
              <span className="text-ac-muted">
                (est {hrs(e.estimatedHours)})
              </span>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}
