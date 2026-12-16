// Browser calls for approval settings and delegations (IMP-158/159). Every answer goes through the
// shared result mapping.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type ApprovalSettings = Schemas["ApprovalSettings"];
export type ApprovalDelegation = Schemas["ApprovalDelegation"];
export type UserRef = Schemas["UserRef"];

export const getApprovalSettings = (api: ApiClient) => call<ApprovalSettings>(() => api.GET("/approval-settings"));

export const saveApprovalSettings = (api: ApiClient, body: Schemas["ApprovalSettingsPut"], etag: string) =>
  call<ApprovalSettings>(() => api.PUT("/approval-settings", { params: { header: { "If-Match": etag } }, body }));

export const listDelegations = (api: ApiClient) => call<Schemas["ApprovalDelegationList"]>(() => api.GET("/me/approval-delegations"));

export const listDelegates = (api: ApiClient) => call<Schemas["ApprovalDelegateList"]>(() => api.GET("/me/approval-delegates"));

export const createDelegation = (api: ApiClient, body: Schemas["ApprovalDelegationCreate"]) =>
  call<ApprovalDelegation>(() =>
    api.POST("/me/approval-delegations", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }),
  );

export const cancelDelegation = (api: ApiClient, id: string) =>
  call<void>(() => api.DELETE("/me/approval-delegations/{delegationId}", { params: { path: { delegationId: id } } }));
