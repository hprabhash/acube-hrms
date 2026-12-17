// Browser calls and words for the statutory outputs (IMP-179; IMP-178 API; owner decision 2026-12-16
// item 25 and F5; PAY-009). The API makes every file from an approved run and marks it "Verify
// before filing"; this side only asks for it, saves its bytes and says what it holds. Every answer
// goes through the shared result mapping (lib/api-result.ts).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type StatutoryFile = Schemas["StatutoryFile"];
export type StatutoryOutputSettings = Schemas["StatutoryOutputSettings"];
export type RunOutput = "ecr" | "esi-register" | "pt-register";

const runPath = {
  ecr: "/payroll/runs/{runId}/ecr",
  "esi-register": "/payroll/runs/{runId}/esi-register",
  "pt-register": "/payroll/runs/{runId}/pt-register",
} as const;

export const exportRunOutput = (api: ApiClient, runId: string, what: RunOutput) =>
  call<StatutoryFile>(() => api.POST(runPath[what], { params: { path: { runId } } }));
export const exportForm130Draft = (api: ApiClient, taxYear: number, employeeId: string) =>
  call<StatutoryFile>(() => api.POST("/payroll/form130-draft/{taxYear}", { params: { path: { taxYear } }, body: { employeeId } }));
export const getStatutoryOutputSettings = (api: ApiClient) =>
  call<StatutoryOutputSettings>(() => api.GET("/payroll/statutory-output-settings"));
export const saveStatutoryOutputSettings = (api: ApiClient, body: Schemas["StatutoryOutputSettingsPut"], etag: string) =>
  call<StatutoryOutputSettings>(() =>
    api.PUT("/payroll/statutory-output-settings", { params: { header: { "If-Match": etag } }, body }),
  );

/** The file's content (base64 in the answer) as its bytes. */
export function contentBytes(base64: string): Uint8Array {
  const s = atob(base64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export const OUTPUT_WORDS: Record<StatutoryFile["kind"], string> = {
  ecr: "ECR",
  esi_register: "ESI register",
  pt_register: "PT register",
  form130_draft: "Form 130 Part B/C draft",
};

const ROW_WORDS: Record<StatutoryFile["kind"], [string, string]> = {
  ecr: ["member", "members"],
  esi_register: ["employee", "employees"],
  pt_register: ["employee", "employees"],
  form130_draft: ["employee", "employees"],
};

/** "ECR saved as ECR_2026-11_….txt: 2 members." */
export function savedLine(f: StatutoryFile): string {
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
    default:
      return "";
  }
}
