// The project manager dashboard's arithmetic and wording (IMP-132; PMDashboard.dc.html). The
// figures come from GET /pm/dashboard; this only formats them and words the flags with the
// company's settings (provisional defaults until saved, IMP-131).
import type { Schemas } from "@acube/api-client";

export type PmDashboardData = Schemas["PmDashboard"];
export type PmFlag = Schemas["PmFlag"];
export type PmApproval = Schemas["PmApproval"];
type Settings = Pick<Schemas["ProjectSettings"], "underUtilisationPercent" | "overUtilisationPercent" | "approvalWaitDays">;

const DAY = 86_400_000;
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(utc(d)));
const one = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

/** "23 – 29 Nov", "30 Nov – 6 Dec", or with years when the week spans two. */
export function weekRange(start: string, end: string): string {
  if (start.slice(0, 4) !== end.slice(0, 4)) return `${fmt(start, { day: "numeric", month: "short", year: "numeric" })} – ${fmt(end, { day: "numeric", month: "short", year: "numeric" })}`;
  if (start.slice(5, 7) !== end.slice(5, 7)) return `${fmt(start, { day: "numeric", month: "short" })} – ${fmt(end, { day: "numeric", month: "short" })}`;
  return `${fmt(start, { day: "numeric" })} – ${fmt(end, { day: "numeric", month: "short" })}`;
}

export const dayMonth = (d: string) => fmt(d, { day: "numeric", month: "short" });
export const longDate = (d: string) => fmt(d, { day: "numeric", month: "short", year: "numeric" });
export const fullDate = (d: string) => fmt(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const monthName = (d: string) => fmt(d, { month: "long" });
export const monthShort = (d: string) => fmt(d, { month: "short" });

const mondayOf = (d: string) => iso(utc(d) - ((new Date(utc(d)).getUTCDay() + 6) % 7) * DAY);

/** The ISO week of a date, as 2026-W48. */
export function isoWeekOf(d: string): string {
  const thursday = utc(mondayOf(d)) + 3 * DAY;
  const year = new Date(thursday).getUTCFullYear();
  const week = Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * DAY)) + 1;
  return `${year}-W${String(week).padStart(2, "0")}`;
}

function mondayOfIsoWeek(w: string): string {
  const [y, n] = w.split("-W").map(Number) as [number, number];
  const jan4 = Date.UTC(y, 0, 4);
  return iso(jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * DAY + (n - 1) * 7 * DAY);
}

export const shiftWeek = (w: string, n: number) => isoWeekOf(iso(utc(mondayOfIsoWeek(w)) + n * 7 * DAY));

/** Hours to one decimal, as the design shows them ("41.5", "40", "1,128.3"). */
export const hoursText = (h: string | number) => one.format(Number(h));

/** The utilisation bar's width: full at 120%, so 100% sits at the marker (83.3%). */
export const barWidth = (pct: number | null) => (pct === null ? 0 : Math.min(100, pct / 1.2));

type Wording = { tone: "warning" | "info"; title: string; sub: string };

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

const ORDINAL = ["", "", "Second", "Third"];
/** D-61 (a): "Second week in a row · " for a person flag held more weeks; the API counts up to 4. */
const inARow = (n: number | null) => (n == null || n < 2 ? "" : n >= 4 ? "4 weeks or more in a row · " : `${ORDINAL[n]} week in a row · `);

/** A flag's words. A budget flag also takes its project's end date and hours left; a waiting
 * approval, the kind of request (D-61 (b)). */
export function flagText(
  f: Omit<PmFlag, "kind"> & { kind: PmFlag["kind"] },
  s: Settings,
  week: string,
  project?: { endDate: string | null; left: string | null },
  request: PmApproval["kind"] = "timesheet_week",
): Wording {
  const run = inARow(f.weeksInARow);
  switch (f.kind) {
    case "missing_timesheet":
      return { tone: "warning", title: `${f.name} has not submitted a timesheet`, sub: `${run}For ${week}, which has ended` };
    case "over_utilised":
      return { tone: "warning", title: `${f.name} logged ${f.percent}% of available hours`, sub: `${run}Above the ${s.overUtilisationPercent}% band` };
    case "under_utilised":
      return { tone: "info", title: `${f.name} logged ${f.percent}% of available hours`, sub: `${run}Below the ${s.underUtilisationPercent}% band` };
    case "budget": {
      const ends = project?.endDate ? `Project ends ${longDate(project.endDate)}` : "No end date";
      const left = project?.left == null ? "" : Number(project.left) >= 0 ? ` · ${hoursText(project.left)} h left` : ` · ${hoursText(-Number(project.left))} h over`;
      return { tone: "warning", title: `${f.name} is at ${f.percent}% of budgeted hours`, sub: ends + left };
    }
    case "approval_waiting":
      return {
        tone: "warning",
        title: `${f.name}'s ${request === "work_from_home" ? "work-from-home request" : "timesheet"} has waited ${days(f.days ?? 0)}`,
        sub: `Longer than ${days(s.approvalWaitDays)}`,
      };
  }
}

/** A queued request's type, period and amount (D-61 (b); the design's queue rows): "—" where the
 * caller may not read the week or the request. */
export function queueRow(q: PmApproval): { type: string; period: string; amount: string } {
  if (q.kind === "work_from_home") {
    const period = !q.startDate || !q.endDate ? "—" : q.startDate === q.endDate ? fmt(q.startDate, { weekday: "short", day: "numeric", month: "short" }) : weekRange(q.startDate, q.endDate);
    return { type: "Work from home", period, amount: q.days == null ? "—" : days(q.days) };
  }
  return { type: "Timesheet", period: q.weekStart ? weekRange(q.weekStart, iso(utc(q.weekStart) + 6 * DAY)) : "—", amount: q.hours === null ? "—" : `${hoursText(q.hours)} h` };
}

export type TrendBar = { week: string; submitted: number; approved: number; pending: number; sPx: number; aPx: number; gap: string };

/** The trend's bars on a 130px track, scaled to the busiest week. */
export function trendBars(trend: readonly { weekStart: string; submittedHours: string; approvedHours: string; pendingHours: string }[]): TrendBar[] {
  const max = Math.max(0, ...trend.map((t) => Number(t.submittedHours)));
  const px = (h: number) => (max > 0 ? Math.round((h / max) * 130) : 0);
  return trend.map((t) => {
    const submitted = Number(t.submittedHours);
    const approved = Number(t.approvedHours);
    const pending = Number(t.pendingHours);
    return { week: dayMonth(t.weekStart), submitted, approved, pending, sPx: px(submitted), aPx: px(approved), gap: `${hoursText(pending)} h` };
  });
}

/** The header's line: who is on which projects (named when three or fewer). */
export function subtitle(teamSize: number, projects: readonly { client: { name: string }; name: string }[]): string {
  if (projects.length === 0) return "You have no open projects";
  if (teamSize === 0) return "No one was assigned to your projects that week";
  const who = `${teamSize} ${teamSize === 1 ? "person" : "people"} on`;
  if (projects.length > 3) return `${who} ${projects.length} projects`;
  const names = projects.map((p) => `${p.client.name} · ${p.name}`);
  return `${who} ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}`;
}

// D-61 (b): the count includes work-from-home requests.
export const reviewLabel = (n: number) => (n === 0 ? "Open approvals" : `Review ${n} ${n === 1 ? "request" : "requests"}`);
