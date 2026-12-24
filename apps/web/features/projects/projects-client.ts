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

// IMP-133/134: every page of a list, for the directory's tables (filters and search run in
// the browser over what the caller may read). Beyond 100 pages it fails rather than show part
// of a list as if it were all of it.
const MAX_PAGES = 100;
async function allPages<T>(load: (cursor?: string) => Promise<Result<Page<T>>>): Promise<Result<T[]>> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const r = await load(cursor);
    if (r.kind !== "ok") return r;
    out.push(...r.data.data);
    if (!r.data.nextCursor) return { kind: "ok", data: out };
    cursor = r.data.nextCursor;
  }
  return { kind: "error" };
}

export const listAllClients = (api: ApiClient) => allPages<Client>((cursor) => listClients(api, cursor));
export const listAllProjects = (api: ApiClient) =>
  allPages<Project>(async (cursor) => page<Project>(await call(() => api.GET("/projects", { params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } } }))));

export type AssignmentQuery = { projectId?: string; clientId?: string; employeeId?: string; status?: Schemas["AssignmentStatus"]; from?: string; to?: string };
export const listAllAssignments = (api: ApiClient, q: AssignmentQuery = {}) =>
  allPages<Assignment>(async (cursor) => page<Assignment>(await call(() => api.GET("/assignments", { params: { query: { limit: 100, ...q, ...(cursor ? { cursor } : {}) } } }))));

export type ProjectHours = Schemas["ProjectHours"];
export const getProjectHours = (api: ApiClient, q: { grain: "week" | "month"; from: string; to: string; projectId?: string }) =>
  call<ProjectHours>(() => api.GET("/project-hours", { params: { query: q } }));

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
export const createClientKeyed = (api: ApiClient, body: Schemas["ClientCreate"]) => call<Client>(() => api.POST("/clients", { params: { header: key() }, body }));
export const createProjectKeyed = (api: ApiClient, body: Schemas["ProjectCreate"]) => call<Project>(() => api.POST("/projects", { params: { header: key() }, body }));
export const createAssignmentKeyed = (api: ApiClient, projectId: string, body: Schemas["AssignmentCreate"]) =>
  call<Assignment>(() => api.POST("/projects/{projectId}/assignments", { params: { path: { projectId }, header: key() }, body }));

/** Z-52c (KL-121): the projects area's two cards, one record and version (IMP-131, IMP-140). */
export type ProjectSettings = Schemas["ProjectSettings"];
export type PlannerSettings = Schemas["PlannerSettings"];
export const getProjectSettings = (api: ApiClient) => call<ProjectSettings>(() => api.GET("/project-settings"));
export const saveProjectSettings = (api: ApiClient, body: Schemas["ProjectSettingsInput"], version: string) =>
  call<ProjectSettings>(() => api.PUT("/project-settings", { params: { header: { "If-Match": version } }, body }));
export const getPlannerSettings = (api: ApiClient) => call<PlannerSettings>(() => api.GET("/resource-planner/settings"));
export const savePlannerSettings = (api: ApiClient, body: Schemas["PlannerSettingsInput"], version: string) =>
  call<PlannerSettings>(() => api.PUT("/resource-planner/settings", { params: { header: { "If-Match": version } }, body }));

/** Z-91c (PRJ-004): the caller's own logged hours by project, all time and this month. */
export type MyProjectHours = Schemas["MyProjectHours"];
export const myProjectHours = (api: ApiClient) => call<MyProjectHours>(() => api.GET("/me/project-hours"));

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

// The project manager dashboard (IMP-131, IMP-132): a week as 2026-W48, or the last complete week.
export const getPmDashboard = (api: ApiClient, week?: string) =>
  call<Schemas["PmDashboard"]>(() => api.GET("/pm/dashboard", { params: { query: week ? { week } : {} } }));

// The resource planner (IMP-140, IMP-141): a month's allocation by person.
export const getResourcePlanner = (api: ApiClient, month?: string) =>
  call<Schemas["ResourcePlanner"]>(() => api.GET("/resource-planner", { params: { query: month ? { month } : {} } }));

// D-61 (d): "Request a person". A project's manager asks HR; HR closes the request once.
export type StaffingRequest = Schemas["StaffingRequest"];
export const listMyStaffingRequests = (api: ApiClient) => call<Schemas["StaffingRequestList"]>(() => api.GET("/pm/staffing-requests"));
export const createStaffingRequest = (api: ApiClient, body: Schemas["StaffingRequestCreate"]) =>
  call<StaffingRequest>(() => api.POST("/pm/staffing-requests", { params: { header: key() }, body }));
export const listStaffingRequests = (api: ApiClient) => call<Schemas["StaffingRequestList"]>(() => api.GET("/staffing-requests"));
export const decideStaffingRequest = (api: ApiClient, requestId: string, body: Schemas["StaffingRequestDecision"]) =>
  call<StaffingRequest>(() => api.POST("/staffing-requests/{requestId}/decision", { params: { path: { requestId } }, body }));
