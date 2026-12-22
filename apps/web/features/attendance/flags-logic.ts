// Words for the half-day and "Absent?" flags (IMP-157; owner decision 2026-12-16 items 2 and 3;
// BR-ATT-001 provisional defaults). The server flags the days and decides every refusal; this only
// says them. Nothing is deducted until HR confirms a flag as loss of pay.
import type { Fail } from "@/lib/api-result";
import type { AttendanceFlag, DayFlag } from "./attendance-client";

/** Minutes as the rule reads them: "4 h 30 m", "5 h", "45 m". */
export function hm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} m`;
  return m === 0 ? `${h} h` : `${h} h ${m} m`;
}

/** The half-day threshold typed in hours (quarter hours, 0 to 12; 0 turns the flag off) as
 * minutes, or null when it is not one. */
export function thresholdMinutes(hours: string): number | null {
  const v = hours.trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(v)) return null;
  const minutes = Number(v) * 60;
  if (minutes > 720 || minutes % 15 !== 0) return null;
  return minutes;
}

/** A day's flag in a sentence, for the employee's and HR's day detail. */
export function dayFlagWords(f: DayFlag): string {
  if (f.status === "dismissed") return "Flag dismissed by HR";
  if (f.status === "confirmed_lop")
    return `Loss of pay, confirmed by HR: ${f.kind === "absent" ? "absent" : f.kind === "missed_check_out" ? "missed check-out" : "half day"}`;
  if (f.kind === "missed_check_out") return "Missed check-out? Flagged for HR to confirm";
  return f.kind === "absent" ? "Absent? Flagged for HR to confirm" : "Half day? Flagged for HR to review";
}

/** A day's flag as a short chip for the calendar; none once dismissed. */
export function dayFlagChip(f: DayFlag): string | null {
  if (f.status === "dismissed") return null;
  if (f.status === "confirmed_lop") return "Loss of pay";
  if (f.kind === "missed_check_out") return "Missed check-out?";
  return f.kind === "absent" ? "Absent?" : "Half day?";
}

/** What a queue row's flag is. */
export function flagWords(f: Pick<AttendanceFlag, "kind" | "workedMinutes">): string {
  if (f.kind === "missed_check_out") return "Missed check-out · checked in, never out, not corrected";
  return f.kind === "absent" ? "Absent? · no check-in and no leave" : `Half day · ${hm(f.workedMinutes)} worked`;
}

/** A sentence for a refused decision, or null for the shared message. */
export function flagProblem(r: Fail): string | null {
  if (r.kind === "conflict" && r.code === "period_closed") return "The payroll for this month is approved: its decided flags can no longer change.";
  if (r.kind === "conflict" && r.code === "flag_outdated")
    return "This day has changed since it was flagged (leave, work from home or a correction). The list is reloaded.";
  if (r.kind === "forbidden") return "You cannot decide on your own flag, or on someone outside your attendance access.";
  if (r.kind === "invalid") return "Give a reason of 3 to 500 characters.";
  return null;
}
