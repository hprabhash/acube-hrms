// Words and checks for the pay cycle and the salary structure template on Payroll › Settings
// (IMP-163; owner decisions 2026-12-16 items 7 and 8, F3; BR-PAY-002, BR-PAY-003). The server
// decides every value and refuses a bad one; this only checks the form before sending it and says
// what the values mean.
import { formatDate } from "@/features/security/format";
import type { RunAfterCutoff } from "./payroll-client";

export type CycleDraft = {
  templateBasicPercent: string;
  templateHraPercent: string;
  templateHraMetroPercent: string;
  gratuityPercent: string;
  maternityMedicalBonus: string;
};
export type CycleField = keyof CycleDraft;

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;
const RUPEES = /^\d{1,10}(\.\d{1,2})?$/;

/** The form's field errors, by field. Special allowance is the balance, so Basic and either HRA
 * rate never come to more than the gross. */
export function cycleErrors(d: CycleDraft): Partial<Record<CycleField, string>> {
  const e: Partial<Record<CycleField, string>> = {};
  const pct = (k: CycleField) => {
    const v = d[k].trim();
    if (!PERCENT.test(v) || Number(v) > 100) e[k] = "Give a percentage from 0 to 100, with up to two decimal places.";
    return Number(v);
  };
  const basic = pct("templateBasicPercent");
  const hra = pct("templateHraPercent");
  const metro = pct("templateHraMetroPercent");
  pct("gratuityPercent");
  if (!e.templateBasicPercent && basic === 0) e.templateBasicPercent = "Basic is more than 0% of gross.";
  const bonus = d.maternityMedicalBonus.trim();
  if (!RUPEES.test(bonus) || Number(bonus) > 1000000) e.maternityMedicalBonus = "Give an amount in rupees, up to ₹10,00,000.";
  if (!e.templateBasicPercent && !e.templateHraPercent && !e.templateHraMetroPercent) {
    const over = (h: number) => Math.round(basic * 100) * (10000 + Math.round(h * 100)) > 10000 * 10000;
    const words = "Basic and this HRA come to more than the gross, so Special allowance would be negative. Lower Basic or HRA.";
    if (over(hra)) e.templateHraPercent = words;
    if (over(metro)) e.templateHraMetroPercent = words;
  }
  return e;
}

/** "50.00" as "50%", "40.50" as "40.5%". */
export function percentWords(p: string): string {
  const n = Number(p);
  return Number.isFinite(n) ? `${n}%` : p;
}

/** One line on the template in force. */
export function templateLine(d: { templateBasicPercent: string; templateHraPercent: string; templateHraMetroPercent: string; hraMetro: boolean }): string {
  const hra = d.hraMetro ? d.templateHraMetroPercent : d.templateHraPercent;
  return `Basic ${percentWords(d.templateBasicPercent)} of monthly gross; HRA ${percentWords(hra)} of Basic${d.hraMetro ? " (metro rate)" : ""}; Special allowance the balance.`;
}

/** The pay date rule in words. */
export function payDateWords(rule: "last_working_day" | "fixed_day", payDay: number): string {
  return rule === "last_working_day"
    ? "The last working day of the month, by the company's working week and published holidays."
    : `Day ${payDay} of the month paid (its last day in a shorter month), or the working day before it when that day is a weekly off or a holiday.`;
}

/** "the 25th", "the 1st", "the 22nd". */
export function ordinalDay(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `the ${n}${s}`;
}

/** The cutoff in words. */
export function cutoffWords(day: number): string {
  return `Salary changes, unpaid leave, claims and loans recorded after ${ordinalDay(day)} (the month's last day in a shorter month) are listed on the run for review. They are not moved to the next month.`;
}

const KIND: Record<RunAfterCutoff["kind"], string> = {
  salary_revision: "Salary revision",
  unpaid_leave: "Unpaid leave or loss of pay",
  claim: "Reimbursement claim",
  loan: "Loan or advance",
};

/** What a late input is, and what it refers to. */
export function afterCutoffKind(k: RunAfterCutoff["kind"]): string {
  return KIND[k] ?? k;
}

export function afterCutoffReference(a: Pick<RunAfterCutoff, "kind" | "reference">): string {
  const day = (d: string) => formatDate(`${d}T00:00:00Z`, "UTC");
  if (a.kind === "salary_revision" && /^\d{4}-\d{2}-\d{2}$/.test(a.reference)) return `From ${day(a.reference)}`;
  if (a.kind === "unpaid_leave") {
    const [from, to] = a.reference.split("/");
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) return to && to !== from ? `${day(from)} to ${day(to)}` : day(from);
  }
  return a.reference;
}
