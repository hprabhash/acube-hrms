// Figures for the profile hero, the Overview panels and the directory cards (UX-B-014, UX-B-019;
// Profile.dc.html L1116-1131, Employees.dc.html L2226). Arithmetic over what the API returns: no
// HR rule is decided here, and nothing is shown that the API did not give.

const parts = (d: string) => d.split("-").map(Number) as [number, number, number];

/** Whole calendar months from a joining date to a day (both YYYY-MM-DD); null before it, or without one. */
export function tenure(from: string | null | undefined, to: string): number | null {
  if (!from || from > to) return null;
  const [fy, fm, fd] = parts(from);
  const [ty, tm, td] = parts(to);
  return (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0);
}

/**
 * The joining date the directory gives with a person, where it gives one: the API sends it only to
 * a caller who may read that person's record. Read without leaning on the field's type, so the
 * screens work with an API that leaves it out altogether.
 */
export function joinedOn(x: object | null | undefined): string | undefined {
  const d = (x as { joiningDate?: unknown } | null | undefined)?.joiningDate;
  return typeof d === "string" && d ? d : undefined;
}

/** The design's short tenure (Employees.dc.html L2226): "11 mo" under a year, then "5y 4m". */
export function tenureWords(months: number): string {
  return months < 12 ? `${months} mo` : `${Math.floor(months / 12)}y ${months % 12}m`;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "14 March" for a YYYY-MM-DD date: the day and month, without the year. */
export function dayAndMonth(d: string): string {
  const [, m, day] = parts(d);
  return `${day} ${MONTH_NAMES[m - 1]}`;
}

/** The next anniversary of the joining date on or after a day, and the years it completes. */
export function anniversary(joined: string | null | undefined, today: string): { day: string; years: number; year: number } | null {
  if (!joined || joined > today) return null;
  const year = Number(today.slice(0, 4)) + (today.slice(5) > joined.slice(5) ? 1 : 0);
  return { day: dayAndMonth(joined), years: year - Number(joined.slice(0, 4)), year };
}

type MonthDay = { kind: string; workedMinutes: number; workFromHome?: boolean };

/**
 * The month's days by what the attendance record says they were: worked (not from home), worked
 * from home, on approved leave and holidays, with the minutes worked. Days off, days without a
 * record and days to come are not counted.
 */
export function monthSummary(days: readonly MonthDay[]): { worked: number; workFromHome: number; leave: number; holiday: number; minutes: number } {
  const s = { worked: 0, workFromHome: 0, leave: 0, holiday: 0, minutes: 0 };
  for (const d of days) {
    s.minutes += d.workedMinutes;
    if (d.kind === "worked") s[d.workFromHome ? "workFromHome" : "worked"] += 1;
    else if (d.kind === "leave") s.leave += 1;
    else if (d.kind === "holiday") s.holiday += 1;
  }
  return s;
}

type TeamRow = { id: string; displayName: string; status: string; position: { designation: { name: string } } | null };
export type TeamMember = { id: string; name: string; title: string | null; manager: boolean };

/**
 * The Team panel's list (Profile.dc.html L1127): the reporting manager first, then the others in
 * the person's department as the directory returned them. The person and those who have left are
 * not listed.
 */
export function teamOf(rows: readonly TeamRow[], selfId: string, manager: { id: string; displayName: string } | null | undefined): TeamMember[] {
  const others = rows.filter((r) => r.id !== selfId && r.status !== "exited");
  const list: TeamMember[] = [];
  if (manager && manager.id !== selfId) {
    const row = others.find((r) => r.id === manager.id);
    list.push({ id: manager.id, name: manager.displayName, title: row?.position?.designation.name ?? null, manager: true });
  }
  for (const r of others) {
    if (r.id === manager?.id) continue;
    list.push({ id: r.id, name: r.displayName, title: r.position?.designation.name ?? null, manager: false });
  }
  return list;
}

/**
 * The month's "Avg week" (Profile.dc.html L1121, "40.3h"): the hours worked in the month so far
 * (through today, or the whole month once it has passed) per 7 of its days, to one decimal. A dash
 * without any hours. `month` (YYYY-MM) defaults to the first day's month.
 */
export function avgWeekHours(days: readonly { date: string; workedMinutes: number }[], today: string, month = days[0]?.date.slice(0, 7)): string {
  if (!month) return "—";
  const [y, m] = month.split("-").map(Number) as [number, number];
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const through = today.slice(0, 7) === month ? Number(today.slice(8, 10)) : today.slice(0, 7) > month ? length : 0;
  const minutes = days.filter((d) => d.date.slice(0, 7) === month && Number(d.date.slice(8, 10)) <= through).reduce((n, d) => n + d.workedMinutes, 0);
  if (through === 0 || minutes <= 0) return "—";
  return `${((minutes * 7) / through / 60).toFixed(1)}h`;
}

export type ComingItem = { key: string; kind: "holiday" | "optional" | "tentative" | "leave"; date: string; endDate: string; title: string };
type ComingHoliday = { id: string; date: string; name: string; optional: boolean; tentative?: boolean };
type ComingLeave = { id: string; startDate: string; endDate: string; status: string; leaveType: { name: string } };

/**
 * Coming up (Profile.dc.html L1128): the published holidays from today and the person's approved
 * leave not yet over, by date, the first `max`; on one day a holiday comes first. Pending, rejected
 * or cancelled leave is not listed. The panel words each item.
 */
export function comingUp(today: string, holidays: readonly ComingHoliday[], leave: readonly ComingLeave[], max: number): ComingItem[] {
  const items: ComingItem[] = [
    ...holidays
      .filter((h) => h.date >= today)
      .map((h): ComingItem => ({ key: `h-${h.id}`, kind: h.tentative ? "tentative" : h.optional ? "optional" : "holiday", date: h.date, endDate: h.date, title: h.name })),
    ...leave
      .filter((l) => l.status === "approved" && l.endDate >= today)
      .map((l): ComingItem => ({ key: `l-${l.id}`, kind: "leave", date: l.startDate, endDate: l.endDate, title: l.leaveType.name })),
  ];
  return items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === "leave" ? 1 : -1)).slice(0, max);
}
