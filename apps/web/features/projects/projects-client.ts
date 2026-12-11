// Browser calls for Clients & projects (PRJ-001 to PRJ-004, BR-PRJ-001): clients, projects,
// assignments, my projects and billing rates. Records carry `version`, which a change sends
// back as If-Match. Every answer goes through the shared result mapping (lib/api-result.ts).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";

export type Client = Schemas["Client"];
export type Project = Schemas["Project"];
export type ProjectStatus = Schemas["ProjectStatus"];
export type Assignment = Schemas["Assignment"];
export type AssignmentRate = Schemas["AssignmentRate"];
export type ProjectRateLine = Schemas["ProjectRateLine"];
export type Page<T> = { data: T[]; nextCursor: string | null };

const page = <T,>(r: Result<{ readonly data: readonly T[]; readonly page: { readonly nextCursor?: string | null } }>): Result<Page<T>> =>
  r.kind === "ok" ? { kind: "ok", data: { data: Array.from(r.data.data), nextCursor: r.data.page.nextCursor ?? null } } : r;

export const listClients = async (api: ApiClient, cursor?: string) =>
  page<Client>(await call(() => api.GET("/clients", { params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } } })));
export const createClient = (api: ApiClient, body: Schemas["ClientCreate"]) => call<Client>(() => api.POST("/clients", { body }));
export const updateClient = (api: ApiClient, id: string, version: string, body: Schemas["ClientPatch"]) =>
  call<Client>(() => api.PATCH("/clients/{clientId}", { params: { path: { clientId: id }, header: { "If-Match": version } }, body }));

export type ProjectQuery = { status?: ProjectStatus; clientId?: string; cursor?: string };
export const listProjects = async (api: ApiClient, q: ProjectQuery = {}) =>
  page<Project>(await call(() => api.GET("/projects", { params: { query: { limit: 50, ...q } } })));
export const getProject = (api: ApiClient, id: string) => call<Project>(() => api.GET("/projects/{projectId}", { params: { path: { projectId: id } } }));
export const createProject = (api: ApiClient, body: Schemas["ProjectCreate"]) => call<Project>(() => api.POST("/projects", { body }));
export const updateProject = (api: ApiClient, id: string, version: string, body: Schemas["ProjectPatch"]) =>
  call<Project>(() => api.PATCH("/projects/{projectId}", { params: { path: { projectId: id }, header: { "If-Match": version } }, body }));

export const listAssignments = async (api: ApiClient, projectId: string, cursor?: string) =>
  page<Assignment>(
    await call(() => api.GET("/projects/{projectId}/assignments", { params: { path: { projectId }, query: { limit: 100, ...(cursor ? { cursor } : {}) } } })),
  );
export const createAssignment = (api: ApiClient, projectId: string, body: Schemas["AssignmentCreate"]) =>
  call<Assignment>(() => api.POST("/projects/{projectId}/assignments", { params: { path: { projectId } }, body }));
export const updateAssignment = (api: ApiClient, projectId: string, id: string, version: string, body: Schemas["AssignmentPatch"]) =>
  call<Assignment>(() =>
    api.PATCH("/projects/{projectId}/assignments/{assignmentId}", {
      params: { path: { projectId, assignmentId: id }, header: { "If-Match": version } },
      body,
    }),
  );

export const listMyAssignments = async (api: ApiClient, cursor?: string) =>
  page<Assignment>(await call(() => api.GET("/me/assignments", { params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } } })));

export const listProjectRatesOn = async (api: ApiClient, projectId: string, onDate: string): Promise<Result<ProjectRateLine[]>> => {
  const r = await call<{ readonly data: readonly ProjectRateLine[] }>(() =>
    api.GET("/projects/{projectId}/billing/rates", { params: { path: { projectId }, query: { onDate } } }),
  );
  return r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data) } : r;
};
export const listAssignmentRates = async (api: ApiClient, projectId: string, assignmentId: string): Promise<Result<AssignmentRate[]>> => {
  const r = await call<{ readonly data: readonly AssignmentRate[] }>(() =>
    api.GET("/projects/{projectId}/assignments/{assignmentId}/billing/rates", { params: { path: { projectId, assignmentId } } }),
  );
  return r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data) } : r;
};
export const setAssignmentRate = (api: ApiClient, projectId: string, assignmentId: string, body: Schemas["AssignmentRateCreate"]) =>
  call<AssignmentRate>(() =>
    api.POST("/projects/{projectId}/assignments/{assignmentId}/billing/rates", { params: { path: { projectId, assignmentId } }, body }),
  );

/** "1 Apr 2026" for a YYYY-MM-DD date, read as a calendar date (no time zone shift). */
export function formatDate(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y!, m! - 1, day!)));
}

/** "1 Apr 2026 – present" or "1 Apr 2026 – 31 Mar 2027". */
export function period(start: string, end: string | null | undefined): string {
  return `${formatDate(start)} – ${end ? formatDate(end) : "present"}`;
}

/** An amount and currency, such as "₹1,500.00" for INR or "1,500.00 USD". */
export function formatMoney(m: { amount: string; currency: string }): string {
  const n = Number(m.amount);
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: m.currency, minimumFractionDigits: 2 }).format(n);
  } catch {
    return `${m.amount} ${m.currency}`;
  }
}
