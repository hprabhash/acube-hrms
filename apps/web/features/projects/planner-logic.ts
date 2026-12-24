// The resource planner's wording and arithmetic (IMP-141; Resources.dc.html). The figures, flags
// and thresholds come from GET /resource-planner (IMP-140); this only lays them out and words
// them, with the total in text as well as colour (candidate accessibility rules).
import type { Schemas } from "@acube/api-client";

export type PlannerData = Schemas["ResourcePlanner"];
export type PlannerRow = Schemas["ResourcePlannerRow"];
export type PlannerSegment = Schemas["ResourcePlannerSegment"];
type Thresholds = Pick<Schemas["PlannerSettings"], "targetPercent" | "overAllocatedAbovePercent" | "benchBelowPercent">;

const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(utc(d)));

/** "December 2026" for "2026-12". */
export const monthLabel = (m: string) => fmt(`${m}-01`, { month: "long", year: "numeric" });

/** The month n months from m, as 2027-01. */
export function shiftMonth(m: string, n: number): string {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  const t = y * 12 + (mo - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** Months between a and b (b − a). */
export function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number) as [number, number];
  const [by, bm] = b.split("-").map(Number) as [number, number];
  return (by - ay) * 12 + (bm - am);
}

/** Each segment's share of the bar: over 100% the bar is scaled to the total, so it is always full. */
export function segmentWidths(r: PlannerRow): number[] {
  const scale = Math.max(100, r.segments.reduce((s, g) => s + g.percent, 0));
  return r.segments.map((g) => Math.round((g.percent / scale) * 10_000) / 100);
}

export const segmentName = (g: PlannerSegment) => g.projectName ?? "Other projects";

/** "120% · Over-allocated", "30% · Bench" or "100%". */
export function totalText(r: PlannerRow, _t?: Thresholds): string {
  if (r.overAllocated) return `${r.totalPercent}% · Over-allocated`;
  if (r.bench) return `${r.totalPercent}% · Bench`;
  return `${r.totalPercent}%`;
}

/** The bar's accessible name: every segment, then the total and its flag. */
export function barLabel(r: PlannerRow): string {
  const parts = r.segments.length ? r.segments.map((g) => `${segmentName(g)} ${Math.round(g.percent)}%`).join(", ") : "Unallocated";
  const flag = r.overAllocated ? ", over-allocated" : r.bench ? ", on the bench" : "";
  return `${parts}. Total ${r.totalPercent}%${flag}`;
}

/**
 * The designation, with a joining or leaving date that falls in the month, and (D-47) the person's
 * own working days when their branch's holidays make them differ from the company's month.
 */
export function subLine(r: PlannerRow, month: string, monthDays?: number): string {
  const parts = r.designation ? [r.designation] : [];
  if (r.joiningDate.startsWith(month)) parts.push(`Joins ${fmt(r.joiningDate, { day: "numeric", month: "short" })}`);
  if (r.exitDate?.startsWith(month)) parts.push(`Leaves ${fmt(r.exitDate, { day: "numeric", month: "short" })}`);
  if (monthDays !== undefined && r.workingDays !== monthDays) parts.push(`${r.workingDays} working day${r.workingDays === 1 ? "" : "s"}`);
  // D-61 (c): a part-time person, whose allocation is judged against this share.
  if (r.workPercent < 100) parts.push(`Part time ${r.workPercent}%`);
  return parts.length ? parts.join(" · ") : "No designation";
}

export type Tone = "c1" | "c2" | "c3" | "c4" | "c5" | "c6" | "other";
// The design's order (Resources.dc.html legend: c1, c2, c3, c5), then the rest.
const TONES: Tone[] = ["c1", "c2", "c3", "c5", "c4", "c6"];

/** A colour per project, by first appearance in the rows (stable while the month is shown). */
export function tonesOf(rows: readonly PlannerRow[]): Map<string, Tone> {
  const out = new Map<string, Tone>();
  for (const r of rows) for (const g of r.segments) if (g.projectId && !out.has(g.projectId)) out.set(g.projectId, TONES[out.size % TONES.length]!);
  return out;
}

export const toneOf = (tones: Map<string, Tone>, g: PlannerSegment): Tone => (g.projectId ? (tones.get(g.projectId) ?? "c1") : "other");

/** The legend: the projects present by name, then "Other projects" when any row has one. */
export function legendOf(rows: readonly PlannerRow[]): { label: string; tone: Tone }[] {
  const tones = tonesOf(rows);
  const names = new Map<string, string>();
  let other = false;
  for (const r of rows)
    for (const g of r.segments) {
      if (g.projectId) names.set(g.projectId, g.projectName ?? "");
      else other = true;
    }
  const out = [...names].map(([id, label]) => ({ label, tone: tones.get(id)! })).sort((a, b) => a.label.localeCompare(b.label));
  if (other) out.push({ label: "Other projects", tone: "other" });
  return out;
}
