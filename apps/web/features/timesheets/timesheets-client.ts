// Browser calls for timesheets (S12; TIME; IMP-161). Every answer goes through the shared result
// mapping (lib/api-result.ts). Weeks run Monday to Sunday; hours are quarter hours. The deadline,
// the daily note, Done % and reopening are company settings (IMP-160), read from each week's rules.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Fail, type Result } from "@/lib/api-result";
import type { Page } from "@/features/leave/leave-client";

export type TimesheetWeek = Schemas["TimesheetWeek"];
export type TimesheetEntry = Schemas["TimesheetEntry"];
export type TimesheetEntryWrite = Schemas["TimesheetEntryWrite"];
export type TimesheetSummary = Schemas["TimesheetWeekSummary"];
export type TimesheetProject = Schemas["TimesheetProject"];
export type TimesheetStatus = Schemas["TimesheetStatus"];
export type TimesheetSettings = Schemas["TimesheetSettings"];
export type TimesheetSettingsPut = Schemas["TimesheetSettingsPut"];

const page = <T>(
  r: Result<{
    readonly data: readonly T[];
    readonly page: { readonly nextCursor?: string | null };
  }>,
): Result<Page<T>> =>
  r.kind === "ok"
    ? {
        kind: "ok",
        data: {
          data: Array.from(r.data.data),
          nextCursor: r.data.page.nextCursor ?? null,
        },
      }
    : r;

export const myWeek = (api: ApiClient, weekStart: string) =>
  call<TimesheetWeek>(() =>
    api.GET("/me/timesheets/{weekStart}", { params: { path: { weekStart } } }),
  );
export const myProjects = (api: ApiClient, weekStart: string) =>
  call<{ data: readonly TimesheetProject[] }>(() =>
    api.GET("/me/timesheets/{weekStart}/projects", {
      params: { path: { weekStart } },
    }),
  );
export const myWeeks = async (api: ApiClient) =>
  page<TimesheetSummary>(
    await call(() =>
      api.GET("/me/timesheets", { params: { query: { limit: 6 } } }),
    ),
  );
export const addEntry = (
  api: ApiClient,
  weekStart: string,
  body: TimesheetEntryWrite,
) =>
  call<TimesheetEntry>(() =>
    api.POST("/me/timesheets/{weekStart}/entries", {
      params: {
        path: { weekStart },
        header: { "Idempotency-Key": crypto.randomUUID() },
      },
      body,
    }),
  );
export const replaceEntry = (
  api: ApiClient,
  entryId: string,
  body: TimesheetEntryWrite,
) =>
  call<TimesheetEntry>(() =>
    api.PUT("/me/timesheet-entries/{entryId}", {
      params: { path: { entryId } },
      body,
    }),
  );
export const deleteEntry = (api: ApiClient, entryId: string) =>
  call<unknown>(() =>
    api.DELETE("/me/timesheet-entries/{entryId}", {
      params: { path: { entryId } },
    }),
  );
export const copyLastWeek = (api: ApiClient, weekStart: string) =>
  call<TimesheetWeek>(() =>
    api.POST("/me/timesheets/{weekStart}/copy-previous", {
      params: { path: { weekStart } },
    }),
  );
export const submitWeek = (api: ApiClient, weekStart: string) =>
  call<TimesheetWeek>(() =>
    api.POST("/me/timesheets/{weekStart}/submit", {
      params: { path: { weekStart } },
    }),
  );
/** Z-34a (D-23 (3)): the employee withdraws a submitted week until the approver acts. */
export const withdrawWeek = (api: ApiClient, weekStart: string) =>
  call<TimesheetWeek>(() =>
    api.POST("/me/timesheets/{weekStart}/withdraw", {
      params: { path: { weekStart } },
    }),
  );
export type TimesheetQuery = Schemas["TimesheetQuery"];
export type ProjectTimesheetEntries = Schemas["ProjectTimesheetEntryList"];
/** Z-34a (D-23 (1)): the project manager queries an entry of their project. */
export const queryEntry = (api: ApiClient, entryId: string, note: string) =>
  call<TimesheetQuery>(() =>
    api.POST("/timesheets/entries/{entryId}/query", {
      params: { path: { entryId } },
      body: { note },
    }),
  );
/** Z-34a (D-23 (1)): every entry booked to a project, for its manager or HR. */
export const projectEntries = (api: ApiClient, projectId: string, from: string, to: string) =>
  call<ProjectTimesheetEntries>(() =>
    api.GET("/projects/{projectId}/timesheet-entries", {
      params: { path: { projectId }, query: { from, to } },
    }),
  );
/** Z-34c (D-23 (5), D-08): a range's hours as a private CSV export file. */
export const exportHours = (api: ApiClient, body: Schemas["TimesheetHoursExportRequest"]) =>
  call<Schemas["SavedReportExport"]>(() => api.POST("/timesheets/exports", { body }));
export type WeekQuery = {
  team?: boolean;
  status?: TimesheetStatus;
  cursor?: string;
};
export const listWeeks = async (api: ApiClient, q: WeekQuery = {}) =>
  page<TimesheetSummary>(
    await call(() =>
      api.GET("/timesheets", { params: { query: { limit: 25, ...q } } }),
    ),
  );
/** UX-C-019 (D-79): the last 6 weeks' approved hours and the median turnaround of the reviewer's weeks. */
export type TimesheetReviewSummary = Schemas["TimesheetReviewSummary"];
export const getReviewSummary = (api: ApiClient) =>
  call<TimesheetReviewSummary>(() => api.GET("/timesheets/review-summary", { params: { query: { team: true } } }));
export const getWeek = (api: ApiClient, weekId: string) =>
  call<TimesheetWeek>(() =>
    api.GET("/timesheets/{weekId}", { params: { path: { weekId } } }),
  );
/** The approver reopens an approved week, with a reason (IMP-160). */
export const reopenWeek = (api: ApiClient, weekId: string, reason: string) =>
  call<TimesheetWeek>(() =>
    api.POST("/timesheets/weeks/{weekId}/reopen", {
      params: { path: { weekId } },
      body: { reason },
    }),
  );
export const getTimesheetSettings = (api: ApiClient) =>
  call<TimesheetSettings>(() => api.GET("/timesheet-settings"));
/** from: Z-52b (KL-121), a later day the change applies from; "" applies it now. */
export const saveTimesheetSettings = (
  api: ApiClient,
  body: TimesheetSettingsPut,
  etag: string,
  from = "",
) =>
  call<TimesheetSettings>(() =>
    api.PUT("/timesheet-settings", {
      params: { header: { "If-Match": etag, ...(from ? { "Effective-From": from } : {}) } },
      body,
    }),
  );

/** "Mon 7 Dec, 12:00": a deadline in the company's time zone. */
export function deadlineText(iso: string, timeZone: string): string {
  const t = new Date(iso);
  const part = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { timeZone, ...o }).format(t);
  return `${part({ weekday: "short" })} ${part({ day: "numeric", month: "short" })}, ${part({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
}

/** The days whose actual hours pass the week's note threshold with no note on any entry. */
export function daysNeedingNote(w: TimesheetWeek): string[] {
  const days = new Map<string, { h: number; noted: boolean }>();
  for (const e of w.entries) {
    const d = days.get(e.workDate) ?? { h: 0, noted: false };
    d.h += e.actualHours;
    d.noted ||= !!e.note?.trim();
    days.set(e.workDate, d);
  }
  return [...days]
    .filter(([, d]) => d.h > w.rules.noteAboveHours && !d.noted)
    .map(([d]) => d)
    .sort();
}

/** The weekdays as ISO numbers (1 Monday to 7 Sunday). */
export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
].map((label, i) => ({ value: String(i + 1), label }));

/** The settings form as typed: numbers stay text until checked. */
export type SettingsDraft = {
  deadlineWeekday: string;
  deadlineTime: string;
  weekReminderEnabled: boolean;
  weekReminderWeekday: string;
  weekReminderTime: string;
  dueReminderEnabled: boolean;
  dueReminderWeekday: string;
  dueReminderTime: string;
  noteAboveHours: string;
  reopenEnabled: boolean;
  donePercentEnabled: boolean;
};

const CLOCK = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** The settings' problems by field, as the API checks them (it checks again). */
export function settingsErrors(d: SettingsDraft): Record<string, string> {
  const e: Record<string, string> = {};
  for (const k of ["deadlineTime", "weekReminderTime", "dueReminderTime"] as const)
    if (!CLOCK.test(d[k].trim()))
      e[k] = "Give a time as HH:MM, from 00:00 to 23:59.";
  const n = Number(d.noteAboveHours);
  if (
    d.noteAboveHours.trim() === "" ||
    !Number.isFinite(n) ||
    n < 1 ||
    n > 12 ||
    !Number.isInteger(n * 4)
  )
    e.noteAboveHours = "Give 1 to 12 hours in quarter hours (12 means never).";
  const dw = Number(d.deadlineWeekday);
  const uw = Number(d.dueReminderWeekday);
  // HH:MM compares in time order.
  if (
    d.dueReminderEnabled &&
    !e.dueReminderTime &&
    !e.deadlineTime &&
    (uw > dw || (uw === dw && d.dueReminderTime.trim() >= d.deadlineTime.trim()))
  )
    e.dueReminderTime = "Send this reminder before the deadline.";
  return e;
}

/** The Monday of the week holding d (YYYY-MM-DD). */
export function mondayOf(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

/** The YYYY-MM-DD date `days` after d. */
export function addDays(d: string, days: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

/** The seven days of the week starting ws. */
export const weekDays = (ws: string) =>
  Array.from({ length: 7 }, (_, i) => addDays(ws, i));

const fmt = (d: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(
    new Date(`${d}T00:00:00Z`),
  );

/** "Mon 30 Nov". */
export const dayLabel = (d: string) =>
  `${fmt(d, { weekday: "short" })} ${fmt(d, { day: "numeric", month: "short" })}`;
/** "Mon". */
export const weekdayShort = (d: string) => fmt(d, { weekday: "short" });
/** "30 Nov – 6 Dec 2026", or "2 – 8 Nov 2026" within one month. */
export function weekLabel(ws: string): string {
  const end = addDays(ws, 6);
  const year = end.slice(0, 4);
  if (ws.slice(0, 7) === end.slice(0, 7))
    return `${Number(ws.slice(8))} – ${fmt(end, { day: "numeric", month: "short" })} ${year}`;
  return `${fmt(ws, { day: "numeric", month: "short" })} – ${fmt(end, { day: "numeric", month: "short" })} ${year}`;
}

/** "3.5 h"; "8 h". */
export function hrs(h: number): string {
  return `${Number.isInteger(h) ? h : Number(h.toFixed(2))} h`;
}

/** A number of hours without the unit, never rounded: "8.0", "4.5", "4.25" (the design's day tiles). */
export function hoursShort(h: number): string {
  return Number.isInteger(h) ? h.toFixed(1) : String(Number(h.toFixed(2)));
}

/** The sum of the entries' actual or estimated hours. */
export const sumHours = (
  xs: readonly TimesheetEntry[],
  k: "actualHours" | "estimatedHours",
) => xs.reduce((n, e) => n + e[k], 0);

/** Saturday or Sunday. */
export const isWeekend = (d: string) => {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  return w === 0 || w === 6;
};

/** Hours in quarter hours, 0 to 24. */
export const isQuarter = (h: number) =>
  Number.isFinite(h) &&
  h >= 0 &&
  h <= 24 &&
  Math.abs(h * 4 - Math.round(h * 4)) < 1e-9;

export const STATUS_WORDS: Record<TimesheetStatus, string> = {
  draft: "Draft",
  submitted: "Awaiting approval",
  approved: "Approved",
  rejected: "Returned",
};

export type EntryField =
  | "workDate"
  | "projectId"
  | "jiraRef"
  | "title"
  | "estimatedHours"
  | "actualHours"
  | "note"
  | "donePercent";

/** What a refused entry means, placed on its field when it has one. */
export function entryProblem(
  r: Fail,
  limit: number,
): { field?: EntryField; message: string } | null {
  if (r.kind === "conflict") {
    if (r.code === "week_locked")
      return {
        message:
          "This week is waiting for approval or approved, so it can't change.",
      };
    if (r.code === "no_employee_record")
      return {
        message:
          "Your account is not linked to an employee record. Ask HR to link it.",
      };
    return null;
  }
  if (r.kind === "invalid") {
    const f = r.fields;
    if (f.actualHours === "over_daily_limit")
      return {
        field: "actualHours",
        message: `A day holds at most ${limit} hours.`,
      };
    if (f.projectId === "not_assigned")
      return {
        field: "projectId",
        message: "You aren't assigned to this project on that day.",
      };
    if (f.jiraRef)
      return {
        field: "jiraRef",
        message: "Write the Jira reference like KRT-1051.",
      };
    if (f.title)
      return {
        field: "title",
        message: "Give a title of up to 120 characters.",
      };
    if (f.workDate)
      return { field: "workDate", message: "Choose a day in this week." };
    if (f.estimatedHours)
      return {
        field: "estimatedHours",
        message: "Use hours from 0 to 24 in quarter hours (0.25).",
      };
    if (f.actualHours)
      return {
        field: "actualHours",
        message: "Use hours from 0 to 24 in quarter hours (0.25).",
      };
    if (f.note)
      return { field: "note", message: "Keep the note to 500 characters." };
    if (f.donePercent === "done_percent_off")
      return {
        field: "donePercent",
        message: "Done % is not used for this week.",
      };
    if (f.donePercent)
      return { field: "donePercent", message: "Give a Done % from 0 to 100." };
  }
  return null;
}
