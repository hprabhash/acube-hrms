// UX-D-014 (owner decision D-81 (4)): issued tax certificates. Payroll attaches each employee's signed
// Form 16 / Form 130 part from the income-tax portal; the employee downloads their own. Never a draft.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";

export type TaxCertificate = Schemas["TaxCertificate"];
export type TaxCertificatePart = Schemas["TaxCertificatePart"];
export type PayrollTaxCertificateList = Schemas["PayrollTaxCertificateList"];

export const myTaxCertificates = async (api: ApiClient): Promise<Result<TaxCertificate[]>> => {
  const r = await call<Schemas["TaxCertificateList"]>(() => api.GET("/me/tax-certificates"));
  return r.kind === "ok" ? { kind: "ok", data: [...r.data.data] } : r;
};
export const payrollTaxCertificates = (api: ApiClient, taxYear: number) =>
  call<PayrollTaxCertificateList>(() => api.GET("/payroll/tax-certificates", { params: { query: { taxYear } } }));
export const issueTaxCertificate = (api: ApiClient, body: Schemas["TaxCertificateIssue"]) =>
  call<TaxCertificate>(() => api.POST("/payroll/tax-certificates", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));

/** Form 16 to 2025-26; Form 130 from 2026-27 (Income-tax Act 2025). */
export const certificateForm = (taxYear: number) => (taxYear >= 2026 ? "Form 130" : "Form 16");
export const taxYearName = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
