// Team leave (IMP-073): a manager's direct reports who are away today and who will be away in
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

/** The period shown: today and the next 59 days. */
export const teamWindow = (today: string) => ({ from: today, to: shift(today, 59) });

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
