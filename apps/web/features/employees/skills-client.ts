// Browser calls and words for skills and certifications (Z-41c1, IMP-341). Every answer goes through
// the shared result mapping; the API checks everything again.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type SkillsView = Schemas["Skills"];
export type Skill = Schemas["Skill"];
export type SkillWrite = Schemas["SkillWrite"];
export type Certification = Schemas["Certification"];
export type CertificationWrite = Schemas["CertificationWrite"];

/** Whose skills: the caller's own, or one employee's (HR, records viewers or the reporting manager). */
export type SkillsScope = { kind: "me" } | { kind: "employee"; employeeId: string; name: string };

export const CATEGORIES: { value: string; label: string }[] = [
  { value: "languages_frameworks", label: "Languages and frameworks" },
  { value: "cloud_devops", label: "Cloud and DevOps" },
  { value: "data", label: "Data" },
  { value: "spoken_languages", label: "Spoken languages" },
  { value: "other", label: "Other" },
];
export const categoryLabel = (c: string) => CATEGORIES.find((x) => x.value === c)?.label ?? c;
export const PROFICIENCY = ["Beginner", "Intermediate", "Advanced", "Expert"] as const;
export const proficiencyLabel = (n: number) => PROFICIENCY[n - 1] ?? String(n);
export const STATUS_LABEL: Record<string, string> = { valid: "Valid", expiring: "Renew soon", expired: "Expired" };

const emp = (employeeId: string) => ({ employeeId });
const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const version = (v: number) => ({ "If-Match": `"${v}"` });

export const getSkills = (api: ApiClient, s: SkillsScope) =>
  s.kind === "me"
    ? call<SkillsView>(() => api.GET("/me/skills"))
    : call<SkillsView>(() => api.GET("/employees/{employeeId}/skills", { params: { path: emp(s.employeeId) } }));
export const addSkill = (api: ApiClient, s: SkillsScope, body: SkillWrite) =>
  s.kind === "me"
    ? call<SkillsView>(() => api.POST("/me/skills/skills", { params: { header: key() }, body }))
    : call<SkillsView>(() => api.POST("/employees/{employeeId}/skills/skills", { params: { path: emp(s.employeeId), header: key() }, body }));
export const updateSkill = (api: ApiClient, s: SkillsScope, k: Skill, body: SkillWrite) =>
  s.kind === "me"
    ? call<SkillsView>(() => api.PUT("/me/skills/skills/{skillId}", { params: { path: { skillId: k.id }, header: version(k.version) }, body }))
    : call<SkillsView>(() =>
        api.PUT("/employees/{employeeId}/skills/skills/{skillId}", { params: { path: { ...emp(s.employeeId), skillId: k.id }, header: version(k.version) }, body }),
      );
export const removeSkill = (api: ApiClient, s: SkillsScope, k: Skill) =>
  s.kind === "me"
    ? call<SkillsView>(() => api.DELETE("/me/skills/skills/{skillId}", { params: { path: { skillId: k.id }, header: version(k.version) } }))
    : call<SkillsView>(() =>
        api.DELETE("/employees/{employeeId}/skills/skills/{skillId}", { params: { path: { ...emp(s.employeeId), skillId: k.id }, header: version(k.version) } }),
      );
export const addCertification = (api: ApiClient, s: SkillsScope, body: CertificationWrite) =>
  s.kind === "me"
    ? call<SkillsView>(() => api.POST("/me/skills/certifications", { params: { header: key() }, body }))
    : call<SkillsView>(() => api.POST("/employees/{employeeId}/skills/certifications", { params: { path: emp(s.employeeId), header: key() }, body }));
export const updateCertification = (api: ApiClient, s: SkillsScope, c: Certification, body: CertificationWrite) =>
  s.kind === "me"
    ? call<SkillsView>(() => api.PUT("/me/skills/certifications/{certificationId}", { params: { path: { certificationId: c.id }, header: version(c.version) }, body }))
    : call<SkillsView>(() =>
        api.PUT("/employees/{employeeId}/skills/certifications/{certificationId}", {
          params: { path: { ...emp(s.employeeId), certificationId: c.id }, header: version(c.version) },
          body,
        }),
      );
export const removeCertification = (api: ApiClient, s: SkillsScope, c: Certification) =>
  s.kind === "me"
    ? call<SkillsView>(() => api.DELETE("/me/skills/certifications/{certificationId}", { params: { path: { certificationId: c.id }, header: version(c.version) } }))
    : call<SkillsView>(() =>
        api.DELETE("/employees/{employeeId}/skills/certifications/{certificationId}", {
          params: { path: { ...emp(s.employeeId), certificationId: c.id }, header: version(c.version) },
        }),
      );
export const verifyCertification = (api: ApiClient, employeeId: string, certificationId: string) =>
  call<SkillsView>(() => api.POST("/employees/{employeeId}/skills/certifications/{certificationId}/verify", { params: { path: { employeeId, certificationId } } }));
export const endorseSkill = (api: ApiClient, employeeId: string, skillId: string, on: boolean) =>
  on
    ? call<SkillsView>(() => api.PUT("/employees/{employeeId}/skills/skills/{skillId}/endorsement", { params: { path: { employeeId, skillId } } }))
    : call<SkillsView>(() => api.DELETE("/employees/{employeeId}/skills/skills/{skillId}/endorsement", { params: { path: { employeeId, skillId } } }));
