// Browser calls and words for education and previous employment (HR-016, IMP-383). Every answer
// goes through the shared result mapping; the API checks everything again.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type EducationView = Schemas["Education"];
export type Qualification = Schemas["Qualification"];
export type QualificationWrite = Schemas["QualificationWrite"];
export type PreviousEmployment = Schemas["PreviousEmployment"];
export type PreviousEmploymentWrite = Schemas["PreviousEmploymentWrite"];

/** Whose record: the caller's own (read-only), or one employee's (records viewers and HR). */
export type EducationScope = { kind: "me" } | { kind: "employee"; employeeId: string; name: string };

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const version = (v: number) => ({ "If-Match": `"${v}"` });

export const getEducation = (api: ApiClient, s: EducationScope) =>
  s.kind === "me"
    ? call<EducationView>(() => api.GET("/me/education"))
    : call<EducationView>(() => api.GET("/employees/{employeeId}/education", { params: { path: { employeeId: s.employeeId } } }));
export const addQualification = (api: ApiClient, employeeId: string, body: QualificationWrite) =>
  call<EducationView>(() => api.POST("/employees/{employeeId}/education/qualifications", { params: { path: { employeeId }, header: key() }, body }));
export const updateQualification = (api: ApiClient, employeeId: string, q: Qualification, body: QualificationWrite) =>
  call<EducationView>(() =>
    api.PUT("/employees/{employeeId}/education/qualifications/{qualificationId}", { params: { path: { employeeId, qualificationId: q.id }, header: version(q.version) }, body }),
  );
export const removeQualification = (api: ApiClient, employeeId: string, q: Qualification) =>
  call<EducationView>(() =>
    api.DELETE("/employees/{employeeId}/education/qualifications/{qualificationId}", { params: { path: { employeeId, qualificationId: q.id }, header: version(q.version) } }),
  );
export const addPreviousJob = (api: ApiClient, employeeId: string, body: PreviousEmploymentWrite) =>
  call<EducationView>(() => api.POST("/employees/{employeeId}/education/previous-employment", { params: { path: { employeeId }, header: key() }, body }));
export const updatePreviousJob = (api: ApiClient, employeeId: string, j: PreviousEmployment, body: PreviousEmploymentWrite) =>
  call<EducationView>(() =>
    api.PUT("/employees/{employeeId}/education/previous-employment/{employmentId}", { params: { path: { employeeId, employmentId: j.id }, header: version(j.version) }, body }),
  );
export const removePreviousJob = (api: ApiClient, employeeId: string, j: PreviousEmployment) =>
  call<EducationView>(() =>
    api.DELETE("/employees/{employeeId}/education/previous-employment/{employmentId}", { params: { path: { employeeId, employmentId: j.id }, header: version(j.version) } }),
  );

/** Months as the design words them: "11 years 5 months". */
export function experienceLabel(months: number): string {
  if (months <= 0) return "None recorded";
  const y = Math.floor(months / 12);
  const m = months % 12;
  const part = (n: number, one: string) => (n === 0 ? null : `${n} ${one}${n === 1 ? "" : "s"}`);
  return [part(y, "year"), part(m, "month")].filter(Boolean).join(" ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2015-06-01" as "Jun 2015". */
export const monthYear = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`;

/** The job as one name: "Software Engineer at Zentrix Systems". */
export const jobName = (j: Pick<PreviousEmployment, "designation" | "employer">) => `${j.designation} at ${j.employer}`;
