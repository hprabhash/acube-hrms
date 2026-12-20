// Browser calls for tax proofs (TAX-002; IMP-138 on IMP-137's API, openapi/src/paths/taxproofs.yaml):
// the employee's own proofs and submission, and payroll's queue, detail and decisions. Every
// answer goes through the shared result mapping.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type TaxProof = Schemas["TaxProof"];
export type MyTaxProofsData = Schemas["MyTaxProofs"];
export type MyTaxProofItem = Schemas["MyTaxProofItem"];
export type TaxProofQueue = Schemas["TaxProofQueue"];
export type TaxProofQueueItem = Schemas["TaxProofQueueItem"];
export type TaxProofDetail = Schemas["TaxProofDetail"];

const year = (taxYear?: number) => ({ params: { query: taxYear ? { taxYear } : {} } });
const proof = (proofId: string) => ({ params: { path: { proofId } } });

export const myTaxProofs = (api: ApiClient, taxYear?: number) => call<MyTaxProofsData>(() => api.GET("/me/tax-proofs", year(taxYear)));

/** A new round for a section: the files replace the earlier ones (IMP-137). */
export const submitTaxProof = (api: ApiClient, taxYear: number, body: Schemas["TaxProofSubmit"]) =>
  call<TaxProof>(() =>
    api.POST("/me/tax-proofs", {
      params: { query: { taxYear }, header: { "Idempotency-Key": crypto.randomUUID() } },
      body,
    }),
  );

export const taxProofQueue = (api: ApiClient, taxYear?: number) => call<TaxProofQueue>(() => api.GET("/payroll/tax-proofs", year(taxYear)));
export const taxProof = (api: ApiClient, proofId: string) => call<TaxProofDetail>(() => api.GET("/payroll/tax-proofs/{proofId}", proof(proofId)));

/** Without a body the API verifies the lower of the proof and the declared amount. */
export const verifyTaxProof = (api: ApiClient, proofId: string, body?: Schemas["TaxProofVerify"]) =>
  call<TaxProof>(() => api.POST("/payroll/tax-proofs/{proofId}/verify", body ? { ...proof(proofId), body } : proof(proofId)));
export const askTaxProofInfo = (api: ApiClient, proofId: string, reason: string) =>
  call<TaxProof>(() => api.POST("/payroll/tax-proofs/{proofId}/ask", { ...proof(proofId), body: { reason } }));
export const rejectTaxProof = (api: ApiClient, proofId: string, reason: string) =>
  call<TaxProof>(() => api.POST("/payroll/tax-proofs/{proofId}/reject", { ...proof(proofId), body: { reason } }));
/** Z-21g: remind the people whose proofs are outstanding (at most once a day). */
export const sendTaxProofReminders = (api: ApiClient, taxYear: number) =>
  call<Schemas["TaxProofReminder"]>(() => api.POST("/payroll/tax-proof-reminders", { params: { query: { taxYear } } }));
/** Z-21g: compute again the year's computed runs whose declarations changed. */
export const pushTaxProofs = (api: ApiClient, taxYear: number) =>
  call<Schemas["TaxProofPush"]>(() => api.POST("/payroll/tax-proof-push", { params: { query: { taxYear } } }));
export const undoTaxProof = (api: ApiClient, proofId: string) => call<TaxProof>(() => api.POST("/payroll/tax-proofs/{proofId}/undo", proof(proofId)));
