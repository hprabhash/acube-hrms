// Browser calls and form rules for family members and nominations (Z-22c, IMP-251). Every answer
// goes through the shared result mapping; the API checks everything again.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type Family = Schemas["Family"];
export type FamilyMember = Schemas["FamilyMember"];
export type FamilyMemberWrite = Schemas["FamilyMemberWrite"];
export type FamilyRelation = Schemas["FamilyRelation"];
export type Nomination = Schemas["Nomination"];
export type NominationPurpose = Schemas["NominationPurpose"];
export type NomineeWrite = Schemas["NomineeWrite"];

/** Whose family: the caller's own, or one employee's (HR). */
export type FamilyScope = { kind: "me" } | { kind: "employee"; employeeId: string; name: string };

export const RELATIONS: { value: FamilyRelation; label: string }[] = [
  { value: "spouse", label: "Spouse" },
  { value: "child", label: "Child" },
  { value: "father", label: "Father" },
  { value: "mother", label: "Mother" },
  { value: "sibling", label: "Sibling" },
  { value: "other", label: "Other" },
];
export const relationLabel = (r: FamilyRelation) => RELATIONS.find((x) => x.value === r)?.label ?? r;

export const PURPOSES: Record<NominationPurpose, string> = { epf: "EPF", gratuity: "Gratuity", group_insurance: "Group insurance" };
export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

const emp = (employeeId: string) => ({ employeeId });
const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const version = (v: number) => ({ "If-Match": `"${v}"` });

export const getFamily = (api: ApiClient, s: FamilyScope) =>
  s.kind === "me"
    ? call<Family>(() => api.GET("/me/family"))
    : call<Family>(() => api.GET("/employees/{employeeId}/family", { params: { path: emp(s.employeeId) } }));

export const addMember = (api: ApiClient, s: FamilyScope, body: FamilyMemberWrite) =>
  s.kind === "me"
    ? call<Family>(() => api.POST("/me/family/members", { params: { header: key() }, body }))
    : call<Family>(() => api.POST("/employees/{employeeId}/family/members", { params: { path: emp(s.employeeId), header: key() }, body }));

export const updateMember = (api: ApiClient, s: FamilyScope, m: FamilyMember, body: FamilyMemberWrite) =>
  s.kind === "me"
    ? call<Family>(() => api.PUT("/me/family/members/{memberId}", { params: { path: { memberId: m.id }, header: version(m.version) }, body }))
    : call<Family>(() =>
        api.PUT("/employees/{employeeId}/family/members/{memberId}", { params: { path: { ...emp(s.employeeId), memberId: m.id }, header: version(m.version) }, body }),
      );

export const removeMember = (api: ApiClient, s: FamilyScope, m: FamilyMember) =>
  s.kind === "me"
    ? call<void>(() => api.DELETE("/me/family/members/{memberId}", { params: { path: { memberId: m.id }, header: version(m.version) } }))
    : call<void>(() => api.DELETE("/employees/{employeeId}/family/members/{memberId}", { params: { path: { ...emp(s.employeeId), memberId: m.id }, header: version(m.version) } }));

export const saveNomination = (api: ApiClient, s: FamilyScope, purpose: NominationPurpose, nominees: NomineeWrite[]) =>
  s.kind === "me"
    ? call<Family>(() => api.PUT("/me/family/nominations/{purpose}", { params: { path: { purpose } }, body: { nominees } }))
    : call<Family>(() => api.PUT("/employees/{employeeId}/family/nominations/{purpose}", { params: { path: { ...emp(s.employeeId), purpose } }, body: { nominees } }));

export const verifyNomination = (api: ApiClient, employeeId: string, purpose: NominationPurpose) =>
  call<Family>(() => api.POST("/employees/{employeeId}/family/nominations/{purpose}/verify", { params: { path: { employeeId, purpose } } }));

const SHARE = /^\d{1,3}(\.\d{1,2})?$/;

/** Why a purpose's shares are refused, or undefined when they add up to 100% (or there are none). */
export function sharesError(shares: string[]): string | undefined {
  if (shares.length === 0) return undefined;
  if (!shares.every((s) => SHARE.test(s.trim()))) return "Give each share as a percentage, up to two decimals.";
  // In hundredths, so 33.33 + 33.33 + 33.34 is exactly 100.
  const total = shares.reduce((sum, s) => sum + Math.round(Number(s.trim()) * 100), 0);
  if (total !== 10000) return `The shares add up to ${Number((total / 100).toFixed(2))}%. They must add up to 100%.`;
  return undefined;
}
