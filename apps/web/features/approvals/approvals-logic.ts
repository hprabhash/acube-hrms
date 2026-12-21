// Words and form checks for approval reminders, escalation and delegation (IMP-158/159; owner
// decision 2026-12-16 item 14, BR-APR-001). The server decides every value, date and right; this
// only says them and catches a form's mistakes before it is sent.
import type { Fail } from "@/lib/api-result";
import { reasonError } from "@/features/policy-settings/policy-settings-logic";

/** A day count as words: "After 2 working days", or "Off" for 0. */
export const daysWords = (n: number) => (n === 0 ? "Off" : `After ${n} working ${n === 1 ? "day" : "days"}`);

const whole = (v: string, max: number) => /^\d+$/.test(v.trim()) && Number(v) <= max;

/** The settings form's field errors: 0 to 30 and 0 to 60 whole working days, and escalation after
 * the reminder when both are on. */
export function settingsError(d: { reminderWorkingDays: string; escalationWorkingDays: string }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!whole(d.reminderWorkingDays, 30)) e.reminderWorkingDays = "Give 0 to 30 working days.";
  if (!whole(d.escalationWorkingDays, 60)) e.escalationWorkingDays = "Give 0 to 60 working days.";
  if (Object.keys(e).length === 0) {
    const r = Number(d.reminderWorkingDays);
    const x = Number(d.escalationWorkingDays);
    if (r > 0 && x > 0 && x <= r) e.escalationWorkingDays = "Escalate after the reminder: give more working days than the reminder's.";
  }
  return e;
}

export type DelegationDraft = { toUserId: string; startDate: string; endDate: string; reason: string };

/** The delegation form's field errors, against the company's today (YYYY-MM-DD). */
export function delegationError(d: DelegationDraft, today: string): Record<string, string> {
  const e: Record<string, string> = {};
  if (!d.toUserId) e.toUserId = "Choose who decides for you.";
  if (!d.startDate) e.startDate = "Pick a start date.";
  else if (d.startDate < today) e.startDate = "Start today or later.";
  if (!d.endDate) e.endDate = "Pick an end date.";
  else if (d.startDate && d.endDate < d.startDate) e.endDate = "End on or after the start date.";
  const r = reasonError(d.reason);
  if (r) e.reason = r;
  return e;
}

export type DelegationStatus = "scheduled" | "active" | "ended" | "cancelled";

export function delegationStatusLabel(s: DelegationStatus): string {
  switch (s) {
    case "scheduled":
      return "Scheduled";
    case "active":
      return "Active now";
    case "ended":
      return "Ended";
    default:
      return "Cancelled";
  }
}

/** A sentence for the delegation refusals the API names; null for the rest. */
export function delegationProblem(f: Fail): string | null {
  if (f.kind !== "conflict") return null;
  switch (f.code) {
    case "overlapping_delegation":
      return "You already delegate for some of these days. Cancel that delegation or pick other dates.";
    case "delegation_off":
      return "Your company has turned delegation off.";
    case "not_cancellable":
      return "This delegation has started, so it can no longer be cancelled.";
    default:
      return null;
  }
}

/** The marks on an inbox item: escalated to the caller, held for someone by delegation, overdue. */
export function inboxBadges(a: {
  actingAs?: "approver" | "escalated" | "delegate" | null;
  overdue?: boolean | null;
  delegatedBy?: { id?: string; displayName: string } | null;
  steps?: readonly { stepNumber: number; status: string; decidedBy?: { displayName: string } | null }[];
}): string[] {
  const out: string[] = [];
  // Z-31a (D-21): HR's second step says who approved the first.
  const first = a.steps?.find((s) => s.stepNumber === 1);
  if (a.steps?.some((s) => s.stepNumber > 1 && s.status === "pending") && first?.status === "approved" && first.decidedBy)
    out.push(`Second step: ${first.decidedBy.displayName} approved`);
  if (a.actingAs === "escalated") out.push("Escalated to you");
  if (a.actingAs === "delegate" && a.delegatedBy) out.push(`For ${a.delegatedBy.displayName}`);
  if (a.overdue) out.push("Overdue");
  return out;
}
