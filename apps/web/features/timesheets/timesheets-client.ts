// Browser calls for timesheets (S12; TIME). Every answer goes through the shared result
// mapping (lib/api-result.ts). Weeks run Monday to Sunday; hours are quarter hours.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Fail, type Result } from "@/lib/api-result";
import type { Page } from "@/features/leave/leave-client";

export type TimesheetWeek = Schemas["TimesheetWeek"];
export type TimesheetEntry = Schemas["TimesheetEntry"];
export type TimesheetEntryWrite = Schemas["TimesheetEntryWrite"];
export type TimesheetSummary = Schemas["TimesheetWeekSummary"];
export type TimesheetProject = Schemas["TimesheetProject"];
export type TimesheetStatus = Schemas["TimesheetStatus"];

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
export const getWeek = (api: ApiClient, weekId: string) =>
  call<TimesheetWeek>(() =>
    api.GET("/timesheets/{weekId}", { params: { path: { weekId } } }),
  );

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
  | "actualHours";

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
  }
  return null;
}
