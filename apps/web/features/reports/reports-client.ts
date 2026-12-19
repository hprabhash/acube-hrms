// Browser calls for reports (S14; RPT-001) and their CSV export (RPT-004: one report's table
// at a time, built in the browser; at most 366 days a report).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type HeadcountReport = Schemas["HeadcountReport"];
export type MovementReport = Schemas["MovementReport"];
export type LeaveReport = Schemas["LeaveReport"];
export type AttendanceReport = Schemas["AttendanceReport"];
export type TimesheetReport = Schemas["TimesheetReport"];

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

/** One CSV field: quoted when it holds a comma, quote or line break; formula-looking text is
 * prefixed with an apostrophe so a spreadsheet does not run it. */
export function csvField(v: string | number | null | undefined): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(
  header: string[],
  rows: (string | number | null | undefined)[][],
): string {
  return (
    [header, ...rows].map((r) => r.map(csvField).join(",")).join("\r\n") +
    "\r\n"
  );
}

/** Starts a download of text as a file (the browser's save dialog). */
export function download(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "1,234.5" in Indian grouping, at most two decimals. */
export function num(n: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n);
}

/** Z-09b3a (D-08): the API makes a report's table a private export file of the viewer's. */
export const exportReport = (api: ApiClient, body: Schemas["ReportExportRequest"]) =>
  call<Schemas["SavedReportExport"]>(() => api.POST("/reports/exports", { body }));
