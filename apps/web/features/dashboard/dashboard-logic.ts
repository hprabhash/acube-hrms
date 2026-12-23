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
    .filter((h) => h.date >= today && (!h.optional || h.choice === "approved")) // Z-35b: an optional day is a holiday only once chosen and approved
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

const SHORT_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export type WeekBar = {
  date: string;
  day: string;
  hours: number;
  /** The bar's height as a share of the longest day: a display scale, not a target. */
  share: number;
  isToday: boolean;
  future: boolean;
};

/** "This week" on the design's dashboard (Main.dc.html): actual hours per day, Monday to Sunday. */
export function weekBars(
  entries: readonly { workDate: string; actualHours: number | string }[],
  weekStart: string,
  today: string,
): WeekBar[] {
  const start = Date.parse(`${weekStart}T00:00:00Z`);
  const days = SHORT_DAYS.map((day, i) => {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    const hours = entries.filter((e) => e.workDate === date).reduce((s, e) => s + Number(e.actualHours), 0);
    return { date, day, hours, isToday: date === today, future: date > today };
  });
  const longest = Math.max(0, ...days.map((d) => d.hours));
  return days.map((d) => ({ ...d, share: longest > 0 ? d.hours / longest : 0 }));
}

/** A week's actual hours by project, largest first; projects with no hours are left out. */
export function hoursByProject(
  entries: readonly { project: { id: string; name: string }; client: { name: string }; actualHours: number | string }[],
): { id: string; label: string; hours: number }[] {
  const by = new Map<string, { id: string; label: string; hours: number }>();
  for (const e of entries) {
    const row = by.get(e.project.id) ?? { id: e.project.id, label: `${e.client.name} · ${e.project.name}`, hours: 0 };
    row.hours += Number(e.actualHours);
    by.set(e.project.id, row);
  }
  return [...by.values()].filter((r) => r.hours > 0).sort((a, b) => b.hours - a.hours);
}

/** Minutes worked from a day's punches: each check-in to its check-out, and an open
 * check-in up to now. A check-out with no check-in before it adds nothing. */
export function workedMinutes(punches: readonly { direction: "in" | "out"; punchedAt: string }[], now: Date): number {
  let total = 0;
  let since: number | null = null;
  for (const p of punches) {
    const at = Date.parse(p.punchedAt);
    if (p.direction === "in") since = since ?? at;
    else if (since != null) {
      total += at - since;
      since = null;
    }
  }
  if (since != null) total += Math.max(0, now.getTime() - since);
  return Math.floor(total / 60_000);
}

/** "4h 24m". */
export function duration(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

// ---- Z-51c (IMP-348; KL-97; Main.dc.html `.datt`): the day's shift on the Today card ----

const hhmm = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const pad = (n: number) => String(n).padStart(2, "0");
const timeOf = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;

/** Minutes since midnight of an instant in the company's time zone. */
export function minutesInZone(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const n = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
  return n("hour") * 60 + n("minute");
}

export type ShiftLine = { ticks: { label: string; at: number }[]; shift: { left: number; width: number }; work: { left: number; width: number }[]; now: number | null; label: string };
export type ShiftView = { shiftMinutes: number; shiftWords: string; percent: number; ends: string; line: ShiftLine | null };

/** The ring's share of the shift worked (whole per cent, at most 100), "Shift ends", and the day's
 * timeline: the shift and the worked spans on an hour-aligned axis with a tick every 3 hours. A
 * shift crossing midnight has no timeline. The shift's length is start to end, breaks included,
 * as the design's "of 9h shift". */
export function shiftView(
  shift: { startTime: string; endTime: string },
  punches: readonly { direction: "in" | "out"; punchedAt: string }[],
  now: Date,
  timeZone: string,
  checkedIn: boolean,
): ShiftView {
  const start = hhmm(shift.startTime);
  let end = hhmm(shift.endTime);
  const crosses = end <= start;
  const shiftMinutes = crosses ? end + 1440 - start : end - start;
  const worked = workedMinutes(punches, now);
  const percent = Math.min(100, Math.round((worked / shiftMinutes) * 100));
  const nowM = minutesInZone(now, timeZone);
  const left = crosses ? null : end - nowM;
  const ends = left != null && left > 0 ? `${shift.endTime} · ${duration(left)} left` : left == null ? shift.endTime : `${shift.endTime} · ended`;
  const shiftWords = shiftMinutes % 60 === 0 ? `${shiftMinutes / 60}h` : duration(shiftMinutes);
  if (crosses) return { shiftMinutes, shiftWords, percent, ends, line: null };
  // Worked spans, in minutes of the day; an open span runs to now.
  const spans: [number, number][] = [];
  let since: number | null = null;
  for (const p of punches) {
    const m = minutesInZone(new Date(p.punchedAt), timeZone);
    if (p.direction === "in") since = since ?? m;
    else if (since != null) {
      spans.push([since, m]);
      since = null;
    }
  }
  const open = since != null && checkedIn;
  if (open) spans.push([since!, nowM]);
  const points = [start, end, ...spans.flat()];
  const from = Math.floor(Math.min(...points) / 60) * 60;
  const to = Math.max(from + 180, Math.ceil(Math.max(...points) / 60) * 60);
  const pct = (m: number) => Math.round(((m - from) / (to - from)) * 1000) / 10;
  // Each tick is placed at its own time, the axis's end included when it falls on one.
  const ticks: { label: string; at: number }[] = [];
  for (let m = from; m <= to; m += 180) ticks.push({ label: timeOf(m), at: pct(m) });
  const first = spans[0]?.[0];
  const last = spans.at(-1)?.[1];
  const label =
    `Shift ${shift.startTime} to ${shift.endTime}.` + (first != null ? ` Worked from ${timeOf(first)} to ${open ? "now" : timeOf(last!)}.` : " Not worked yet.");
  end = Math.max(end, start);
  return {
    shiftMinutes,
    shiftWords,
    percent,
    ends,
    line: {
      ticks,
      shift: { left: pct(start), width: pct(end) - pct(start) },
      work: spans.map(([a, b]) => ({ left: pct(a), width: Math.max(0.5, pct(b) - pct(a)) })),
      now: open ? pct(nowM) : null,
      label,
    },
  };
}
