"use client";
// Z-52a (KL-121; IMP-361): when a settings change applies, on the owning screen's save: now, or
// from a later day. A later day is sent as the Effective-From header; the server keeps the change
// and applies it that day. The day is after today and after the closed period, within a year: the
// server checks it again.
import { useId, useState, type ReactNode } from "react";
import { inputClass } from "@/components/app/kit";
import type { Result } from "@/lib/api-result";
import { dayAfter, dayLabel } from "./policy-settings-logic";
import { todayIn } from "@/features/notifications/notifications-logic";

function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** The first day a change may be dated from: tomorrow, or the day after the closed period. */
export function firstDay(today: string, closedThrough: string | null | undefined): string {
  const tomorrow = dayAfter(today);
  const afterClosed = closedThrough ? dayAfter(closedThrough) : tomorrow;
  return afterClosed > tomorrow ? afterClosed : tomorrow;
}

/** The last day: a year and a day ahead, as the server allows (366 days). */
export const lastDay = (today: string) => addDays(today, 366);

/** Why the chosen day cannot be used, or undefined ("" is now). */
export function applyFromError(value: string, today: string, closedThrough: string | null | undefined): string | undefined {
  if (!value) return undefined;
  if (value <= today) return "Choose a day after today.";
  if (closedThrough && value <= closedThrough) return `Choose a day after ${dayLabel(closedThrough)}, when the closed period ends.`;
  if (value > lastDay(today)) return "Choose a day within a year.";
  return undefined;
}

/** The request header for the chosen day: none for now. */
export const effectiveFromHeader = (value: string): Record<string, string> => (value ? { "Effective-From": value } : {});

const DATED_WORDS: Record<string, string> = {
  date: "Choose a day after today and after the closed period, at most a year ahead.",
  format: "Choose a day after today and after the closed period, at most a year ahead.",
  lists_now: "Only the settings themselves can be dated ahead. Lists such as types, shifts or components change from today.",
  unchanged: "Nothing changes: these are the values in force.",
  first_save: "Save these settings once to apply now; after that a change can be dated ahead.",
  not_schedulable: "This change cannot be dated ahead.",
};

/** The words for a refusal of a change dated ahead (Z-52a), or null for any other answer. */
export function datedRefusal(r: Result<unknown>): string | null {
  if (r.kind === "conflict" && r.code === "scheduled_change_exists")
    return "A change is already dated for that day. Cancel it on Admin › Policy settings, or choose another day.";
  if (r.kind === "invalid") {
    const code = r.fields[""] ?? r.fields["Effective-From"];
    if (code && DATED_WORDS[code]) return DATED_WORDS[code];
  }
  return null;
}

/** An owning screen's dated save (Z-52b): the day chosen, when the area takes one. */
export type Dated = {
  /** The day to send ("" for now, or when the area takes no day). */
  from: string;
  /** Why the chosen day cannot be used, or undefined. */
  error: () => string | undefined;
  /** The words for a dated save's own refusal, or null. */
  refusal: (r: Result<unknown>) => string | null;
  /** "<what> saved. It applies from …", or null when saved for now. */
  savedWords: (what: string) => string | null;
  reset: () => void;
  /** The control, or null when the area takes no day. */
  control: (o?: { disabled?: boolean; error?: string }) => ReactNode;
};

export function useDated(
  setting: { schedulable?: boolean; closedThrough?: string | null } | undefined,
  today: string = todayIn("Asia/Kolkata"),
  editable = true,
): Dated {
  const [value, setValue] = useState("");
  const on = !!setting?.schedulable && editable;
  const from = on ? value : "";
  return {
    from,
    error: () => (on ? applyFromError(value, today, setting?.closedThrough) : undefined),
    refusal: (r) => (from ? datedRefusal(r) : null),
    savedWords: (what) => (from ? `${what} saved. It applies from ${dayLabel(from)}; today's values stay until then. Admin › Policy settings lists the change.` : null),
    reset: () => setValue(""),
    control: (o = {}) =>
      on ? <ApplyFrom value={value} onChange={setValue} today={today} closedThrough={setting?.closedThrough} error={o.error} disabled={o.disabled} /> : null,
  };
}

export function ApplyFrom({
  value,
  onChange,
  today,
  closedThrough,
  error,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  today: string;
  closedThrough: string | null | undefined;
  error?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const min = firstDay(today, closedThrough);
  return (
    <fieldset className="m-0 grid gap-2 border-0 p-0" disabled={disabled}>
      <legend className="mb-1 text-[13px] font-semibold text-ac-fg">Apply the change</legend>
      <label className="flex items-center gap-2 text-[13px] text-ac-fg">
        <input type="radio" name={`${id}-when`} checked={!value} onChange={() => onChange("")} />
        Now
      </label>
      <label className="flex items-center gap-2 text-[13px] text-ac-fg">
        <input type="radio" name={`${id}-when`} checked={!!value} onChange={() => onChange(value || min)} />
        From a later day
      </label>
      {value && (
        <div className="grid max-w-[220px] gap-1 pl-6">
          <label htmlFor={`${id}-day`} className="text-[12px] text-ac-fg-2">
            From
          </label>
          <input
            id={`${id}-day`}
            type="date"
            className={inputClass}
            value={value}
            min={min}
            max={lastDay(today)}
            onChange={(e) => onChange(e.target.value || min)}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-note`}
          />
          <p id={`${id}-note`} className={error ? "m-0 text-[12px] text-ac-error" : "m-0 text-[12px] text-ac-muted"}>
            {error ?? "Today's values stay until then. Lists such as types or shifts always change now."}
          </p>
        </div>
      )}
    </fieldset>
  );
}
