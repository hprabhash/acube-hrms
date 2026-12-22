// IMP-134: the client directory's rules (Clients.dc.html, "Lifecycle and rules applied by the
// script"), as pure functions. Dates are calendar dates (YYYY-MM-DD) read without a time zone;
// "today" is the company's day, given by the page. Fictional data only in tests.
import { formatDate } from "./projects-client";

const DAY = 86_400_000;
const utc = (d: string) => {
  const [y, m, day] = d.split("-").map(Number);
  return Date.UTC(y!, m! - 1, day!);
};
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Whole days from a to b (b − a). */
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY);
export const addDays = (d: string, n: number) => iso(utc(d) + n * DAY);
/** The Monday of the ISO week of d. */
export const mondayOf = (d: string) => addDays(d, -((new Date(utc(d)).getUTCDay() + 6) % 7));
/** The first day of d's month. */
export const monthOf = (d: string) => `${d.slice(0, 7)}-01`;
/** The first day of the month n months after d's. */
export function addMonths(d: string, n: number) {
  const [y, m] = d.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1 + n, 1));
  return iso(t.getTime());
}
export const monthLabel = (d: string) => new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" }).format(new Date(utc(d)));

/** The code the API makes from a name when none is given (projects.go codeFrom). */
export function codeFromName(name: string): string {
  let out = "";
  let dash = false;
  for (const ch of name.toUpperCase()) {
    if ((ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9")) {
      if (dash && out) out += "-";
      out += ch;
      dash = false;
    } else dash = true;
  }
  if (out.length > 20) out = out.slice(0, 20).replace(/-+$/, "");
  return out || "CLIENT";
}

const n = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
/** "1,23,456.5 h". */
export const hoursLabel = (h: string | number) => `${n.format(Number(h))} h`;
const plain = (h: string | number) => n.format(Number(h));

export type Tone = "default" | "warning";

/** A project's timeline: how far it has run (null when open-ended) and the design's sub-line. */
export function timeline(start: string, end: string | null, status: string, today: string): { pct: number | null; now: boolean; sub: string; tone: Tone } {
  const pct = end ? Math.max(0, Math.min(100, Math.round((daysBetween(start, today) / Math.max(1, daysBetween(start, end))) * 100))) : null;
  const done = { pct: 100, now: false, tone: "default" as Tone };
  if (status === "closed") return end && end < today ? { ...done, sub: `Ended ${formatDate(end)}` } : { ...done, sub: "Closed" };
  if (end && end < today) return { ...done, sub: `Ended ${formatDate(end)}` };
  if (start > today) {
    const d = daysBetween(today, start);
    return { pct: 0, now: false, tone: "default", sub: d < 31 ? `Starts ${formatDate(start)}` : `Starts in ${Math.round(d / 30)} months` };
  }
  const now = pct !== null && pct > 0 && pct < 100;
  if (!end) return { pct: null, now: false, tone: "default", sub: "Ongoing" };
  const left = daysBetween(today, end);
  if (left <= 30) return { pct, now, tone: "warning", sub: `${left} ${left === 1 ? "day" : "days"} left` };
  if (left < 60) return { pct, now, tone: "default", sub: "About a month left" };
  return { pct, now, tone: "default", sub: `${Math.round(left / 30)} months left` };
}

/** Approved hours against the estimate, warning from the project's warn-at. */
export function budget(approved: string, estimate: string | null, warnAt: number): { pct: number | null; tone: "ok" | "warning" | "over" | null; label: string; note?: string } {
  const est = estimate === null ? 0 : Number(estimate);
  if (!est) return { pct: null, tone: null, label: `${plain(approved)} h logged`, note: "No budget set" };
  const pct = Math.round((Number(approved) * 100) / est);
  return { pct, tone: pct > 100 ? "over" : pct >= warnAt ? "warning" : "ok", label: `${plain(approved)} / ${plain(est)} h` };
}

type Dated = { startDate: string; endDate: string | null };
/** An assignment's state today; "ending" is in force and ending within 30 days (provisional default, IMP-133). */
export function assignmentState(a: Dated, today: string): "upcoming" | "current" | "ending" | "ended" {
  if (a.startDate > today) return "upcoming";
  if (a.endDate && a.endDate < today) return "ended";
  if (a.endDate && daysBetween(today, a.endDate) <= 30) return "ending";
  return "current";
}

export function assignmentSub(a: Dated, today: string): string {
  const s = assignmentState(a, today);
  if (s === "upcoming") return `Starts ${formatDate(a.startDate)}`;
  if (s === "ended") return "Ended · time can't be logged";
  if (!a.endDate) return "Ongoing";
  const left = daysBetween(today, a.endDate);
  if (left <= 30) return `${left} ${left === 1 ? "day" : "days"} left`;
  if (left < 60) return "About a month left";
  return `${Math.round(left / 30)} months left`;
}

/** "Full time" at 100% (the design's "h / week" needs a working week, which is not decided). */
export const allocationSub = (pct: string) => (Number(pct) >= 100 ? "Full time" : "Part time");
export const percent = (pct: string) => `${n.format(Number(pct))}%`;

/** The last month against the one before ("▲ 50% vs Oct"); null without a base. */
export function trend(months: { month: string; hours: number }[]): string | null {
  if (months.length < 2) return null;
  const prev = months[months.length - 2]!;
  const last = months[months.length - 1]!;
  if (!prev.hours) return null;
  const change = Math.round(((last.hours - prev.hours) / prev.hours) * 100);
  const vs = `vs ${monthLabel(prev.month)}`;
  return change === 0 ? `Flat ${vs}` : `${change > 0 ? "▲" : "▼"} ${Math.abs(change)}% ${vs}`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

export const matches = (q: string, ...fields: (string | null | undefined)[]) => {
  const needle = q.trim().toLowerCase();
  return !needle || fields.some((f) => f?.toLowerCase().includes(needle));
};

// ---- Validation (the design's messages; the API checks again) ----

const CODE = /^[A-Z0-9][A-Z0-9_-]{0,19}$/;
const KEY = /^[A-Z][A-Z0-9_]{1,9}$/;
const HOURS = /^\d{1,8}(\.\d{1,2})?$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE = /^\+?[0-9][0-9 ()-]{5,23}$/;
type Errors = Record<string, string>;

export type ProjectFields = { name: string; clientId: string; code: string; startDate: string; endDate: string; externalKey: string; warnAt: string; estimatedHours: string };
/** Editing checks only what can change (client, code and start date are fixed). */
export function validateProject(f: ProjectFields, editing: boolean): Errors {
  const e: Errors = {};
  if (!f.name.trim()) e.name = "Project name is required.";
  if (!editing) {
    if (!f.clientId) e.clientId = "Client is required.";
    if (!f.code.trim()) e.code = "Project code is required.";
    else if (!CODE.test(f.code.trim())) e.code = "Use up to 20 capital letters, digits, - or _, starting with a letter or digit.";
  }
  if (f.externalKey.trim() && !KEY.test(f.externalKey.trim())) e.externalKey = "Use 2–10 capital letters, digits or underscores, starting with a letter.";
  if (!editing && !f.startDate) e.startDate = "Start date is required.";
  if (f.endDate && f.startDate && f.endDate < f.startDate) e.endDate = "End date is before the start date.";
  if (f.estimatedHours.trim() && !HOURS.test(f.estimatedHours.trim())) e.estimatedHours = "Enter hours as a number, up to 2 decimal places.";
  if (f.warnAt.trim() && !(/^\d{1,3}$/.test(f.warnAt.trim()) && Number(f.warnAt) >= 1 && Number(f.warnAt) <= 100)) e.warnAt = "Use 1–100%.";
  return e;
}

export function validateClient(f: { name: string; code: string; contactEmail: string; contactPhone: string }): Errors {
  const e: Errors = {};
  if (!f.name.trim()) e.name = "Client name is required.";
  if (f.code.trim() && !CODE.test(f.code.trim())) e.code = "Use up to 20 capital letters, digits, - or _, starting with a letter or digit.";
  if (f.contactEmail.trim() && !EMAIL.test(f.contactEmail.trim())) e.contactEmail = "Enter a valid email.";
  if (f.contactPhone.trim() && !PHONE.test(f.contactPhone.trim())) e.contactPhone = "Enter a phone number: digits, spaces, brackets or hyphens, optionally starting with +.";
  return e;
}

export function validateAssign(f: { employeeId: string; projectId: string; startDate: string; endDate: string; allocation: string }): Errors {
  const e: Errors = {};
  if (!f.employeeId) e.employeeId = "Person is required.";
  if (!f.projectId) e.projectId = "Project is required.";
  if (!f.allocation) e.allocation = "Choose a share of their week.";
  else if (!(/^\d{1,3}(\.\d{1,2})?$/.test(f.allocation) && Number(f.allocation) > 0 && Number(f.allocation) <= 100)) e.allocation = "Use more than 0 and up to 100%.";
  if (!f.startDate) e.startDate = "From is required.";
  if (f.endDate && f.startDate && f.endDate < f.startDate) e.endDate = "End date is before the start date.";
  return e;
}

type Grant = { code: string; scope: string };
/**
 * What the directory offers, from the session's grants. Clients need projects.master.manage for
 * every branch: the API refuses a branch-limited grant (IMP-064), so the screen does not offer it.
 */
export function directoryCan(grants: readonly Grant[]): {
  manageProjects: boolean;
  manageClients: boolean;
  viewAssignments: boolean;
  manageAssignments: boolean;
  viewIncome: boolean;
} {
  const has = (code: string) => grants.some((g) => g.code === code);
  return {
    manageProjects: has("projects.master.manage"),
    manageClients: grants.some((g) => g.code === "projects.master.manage" && g.scope === "all"),
    viewAssignments: has("projects.assignments.view"),
    manageAssignments: has("projects.assignments.manage"),
    // Z-36 (D-26 (8)): income is read with billing access for all branches, as the API.
    viewIncome: grants.some((g) => g.code === "projects.billing.view" && g.scope === "all"),
  };
}
