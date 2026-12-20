// Words and figures for payroll runs and payslips (IMP-081). Pure functions, no API calls.
// Amounts arrive from the API as decimal strings of rupees ("95133.00"); they are only
// formatted here, never added up: the API computes every total. The one exception is the
// salary register's total row, which adds each column in whole paise and must equal the
// totals the API gave the run, or no file is made (registerCsv).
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

/** "2026-11" → "2026-10": the month a run is compared with (IMP-091). */
export const previousPeriod = (period: string) => shift(period, -1);

export const isZero = (v: string) => /^-?0*(\.0*)?$/.test(v);

/** A change in rupees with its sign: "+ ₹25,000", "− ₹3,333.50", or "₹0". */
export function signedMoney(value: string): string {
  if (isZero(value)) return "₹0";
  return value.startsWith("-") ? `− ${money(value.slice(1))}` : `+ ${money(value)}`;
}

/** The change as a share of the month before, to one decimal ("+11.1%"); its sign is the
 * change's, so a small fall still reads as one. Empty when the month before paid nothing. */
export function changePercent(change: string, was: string): string {
  const base = paise(was);
  if (base === 0n) return "";
  const neg = change.startsWith("-");
  const c = paise(neg ? change.slice(1) : change);
  const tenths = (c * 1000n + base / 2n) / base; // tenths of a percent, half up
  const text = `${tenths / 10n}.${tenths % 10n}%`;
  return c === 0n ? text : `${neg ? "−" : "+"}${text}`;
}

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

/** How a person's arrears were worked out (IMP-093): "₹2,500 a month × 2 months (Sep 2026 to
 * Oct 2026)" when every month is owed the same, otherwise each month in turn. */
export function arrearsCalc(months: readonly { period: string; value: string }[]): string {
  const first = months[0];
  if (!first) return "";
  // Z-23c: a month below zero is a back-dated decrease recovered.
  const how = (v: string) => (v.startsWith("-") ? " recovered" : "");
  if (months.length === 1) return `${money(first.value)}${how(first.value)} for ${shortMonth(first.period)}`;
  if (months.every((m) => Number(m.value) === Number(first.value))) {
    return `${money(first.value)} a month${how(first.value)} × ${months.length} months (${shortMonth(first.period)} to ${shortMonth(months.at(-1)!.period)})`;
  }
  return months.map((m) => `${shortMonth(m.period)} ${money(m.value)}${how(m.value)}`).join(" · ");
}

/** Arrears for a month of an earlier tax year can get relief under section 89 (IMP-093); a
 * back-dated decrease recovered (Z-23c) gets none. */
export function arrearsTaxYear(runPeriod: string, months: readonly { period: string; value?: string }[]): string {
  const year = taxYearOf(runPeriod);
  const paid = months.filter((m) => !m.value?.startsWith("-"));
  if (paid.length === 0) return "Recovery";
  return paid.some((m) => taxYearOf(m.period) < year) ? "Earlier tax year · relief" : "Same tax year";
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
export function runSteps(r: RunLike & { kind?: Run["kind"] }): Step[] {
  const at = { draft: 0, computed: 3, approved: 5, disbursed: 6 }[r.status];
  const people = r.totals.employees;
  const subs = [
    r.kind === "off_cycle" ? "One-time pay and holds" : "Loss of pay, one-time pay and holds",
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
  if (c.noPan)
    out.push({
      tag: "PAN",
      tone: "warning",
      text: `${people(c.noPan, "employee has", "employees have")} no valid PAN`,
      sub: "Tax is deducted at the higher rate (s.206AA). Add the PAN on their profile, then compute again.",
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
  no_pan: "No PAN",
  loan_short: "Loan not fully recovered",
  eps_enrol: "Enrol in EPS?",
  eps_check: "Check EPS membership",
};

export const LINE_PROBLEM_WORDS: Record<NonNullable<Schemas["PayrollRunLine"]["problem"]>, string> = {
  no_salary: "No salary on record",
  no_bank: "No primary bank account",
  negative_net: "Deductions are more than pay",
};

/** Half days as words: 2 → "2", 2.5 → "2½". */
export function days(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return n < 1 ? "½" : `${Math.floor(n)}½`;
}

const SHORT = MONTHS.map((m) => m.slice(0, 3));

/** A leave request's dates, short: "12 Nov", "12–16 Nov", "30 Nov – 1 Dec", or with the
 * years when they differ. */
export function dayRange(start: string, end: string): string {
  const [sy, sm, sd] = start.split("-").map(Number) as [number, number, number];
  const [ey, em, ed] = end.split("-").map(Number) as [number, number, number];
  const s = `${sd} ${SHORT[sm - 1]}`;
  if (start === end) return s;
  if (sy === ey && sm === em) return `${sd}–${ed} ${SHORT[sm - 1]}`;
  if (sy === ey) return `${s} – ${ed} ${SHORT[em - 1]}`;
  return `${s} ${sy} – ${ed} ${SHORT[em - 1]} ${ey}`;
}

/** One side of a month whose PF wage ceiling changed (IMP-187): "1–16 Sep, ceiling ₹15,000". */
export function pfPartText(p: Schemas["PfCeilingPart"]): string {
  return `${dayRange(p.from, p.to)}, ceiling ${money(p.ceiling)}`;
}

/** One unpaid leave request in a run's loss of pay (IMP-095):
 * "Leave without pay, 12–16 Nov: 2½ days". */
export function unpaidLeaveText(l: { leaveType: string; startDate: string; endDate: string; days: number }): string {
  return `${l.leaveType}, ${dayRange(l.startDate, l.endDate)}: ${days(l.days)} ${l.days === 1 || l.days === 0.5 ? "day" : "days"}`;
}

// ---- The salary register (PAY-010, IMP-087) ----

/** "1234.50" → 123450n paise, exactly. Register amounts are never negative: a negative net
 * blocks approval, and the register exists only for approved runs. */
/** A non-negative rupee string in whole paise. */
export const paise = (v: string): bigint => {
  const neg = v.startsWith("-");
  const [w = "0", f = ""] = (neg ? v.slice(1) : v).split(".");
  const p = BigInt(w || "0") * 100n + BigInt((f + "00").slice(0, 2));
  return neg ? -p : p;
};
/** Paise as rupees ("-3225.81"): a negative keeps its paise (a late unpaid leave charge, Z-23b). */
export const rupees = (p: bigint): string => {
  const a = p < 0n ? -p : p;
  return `${p < 0n ? "-" : ""}${a / 100n}.${(a % 100n).toString().padStart(2, "0")}`;
};
/** The net-pay card's line: how many are paid to the bank, what is still held, and what was
 * released after approval to be paid in a later bank advice batch (IMP-090). */
export function paidToLine(t: Schemas["PayrollRunTotals"]): string {
  const released = t.released ?? 0;
  const held = t.held - released;
  const paidTo = t.employees - held;
  const parts = [`To ${paidTo} bank ${paidTo === 1 ? "account" : "accounts"}`];
  if (held) parts.push(`${held} on hold (${money(rupees(paise(t.heldNet) - paise(t.releasedNet ?? "0.00")))})`);
  if (released) parts.push(`${released} released (${money(t.releasedNet)})`);
  return parts.join(" · ");
}

// The register and the journal as CSV are made by the API (D-08, Z-09b3b):
// apps/api/internal/payroll/payroll_csv.go.

// ---- The bank advice (PAY-011, IMP-088; owner decision Q-28) ----

// ---- Off-cycle runs (IMP-092) ----

/** "Diwali bonus · November 2026" for an off-cycle run; "November 2026" for the monthly one. */
export const runName = (r: { period: string; label?: string | null }) => (r.label ? `${r.label} · ${monthName(r.period)}` : monthName(r.period));

/** The start of an export's file name, different for each run of a month. */
export function fileStem(r: { period: string; label?: string | null }): string {
  if (!r.label) return r.period;
  const slug = r.label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${r.period}-off-cycle${slug ? `-${slug}` : ""}`;
}

/** Employed on some day of the month: joined by its last day and not gone before its first. */
export function employedIn(period: string, joiningDate: string, exitDate: string | null): boolean {
  const [y, m] = period.split("-").map(Number);
  const last = `${period}-${String(new Date(Date.UTC(y!, m!, 0)).getUTCDate()).padStart(2, "0")}`;
  return joiningDate <= last && (exitDate === null || exitDate >= `${period}-01`);
}