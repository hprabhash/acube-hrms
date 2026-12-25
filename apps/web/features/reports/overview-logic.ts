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

/**
 * UX-A-038: the people on leave today per branch, each person once, from the leave requests that
 * cover today (the branch is that of the person's position today; a person without one is in no
 * branch). `known` is false when people are on leave and no request carries a branch: an API that
 * does not give it, so the screen shows no figure by branch.
 */
export function onLeaveByBranch(
  rows: readonly { employee: { id: string }; branch?: { id: string } | null }[],
): { known: boolean; by: Map<string, number> } {
  const people = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.branch) continue;
    const set = people.get(r.branch.id) ?? new Set<string>();
    set.add(r.employee.id);
    people.set(r.branch.id, set);
  }
  return {
    known: rows.length === 0 || people.size > 0,
    by: new Map([...people].map(([id, set]) => [id, set.size])),
  };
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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Z-51j (KL-98): last calendar month, from its 1st to its last day. */
export function lastMonth(today: string): { from: string; to: string } {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)); // 1-12, this month
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const days = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const mm = String(pm).padStart(2, "0");
  return { from: `${py}-${mm}-01`, to: `${py}-${mm}-${String(days).padStart(2, "0")}` };
}

/** Z-51j: a count now against the end of last month, as the design words it ("+4 vs Oct"). */
export function countDelta(now: number, before: number, today: string): string {
  const name = MONTHS[Number(lastMonth(today).from.slice(5, 7)) - 1];
  const d = now - before;
  if (d === 0) return `No change vs ${name}`;
  return `${d > 0 ? "+" : "−"}${Math.abs(d)} vs ${name}`;
}

/** Z-51j: two attrition rates ("8.70", "9.50") as a change in points, or null without both. */
export function attritionDelta(now: string | null | undefined, before: string | null | undefined): string | null {
  if (!now || !before) return null;
  const d = Math.round((Number(now) - Number(before)) * 10) / 10;
  if (d === 0) return "No change vs last month";
  return `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1)} pts vs last month`;
}

/** UX-A-033: the tone of a KPI's comparison ("+4 vs Nov"); with lowerIsBetter a fall is good. */
export function deltaTone(delta: string, lowerIsBetter: boolean): "success" | "warning" | "muted" {
  const up = delta.startsWith("+");
  const down = delta.startsWith("−");
  if (!up && !down) return "muted";
  return up !== lowerIsBetter ? "success" : "warning";
}

/** UX-A-035: each leave type's share of the approved days, in whole percent, largest first. */
export function leaveShares(rows: readonly LeaveRow[]): { id: string; name: string; days: number; pct: number }[] {
  const total = rows.reduce((s, r) => s + r.approvedDays, 0);
  if (total <= 0) return [];
  return rows
    .filter((r) => r.approvedDays > 0)
    .map((r) => ({ id: r.leaveType.id, name: r.leaveType.name, days: r.approvedDays, pct: Math.round((r.approvedDays / total) * 100) }))
    .sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
}

/** UX-A-036: undecided inbox items by kind, with how many are overdue and the oldest submission. */
export function pendingDetail(
  items: readonly { requestType: string; decidedAt?: string | null; overdue?: boolean; submittedAt: string }[],
): { label: string; count: number; overdue: number; oldest: string }[] {
  const by = new Map<string, { label: string; count: number; overdue: number; oldest: string }>();
  for (const i of items) {
    if (i.decidedAt) continue;
    const k = by.get(i.requestType) ?? { label: KINDS[i.requestType] ?? i.requestType, count: 0, overdue: 0, oldest: i.submittedAt };
    k.count += 1;
    if (i.overdue) k.overdue += 1;
    if (i.submittedAt < k.oldest) k.oldest = i.submittedAt;
    by.set(i.requestType, k);
  }
  return [...by.values()];
}
