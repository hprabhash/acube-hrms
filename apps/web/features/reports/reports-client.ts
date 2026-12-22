// Browser calls for reports (S14; RPT-001) and their CSV export (RPT-004: one report's table
// at a time, built in the browser; at most 366 days a report).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type HeadcountReport = Schemas["HeadcountReport"];
export type MovementReport = Schemas["MovementReport"];
export type LeaveReport = Schemas["LeaveReport"];
export type AttendanceReport = Schemas["AttendanceReport"];
export type TimesheetReport = Schemas["TimesheetReport"];
export type BillableExpenseReport = Schemas["BillableExpenseReport"];
export type UtilisationReport = Schemas["UtilisationReport"];
export type AssetReport = Schemas["AssetReport"];
export type HelpdeskReport = Schemas["HelpdeskReport"];
export type ClaimsAdvancesReport = Schemas["ClaimsAdvancesReport"];
export type AccessReviewReport = Schemas["AccessReviewReport"];

export type Scope = { branchId?: string; departmentId?: string };
export type Period = Scope & { from: string; to: string };

const scope = (s: Scope) => ({
  ...(s.branchId ? { branchId: s.branchId } : {}),
  ...(s.departmentId ? { departmentId: s.departmentId } : {}),
});

export const headcount = (api: ApiClient, on: string, s: Scope) =>
  call<HeadcountReport>(() =>
    api.GET("/reports/headcount", { params: { query: { on, ...scope(s) } } }),
  );
export const movement = (api: ApiClient, p: Period) =>
  call<MovementReport>(() =>
    api.GET("/reports/movement", {
      params: { query: { from: p.from, to: p.to, ...scope(p) } },
    }),
  );
export const leave = (api: ApiClient, p: Period) =>
  call<LeaveReport>(() =>
    api.GET("/reports/leave", {
      params: { query: { from: p.from, to: p.to, ...scope(p) } },
    }),
  );
export const attendance = (api: ApiClient, p: Period) =>
  call<AttendanceReport>(() =>
    api.GET("/reports/attendance", {
      params: { query: { from: p.from, to: p.to, ...scope(p) } },
    }),
  );
export const timesheetHours = (api: ApiClient, p: Period) =>
  call<TimesheetReport>(() =>
    api.GET("/reports/timesheet-hours", {
      params: { query: { from: p.from, to: p.to, ...scope(p) } },
    }),
  );

/** Z-26e (D-18 (6)): claims billable to a client project, by client and project. */
export const billableExpenses = (api: ApiClient, p: Period) =>
  call<BillableExpenseReport>(() =>
    api.GET("/reports/billable-expenses", {
      params: { query: { from: p.from, to: p.to, ...scope(p) } },
    }),
  );

/** Z-40b1 (D-24 (5)): billable over available hours, by person and project. */
export const utilisation = (api: ApiClient, p: Period) =>
  call<UtilisationReport>(() =>
    api.GET("/reports/utilisation", {
      params: { query: { from: p.from, to: p.to, ...scope(p) } },
    }),
  );

/** Z-40b1 (D-24 (5)): assets held, handed over and returned, by category and holder. */
export const assets = (api: ApiClient, p: Period) =>
  call<AssetReport>(() =>
    api.GET("/reports/assets", {
      params: { query: { from: p.from, to: p.to, ...scope(p) } },
    }),
  );

/** Z-40b1 (D-24 (5)): help desk volumes and times, by the queues the viewer handles. */
export const helpdesk = (api: ApiClient, p: Period) =>
  call<HelpdeskReport>(() =>
    api.GET("/reports/helpdesk", {
      params: { query: { from: p.from, to: p.to, ...scope(p) } },
    }),
  );

/** Z-40b2 (D-24 (5), (6)): claim and advance amounts; all-branch payroll salary readers only. */
export const claimsAdvances = (api: ApiClient, p: Period) =>
  call<ClaimsAdvancesReport>(() =>
    api.GET("/reports/claims-advances", {
      params: { query: { from: p.from, to: p.to, ...scope(p) } },
    }),
  );

/** Z-40b2 (D-24 (5)): every account's roles, as of now; no period or filters. */
export const accessReview = (api: ApiClient) =>
  call<AccessReviewReport>(() => api.GET("/reports/access-review"));

export const MAX_DAYS = 366;

/** Days from a to b (YYYY-MM-DD), b after a positive. */
export function daysBetween(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000,
  );
}

/** A period's problem in words, or null when it is fine. */
export function periodProblem(from: string, to: string): string | null {
  if (!from || !to) return "Choose both dates.";
  if (to < from) return "The last day is on or after the first.";
  if (daysBetween(from, to) + 1 > MAX_DAYS)
    return `A report covers at most ${MAX_DAYS} days.`;
  return null;
}

// The CSV files are made by the API (D-08: internal/platform/csvfile), never in the browser.

/** "1,234.5" in Indian grouping, at most two decimals. */
export function num(n: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n);
}

/** Z-40d1 (D-24 (7)): an export file's format; CSV when left out. */
export type ReportFileFormat = Schemas["ReportFileFormat"];

/** Z-09b3a (D-08): the API makes a report's table a private export file of the viewer's. */
export const exportReport = (api: ApiClient, body: Schemas["ReportExportRequest"]) =>
  call<Schemas["SavedReportExport"]>(() => api.POST("/reports/exports", { body }));

/** Z-40c1 (D-24 (6)): a manager's team reports, for their current direct reports; no grant needed. */
export type TeamReportId = "leave" | "attendance" | "timesheets";
export const teamLeave = (api: ApiClient, p: { from: string; to: string }) =>
  call<LeaveReport>(() => api.GET("/team/reports/leave", { params: { query: { from: p.from, to: p.to } } }));
export const teamAttendance = (api: ApiClient, p: { from: string; to: string }) =>
  call<AttendanceReport>(() => api.GET("/team/reports/attendance", { params: { query: { from: p.from, to: p.to } } }));
export const teamTimesheetHours = (api: ApiClient, p: { from: string; to: string }) =>
  call<TimesheetReport>(() => api.GET("/team/reports/timesheet-hours", { params: { query: { from: p.from, to: p.to } } }));

/** Z-40c2 (D-24 (6)): utilisation and hours on the projects the caller manages. */
export const projectUtilisation = (api: ApiClient, p: { from: string; to: string }) =>
  call<UtilisationReport>(() => api.GET("/projects/reports/utilisation", { params: { query: { from: p.from, to: p.to } } }));

/** Z-40d2 (D-24 (8)): the people behind a report's count, within the viewer's scope. */
export type ReportPeople = Schemas["ReportPeople"];
export type DrillQuery = {
  report: "headcount" | "movement" | "leave" | "attendance";
  from?: string;
  to: string;
  branchId?: string;
  departmentId?: string;
  rowBranchId?: string;
  rowDepartmentId?: string;
  month?: string;
  kind?: "joiners" | "leavers";
  leaveTypeId?: string;
};
export const reportPeople = (api: ApiClient, q: DrillQuery) =>
  call<ReportPeople>(() => api.GET("/reports/people", { params: { query: q } }));
