// Browser calls and form rules for data retention and erasure (IMP-186 on the IMP-185 API; owner
// decision 2026-12-16 F7, amending item 18; BR-DATA-001). Keeping data indefinitely is the default;
// statutory records have no erase option; an erasure needs a second HR person. Provisional: the legal
// adviser confirms. The API and the database check every rule again.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type RetentionSettings = Schemas["RetentionSettings"];
export type RetentionCategory = Schemas["RetentionCategory"];
export type RetentionPeriods = Schemas["RetentionPeriods"];
export type RetentionRun = Schemas["RetentionRun"];
export type RetentionTerms = Schemas["RetentionTerms"];
export type RetentionTermsInput = Schemas["RetentionTermsInput"];
export type ErasableDocumentType = Schemas["ErasableDocumentType"];
export type ErasureItem = Schemas["ErasureItem"];
export type ErasurePerson = Schemas["ErasurePerson"];
export type ErasurePreview = Schemas["ErasurePreview"];
export type ErasureRequest = Schemas["ErasureRequest"];
export type ErasureRequests = Schemas["ErasureRequests"];

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const req = (erasureRequestId: string, version: string) => ({ path: { erasureRequestId }, header: { "If-Match": version } });

// ---- Retention ----
export const getRetention = (api: ApiClient) => call<RetentionSettings>(() => api.GET("/retention-settings"));
export const saveRetention = (api: ApiClient, body: RetentionPeriods, etag: string) =>
  call<RetentionSettings>(() => api.PUT("/retention-settings", { params: { header: { "If-Match": etag } }, body }));

// ---- Retention terms (Z-42; D-19): the legal adviser confirms and locks them ----
export const saveTerms = (api: ApiClient, category: string, body: RetentionTermsInput) =>
  call<RetentionSettings>(() => api.PUT("/retention-settings/terms/{category}", { params: { path: { category } }, body }));
export const saveErasureDocuments = (api: ApiClient, documentTypes: ErasableDocumentType[]) =>
  call<RetentionSettings>(() => api.PUT("/retention-settings/erasure-documents", { body: { documentTypes } }));
export const confirmTerms = (api: ApiClient, termsSha: string) =>
  call<RetentionSettings>(() => api.POST("/retention-settings/confirm", { body: { termsSha } }));

/** The names of the document types an erasure may remove. */
export const DOCUMENT_LABELS: Record<ErasableDocumentType, string> = {
  offer_letter: "Offer letter",
  appointment_letter: "Appointment letter",
  pan_card: "PAN card",
  passport: "Passport",
  degree_certificate: "Degree certificate",
  experience_letter: "Experience letter",
  relieving_letter: "Relieving letter",
  address_proof: "Address proof",
  bank_proof: "Bank proof",
  other: "Other documents",
};

// ---- Erasure ----
export const listErasures = (api: ApiClient) => call<ErasureRequests>(() => api.GET("/hr/erasure-requests"));
export const previewErasure = (api: ApiClient, employeeId: string) =>
  call<ErasurePreview>(() => api.GET("/hr/erasure/employees/{employeeId}/preview", { params: { path: { employeeId } } }));
// Z-42b: the former employees beyond the latest 1,000 the list carries, found on the server.
export const searchFormerEmployees = (api: ApiClient, q: string) =>
  call<{ data: ErasurePerson[] }>(() => api.GET("/hr/erasure/former-employees", { params: { query: { q } } }));
export const askErasure = (api: ApiClient, employeeId: string, reason: string) =>
  call<ErasureRequest>(() => api.POST("/hr/erasure-requests", { params: { header: key() }, body: { employeeId, reason } }));
export const approveErasure = (api: ApiClient, r: ErasureRequest, note: string) =>
  call<ErasureRequest>(() =>
    api.POST("/hr/erasure-requests/{erasureRequestId}/approve", { params: req(r.id, r.version), body: { confirm: true, note: note.trim() || null } }),
  );
export const rejectErasure = (api: ApiClient, r: ErasureRequest, note: string) =>
  call<ErasureRequest>(() => api.POST("/hr/erasure-requests/{erasureRequestId}/reject", { params: req(r.id, r.version), body: { note: note.trim() } }));
export const cancelErasure = (api: ApiClient, r: ErasureRequest) =>
  call<ErasureRequest>(() => api.POST("/hr/erasure-requests/{erasureRequestId}/cancel", { params: req(r.id, r.version) }));

// ---- Rules (the API checks again) ----

/** The categories a company may turn on, in the order of RetentionPeriods. */
export const PERIOD_FIELDS: { key: string; field: keyof RetentionPeriods }[] = [
  { key: "attendance", field: "attendance" },
  { key: "leave", field: "leave" },
  { key: "timesheets", field: "timesheets" },
  { key: "helpdesk", field: "helpdesk" },
  { key: "notifications", field: "notifications" },
  { key: "documents", field: "documents" },
  { key: "former_employee_details", field: "formerEmployeeDetails" },
];

/** The API's field for a category key, or undefined for a kept or fixed category. */
export const fieldOf = (key: string) => PERIOD_FIELDS.find((p) => p.key === key)?.field;

/** Why a number of months is refused (1 to 1200), or undefined. */
export function monthsError(v: string): string | undefined {
  const n = Number(v);
  return /^\d{1,4}$/.test(v.trim()) && n >= 1 && n <= 1200 ? undefined : "Choose 1 to 1200 months.";
}

/** "3 years" or "18 months" for a period. */
export function periodLabel(months: number | null | undefined): string {
  if (months == null) return "Keep indefinitely";
  if (months % 12 === 0) return months === 12 ? "1 year" : `${months / 12} years`;
  return months === 1 ? "1 month" : `${months} months`;
}

/** Why an erasure reason is refused (10 to 1,000 characters), or undefined. */
export function reasonError(text: string): string | undefined {
  const n = Array.from(text.trim()).length;
  if (n < 10) return "Write why, in at least 10 characters.";
  if (n > 1000) return "Keep the reason to 1,000 characters.";
  return undefined;
}

/** Why a rejection note is refused (3 to 1,000 characters), or undefined. */
export function noteError(text: string, required: boolean): string | undefined {
  const n = Array.from(text.trim()).length;
  if (n === 0) return required ? "Write why the request is rejected." : undefined;
  if (n < 3) return "Write at least 3 characters.";
  if (n > 1000) return "Keep the note to 1,000 characters.";
  return undefined;
}

/** "contact details 6, notifications 2" for a run's counts (only those with rows). */
export function runCounts(counts: Record<string, number>, titles: Record<string, string>): string {
  const parts = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${titles[k] ?? (k === "aadhaar" ? "Aadhaar" : k)} ${n}`);
  return parts.length ? parts.join(", ") : "Nothing removed";
}

export const STATUS_LABELS: Record<ErasureRequest["status"], string> = {
  pending: "Waiting for approval",
  approved: "Erased",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

/** Messages for the API's refusals on these pages. */
export const CONFLICTS: Record<string, string> = {
  duplicate: "This former employee already has a pending erasure request.",
  not_pending: "This request is already decided.",
  setting_locked: "An org admin has locked the data retention settings.",
  no_change: "Nothing changed.",
  changed: "The terms changed since you read them. Read them again before confirming.",
  already_confirmed: "These terms are already confirmed.",
};
