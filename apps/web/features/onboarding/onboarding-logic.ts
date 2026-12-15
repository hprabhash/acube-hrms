// Onboarding's words and checks (HR-006; IMP-122; Onboarding.dc.html, DESIGN_SPEC_ONBOARDING.md).
// Every figure comes from the API (IMP-121): readiness, the attention list and the counts are
// computed there with the company's thresholds; this file only words them. The form checks are
// the design's required-field messages (L1994) plus what the API refuses anyway (an email, a CTC
// above zero), so a person hears about them before sending.
import type { Attention, Card, Group, Owner, Readiness, Stage, JoinerInput } from "./onboarding-client";

// ---- Dates (calendar dates as YYYY-MM-DD; no time zone is involved) ----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const parts = (d: string) => d.split("-").map(Number) as [number, number, number];
const weekday = (d: string) => {
  const [y, m, dd] = parts(d);
  return new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
};

/** "7 Dec". */
export const dayMonth = (d: string) => `${parts(d)[2]} ${MONTHS[parts(d)[1] - 1]}`;
/** "7 Dec 2026". */
export const fullDay = (d: string) => `${dayMonth(d)} ${parts(d)[0]}`;
/** The calendar's date tile (L1138). */
export const dateTile = (d: string) => ({ day: String(parts(d)[2]), month: MONTHS[parts(d)[1] - 1]! });
/** "Monday, 7 December" (L1173). */
export const longDay = (d: string) => `${DAYS[weekday(d)]}, ${parts(d)[2]} ${LONG_MONTHS[parts(d)[1] - 1]}`;
/** "Mon 7 Dec" (L1186). */
export const shortDay = (d: string) => `${DAYS[weekday(d)]!.slice(0, 3)} ${dayMonth(d)}`;
/** "December", for "Joining in December" (L2107). */
export const monthName = (d: string) => LONG_MONTHS[parts(d)[1] - 1]!;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The countdown chip (when(), L2112; joined cards L2117). A date that passed without joining
 * is a project addition: the design drew only joined people there. */
export function countdown(c: Pick<Card, "stage" | "joiningDate" | "daysToJoining">): string {
  if (c.stage === "joined") return `Joined ${dayMonth(c.joiningDate)}`;
  const n = c.daysToJoining;
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Due yesterday";
  if (n < 0) return `Due ${-n} days ago`;
  return `In ${n} days`;
}

// ---- Stages and readiness ----

export type Tone = "error" | "warning" | "info" | "success" | "neutral" | "primary";

/** The board's columns (COLS, L2095): the joined column holds the last 7 days' joiners. */
export const COLUMNS: Record<Exclude<Stage, "withdrawn">, string> = {
  offer_accepted: "Offer accepted",
  documents: "Documents",
  it_setup: "IT setup",
  joined: "Joined this week",
};

/** A joiner's stage on their record (L2131); "Withdrawn" is a project addition. */
export const STAGE: Record<Stage, [string, Tone]> = {
  offer_accepted: ["Offer accepted", "info"],
  documents: ["Documents", "warning"],
  it_setup: ["IT setup", "info"],
  joined: ["Joined", "success"],
  withdrawn: ["Withdrawn", "neutral"],
};

/** RT (L2114); withdrawn is a project addition. */
export const READINESS: Record<Readiness, [string, Tone]> = {
  at_risk: ["At risk", "error"],
  behind: ["Behind", "warning"],
  on_track: ["On track", "info"],
  joined: ["Joined", "success"],
  withdrawn: ["Withdrawn", "neutral"],
};

/** "Engineer · Chennai HQ" (the design's role line, L2094). */
export const roleWords = (c: Pick<Card, "designation" | "branch">) => [c.designation.name, c.branch.name].filter(Boolean).join(" · ");

/** The board card's three bars (EX, L2109), by the API's groups. */
export const BAR_WORDS: Record<Group, string> = { documents: "Docs", payroll: "Payroll", day_one: "Day one" };
/** The checklist's group headings (CHECK, L2096-2098). */
export const GROUP_WORDS: Record<Group, string> = { documents: "Documents", payroll: "Payroll & personal", day_one: "Before day one" };
/** Who ticks an item, for the joiner ("You", L1179) and for HR. */
export const OWNER_FOR_JOINER: Record<Owner, string> = { joiner: "You", hr: "HR", it: "IT" };
export const OWNER_FOR_HR: Record<Owner, string> = { joiner: "Joiner", hr: "HR", it: "IT" };

export function nextWords(k: { nextJoiningDate: string | null; nextJoiningCount: number }): string {
  return k.nextJoiningDate ? `Next: ${dayMonth(k.nextJoiningDate)} · ${plural(k.nextJoiningCount, "person", "people")}` : "Nobody due yet";
}

// ---- Needs your attention (built from the API's kinds) ----

export type AttentionRow = { tone: Tone; icon: "alert" | "laptop" | "user" | "file"; title: string; detail: string; action: "remind" | "assign" | "open" };

const joinsIn = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : n < 0 ? `was due ${-n} ${n === -1 ? "day" : "days"} ago` : `in ${n} days`);

/** One row of "Needs your attention" (L1146). Remind and Assign need onboarding.manage; anyone
 * else opens the record. */
export function attentionRow(a: Attention, manages: boolean): AttentionRow {
  const name = a.employee.displayName;
  const row = (r: AttentionRow): AttentionRow => (manages || r.action === "open" ? r : { ...r, action: "open" });
  switch (a.kind) {
    case "joiner_items_pending":
      return row({
        tone: "error",
        icon: "alert",
        title: a.daysToJoining < 0 ? `${name}'s joining ${joinsIn(a.daysToJoining)}` : `${name} joins ${joinsIn(a.daysToJoining)}`,
        detail: `${a.pending} of their items ${a.pending === 1 ? "is" : "are"} still pending`,
        action: "remind",
      });
    case "it_items_pending":
      return row({ tone: "warning", icon: "laptop", title: `${name}'s IT setup isn't done`, detail: `${plural(a.pending, "IT item")} pending · joins ${dayMonth(a.joiningDate)}`, action: "open" });
    case "no_buddy":
      return row({ tone: "info", icon: "user", title: `${name} has no buddy`, detail: `Joins ${dayMonth(a.joiningDate)}`, action: "assign" });
    default:
      return row({ tone: "warning", icon: "file", title: `${name} has a blocker`, detail: a.note ?? "", action: "open" });
  }
}

// ---- The add form (L2136-2140) ----

export type JoinerDraft = {
  firstName: string;
  lastName: string;
  personalEmail: string;
  designationId: string;
  departmentId: string;
  branchId: string;
  reportingManagerId: string;
  buddyEmployeeId: string;
  joiningDate: string;
  ctc: string;
  sendWelcomeEmail: boolean;
};
export type JoinerField = Exclude<keyof JoinerDraft, "sendWelcomeEmail">;
export type JoinerErrors = Partial<Record<JoinerField, string>>;

export const JOINER_LABELS: Record<JoinerField, string> = {
  firstName: "First name",
  lastName: "Last name",
  personalEmail: "Personal email",
  designationId: "Designation",
  departmentId: "Department",
  branchId: "Branch",
  reportingManagerId: "Reporting manager",
  buddyEmployeeId: "Buddy",
  joiningDate: "Joining date",
  ctc: "Annual CTC offered",
};

/** Form order, for the checks and the first-error focus. */
const ORDER: JoinerField[] = ["firstName", "lastName", "personalEmail", "designationId", "departmentId", "ctc", "joiningDate", "branchId", "reportingManagerId", "buddyEmployeeId"];
const REQUIRED: JoinerField[] = ORDER.filter((f) => f !== "buddyEmployeeId");

export const emptyJoiner = (branchId: string): JoinerDraft => ({
  firstName: "",
  lastName: "",
  personalEmail: "",
  designationId: "",
  departmentId: "",
  branchId,
  reportingManagerId: "",
  buddyEmployeeId: "",
  joiningDate: "",
  ctc: "",
  sendWelcomeEmail: true,
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AMOUNT = /^\d{1,10}(\.\d{1,2})?$/;
const CTC_WORDS = "Enter the annual CTC in rupees, above zero.";
const plainAmount = (s: string) => s.replace(/[,\s₹]/g, "");

export function joinerErrors(d: JoinerDraft): JoinerErrors {
  const e: JoinerErrors = {};
  for (const f of REQUIRED) if (!d[f].trim()) e[f] = `${JOINER_LABELS[f]} is required.`;
  if (!e.personalEmail && !EMAIL.test(d.personalEmail.trim())) e.personalEmail = "Enter a valid email address.";
  const ctc = plainAmount(d.ctc);
  if (!e.ctc && (!AMOUNT.test(ctc) || !/[1-9]/.test(ctc))) e.ctc = CTC_WORDS;
  return e;
}

export function toJoinerInput(d: JoinerDraft): JoinerInput {
  return {
    firstName: d.firstName.trim(),
    lastName: d.lastName.trim(),
    personalEmail: d.personalEmail.trim(),
    designationId: d.designationId,
    departmentId: d.departmentId,
    branchId: d.branchId,
    reportingManagerId: d.reportingManagerId,
    buddyEmployeeId: d.buddyEmployeeId || null,
    joiningDate: d.joiningDate,
    ctcOffered: plainAmount(d.ctc),
    sendWelcomeEmail: d.sendWelcomeEmail,
  };
}

const POINTER: Record<string, JoinerField> = {
  firstName: "firstName",
  lastName: "lastName",
  personalEmail: "personalEmail",
  designationId: "designationId",
  departmentId: "departmentId",
  branchId: "branchId",
  reportingManagerId: "reportingManagerId",
  buddyEmployeeId: "buddyEmployeeId",
  joiningDate: "joiningDate",
  ctcOffered: "ctc",
};

/** The API's 422 answers (writes.go CreateOnboarding) on their fields, in its words. */
export function joinerServerErrors(fields: Record<string, string>): JoinerErrors {
  const e: JoinerErrors = {};
  for (const [pointer, code] of Object.entries(fields)) {
    const f = POINTER[pointer];
    if (!f) continue;
    e[f] =
      f === "joiningDate"
        ? "Choose a date from 30 days ago to a year ahead."
        : f === "ctc"
          ? CTC_WORDS
          : f === "personalEmail"
            ? "Enter a valid email address."
            : f === "firstName" || f === "lastName"
              ? `Enter a ${JOINER_LABELS[f].toLowerCase()} of up to 100 characters.`
              : f === "branchId" && code === "not_covered"
                ? "Choose a branch you onboard for."
                : f === "reportingManagerId"
                  ? "Choose a manager who has joined and not left."
                  : f === "buddyEmployeeId"
                    ? "Choose a buddy who has joined and not left."
                    : "Choose an active one from the list.";
  }
  return e;
}

// ---- The edit form (buddy, blocker, joining date; PUT /hr/onboarding/{id}) ----

export type UpdateDraft = { buddyEmployeeId: string; blockerNote: string; joiningDate: string };
export type UpdateErrors = Partial<Record<keyof UpdateDraft, string>>;

export function updateErrors(d: UpdateDraft): UpdateErrors {
  const e: UpdateErrors = {};
  if (!d.joiningDate) e.joiningDate = "Joining date is required.";
  if (Array.from(d.blockerNote.trim()).length > 200) e.blockerNote = "Keep the note to 200 characters.";
  return e;
}

export function updateServerErrors(fields: Record<string, string>): UpdateErrors {
  const e: UpdateErrors = {};
  if (fields.joiningDate) e.joiningDate = "Choose a date from 30 days ago to a year ahead.";
  if (fields.blockerNote) e.blockerNote = "Keep the note to 200 characters.";
  if (fields.buddyEmployeeId) e.buddyEmployeeId = fields.buddyEmployeeId === "self" ? "A joiner is not their own buddy." : "Choose a buddy who has joined and not left.";
  return e;
}

/** What a reminder does (IMP-135, IMP-136): a notification to a joiner who can sign in; nothing to the personal address. */
export const REMINDED = "A joiner who can sign in gets a notification; nothing is emailed to their personal address yet.";
