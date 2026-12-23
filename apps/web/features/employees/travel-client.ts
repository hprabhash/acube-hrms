// Browser calls and words for the passport and visas (Z-41d, IMP-343). Every answer goes through the
// shared result mapping; the API checks everything again.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type TravelView = Schemas["TravelDocuments"];
export type Passport = Schemas["Passport"];
export type PassportWrite = Schemas["PassportWrite"];
export type Visa = Schemas["Visa"];
export type VisaWrite = Schemas["VisaWrite"];

/** Whose documents: the caller's own, or one employee's (HR or records viewers; never the manager). */
export type TravelScope = { kind: "me" } | { kind: "employee"; employeeId: string; name: string };

export const ENTRIES: { value: string; label: string }[] = [
  { value: "single", label: "Single entry" },
  { value: "double", label: "Double entry" },
  { value: "multiple", label: "Multiple entry" },
];
export const ECR: { value: string; label: string }[] = [
  { value: "", label: "Not given" },
  { value: "ecr", label: "ECR (emigration check required)" },
  { value: "ecnr", label: "ECNR (no emigration check)" },
];
export const entriesLabel = (e: string) => ENTRIES.find((x) => x.value === e)?.label ?? e;
export const ecrLabel = (e: string | null | undefined) => (e ? (ECR.find((x) => x.value === e)?.label ?? e) : null);

/** Why a typed passport number is refused, or undefined: 6 to 12 letters and digits. */
export function passportNumberError(typed: string): string | undefined {
  return /^[A-Za-z0-9]{6,12}$/.test(typed.trim()) ? undefined : "Enter the passport number: 6 to 12 letters and digits.";
}

const emp = (employeeId: string) => ({ employeeId });
const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const version = (v: number) => ({ "If-Match": `"${v}"` });

export const getTravel = (api: ApiClient, s: TravelScope) =>
  s.kind === "me"
    ? call<TravelView>(() => api.GET("/me/travel-documents"))
    : call<TravelView>(() => api.GET("/employees/{employeeId}/travel-documents", { params: { path: emp(s.employeeId) } }));
/** Saves the passport at the version read; 0 when none is on file. */
export const savePassport = (api: ApiClient, s: TravelScope, at: number, body: PassportWrite) =>
  s.kind === "me"
    ? call<TravelView>(() => api.PUT("/me/passport", { params: { header: version(at) }, body }))
    : call<TravelView>(() => api.PUT("/employees/{employeeId}/passport", { params: { path: emp(s.employeeId), header: version(at) }, body }));
export const removePassport = (api: ApiClient, s: TravelScope, p: Passport) =>
  s.kind === "me"
    ? call<TravelView>(() => api.DELETE("/me/passport", { params: { header: version(p.version) } }))
    : call<TravelView>(() => api.DELETE("/employees/{employeeId}/passport", { params: { path: emp(s.employeeId), header: version(p.version) } }));
export const verifyPassport = (api: ApiClient, employeeId: string) =>
  call<TravelView>(() => api.POST("/employees/{employeeId}/passport/verify", { params: { path: emp(employeeId) } }));
export const revealPassport = (api: ApiClient, employeeId: string, reason: string) =>
  call<Schemas["PassportRevealed"]>(() => api.POST("/employees/{employeeId}/passport/reveal", { params: { path: emp(employeeId) }, body: { reason } }));
export const addVisa = (api: ApiClient, s: TravelScope, body: VisaWrite) =>
  s.kind === "me"
    ? call<TravelView>(() => api.POST("/me/visas", { params: { header: key() }, body }))
    : call<TravelView>(() => api.POST("/employees/{employeeId}/visas", { params: { path: emp(s.employeeId), header: key() }, body }));
export const updateVisa = (api: ApiClient, s: TravelScope, v: Visa, body: VisaWrite) =>
  s.kind === "me"
    ? call<TravelView>(() => api.PUT("/me/visas/{visaId}", { params: { path: { visaId: v.id }, header: version(v.version) }, body }))
    : call<TravelView>(() => api.PUT("/employees/{employeeId}/visas/{visaId}", { params: { path: { ...emp(s.employeeId), visaId: v.id }, header: version(v.version) }, body }));
export const removeVisa = (api: ApiClient, s: TravelScope, v: Visa) =>
  s.kind === "me"
    ? call<TravelView>(() => api.DELETE("/me/visas/{visaId}", { params: { path: { visaId: v.id }, header: version(v.version) } }))
    : call<TravelView>(() => api.DELETE("/employees/{employeeId}/visas/{visaId}", { params: { path: { ...emp(s.employeeId), visaId: v.id }, header: version(v.version) } }));
