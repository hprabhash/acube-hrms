// Dashboard logic (01-01). Pure functions over what the existing endpoints return; the
// dashboard decides no business rule (IMP-071).
import type { Schemas } from "@acube/api-client";

type Holiday = Schemas["Holiday"];
type LeaveBalance = Schemas["LeaveBalance"];

/** The greeting for the hour of day in the company's time zone. */
export function greeting(now: Date, timeZone: string): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone,
    }).format(now),
  );
  if (hour >= 4 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  if (hour >= 17) return "Good evening";
  return "Good morning";
}

/** Whole calendar days from one business date (YYYY-MM-DD) to another. */
export function daysUntil(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );
}

/** Holidays on or after today, from this year's and next year's lists, earliest first. */
export function upcomingHolidays(
  today: string,
  thisYear: readonly Holiday[],
  nextYear: readonly Holiday[],
  max: number,
): Holiday[] {
  return [...thisYear, ...nextYear]
    .filter((h) => h.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, max);
}

/** Days available across the leave types that have an allowance, and a short split. */
export function leaveSummary(balances: readonly LeaveBalance[]): {
  total: number;
  parts: string[];
} {
  const counted = balances.filter((b) => b.available != null);
  const total = counted.reduce((sum, b) => sum + Number(b.available), 0);
  return {
    total,
    parts: counted.map(
      (b) =>
        `${b.leaveType.name.replace(/ leave$/i, "")} ${Number(b.available)}`,
    ),
  };
}

export type RecentItem = {
  id: string;
  kind: "leave" | "timesheet";
  title: string;
  detail?: string;
  status: string;
  at: string;
  href?: string;
};

/** Leave requests and timesheet weeks together, newest first. */
export function recentRequests(
  leave: readonly RecentItem[],
  weeks: readonly RecentItem[],
  max: number,
): RecentItem[] {
  // Instants, not strings: offsets and fractions differ between sources (CL-DASH-1 #8).
  return [...leave, ...weeks]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, max);
}

/** A path inside this site, or null: a notification's link never leaves the site, even when
 * it starts with two slashes or a backslash (CL-DASH-1 #4). */
export function safePath(path: string | null | undefined): string | null {
  return path && /^\/(?![/\\])/.test(path) ? path : null;
}

/** A day count with its unit: "1 day", "2.5 days". */
export function dayCount(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}
