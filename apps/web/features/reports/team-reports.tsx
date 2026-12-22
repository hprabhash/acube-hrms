"use client";
// Team reports (Z-40c1; owner decision D-24 (6); KL-96): a manager's leave, attendance and
// timesheet hours for their current direct reports, counted as the company reports count them,
// with a period and no branch or department filters. The API answers from the reporting line on
// the company's date; someone who manages no one gets empty reports. No export: the company
// reports' export needs reports.export (D-08).
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, TextField, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { AttendanceResult, LeaveResult, TimesheetResult } from "./reports";
import {
  periodProblem,
  teamAttendance,
  teamLeave,
  teamTimesheetHours,
  type TeamReportId,
} from "./reports-client";

const TEAM_TITLES: Record<TeamReportId, string> = {
  leave: "Leave",
  attendance: "Attendance",
  timesheets: "Timesheet hours",
};

type Range = { from: string; to: string };

export function TeamReports({ api, today }: { api: ApiClient; today: string }) {
  const [tab, setTab] = useState<TeamReportId>("leave");
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const problem = periodProblem(from, to);
  const range: Range = { from, to };
  return (
    <div className="grid gap-4">
      <div
        role="group"
        aria-label="Report"
        className="flex w-fit max-w-full flex-wrap gap-1 rounded-lg border border-ac-border p-0.5"
      >
        {(Object.keys(TEAM_TITLES) as TeamReportId[]).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "rounded-md px-3 py-1.5 text-[13px] font-medium",
              tab === id ? "bg-ac-primary-soft text-ac-fg" : "text-ac-muted hover:text-ac-fg",
            )}
          >
            {TEAM_TITLES[id]}
          </button>
        ))}
      </div>
      <section aria-label="Period" className={cn(cardClass, "grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4")}>
        <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <p className="text-[13px] text-ac-muted sm:col-span-2 self-end">
          The people who report to you now, placed by their position on the period&apos;s last day.
        </p>
      </section>
      {problem ? (
        <p
          role="alert"
          className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          {problem}
        </p>
      ) : tab === "leave" ? (
        <TeamLeave api={api} range={range} />
      ) : tab === "attendance" ? (
        <TeamAttendance api={api} range={range} />
      ) : (
        <TeamTimesheets api={api} range={range} />
      )}
    </div>
  );
}

function TeamLeave({ api, range }: { api: ApiClient; range: Range }) {
  const [state, reload] = useLoad(() => teamLeave(api, range), [api, range.from, range.to]);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  return <LeaveResult r={state.data} />;
}

function TeamAttendance({ api, range }: { api: ApiClient; range: Range }) {
  const [state, reload] = useLoad(() => teamAttendance(api, range), [api, range.from, range.to]);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  return <AttendanceResult r={state.data} />;
}

function TeamTimesheets({ api, range }: { api: ApiClient; range: Range }) {
  const [state, reload] = useLoad(() => teamTimesheetHours(api, range), [api, range.from, range.to]);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  return <TimesheetResult r={state.data} />;
}
