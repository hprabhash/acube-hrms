// Browser calls for Organisation (ORG-003 to ORG-006, HR-015, PORT-003): branches,
// departments, designations, security settings and holiday calendars. Every answer goes
// through the shared result mapping (lib/api-result.ts). Records carry `version`, which a
// change sends back as If-Match.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";

export type Branch = Schemas["Branch"];
export type Department = Schemas["Department"];
export type Designation = Schemas["Designation"];
export type Settings = Schemas["OrganizationSettings"];
export type SettingsPatch = Schemas["OrganizationSettingsPatch"];
export type Calendar = Schemas["HolidayCalendar"];
export type Holiday = Schemas["Holiday"];

const rows = <T,>(r: Result<{ readonly data: readonly T[] }>): Result<T[]> =>
  r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data), etag: r.etag } : r;

export const listBranches = async (api: ApiClient) => rows<Branch>(await call(() => api.GET("/branches")));
export const createBranch = (api: ApiClient, body: Schemas["BranchCreate"]) =>
  call<Branch>(() => api.POST("/branches", { body }));
export const updateBranch = (api: ApiClient, id: string, version: string, body: Schemas["BranchPatch"]) =>
  call<Branch>(() => api.PATCH("/branches/{branchId}", { params: { path: { branchId: id }, header: { "If-Match": version } }, body }));

export const listDepartments = async (api: ApiClient) => rows<Department>(await call(() => api.GET("/departments")));
export const createDepartment = (api: ApiClient, body: Schemas["DepartmentCreate"]) =>
  call<Department>(() => api.POST("/departments", { body }));
export const updateDepartment = (api: ApiClient, id: string, version: string, body: Schemas["DepartmentPatch"]) =>
  call<Department>(() =>
    api.PATCH("/departments/{departmentId}", { params: { path: { departmentId: id }, header: { "If-Match": version } }, body }),
  );

export const listDesignations = async (api: ApiClient) => rows<Designation>(await call(() => api.GET("/designations")));
export const createDesignation = (api: ApiClient, body: Schemas["DesignationCreate"]) =>
  call<Designation>(() => api.POST("/designations", { body }));
export const updateDesignation = (api: ApiClient, id: string, version: string, body: Schemas["DesignationPatch"]) =>
  call<Designation>(() =>
    api.PATCH("/designations/{designationId}", { params: { path: { designationId: id }, header: { "If-Match": version } }, body }),
  );

export const getSettings = (api: ApiClient) => call<Settings>(() => api.GET("/organization/settings"));
export const updateSettings = (api: ApiClient, etag: string, body: SettingsPatch) =>
  call<Settings>(() => api.PATCH("/organization/settings", { params: { header: { "If-Match": etag } }, body }));

export const listCalendars = async (api: ApiClient, year?: number) =>
  rows<Calendar>(await call(() => api.GET("/holiday-calendars", { params: { query: year === undefined ? {} : { year } } })));
export const createCalendar = (api: ApiClient, body: Schemas["HolidayCalendarCreate"]) =>
  call<Calendar>(() => api.POST("/holiday-calendars", { body }));
export const addHoliday = (api: ApiClient, calendarId: string, body: Schemas["HolidayCreate"]) =>
  call<Calendar>(() => api.POST("/holiday-calendars/{calendarId}/holidays", { params: { path: { calendarId } }, body }));
export const publishCalendar = (api: ApiClient, calendarId: string) =>
  call<Calendar>(() => api.POST("/holiday-calendars/{calendarId}/publish", { params: { path: { calendarId } } }));

export const listMyHolidays = async (api: ApiClient, year: number) =>
  rows<Holiday>(await call(() => api.GET("/me/holidays", { params: { query: { year } } })));
