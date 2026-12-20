// Payroll reports (PAY-010, IMP-102): the tables of cost by department, salary structure and
// year to date. Pure functions; the API gives every figure, and the only sums made here are a
// year-to-date row's total and a structure column's missing zero, in paise. The CSV files are
// made by the API (D-08, Z-09b3b: apps/api/internal/payroll/payroll_csv.go).
import type { Schemas } from "@acube/api-client";
import { paise, rupees } from "./payroll-logic";

type YearToDate = Schemas["YearToDateReport"];
type Item = Schemas["ReportItem"];

export const departmentName = (d: { department: { name: string } | null }) => d.department?.name ?? "No department";

/** A department's share of the month's cost, in whole percent ("66"). */
export function costShare(cost: string, total: string): number {
  const t = paise(total);
  return t === 0n ? 0 : Number((paise(cost) * 100n + t / 2n) / t);
}

/** Items a payslip has one of a month they are for, each named for its month (late unpaid leave,
 * Z-23b; recoveries, Z-23c; arrears, Z-23d): one row in the year, under a plain name. */
const MONTHLY_ROWS: Readonly<Record<string, string>> = {
  LOP_ADJ: "Unpaid leave of earlier months",
  SAL_REC: "Excess salary recovered",
  ARREARS: "Salary arrears",
};

/** The structure's components in one order: earnings, then deductions, each as first seen. */
function columns(items: readonly (readonly Item[])[]): Item[] {
  const seen = new Map<string, Item>();
  for (const kind of ["earning", "deduction"] as const)
    for (const list of items)
      for (const i of list)
        if (i.kind === kind && !seen.has(i.code)) seen.set(i.code, { ...i, name: MONTHLY_ROWS[i.code] ?? i.name });
  return [...seen.values()];
}

const valueOf = (items: readonly Item[], code: string) =>
  rupees(items.filter((i) => i.code === code).reduce((a, i) => a + paise(i.value), 0n));

export type YtdRow = { code: string; name: string; kind: "earning" | "deduction"; values: string[]; total: string };

/** One row per component, a column per month, and the year's total. */
export function yearToDateRows(r: YearToDate): YtdRow[] {
  return columns(r.months.map((m) => m.items)).map((c) => {
    const values = r.months.map((m) => valueOf(m.items, c.code));
    return { code: c.code, name: c.name, kind: c.kind, values, total: rupees(values.reduce((a, v) => a + paise(v), 0n)) };
  });
}

/** The year's sum of one of a month's figures. */
export const yearTotal = (r: YearToDate, pick: (m: YearToDate["months"][number]) => string) =>
  rupees(r.months.reduce((a, m) => a + paise(pick(m)), 0n));

export const taxYearName = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;

/** Service as "6 y 6 m". */
export const service = (years: number, months: number) => `${years} y ${months} m`;
