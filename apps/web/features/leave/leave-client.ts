// Browser calls for leave (S10; LVE) and approvals (S7; APR). Every answer goes through the
// shared result mapping (lib/api-result.ts). Day counts are decimal strings in halves ("1.5").
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";

export type LeaveType = Schemas["LeaveType"];
export type LeaveBalance = Schemas["LeaveBalance"];
export type LeaveRequest = Schemas["LeaveRequest"];
export type LeaveAdjustment = Schemas["LeaveAdjustment"];
export type LeaveSettings = Schemas["LeaveSettings"];
export type DayCount = Schemas["DayCount"];
export type ApprovalRequest = Schemas["ApprovalRequest"];
export type StartHalf = Schemas["StartHalf"];
export type EndHalf = Schemas["EndHalf"];
export type Page<T> = { data: T[]; nextCursor: string | null };
export type LeavePolicy = Schemas["LeavePolicy"];
export type LeavePolicyValues = Schemas["LeavePolicyValues"];
export type LeaveYearClosing = Schemas["LeaveYearClosing"];
export type LeaveYearClosingList = Schemas["LeaveYearClosingList"];
export type WorkFromHome = Schemas["WorkFromHomeRequest"];
export type WorkFromHomeList = Schemas["WorkFromHomeList"];
export type MaternityBenefitsNotice = Schemas["MaternityBenefits"];
export type WorkFromHomeEntry = Schemas["WorkFromHomeEntry"];
export type LeaveKind = Schemas["LeaveKind"];
export type LeaveAccrual = Schemas["LeaveAccrual"];
export type MaternityCase = Schemas["MaternityCase"];

const list = <T,>(r: Result<{ readonly data: readonly T[] }>): Result<T[]> => (r.kind === "ok" ? { kind: "ok", data: Array.from(r.data.data) } : r);
const page = <T,>(r: Result<{ readonly data: readonly T[]; readonly page: { readonly nextCursor?: string | null } }>): Result<Page<T>> =>
  r.kind === "ok" ? { kind: "ok", data: { data: Array.from(r.data.data), nextCursor: r.data.page.nextCursor ?? null } } : r;

// ---- Settings and types ----
export const getSettings = (api: ApiClient) => call<LeaveSettings>(() => api.GET("/leave/settings"));
/** from: Z-52b (KL-121), a later day the change applies from; "" applies it now. */
export const saveSettings = (api: ApiClient, weeklyOffDays: number[], etag: string, from = "") =>
  call<LeaveSettings>(() =>
    api.PUT("/leave/settings", { params: { header: { "If-Match": etag, ...(from ? { "Effective-From": from } : {}) } }, body: { weeklyOffDays } }),
  );
/** UX-A-035, UX-A-033 (D-78 (2), (8)): the dashboard's two thresholds, with the stored weekly offs unchanged. */
export const saveThresholds = (api: ApiClient, weeklyOffDays: number[], crowdWarnPercent: number, longLeaveDays: number, etag: string) =>
  call<LeaveSettings>(() =>
    api.PUT("/leave/settings", { params: { header: { "If-Match": etag } }, body: { weeklyOffDays, crowdWarnPercent, longLeaveDays } }),
  );
export const listTypes = async (api: ApiClient) => list<LeaveType>(await call(() => api.GET("/leave-types")));
export const createType = (api: ApiClient, body: Schemas["LeaveTypeCreate"]) =>
  call<LeaveType>(() => api.POST("/leave-types", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
export const updateType = (api: ApiClient, id: string, body: Schemas["LeaveTypePatch"], etag: string) =>
  call<LeaveType>(() => api.PATCH("/leave-types/{leaveTypeId}", { params: { path: { leaveTypeId: id }, header: { "If-Match": etag } }, body }));

// ---- Leave policy, the year's close (IMP-154) ----
export const getPolicy = (api: ApiClient) => call<LeavePolicy>(() => api.GET("/leave/policy"));
/** from: Z-52b (KL-121), a later day the change applies from; "" applies it now. */
export const savePolicy = (api: ApiClient, body: LeavePolicyValues, etag: string, from = "") =>
  call<LeavePolicy>(() => api.PUT("/leave/policy", { params: { header: { "If-Match": etag, ...(from ? { "Effective-From": from } : {}) } }, body }));
export const listClosings = (api: ApiClient) => call<LeaveYearClosingList>(() => api.GET("/leave/year-closings"));
export const closeYear = (api: ApiClient, year: number, confirm: boolean) =>
  call<LeaveYearClosing>(() => api.POST("/leave/year-closings", { body: { year, confirm } }));

// ---- Work from home (IMP-154; item 21) ----
export const myWorkFromHome = (api: ApiClient) => call<WorkFromHomeList>(() => api.GET("/me/work-from-home"));
/** The maternity benefits notice (Z-29b; KL-123): the leave policy's maternity values, for every employee. */
export const maternityBenefits = (api: ApiClient) => call<MaternityBenefitsNotice>(() => api.GET("/me/maternity-benefits"));
export const requestWorkFromHome = (api: ApiClient, body: Schemas["WorkFromHomeCreate"]) =>
  call<WorkFromHome>(() => api.POST("/me/work-from-home", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
export const getWorkFromHome = (api: ApiClient, id: string) =>
  call<WorkFromHome>(() => api.GET("/leave/work-from-home/{requestId}", { params: { path: { requestId: id } } }));
export const cancelWorkFromHome = (api: ApiClient, id: string) =>
  call<WorkFromHome>(() => api.POST("/me/work-from-home/{requestId}/cancel", { params: { path: { requestId: id } } }));

// ---- Compensatory off (Z-30b; D-20 (1)) ----
export type CompOff = Schemas["CompOffRequest"];
export type CompOffList = Schemas["CompOffList"];
export const myCompOff = (api: ApiClient) => call<CompOffList>(() => api.GET("/me/comp-off"));
export const askCompOff = (api: ApiClient, body: Schemas["CompOffCreate"]) =>
  call<CompOff>(() => api.POST("/me/comp-off", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
export const withdrawCompOff = (api: ApiClient, id: string) =>
  call<CompOff>(() => api.POST("/me/comp-off/{compOffId}/cancel", { params: { path: { compOffId: id } } }));
export const getCompOff = (api: ApiClient, id: string) => call<CompOff>(() => api.GET("/comp-off/{compOffId}", { params: { path: { compOffId: id } } }));

/** Worked minutes as people say them: "8 h", "8 h 30 min", "45 min". */
export function hoursText(m: number): string {
  if (m < 60) return `${m} min`;
  return m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** "15 Mar 2027" */
export function dayMonthYear(d: string): string {
  const p = parts(d);
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
}

/** What the approver reads of a pending request: its recorded time and the credit an approval gives. */
export function compOffVerdict(c: Pick<CompOff, "workedMinutes" | "creditIfApproved">): string {
  const m = c.workedMinutes ?? 0;
  if (m === 0) return "No worked time recorded yet: it cannot be approved";
  const t = `${hoursText(m)} recorded`;
  if (c.creditIfApproved === "1") return `${t}: a full day`;
  if (c.creditIfApproved === "0.5") return `${t}: half a day`;
  return `${t}: too little to approve`;
}

// ---- My leave ----
export const myBalances = async (api: ApiClient, year: number) => {
  const r = await call<{ readonly data: readonly LeaveBalance[] }>(() => api.GET("/me/leave/balances", { params: { query: { year } } }));
  return list(r);
};
export const countDays = (api: ApiClient, q: { startDate: string; endDate: string; startHalf: StartHalf; endHalf: EndHalf }) =>
  call<DayCount>(() => api.GET("/me/leave/day-count", { params: { query: q } }));
export const myRequests = async (api: ApiClient, cursor?: string) =>
  page<LeaveRequest>(await call(() => api.GET("/me/leave/requests", { params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } } })));

/** Every page of a list, up to `max` pages (review CL-S10-1 #2: no record out of reach). */
export async function allPages<T>(load: (cursor?: string) => Promise<Result<Page<T>>>, max = 20): Promise<Result<Page<T>>> {
  const data: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < max; i++) {
    const r = await load(cursor);
    if (r.kind !== "ok") return r;
    data.push(...r.data.data);
    if (!r.data.nextCursor) return { kind: "ok", data: { data, nextCursor: null } };
    cursor = r.data.nextCursor;
  }
  return { kind: "ok", data: { data, nextCursor: cursor ?? null } };
}
export const apply = (api: ApiClient, body: Schemas["LeaveRequestCreate"]) =>
  call<LeaveRequest>(() => api.POST("/me/leave/requests", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
export const cancel = (api: ApiClient, id: string) =>
  call<LeaveRequest>(() => api.POST("/me/leave/requests/{leaveRequestId}/cancel", { params: { path: { leaveRequestId: id } } }));

// ---- Team and HR ----
export type RequestQuery = { team?: boolean; status?: LeaveRequest["status"]; employeeId?: string; from?: string; to?: string; cursor?: string };
export const listRequests = async (api: ApiClient, q: RequestQuery = {}) =>
  page<LeaveRequest>(await call(() => api.GET("/leave/requests", { params: { query: { limit: 25, ...q } } })));
/** Work-from-home requests for a manager (team) or HR in scope (KL-124), by the same query as leave. */
export const listWorkFromHome = async (api: ApiClient, q: RequestQuery = {}) =>
  page<WorkFromHomeEntry>(await call(() => api.GET("/leave/work-from-home", { params: { query: { limit: 25, ...q } } })));
export const getRequest = (api: ApiClient, id: string) =>
  call<LeaveRequest>(() => api.GET("/leave/requests/{leaveRequestId}", { params: { path: { leaveRequestId: id } } }));
export const employeeBalances = async (api: ApiClient, employeeId: string, year: number) =>
  list<LeaveBalance>(await call(() => api.GET("/employees/{employeeId}/leave/balances", { params: { path: { employeeId }, query: { year } } })));
export const listAdjustments = async (api: ApiClient, employeeId: string) =>
  list<LeaveAdjustment>(await call(() => api.GET("/employees/{employeeId}/leave/adjustments", { params: { path: { employeeId } } })));
export const adjust = (api: ApiClient, employeeId: string, body: Schemas["LeaveAdjustmentCreate"]) =>
  call<LeaveAdjustment>(() =>
    api.POST("/employees/{employeeId}/leave/adjustments", { params: { path: { employeeId }, header: { "Idempotency-Key": crypto.randomUUID() } }, body }),
  );

// ---- Approvals ----
export const inbox = async (api: ApiClient, cursor?: string) =>
  page<ApprovalRequest>(await call(() => api.GET("/approvals/inbox", { params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } } })));
/** One approval with its steps (UX-C-037): who approves each, who decided it, when and with what comment. */
export const getApproval = (api: ApiClient, requestId: string) =>
  call<ApprovalRequest>(() => api.GET("/approvals/requests/{requestId}", { params: { path: { requestId } } }));
/** Z-31b (D-21): one decision for up to 50 steps; each item's outcome comes back. */
export const decideInBulk = (api: ApiClient, decision: "approve" | "reject", items: { requestId: string; stepId: string }[], comment?: string) =>
  call<{ data: { requestId: string; stepId: string; outcome: "decided" | "refused"; code: string | null; message: string | null }[] }>(() =>
    api.POST("/approvals/bulk-decision", { body: { decision, items, ...(comment ? { comment } : {}) } }),
  );
/** `lastWorkingDay` is for a resignation's manager step only (exit.resignation; IMP-124). */
export const decide = (api: ApiClient, requestId: string, stepId: string, decision: "approve" | "reject", comment?: string, lastWorkingDay?: string) =>
  call<ApprovalRequest>(() =>
    api.POST("/approvals/requests/{requestId}/steps/{stepId}/decision", {
      params: { path: { requestId, stepId } },
      body: { decision, ...(comment ? { comment } : {}), ...(lastWorkingDay ? { lastWorkingDay } : {}) },
    }),
  );

// ---- Formatting ----
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const parts = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return { y: y!, m: m!, d: day!, wd: new Date(Date.UTC(y!, m! - 1, day!)).getUTCDay() };
};

/** "Fri 4 Dec" */
export function shortDate(d: string): string {
  const p = parts(d);
  return `${DAYS[p.wd]} ${p.d} ${MONTHS[p.m - 1]}`;
}

/** "Fri 4 Dec", "Thu 22 – Fri 23 Oct", "Mon 28 Dec – Fri 1 Jan", with half days named. */
export function dateRange(r: Pick<LeaveRequest, "startDate" | "endDate" | "startHalf" | "endHalf">): string {
  const s = parts(r.startDate);
  const e = parts(r.endDate);
  const half = (x: string) => (x === "second_half" ? " (afternoon)" : x === "first_half" ? " (morning)" : "");
  if (r.startDate === r.endDate) return `${shortDate(r.startDate)}${half(r.startHalf !== "full" ? r.startHalf : r.endHalf)}`;
  const start = s.m === e.m && s.y === e.y ? `${DAYS[s.wd]} ${s.d}` : shortDate(r.startDate);
  return `${start}${half(r.startHalf)} – ${shortDate(r.endDate)}${half(r.endHalf)}`;
}

/** "1 day", "2.5 days", "0.5 day" */
/** A request's flags for the approver (Z-30a1; D-20 (2), (3)): flagged, never refused. */
export function leaveFlags(r: Pick<LeaveRequest, "shortNotice" | "certificateMissing">): string[] {
  return [...(r.shortNotice ? ["Short notice"] : []), ...(r.certificateMissing ? ["Certificate missing"] : [])];
}

/** A type's notice and document rule as people read it (Z-30a1), or none. */
export function noticeText(days: number): string | null {
  return days > 0 ? `${days} ${days === 1 ? "day's" : "days'"} notice` : null;
}

export function daysLabel(days: string): string {
  const n = Number(days);
  return `${days} ${n === 1 || n === 0.5 ? "day" : "days"}`;
}

export const WEEKDAYS = [
  { n: 1, short: "Mon", long: "Monday" },
  { n: 2, short: "Tue", long: "Tuesday" },
  { n: 3, short: "Wed", long: "Wednesday" },
  { n: 4, short: "Thu", long: "Thursday" },
  { n: 5, short: "Fri", long: "Friday" },
  { n: 6, short: "Sat", long: "Saturday" },
  { n: 7, short: "Sun", long: "Sunday" },
];

/** A sentence for an application the API refused. */
export function applyProblem(f: { kind: string; code?: string }): string | null {
  if (f.kind !== "conflict") return null;
  switch (f.code) {
    case "overlapping_leave":
      return "You already have leave requested or approved on some of these dates.";
    case "insufficient_balance":
      return "You don't have enough of this leave left for these dates.";
    case "no_approver":
      return "Nobody can approve your leave yet. Ask HR to set your reporting manager.";
    case "no_employee_record":
      return "Your account is not linked to an employee record. Ask HR to link it.";
    case "maternity_not_eligible":
      return "Maternity leave needs the days worked that the leave policy sets in the 12 months before the expected delivery. Ask HR if you think this is wrong.";
    case "over_entitlement":
      return "This is longer than the leave policy allows for this leave. Shorten the dates, or ask HR.";
    default:
      return null;
  }
}
