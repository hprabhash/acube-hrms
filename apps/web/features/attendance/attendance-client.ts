// Browser calls for attendance (S9; ATT). Every answer goes through the shared result mapping
// (lib/api-result.ts). Times of day are shown in the company's time zone.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Fail, type Result } from "@/lib/api-result";
import type { Page } from "@/features/leave/leave-client";

export type Punch = Schemas["Punch"];
export type Today = Schemas["Today"];
export type AttendanceDay = Schemas["AttendanceDay"];
export type AttendanceMonth = Schemas["AttendanceMonth"];
export type Correction = Schemas["Correction"];
export type CorrectionStatus = Schemas["CorrectionStatus"];

/** A correction's times: "22:00 – 06:00 next day" for a night shift (Z-32b; D-22b (7)). */
export const correctionTimes = (c: Pick<Correction, "checkIn" | "checkOut" | "checkOutNextDay">) =>
  `${c.checkIn} – ${c.checkOut}${c.checkOutNextDay ? " next day" : ""}`;

const page = <T,>(r: Result<{ readonly data: readonly T[]; readonly page: { readonly nextCursor?: string | null } }>): Result<Page<T>> =>
  r.kind === "ok" ? { kind: "ok", data: { data: Array.from(r.data.data), nextCursor: r.data.page.nextCursor ?? null } } : r;

export const getToday = (api: ApiClient) => call<Today>(() => api.GET("/me/attendance/today"));
/**
 * Z-33a (D-22): the device's position, read once for a punch where the branch geofence is on.
 * Refused, unavailable or slow, there is none: the punch is still recorded, as outside.
 */
export function currentPosition(): Promise<Schemas["GeoPosition"] | undefined> {
  const geo = typeof navigator === "undefined" ? undefined : navigator.geolocation;
  if (!geo) return Promise.resolve(undefined);
  return new Promise((resolve) =>
    geo.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
      () => resolve(undefined),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    ),
  );
}
/** A punch; where the geofence is on (Today's locationRequested), with the position if given. */
export const punch = async (api: ApiClient, direction: "in" | "out", located = false) => {
  const position = located ? await currentPosition() : undefined;
  return call<Punch>(() =>
    api.POST("/me/attendance/punches", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body: position ? { direction, position } : { direction } }),
  );
};
/** The words for a punch placed outside the branch geofence. */
export const outsideWords = (p: Punch) => (p.location === "outside" ? " Recorded as outside the office." : "");
/** Z-33a (D-22): what is kept where the branch geofence is on. */
export const LOCATION_NOTICE =
  "Your branch records whether you are at the office: your location is read once when you check in or out, and only inside or outside and the distance are kept.";
export const myMonth = (api: ApiClient, month: string) => call<AttendanceMonth>(() => api.GET("/me/attendance/days", { params: { query: { month } } }));
export const employeeMonth = (api: ApiClient, employeeId: string, month: string) =>
  call<AttendanceMonth>(() => api.GET("/employees/{employeeId}/attendance/days", { params: { path: { employeeId }, query: { month } } }));

export const myCorrections = async (api: ApiClient, cursor?: string) =>
  page<Correction>(await call(() => api.GET("/me/attendance/corrections", { params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } } })));
export const requestCorrection = (api: ApiClient, body: Schemas["CorrectionCreate"]) =>
  call<Correction>(() => api.POST("/me/attendance/corrections", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
export const cancelCorrection = (api: ApiClient, id: string) =>
  call<Correction>(() => api.POST("/me/attendance/corrections/{correctionId}/cancel", { params: { path: { correctionId: id } } }));
export type CorrectionQuery = { team?: boolean; status?: CorrectionStatus; cursor?: string };
export const listCorrections = async (api: ApiClient, q: CorrectionQuery = {}) =>
  page<Correction>(await call(() => api.GET("/attendance/corrections", { params: { query: { limit: 25, ...q } } })));
/** D-70 (UX-C-031): how many corrections are pending in the caller's scope, from the first page's total. */
export const pendingCorrectionsCount = (api: ApiClient) =>
  call<Schemas["CorrectionPage"]>(() => api.GET("/attendance/corrections", { params: { query: { status: "pending", limit: 1 } } }));
export const getCorrection = (api: ApiClient, id: string) =>
  call<Correction>(() => api.GET("/attendance/corrections/{correctionId}", { params: { path: { correctionId: id } } }));

/** "09:22" in the company's time zone. */
export function clock(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(at));
}

/** "9h 12m"; "0m" for none. */
export function hours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : `${h}h ${String(m).padStart(2, "0")}m`;
}

/** "Thursday, 26 November" for a YYYY-MM-DD date. */
export function longDate(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  const weekday = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long" }).format(t);
  return `${weekday}, ${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long" }).format(t)}`;
}

/** "26 Nov 2026" for a YYYY-MM-DD date. */
export function shortDay(d: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${d}T00:00:00Z`));
}

/** "November 2026" for YYYY-MM. */
export function monthName(m: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${m}-01T00:00:00Z`));
}

/** The month before or after YYYY-MM. */
export function shiftMonth(m: string, by: number): string {
  const y = Number(m.slice(0, 4));
  const mo = Number(m.slice(5, 7));
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** The YYYY-MM-DD date `days` before d. */
export function daysBefore(d: string, days: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - days);
  return t.toISOString().slice(0, 10);
}

type Field = "workDate" | "checkIn" | "checkOut" | "reason";
const FIELD_TEXT: Record<Field, string> = {
  workDate: "Choose today or an earlier day within the company's correction window.",
  checkIn: "Use a time in 15-minute steps, before check-out.",
  checkOut: "Use a time in 15-minute steps, after check-in.",
  reason: "Give a reason of up to 500 characters.",
};

/** What a refused correction means, placed on its field when it has one. */
export function correctionProblem(r: Fail): { field?: Field; message: string } | null {
  if (r.kind === "conflict") {
    if (r.code === "no_approver") return { message: "Nobody can approve your correction yet. Ask HR to set your reporting manager." };
    if (r.code === "no_employee_record") return { message: "Your account is not linked to an employee record. Ask HR to link it." };
    // Z-32b (D-22b (3)): never into a month whose payroll is approved.
    if (r.code === "period_closed") return { field: "workDate", message: "The payroll for this month is approved, so its days can no longer be corrected." };
    return { field: "workDate", message: "A correction for this day is already waiting for a decision." };
  }
  if (r.kind === "invalid") {
    const first = (Object.keys(r.fields) as Field[]).find((k) => k in FIELD_TEXT);
    if (first) return { field: first, message: FIELD_TEXT[first] };
  }
  return null;
}

// ---- Shifts and attendance policy (IMP-147; BR-ATT-001 provisional defaults) ----

export type ShiftList = Schemas["ShiftList"];
export type AttendanceSettings = Schemas["AttendanceSettings"];
export type ShiftAssignments = Schemas["ShiftAssignments"];
export type NightConsent = Schemas["NightConsent"];

export const listShifts = (api: ApiClient) => call<ShiftList>(() => api.GET("/shifts"));
export const createShift = (api: ApiClient, body: Schemas["ShiftCreate"]) =>
  call<Schemas["Shift"]>(() => api.POST("/shifts", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
export const updateShift = (api: ApiClient, id: string, version: string, body: Schemas["ShiftPatch"]) =>
  call<Schemas["Shift"]>(() => api.PATCH("/shifts/{shiftId}", { params: { path: { shiftId: id }, header: { "If-Match": version } }, body }));
export const setBranchShift = (api: ApiClient, branchId: string, shiftId: string | null) =>
  call<Schemas["Branch"]>(() => api.PUT("/branches/{branchId}/default-shift", { params: { path: { branchId } }, body: { shiftId } }));
export const getAttendanceSettings = (api: ApiClient) => call<AttendanceSettings>(() => api.GET("/attendance-settings"));
/** Changes the attendance rules: the grace minutes always, the half-day threshold and the "Absent?"
 * flag when given (IMP-157). */
export const updateRules = (api: ApiClient, version: string, body: Schemas["AttendanceSettingsPut"], from = "") =>
  call<AttendanceSettings>(() =>
    api.PUT("/attendance-settings", { params: { header: { "If-Match": version, ...(from ? { "Effective-From": from } : {}) } }, body }),
  );
export const confirmSafeguards = (api: ApiClient, items: Schemas["SafeguardItem"][]) =>
  call<AttendanceSettings>(() => api.PUT("/attendance-settings/night-safeguards", { body: { items } }));
export const listShiftAssignments = (api: ApiClient, employeeId: string) =>
  call<ShiftAssignments>(() => api.GET("/employees/{employeeId}/shift-assignments", { params: { path: { employeeId } } }));
export const assignShift = (api: ApiClient, employeeId: string, body: Schemas["ShiftAssignmentCreate"]) =>
  call<Schemas["ShiftAssignment"]>(() =>
    api.POST("/employees/{employeeId}/shift-assignments", { params: { path: { employeeId }, header: { "Idempotency-Key": crypto.randomUUID() } }, body }),
  );
export const getNightConsent = (api: ApiClient, employeeId: string) =>
  call<NightConsent>(() => api.GET("/employees/{employeeId}/night-consent", { params: { path: { employeeId } } }));
export const recordNightConsent = (api: ApiClient, employeeId: string, body: Schemas["NightConsentCreate"]) =>
  call<NightConsent>(() => api.POST("/employees/{employeeId}/night-consent", { params: { path: { employeeId } }, body }));

// ---- Flags for HR (IMP-157; owner decision 2026-12-16 item 3) ----

export type AttendanceFlag = Schemas["AttendanceFlag"];
export type AttendanceFlagPage = Schemas["AttendanceFlagPage"];
export type AttendanceFlagStatus = Schemas["AttendanceFlagStatus"];
export type DayFlag = Schemas["DayFlag"];
export type FlagQuery = { status?: AttendanceFlagStatus; cursor?: string };
export const listFlags = (api: ApiClient, q: FlagQuery = {}) =>
  call<AttendanceFlagPage>(() => api.GET("/attendance/flags", { params: { query: { status: q.status, cursor: q.cursor } } }));
export const decideFlag = (api: ApiClient, id: string, body: Schemas["AttendanceFlagDecision"]) =>
  call<AttendanceFlag>(() => api.POST("/attendance/flags/{flagId}/decision", { params: { path: { flagId: id } }, body }));

// Z-32c (D-01, D-22b (8)): a manager's direct reports' month in counts.
export type TeamAttendanceMonth = Schemas["TeamAttendance"];
export const teamMonth = (api: ApiClient, month: string) => call<TeamAttendanceMonth>(() => api.GET("/attendance/team", { params: { query: { month } } }));
// UX-C-030 (D-80 (7)): remind reports not checked in today, in the app and by email, once a day.
export const remindCheckIn = (api: ApiClient, employeeIds: string[]) =>
  call<Schemas["ReminderResult"]>(() => api.POST("/attendance/team/reminders", { body: { employeeIds } }));

// Z-32d (D-08): a month's attendance as a private CSV export file of the caller's.
export const exportAttendance = (api: ApiClient, body: Schemas["AttendanceExportRequest"]) =>
  call<Schemas["SavedReportExport"]>(() => api.POST("/attendance/exports", { body }));

// Z-32g1 (D-22b (5)): the month's counted overtime of the people the caller's grant covers.
export type OvertimeMonth = Schemas["OvertimeMonth"];
export const overtimeMonth = (api: ApiClient, month: string) => call<OvertimeMonth>(() => api.GET("/attendance/overtime", { params: { query: { month } } }));

// Z-32g2 (D-22b (5)): overtime eligibility, marked by HR with the employee's written consent, and
// the direct manager's monthly approval of the payable overtime.
export type OvertimeEligibility = Schemas["OvertimeEligibility"];
export type OvertimeRow = Schemas["OvertimeRow"];
export const getOvertimeEligibility = (api: ApiClient, employeeId: string) =>
  call<OvertimeEligibility>(() => api.GET("/employees/{employeeId}/overtime-eligibility", { params: { path: { employeeId } } }));
export const recordOvertimeEligibility = (api: ApiClient, employeeId: string, body: Schemas["OvertimeEligibilityCreate"]) =>
  call<OvertimeEligibility>(() => api.POST("/employees/{employeeId}/overtime-eligibility", { params: { path: { employeeId } }, body }));
export const teamOvertime = (api: ApiClient, month: string) =>
  call<OvertimeMonth>(() => api.GET("/attendance/team/overtime", { params: { query: { month } } }));
export const approveOvertime = (api: ApiClient, employeeId: string, month: string, minutes: number) =>
  call<OvertimeRow>(() => api.PUT("/attendance/team/overtime/{employeeId}", { params: { path: { employeeId }, query: { month } }, body: { minutes } }));

// Z-32h (D-22b (6)): an employee's weekly rotating rosters.
export type Roster = Schemas["Roster"];
export const listRosters = (api: ApiClient, employeeId: string) =>
  call<Schemas["RosterList"]>(() => api.GET("/employees/{employeeId}/rosters", { params: { path: { employeeId } } }));
export const setRoster = (api: ApiClient, employeeId: string, body: Schemas["RosterCreate"]) =>
  call<Schemas["RosterSet"]>(() => api.POST("/employees/{employeeId}/rosters", { params: { path: { employeeId } }, body }));
export const endRoster = (api: ApiClient, employeeId: string, rosterId: string, endsOn: string) =>
  call<Roster>(() => api.POST("/employees/{employeeId}/rosters/{rosterId}/end", { params: { path: { employeeId, rosterId } }, body: { endsOn } }));

// Z-33a (D-22): branch geofences, off by default.
export type BranchGeofence = Schemas["BranchGeofence"];
export const listGeofences = (api: ApiClient) => call<Schemas["BranchGeofenceList"]>(() => api.GET("/attendance/geofences"));
export const setGeofence = (api: ApiClient, branchId: string, body: Schemas["BranchGeofencePut"]) =>
  call<BranchGeofence>(() => api.PUT("/attendance/geofences/{branchId}", { params: { path: { branchId } }, body }));

// Z-33b (D-22): biometric devices, switched off by default.
export type AttendanceDevice = Schemas["AttendanceDevice"];
export type DeviceUser = Schemas["DeviceUser"];
export const listDevices = (api: ApiClient) => call<Schemas["AttendanceDeviceList"]>(() => api.GET("/attendance/devices"));
export const registerDevice = (api: ApiClient, body: Schemas["AttendanceDeviceCreate"]) =>
  call<Schemas["AttendanceDeviceRegistered"]>(() => api.POST("/attendance/devices", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
export const retireDevice = (api: ApiClient, deviceId: string) =>
  call<AttendanceDevice>(() => api.POST("/attendance/devices/{deviceId}/retire", { params: { path: { deviceId } } }));
export const listDeviceUsers = (api: ApiClient, deviceId: string) =>
  call<Schemas["DeviceUserList"]>(() => api.GET("/attendance/devices/{deviceId}/users", { params: { path: { deviceId } } }));
export const mapDeviceUser = (api: ApiClient, deviceId: string, deviceUser: string, employeeId: string) =>
  call<DeviceUser>(() => api.PUT("/attendance/devices/{deviceId}/users/{deviceUser}", { params: { path: { deviceId, deviceUser } }, body: { employeeId } }));
export const unmapDeviceUser = (api: ApiClient, deviceId: string, deviceUser: string) =>
  call<null>(() => api.DELETE("/attendance/devices/{deviceId}/users/{deviceUser}", { params: { path: { deviceId, deviceUser } } }));

// "What needs fixing?" (Attendance script L2330; UX-C-029, UX-C-033). The API has no field for it, so
// the request's reason leads with it: "Missed check-out: Phone battery died".
export const CORRECTION_FIXES = ["Missed check-in", "Missed check-out", "Wrong time", "Location"] as const;
export type CorrectionFix = (typeof CORRECTION_FIXES)[number];

/** The fix a reason leads with, and the rest; no fix for reasons written before the choice existed. */
export function correctionFix(reason: string): { fix: CorrectionFix | null; rest: string } {
  const fix = CORRECTION_FIXES.find((f) => reason.startsWith(`${f}: `)) ?? null;
  return { fix, rest: fix ? reason.slice(fix.length + 2) : reason };
}

// UX-C-032 (D-82; IMP-401): the attendance policy the attendance pages link, and HR's choice of it.
export type AttendancePolicyLink = Schemas["AttendancePolicyLink"];
export const getAttendancePolicy = (api: ApiClient) => call<AttendancePolicyLink>(() => api.GET("/attendance/policy"));
export const setAttendancePolicy = (api: ApiClient, documentId: string | null) =>
  call<AttendanceSettings>(() => api.PUT("/attendance-settings/policy-document", { body: { documentId } }));
