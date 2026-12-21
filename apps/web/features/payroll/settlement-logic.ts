// The full-and-final settlement's words (HR-011; IMP-125, IMP-126b; DESIGN_SPEC_EXITS.md "Full &
// final tab", Exits.dc.html L2337-2351). The API works out every amount, due date and status
// (BR-EXT-001, provisional); this module only words them: the lines in the design's "Settlement"
// key-values (Indian grouping, "−₹" with U+2212 for what is taken off), the design's F&F status,
// who acts next before a settlement exists, when the letters open (from the last working day, as
// the API allows; the design's after-Paid rule is overridden, IMP-074), the start form's checks and
// a sentence for every refusal of the settlement API.
import { failMessage, type Fail } from "@/lib/api-result";
import type { Schemas } from "@acube/api-client";
import { money, isZero } from "./payroll-logic";
import { runRefusal, type Settlement, type SettlementLine } from "./payroll-client";
import { exportRefusal } from "@/features/files/export-messages";

type ExitStatus = Schemas["ExitStatus"];
type RunStatus = Schemas["PayrollRunStatus"];
type SeparationType = Schemas["ExitSeparationType"];
export type Tone = "error" | "warning" | "info" | "success" | "neutral" | "primary";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2 Feb 2027". */
export function dateWords(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MONTHS[m! - 1]} ${y}`;
}

/** A line's amount: earnings and notes as they are, deductions and recoveries taken off ("−₹"). */
export function lineAmount(l: SettlementLine): string {
  if (isZero(l.value)) return "₹0";
  return l.kind === "deduction" || l.kind === "recovery" ? `−${money(l.value)}` : money(l.value);
}

/** The lines that make the net, and the notes shown beside it (info lines are not counted). */
export function statementRows(s: Pick<Settlement, "lines">): { counted: SettlementLine[]; notes: SettlementLine[] } {
  const lines = [...s.lines].sort((a, b) => a.position - b.position);
  return { counted: lines.filter((l) => l.kind !== "info"), notes: lines.filter((l) => l.kind === "info") };
}

/** The design's F&F status (FFT, L2337) from the exit's status and, for payroll, the run's. */
export function ffStatus(status: ExitStatus | null, runStatus?: RunStatus): [string, Tone] {
  if (status === "closed") return ["Paid", "success"];
  if (status === "settled") return ["Approved, to be paid", "primary"];
  if (status === "settling") return runStatus === "draft" ? ["Calculating", "info"] : ["Awaiting approval", "warning"];
  return ["Not started", "neutral"];
}

const hasGratuity = (s: Pick<Settlement, "lines">) => s.lines.some((l) => l.code === "GRATUITY" && l.kind === "earning" && !isZero(l.value));

export type DueRow = { label: string; date: string; overdue: boolean };
/** The due dates: the settlement (LWD + 2 working days), gratuity (LWD + 30) when payable, the letters. */
export function dueRows(s: Pick<Settlement, "due" | "lines" | "status">): DueRow[] {
  const paid = s.status === "closed";
  const rows: DueRow[] = [{ label: "Settlement due", date: dateWords(s.due.settlement), overdue: !paid && s.due.settlementOverdue }];
  if (hasGratuity(s)) rows.push({ label: "Gratuity due", date: dateWords(s.due.gratuity), overdue: !paid && s.due.gratuityOverdue });
  rows.push({ label: "Letters due", date: dateWords(s.due.letters), overdue: false });
  return rows;
}

type ExitLike = { status: ExitStatus; finalLastWorkingDay: string | null };
const settleable: ExitStatus[] = ["confirmed", "clearing"];

/** Who acts next while an exit has no settlement (the Full & final tab's empty state). */
export function nextStep(x: ExitLike, today: string): string {
  if (x.status === "withdrawn") return "This exit was withdrawn, so there is no settlement.";
  if (x.status === "cancelled") return "This exit was cancelled, so there is no settlement.";
  if (x.status === "submitted") return "The manager accepts the resignation, then HR confirms the terms. Payroll settles the exit after the last working day.";
  if (x.status === "accepted") return "HR confirms the terms next. Payroll settles the exit after the last working day.";
  if (settleable.includes(x.status) && x.finalLastWorkingDay) {
    return x.finalLastWorkingDay < today
      ? "The last working day has passed. Payroll opens the settlement next, under Payroll runs › Settlements."
      : `Payroll opens the settlement after the last working day, ${dateWords(x.finalLastWorkingDay)}. Clearance never holds it.`;
  }
  return "Payroll opens the settlement under Payroll runs › Settlements.";
}

const letterReady: ExitStatus[] = ["confirmed", "clearing", "settling", "settled", "closed"];
/** The service certificate and relieving letter: from the final LWD of a confirmed exit (IMP-125). */
export const lettersOpen = (x: ExitLike, today: string) =>
  letterReady.includes(x.status) && !!x.finalLastWorkingDay && x.finalLastWorkingDay <= today;

/** Notice pay in lieu is paid on an exit the employer starts (IMP-125, 422 employer_only). */
export const employerInitiated = (t: SeparationType) => t === "termination" || t === "end_of_contract" || t === "retirement";

export type StartDraft = { payDate: string; inLieu: string; leave: string };
export type StartErrors = Partial<Record<keyof StartDraft, string>>;
export const INPUT_WORDS = {
  inLieu: "Enter whole days from 0 to 365.",
  leave: "Enter days as a number with up to two decimals, for example 12.5.",
};

/** Checks the optional inputs shared by Start and Compute again. */
export function inputErrors(d: Omit<StartDraft, "payDate">): StartErrors {
  const e: StartErrors = {};
  if (d.inLieu.trim() && (!/^\d{1,3}$/.test(d.inLieu.trim()) || Number(d.inLieu) > 365)) e.inLieu = INPUT_WORDS.inLieu;
  if (d.leave.trim() && !/^\d{1,4}(\.\d{1,2})?$/.test(d.leave.trim())) e.leave = INPUT_WORDS.leave;
  return e;
}

// ---- Gratuity inputs (Z-22a, KL-103; BR-GRT-001 Q4 and SS Code s.53(6)) ----

export type ForfeitureGround = Schemas["GratuityForfeitureGround"];
export type GratuityDraft = { days: string; ground: "" | ForfeitureGround; forfeited: string; reason: string };
export type GratuityErrors = Partial<Record<keyof GratuityDraft, string>>;

/** The s.53(6) grounds, as a sentence ends: "₹25,000 · damage or loss to the company's property". */
export const GROUND_WORDS: Record<ForfeitureGround, string> = {
  damage: "damage or loss to the company's property",
  misconduct: "riotous or disorderly conduct or violence",
  moral_turpitude: "an offence involving moral turpitude",
};

/** The days payroll confirms (0 to 366) and a forfeiture's amount and reason, when a ground is chosen. */
export function gratuityErrors(d: GratuityDraft): GratuityErrors {
  const e: GratuityErrors = {};
  if (d.days.trim() && (!/^\d{1,3}$/.test(d.days.trim()) || Number(d.days.trim()) > 366)) e.days = "Enter whole days from 0 to 366.";
  if (d.ground) {
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(d.forfeited.trim())) e.forfeited = "Enter the amount forfeited in rupees, for example 25000.";
    const n = d.reason.trim().length;
    if (n < 3 || n > 500) e.reason = "Give the reason in 3 to 500 characters.";
  }
  return e;
}

/** The gratuity inputs as the API takes them: null when empty; the forfeiture only with a ground. */
export function gratuityInputsOf(d: GratuityDraft) {
  return {
    gratuityDaysWorked: d.days.trim() ? Number(d.days.trim()) : null,
    gratuityForfeiture: d.ground ? { forfeited: d.forfeited.trim(), ground: d.ground, reason: d.reason.trim() } : null,
  };
}

/** The days worked in the 12 months before exit: payroll's entry, attendance's count, or none. */
export function gratuityWorkedWords(s: Pick<Settlement, "gratuityDaysCounted" | "gratuityDaysEntered">): string {
  if (s.gratuityDaysEntered !== null) {
    return s.gratuityDaysCounted !== null
      ? `${s.gratuityDaysEntered} days (entered by payroll; attendance shows ${s.gratuityDaysCounted})`
      : `${s.gratuityDaysEntered} days (entered by payroll)`;
  }
  return s.gratuityDaysCounted !== null ? `${s.gratuityDaysCounted} days, from attendance` : "Attendance shows none";
}

/** The start form: a pay date on or after the first of the LWD's month, and the optional inputs. */
export function startErrors(d: StartDraft, lastWorkingDay: string): StartErrors {
  const e: StartErrors = {};
  const first = `${lastWorkingDay.slice(0, 7)}-01`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.payDate)) e.payDate = "Choose the pay date.";
  else if (d.payDate < first) e.payDate = `The pay date is on or after ${dateWords(first)}, the first of the last working day's month.`;
  return { ...e, ...inputErrors(d) };
}

const CONFLICT: Record<string, string> = {
  no_salary: "No salary is in force on the last working day. Record it under Salary structures, then compute the settlement.",
  no_settings: "Payroll settings are not saved yet. Save them, then start the settlement.",
  invalid_inputs: "The settlement can't be worked out from these records. Check the salary, leave and exit terms, then compute again.",
  settlement_exists: "This exit already has a settlement. Refresh to open it.",
  not_confirmed: "HR confirms the exit before it is settled.",
  not_due: "The settlement is opened after the last working day.",
  run_locked: "This settlement is approved and locked. Nothing in it can change.",
  not_computed: "Compute the settlement before approving it.",
  inputs_changed: "The records this settlement reads changed since it was computed. Compute it again, then approve.",
  arrears_changed: "Another run has paid some of these arrears since this settlement was computed. Compute it again, then approve.",
  leave_adjusted: "Another run has charged or refunded some of this late unpaid leave since this settlement was computed. Compute it again, then approve.",
  leave_encashed: "Another run has paid some of this year-end leave encashment since this settlement was computed. Compute it again, then approve.",
  claims_open: "Some of the leaver's expense claims still wait for a decision. Verify, send back or reject each, then approve.",
  earlier_run_unlocked: "An earlier payroll run of this tax year was unlocked since this settlement was computed. Compute it again, then approve.",
  run_problems: "Record the employee's bank account, compute the settlement again, then approve.",
  not_approved: "The statement is issued once the settlement is approved.",
  already_disbursed: "This settlement is already marked paid.",
  settled_leaver: "Someone in this run has a full-and-final settlement that already pays this month. Compute the run again to leave them out, then approve.",
  settlement_run: "This is a full-and-final settlement: work on it under Payroll runs › Settlements.",
};
const FORBIDDEN: Record<string, string> = {
  maker_checker: "You computed this settlement, so someone else approves it.",
  own_settlement: "This is your own settlement: someone else handles it.",
};

/** A sentence for each refusal of the settlement API (IMP-125), and the generic ones it shares with runs. */
export function settlementRefusal(f: Fail): string {
  if (f.kind === "conflict") return (f.code && (CONFLICT[f.code] ?? runRefusal(f.code))) || failMessage(f);
  if (f.kind === "forbidden") return (f.code && (FORBIDDEN[f.code] ?? runRefusal(f.code))) || failMessage(f);
  if (f.kind === "not_found") return "This settlement is no longer there, or isn't yours to see. Refresh the page.";
  if (f.kind === "invalid" && Object.values(f.fields).includes("too_many_rows")) return exportRefusal("too_many_rows", "payments");
  return failMessage(f);
}
