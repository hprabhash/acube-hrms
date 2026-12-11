"use client";
// Timesheets (TIME; matrix row "Timesheets", V a): HR's view of the weeks of the people their
// grant covers, by status. Each week is decided by its approver in Approvals (IMP-068), so
// this list shows decisions rather than making them.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import {
  Busy,
  EmptyState,
  ErrorState,
  LoadingRows,
  buttonClass,
  cardClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  Avatar,
  ScrollRegion,
  tdClass,
  thClass,
} from "@/features/employees/employees";
import { TimesheetStatusPill } from "./my-timesheet";
import {
  hrs,
  listWeeks,
  weekLabel,
  type TimesheetStatus,
  type TimesheetSummary,
} from "./timesheets-client";

const FILTERS: { id: TimesheetStatus | ""; label: string }[] = [
  { id: "submitted", label: "Awaiting approval" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Returned" },
  { id: "draft", label: "Draft" },
  { id: "", label: "All" },
];

export function TimesheetWeeks({ api }: { api: ApiClient }) {
  const [status, setStatus] = useState<TimesheetStatus | "">("submitted");
  const [state, reload] = useLoad(
    () => listWeeks(api, status ? { status } : {}),
    [api, status],
  );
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
            Each week is decided by the person's approver in Approvals.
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
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading weeks" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No weeks">
            {status
              ? "No weeks have this status."
              : "Nobody has saved a timesheet yet."}
          </EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Weeks, scrollable">
          <table
            aria-label="Timesheet weeks"
            className="w-full min-w-[640px] border-t border-ac-border text-[13px]"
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
                  <td className={tdClass}>{weekLabel(c.weekStart)}</td>
                  <td className={cn(tdClass, "text-right")}>
                    {hrs(c.actualHours)}
                  </td>
                  <td className={cn(tdClass, "text-right")}>{c.entryCount}</td>
                  <td className={tdClass}>
                    <TimesheetStatusPill status={c.status} />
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
    </section>
  );
}
