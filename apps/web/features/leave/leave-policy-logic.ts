// Words for the leave policy (IMP-155; owner decisions 2026-12-16 items 4, 5, 21, 30, F1 to F3).
// The server decides every value, minimum and refusal; this only says them.
import type { LeavePolicyValues, LeaveType, WorkFromHome } from "./leave-client";

export function lawLabel(law: LeavePolicyValues["leaveLaw"]): string {
  return law === "osh_code" ? "OSH Code" : "Karnataka Shops and Commercial Establishments Act";
}

const plural = (n: string, one: string, many: string) => `${n} ${Number(n) === 1 ? one : many}`;

/** "Carry forward up to 45 days; the rest lapses at the year's end." */
export function carryForwardLine(p: Pick<LeavePolicyValues, "leaveLaw" | "carryForwardCapShopsAct" | "carryForwardCapOsh">): string {
  const osh = p.leaveLaw === "osh_code";
  const cap = osh ? p.carryForwardCapOsh : p.carryForwardCapShopsAct;
  return `Carry forward up to ${plural(cap, "day", "days")}; the rest ${osh ? "is encashed" : "lapses"} at the year's end.`;
}

/** How a leave type gives its days. */
export function typeRule(t: Pick<LeaveType, "kind" | "accrual" | "accrualPerMonth" | "annualDays" | "carryForwardCap" | "lapseAtYearEnd" | "paid">): string {
  if (t.kind === "comp_off") return "Compensatory off, from approved requests; each credit expires unused";
  if (t.kind === "optional_holiday") return "Chosen from the holiday calendar's optional days, within the yearly limit";
  if (t.kind !== "regular" && t.kind !== "unpaid") return "Per request, from the leave policy";
  if (t.accrual === "none" || (t.accrual !== "monthly" && t.annualDays == null)) return t.paid ? "No limit" : "No limit, unpaid";
  const gives = t.accrual === "monthly" ? `${plural(t.accrualPerMonth ?? "0", "day", "days")} a month` : `${plural(t.annualDays ?? "0", "day", "days")} a year in January`;
  const after = t.lapseAtYearEnd
    ? "lapses at the year's end"
    : t.carryForwardCap == null
      ? "carries forward up to the leave law's cap"
      : `carries forward up to ${plural(t.carryForwardCap, "day", "days")}`;
  return `${gives}; ${after}`;
}

type Failure = { kind: string; code?: string };

export function policyProblem(f: Failure): string | null {
  if (f.kind === "stale") return "Someone else changed the leave policy. It has been reloaded; check it and save again.";
  if (f.kind === "conflict" && f.code === "setting_locked")
    return "An org admin has locked the leave policy. It can't change until they unlock it in Admin › Policy settings.";
  return null;
}

export function closingProblem(f: Failure): string | null {
  if (f.kind !== "conflict") return null;
  switch (f.code) {
    case "year_not_ended":
      return "This year has not ended yet. Close it from 1 January.";
    case "already_closed":
      return "This year is already closed.";
    case "pending_leave":
      return "Some leave in this year is still pending. Ask the approvers to decide it, then close the year.";
    case "negative_balance":
      return "Some balances of this year are below zero. Adjust them on the employees' Leave tab, then close the year.";
    default:
      return null;
  }
}

export function wfhProblem(f: Failure): string | null {
  switch (f.code) {
    case "wfh_cap_reached":
      return "This would go over the company's monthly limit for working from home.";
    case "overlapping_request":
      return "You already have work from home or leave requested on some of these dates.";
    case "no_working_days":
      return "Choose at least one working day. Weekly offs and holidays don't count.";
    case "no_approver":
      return "Nobody can approve this yet. Ask HR to set your reporting manager.";
    case "no_employee_record":
      return "Your account is not linked to an employee record. Ask HR to link it.";
    default:
      return null;
  }
}

/** Halves as a decimal string: 35.5, 3, 0. */
const halves = (xs: string[]) => {
  const n = xs.reduce((s, x) => s + Math.round(Number(x) * 2), 0);
  return String(n / 2);
};

export function closingTotals(lines: readonly { carried: string; refusedCarried: string; lapsed: string; encashed: string }[]) {
  return {
    carried: halves(lines.map((l) => l.carried)),
    refusedCarried: halves(lines.map((l) => l.refusedCarried)),
    lapsed: halves(lines.map((l) => l.lapsed)),
    encashed: halves(lines.map((l) => l.encashed)),
  };
}

/** Pending and approved work-from-home days in the month of `today`. */
export function wfhMonthUsed(rows: readonly Pick<WorkFromHome, "startDate" | "days" | "status">[], today: string): number {
  const month = today.slice(0, 7);
  return rows.filter((r) => r.startDate.slice(0, 7) === month && (r.status === "pending" || r.status === "approved")).reduce((s, r) => s + r.days, 0);
}

type NumberKey = Exclude<keyof LeavePolicyValues, "leaveLaw" | "encashmentRate" | "sickLeaveCode" | "sickPaidOnDischarge" | "medicalBonusFreeCare" | "compOffEnabled" | "advanceAccrual" | "prorateJoiners">;

/** The policy's number values in the order shown, with their units and groups. */
export const POLICY_FIELDS: { key: NumberKey; label: string; unit: string; group: "carry" | "special" | "pay" | "wfh" | "comp" | "optional"; hint?: string }[] = [
  { key: "carryForwardCapShopsAct", label: "Carry-forward cap, Shops Act", unit: "days", group: "carry" },
  { key: "carryForwardCapOsh", label: "Carry-forward cap, OSH Code", unit: "days", group: "carry" },
  // Z-92c (D-43; provisional): empty is the API's null, the days above the carry-forward cap.
  {
    key: "encashRequestLimit",
    label: "Leave an employee may ask to encash in December",
    unit: "days a year, each leave type",
    group: "carry",
    hint: "Empty: the days above the carry-forward cap. 0 offers none. HR approves each request.",
  },
  { key: "maternityWeeks", label: "Maternity leave", unit: "weeks", group: "special" },
  { key: "maternityWeeksTwoOrMoreChildren", label: "Maternity leave with two or more surviving children", unit: "weeks", group: "special" },
  { key: "maternityWeeksAdoption", label: "Maternity leave for adopting or commissioning mothers", unit: "weeks", group: "special" },
  { key: "maternityEligibilityDays", label: "Days worked before maternity leave", unit: "days", group: "special", hint: "In the 12 months before the expected delivery." },
  { key: "miscarriageWeeks", label: "Miscarriage or medical termination", unit: "weeks", group: "special" },
  { key: "tubectomyWeeks", label: "Tubectomy", unit: "weeks", group: "special" },
  { key: "pregnancyIllnessMonths", label: "Illness from pregnancy", unit: "months", group: "special" },
  { key: "paternityDays", label: "Paternity leave", unit: "working days", group: "special" },
  { key: "bereavementDays", label: "Bereavement leave", unit: "working days", group: "special" },
  { key: "medicalBonus", label: "Maternity medical bonus", unit: "rupees", group: "pay", hint: "Paid once a birth, by the payroll run of the month the maternity leave starts, unless the company provides free care." },
  { key: "wfhMonthlyCap", label: "Work-from-home days a month", unit: "days", group: "wfh", hint: "Leave empty for no limit." },
  // Z-30b (D-20 (1)): the API keeps minutes; people set hours.
  { key: "compOffFullDayMinutes", label: "Worked time for a full day", unit: "hours", group: "comp" },
  { key: "compOffHalfDayMinutes", label: "Worked time for half a day", unit: "hours", group: "comp", hint: "Less earns nothing, and the approver cannot approve it." },
  { key: "compOffExpiryDays", label: "Credit expires after", unit: "days", group: "comp", hint: "Unused credit lapses this many days after it is credited." },
  // Z-35b (D-25 (2)).
  {
    key: "optionalHolidayLimit",
    label: "Optional holidays an employee may choose",
    unit: "days a year",
    group: "optional",
    hint: "From the holiday calendar's optional days, as leave of the optional holiday type. 0 for none.",
  },
];

/** The policy values the API keeps in minutes and people set in hours (Z-30b). */
export const HOUR_KEYS = new Set<string>(["compOffFullDayMinutes", "compOffHalfDayMinutes"]);
