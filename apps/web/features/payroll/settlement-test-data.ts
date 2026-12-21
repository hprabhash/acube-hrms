// Fictional settlements for the component tests (IMP-126b): shaped as the contract's Settlement,
// SettlementDetail and SettlementList (openapi/src/components/settlements.yaml), with a long name,
// lakh and crore amounts, a recovery, a receivable and the info lines.
import type { Settlement, SettlementCandidate, SettlementDetail, SettlementList, SettlementSummary } from "./payroll-client";

export const LONG = "Venkatanarasimharajuvaripeta Subramaniam Ramachandran Iyengar";

export const DUE = { settlement: "2027-02-02", gratuity: "2027-02-28", letters: "2027-02-08", settlementOverdue: false, gratuityOverdue: false };

export function settlementOf(over: Partial<Settlement> = {}): Settlement {
  return {
    runId: "r1",
    exitId: "x1",
    employee: { id: "e-kavya", employeeCode: "ATS-000120", displayName: "Kavya Iyer" },
    separationType: "resignation",
    status: "settling",
    lastWorkingDay: "2027-01-29",
    fixedGross: "60000.00",
    gross: "1234567.00",
    deductions: "1800.00",
    net: "1230767.00",
    receivable: "0.00",
    shortfallDays: 1,
    shortfallValue: "2000.00",
    noticePayDays: 0,
    noticePayInLieuDays: null,
    earnedLeaveDays: "10",
    earnedLeaveEntered: null,
    capBase: "28065.00",
    cap: "14032.50",
    gratuityNominees: [],
    due: DUE,
    gratuityReview: false,
    gratuityReviewReason: null,
    employmentType: "full_time",
    gratuityDaysCounted: null,
    gratuityDaysEntered: null,
    gratuityForfeiture: null,
    gratuityInterest: "0.00",
    monthPaidByRun: null,
    openClaims: 0,
    lines: [
      { position: 1, code: "BASIC", label: "Basic", kind: "earning", value: "28065.00", wage: true, basis: "Salary for days worked to the LWD: 29 of 31 days paid" },
      { position: 2, code: "LEAVE_ENCASHMENT", label: "Leave encashment", kind: "earning", value: "23077.00", wage: false, basis: "Fixed gross 60000.00 ÷ 26 × 10 days of earned leave" },
      { position: 3, code: "GRATUITY", label: "Gratuity", kind: "earning", value: "1181425.00", wage: false, basis: "Basic × 15 ÷ 26 × 6 years" },
      { position: 4, code: "EPF", label: "Employee provident fund", kind: "deduction", value: "1800.00", wage: false, basis: "12% of PF wages" },
      { position: 5, code: "NOTICE_RECOVERY", label: "Notice shortfall recovery", kind: "recovery", value: "2000.00", wage: false, basis: "Set off against non-wage dues with consent" },
      { position: 6, code: "PT", label: "Professional tax", kind: "deduction", value: "0.00", wage: false, basis: "Nil slab" },
      { position: 7, code: "NOTICE_SHORTFALL", label: "Notice shortfall", kind: "info", value: "2000.00", wage: false, basis: "Fixed gross 60000.00 ÷ 30 × 1 days" },
    ],
    lettersAvailable: true,
    retrenchment: false,
    misconduct: false,
    ...over,
  };
}

export function detailOf(over: Partial<SettlementDetail> = {}): SettlementDetail {
  return {
    ...settlementOf(),
    runStatus: "computed",
    payDate: "2027-02-02",
    youComputed: false,
    computedAt: "2027-02-01T05:30:00Z",
    approvedAt: null,
    disbursedAt: null,
    problems: [],
    ...over,
  };
}

export const summaryOf = (over: Partial<SettlementSummary> = {}): SettlementSummary => ({
  runId: "r1",
  exitId: "x1",
  employee: { id: "e-kavya", employeeCode: "ATS-000120", displayName: "Kavya Iyer" },
  status: "settling",
  runStatus: "computed",
  lastWorkingDay: "2027-01-29",
  net: "1230767.00",
  receivable: "0.00",
  due: DUE,
  ...over,
});

export const candidateOf = (over: Partial<SettlementCandidate> = {}): SettlementCandidate => ({
  exitId: "x9",
  employee: { id: "e-manoj", employeeCode: "ATS-000140", displayName: "Manoj Kumar" },
  separationType: "end_of_contract",
  status: "clearing",
  lastWorkingDay: "2026-12-31",
  ...over,
});

export const LIST: SettlementList = {
  data: [
    summaryOf(),
    summaryOf({
      runId: "r2",
      exitId: "x2",
      employee: { id: "e-long", employeeCode: "ATS-000199", displayName: LONG },
      status: "settled",
      runStatus: "approved",
      lastWorkingDay: "2026-10-31",
      net: "0.00",
      receivable: "45000.50",
      due: { ...DUE, settlement: "2026-11-04", gratuity: "2026-11-30", settlementOverdue: true, gratuityOverdue: true },
    }),
    summaryOf({ runId: "r3", exitId: "x3", employee: { id: "e-om", employeeCode: "ATS-000208", displayName: "Om" }, status: "closed", runStatus: "disbursed", net: "5152.00" }),
    summaryOf({ runId: "r4", exitId: "x4", employee: { id: "e-d", employeeCode: "ATS-000210", displayName: "Draft D" }, runStatus: "draft", net: null, receivable: null, due: null }),
  ],
  toSettle: [candidateOf(), candidateOf({ exitId: "x8", employee: { id: "e-rohan", employeeCode: "ATS-000131", displayName: "Rohan Das" }, separationType: "resignation", status: "confirmed" })],
};
