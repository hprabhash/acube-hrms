// Team leave (IMP-073; the week strip KL-99): a manager's direct reports who are away today and who will be away in
// the coming weeks. Only approved leave counts as away; a pending request is listed as asked
// for, with its status. Rejected and cancelled requests are left out.

type Req = {
  id: string;
  startDate: string;
  endDate: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  employee: { displayName: string };
};

const DAY = 86_400_000;
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** The strip's week (KL-99, the design's "Who's away this week"): Monday to Friday of today's
 * week, or of the coming week on a Saturday or Sunday. */
export function teamWeek(today: string): { next: boolean; days: string[] } {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 Sunday … 6 Saturday
  const next = dow === 0 || dow === 6;
  const monday = shift(today, next ? (dow === 6 ? 2 : 1) : 1 - dow);
  return { next, days: [0, 1, 2, 3, 4].map((n) => shift(monday, n)) };
}

/** The period loaded: from this week's Monday (or today, when later) to 59 days after today. */
export const teamWindow = (today: string) => {
  const monday = teamWeek(today).days[0]!;
  return { from: monday < today ? monday : today, to: shift(today, 59) };
};

/** Who has approved time covering the day, once each, by name. */
export function awayOn<T extends Req>(rows: readonly T[], day: string): string[] {
  const names = rows.filter((r) => r.status === "approved" && r.startDate <= day && r.endDate >= day).map((r) => r.employee.displayName);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

/** Approved leave covering today; then everything else still open in the window, soonest first. */
export function groupTeamLeave<T extends Req>(rows: readonly T[], today: string): { today: T[]; upcoming: T[] } {
  const open = rows.filter((r) => (r.status === "approved" || r.status === "pending") && r.endDate >= today);
  const away = (r: T) => r.status === "approved" && r.startDate <= today;
  const byStart = (a: T, b: T) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate) || a.employee.displayName.localeCompare(b.employee.displayName);
  return {
    today: open.filter(away).sort(byStart),
    upcoming: open.filter((r) => !away(r)).sort(byStart),
  };
}
