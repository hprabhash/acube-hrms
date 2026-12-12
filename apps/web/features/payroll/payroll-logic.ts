// Words and figures for payroll runs and payslips (IMP-081). Pure functions, no API calls.
// Amounts arrive from the API as decimal strings of rupees ("95133.00"); they are only
// formatted here, never added up: the API computes every total.
import type { Schemas } from "@acube/api-client";

type Run = Schemas["PayrollRun"];
export type RunLike = Pick<Run, "status" | "computedAt" | "approvedAt" | "disbursedAt" | "youComputed" | "totals">;

/** Rupees in the Indian grouping (₹2,48,63,400); paise only when there are some. */
export function money(value: string): string {
  const neg = value.startsWith("-");
  const [whole = "0", paise = "00"] = (neg ? value.slice(1) : value).split(".");
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${last3}` : last3;
  return `${neg ? "−" : ""}₹${grouped}${/^0*$/.test(paise) ? "" : `.${paise.padEnd(2, "0")}`}`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-11" → "November 2026". */
export function monthName(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return `${MONTHS[m! - 1]} ${y}`;
}

/** "2026-11" → "Nov 2026". */
export function shortMonth(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return `${MONTHS[m! - 1]!.slice(0, 3)} ${y}`;
}

const shift = (period: string, months: number) => {
  const [y, m] = period.split("-").map(Number);
  const n = y! * 12 + (m! - 1) + months;
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;
};

/** The month to suggest for a new run: the one after the newest run, else today's month. */
export function nextPeriod(periods: readonly string[], today: string): string {
  const newest = [...periods].sort().at(-1);
  return newest ? shift(newest, 1) : today.slice(0, 7);
}

/** The April-to-March tax year a period falls in, named by the year it starts. */
export function taxYearOf(period: string): number {
  const [y, m] = period.split("-").map(Number);
  return m! >= 4 ? y! : y! - 1;
}

/** The payslips in the same tax year as `period`, oldest first. */
export function taxYearSlips<T extends { period: string }>(slips: readonly T[], period: string): T[] {
  const year = taxYearOf(period);
  return slips.filter((s) => taxYearOf(s.period) === year).sort((a, b) => a.period.localeCompare(b.period));
}

export type Step = { label: string; sub: string; state: "done" | "current" | "todo" };

const time = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "";

/** The six steps of a run (Payroll.dc.html), and where the run is. */
export function runSteps(r: RunLike): Step[] {
  const at = { draft: 0, computed: 3, approved: 5, disbursed: 6 }[r.status];
  const people = r.totals.employees;
  const subs = [
    "Loss of pay, one-time pay and holds",
    r.status === "draft" ? (r.computedAt ? "Changed since; compute again" : "Not computed yet") : `${people} ${people === 1 ? "payslip" : "payslips"} computed`,
    "EPF, ESI, PT, LWF and TDS",
    r.status === "draft" ? "After computing" : "Check the problems and changes",
    r.approvedAt ? `Approved ${time(r.approvedAt)}` : "By someone who did not compute it",
    r.disbursedAt ? `Marked paid ${time(r.disbursedAt)}` : "Pay, then mark paid",
  ];
  return ["Inputs", "Compute", "Statutory", "Review", "Approve", "Disburse"].map((label, i) => ({
    label,
    sub: subs[i]!,
    state: i < at ? "done" : i === at ? "current" : "todo",
  }));
}

export type Check = { tag: string; tone: "error" | "warning" | "info"; text: string; sub: string };

const PROBLEM_WORDS: Record<Schemas["RunProblem"]["problem"], string> = {
  no_bank: "no primary bank account",
  negative_net: "deductions are more than pay",
};

const people = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The review checks for a computed run: what blocks approval first, then what to look at. */
export function reviewChecks(d: Pick<Schemas["PayrollRunDetail"], "problems" | "counts">): Check[] {
  const out: Check[] = [];
  const c = d.counts;
  if (d.problems.length)
    out.push({
      tag: "Error",
      tone: "error",
      text: `${people(d.problems.length, "payslip", "payslips")} can't be approved`,
      sub: d.problems.map((p) => `${p.employee.name}: ${PROBLEM_WORDS[p.problem]}`).join(" · "),
    });
  if (c.noSalary)
    out.push({
      tag: "Salary",
      tone: "error",
      text: `${people(c.noSalary, "employee has", "employees have")} no salary on record`,
      sub: "They are left out of the totals. Record a salary, then compute again.",
    });
  if (c.lop)
    out.push({
      tag: "LOP",
      tone: "warning",
      text: `${people(c.lop, "employee has", "employees have")} loss-of-pay days`,
      sub: "Entered under This month's changes",
    });
  if (c.joiners)
    out.push({ tag: "New", tone: "info", text: `${people(c.joiners, "joiner", "joiners")} prorated from their joining date`, sub: "Paid for the days employed" });
  if (c.leavers)
    out.push({ tag: "Exit", tone: "info", text: `${people(c.leavers, "leaver", "leavers")} prorated to their last day`, sub: "Final settlement is separate" });
  if (c.held)
    out.push({ tag: "Hold", tone: "error", text: `${people(c.held, "salary", "salaries")} on hold`, sub: "Computed and taxed, not paid to the bank" });
  if (c.variable)
    out.push({ tag: "Pay", tone: "info", text: `${people(c.variable, "one-time payment", "one-time payments")} this month`, sub: "Not prorated" });
  return out;
}

export const STATUS_WORDS: Record<Run["status"], string> = {
  draft: "Draft",
  computed: "Computed",
  approved: "Approved and locked",
  disbursed: "Paid",
};

export const STATUTORY_WORDS: Record<Schemas["StatutoryDue"]["code"], string> = {
  EPF: "Provident fund (EPF, EPS, EDLI)",
  ESI: "Employees' State Insurance",
  PT: "Professional tax",
  LWF: "Labour Welfare Fund",
  TDS: "Income tax deducted (TDS)",
};

export const FLAG_WORDS: Record<Schemas["PayrollRunLine"]["flags"][number], string> = {
  joiner: "Joiner",
  leaver: "Leaver",
  lop: "Loss of pay",
  held: "On hold",
};

export const LINE_PROBLEM_WORDS: Record<NonNullable<Schemas["PayrollRunLine"]["problem"]>, string> = {
  no_salary: "No salary on record",
  no_bank: "No primary bank account",
  negative_net: "Deductions are more than pay",
};

/** Half days as words: 2 → "2", 2.5 → "2½". */
export function days(n: number): string {
  return Number.isInteger(n) ? String(n) : `${Math.floor(n)}½`;
}
