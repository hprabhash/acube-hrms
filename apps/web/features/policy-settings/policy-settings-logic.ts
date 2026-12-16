// Words for Admin › Policy settings (IMP-152). The server decides every value, date and right; this
// only says them.
import { formatDate, formatDateTime } from "@/features/security/format";
import type { PolicySetting, PolicySettingVersion } from "./policy-settings-client";

/** "1 Dec 2026" for a calendar date (no time zone shift). */
export const dayLabel = (d: string) => formatDate(`${d}T00:00:00Z`, "UTC");

/** The day after a calendar date, as YYYY-MM-DD. */
export function dayAfter(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

/** When the current values apply: from the start (the baseline) or from a date. */
export function appliesFrom(from: string | null | undefined): string {
  return from ? `From ${dayLabel(from)}` : "From the start";
}

/** Who made the current version and when, or that it is the default. */
export function changedLine(p: Pick<PolicySetting, "version" | "changedBy" | "changedAt">, timeZone: string): string {
  if (p.version === 0) return "Built-in default, never changed";
  if (!p.changedBy) return "Default, not changed by anyone in the company";
  return p.changedAt ? `Changed by ${p.changedBy} on ${formatDateTime(p.changedAt, timeZone)}` : `Changed by ${p.changedBy}`;
}

/** The closed-period line: changes never rewrite a closed period. The leave policy (a leave-year
 * area, IMP-154) is closed by a closed leave year or an approved payroll month; timesheets by the
 * weeks that have started (IMP-160). */
export function closedLine(closedThrough: string | null | undefined, area?: string): string | null {
  if (!closedThrough) return null;
  // Timesheets (IMP-160): a week follows the rules in force when it started.
  if (area === "timesheets")
    return `Weeks up to ${dayLabel(closedThrough)} have started: changes apply to weeks from ${dayLabel(dayAfter(closedThrough))}.`;
  const what = area === "leave_policy" ? "A closed leave year or approved payroll runs" : "Payroll is approved";
  return `${what} up to ${dayLabel(closedThrough)}: changes apply from ${dayLabel(dayAfter(closedThrough))}.`;
}

/** The lock, with who set it and why. */
export function lockLine(lock: PolicySetting["lock"]): string {
  return lock ? `Locked by ${lock.lockedBy}: ${lock.reason}` : "Not locked";
}

/** A store field name as words: "grace_minutes" → "Grace minutes". */
export function fieldLabel(key: string): string {
  const words = key.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
}

/** A stored value as words. */
export function valueWords(v: unknown): string {
  if (v === null || v === undefined || v === "") return "Not set";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) {
    if (!v.length) return "None";
    // The rows of a table the area covers (shifts, leave types, salary components): by name.
    if (v.every((x) => x !== null && typeof x === "object" && !Array.isArray(x))) {
      const names = v.map((x) => (x as Record<string, unknown>).name ?? (x as Record<string, unknown>).code);
      return names.every((n) => typeof n === "string") ? names.join(", ") : `${v.length} ${v.length === 1 ? "entry" : "entries"}`;
    }
    return v.map(valueWords).join(", ");
  }
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** A version's values as label and words, in the store's order. */
export function versionRows(v: Pick<PolicySettingVersion, "values">): { label: string; value: string }[] {
  return Object.entries(v.values ?? {}).map(([k, x]) => ({ label: fieldLabel(k), value: valueWords(x) }));
}

/** The reason rule shared by lock and unlock: 3 to 500 characters once trimmed. */
export const reasonError = (reason: string) => {
  const n = [...reason.trim()].length;
  return n < 3 || n > 500 ? "Give a reason, in 3 to 500 characters." : undefined;
};
