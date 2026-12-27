// UX-D-014 (Payslips.dc.html L1350-1372, the YTD tab): the person's paid payslips of a tax year by
// month, April to March; an off-cycle run is added to its month. Months not paid yet stay empty: a
// projection would need payroll's own computation, so none is made here (a recorded deviation).
import type { Schemas } from "@acube/api-client";
import { paise, rupees, shortMonth, taxYearOf } from "./payroll-logic";

type Summary = Schemas["PayslipSummary"];
export type YtdMonth = { period: string; paid: boolean; gross: string; deductions: string; tds: string; net: string };
const FIGURES = ["gross", "deductions", "tds", "net"] as const;

export function ytdMonths(slips: readonly Summary[], taxYear: number): YtdMonth[] {
  return Array.from({ length: 12 }, (_, i) => {
    const m = (i + 3) % 12; // April first
    const period = `${taxYear + (i >= 9 ? 1 : 0)}-${String(m + 1).padStart(2, "0")}`;
    const here = slips.filter((s) => s.period === period && taxYearOf(s.period) === taxYear);
    const sum = (k: (typeof FIGURES)[number]) => rupees(here.reduce((t, s) => t + paise(s[k]), 0n));
    return { period, paid: here.length > 0, gross: sum("gross"), deductions: sum("deductions"), tds: sum("tds"), net: sum("net") };
  });
}

export function ytdTotals(months: readonly YtdMonth[]) {
  const paid = months.filter((m) => m.paid);
  const sum = (k: (typeof FIGURES)[number]) => rupees(paid.reduce((t, m) => t + paise(m[k]), 0n));
  return { months: paid.length, gross: sum("gross"), deductions: sum("deductions"), tds: sum("tds"), net: sum("net") };
}

const ROWS: [(typeof FIGURES)[number], string][] = [
  ["gross", "Gross pay"],
  ["deductions", "Deductions"],
  ["tds", "of which income tax (TDS)"],
  ["net", "Net pay"],
];
export const ytdRowLabels = ROWS;

/** The year's table as CSV: a row a figure, a column a month and the total; unpaid months empty. */
export function ytdCsv(months: readonly YtdMonth[], taxYear: number): string {
  const total = ytdTotals(months);
  const head = [`Tax year ${taxYear}-${String((taxYear + 1) % 100).padStart(2, "0")}`, ...months.map((m) => shortMonth(m.period)), "Total"];
  const rows = ROWS.map(([k, label]) => [label, ...months.map((m) => (m.paid ? m[k] : "")), total[k]]);
  return [head, ...rows].map((r) => r.join(",")).join("\r\n") + "\r\n";
}
