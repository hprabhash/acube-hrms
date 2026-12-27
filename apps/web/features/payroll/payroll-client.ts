// Browser calls for payroll runs and payslips (PAY-005, PAY-008; IMP-079, IMP-080). Every
// answer goes through the shared result mapping (lib/api-result.ts). The API computes every
// amount; screens only show them.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";
import { exportRefusal } from "@/features/files/export-messages";
import { money } from "./payroll-logic";

export type PayrollRun = Schemas["PayrollRun"];
export type PayrollRunDetail = Schemas["PayrollRunDetail"];
export type PayrollRunLine = Schemas["PayrollRunLine"];
export type PayrollRunLineDetail = Schemas["PayrollRunLineDetail"];
export type PayrollRunInputs = Schemas["PayrollRunInputs"];
export type PayrollRunVariance = Schemas["PayrollRunVariance"];
export type StatutoryDue = Schemas["StatutoryDue"];
export type RunAfterCutoff = Schemas["RunAfterCutoff"];
export type SalaryComponent = Schemas["SalaryComponent"];
export type PayslipSummary = Schemas["PayslipSummary"];
export type Payslip = Schemas["Payslip"];

const list = <T>(r: Result<{ readonly data: readonly T[] }>): Result<T[]> =>
  r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data) } : r;

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const run = (runId: string) => ({ params: { path: { runId } } });
const person = (runId: string, employeeId: string) => ({ params: { path: { runId, employeeId } } });

// ---- Runs ----
export const listRuns = async (api: ApiClient) => list<PayrollRun>(await call(() => api.GET("/payroll/runs")));
export const openRun = (api: ApiClient, body: Schemas["PayrollRunCreate"]) =>
  call<PayrollRun>(() => api.POST("/payroll/runs", { params: { header: key() }, body }));
export const getRun = (api: ApiClient, runId: string) => call<PayrollRunDetail>(() => api.GET("/payroll/runs/{runId}", run(runId)));
export const runLines = async (api: ApiClient, runId: string) =>
  list<PayrollRunLine>(await call(() => api.GET("/payroll/runs/{runId}/lines", run(runId))));
export const runLine = (api: ApiClient, runId: string, lineId: string) =>
  call<PayrollRunLineDetail>(() => api.GET("/payroll/runs/{runId}/lines/{lineId}", { params: { path: { runId, lineId } } }));
export const compute = (api: ApiClient, runId: string) => call<PayrollRunDetail>(() => api.POST("/payroll/runs/{runId}/compute", run(runId)));
export const approve = (api: ApiClient, runId: string) => call<PayrollRunDetail>(() => api.POST("/payroll/runs/{runId}/approve", run(runId)));
export const markPaid = (api: ApiClient, runId: string) => call<PayrollRunDetail>(() => api.POST("/payroll/runs/{runId}/disburse", run(runId)));
export const bankAdvice = (api: ApiClient, runId: string) =>
  call<Schemas["BankAdvice"]>(() => api.POST("/payroll/runs/{runId}/bank-advice", run(runId)));
/** Z-09b3b (D-08): the API makes a payroll table a private export file of the caller's. */
export const exportPayrollReport = (api: ApiClient, body: Schemas["PayrollReportExportRequest"]) =>
  call<Schemas["SavedReportExport"]>(() => api.POST("/payroll/reports/exports", { body }));
export const runRegister = (api: ApiClient, runId: string) =>
  call<Schemas["PayrollRegister"]>(() => api.GET("/payroll/runs/{runId}/register", run(runId)));
// ---- Reports (PAY-010, IMP-102); each read is audited ----
export const departmentCost = (api: ApiClient, period: string) =>
  call<Schemas["DepartmentCostReport"]>(() => api.GET("/payroll/reports/department-cost", { params: { query: { period } } }));
export const salaryStructureReport = (api: ApiClient) =>
  call<Schemas["SalaryStructureReport"]>(() => api.GET("/payroll/reports/salary-structure"));
export const yearToDatePeople = async (api: ApiClient, taxYear: number) =>
  list<Schemas["RunPeople"]>(await call(() => api.GET("/payroll/reports/year-to-date/employees", { params: { query: { taxYear } } })));
export const gratuityLiability = (api: ApiClient, asOf: string) =>
  call<Schemas["GratuityReport"]>(() => api.GET("/payroll/reports/gratuity", { params: { query: { asOf } } }));
export const taxDeclarationsReport = (api: ApiClient, taxYear: number) =>
  call<Schemas["TaxDeclarationsReport"]>(() => api.GET("/payroll/reports/tax-declarations", { params: { query: { taxYear } } }));
export const yearToDate = (api: ApiClient, employeeId: string, taxYear: number) =>
  call<Schemas["YearToDateReport"]>(() => api.GET("/payroll/reports/year-to-date", { params: { query: { employeeId, taxYear } } }));/** The run against the approved month before; reading it is audited (IMP-091). */
export const runVariance = (api: ApiClient, runId: string) =>
  call<Schemas["PayrollRunVariance"]>(() => api.GET("/payroll/runs/{runId}/variance", run(runId)));

// ---- This month's changes ----
export const runInputs = (api: ApiClient, runId: string) => call<PayrollRunInputs>(() => api.GET("/payroll/runs/{runId}/inputs", run(runId)));
export const addVariable = (api: ApiClient, runId: string, body: Schemas["VariablePayCreate"]) =>
  call<Schemas["VariablePay"]>(() => api.POST("/payroll/runs/{runId}/variable", { params: { path: { runId }, header: key() }, body }));
export const removeVariable = (api: ApiClient, runId: string, entryId: string) =>
  call<void>(() => api.DELETE("/payroll/runs/{runId}/variable/{entryId}", { params: { path: { runId, entryId } } }));
export const setLossOfPay = (api: ApiClient, runId: string, employeeId: string, days: number) =>
  call<Schemas["LossOfPay"]>(() => api.PUT("/payroll/runs/{runId}/loss-of-pay/{employeeId}", { ...person(runId, employeeId), body: { days } }));
export const clearLossOfPay = (api: ApiClient, runId: string, employeeId: string) =>
  call<void>(() => api.DELETE("/payroll/runs/{runId}/loss-of-pay/{employeeId}", person(runId, employeeId)));
export const hold = (api: ApiClient, runId: string, employeeId: string, reason: string) =>
  call<Schemas["SalaryHold"]>(() => api.PUT("/payroll/runs/{runId}/holds/{employeeId}", { ...person(runId, employeeId), body: { reason } }));
export const release = (api: ApiClient, runId: string, employeeId: string) =>
  call<void>(() => api.DELETE("/payroll/runs/{runId}/holds/{employeeId}", person(runId, employeeId)));
/** Releases a salary held in an approved run, to be paid in the next bank advice batch (IMP-090). */
/** Unlocking an approved run (IMP-098): a manager asks; another approver approves or declines. */
export const requestUnlock = (api: ApiClient, runId: string, reason: string) =>
  call<PayrollRunDetail>(() => api.POST("/payroll/runs/{runId}/unlock", { ...run(runId), body: { reason } }));
export const approveUnlock = (api: ApiClient, runId: string) =>
  call<PayrollRunDetail>(() => api.POST("/payroll/runs/{runId}/unlock/approve", run(runId)));
export const declineUnlock = (api: ApiClient, runId: string, note: string) =>
  call<PayrollRunDetail>(() => api.POST("/payroll/runs/{runId}/unlock/decline", { ...run(runId), body: { note } }));

/** Refusals of an unlock request or decision, in words (IMP-098). */
export function unlockRefusal(code: string | undefined): string {
  switch (code) {
    case "not_approved":
      return "Only an approved run is unlocked. This one is open for changes.";
    case "run_paid":
      return "This run is marked paid, so it stays locked. Correct it through arrears or an off-cycle run.";
    case "bank_advice_exported":
      return "The bank advice for this run has been exported, so it stays locked. Correct it through arrears or an off-cycle run.";
    case "hold_released":
      return "A held salary in this run has been released for payment, so it stays locked. Correct it through arrears or an off-cycle run.";
    case "later_run_approved":
      return "A later payroll run has been approved, and its tax was worked out from this one, so this run stays locked.";
    case "unlock_pending":
      return "Someone has already asked to unlock this run. An approver decides it.";
    case "no_unlock_request":
      return "Nobody has asked to unlock this run, or the request was already decided. Reload the page.";
    case "maker_checker":
      return "You asked to unlock this run, so another approver decides it.";
    default:
      return "";
  }
}

export const releaseHeld = (api: ApiClient, runId: string, employeeId: string, reason: string) =>
  call<PayrollRunInputs>(() => api.POST("/payroll/runs/{runId}/holds/{employeeId}/release", { ...person(runId, employeeId), body: { reason } }));
export const components = async (api: ApiClient) =>
  list<SalaryComponent>(await call(() => api.GET("/payroll/components")));

// ---- Setup (PAY-003, PAY-004, PAY-007; IMP-078, IMP-082) ----
export type PayrollSettingsData = Schemas["PayrollSettings"];
export type SettingsWrite = Schemas["PayrollSettingsWrite"];
export type SalaryStructure = Schemas["SalaryStructure"];
export type StructureWrite = Schemas["SalaryStructureWrite"];
export type SalaryPreview = Schemas["SalaryPreview"];
export type PayrollEmployee = Schemas["PayrollEmployee"];
export type EmployeeSalary = Schemas["EmployeeSalary"];

export const getSettings = (api: ApiClient) => call<PayrollSettingsData>(() => api.GET("/payroll/settings"));
/** from: Z-52b (KL-121), a later day the change applies from; "" applies it now. */
export const saveSettings = (api: ApiClient, body: SettingsWrite, from = "") =>
  call<PayrollSettingsData>(() => api.PUT("/payroll/settings", { ...(from ? { params: { header: { "Effective-From": from } } } : {}), body }));
export const addComponent = (api: ApiClient, body: Schemas["SalaryComponentCreate"]) =>
  call<SalaryComponent>(() => api.POST("/payroll/components", { params: { header: key() }, body }));
export const updateComponent = (api: ApiClient, componentId: string, body: Schemas["SalaryComponentUpdate"]) =>
  call<SalaryComponent>(() => api.PUT("/payroll/components/{componentId}", { params: { path: { componentId } }, body }));
export const structures = async (api: ApiClient) => list<SalaryStructure>(await call(() => api.GET("/payroll/salary-structures")));
export const addStructure = (api: ApiClient, body: StructureWrite) =>
  call<SalaryStructure>(() => api.POST("/payroll/salary-structures", { params: { header: key() }, body }));
export const updateStructure = (api: ApiClient, structureId: string, body: StructureWrite) =>
  call<SalaryStructure>(() => api.PUT("/payroll/salary-structures/{structureId}", { params: { path: { structureId } }, body }));
/** A structure from the payroll settings' template (IMP-163), with a month's split when a gross is given. */
export type SalaryTemplateResult = Schemas["SalaryTemplateResult"];
export const addStructureFromTemplate = (api: ApiClient, body: Schemas["SalaryTemplateRequest"]) =>
  call<SalaryTemplateResult>(() => api.POST("/payroll/salary-structures/from-template", { params: { header: key() }, body }));
export const preview = (api: ApiClient, body: Schemas["SalaryPreviewRequest"]) =>
  call<SalaryPreview>(() => api.POST("/payroll/salary-preview", { body }));
/** CTC salaries a statutory change would revise, and their confirmation (Z-24, D-16b). */
export type CtcReview = Schemas["CtcReview"];
export type CtcReviewRow = Schemas["CtcReviewRow"];
export const ctcReview = (api: ApiClient, effectiveFrom: string) =>
  call<CtcReview>(() => api.GET("/payroll/ctc-review", { params: { query: { effectiveFrom } } }));
export const confirmCtcReview = (api: ApiClient, body: Schemas["CtcReviewConfirm"]) =>
  call<Schemas["CtcReviewResult"]>(() => api.POST("/payroll/ctc-review", { params: { header: key() }, body }));
export const payrollEmployees = async (api: ApiClient) => list<PayrollEmployee>(await call(() => api.GET("/payroll/employees")));
export const salaries = async (api: ApiClient, employeeId: string) =>
  list<EmployeeSalary>(await call(() => api.GET("/employees/{employeeId}/salaries", { params: { path: { employeeId } } })));
/** The person's current grade and its CTC band, with the salary list (Z-41b); null with no grade. */
export type EmployeeGradeBand = Schemas["EmployeeGradeBand"];
export const salaryBand = async (api: ApiClient, employeeId: string): Promise<Result<EmployeeGradeBand | null>> => {
  const r = await call<Schemas["EmployeeSalaryList"]>(() => api.GET("/employees/{employeeId}/salaries", { params: { path: { employeeId } } }));
  return r.kind === "ok" ? { kind: "ok", data: r.data.gradeBand ?? null } : r;
};

// ---- CTC bands by grade (Z-41b, KL-118; IMP-340) ----
export type GradeBand = Schemas["GradeBand"];
export type GradeBandList = Schemas["GradeBandList"];
export const gradeBands = (api: ApiClient) => call<GradeBandList>(() => api.GET("/payroll/grade-bands"));
export const setGradeBand = (api: ApiClient, gradeId: string, body: Schemas["GradeBandWrite"]) =>
  call<GradeBand>(() => api.PUT("/payroll/grade-bands/{gradeId}", { params: { path: { gradeId } }, body }));
export const clearGradeBand = (api: ApiClient, gradeId: string) =>
  call<void>(() => api.DELETE("/payroll/grade-bands/{gradeId}", { params: { path: { gradeId } } }));

/** Whole paise of a rupee string ("950000.5" → 95000050n), or null when it is not one. */
const toPaise = (v: string): bigint | null => {
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(v.trim());
  return m ? BigInt(m[1]!) * 100n + BigInt((m[2] ?? "0").padEnd(2, "0")) : null;
};
const asRupees = (p: bigint) => `${p / 100n}.${String(p % 100n).padStart(2, "0")}`;

/** The band a grade has, in words: "₹6,00,000 to ₹9,00,000". */
export const bandWords = (min: string, max: string) => `${money(min)} to ${money(max)}`;

/** A warning when an annual CTC is outside the grade's band; null inside it, with no band or no amount. Never a refusal. */
export function bandWarning(ctc: string, band: EmployeeGradeBand | null): string | null {
  if (!band?.ctcMin || !band.ctcMax) return null;
  const v = toPaise(ctc);
  const lo = toPaise(band.ctcMin);
  const hi = toPaise(band.ctcMax);
  if (v === null || lo === null || hi === null || v === 0n) return null;
  const side = v < lo ? "below" : v > hi ? "above" : null;
  return side ? `${money(asRupees(v))} is ${side} the ${band.gradeCode} ${band.gradeName} band (${bandWords(band.ctcMin, band.ctcMax)}). You can still save it.` : null;
}

export const recordSalary = (api: ApiClient, employeeId: string, body: Schemas["EmployeeSalaryCreate"]) =>
  call<EmployeeSalary>(() => api.POST("/employees/{employeeId}/salaries", { params: { path: { employeeId }, header: key() }, body }));

/** Words for the setup refusals: field codes from 422s and conflict codes from 409s. */
export const SETUP_WORDS: Record<string, string> = {
  code_taken: "Another component has this code.",
  name_taken: "Another structure has this name.",
  revision_exists: "A revision from this date is already recorded. Choose another date.",
  balances: "Use at most one balance line.",
  no_basic: "A percentage of basic needs a BASIC line that is not itself a percentage of basic.",
  duplicate: "Use each component once.",
  not_earning: "Choose an active earning.",
  unknown: "Choose from the list.",
  inactive: "Choose an active structure.",
  over_ctc: "The structure's fixed amounts come to more than this CTC.",
  no_balance: "The structure's lines do not add up to this CTC, and it has no balance line.",
  under_costs: "This CTC does not cover the employer's PF, ESI and gratuity and the structure's fixed amounts.",
  needs_balance: "A CTC that holds the employer's costs needs a balance line to take the rest of the gross.",
  fixed: "A structure's CTC basis is fixed once it exists. Build a new structure for the other basis.",
  before_joining: "The date is on or after their joining date.",
  balance: "A balance line has no value.",
  format: "Give a number with up to two decimal places.",
  range: "Give a value in range.",
  required: "Fill this in.",
  over_gross: "Basic and its HRA come to more than the gross, so Special allowance would be negative. Lower Basic or HRA.",
  template_components: "Add active earnings with the codes BASIC, HRA and SPECIAL under Salary components first.",
  template_invalid: "The template's Basic and HRA come to more than the gross. Change them in Payroll settings.",
};

// ---- The caller's payslips ----
export const myPayslips = async (api: ApiClient) => list<PayslipSummary>(await call(() => api.GET("/me/payslips")));
export const myPayslip = (api: ApiClient, lineId: string) =>
  call<Payslip>(() => api.GET("/me/payslips/{lineId}", { params: { path: { lineId } } }));
/** The caller's salary revisions, newest effective date first (the Overview's annual CTC). */
export const mySalary = async (api: ApiClient) => list<EmployeeSalary>(await call(() => api.GET("/me/salary")));
/** The payslip as a PDF, fetched with the session (IMP-100). */
export const myPayslipPdf = (api: ApiClient, lineId: string) =>
  call<Blob>(() => api.GET("/me/payslips/{lineId}/pdf", { params: { path: { lineId } }, parseAs: "blob" }));
/** UX-D-006 (D-80 (8)): email the caller a sign-in link to the payslip; never the payslip itself. */
export const emailMyPayslipLink = (api: ApiClient, lineId: string) =>
  call<undefined>(() => api.POST("/me/payslips/{lineId}/email", { params: { path: { lineId } } }));

/** Words for the run refusals the contract defines (409 and 403 codes). */
export function runRefusal(code: string | undefined): string {
  switch (code) {
    // D-08: the export limits on the bank advice.
    case "export_running":
    case "export_limit":
      return exportRefusal(code, "payments");
    case "no_settings":
      return "Payroll settings are not saved yet. Save them before opening a run.";
    case "run_exists":
      return "This month already has a monthly run. For a bonus or a correction, open an off-cycle run.";
    case "no_inputs":
      return "Add one-time pay to this off-cycle run before computing it.";
    case "off_cycle_input":
      return "Loss of pay belongs to the monthly run, not an off-cycle run.";
    case "overtime_changed":
      return "Approved overtime in this month changed after the run was computed. Compute it again, then approve.";
    case "leave_changed":
      return "Unpaid leave or loss-of-pay attendance days in this month changed after the run was computed. Compute it again, then approve.";
    case "inputs_changed":
      return "Salaries, bank accounts, tax IDs or other inputs changed after the run was computed. Compute it again, then approve.";
    case "arrears_changed":
      return "Another run has paid some of these arrears since this run was computed. Compute it again, then approve.";
    case "leave_adjusted":
      return "Another run has charged or refunded some of this late unpaid leave since this run was computed. Compute it again, then approve.";
    case "leave_encashed":
      return "Another run has paid some of this year-end leave encashment since this run was computed. Compute it again, then approve.";
    case "not_regular":
      return "An off-cycle run isn't compared with last month.";
    case "run_locked":
      return "This month is approved and locked. Nothing in it can change.";
    case "not_computed":
      return "Compute the run before approving it.";
    case "maker_checker":
      return "You computed this run, so someone else must approve it.";
    case "run_problems":
      return "Fix the problems listed under Review, compute again, then approve.";
    case "nothing_to_pay":
      return "No one in this run has a salary to pay.";
    case "not_approved":
      return "Approve the run before marking it paid.";
    case "already_disbursed":
      return "This run is already marked paid.";
    case "invalid_inputs":
      return "An input no longer fits the month (for example, more loss-of-pay days than days employed). Check this month's changes.";
    case "bank_scope":
      return "Your access to bank details does not cover everyone paid in this run. Ask your organisation administrator.";
    case "own_pay":
      return "You can't record changes to your own pay. Ask a colleague.";
    case "not_held":
      return "Only a held salary with pay due can be released.";
    case "already_released":
      return "This salary has already been released. It is paid in the next bank advice batch.";
    case "all_held":
      return "Everyone due pay in this run is on hold. Release a salary under This month's changes, then export.";
    case "no_bank":
      return "This employee has no primary bank account. Add one, then release the salary.";
    case "no_employee_record":
      return "Payslips need an employee record, and your account has none.";
    // A monthly run still paying a leaver whose settlement pays the month (IMP-125).
    case "settled_leaver":
      return "Someone in this run has a full-and-final settlement that already pays this month. Compute the run again to leave them out, then approve.";
    case "settlement_run":
      return "This is a full-and-final settlement: work on it under Payroll runs › Settlements.";
    default:
      return "";
  }
}

// ---- Tax declarations (TAX-001, TAX-003; IMP-105, IMP-106) ----
export type TaxDeclaration = Schemas["TaxDeclaration"];
export type TaxDeclarationValues = Schemas["TaxDeclarationValues"];
export type TaxEstimate = Schemas["TaxEstimate"];
const year = (taxYear?: number) => ({ params: { query: taxYear === undefined ? {} : { taxYear } } });
export const myDeclaration = (api: ApiClient, taxYear?: number) => call<TaxDeclaration>(() => api.GET("/me/tax-declaration", year(taxYear)));
export const saveMyDeclaration = (api: ApiClient, taxYear: number, body: TaxDeclarationValues) =>
  call<TaxDeclaration>(() => api.PUT("/me/tax-declaration", { ...year(taxYear), body }));
export const submitMyDeclaration = (api: ApiClient, taxYear: number) => call<TaxDeclaration>(() => api.POST("/me/tax-declaration/submit", year(taxYear)));
export type TaxStatement = Schemas["TaxStatement"];
/** PAY-012: the year's tax computation under the declared regime; the current tax year when none is given. */
export const myTaxStatement = (api: ApiClient, taxYear?: number) => call<TaxStatement>(() => api.GET("/me/tax-statement", year(taxYear)));
export const myTaxEstimate = (api: ApiClient, taxYear: number) => call<TaxEstimate>(() => api.GET("/me/tax-declaration/estimate", year(taxYear)));
export const listDeclarations = (api: ApiClient, taxYear?: number) =>
  call<Schemas["TaxDeclarationList"]>(() => api.GET("/payroll/tax-declarations", year(taxYear)));
// UX-D-039 (D-80 (7)): remind those whose declaration is not submitted, in the app and by email, once a day.
export const remindDeclarations = (api: ApiClient, taxYear: number) =>
  call<Schemas["ReminderResult"]>(() => api.POST("/payroll/tax-declarations/reminders", { body: { taxYear } }));
export const getDeclaration = (api: ApiClient, employeeId: string, taxYear: number) =>
  call<TaxDeclaration>(() => api.GET("/payroll/tax-declarations/{employeeId}", { params: { path: { employeeId }, query: { taxYear } } }));
export const changeDeclaration = (api: ApiClient, employeeId: string, taxYear: number, body: Schemas["TaxDeclarationChange"]) =>
  call<TaxDeclaration>(() => api.PUT("/payroll/tax-declarations/{employeeId}", { params: { path: { employeeId }, query: { taxYear } }, body }));
export const setDeclarationWindow = (api: ApiClient, taxYear: number, body: Schemas["TaxDeclarationWindow"]) =>
  call<Schemas["TaxDeclarationWindow"]>(() => api.PUT("/payroll/tax-declaration-windows/{taxYear}", { params: { path: { taxYear } }, body }));

// ---- Loans and advances (LOAN-001, LOAN-002; IMP-108, IMP-109) ----
export type Loan = Schemas["Loan"];
export type LoanKind = Schemas["LoanKind"];
const loanPath = (loanId: string) => ({ params: { path: { loanId } } });
export const myLoans = (api: ApiClient) => call<Schemas["MyLoans"]>(() => api.GET("/me/loans"));
export const quoteLoan = (api: ApiClient, kind: LoanKind, principal: string, months: number) =>
  call<Schemas["LoanQuote"]>(() => api.GET("/me/loans/quote", { params: { query: { kind, principal, months } } }));
export const requestLoan = (api: ApiClient, body: Schemas["LoanRequest"]) =>
  call<Loan>(() => api.POST("/me/loans", { params: { header: key() }, body }));
export const cancelLoan = (api: ApiClient, loanId: string) => call<Loan>(() => api.POST("/me/loans/{loanId}/cancel", loanPath(loanId)));
export const payrollLoans = (api: ApiClient) => call<Schemas["PayrollLoans"]>(() => api.GET("/payroll/loans"));
export const approveLoan = (api: ApiClient, loanId: string) =>
  call<Schemas["PayrollLoan"]>(() => api.POST("/payroll/loans/{loanId}/approve", loanPath(loanId)));
export const rejectLoan = (api: ApiClient, loanId: string, reason: string) =>
  call<Schemas["PayrollLoan"]>(() => api.POST("/payroll/loans/{loanId}/reject", { ...loanPath(loanId), body: { reason } }));
/** Z-25d (D-17 (7)): a loan's perquisite terms: medical treatment and the insurance reimbursed. */
export const setLoanTerms = (api: ApiClient, loanId: string, body: Schemas["LoanPerquisiteTermsInput"]) =>
  call<Schemas["PayrollLoan"]>(() => api.PUT("/payroll/loans/{loanId}/perquisite-terms", { ...loanPath(loanId), body }));
export const settleLoan = (api: ApiClient, loanId: string, reason: string) =>
  call<Schemas["PayrollLoan"]>(() => api.POST("/payroll/loans/{loanId}/settle", { ...loanPath(loanId), body: { reason } }));
// ---- Reimbursement claims (CLM-001; IMP-111, IMP-112, IMP-113) ----
export type Claim = Schemas["Claim"];
export type ClaimType = Schemas["ClaimType"];
export type PayrollClaim = Schemas["PayrollClaim"];
const claimPath = (claimId: string) => ({ params: { path: { claimId } } });
export const myReimbursements = (api: ApiClient) => call<Schemas["MyReimbursements"]>(() => api.GET("/me/reimbursements"));
export const submitClaim = (api: ApiClient, body: Schemas["ClaimInput"]) =>
  call<Claim>(() => api.POST("/me/reimbursements", { params: { header: key() }, body }));
export const withdrawClaim = (api: ApiClient, claimId: string) => call<Claim>(() => api.POST("/me/reimbursements/{claimId}/withdraw", claimPath(claimId)));
/** Z-26d (D-18 (5)): removes a bill from the caller's claim until someone acts on it. */
export const removeClaimBill = (api: ApiClient, claimId: string, fileId: string) =>
  call<Claim>(() => api.POST("/me/reimbursements/{claimId}/bills/{fileId}/remove", { params: { path: { claimId, fileId } } }));
export const teamReimbursements = (api: ApiClient) => call<Schemas["TeamReimbursements"]>(() => api.GET("/team/reimbursements"));
/** The manager step is an approvals-inbox step (IMP-111); a rejection carries its reason. */
export const decideClaim = (api: ApiClient, requestId: string, stepId: string, decision: "approve" | "reject", comment?: string) =>
  call<unknown>(() =>
    api.POST("/approvals/requests/{requestId}/steps/{stepId}/decision", { params: { path: { requestId, stepId } }, body: { decision, ...(comment ? { comment } : {}) } }),
  );
export const payrollReimbursements = (api: ApiClient) => call<Schemas["PayrollReimbursements"]>(() => api.GET("/payroll/reimbursements"));
/** excessReason: why an excess over the claim's business limit is paid (Z-26a; D-18 (1)). */
export const verifyClaim = (api: ApiClient, claimId: string, excessReason?: string) =>
  call<PayrollClaim>(() => api.POST("/payroll/reimbursements/{claimId}/verify", { ...claimPath(claimId), ...(excessReason ? { body: { excessReason } } : {}) }));
/** Z-26b (D-18 (2)): back to the employee with a note, to claim again. */
export const sendBackClaim = (api: ApiClient, claimId: string, note: string) =>
  call<PayrollClaim>(() => api.POST("/payroll/reimbursements/{claimId}/send-back", { ...claimPath(claimId), body: { note } }));
export const rejectClaim = (api: ApiClient, claimId: string, reason: string) =>
  call<PayrollClaim>(() => api.POST("/payroll/reimbursements/{claimId}/reject", { ...claimPath(claimId), body: { reason } }));
export const claimTypes = (api: ApiClient) => call<Schemas["ClaimTypes"]>(() => api.GET("/payroll/claim-types"));
export const updateClaimType = (api: ApiClient, claimTypeId: string, version: string, body: Schemas["ClaimTypeUpdate"]) =>
  call<ClaimType>(() => api.PUT("/payroll/claim-types/{claimTypeId}", { params: { path: { claimTypeId }, header: { "If-Match": version } }, body }));
export const addSuggestedClaimTypes = (api: ApiClient) => call<Schemas["ClaimTypes"]>(() => api.POST("/payroll/claim-types/suggested"));

// ---- Full-and-final settlements (HR-011; IMP-125, IMP-126b) ----
export type Settlement = Schemas["Settlement"];
export type GratuityNominee = Schemas["GratuityNominee"];
export type SettlementDetail = Schemas["SettlementDetail"];
export type SettlementLine = Schemas["SettlementLine"];
export type SettlementSummary = Schemas["SettlementSummary"];
export type SettlementCandidate = Schemas["SettlementCandidate"];
export type SettlementList = Schemas["SettlementList"];
export type SettlementCreate = Schemas["SettlementCreate"];
export type SettlementInputs = Schemas["SettlementInputs"];
export const listSettlements = (api: ApiClient) => call<SettlementList>(() => api.GET("/payroll/settlements"));
/** Opens and computes a settlement for an exit ready to settle; carries an Idempotency-Key. */
export const createSettlement = (api: ApiClient, body: SettlementCreate) =>
  call<SettlementDetail>(() => api.POST("/payroll/settlements", { params: { header: key() }, body }));
export const getSettlement = (api: ApiClient, runId: string) => call<SettlementDetail>(() => api.GET("/payroll/settlements/{runId}", run(runId)));
export const computeSettlement = (api: ApiClient, runId: string, body: SettlementInputs) =>
  call<SettlementDetail>(() => api.POST("/payroll/settlements/{runId}/compute", { ...run(runId), body }));
export const approveSettlement = (api: ApiClient, runId: string) =>
  call<SettlementDetail>(() => api.POST("/payroll/settlements/{runId}/approve", run(runId)));
/** The statement PDF, once approved (409 not_approved before). */
export const settlementStatementPdf = (api: ApiClient, runId: string) =>
  call<Blob>(() => api.GET("/payroll/settlements/{runId}/statement", { ...run(runId), parseAs: "blob" }));

export const myGratuity = (api: ApiClient) => call<Schemas["MyGratuity"]>(() => api.GET("/me/gratuity"));
export const estimateGratuity = (api: ApiClient, exitDate: string, wages: string | undefined, fixedTerm: boolean) =>
  call<Schemas["GratuityEstimate"]>(() => api.GET("/me/gratuity/estimate", { params: { query: { exitDate, fixedTerm, ...(wages ? { wages } : {}) } } }));

// UX-D-023 (D-80 (11)): HR unlocks an approved month's attendance with a reason, and locks it again.
export const unlockAttendance = (api: ApiClient, period: string, reason: string) =>
  call<undefined>(() => api.POST("/attendance/locks/{period}/unlock", { params: { path: { period } }, body: { reason } }));
export const relockAttendance = (api: ApiClient, period: string) =>
  call<undefined>(() => api.POST("/attendance/locks/{period}/relock", { params: { path: { period } } }));
