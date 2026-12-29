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
import { AttendanceResult, LIBRARY, LeaveResult, ReportCardExtras, TimesheetResult } from "./reports";
import { PeriodControl, ReportLibrary } from "./report-library";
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
  const ids = Object.keys(TEAM_TITLES) as TeamReportId[];
  // UX-E-421: the company reports' library and report card, with the team's three reports and
  // the period control in the card's header; no export (D-08).
  return (
    <div className="flex flex-wrap items-start gap-5">
      <ReportLibrary
        items={ids.map((id) => ({ id, name: TEAM_TITLES[id], ...LIBRARY[id] }))}
        current={tab}
        onPick={(id) => setTab(id as TeamReportId)}
        sub="Your direct reports"
      />
      <div className="grid min-w-0 flex-[999_1_620px] gap-4">
      <section aria-label="Period" className={cn(cardClass, "grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4")}>
        <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <p className="text-[13px] text-ac-muted sm:col-span-2 self-end">
          The people who report to you now, placed by their position on the period&apos;s last day.
        </p>
      </section>
      <ReportCardExtras.Provider
        value={{
          header: (
            <PeriodControl
              from={from}
              to={to}
              today={today}
              onPick={(r) => {
                setFrom(r.from);
                setTo(r.to);
              }}
            />
          ),
        }}
      >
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
      </ReportCardExtras.Provider>
      </div>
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
