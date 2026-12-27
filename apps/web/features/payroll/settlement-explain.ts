// Z-27g (owner decision D-14 (6)): what each settlement line is, in plain words, for HR, payroll
// and the employee. The amounts and how they were worked out come from the API (each line's
// basis); these words only name the head. They describe the product's provisional rules
// (BR-EXT-001, D-10, D-14) and claim no compliance: the rates, limits and conditions are company
// settings and statutory rule versions, shown in each line's basis.
import type { Schemas } from "@acube/api-client";

type Line = Schemas["SettlementLine"];

const MEANINGS: Record<string, string> = {
  LEAVE_ENCASHMENT:
    "Your earned leave not taken by your last working day, paid at the company's encashment rate.",
  // Z-27g (KL-122): days a closed leave year encashed under the OSH Code, not yet paid.
  LEAVE_ENC:
    "Leave days above the carry-forward cap that a closed leave year encashed under the OSH Code, paid at the company's encashment rate.",
  SICK_LEAVE_PAY: "Approved sick leave that covers your last working day, paid on discharge while sick.",
  NOTICE_PAY: "Pay in lieu of the notice the company did not give.",
  GRATUITY: "Gratuity for your continuous service, worked out on your last wages and the years counted.",
  GRATUITY_REVIEW: "Payroll is checking the gratuity before the settlement is approved.",
  GRATUITY_INTEREST: "Interest on gratuity paid after the date it was due.",
  GRATUITY_NOT_COVERED: "The company is not covered by the gratuity law, so no gratuity is computed.",
  RETRENCHMENT: "Retrenchment compensation, worked out on your wages and the years of service counted.",
  RETRENCHMENT_NOT_DUE: "Retrenchment compensation is not due: the service needed for it was not completed.",
  RESKILLING_FUND: "An amount the company pays into the worker re-skilling fund on a retrenchment. It is not part of this settlement.",
  STATUTORY_BONUS: "Your share of the statutory bonus for the accounting year, up to your last working day.",
  BONUS_WITHHELD: "The statutory bonus is withheld because of the dismissal recorded.",
  SERVICE_COMPENSATION: "Service compensation under the Telangana shops law, worked out on your average wages and the years counted.",
  SERVICE_COMPENSATION_NOT_DUE: "Telangana's service compensation is not paid because gratuity is paid instead.",
  CLAIMS: "Expense claims verified and not yet paid.",
  ARREARS: "Pay owed for earlier months, from a salary change made after they were paid.",
  TDS: "Income tax deducted at source on what this settlement pays.",
  EPF: "Your provident fund contribution on the final month's wages.",
  ESI: "Your state insurance contribution on the final month's wages.",
  PT: "Professional tax for the final month.",
  LWF: "Your labour welfare fund contribution.",
  LOAN: "The rest of your loan, recovered within the limit on deductions.",
  ADV: "The rest of your salary advance, recovered within the limit on deductions.",
  NOTICE_RECOVERY: "Notice you did not serve, recovered with your consent from dues that are not wages, within the limit on deductions.",
  NOTICE_SHORTFALL: "The value of the notice not served. It is recovered only with your consent.",
  RECEIVABLE_LOAN: "Loan or advance still owed after this settlement.",
  // UX-E-110 (D-78 (5)): HR's recovery for an asset not returned, entered by hand with a note.
  ASSET_RECOVERY: "A company asset you did not return, recovered as HR entered it, within the limit on deductions.",
  RECEIVABLE_ASSET: "The value of an asset not returned, still owed after this settlement.",
  RECEIVABLE_NOTICE: "Notice shortfall still owed after this settlement.",
  RECEIVABLE_DEFICIT: "Deductions larger than the pay, still owed after this settlement.",
  RECEIVABLE_ADJUST: "A change to what is still owed, from an earlier payment.",
  FINAL_MONTH_PAID: "The monthly payroll already paid the final month; this settlement pays only what it did not.",
};

const BY_KIND: Record<Line["kind"], string> = {
  earning: "Paid to you in this settlement.",
  deduction: "Deducted from what is paid to you.",
  recovery: "Recovered from what is due to you.",
  info: "Shown for information; not counted in the net.",
};

/** What a settlement line is, in plain words. */
export function lineMeaning(l: Line): string {
  if (MEANINGS[l.code]) return MEANINGS[l.code]!;
  // The final month's salary lines carry the structure's own codes (BASIC, HRA and others).
  if (l.kind === "earning" && l.wage) return "Your salary for the days of the final month up to your last working day.";
  return BY_KIND[l.kind];
}
