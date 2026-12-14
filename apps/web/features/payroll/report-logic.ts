// Payroll reports (PAY-010, IMP-102): the tables and CSV files of cost by department, salary
// structure and year to date. Pure functions; the API gives every figure, and the only sums
// made here are a year-to-date row's total and a structure column's missing zero, in paise.
import type { Schemas } from "@acube/api-client";
import { toCsv } from "@/features/reports/reports-client";
import { paise, rupees, shortMonth } from "./payroll-logic";

type DepartmentCostReport = Schemas["DepartmentCostReport"];
type StructureReport = Schemas["SalaryStructureReport"];
type YearToDate = Schemas["YearToDateReport"];
type Item = Schemas["ReportItem"];

export const departmentName = (d: { department: { name: string } | null }) => d.department?.name ?? "No department";

/** A department's share of the month's cost, in whole percent ("66"). */
export function costShare(cost: string, total: string): number {
  const t = paise(total);
  return t === 0n ? 0 : Number((paise(cost) * 100n + t / 2n) / t);
}

export function departmentCostCsv(r: DepartmentCostReport): string {
  const row = (name: string, c: Schemas["DepartmentCost"]) => [name, c.headcount, c.gross, c.employerPf, c.employerOther, c.cost];
  return toCsv(
    ["Department", "Headcount", "Gross pay", "Employer PF", "Other employer contributions", "Monthly cost"],
    [...r.departments.map((d) => row(departmentName(d), d)), row("Total", r.totals)],
  );
}

/** The structure's components in one order: earnings, then deductions, each as first seen. */
function columns(items: readonly (readonly Item[])[]): Item[] {
  const seen = new Map<string, Item>();
  for (const kind of ["earning", "deduction"] as const)
    for (const list of items) for (const i of list) if (i.kind === kind && !seen.has(i.code)) seen.set(i.code, i);
  return [...seen.values()];
}

const valueOf = (items: readonly Item[], code: string) =>
  rupees(items.filter((i) => i.code === code).reduce((a, i) => a + paise(i.value), 0n));

export function structureCsv(r: StructureReport): string {
  const cols = columns(r.rows.map((x) => x.items));
  return toCsv(
    ["Employee code", "Employee", "Department", "Branch", "Effective from", "Annual CTC", ...cols.map((c) => c.name), "Monthly gross"],
    r.rows.map((x) => [x.employee.code, x.employee.name, x.department, x.branch, x.effectiveFrom, x.annualCtc, ...cols.map((c) => valueOf(x.items, c.code)), x.gross]),
  );
}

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

export function yearToDateCsv(r: YearToDate): string {
  const summary = (name: string, pick: (m: YearToDate["months"][number]) => string) => [name, "", ...r.months.map(pick), yearTotal(r, pick)];
  return toCsv(
    ["Component", "Kind", ...r.months.map((m) => shortMonth(m.period)), "Total"],
    [
      ...yearToDateRows(r).map((x) => [x.name, x.kind === "earning" ? "Earning" : "Deduction", ...x.values, x.total]),
      summary("Gross pay", (m) => m.gross),
      summary("Total deductions", (m) => m.deductions),
      summary("Net pay", (m) => m.net),
      summary("Income tax (TDS)", (m) => m.tds),
    ],
  );
}

/** Service as "6 y 6 m". */
export const service = (years: number, months: number) => `${years} y ${months} m`;

export function gratuityCsv(r: Schemas["GratuityReport"]): string {
  return toCsv(
    ["Employee code", "Employee", "Joining date", "Service years", "Service months", "Monthly wages", "Years counted", "Accrued liability", "Payable on resignation"],
    [
      ...r.rows.map((x) => [x.employee.code, x.employee.name, x.joiningDate, x.serviceYears, x.serviceMonths, x.wages, x.yearsCounted, x.accrued, x.payable]),
      ["Total", "", "", "", "", "", "", r.totals.accrued, r.totals.payable],
    ],
  );
}

/** The tax declarations report as CSV (IMP-107): one row per old-regime submission and a total. */
export function declarationsCsv(r: Schemas["TaxDeclarationsReport"]): string {
  const cols = (x: Schemas["TaxDeclarationsReportRow"]) => [x.section80C, x.rentYearly, x.d80dd, x.d80ddb, x.d80e, x.d80g, x.homeLoanInterest, x.declared];
  const totals = r.rows.reduce((acc, x) => cols(x).map((v, i) => acc[i]! + paise(v)), [0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n]);
  const n = r.rows.length;
  return toCsv(
    ["Employee code", "Employee", "Submitted", "80C declared", "Rent paid (year)", "80DD", "80DDB", "80E", "80G", "Home loan interest", "Deductions declared"],
    [
      ...r.rows.map((x) => [x.employee.code, x.employee.name, x.submittedAt.slice(0, 10), ...cols(x)]),
      [`Total (${n} ${n === 1 ? "employee" : "employees"})`, "", "", ...totals.map(rupees)],
    ],
  );
}
