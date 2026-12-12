// Browser calls for payroll runs and payslips (PAY-005, PAY-008; IMP-079, IMP-080). Every
// answer goes through the shared result mapping (lib/api-result.ts). The API computes every
// amount; screens only show them.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";

export type PayrollRun = Schemas["PayrollRun"];
export type PayrollRunDetail = Schemas["PayrollRunDetail"];
export type PayrollRunLine = Schemas["PayrollRunLine"];
export type PayrollRunLineDetail = Schemas["PayrollRunLineDetail"];
export type PayrollRunInputs = Schemas["PayrollRunInputs"];
export type StatutoryDue = Schemas["StatutoryDue"];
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
export const components = async (api: ApiClient) =>
  list<SalaryComponent>(await call(() => api.GET("/payroll/components")));

// ---- The caller's payslips ----
export const myPayslips = async (api: ApiClient) => list<PayslipSummary>(await call(() => api.GET("/me/payslips")));
export const myPayslip = (api: ApiClient, lineId: string) =>
  call<Payslip>(() => api.GET("/me/payslips/{lineId}", { params: { path: { lineId } } }));

/** Words for the run refusals the contract defines (409 and 403 codes). */
export function runRefusal(code: string | undefined): string {
  switch (code) {
    case "no_settings":
      return "Payroll settings are not saved yet. Save them before opening a run.";
    case "run_exists":
      return "A run for this month already exists.";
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
    case "own_pay":
      return "You can't record changes to your own pay. Ask a colleague.";
    case "no_employee_record":
      return "Payslips need an employee record, and your account has none.";
    default:
      return "";
  }
}
