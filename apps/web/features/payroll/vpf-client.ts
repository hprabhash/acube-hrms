// UX-D-021 (owner decision D-78 (4)): voluntary PF. The employee asks for a percentage of basic plus DA;
// payroll's salary managers approve it and the next run deducts it; once a tax year.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type MyVpf = Schemas["MyVpf"];
export type VpfElection = Schemas["VpfElection"];
export type PayrollVpfRow = Schemas["PayrollVpfElection"];

export const myVpf = (api: ApiClient) => call<MyVpf>(() => api.GET("/me/vpf"));
export const requestVpf = (api: ApiClient, percent: number) =>
  call<VpfElection>(() => api.POST("/me/vpf", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body: { percent } }));
export const cancelVpf = (api: ApiClient, id: string) =>
  call<VpfElection>(() => api.POST("/me/vpf/{electionId}/cancel", { params: { path: { electionId: id } } }));
export const payrollVpf = (api: ApiClient) => call<Schemas["PayrollVpfList"]>(() => api.GET("/payroll/vpf"));
export const approveVpf = (api: ApiClient, id: string) =>
  call<PayrollVpfRow>(() => api.POST("/payroll/vpf/{electionId}/approve", { params: { path: { electionId: id } } }));
export const rejectVpf = (api: ApiClient, id: string, reason: string) =>
  call<PayrollVpfRow>(() => api.POST("/payroll/vpf/{electionId}/reject", { params: { path: { electionId: id } }, body: { reason } }));
