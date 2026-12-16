// Browser calls and form rules for the Aadhaar last 4 digits (IMP-171 on the IMP-170 API; owner
// decision 2026-12-16 F6 and F7, BR-DATA-002). Only the last 4 digits are ever sent: a longer number
// is refused with a message, never shortened. Every answer goes through the shared result mapping.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type EmployeeAadhaar = Schemas["EmployeeAadhaar"];
export type AadhaarNotice = Schemas["AadhaarNotice"];
export type AadhaarSettings = Schemas["AadhaarSettings"];

/** Whose Aadhaar: the caller's own, or one employee's (HR). */
export type AadhaarScope = { kind: "me" } | { kind: "employee"; employeeId: string; name: string };

const emp = (employeeId: string) => ({ params: { path: { employeeId } } });

export const getAadhaar = (api: ApiClient, s: AadhaarScope) =>
  s.kind === "me"
    ? call<EmployeeAadhaar>(() => api.GET("/me/aadhaar"))
    : call<EmployeeAadhaar>(() => api.GET("/employees/{employeeId}/aadhaar", emp(s.employeeId)));

export const setAadhaar = (api: ApiClient, s: AadhaarScope, last4: string, noticeVersion: number) => {
  const body = { last4, consent: true, noticeVersion };
  return s.kind === "me"
    ? call<EmployeeAadhaar>(() => api.PUT("/me/aadhaar", { body }))
    : call<EmployeeAadhaar>(() => api.PUT("/employees/{employeeId}/aadhaar", { ...emp(s.employeeId), body }));
};

export const removeAadhaar = (api: ApiClient, s: AadhaarScope) =>
  s.kind === "me"
    ? call<void>(() => api.DELETE("/me/aadhaar"))
    : call<void>(() => api.DELETE("/employees/{employeeId}/aadhaar", emp(s.employeeId)));

export const getAadhaarSettings = (api: ApiClient) => call<AadhaarSettings>(() => api.GET("/aadhaar-settings"));
export const saveAadhaarSettings = (api: ApiClient, noticeText: string, etag: string) =>
  call<AadhaarSettings>(() => api.PUT("/aadhaar-settings", { params: { header: { "If-Match": etag } }, body: { noticeText } }));

/**
 * Why the typed digits are refused, or undefined when they are exactly four digits. A full or
 * longer number is refused with its own message and never shortened to its last four.
 */
export function last4Error(typed: string): string | undefined {
  const v = typed.trim();
  if (/^\d{4}$/.test(v)) return undefined;
  const digits = v.replace(/[\s-]/g, "");
  if (/^\d{5,}$/.test(digits)) return "Enter only the last 4 digits, not the full Aadhaar number.";
  return "Enter the last 4 digits of the Aadhaar number.";
}

/** The notice's limits, as the API checks them (it checks again). */
export function noticeError(text: string): string | undefined {
  const n = Array.from(text.trim()).length;
  if (n < 40) return "Write the notice in at least 40 characters.";
  if (n > 4000) return "Keep the notice within 4000 characters.";
  return undefined;
}
