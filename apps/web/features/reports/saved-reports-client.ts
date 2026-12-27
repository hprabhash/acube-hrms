// Browser calls for saved reports (IMP-181; RPT-002, owner decision 2026-12-16 item 23). A saved
// report keeps a report's period and filters, never its figures: opening it runs the report again
// under the viewer's own permissions. Exports of a saved report are built and audited by the API.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type SavedReport = Schemas["SavedReport"];
export type SavedReports = Schemas["SavedReports"];
export type SavedReportInput = Schemas["SavedReportInput"];
export type SavedReportUpdate = Schemas["SavedReportUpdate"];
export type SavedReportRun = Schemas["SavedReportRun"];
export type SavedReportPeriod = Schemas["SavedReportPeriod"];
export type ReportScheduleInput = Schemas["ReportScheduleInput"];
export type ReportCadence = Schemas["ReportCadence"];

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const saved = (savedReportId: string) => ({ path: { savedReportId } });

export const listSaved = (api: ApiClient) =>
  call<SavedReports>(() => api.GET("/reports/saved"));
export const getSaved = (api: ApiClient, id: string) =>
  call<SavedReport>(() =>
    api.GET("/reports/saved/{savedReportId}", { params: saved(id) }),
  );
export const createSaved = (api: ApiClient, body: SavedReportInput) =>
  call<SavedReport>(() =>
    api.POST("/reports/saved", { params: { header: key() }, body }),
  );
export const updateSaved = (
  api: ApiClient,
  id: string,
  version: string,
  body: SavedReportUpdate,
) =>
  call<SavedReport>(() =>
    api.PUT("/reports/saved/{savedReportId}", {
      params: { ...saved(id), header: { "If-Match": version } },
      body,
    }),
  );
export const deleteSaved = (api: ApiClient, id: string) =>
  call<null>(() =>
    api.DELETE("/reports/saved/{savedReportId}", { params: saved(id) }),
  );
export const runSaved = (api: ApiClient, id: string) =>
  call<SavedReportRun>(() =>
    api.GET("/reports/saved/{savedReportId}/run", { params: saved(id) }),
  );
/** Z-40d1 (D-24 (7)): as CSV, Excel or PDF; CSV sends no format. */
export const exportSaved = (api: ApiClient, id: string, format: Schemas["ReportFileFormat"] = "csv") =>
  call<Schemas["SavedReportExport"]>(() =>
    api.POST("/reports/saved/{savedReportId}/export", {
      params: format === "csv" ? saved(id) : { ...saved(id), query: { format } },
    }),
  );
export const savedAudience = (api: ApiClient, id: string) =>
  call<Schemas["SavedReportAudience"]>(() =>
    api.GET("/reports/saved/{savedReportId}/audience", { params: saved(id) }),
  );
export const setSchedule = (
  api: ApiClient,
  id: string,
  body: ReportScheduleInput,
) =>
  call<SavedReport>(() =>
    api.PUT("/reports/saved/{savedReportId}/schedule", {
      params: saved(id),
      body,
    }),
  );
export const removeSchedule = (api: ApiClient, id: string) =>
  call<null>(() =>
    api.DELETE("/reports/saved/{savedReportId}/schedule", {
      params: saved(id),
    }),
  );

export const PERIODS: { value: SavedReportPeriod; label: string }[] = [
  { value: "fixed_dates", label: "The dates chosen" },
  { value: "this_month", label: "This month so far" },
  { value: "last_month", label: "Last month" },
  { value: "this_quarter", label: "This quarter so far" },
  { value: "last_quarter", label: "Last quarter" },
  { value: "this_financial_year", label: "This financial year so far" },
  { value: "last_financial_year", label: "Last financial year" },
];

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const shortDate = (d: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${d}T00:00:00Z`));

/** A saved report's period in words: a rolling period by name, fixed dates as dates. */
export function periodLabel(
  s: Pick<SavedReport, "period" | "from" | "to" | "reportKey">,
): string {
  if (s.period === "fixed_dates" && s.from && s.to) {
    if (s.reportKey === "headcount" || s.from === s.to)
      return shortDate(s.to);
    return `${shortDate(s.from)} to ${shortDate(s.to)}`;
  }
  return PERIODS.find((p) => p.value === s.period)?.label ?? s.period;
}

/** "1st", "2nd", "3rd", "4th" … for days 1 to 28. */
export function ordinal(n: number): string {
  const s =
    n % 10 === 1 && n !== 11
      ? "st"
      : n % 10 === 2 && n !== 12
        ? "nd"
        : n % 10 === 3 && n !== 13
          ? "rd"
          : "th";
  return `${n}${s}`;
}

/** A schedule in words: "Every Monday at 09:00", "Monthly on the 1st at 08:30". */
export function scheduleLabel(
  s: Pick<
    NonNullable<SavedReport["schedule"]>,
    "cadence" | "weekday" | "dayOfMonth" | "sendTime"
  >,
): string {
  if (s.cadence === "weekly")
    return `Every ${WEEKDAYS[(s.weekday ?? 1) - 1]} at ${s.sendTime}`;
  // D-42 (Z-92a): day 31 is the last day of the month, or of the quarter.
  if ((s.dayOfMonth ?? 1) >= 31)
    return s.cadence === "monthly"
      ? `Monthly on the last day at ${s.sendTime}`
      : `Quarterly on the last day of Mar, Jun, Sep and Dec at ${s.sendTime}`;
  const day = ordinal(s.dayOfMonth ?? 1);
  return s.cadence === "monthly"
    ? `Monthly on the ${day} at ${s.sendTime}`
    : `Quarterly on the ${day} of Jan, Apr, Jul and Oct at ${s.sendTime}`;
}

/** The schedule's day choices (D-42): the 1st to the 28th, and the last day (31). */
export function dayOptions(): { value: string; label: string }[] {
  return [...Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `The ${ordinal(i + 1)}` })), { value: "31", label: "The last day" }];
}

// UX-E-415 (D-79): the viewer's own starred reports, listed first in the report library.
export type ReportKey = Schemas["SavedReportKey"];
export const listFavourites = (api: ApiClient) =>
  call<Schemas["ReportFavourites"]>(() => api.GET("/reports/favourites"));
export const setFavourite = (api: ApiClient, reportKey: ReportKey, on: boolean) =>
  call<void>(() =>
    on
      ? api.PUT("/reports/favourites/{reportKey}", { params: { path: { reportKey } } })
      : api.DELETE("/reports/favourites/{reportKey}", { params: { path: { reportKey } } }),
  );
