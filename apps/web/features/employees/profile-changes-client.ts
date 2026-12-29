// Browser calls for self-service profile changes (HR-008; IMP-142, IMP-143): the caller's own
// contact edit and their bank account and PAN change requests, and the approver's view of them.
// Every answer goes through the shared result mapping (lib/api-result.ts). A create carries an
// Idempotency-Key; the contact edit carries the profile's version (If-Match).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";

export type EmployeeContact = Schemas["EmployeeContact"];
export type ProfileField = Schemas["ProfileField"];
export type MyContactPatch = Schemas["MyContactPatch"];
export type ChangeRequest = Schemas["ChangeRequest"];
export type ChangeRequestCreate = Schemas["ChangeRequestCreate"];
export type ChangeStatus = Schemas["ChangeStatus"];
export type AccountType = Schemas["AccountType"];

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });

export const updateMyContact = (api: ApiClient, version: string, body: MyContactPatch) =>
  call<Schemas["MyProfile"]>(() => api.PATCH("/me/profile/contact", { params: { header: { "If-Match": version } }, body }));

/** UX-B-019 (00274): the person's own About paragraph; empty clears it. */
export const updateMyAbout = (api: ApiClient, version: string, about: string) =>
  call<Schemas["MyProfile"]>(() => api.PUT("/me/profile/about", { params: { header: { "If-Match": version } }, body: { about } }));

export const listMyChangeRequests = async (api: ApiClient): Promise<Result<ChangeRequest[]>> => {
  const r = await call<{ data: readonly ChangeRequest[] }>(() => api.GET("/me/change-requests"));
  return r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data) } : r;
};
export const createMyChangeRequest = (api: ApiClient, body: ChangeRequestCreate) =>
  call<ChangeRequest>(() => api.POST("/me/change-requests", { params: { header: key() }, body }));
export const cancelMyChangeRequest = (api: ApiClient, changeRequestId: string) =>
  call<ChangeRequest>(() => api.POST("/me/change-requests/{changeRequestId}/cancel", { params: { path: { changeRequestId } } }));

/**
 * Bank account and PAN change requests in the caller's scope. A caller who also holds the records
 * permissions gets personal details requests too (Z-41e); those are left out here, since every
 * screen using this list is about bank details, and are decided in the approvals inbox.
 */
export const listChangeRequests = async (api: ApiClient, status: ChangeStatus = "pending"): Promise<Result<ChangeRequest[]>> => {
  const r = await call<{ data: readonly ChangeRequest[] }>(() => api.GET("/change-requests", { params: { query: { status } } }));
  return r.kind === "ok" ? { kind: "ok", data: r.data.data.filter((c) => c.changeType !== "personal_details") } : r;
};
export const getChangeRequest = (api: ApiClient, changeRequestId: string) =>
  call<ChangeRequest>(() => api.GET("/change-requests/{changeRequestId}", { params: { path: { changeRequestId } } }));
/** The full new number or PAN of a pending request, for a reason the audit log keeps. */
export const revealChangeRequest = (api: ApiClient, changeRequestId: string, reason: string) =>
  call<{ value: string }>(() => api.POST("/change-requests/{changeRequestId}/reveal", { params: { path: { changeRequestId } }, body: { reason } }));
