// People overview logic (03-01; IMP-072): periods and totals over the report endpoints'
// rows. The counting rules are the reports' own (IMP-070); nothing new is decided here.
import type { Schemas } from "@acube/api-client";

type HeadcountRow = Schemas["HeadcountRow"];
type AttendanceRow = Schemas["AttendanceReportRow"];
type LeaveRow = Schemas["LeaveReportRow"];

const shift = (d: string, days: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** From the 1st of today's month to today. */
export const monthToDate = (today: string) => ({
  from: `${today.slice(0, 8)}01`,
  to: today,
});

/** The 365 days ending today (the reports allow at most 366). */
export const yearToDate12 = (today: string) => ({
  from: shift(today, -364),
  to: today,
});

/** Each department's people across branches, largest first; people without one last. */
export function departmentTotals(
  rows: readonly HeadcountRow[],
): { name: string; total: number }[] {
  const by = new Map<string, number>();
  let none = 0;
  for (const r of rows) {
    if (!r.department) none += r.total;
    else by.set(r.department.name, (by.get(r.department.name) ?? 0) + r.total);
  }
  const out = [...by]
    .map(([name, total]) => ({ name, total }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return none > 0 ? [...out, { name: "Not recorded", total: none }] : out;
}

/** Present as a whole percent of the headcount, or null when there is nobody. */
export const attendanceRate = (
  present: number,
  total: number,
): number | null => (total > 0 ? Math.round((present / total) * 100) : null);

/** Each branch's people today beside those who checked in today, in headcount order. */
export function branchStats(
  head: readonly HeadcountRow[],
  att: readonly AttendanceRow[],
): { id: string; name: string; active: number; present: number }[] {
  const out = new Map<
    string,
    { id: string; name: string; active: number; present: number }
  >();
  const key = (br: HeadcountRow["branch"]) => br?.id ?? "-";
  const row = (br: HeadcountRow["branch"]) => {
    const k = key(br);
    if (!out.has(k))
      out.set(k, {
        id: k,
        name: br?.name ?? "Not recorded",
        active: 0,
        present: 0,
      });
    return out.get(k)!;
  };
  for (const r of head) row(r.branch).active += r.total;
  for (const r of att) row(r.branch).present += r.people;
  return [...out.values()];
}

/** Approved days and waiting requests across leave types. */
export function leaveTotals(rows: readonly LeaveRow[]): {
  approvedDays: number;
  pending: number;
} {
  return rows.reduce(
    (t, r) => ({
      approvedDays: t.approvedDays + r.approvedDays,
      pending: t.pending + r.pendingRequests,
    }),
    { approvedDays: 0, pending: 0 },
  );
}

const KINDS: Record<string, string> = {
  "leave.request": "Leave requests",
  "attendance.correction": "Attendance corrections",
  "timesheet.week": "Timesheet weeks",
  "exit.resignation": "Resignations",
  "employee.bank_change": "Bank changes",
  "employee.pan_change": "PAN corrections",
  "employee.detail_change": "Details changes",
};

/** Undecided inbox items by kind, in words, in the order first seen. */
export function pendingByType(
  items: readonly { requestType: string; decidedAt?: string | null }[],
): { label: string; count: number }[] {
  const by = new Map<string, number>();
  for (const i of items)
    if (!i.decidedAt) by.set(i.requestType, (by.get(i.requestType) ?? 0) + 1);
  return [...by].map(([t, count]) => ({ label: KINDS[t] ?? t, count }));
}
