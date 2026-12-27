// The help desk's words and checks (HELP-001; IMP-118; Tickets.dc.html, DESIGN_SPEC_TICKETS.md).
// Every figure comes from the API (IMP-117): the SLA state and percent against the company's
// targets (BR-HELP-001, provisional), the KPIs and what the caller may do now. This module only
// words them, with times in the company's time zone. The form checks are the design's required
// fields (L2176) plus the lengths the API refuses (subject 3 to 150, details up to 5000).
import type { Fail } from "@/lib/api-result";
import { failMessage } from "@/lib/api-result";
import type { Category, Priority, Status, Ticket, TicketActivity, TicketInput } from "./helpdesk-client";

export type Tone = "error" | "warning" | "info" | "success" | "neutral" | "primary";
export type Viewer = "requester" | "handler";

// ---- Categories, priorities and statuses (CI L2309, PRT and STT L2288) ----

export const CATEGORIES: Category[] = ["it", "hr", "payroll", "facilities", "reports"];
export const PRIORITIES: Priority[] = ["low", "normal", "high", "urgent"];
export const STATUSES: Status[] = ["open", "in_progress", "waiting", "resolved", "closed"];

export const CATEGORY_WORDS: Record<Category, string> = { it: "IT", hr: "HR", payroll: "Payroll", facilities: "Facilities", reports: "Reports" };
export const CATEGORY_TONE: Record<Category, Tone> = { it: "info", hr: "primary", payroll: "success", facilities: "warning", reports: "neutral" };

export const PRIORITY: Record<Priority, [string, Tone]> = {
  low: ["Low", "neutral"],
  normal: ["Normal", "info"],
  high: ["High", "warning"],
  urgent: ["Urgent", "error"],
};

/** A status as its reader sees it: agents read "Waiting on requester" (L2321, L2328). */
export function statusWords(status: Status, viewer: Viewer): [string, Tone] {
  switch (status) {
    case "open":
      return ["Open", "warning"];
    case "in_progress":
      return ["In progress", "info"];
    case "waiting":
      return [viewer === "handler" ? "Waiting on requester" : "Waiting on you", "warning"];
    case "resolved":
      return ["Resolved", "success"];
    case "closed":
      return ["Closed", "neutral"];
  }
}

export const isActive = (s: Status) => s === "open" || s === "in_progress" || s === "waiting";

// ---- The table: segment, search and filters (tableVals L2312-2322) ----

export type Segment = "open" | "done" | "all";
export const SEGMENTS: [Segment, string][] = [
  ["open", "Open"],
  ["done", "Resolved"],
  ["all", "All"],
];
/** "Resolved" holds resolved and closed tickets (L2322). */
export const inSegment = (s: Status, seg: Segment) => seg === "all" || (seg === "open" ? isActive(s) : !isActive(s));

export function matches(t: Ticket, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [t.number, t.subject, t.requester.name, CATEGORY_WORDS[t.category]].join(" ").toLowerCase().includes(needle);
}

export type FilterField = "category" | "priority" | "status";
/** A filter on one field: the ticket matches when its value is one of `values` (or none of them, with `not`). */
export type Filter = { field: FilterField; values: string[]; not: boolean };
export const FILTER_WORDS: Record<FilterField, string> = { category: "Category", priority: "Priority", status: "Status" };

export function applyFilters(list: readonly Ticket[], filters: readonly Filter[]): Ticket[] {
  return list.filter((t) => filters.every((f) => f.values.includes(t[f.field]) !== f.not));
}

/** A filter value in words, for the reader. */
export function filterValueWords(field: FilterField, value: string, viewer: Viewer): string {
  if (field === "category") return CATEGORY_WORDS[value as Category];
  if (field === "priority") return PRIORITY[value as Priority][0];
  return statusWords(value as Status, viewer)[0];
}

// ---- Times ----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
type Parts = { y: number; m: number; d: number; h: number; min: number };
function partsIn(at: Date, timeZone: string): Parts {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), h: Number(p.hour), min: Number(p.minute) };
}
const pad = (n: number) => String(n).padStart(2, "0");
const sameDay = (a: Parts, b: Parts) => a.y === b.y && a.m === b.m && a.d === b.d;

/** "Today 10:42", "Yesterday", "28 Nov" or "28 Nov 2025" (the design's "Updated" words, L2277-2286). */
export function updatedWords(iso: string, timeZone: string, now: Date = new Date()): string {
  const p = partsIn(new Date(iso), timeZone);
  const today = partsIn(now, timeZone);
  if (sameDay(p, today)) return `Today ${pad(p.h)}:${pad(p.min)}`;
  if (sameDay(p, partsIn(new Date(now.getTime() - 86_400_000), timeZone))) return "Yesterday";
  return `${p.d} ${MONTHS[p.m - 1]}${p.y === today.y ? "" : ` ${p.y}`}`;
}

/** "15 Dec 2026, 10:42", for messages and activity. */
export function whenWords(iso: string, timeZone: string): string {
  const p = partsIn(new Date(iso), timeZone);
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}, ${pad(p.h)}:${pad(p.min)}`;
}

/** A ticket's age (L2319): "40m", "3h", "2d". */
export function ageWords(fromIso: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(fromIso).getTime()) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (24 * 60))}d`;
}

/** "1h 12m", "45m", "2h". */
export function minutesWords(minutes: number): string {
  const m = Math.round(minutes);
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (!h) return `${rest}m`;
  return rest ? `${h}h ${rest}m` : `${h}h`;
}

const one = (n: number) => (Math.round(n * 10) / 10).toString();

/** The requester's average resolution (the API's hours, one decimal): "Avg 1.6 days". */
export function resolutionWords(hours: number | null): string {
  if (hours === null) return "None resolved yet";
  if (hours < 24) return `Avg ${one(hours)} ${hours === 1 ? "hour" : "hours"}`;
  const days = hours / 24;
  return `Avg ${one(days)} ${one(days) === "1" ? "day" : "days"}`;
}

/** An SLA target: "8 hours", "1 day", "3 days". */
export function targetWords(hours: number): string {
  if (hours % 24 === 0) return `${hours / 24} ${hours === 24 ? "day" : "days"}`;
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

/** The average first reply over the tickets that have one, in minutes; null when none. */
export function firstReplyAverage(list: readonly Ticket[]): number | null {
  const replied = list.filter((t) => t.firstResponseAt);
  if (!replied.length) return null;
  const sum = replied.reduce((s, t) => s + (new Date(t.firstResponseAt!).getTime() - new Date(t.createdAt).getTime()) / 60_000, 0);
  return Math.round(sum / replied.length);
}

// ---- The SLA meter (L2319, L1349) ----

export type SlaCell = { percent: number; label: string; sub: string; tone: "default" | "warning" | "error" | "success" };

/** The API's SLA state in the design's meter. Overdue and Missed are project additions: the design
 * showed "Met" for every closed ticket and had no overdue state. */
export function slaCell(t: Ticket, now: Date = new Date()): SlaCell {
  const { state, percent } = t.sla;
  if (state === "met") return { percent: 100, label: "Met", sub: "Within SLA", tone: "success" };
  if (state === "missed") return { percent: 100, label: "Missed", sub: "Past the SLA", tone: "error" };
  const label = `${ageWords(t.createdAt, now)} old`;
  if (state === "breached") return { percent: 100, label, sub: "Overdue", tone: "error" };
  if (state === "due_soon") return { percent: Math.min(100, percent), label, sub: "Due soon", tone: "warning" };
  return { percent: Math.min(100, percent), label, sub: `${Math.max(0, 100 - percent)}% left`, tone: "default" };
}

/** The sheet's SLA words (kvSec, L2329). */
export function slaWords(t: Ticket): string {
  const { state, percent } = t.sla;
  if (state === "met") return "Met";
  if (state === "missed") return "Missed";
  if (state === "breached") return `Overdue · ${percent}% of time used`;
  return `${percent}% of time used`;
}

// ---- The form (L2332-2335) ----

export type Draft = { category: Category | null; priority: Priority | null; subject: string; details: string };
export type DraftField = keyof Draft;
export type DraftErrors = Partial<Record<DraftField, string>>;

const MSG = {
  category: "Team is required.",
  priority: "Priority is required.",
  subject: "Subject is required.",
  subjectLength: "Enter a subject of 3 to 150 characters.",
  details: "Details is required.",
  detailsLength: "Keep the details to 5000 characters.",
};

export function formErrors(d: Draft): DraftErrors {
  const e: DraftErrors = {};
  if (!d.category) e.category = MSG.category;
  const subject = d.subject.trim();
  if (!subject) e.subject = MSG.subject;
  else if ([...subject].length < 3 || [...subject].length > 150) e.subject = MSG.subjectLength;
  const details = d.details.trim();
  if (!details) e.details = MSG.details;
  else if ([...details].length > 5000) e.details = MSG.detailsLength;
  if (!d.priority) e.priority = MSG.priority;
  return e;
}

/** The API's 422 answers (pointers /category, /priority, /subject, /details) on their fields. */
export function serverErrors(fields: Record<string, string>): DraftErrors {
  const e: DraftErrors = {};
  if (fields.category) e.category = MSG.category;
  if (fields.subject) e.subject = MSG.subjectLength;
  if (fields.details) e.details = MSG.detailsLength;
  if (fields.priority) e.priority = MSG.priority;
  return e;
}

export const toInput = (d: Draft): TicketInput => ({ category: d.category!, priority: d.priority!, subject: d.subject.trim(), details: d.details.trim() });

// ---- Messages: a reply, a question to the requester, a resolution note ----

// Z-44a (IMP-357): a handler's internal note, which the requester never sees.
export type MessageKind = "reply" | "ask" | "resolve" | "note";

export function messageError(kind: MessageKind, text: string): string | undefined {
  const v = text.trim();
  if (!v && kind === "reply") return "Message is required.";
  if (!v && kind === "ask") return "Question is required.";
  if (!v && kind === "note") return "Note is required.";
  if ([...v].length > 5000) return "Keep it to 5000 characters.";
  return undefined;
}

/** A refused change, in words (IMP-117 as built: 404 not visible, 403 wrong role, 409 codes). */
export function ticketRefusal(f: Fail): string {
  if (f.kind === "conflict") {
    if (f.code === "not_active") return "This ticket was resolved or closed since. Refresh to see it.";
    if (f.code === "not_askable") return "Only an open or in-progress ticket can wait on the requester.";
    if (f.code === "closed") return "This ticket is already closed.";
    if (f.code === "not_reopenable") return "This ticket can no longer be reopened. Raise a new one.";
  }
  if (f.kind === "not_found") return "This ticket is no longer visible to you. Refresh the page.";
  if (f.kind === "forbidden") return "You can't do this on this ticket. A handler never handles their own ticket.";
  return failMessage(f);
}

// ---- Activity (a project addition beyond the design's three steps) ----

export function activityWords(a: TicketActivity, viewer: Viewer): string {
  const who = a.actor?.name ?? "Someone";
  switch (a.kind) {
    case "raised":
      return `Raised by ${who}`;
    case "assigned":
      return `Picked up by ${a.assignee?.name ?? who}`;
    case "taken_over":
      return `Taken over by ${a.assignee?.name ?? who}`;
    case "auto_closed":
      return "Closed: the reopen window ended";
    case "status":
      break;
  }
  const from = a.fromStatus;
  switch (a.toStatus) {
    case "waiting":
      return `${who} asked ${viewer === "requester" ? "you" : "the requester"} a question`;
    case "resolved":
      return `Resolved by ${who}`;
    case "closed":
      return `Closed by ${who}`;
    case "open":
    case "in_progress":
      if (from === "resolved" || from === "closed") return `Reopened by ${who}`;
      if (from === "waiting") return `${who} replied; back in progress`;
      return a.toStatus === "open" ? "Open" : "In progress";
    default:
      return "Changed";
  }
}

export type StepState = "done" | "current" | "todo";
export type Step = { label: string; sub: string; state: StepState };

/** The design's three steps (stepsSec, L2330). */
export function progressSteps(t: Ticket): Step[] {
  const done = !isActive(t.status);
  const picked = t.assignee !== null;
  return [
    { label: "Ticket raised", sub: `By ${t.requester.name}`, state: "done" },
    picked ? { label: `Picked up by ${t.assignee!.name}`, sub: "", state: "done" } : { label: "Waiting to be picked up", sub: "", state: done ? "todo" : "current" },
    done ? { label: t.status === "closed" ? "Closed" : "Resolved", sub: "", state: "done" } : { label: "Working on it", sub: "", state: picked ? "current" : "todo" },
  ];
}

// ---- Titles, topics and confirmations ----

/** The queue page's title (L2297): the first queue's, or a plain one for every queue. */
export function queueTitle(queues: readonly Category[]): string {
  // One queue, or IT with Facilities (the IT admin's pair), takes its name; three or more are the generic queue.
  if (!queues.length || queues.length >= 3) return "Help desk queue";
  return `${CATEGORY_WORDS[queues[0]!]} help desk`;
}

export type Topic = { label: string; hint: string; category: Category; tone: "primary" | "info" | "success" | "warning" | "c3" | "error"; icon: "lock" | "plug" | "file" | "calendar" | "user" | "building" };

/** The design's six topics (L2306), presets over the categories. Their response times were
 * illustrative and have no source, so they are not shown (recorded). */
export const TOPICS: Topic[] = [
  { label: "Password or account", hint: "Reset, unlock or set up two-factor", category: "it", tone: "primary", icon: "lock" },
  { label: "VPN or network", hint: "VPN drops, Wi-Fi, slow internet", category: "it", tone: "info", icon: "plug" },
  { label: "Payslip or tax", hint: "Deductions, TDS, Form 16", category: "payroll", tone: "success", icon: "file" },
  { label: "Leave or attendance", hint: "Balance, missed check-in, WFH", category: "hr", tone: "warning", icon: "calendar" },
  { label: "Personal details", hint: "Address, bank, emergency contact", category: "hr", tone: "c3", icon: "user" },
  { label: "Access card or desk", hint: "Card not working, desk, parking", category: "facilities", tone: "error", icon: "building" },
];

/** The confirmation after raising (L2335), quoting the ticket's SLA target from the company's
 * settings instead of the design's fixed promise. */
export function raisedFlash(t: Ticket): { title: string; detail: string } {
  return {
    title: `${t.number} raised`,
    detail: `The ${CATEGORY_WORDS[t.category]} team's target for ${t.priority === "urgent" ? "an" : "a"} ${PRIORITY[t.priority][0].toLowerCase()} ticket is ${targetWords(t.sla.targetHours)}.`,
  };
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
