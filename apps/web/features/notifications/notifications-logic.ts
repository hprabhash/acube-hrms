// The rules behind the notification screens (IMP-136; Notifications.dc.html L2032-2045): the
// categories and tabs, day groups and times in the company's time zone, the call to action per
// link, the confirmation words, the email template checks (the API's allow-list and the
// contract's lengths) and preview, and a sentence for every refusal the endpoints answer.
import { failMessage, type Fail } from "@/lib/api-result";

export type Category = "approvals" | "payroll" | "system" | "announcements" | "helpdesk";

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: "approvals", label: "Approvals" },
  { id: "payroll", label: "Payroll" },
  { id: "system", label: "System" },
  { id: "announcements", label: "Announcements" },
  { id: "helpdesk", label: "Help desk" },
];
export const categoryLabel = (c: string) => CATEGORIES.find((x) => x.id === c)?.label ?? c;

export type Tab = "all" | "unread" | Category;
export const TABS: { id: Tab; label: string }[] = [{ id: "all", label: "All" }, { id: "unread", label: "Unread" }, ...CATEGORIES];

// ---- Days and times ----

const ymd = (at: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/** Today in the company's time zone, as YYYY-MM-DD. */
export const todayIn = (timeZone: string, now: Date = new Date()) => ymd(now, timeZone);

function dayBefore(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! - 1)).toISOString().slice(0, 10);
}

type Day = "Today" | "Yesterday" | "Earlier";
function dayOf(iso: string, today: string, timeZone: string): Day {
  const d = ymd(new Date(iso), timeZone);
  return d === today ? "Today" : d === dayBefore(today) ? "Yesterday" : "Earlier";
}

/** The design's groups in order, each in data order; empty groups are left out (L2040). */
export function groupByDay<T extends { createdAt: string }>(items: readonly T[], today: string, timeZone: string) {
  const groups: { label: Day; items: T[] }[] = [
    { label: "Today", items: [] },
    { label: "Yesterday", items: [] },
    { label: "Earlier", items: [] },
  ];
  for (const n of items) groups.find((g) => g.label === dayOf(n.createdAt, today, timeZone))!.items.push(n);
  return groups.filter((g) => g.items.length > 0);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const hhmm = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
function dateWords(iso: string, today: string, timeZone: string) {
  const d = ymd(new Date(iso), timeZone);
  const words = `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
  return d.slice(0, 4) === today.slice(0, 4) ? words : `${words} ${d.slice(0, 4)}`;
}

/** The page's time: "10:05" today, "Yesterday, 17:42", then "27 Nov" (L2018-2027). */
export function whenLabel(iso: string, today: string, timeZone: string): string {
  const day = dayOf(iso, today, timeZone);
  if (day === "Today") return hhmm(iso, timeZone);
  if (day === "Yesterday") return `Yesterday, ${hhmm(iso, timeZone)}`;
  return dateWords(iso, today, timeZone);
}

/** The dashboard card's time: "Today, 10:05", "Yesterday", then "27 Nov" (Main.dc.html L1681-1683). */
export function cardWhen(iso: string, today: string, timeZone: string): string {
  const day = dayOf(iso, today, timeZone);
  if (day === "Today") return `Today, ${hhmm(iso, timeZone)}`;
  if (day === "Yesterday") return "Yesterday";
  return dateWords(iso, today, timeZone);
}

/** Whether an instant falls in the company's last `days` days, today included. */
export function withinDays(iso: string, today: string, timeZone: string, days: number): boolean {
  let first = today;
  for (let i = 1; i < days; i++) first = dayBefore(first);
  return ymd(new Date(iso), timeZone) >= first;
}

// ---- Words ----

// The call to action by the screen a notification opens (the catalogue's links, 00060).
const CTA: Record<string, string> = {
  "/team/approvals": "Review",
  "/leave": "View leave",
  "/attendance": "View attendance",
  "/timesheets": "Open timesheet",
  "/reimbursements": "View claim",
  "/payroll/reimbursements": "Review claims",
  "/payroll": "Open payroll runs",
  "/me/payroll": "View payslips",
  "/loans": "View loans",
  "/me/assets": "View assets",
  "/hr/exits": "Open exits",
  "/me/profile/separation": "View separation",
  "/onboarding": "Open checklist",
  "/holidays": "See holidays",
  "/announcements": "Read announcement",
  "/policies": "Read policy",
  "/appraisals": "Open appraisal",
  "/appraisals/team": "Rate",
  "/helpdesk": "View ticket",
  "/helpdesk/queue": "Open queue",
  "/me/profile/security": "Open security",
  "/admin/users": "Open users",
  "/reports/saved": "Open saved reports",
};
export const ctaLabel = (path: string) => CTA[path.split(/[?#]/)[0]!] ?? "Open";

/** The "Mark all as read" confirmation; the design's "1 notifications" is pluralised here. */
export function markedMessage(n: number): string {
  if (n === 0) return "Nothing was unread";
  return `${n} ${n === 1 ? "notification" : "notifications"} marked as read`;
}

// ---- Email templates ----

export const PLACEHOLDERS = ["{first_name}", "{company}", "{link}"] as const;
const PLACEHOLDER_RE = /\{(first_name|company|link)\}/g;
const ONLY_PLACEHOLDERS = "Use only the placeholders {first_name}, {company} and {link}.";
const SUBJECT_MAX = 150;
const INTRO_MAX = 1000;
const INTRO_TAB = "Remove the tab from the opening line.";
const REQUIRED = { subject: "Enter a subject.", intro: "Enter an opening line." };
const TOO_LONG = { subject: "Keep the subject to 150 characters.", intro: "Keep the opening line to 1,000 characters." };

export type TemplateText = { subject: string; intro: string };

/** The API's checks (activity/notifications.go checkTemplateText) and the contract's lengths. */
export function checkTemplate(t: TemplateText): Partial<Record<keyof TemplateText, string>> {
  const out: Partial<Record<keyof TemplateText, string>> = {};
  for (const key of ["subject", "intro"] as const) {
    const s = t[key];
    if (s.trim() === "") out[key] = REQUIRED[key];
    else if (/[{}]/.test(s.replace(PLACEHOLDER_RE, ""))) out[key] = ONLY_PLACEHOLDERS;
    else if (key === "subject" && /[\t\r\n]/.test(s)) out[key] = "A subject is one line.";
    else if (key === "intro" && s.includes("\t")) out[key] = INTRO_TAB;
    else if ([...s].length > (key === "subject" ? SUBJECT_MAX : INTRO_MAX)) out[key] = TOO_LONG[key];
  }
  return out;
}

export type Segment = { text: string; placeholder?: true };

/** The text with each placeholder filled from the sample and marked, for the preview. */
export function previewSegments(text: string, sample: Record<"first_name" | "company" | "link", string>): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const m of text.matchAll(PLACEHOLDER_RE)) {
    if (m.index! > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: sample[m[1] as keyof typeof sample], placeholder: true });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

// ---- Refusals ----

const NO_CATEGORY = "That category doesn't exist. Choose Approvals, Payroll, System, Announcements or Help desk.";

function fieldSentence(pointer: string, code: string): string | undefined {
  const last = pointer.split("/").at(-1) ?? "";
  if (last === "category") return NO_CATEGORY;
  if (pointer.startsWith("data/")) {
    if (last === "enabled" && code === "mandatory") return "In-app notifications are always on and can't be turned off.";
    if (last === "channel") return "Email is chosen per category, not per notification.";
    if (last === "notificationType") return "That notification no longer exists. Refresh the page.";
  }
  if (pointer.startsWith("templates/")) {
    if (last === "notificationType") return "That email no longer exists. Refresh the page.";
    if (last === "enabled" && code === "mandatory") return "This email is mandatory and can't be turned off.";
    if (last === "subject" || last === "intro") {
      if (code === "placeholder") return ONLY_PLACEHOLDERS;
      // The API refuses a tab in either field and a line break only in the subject (Codex Low).
      if (code === "line_break") return last === "subject" ? "Remove the tab or line break: a subject is one line." : INTRO_TAB;
      if (code === "required" || code === "too_short") return REQUIRED[last];
      if (code === "too_long") return TOO_LONG[last];
    }
  }
  return undefined;
}

/** One sentence for a refusal of the notification endpoints. */
export function notificationRefusal(f: Fail): string {
  if (f.kind === "invalid") {
    for (const [pointer, code] of Object.entries(f.fields)) {
      const s = fieldSentence(pointer, code);
      if (s) return s;
    }
    return failMessage(f);
  }
  if (f.kind === "forbidden") return "Notification settings need the organisation settings permission for all branches.";
  return failMessage(f);
}

/** The design's subject icons (Notifications.dc.html items), chosen from the screen a notification
 * opens; null keeps the category's icon (UX-A-041). Whole path segments only. */
export type SubjectIcon = "sheet" | "cal" | "clock" | "laptop" | "book" | "rupee" | "approve" | "shield" | "star" | "user";
const SUBJECTS: [string[], SubjectIcon][] = [
  [["/team/approvals", "/admin/approvals"], "approve"],
  [["/timesheets", "/team/timesheets"], "sheet"],
  [["/leave", "/team/leave", "/hr/leave", "/holidays"], "cal"],
  [["/attendance", "/team/attendance"], "clock"],
  [["/me/assets", "/assets"], "laptop"],
  [["/policies", "/hr/policies"], "book"],
  [["/me/payroll", "/payroll", "/loans", "/reimbursements"], "rupee"],
  [["/me/profile/security", "/audit"], "shield"],
  [["/appraisals", "/hr/appraisals"], "star"],
  [["/onboarding", "/hr/exits", "/me/profile"], "user"],
];
export function subjectIcon(linkPath: string | null): SubjectIcon | null {
  if (!linkPath) return null;
  const path = linkPath.split(/[?#]/)[0]!;
  for (const [prefixes, icon] of SUBJECTS) {
    if (prefixes.some((p) => path === p || path.startsWith(`${p}/`))) return icon;
  }
  return null;
}
