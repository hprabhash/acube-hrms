// Fictional exits for the component tests (IMP-126): every status, each clearance state, and a
// very long name. Shaped as the contract's ExitSummary, Exit and ExitOverview.
import type {
  ClearanceItem,
  Exit,
  ExitOverview,
  ExitSettings,
  ExitSummary,
  ExitTerms,
  MyExit,
} from "./exits-client";

export function summary(over: Partial<ExitSummary> = {}): ExitSummary {
  return {
    id: "x1",
    employee: {
      id: "e-kavya",
      employeeCode: "ATS-000120",
      displayName: "Kavya Iyer",
    },
    branch: { id: "b-cbe", name: "Coimbatore" },
    designation: { id: "d-qa", name: "QA Engineer" },
    separationType: "resignation",
    status: "clearing",
    submittedOn: "2026-12-01",
    requestedLastWorkingDay: "2027-01-15",
    finalLastWorkingDay: "2027-01-29",
    daysToLastWorkingDay: 45,
    clearanceDone: 1,
    clearanceTotal: 4,
    ...over,
  };
}

export const item = (
  team: ClearanceItem["team"],
  over: Partial<ClearanceItem> = {},
): ClearanceItem => ({
  team,
  state: "pending",
  note: null,
  updatedBy: null,
  updatedAt: null,
  canChange: false,
  ...over,
});

export function exitOf(over: Partial<Exit> = {}): Exit {
  return {
    ...summary(),
    department: { id: "dp-eng", name: "Engineering" },
    manager: {
      id: "e-karthik",
      employeeCode: "ATS-000001",
      displayName: "Karthik Raman",
    },
    reason: "Career growth",
    note: "Thank you for the last three years.",
    noticeDays: 60,
    policyLastWorkingDay: "2027-01-30",
    managerLastWorkingDay: "2027-01-29",
    shortfallDays: 1,
    waivedDays: 0,
    waiverReason: null,
    recoveryConsent: true,
    buyoutRequested: false,
    approvalRequestId: "ap1",
    acceptedBy: { id: "u-karthik", displayName: "Karthik Raman" },
    acceptedAt: "2026-12-02T05:00:00Z",
    confirmedBy: { id: "u-priya", displayName: "Priya Venkatesh" },
    confirmedAt: "2026-12-03T05:00:00Z",
    withdrawnAt: null,
    cancelledBy: null,
    cancelledAt: null,
    cancelReason: null,
    clearance: [
      item("it", {
        state: "cleared",
        updatedBy: "Ravi IT",
        updatedAt: "2026-12-14T05:00:00Z",
      }),
      item("finance", {
        state: "flagged",
        note: "Salary advance of 30000 still open",
        updatedBy: "Pooja Payroll",
        updatedAt: "2026-12-14T06:00:00Z",
      }),
      item("manager"),
      item("hr", { canChange: true }),
    ],
    interview: null,
    context: { assetsHeld: 1, loansOpen: 1, claimsOpen: 0 },
    canConfirm: true,
    canCancel: true,
    createdAt: "2026-12-01T05:00:00Z",
    updatedAt: "2026-12-14T05:00:00Z",
    version: '"4"',
    ...over,
  };
}

export const LONG_NAME =
  "Meenakshi Sundaram Ramachandran Venkataraghavan Subramaniam";

export const ROWS: ExitSummary[] = [
  summary(),
  summary({
    id: "x2",
    employee: {
      id: "e-rohan",
      employeeCode: "ATS-000131",
      displayName: "Rohan Das",
    },
    branch: { id: "b-blr", name: "Bengaluru" },
    designation: { id: "d-se", name: "Software Engineer" },
    status: "submitted",
    submittedOn: "2026-12-10",
    requestedLastWorkingDay: "2027-02-08",
    finalLastWorkingDay: null,
    daysToLastWorkingDay: 55,
    clearanceDone: 0,
    clearanceTotal: 0,
  }),
  summary({
    id: "x3",
    employee: {
      id: "e-manoj",
      employeeCode: "ATS-000140",
      displayName: "Manoj Kumar",
    },
    branch: { id: "b-pune", name: "Pune" },
    designation: { id: "d-sr", name: "Sr. Engineer" },
    separationType: "end_of_contract",
    status: "confirmed",
    finalLastWorkingDay: "2026-12-31",
    daysToLastWorkingDay: 16,
    clearanceDone: 0,
  }),
  summary({
    id: "x4",
    employee: {
      id: "e-lalitha",
      employeeCode: "ATS-000150",
      displayName: "Lalitha S",
    },
    branch: { id: "b-hq", name: "Chennai HQ" },
    designation: { id: "d-acc", name: "Accounts Lead" },
    status: "settled",
    submittedOn: "2026-09-01",
    requestedLastWorkingDay: "2026-10-31",
    finalLastWorkingDay: "2026-10-31",
    daysToLastWorkingDay: -45,
    clearanceDone: 4,
  }),
  summary({
    id: "x5",
    employee: {
      id: "e-long",
      employeeCode: "ATS-000199",
      displayName: LONG_NAME,
    },
    branch: null,
    designation: null,
    separationType: "absconding",
    status: "accepted",
    finalLastWorkingDay: null,
    daysToLastWorkingDay: 20,
    clearanceDone: 0,
    clearanceTotal: 0,
  }),
];

export const KPIS: ExitOverview["kpis"] = {
  inProgress: 4,
  leavingThisMonth: 1,
  settling: 0,
  exitedLast12Months: 3,
};

export const overview = (
  data: ExitSummary[] = ROWS,
  kpis = KPIS,
): ExitOverview => ({ today: "2026-12-15", kpis, data, board: [] });

export const TERMS: ExitTerms = {
  tier: "confirmed",
  noticeDays: 60,
  policyLastWorkingDay: "2027-02-13",
  shortfallRecovered: true,
  source:
    "Provisional default (BR-EXT-001; EXIT_SETTLEMENT_RESEARCH_2026-12-15 section 8.2)",
};

export const mine = (exit: Exit | null, terms: ExitTerms = TERMS): MyExit => ({
  exit,
  terms,
});

export const SETTINGS: ExitSettings = {
  noticeDaysProbation: 30,
  noticeDaysConfirmed: 60,
  noticeRecoveryTypes: ["resignation"],
  // Z-27e: the built-in wording, as the API gives it.
  relievingLetter: null,
  serviceCertificate: null,
  defaultRelievingLetter:
    "Dear {name},\n\nThis is to confirm that you are relieved of your duties as {designation} with {company} at the close of business on {lwd}, your last working day.\n\nYour full-and-final settlement is handled separately, and its statement is issued once it is approved.\n\nWe thank you for your contribution and wish you well.",
  defaultServiceCertificate:
    "To whom it may concern\n\nThis is to certify that {name} (employee code {code}) was employed with {company} as {designation} from {joined} to {lwd}.\n\nThis certificate is issued at the employee's request on leaving the company.",
  isDefault: true,
  source:
    "Provisional default (BR-EXT-001; EXIT_SETTLEMENT_RESEARCH_2026-12-15 section 8.2)",
  formerAccessMonths: 12,
  version: '"0"',
};
