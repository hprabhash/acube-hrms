// Browser calls and words for the statutory outputs (IMP-179; IMP-178 API; owner decision 2026-12-16
// item 25 and F5; PAY-009). The API makes every file from an approved run and marks it "Verify
// before filing" (IMP-191 adds the ESI upload and the EPS and PT statement settings); this side only asks for it, saves its bytes and says what it holds. Every answer
// goes through the shared result mapping (lib/api-result.ts).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";
import { exportRefusal } from "@/features/files/export-messages";

export type StatutoryFile = Schemas["StatutoryFile"];
export type StatutoryOutputSettings = Schemas["StatutoryOutputSettings"];
export type RunOutput = "ecr" | "arrear-ecr" | "esi-upload" | "esi-register" | "pt-register" | "lwf-register";

const runPath = {
  ecr: "/payroll/runs/{runId}/ecr",
  "arrear-ecr": "/payroll/runs/{runId}/arrear-ecr",
  "esi-upload": "/payroll/runs/{runId}/esi-upload",
  "esi-register": "/payroll/runs/{runId}/esi-register",
  "pt-register": "/payroll/runs/{runId}/pt-register",
  "lwf-register": "/payroll/runs/{runId}/lwf-register",
} as const;

/** A run's file; the PT register of one branch when branchId is given (Z-28b; D-28 (4)). */
export const exportRunOutput = (api: ApiClient, runId: string, what: RunOutput, branchId?: string, reasons?: ZeroDayReason[]) =>
  what === "pt-register" && branchId
    ? call<StatutoryFile>(() => api.POST("/payroll/runs/{runId}/pt-register", { params: { path: { runId }, query: { branchId } } }))
    : (what === "esi-upload" || what === "esi-register") && reasons?.length
      ? call<StatutoryFile>(() => api.POST(runPath[what], { params: { path: { runId } }, body: { zeroDayReasons: reasons } }))
      : call<StatutoryFile>(() => api.POST(runPath[what], { params: { path: { runId } } }));

/** ESIC's reason codes for zero working days that payroll chooses (Z-28d; KL-155; S, provisional). */
export type ZeroDayReason = { employeeCode: string; code: ZeroDayCode };
export type ZeroDayCode = "0" | "1" | "6" | "7" | "8" | "9" | "11" | "12" | "13";
export const ZERO_DAY_CODES: [ZeroDayCode, string][] = [
  ["0", "Without reason"],
  ["1", "On leave"],
  ["6", "Non-implemented area"],
  ["7", "Compliance by the immediate employer"],
  ["8", "Suspension of work"],
  ["9", "Strike or lockout"],
  ["11", "No work"],
  ["12", "Does not belong to this employer"],
  ["13", "Duplicate IP"],
];
/** One ECR for a wage month across its approved runs, one line per member (Z-28c1; KL-154). */
export const exportMonthEcr = (api: ApiClient, period: string) =>
  call<StatutoryFile>(() => api.POST("/payroll/ecr-months/{period}", { params: { path: { period } } }));
export const exportForm130Draft = (api: ApiClient, taxYear: number, employeeId: string) =>
  call<StatutoryFile>(() => api.POST("/payroll/form130-draft/{taxYear}", { params: { path: { taxYear } }, body: { employeeId } }));
export const getStatutoryOutputSettings = (api: ApiClient) =>
  call<StatutoryOutputSettings>(() => api.GET("/payroll/statutory-output-settings"));
/** from: Z-52b (KL-121), a later day the change applies from; "" applies it now. */
export const saveStatutoryOutputSettings = (api: ApiClient, body: Schemas["StatutoryOutputSettingsPut"], etag: string, from = "") =>
  call<StatutoryOutputSettings>(() =>
    api.PUT("/payroll/statutory-output-settings", { params: { header: { "If-Match": etag, ...(from ? { "Effective-From": from } : {}) } }, body }),
  );

export const OUTPUT_WORDS: Record<StatutoryFile["kind"], string> = {
  ecr: "ECR",
  arrear_ecr: "EPF arrear return",
  esi_upload: "ESI upload",
  esi_register: "ESI contribution register",
  pt_register: "PT register",
  lwf_register: "LWF register",
  form130_draft: "Form 130 Part B/C draft",
};

const ROW_WORDS: Record<StatutoryFile["kind"], [string, string]> = {
  ecr: ["member", "members"],
  arrear_ecr: ["member", "members"],
  esi_upload: ["insured person", "insured people"],
  esi_register: ["employee", "employees"],
  pt_register: ["employee", "employees"],
  lwf_register: ["employee", "employees"],
  form130_draft: ["employee", "employees"],
};

/** "ECR saved as ECR_2026-11_….txt: 2 members." */
export function savedLine(f: StatutoryFile): string {
  if (!f.fileId) return `No ${OUTPUT_WORDS[f.kind]} was saved: nobody paid in this run can be in it. The list below says why.`;
  if (f.kind === "form130_draft") return `${OUTPUT_WORDS[f.kind]} saved as ${f.fileName}.`;
  const [one, many] = ROW_WORDS[f.kind];
  return `${OUTPUT_WORDS[f.kind]} saved as ${f.fileName}: ${f.rows} ${f.rows === 1 ? one : many}.`;
}

/** The API's refusals in plain words; empty for any other. */
export function outputRefusal(code: string | undefined): string {
  switch (code) {
    case "not_approved":
      return "Statutory files are made from approved payroll runs only. Approve the run first.";
    case "no_pay":
      return "This person has no approved pay in this tax year, so there is nothing to draft.";
    case "not_zero_row":
      return "A reason was chosen for someone who has no zero row in this file. Make the file again.";
    case "no_lwf":
      return "This run deducted no Labour Welfare Fund, so there is no LWF register to make.";
    case "arrears_in_month":
      return "This run's ECR carries its arrears, as the settings at its approval said, so there is no separate arrear return. File the run's ECR.";
    case "form130_from_2026":
      return "Form No. 130 applies from tax year 2026-27. For an earlier year the certificate is Form 16 under the Income-tax Act 1961, which is not drafted here.";
    case "export_running":
    case "export_limit":
    case "too_many_rows":
      return exportRefusal(code, "rows");
    default:
      return "";
  }
}

/** The tax years Form No. 130 can be drafted for: from 2026-27 (IMP-191, F2) to the current one, newest first. */
export const FORM130_FIRST_YEAR = 2026;
export function form130Years(current: number): number[] {
  const out: number[] = [];
  for (let y = Math.max(current, FORM130_FIRST_YEAR); y >= FORM130_FIRST_YEAR && out.length < 3; y--) out.push(y);
  return out;
}

export const PT_FREQUENCY_WORDS: Record<StatutoryOutputSettings["ptStatementFrequency"], string> = {
  by_amount: "By the month's tax: quarterly at or below the amount below, else monthly",
  monthly: "Monthly",
  quarterly: "Quarterly",
};