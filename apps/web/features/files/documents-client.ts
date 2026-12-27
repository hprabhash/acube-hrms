// Browser calls for employee documents (IMP-120 on the IMP-119 API): the caller's own, and a
// person's for documents managers. Every answer goes through the shared result mapping.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";

export type EmployeeDocument = Schemas["EmployeeDocument"];
export type DocumentType = Schemas["DocumentType"];
export type DocumentStatus = Schemas["DocumentStatus"];
export type DownloadLink = Schemas["DownloadLink"];

/** Whose documents: the caller's own, or one employee's (documents managers and viewers). */
export type DocumentScope = { kind: "me" } | { kind: "employee"; employeeId: string };

/** The recorded default list (IMP-119). The Aadhaar card is HR's only (AADHAAR_CARD below). */
export const DOCUMENT_TYPES: { value: DocumentType; label: string }[] = [
  { value: "offer_letter", label: "Offer letter" },
  { value: "appointment_letter", label: "Appointment letter" },
  { value: "pan_card", label: "PAN card" },
  { value: "passport", label: "Passport" },
  { value: "degree_certificate", label: "Degree certificate" },
  { value: "experience_letter", label: "Experience letter" },
  { value: "relieving_letter", label: "Relieving letter" },
  { value: "address_proof", label: "Address proof" },
  { value: "bank_proof", label: "Bank proof" },
  { value: "other", label: "Other document" },
];
/** IMP-170 (F6): the Aadhaar card, a restricted document HR adds after the employee's consent; never offered to the employee. */
export const AADHAAR_CARD: { value: DocumentType; label: string } = { value: "aadhaar_card", label: "Aadhaar card" };
export const documentLabel = (t: DocumentType) => [...DOCUMENT_TYPES, AADHAAR_CARD].find((d) => d.value === t)?.label ?? "Document";

const unwrap = async (r: Promise<Result<{ data: readonly EmployeeDocument[] }>>): Promise<Result<EmployeeDocument[]>> => {
  const x = await r;
  return x.kind === "ok" ? { kind: "ok", data: Array.from(x.data.data) } : x;
};
const emp = (employeeId: string) => ({ params: { path: { employeeId } } });
const doc = (employeeId: string, documentId: string) => ({ params: { path: { employeeId, documentId } } });

export const listDocuments = (api: ApiClient, s: DocumentScope) =>
  unwrap(
    s.kind === "me"
      ? call(() => api.GET("/me/documents"))
      : call(() => api.GET("/employees/{employeeId}/documents", emp(s.employeeId))),
  );

export const attachDocument = (api: ApiClient, s: DocumentScope, fileId: string, documentType: DocumentType) =>
  s.kind === "me"
    ? call<EmployeeDocument>(() => api.POST("/me/documents", { body: { fileId, documentType } }))
    : call<EmployeeDocument>(() => api.POST("/employees/{employeeId}/documents", { ...emp(s.employeeId), body: { fileId, documentType } }));

export const verifyDocument = (api: ApiClient, employeeId: string, documentId: string) =>
  call<EmployeeDocument>(() => api.POST("/employees/{employeeId}/documents/{documentId}/verify", doc(employeeId, documentId)));
export const rejectDocument = (api: ApiClient, employeeId: string, documentId: string, note: string) =>
  call<EmployeeDocument>(() => api.POST("/employees/{employeeId}/documents/{documentId}/reject", { ...doc(employeeId, documentId), body: { note } }));

/** A short-lived link; each request is audited. */
export const downloadLink = (api: ApiClient, fileId: string) =>
  call<DownloadLink>(() => api.GET("/files/{fileId}/download-link", { params: { path: { fileId } } }));

/** UX-B-013 (00275): the documents HR asked the person to upload, not yet added. */
export type DocumentRequest = Schemas["DocumentRequest"];
export const listMyDocumentRequests = async (api: ApiClient): Promise<Result<DocumentRequest[]>> => {
  const r = await call<{ data: readonly DocumentRequest[] }>(() => api.GET("/me/document-requests"));
  return r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data) } : r;
};
