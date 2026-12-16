"use client";
// Timesheets (TIME; matrix row "Timesheets", V a): HR's view of the weeks of the people their
// grant covers, or (team) a manager's view of their direct reports' weeks, by status. Each week is
// decided by its approver in Approvals (IMP-068). IMP-161: weeks submitted late or still open after
// the deadline are marked; a week opens in a dialog, where its approver may reopen it with a reason.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CircleAlert } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  LoadingRows,
  buttonClass,
  cardClass,
  inputClass,
  primaryClass,
} from "@/components/app/kit";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  Avatar,
  ScrollRegion,
  tdClass,
  thClass,
} from "@/features/employees/employees";
import { TimesheetStatusPill, WeekFlag } from "./my-timesheet";
import {
  dayLabel,
  getWeek,
  hrs,
  listWeeks,
  reopenWeek,
  weekLabel,
  type TimesheetStatus,
  type TimesheetSummary,
  type TimesheetWeek,
} from "./timesheets-client";

const FILTERS: { id: TimesheetStatus | ""; label: string }[] = [
  { id: "submitted", label: "Awaiting approval" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Returned" },
  { id: "draft", label: "Draft" },
  { id: "", label: "All" },
];

export function TimesheetWeeks({
  api,
  team = false,
}: {
  api: ApiClient;
  /** A manager's direct reports and the weeks the caller approves, rather than the weeks a grant covers. */
  team?: boolean;
}) {
  const [status, setStatus] = useState<TimesheetStatus | "">(
    team ? "" : "submitted",
  );
  const scope = team ? { team: true } : {};
  const [state, reload] = useLoad(
    () => listWeeks(api, { ...scope, ...(status ? { status } : {}) }),
    [api, status, team],
  );
  const [open, setOpen] = useState<TimesheetSummary | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [more, setMore] = useState<{
    status: string;
    data: TimesheetSummary[];
    next: string | null;
    busy: boolean;
  } | null>(null);
  const extra = more?.status === status ? more : null;
  const rows =
    state.kind === "ok" ? [...state.data.data, ...(extra?.data ?? [])] : [];
  const next = extra
    ? extra.next
    : state.kind === "ok"
      ? state.data.nextCursor
      : null;

  async function showMore() {
    if (!next) return;
    setMore({ status, data: extra?.data ?? [], next, busy: true });
    const r = await listWeeks(api, {
      ...scope,
      ...(status ? { status } : {}),
      cursor: next,
    });
    if (r.kind === "signed_out") return goToSignIn();
    setMore(
      r.kind === "ok"
        ? {
            status,
            data: [...(extra?.data ?? []), ...r.data.data],
            next: r.data.nextCursor,
            busy: false,
          }
        : { status, data: extra?.data ?? [], next, busy: false },
    );
  }

  return (
    <section aria-labelledby="weeks-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-end justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="weeks-h" className="text-[15px] font-semibold text-ac-fg">
            Weeks
          </h2>
          <p className="text-[12px] text-ac-muted">
            Each week is decided by the person&apos;s approver in Approvals.
            A late week is marked, never refused.
          </p>
        </div>
        <div
          role="group"
          aria-label="Show"
          className="flex flex-wrap gap-1 rounded-lg border border-ac-border p-0.5"
        >
          {FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={status === f.id}
              onClick={() => setStatus(f.id)}
              className={cn(
                "rounded-md px-2.5 py-1 text-[12px] font-medium",
                status === f.id
                  ? "bg-ac-primary-soft text-ac-fg"
                  : "text-ac-muted hover:text-ac-fg",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {message && (
        <p
          role="status"
          className="mx-5 mb-3 rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          {message}
        </p>
      )}
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading weeks" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No weeks">
            {status
              ? "No weeks have this status."
              : team
                ? "No timesheet weeks from your direct reports or for you to approve yet."
                : "Nobody has saved a timesheet yet."}
          </EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Weeks, scrollable">
          <table
            aria-label="Timesheet weeks"
            className="w-full min-w-[720px] border-t border-ac-border text-[13px]"
          >
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Employee
                </th>
                <th scope="col" className={thClass}>
                  Week
                </th>
                <th scope="col" className={cn(thClass, "text-right")}>
                  Hours
                </th>
                <th scope="col" className={cn(thClass, "text-right")}>
                  Entries
                </th>
                <th scope="col" className={thClass}>
                  Status
                </th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr
                  key={c.id}
                  className="border-b border-ac-border last:border-0"
                >
                  <td className={tdClass}>
                    <div className="flex items-center gap-3">
                      <Avatar name={c.employee.displayName} />
                      <div className="grid min-w-0">
                        <a
                          href={`/hr/employees/${c.employee.id}`}
                          className="font-medium text-ac-link hover:underline"
                        >
                          {c.employee.displayName}
                        </a>
                        <span className="text-[12px] text-ac-muted">
                          {c.employee.employeeCode}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className={tdClass}>
                    <div className="flex flex-wrap items-center gap-2">
                      {weekLabel(c.weekStart)}
                      {c.late && <WeekFlag kind="late" />}
                      {c.overdue && <WeekFlag kind="overdue" />}
                    </div>
                  </td>
                  <td className={cn(tdClass, "text-right")}>
                    {hrs(c.actualHours)}
                  </td>
                  <td className={cn(tdClass, "text-right")}>{c.entryCount}</td>
                  <td className={tdClass}>
                    <TimesheetStatusPill status={c.status} />
                  </td>
                  <td className={cn(tdClass, "text-right")}>
                    <button
                      type="button"
                      className={buttonClass}
                      aria-label={`View ${c.employee.displayName}'s week of ${weekLabel(c.weekStart)}`}
                      onClick={() => {
                        setMessage(null);
                        setOpen(c);
                      }}
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {state.kind === "ok" && next && (
        <div className="flex justify-center border-t border-ac-border px-5 py-3">
          <button
            type="button"
            className={buttonClass}
            disabled={extra?.busy}
            onClick={() => void showMore()}
          >
            <Busy busy={!!extra?.busy} label="Loading…">
              Show more
            </Busy>
          </button>
        </div>
      )}
      {open && (
        <WeekDialog
          api={api}
          summary={open}
          onClose={() => setOpen(null)}
          onReopened={() => {
            const who = open.employee.displayName;
            setOpen(null);
            setMore(null);
            setMessage(
              `Reopened ${who}'s week of ${weekLabel(open.weekStart)}. ${who} can correct it and submit it again.`,
            );
            reload();
          }}
        />
      )}
    </section>
  );
}

/** One week's entries, flags and last reopening; its approver may reopen it with a reason. */
function WeekDialog({
  api,
  summary,
  onClose,
  onReopened,
}: {
  api: ApiClient;
  summary: TimesheetSummary;
  onClose: () => void;
  onReopened: () => void;
}) {
  const [state, reload] = useLoad(
    () => getWeek(api, summary.id),
    [api, summary.id],
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const who = summary.employee.displayName;
  const label = weekLabel(summary.weekStart);

  async function reopen(w: TimesheetWeek) {
    setProblem(null);
    const r = reason.trim();
    if (r.length < 3 || r.length > 500) {
      setError("Give a reason of 3 to 500 characters.");
      return;
    }
    setError(null);
    setBusy(true);
    const res = await reopenWeek(api, w.id ?? summary.id, r);
    setBusy(false);
    if (res.kind === "signed_out") return goToSignIn();
    if (res.kind === "ok") return onReopened();
    if (res.kind === "invalid")
      return setError("Give a reason of 3 to 500 characters.");
    setProblem(
      res.kind === "forbidden"
        ? "Only the person who approved this week can reopen it."
        : res.kind === "conflict" && res.code === "reopen_off"
          ? "Your company does not allow reopening this week."
          : res.kind === "conflict"
            ? "This week is no longer approved, so it can't be reopened."
            : failMessage(res),
    );
    if (res.kind === "conflict") reload();
  }

  const w = state.kind === "ok" ? state.data : null;
  const showDone = !!w?.rules.donePercentEnabled;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogTitle>{`${who}'s timesheet, ${label}`}</DialogTitle>
        <DialogDescription>
          {summary.employee.employeeCode} · {hrs(summary.actualHours)} ·{" "}
          {summary.entryCount} {summary.entryCount === 1 ? "entry" : "entries"}
        </DialogDescription>
        {state.kind === "loading" ? (
          <LoadingRows rows={3} label="Loading the week" />
        ) : !w ? (
          <ErrorState
            message={state.kind === "ok" ? "" : failMessage(state)}
            onRetry={reload}
          />
        ) : (
          <div className="grid min-w-0 gap-4">
            <p className="flex flex-wrap items-center gap-2 text-[12px] text-ac-muted">
              <TimesheetStatusPill status={w.status} />
              {w.late && <WeekFlag kind="late" />}
              {w.overdue && <WeekFlag kind="overdue" />}
              {w.approver && <span>Approver: {w.approver}</span>}
            </p>
            {w.reopened && (
              <p className="text-[13px] text-ac-fg-2">
                Last reopened by {w.reopened.by}: {w.reopened.reason}
              </p>
            )}
            {w.entries.length === 0 ? (
              <p className="text-[13px] text-ac-muted">No entries.</p>
            ) : (
              <ScrollRegion label="Entries, scrollable">
                <table
                  aria-label={`Entries, ${label}`}
                  className="w-full min-w-[520px] text-[13px]"
                >
                  <thead>
                    <tr className="border-b border-ac-border">
                      <th scope="col" className={thClass}>
                        Day
                      </th>
                      <th scope="col" className={thClass}>
                        Work
                      </th>
                      <th scope="col" className={cn(thClass, "text-right")}>
                        Hours
                      </th>
                      {showDone && (
                        <th scope="col" className={cn(thClass, "text-right")}>
                          Done
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {w.entries.map((e) => (
                      <tr
                        key={e.id}
                        className="border-b border-ac-border last:border-0"
                      >
                        <td className={cn(tdClass, "whitespace-nowrap")}>
                          {dayLabel(e.workDate)}
                        </td>
                        <td className={tdClass}>
                          <span className="block font-medium text-ac-fg">
                            {e.title}
                          </span>
                          <span className="block text-[12px] text-ac-muted">
                            {e.project.name}
                            {e.jiraRef ? ` · ${e.jiraRef}` : ""}
                          </span>
                          {e.note && (
                            <span className="block text-[12px] break-words text-ac-fg-2">
                              Note: {e.note}
                            </span>
                          )}
                        </td>
                        <td className={cn(tdClass, "text-right")}>
                          {hrs(e.actualHours)}
                        </td>
                        {showDone && (
                          <td className={cn(tdClass, "text-right")}>
                            {e.donePercent != null ? `${e.donePercent}%` : "–"}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            )}
            {w.status === "approved" &&
              (w.canReopen ? (
                <form
                  noValidate
                  className="grid gap-2 border-t border-ac-border pt-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!busy) void reopen(w);
                  }}
                >
                  {problem && (
                    <p
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg"
                    >
                      <CircleAlert
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-ac-error"
                      />
                      {problem}
                    </p>
                  )}
                  <label
                    htmlFor="reopen-reason"
                    className="text-[13px] text-ac-fg"
                  >
                    Reason for reopening
                  </label>
                  <textarea
                    id="reopen-reason"
                    value={reason}
                    maxLength={500}
                    disabled={busy}
                    onChange={(e) => setReason(e.target.value)}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={
                      error ? "reopen-reason-e reopen-reason-h" : "reopen-reason-h"
                    }
                    className={cn(inputClass, "h-auto min-h-20 resize-y py-2")}
                  />
                  <p id="reopen-reason-h" className="text-[12px] text-ac-muted">
                    The week goes back to {who} as a draft, with your reason.
                    It is approved again after they resubmit it.
                  </p>
                  {error && (
                    <p id="reopen-reason-e" className="text-[12px] text-ac-error">
                      {error}
                    </p>
                  )}
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={busy}
                      onClick={onClose}
                    >
                      Close
                    </button>
                    <button
                      type="submit"
                      className={primaryClass}
                      disabled={busy}
                    >
                      <Busy busy={busy} label="Reopening…">
                        Reopen week
                      </Busy>
                    </button>
                  </div>
                </form>
              ) : (
                <p className="border-t border-ac-border pt-3 text-[13px] text-ac-muted">
                  {w.rules.reopenEnabled
                    ? "Only the person who approved this week can reopen it."
                    : "Your company does not allow reopening this week."}
                </p>
              ))}
            {!(w.status === "approved" && w.canReopen) && (
              <div className="flex justify-end">
                <button type="button" className={buttonClass} onClick={onClose}>
                  Close
                </button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
