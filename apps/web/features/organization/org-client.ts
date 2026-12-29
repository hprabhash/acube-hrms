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

/** Sets or clears a branch's head at its version (Z-51b, IMP-347). */
// UX-B-026 (D-79): the company's one head office; the branch that was it stops being it.
export const setHeadOffice = (api: ApiClient, id: string, version: string) =>
  call<Branch>(() => api.PUT("/branches/{branchId}/head-office", { params: { path: { branchId: id }, header: { "If-Match": version } } }));
export const setBranchHead = (api: ApiClient, id: string, version: string, employeeId: string | null) =>
  call<Branch>(() => api.PUT("/branches/{branchId}/head", { params: { path: { branchId: id }, header: { "If-Match": version } }, body: { employeeId } }));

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
// IMP-223: a draft calendar's holiday is corrected or removed; the answer is the calendar.
export const changeHoliday = (api: ApiClient, calendarId: string, holidayId: string, body: Schemas["HolidayCreate"]) =>
  call<Calendar>(() => api.PUT("/holiday-calendars/{calendarId}/holidays/{holidayId}", { params: { path: { calendarId, holidayId } }, body }));
export const removeHoliday = (api: ApiClient, calendarId: string, holidayId: string) =>
  call<Calendar>(() => api.DELETE("/holiday-calendars/{calendarId}/holidays/{holidayId}", { params: { path: { calendarId, holidayId } } }));
export const publishCalendar = (api: ApiClient, calendarId: string) =>
  call<Calendar>(() => api.POST("/holiday-calendars/{calendarId}/publish", { params: { path: { calendarId } } }));
// Z-35a (D-25 (4)): the next year's draft, copied from a calendar.
export type HolidayCopy = Schemas["HolidayCopy"];
export const copyCalendar = (api: ApiClient, calendarId: string) =>
  call<HolidayCopy>(() => api.POST("/holiday-calendars/{calendarId}/copy", { params: { path: { calendarId } } }));
// Z-35a (D-25 (3)): a tentative holiday of a published calendar is confirmed ({}) or moved ({ date }).
export const settleHoliday = (api: ApiClient, holidayId: string, body: Schemas["HolidaySettle"]) =>
  call<Calendar>(() => api.POST("/holidays/{holidayId}/settle", { params: { path: { holidayId } }, body }));

// Z-35b (D-25 (2)): the list with the caller's optional holiday allowance.
export type MyHolidayYear = Schemas["HolidayList"];
export const myHolidayYear = (api: ApiClient, year: number) => call<MyHolidayYear>(() => api.GET("/me/holidays", { params: { query: { year } } }));
// An optional holiday is chosen as one day of leave of the company's optional holiday type.
export const chooseOptionalHoliday = (api: ApiClient, leaveTypeId: string, date: string) =>
  call<unknown>(() =>
    api.POST("/me/leave/requests", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body: { leaveTypeId, startDate: date, endDate: date } }),
  );
export const listMyHolidays = async (api: ApiClient, year: number) =>
  rows<Holiday>(await call(() => api.GET("/me/holidays", { params: { query: { year } } })));

// IMP-144/145: master data and grades. Creates carry an Idempotency-Key; changes the record's
// version (If-Match).
export type MasterList = Schemas["MasterList"];
export type MasterLists = Schemas["MasterLists"];
export type MasterValue = Schemas["MasterValue"];
export type MasterValues = Schemas["MasterValues"];
export type ListKey = Schemas["MasterListKey"];
export type Grade = Schemas["Grade"];
export type GradeList = Schemas["GradeList"];

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });

export const listMasterLists = (api: ApiClient) => call<MasterLists>(() => api.GET("/master-lists"));
export const listMasterValues = (api: ApiClient, listKey: ListKey) =>
  call<MasterValues>(() => api.GET("/master-lists/{listKey}/values", { params: { path: { listKey } } }));
export const addMasterValue = (api: ApiClient, listKey: ListKey, label: string) =>
  call<MasterValue>(() => api.POST("/master-lists/{listKey}/values", { params: { path: { listKey }, header: key() }, body: { label } }));
export const addSuggestedValues = (api: ApiClient, listKey: ListKey) =>
  call<MasterValues>(() => api.POST("/master-lists/{listKey}/suggested", { params: { path: { listKey } } }));
export const getMasterValue = (api: ApiClient, id: string) =>
  call<Schemas["MasterValueDetail"]>(() => api.GET("/master-values/{valueId}", { params: { path: { valueId: id } } }));
export const updateMasterValue = (api: ApiClient, id: string, version: string, body: Schemas["MasterValuePatch"]) =>
  call<MasterValue>(() => api.PATCH("/master-values/{valueId}", { params: { path: { valueId: id }, header: { "If-Match": version } }, body }));

export const listGrades = (api: ApiClient) => call<GradeList>(() => api.GET("/grades"));
export const createGrade = (api: ApiClient, body: Schemas["GradeCreate"]) =>
  call<Grade>(() => api.POST("/grades", { params: { header: key() }, body }));
export const updateGrade = (api: ApiClient, id: string, version: string, body: Schemas["GradePatch"]) =>
  call<Grade>(() => api.PATCH("/grades/{gradeId}", { params: { path: { gradeId: id }, header: { "If-Match": version } }, body }));