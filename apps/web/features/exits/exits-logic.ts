// The exits module's words and checks (HR-010; IMP-126; Exits.dc.html, Profile.dc.html
// Separation; DESIGN_SPEC_EXITS.md). Every figure, state and permission comes from the API
// (IMP-124): the statuses, the days to the last working day, the clearance items and what the
// caller may do now. This module only words them. The forms' checks are the design's required
// fields (Profile L2695, shown after a submit attempt) plus the ranges the API refuses.
import { failMessage, type Fail } from "@/lib/api-result";
import type {
  ClearanceState,
  Exit,
  ExitStatus,
  ExitSummary,
  Rehire,
  SeparationType,
  Team,
} from "./exits-client";

export type Tone =
  "error" | "warning" | "info" | "success" | "neutral" | "primary";

// ---- Dates ----

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const parts = (d: string) =>
  d.split("-").map(Number) as [number, number, number];

/** "3 Mar 2023", the design's date words. */
export function dayWords(d: string): string {
  const [y, m, day] = parts(d);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}

/** A calendar date `n` days from `d` (both YYYY-MM-DD). */
export function addDays(d: string, n: number): string {
  const [y, m, day] = parts(d);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}

/** "By 31 Dec": the last day of the company's current month (L2348). */
export function leavingBy(today: string): string {
  const [y, m] = parts(today);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `By ${last} ${MONTHS[m - 1]}`;
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

// ---- Types, statuses, teams and rehire ----

export const TYPES: SeparationType[] = [
  "resignation",
  "termination",
  "retirement",
  "end_of_contract",
  "absconding",
  "medical",
  "death",
];
export const TYPE_WORDS: Record<SeparationType, string> = {
  resignation: "Resignation",
  termination: "Termination",
  retirement: "Retirement",
  end_of_contract: "End of contract",
  absconding: "Absconding",
  medical: "Medical",
  death: "Death",
};

export const STATUSES: ExitStatus[] = [
  "submitted",
  "accepted",
  "confirmed",
  "clearing",
  "settling",
  "settled",
  "closed",
];
const STATUS: Record<ExitStatus, [string, Tone]> = {
  submitted: ["Submitted", "warning"],
  accepted: ["Accepted", "info"],
  confirmed: ["On notice", "info"],
  clearing: ["Clearing", "info"],
  settling: ["Settling", "warning"],
  settled: ["Settled", "success"],
  closed: ["Closed", "neutral"],
  withdrawn: ["Withdrawn", "neutral"],
  cancelled: ["Cancelled", "neutral"],
};
export const statusWords = (s: ExitStatus): [string, Tone] => STATUS[s];

const OPEN: ExitStatus[] = [
  "submitted",
  "accepted",
  "confirmed",
  "clearing",
  "settling",
];
export const isOpen = (s: ExitStatus) => OPEN.includes(s);

/** The four teams of the design's Clearance tab (L2365), in its order; they work in parallel. */
export const TEAMS: [Team, string, string][] = [
  ["it", "IT", "Laptop, accessories and access revoked"],
  ["finance", "Finance", "Advances, loans and expense claims"],
  ["manager", "Manager", "Handover and project access"],
  ["hr", "HR", "No Dues certificate and exit interview"],
];
export const TEAM_WORDS: Record<Team, string> = {
  it: "IT",
  finance: "Finance",
  manager: "Manager",
  hr: "HR",
};
export const CLEARANCE_WORDS: Record<ClearanceState, [string, Tone]> = {
  pending: ["Pending", "neutral"],
  cleared: ["Cleared", "success"],
  flagged: ["Flagged", "warning"],
};

/** Fit to rehire (L2357): Yes ok, No error, Review warning, none "Not decided". */
export function rehireWords(r: Rehire | null | undefined): [string, Tone] {
  if (r === "yes") return ["Yes", "success"];
  if (r === "no") return ["No", "error"];
  if (r === "review") return ["Review", "warning"];
  return ["Not decided", "neutral"];
}

/** The design's resignation reasons (Profile L2695). */
export const REASONS = [
  "Career growth",
  "Higher studies",
  "Relocation",
  "Personal",
  "Other",
] as const;

// ---- The table (tableVals L2352-2357) ----

export type Segment = "active" | "done" | "all";
export const SEGMENTS: [Segment, string][] = [
  ["active", "In progress"],
  ["done", "Completed"],
  ["all", "All"],
];
/** "Completed" holds settled and closed exits; everything else is in progress. */
export const inSegment = (s: ExitStatus, seg: Segment) =>
  seg === "all" || (seg === "done") === (s === "settled" || s === "closed");

export const roleLine = (x: ExitSummary) =>
  [x.designation?.name, x.branch?.name].filter(Boolean).join(" · ");

export function matches(x: ExitSummary, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [
    x.employee.displayName,
    x.employee.employeeCode,
    roleLine(x),
    TYPE_WORDS[x.separationType],
  ]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

export type FilterField = "separationType" | "status";
/** One field's filter: any of `values` matches (UX-E-312: the design ticks several); `not` leaves them out. */
export type Filter = { field: FilterField; values: string[]; not: boolean };
export const FILTER_WORDS: Record<FilterField, string> = {
  separationType: "Type",
  status: "Status",
};

export function applyFilters(
  list: readonly ExitSummary[],
  filters: readonly Filter[],
): ExitSummary[] {
  return list.filter((x) =>
    filters.every((f) => f.values.includes(x[f.field]) !== f.not),
  );
}

export const filterValueWords = (field: FilterField, value: string) =>
  field === "separationType"
    ? TYPE_WORDS[value as SeparationType]
    : STATUS[value as ExitStatus][0];

export const lastDay = (x: ExitSummary) =>
  x.finalLastWorkingDay ?? x.requestedLastWorkingDay;

/** The Notice cell: before HR confirms there is no notice to serve; then the days left. */
export function noticeCell(x: ExitSummary): { text: string; warn: boolean } {
  if (x.status === "submitted" || x.status === "accepted")
    return { text: "Not confirmed yet", warn: false };
  const n = x.daysToLastWorkingDay;
  if (n === null) return { text: "—", warn: false };
  if (n > 0) return { text: `Serving · ${plural(n, "day")} left`, warn: false };
  if (n === 0) return { text: "Last day today", warn: true };
  return { text: "Served", warn: false };
}

/** The Clearance cell (C.bar L2069): n of the teams, warning while fewer than two are cleared. */
export function clearanceCell(x: ExitSummary): {
  label: string;
  percent: number;
  warn: boolean;
} {
  if (!x.clearanceTotal)
    return { label: "Not started", percent: 0, warn: false };
  return {
    label: `${x.clearanceDone} of ${x.clearanceTotal} teams`,
    percent: Math.round((x.clearanceDone / x.clearanceTotal) * 100),
    warn: x.clearanceDone < 2,
  };
}

// ---- The employee's steps (Profile SEPSTEPS L2668) ----

export type StepState = "done" | "current" | "todo";
export type Step = { label: string; sub: string; state: StepState };

const STAGE: Partial<Record<ExitStatus, number>> = {
  submitted: 1,
  accepted: 2,
  confirmed: 2,
  clearing: 3,
  settling: 5,
  settled: 6,
  closed: 6,
};

/** The six steps; the current one follows the exit's status. The design's fixed manager name and
 * notice are replaced by the case's (or the terms') notice. */
export function separationSteps(x: Exit | null, noticeDays?: number): Step[] {
  const stage = x ? (STAGE[x.status] ?? -1) : -1;
  const notice = x?.noticeDays ?? noticeDays;
  const rows: [string, string][] = [
    [
      "Resignation submitted",
      "Written resignation to your manager, copy to HR",
    ],
    [
      "Manager acceptance",
      "Your manager reviews and agrees the last working day",
    ],
    [
      "Notice period & handover",
      notice === undefined ? "Notice as per your terms" : plural(notice, "day"),
    ],
    [
      "Exit clearance",
      "IT assets, finance dues, handover and No Dues certificate",
    ],
    ["Exit interview", "A short conversation with HR"],
    ["Full & final settlement", "Final pay, relieving and experience letters"],
  ];
  return rows.map(([label, sub], i) => ({
    label,
    sub,
    state: i < stage ? "done" : i === stage ? "current" : "todo",
  }));
}

// ---- The forms ----

const len = (s: string) => [...s.trim()].length;
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export type ResignDraft = { lwd: string; reason: string; note: string };
export type ResignErrors = Partial<Record<keyof ResignDraft, string>>;
const R = {
  lwd: "Proposed last working day is required.",
  lwdRange: "Pick a day from today to a year ahead.",
  reason: "Reason is required.",
  note: "Keep the message to 2000 characters.",
};

export function resignErrors(d: ResignDraft, today: string): ResignErrors {
  const e: ResignErrors = {};
  if (!d.lwd) e.lwd = R.lwd;
  else if (!isDate(d.lwd) || d.lwd < today || d.lwd > addDays(today, 365))
    e.lwd = R.lwdRange;
  if (!d.reason.trim()) e.reason = R.reason;
  if (len(d.note) > 2000) e.note = R.note;
  return e;
}

/** The API's 422 pointers on the resignation's fields. */
export function resignServerErrors(
  fields: Record<string, string>,
): ResignErrors {
  const e: ResignErrors = {};
  if (fields.requestedLastWorkingDay) e.lwd = R.lwdRange;
  if (fields.reason) e.reason = R.reason;
  if (fields.note) e.note = R.note;
  return e;
}

export type StartDraft = {
  employeeId: string;
  type: SeparationType | null;
  lwd: string;
  reason: string;
  note: string;
};
export type StartErrors = Partial<Record<keyof StartDraft, string>>;
const S = {
  employeeId: "Employee is required.",
  type: "Separation type is required.",
  lwd: "Last working day is required.",
  lwdRange: "Pick a day from 90 days ago to a year ahead.",
  reason: "Reason is required.",
  reasonLength: "Keep the reason to 200 characters.",
  note: "Keep the notes to 2000 characters.",
};

export function startErrors(d: StartDraft, today: string): StartErrors {
  const e: StartErrors = {};
  if (!d.employeeId) e.employeeId = S.employeeId;
  if (!d.type) e.type = S.type;
  if (!d.lwd) e.lwd = S.lwd;
  else if (
    !isDate(d.lwd) ||
    d.lwd < addDays(today, -90) ||
    d.lwd > addDays(today, 365)
  )
    e.lwd = S.lwdRange;
  if (!d.reason.trim()) e.reason = S.reason;
  else if (len(d.reason) > 200) e.reason = S.reasonLength;
  if (len(d.note) > 2000) e.note = S.note;
  return e;
}

export function startServerErrors(fields: Record<string, string>): StartErrors {
  const e: StartErrors = {};
  if (fields.employeeId)
    e.employeeId =
      "This person can't be separated now: they must have joined and not be leaving already.";
  if (fields.finalLastWorkingDay)
    e.lwd =
      "Pick a day from 90 days ago to a year ahead, not before they joined.";
  if (fields.reason) e.reason = S.reasonLength;
  if (fields.note) e.note = S.note;
  return e;
}

export type ConfirmDraft = {
  type: SeparationType;
  lwd: string;
  waived: string;
  waiverReason: string;
};
export type ConfirmErrors = Partial<Record<keyof ConfirmDraft, string>>;
const C = {
  lwd: "Final last working day is required.",
  lwdRange: "Pick a day from 90 days ago to a year ahead.",
  waived: "Enter whole days, 0 or more.",
  waiverReason: "Say why the days are waived.",
  waiverLength: "Keep the reason to 500 characters.",
};

export function confirmErrors(d: ConfirmDraft, today: string): ConfirmErrors {
  const e: ConfirmErrors = {};
  if (!d.lwd) e.lwd = C.lwd;
  else if (
    !isDate(d.lwd) ||
    d.lwd < addDays(today, -90) ||
    d.lwd > addDays(today, 365)
  )
    e.lwd = C.lwdRange;
  const w = d.waived.trim();
  if (!/^\d+$/.test(w)) e.waived = C.waived;
  else if (Number(w) > 0 && !d.waiverReason.trim())
    e.waiverReason = C.waiverReason;
  if (len(d.waiverReason) > 500) e.waiverReason = C.waiverLength;
  return e;
}

export function confirmServerErrors(
  fields: Record<string, string>,
): ConfirmErrors {
  const e: ConfirmErrors = {};
  if (fields.finalLastWorkingDay)
    e.lwd =
      "Pick a day from 90 days ago to a year ahead, not before they joined.";
  if (fields.waivedDays) e.waived = "Waive at most the notice shortfall.";
  if (fields.waiverReason) e.waiverReason = C.waiverReason;
  return e;
}

export function cancelError(reason: string): string | undefined {
  if (!reason.trim()) return "Reason is required.";
  if (len(reason) > 500) return "Keep the reason to 500 characters.";
  return undefined;
}

export function flagError(note: string): string | undefined {
  if (!note.trim()) return "Say what is still open.";
  if (len(note) > 500) return "Keep the note to 500 characters.";
  return undefined;
}

export type InterviewDraft = {
  on: string;
  notes: string;
  rehire: Rehire | null;
};
export type InterviewErrors = Partial<Record<keyof InterviewDraft, string>>;

export function interviewErrors(
  d: InterviewDraft,
  submittedOn: string,
  today: string,
): InterviewErrors {
  const e: InterviewErrors = {};
  if (d.on && (!isDate(d.on) || d.on < submittedOn || d.on > today))
    e.on = "Pick a day from the resignation to today.";
  if (len(d.notes) > 4000) e.notes = "Keep the notes to 4000 characters.";
  return e;
}

export type SettingsDraft = { probation: string; confirmed: string; relieving?: string; service?: string; months?: string };
export function settingsErrors(
  d: SettingsDraft,
): Partial<Record<keyof SettingsDraft, string>> {
  const e: Partial<Record<keyof SettingsDraft, string>> = {};
  for (const k of ["probation", "confirmed"] as const) {
    const v = d[k].trim();
    if (!/^\d+$/.test(v) || Number(v) > 365)
      e[k] = "Enter whole days from 0 to 365.";
  }
  for (const k of ["relieving", "service"] as const) {
    const msg = d[k] === undefined ? undefined : letterError(d[k]);
    if (msg) e[k] = msg;
  }
  // Z-27f: the months of former-employee access.
  if (d.months !== undefined && (!/^\d+$/.test(d.months.trim()) || Number(d.months) < 1 || Number(d.months) > 24))
    e.months = "Enter whole months from 1 to 24.";
  return e;
}

// ---- Refusals (IMP-124 as built: the 409 codes, 404 not visible, 412/428 stale) ----

const CONFLICT: Record<string, string> = {
  already_open: "A separation is already in progress for this person.",
  not_eligible:
    "Only someone who has joined and is not already leaving can be separated.",
  not_withdrawable:
    "It has been accepted, so it can't be withdrawn here any more. Ask HR to cancel it.",
  manager_pending: "The manager hasn't accepted the resignation yet.",
  not_confirmable:
    "This exit can't be confirmed in its current state. Refresh to see it.",
  not_cancellable:
    "This exit can't be cancelled now: it is settling, or already over.",
  lwd_passed:
    "The last working day has passed, so this exit can no longer be cancelled.",
  not_clearing:
    "Clearance opens once HR confirms the exit, and closes once it is settled.",
  not_open: "This exit was withdrawn or cancelled.",
};

export function exitRefusal(f: Fail): string {
  if (f.kind === "conflict" && f.code && CONFLICT[f.code])
    return CONFLICT[f.code]!;
  if (f.kind === "stale")
    return "Someone else changed this exit. Refresh and try again.";
  if (f.kind === "not_found")
    return "This exit is no longer visible to you. Refresh the page.";
  if (f.kind === "forbidden")
    return "You can't do this on this exit. Nobody acts on their own exit.";
  return failMessage(f);
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

// ---- Letter wording (Z-27e; owner decision D-14 (4)), as the API checks it ----

export const LETTER_PLACEHOLDERS = ["name", "code", "designation", "company", "joined", "lwd"] as const;
const PLACEHOLDER_LIST = "{name}, {code}, {designation}, {company}, {joined} or {lwd}";
// eslint-disable-next-line no-control-regex
const LETTER_CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/;

/** The letter as stored: line breaks as \n, trimmed. */
export const letterText = (typed: string) => typed.replace(/\r\n?/g, "\n").trim();

/** Why a letter's wording is refused, or undefined. */
export function letterError(typed: string): string | undefined {
  const t = letterText(typed);
  if (!t) return "Write the letter, or use the built-in wording.";
  if (Array.from(t).length > 4000) return "Keep the letter to 4,000 characters.";
  if (LETTER_CONTROL.test(t)) return "Remove tabs and other control characters; use line breaks only.";
  for (const m of t.matchAll(/\{([^{}]*)\}/g))
    if (!(LETTER_PLACEHOLDERS as readonly string[]).includes(m[1]!)) return `"${m[0]}" is not a placeholder. Use ${PLACEHOLDER_LIST}.`;
  if (/[{}]/.test(t.replace(/\{[^{}]*\}/g, ""))) return "Use braces only around a placeholder.";
  return undefined;
}

/**
 * Z-27d (owner decision D-14 (5); PAYROLL_STATUTORY_SOURCES section 12, secondary sources): the exit
 * reason HR picks in EPFO's Mark Exit, and ESIC's reason code for zero working days, by separation.
 * ESIC has no code for resignation, termination or absconding apart: they are "left service".
 */
export function portalSteps(t: SeparationType): { epfo: string; esiCode: string; esiWord: string } {
  switch (t) {
    case "retirement":
      return { epfo: "Retirement, or Superannuation when they retire at 58 or later", esiCode: "3", esiWord: "retired" };
    case "death":
      return { epfo: "Death in Service", esiCode: "5", esiWord: "expired" };
    case "medical":
      return { epfo: "Permanent Disablement if it is certified; otherwise Cessation (Short Service)", esiCode: "2", esiWord: "left service" };
    default:
      return { epfo: "Cessation (Short Service)", esiCode: "2", esiWord: "left service" };
  }
}

// Z-27f: a former employee's read-only access.
/** The last day the access is open: the day before it closes, in the company's time zone. */
export function lastOpenDay(closesAt: string, timeZone: string): string {
  const last = new Date(new Date(closesAt).getTime() - 1);
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(last);
}
