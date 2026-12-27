// Browser calls and form rules for Appraisals (IMP-183 on the IMP-182 API; owner decision 2026-12-16
// item 23; PERF-001): a simple yearly appraisal. HR opens a cycle; the employee writes a self-review;
// their manager rates them on the cycle's scale with comments; HR signs off; the employee sees the
// rating after the sign-off. No goals, OKRs or pay. Every answer goes through the shared result
// mapping; the API and the database check every rule again.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type Appraisal = Schemas["Appraisal"];
export type AppraisalStage = Schemas["AppraisalStage"];
export type AppraisalCycle = Schemas["AppraisalCycle"];
export type AppraisalCycleOverview = Schemas["AppraisalCycleOverview"];
export type AppraisalCycleDetail = Schemas["AppraisalCycleDetail"];
export type AppraisalCycleInput = Schemas["AppraisalCycleInput"];
export type AppraisalCycleUpdate = Schemas["AppraisalCycleUpdate"];
export type AppraisalRow = Schemas["AppraisalRow"];
export type AppraisalSettings = Schemas["AppraisalSettings"];
export type AppraisalSettingsPut = Schemas["AppraisalSettingsPut"];
export type AppraisalStageCounts = Schemas["AppraisalStageCounts"];

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const one = (appraisalId: string) => ({ path: { appraisalId } });
const cyc = (cycleId: string) => ({ path: { cycleId } });

// ---- An employee's ----
export const myAppraisals = (api: ApiClient) => call<Schemas["Appraisals"]>(() => api.GET("/me/appraisals"));
// Z-39c (KL-166): the employee's own draft, read by them alone.
export const saveSelfReviewDraft = (api: ApiClient, appraisalId: string, selfReview: string) =>
  call<Schemas["SelfReviewDraft"]>(() =>
    api.PUT("/me/appraisals/{appraisalId}/self-review-draft", { params: { path: { appraisalId } }, body: { selfReview } }),
  );
export const submitSelfReview = (api: ApiClient, appraisalId: string, selfReview: string, selfScore?: number) =>
  call<Appraisal>(() =>
    api.POST("/me/appraisals/{appraisalId}/self-review", { params: one(appraisalId), body: { selfReview, ...(selfScore ? { selfScore } : {}) } }),
  );

// ---- An appraiser's ----
export const teamAppraisals = (api: ApiClient) => call<Schemas["Appraisals"]>(() => api.GET("/team/appraisals"));
export const rateAppraisal = (api: ApiClient, appraisalId: string, rating: number, comments: string) =>
  call<Appraisal>(() => api.PUT("/team/appraisals/{appraisalId}/rating", { params: one(appraisalId), body: { rating, comments } }));

// ---- HR's ----
export const listCycles = (api: ApiClient) => call<Schemas["AppraisalCycles"]>(() => api.GET("/hr/appraisal-cycles"));
export const openCycle = (api: ApiClient, body: AppraisalCycleInput) =>
  call<AppraisalCycleOverview>(() => api.POST("/hr/appraisal-cycles", { params: { header: key() }, body }));
export const getCycle = (api: ApiClient, cycleId: string) =>
  call<AppraisalCycleDetail>(() => api.GET("/hr/appraisal-cycles/{cycleId}", { params: cyc(cycleId) }));
export const updateCycle = (api: ApiClient, cycleId: string, version: string, body: AppraisalCycleUpdate) =>
  call<AppraisalCycle>(() => api.PUT("/hr/appraisal-cycles/{cycleId}", { params: { ...cyc(cycleId), header: { "If-Match": version } }, body }));
export const closeCycle = (api: ApiClient, cycleId: string, version: string) =>
  call<AppraisalCycle>(() => api.POST("/hr/appraisal-cycles/{cycleId}/close", { params: { ...cyc(cycleId), header: { "If-Match": version } } }));
export const getHrAppraisal = (api: ApiClient, appraisalId: string) =>
  call<Appraisal>(() => api.GET("/hr/appraisals/{appraisalId}", { params: one(appraisalId) }));
export const signOff = (api: ApiClient, appraisalId: string) =>
  call<Appraisal>(() => api.POST("/hr/appraisals/{appraisalId}/sign-off", { params: one(appraisalId) }));
export const changeAppraiser = (api: ApiClient, appraisalId: string, appraiserEmployeeId: string) =>
  call<AppraisalRow>(() => api.PUT("/hr/appraisals/{appraisalId}/appraiser", { params: one(appraisalId), body: { appraiserEmployeeId } }));
// Z-39a (D-31 (3), (7)): add someone (or add them back) and take someone out, each with a reason.
export const addPerson = (api: ApiClient, cycleId: string, employeeId: string, reason: string) =>
  call<AppraisalRow>(() => api.POST("/hr/appraisal-cycles/{cycleId}/people", { params: cyc(cycleId), body: { employeeId, reason } }));
export const removePerson = (api: ApiClient, appraisalId: string, reason: string) =>
  call<AppraisalRow>(() => api.POST("/hr/appraisals/{appraisalId}/remove", { params: one(appraisalId), body: { reason } }));
// Z-39b (KL-166): remind those a cycle waits for, once a day per kind.
// UX-E-406 (D-80 (7)): with employeeIds, only those (a department's), each once a day whoever sends it.
export const remindCycle = (api: ApiClient, cycleId: string, kind: "self_review" | "rating", employeeIds?: string[]) =>
  call<Schemas["AppraisalRemindResult"]>(() => api.POST("/hr/appraisal-cycles/{cycleId}/remind", { params: cyc(cycleId), body: employeeIds ? { kind, employeeIds } : { kind } }));
// UX-E-413 (D-80 (7)): the appraiser reminds those they appraise whose self-review waits.
export const remindTeamSelfReviews = (api: ApiClient, employeeIds: string[]) =>
  call<Schemas["ReminderResult"]>(() => api.POST("/team/appraisals/reminders", { body: { employeeIds } }));
export const getSettings = (api: ApiClient) => call<AppraisalSettings>(() => api.GET("/appraisal-settings"));
export const saveSettings = (api: ApiClient, body: AppraisalSettingsPut, etag: string) =>
  call<AppraisalSettings>(() => api.PUT("/appraisal-settings", { params: { header: { "If-Match": etag } }, body }));

// ---- Words ----

/** The tabs of the employee's Appraisals page. */
export const APPRAISAL_TABS = [
  { id: "mine", label: "My appraisal", icon: "user" as const, href: "/appraisals" },
  { id: "team", label: "Team reviews", icon: "users" as const, href: "/appraisals/team" },
];

/** The stages in order, as the stage strip shows them. */
export const STAGES: { value: AppraisalStage; label: string }[] = [
  { value: "self_review", label: "Self-review" },
  { value: "manager_review", label: "Manager rating" },
  { value: "hr_review", label: "HR sign-off" },
  { value: "signed_off", label: "Complete" },
];
export const stageLabel = (s: AppraisalStage) => STAGES.find((x) => x.value === s)?.label ?? s;

/** A stage as a status pill's tone: done is approved, waiting is pending. */
export function stagePill(s: AppraisalStage): { status: string; label: string } {
  if (s === "signed_off") return { status: "approved", label: "Signed off" };
  if (s === "hr_review") return { status: "pending", label: "Waiting for HR" };
  if (s === "manager_review") return { status: "pending", label: "Waiting for rating" };
  return { status: "draft", label: "Waiting for self-review" };
}

/** "4 · Exceeded" for a rating on its cycle's scale. */
export const ratingLine = (rating: number, label: string) => `${rating} · ${label}`;

/** The rating options of a cycle's scale, best last. */
export const ratingOptions = (labels: readonly string[]) => labels.map((l, i) => ({ value: String(i + 1), label: `${i + 1} · ${l}` }));

// ---- Rules (the API checks again) ----

/** Why a self-review or comments are refused, or undefined. */
export function longTextError(text: string, what: string): string | undefined {
  const n = Array.from(text.trim()).length;
  if (n < 1) return `Write your ${what}.`;
  if (n > 4000) return `Keep your ${what} to 4,000 characters.`;
  return undefined;
}

const isDate = (d: string | null | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);

/** Adds days to an ISO date (calendar arithmetic, no time zone). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type CycleDates = { periodStart: string; periodEnd: string; selfReviewDue: string; managerReviewDue: string };

/** Why each date is refused, as the API checks them. */
export function cycleDateErrors(f: CycleDates, selfReview: boolean): Partial<Record<keyof CycleDates, string>> {
  const e: Partial<Record<keyof CycleDates, string>> = {};
  if (!isDate(f.periodStart)) e.periodStart = "Choose the first day of the period.";
  if (!isDate(f.periodEnd)) e.periodEnd = "Choose the last day of the period.";
  else if (isDate(f.periodStart) && (f.periodEnd < f.periodStart || f.periodEnd > addDays(f.periodStart, 731)))
    e.periodEnd = "End the period on or after its start, within two years.";
  if (selfReview && !isDate(f.selfReviewDue)) e.selfReviewDue = "Choose when self-reviews are due.";
  if (!isDate(f.managerReviewDue)) e.managerReviewDue = "Choose when ratings are due.";
  else if (selfReview && isDate(f.selfReviewDue) && f.managerReviewDue < f.selfReviewDue) e.managerReviewDue = "Make ratings due on or after the self-reviews.";
  return e;
}

/** Why the rating labels are refused: 3 to 10, 1 to 40 characters, different whatever the case. */
export function labelsError(labels: readonly string[]): string | undefined {
  const t = labels.map((l) => l.trim());
  if (t.length < 3 || t.length > 10) return "Give the scale 3 to 10 points.";
  if (t.some((l) => Array.from(l).length < 1 || Array.from(l).length > 40)) return "Give each point a label of 1 to 40 characters.";
  if (new Set(t.map((l) => l.toLowerCase())).size !== t.length) return "Give each point a different label.";
  return undefined;
}

/** Why a number of days is refused (1 to 90), or undefined. */
export function daysError(v: string): string | undefined {
  const n = Number(v);
  return /^\d{1,2}$/.test(v.trim()) && n >= 1 && n <= 90 ? undefined : "Choose 1 to 90 days.";
}

/** Why a reason is refused (Z-39a), as the API checks it. */
export function reasonError(text: string): string | undefined {
  const t = text.trim();
  if (!t) return "Give a reason.";
  if ([...t].length > 500) return "Keep the reason to 500 characters.";
  return undefined;
}

/** The minimum service in days, 0 to 365 (D-31 (1)). */
export function minServiceError(v: string): string | undefined {
  const n = Number(v);
  return /^\d{1,3}$/.test(v.trim()) && n >= 0 && n <= 365 ? undefined : "Choose 0 to 365 days.";
}

/** The reminder days, 0 to 30 (Z-39b). */
export function reminderDaysError(v: string): string | undefined {
  const n = Number(v);
  return /^\d{1,2}$/.test(v.trim()) && n >= 0 && n <= 30 ? undefined : "Choose 0 to 30 days.";
}

/** Messages for the API's refusals on these pages. */
export const CONFLICTS: Record<string, string> = {
  cycle_open: "Close the open appraisal cycle before opening another.",
  year_taken: "This year already has an appraisal cycle.",
  cycle_closed: "This appraisal cycle is closed: nothing in it changes.",
  self_review_closed: "This appraisal no longer takes a self-review.",
  self_review_pending: "Wait for the self-review, or until it is past due.",
  already_signed_off: "HR has signed this appraisal off.",
  already_rated: "This appraisal is rated: its appraiser no longer changes.",
  not_rated: "The appraiser has not rated this appraisal yet.",
  own_appraisal: "Another HR person handles your own appraisal.",
  own_rating: "Another HR person signs off an appraisal you rated.",
  setting_locked: "An org admin has locked the appraisals settings.",
  already_included: "This person is already in the cycle.",
  already_removed: "This person is already out of the cycle.",
  signed_off: "A signed-off appraisal stays in the cycle.",
  removed: "This person is out of the cycle: add them back first.",
  already_reminded: "They were reminded today already. You can remind them again tomorrow.",
  nobody_waiting: "Nobody you cover is waiting for this.",
};

// ---- The header card's stage strip, the HR figures and the department breakdown ----
// (Appraisals.dc.html `.ap-st` L1129-1133, CSS L870-893; hk() KPIs L2754; `.ap-fr` L897-903;
// Departments L2764.) Every figure is a count of the API's appraisals; nothing is estimated.

/** Whole days from one ISO date to another (calendar days, no time zone). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** "7 days left", "1 day left", "Due today" or "3 days overdue". */
export function daysLeftWords(today: string, due: string): string {
  const n = daysBetween(today, due);
  if (n > 1) return `${n} days left`;
  if (n === 1) return "1 day left";
  if (n === 0) return "Due today";
  return `${-n} ${n === -1 ? "day" : "days"} overdue`;
}

export type StageCell = {
  value: AppraisalStage;
  label: string;
  sub: string;
  /** The stage's due date, or null when the cycle sets none. */
  due: string | null;
  state: "done" | "now" | "later";
  /** The track's fill, 0 to 100: the share of the people past this stage (0 for one person's). */
  progress: number;
  words: string;
};

const STAGE_SUBS: Record<AppraisalStage, string> = {
  self_review: "Employees write their self-review",
  manager_review: "Appraisers rate on the cycle's scale",
  hr_review: "HR signs each appraisal off",
  signed_off: "Employees see their rating",
};

/** The counts at each stage, from a list of appraisals (the appraiser's view). */
export function countStages(list: readonly { stage: AppraisalStage }[]): AppraisalStageCounts {
  const n = (s: AppraisalStage) => list.filter((a) => a.stage === s).length;
  return { total: list.length, selfReview: n("self_review"), managerReview: n("manager_review"), hrReview: n("hr_review"), signedOff: n("signed_off") };
}

/**
 * The four stages for the header card. One person's appraisal (`stage`) marks its own stage as now;
 * a group's (`counts`) marks the earliest stage anyone is still at, and fills each track with the
 * share of the people past it.
 */
export function stageCells(o: {
  cycle: Pick<AppraisalCycle, "selfReviewEnabled" | "selfReviewDue" | "managerReviewDue">;
  today: string;
  stage?: AppraisalStage;
  counts?: AppraisalStageCounts;
}): StageCell[] {
  const stages = o.cycle.selfReviewEnabled ? STAGES : STAGES.filter((s) => s.value !== "self_review");
  const at: Record<AppraisalStage, number> = { self_review: 0, manager_review: 1, hr_review: 2, signed_off: 3 };
  const c = o.counts;
  const inStage = (s: AppraisalStage) => (c ? [c.selfReview, c.managerReview, c.hrReview, c.signedOff][at[s]]! : 0);
  const past = (s: AppraisalStage) => (c ? [c.selfReview, c.managerReview, c.hrReview, c.signedOff].slice(at[s] + 1).reduce((x, y) => x + y, 0) : 0);
  let now: AppraisalStage | null;
  if (o.stage) now = o.stage === "signed_off" ? null : o.stage;
  else now = c && c.total > 0 ? (stages.find((s) => s.value !== "signed_off" && inStage(s.value) > 0)?.value ?? null) : (stages[0]?.value ?? null);
  const nowAt = now ? at[now] : 99;
  return stages.map((s) => {
    const due = s.value === "self_review" ? (o.cycle.selfReviewDue ?? null) : s.value === "manager_review" ? o.cycle.managerReviewDue : null;
    const state = at[s.value] < nowAt ? "done" : at[s.value] === nowAt ? "now" : "later";
    const progress = state === "done" ? 100 : state === "now" && c && c.total > 0 ? Math.round((past(s.value) / c.total) * 100) : 0;
    const words = state === "done" ? "Done" : state === "later" ? "Not started" : due && o.today ? daysLeftWords(o.today, due) : "In progress";
    return { value: s.value, label: s.label, sub: STAGE_SUBS[s.value], due, state, progress, words };
  });
}

/** Whole per cent of a part, 0 when there is no whole. */
export const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Self-reviews in (past the self-review stage) and ratings in (past the manager's). */
export function doneCounts(c: AppraisalStageCounts) {
  return { selfReviews: c.total - c.selfReview, ratings: c.hrReview + c.signedOff };
}

export type DepartmentRow = {
  department: string;
  eligible: number;
  selfReviews: number;
  ratings: number;
  /** UX-E-406: whose self-review waits, and whose rating waits (their appraisers are reminded). */
  waitingSelf: string[];
  waitingRating: string[];
};

/** The appraisals in the cycle by the department they are appraised in (removed ones left out). */
export function departmentRows(rows: readonly Pick<AppraisalRow, "employee" | "stage" | "removed">[]): DepartmentRow[] {
  const by = new Map<string, DepartmentRow>();
  for (const r of rows) {
    if (r.removed) continue;
    const name = r.employee.department || "No department";
    const d = by.get(name) ?? { department: name, eligible: 0, selfReviews: 0, ratings: 0, waitingSelf: [], waitingRating: [] };
    d.eligible += 1;
    if (r.stage === "self_review") d.waitingSelf.push(r.employee.employeeId);
    if (r.stage === "manager_review") d.waitingRating.push(r.employee.employeeId);
    if (r.stage !== "self_review") d.selfReviews += 1;
    if (r.stage === "hr_review" || r.stage === "signed_off") d.ratings += 1;
    by.set(name, d);
  }
  return [...by.values()].sort((a, b) => a.department.localeCompare(b.department));
}
