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
export const exportSaved = (api: ApiClient, id: string) =>
  call<Schemas["SavedReportExport"]>(() =>
    api.POST("/reports/saved/{savedReportId}/export", { params: saved(id) }),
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
  const day = ordinal(s.dayOfMonth ?? 1);
  return s.cadence === "monthly"
    ? `Monthly on the ${day} at ${s.sendTime}`
    : `Quarterly on the ${day} of Jan, Apr, Jul and Oct at ${s.sendTime}`;
}

/** Decodes the export's base64 content to the CSV text (its byte order mark kept). */
export function decodeExport(content: string): Uint8Array {
  const bin = atob(content);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Starts a download of the exported file. */
export function downloadBytes(name: string, bytes: Uint8Array, type: string) {
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], { type: `${type};charset=utf-8` }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
