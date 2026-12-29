"use client";
// Timesheets › Settings (IMP-161; IMP-160 API; owner decision 2026-12-16 item 15, BR-TIM-001): when
// a week is due, the two reminders, the daily note threshold, whether approvers may reopen an
// approved week, and whether entries show Done %. An org admin's or HR's company setting, versioned,
// audited and lockable by an org admin in Admin › Policy settings; a change applies to weeks that
// start after it. Reminders are in-app notifications only.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { CircleAlert, Lock, Save } from "lucide-react";
import {
  Busy,
  ErrorState,
  LoadingRows,
  SelectField,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { dayLabel, lockLine } from "@/features/policy-settings/policy-settings-logic";
import { useDated } from "@/features/policy-settings/apply-from";
import {
  WEEKDAYS,
  getTimesheetSettings,
  saveTimesheetSettings,
  settingsErrors,
  type SettingsDraft,
  type TimesheetSettings,
} from "./timesheets-client";
import { plainSource } from "@/lib/plain-source";

const dayName = (n: number) => WEEKDAYS[n - 1]?.label ?? String(n);

function fromSettings(s: TimesheetSettings): SettingsDraft {
  return {
    deadlineWeekday: String(s.deadlineWeekday),
    deadlineTime: s.deadlineTime,
    weekReminderEnabled: s.weekReminderEnabled,
    weekReminderWeekday: String(s.weekReminderWeekday),
    weekReminderTime: s.weekReminderTime,
    dueReminderEnabled: s.dueReminderEnabled,
    dueReminderWeekday: String(s.dueReminderWeekday),
    dueReminderTime: s.dueReminderTime,
    noteAboveHours: String(s.noteAboveHours),
    reopenEnabled: s.reopenEnabled,
    donePercentEnabled: s.donePercentEnabled,
  };
}

export function TimesheetSettingsForm({
  api,
  canManage,
  today,
}: {
  api: ApiClient;
  canManage: boolean;
  /** The company's today (YYYY-MM-DD), for a change dated ahead; India's by default. */
  today?: string;
}) {
  const [state, reload] = useLoad(() => getTimesheetSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const areaSetting = area.kind === "ok" ? area.data.data.find((a) => a.area === "timesheets") : undefined;
  const dated = useDated(areaSetting, today, canManage && !areaSetting?.lock);
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the timesheet settings" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const etag = state.etag ?? s.version;
  const setting =
    area.kind === "ok"
      ? area.data.data.find((a) => a.area === "timesheets")
      : undefined;
  const locked = !!setting?.lock;
  const editable = canManage && !locked;
  const off = !editable || busy;
  const d = draft ?? fromSettings(s);
  const set = (p: Partial<SettingsDraft>) => setDraft({ ...d, ...p });

  async function save() {
    setProblem(null);
    const e = settingsErrors(d);
    const fromError = dated.error();
    if (fromError) e.applyFrom = fromError;
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setBusy(true);
    const r = await saveTimesheetSettings(
      api,
      {
        deadlineWeekday: Number(d.deadlineWeekday),
        deadlineTime: d.deadlineTime.trim(),
        weekReminderEnabled: d.weekReminderEnabled,
        weekReminderWeekday: Number(d.weekReminderWeekday),
        weekReminderTime: d.weekReminderTime.trim(),
        dueReminderEnabled: d.dueReminderEnabled,
        dueReminderWeekday: Number(d.dueReminderWeekday),
        dueReminderTime: d.dueReminderTime.trim(),
        noteAboveHours: Number(d.noteAboveHours),
        reopenEnabled: d.reopenEnabled,
        donePercentEnabled: d.donePercentEnabled,
      },
      etag,
      dated.from,
    );
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    const datedWords = dated.refusal(r);
    if (datedWords) return setProblem(datedWords);
    if (r.kind === "ok") {
      setDraft(null);
      setErrors({});
      // The outcome is a toast (D-68); a refusal stays inline beside the form.
      toasts.success({
        title: "Settings saved",
        description:
          dated.savedWords("Timesheet settings") ??
          `Timesheet settings saved. They apply to weeks from ${dayLabel(r.data.changesApplyFrom)}; weeks already started keep their rules.`,
      });
      dated.reset();
      return reload();
    }
    if (r.kind === "invalid") {
      const fe: Record<string, string> = {};
      for (const [f, code] of Object.entries(r.fields))
        fe[f] =
          code === "after_deadline"
            ? "Send this reminder before the deadline."
            : "Check this value.";
      setErrors(fe);
    }
    setProblem(
      r.kind === "conflict" && r.code === "setting_locked"
        ? "An org admin has locked these settings."
        : failMessage(r),
    );
    if (r.kind === "stale" || r.kind === "conflict") {
      setDraft(null);
      reload();
    }
  }

  const weekdayOptions = WEEKDAYS;
  return (
    <section
      aria-labelledby="ts-h"
      className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}
    >
      <div className="grid gap-1">
        <h2
          id="ts-h"
          className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg"
        >
          Deadline, reminders and rules
          <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">
            Provisional
          </span>
        </h2>
        <p className="text-[12px] text-ac-muted">Source: {plainSource(s.source)}.</p>
        <p className="text-[12px] text-ac-muted">
          A week is due on {dayName(s.deadlineWeekday)} at {s.deadlineTime} in
          the week after it. A week submitted later is marked late, never
          refused. Changes apply to weeks from {dayLabel(s.changesApplyFrom)};
          weeks already started keep their rules. Reminders arrive as in-app
          notifications.
        </p>
      </div>
      {locked && setting?.lock && (
        <p
          role="note"
          className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg"
        >
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy
          settings.
        </p>
      )}
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void save();
        }}
      >
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">
            Deadline
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label="Deadline day"
              value={d.deadlineWeekday}
              disabled={off}
              options={weekdayOptions}
              onChange={(e) => set({ deadlineWeekday: e.target.value })}
            />
            <TextField
              label="Deadline time"
              hint="24-hour, like 12:00. In the week after the timesheet week."
              inputMode="numeric"
              value={d.deadlineTime}
              disabled={off}
              error={errors.deadlineTime}
              onChange={(e) => set({ deadlineTime: e.target.value })}
            />
          </div>
        </fieldset>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">
            Reminders
          </legend>
          <label className="flex items-start gap-2 text-[13px] text-ac-fg">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-ac-primary"
              checked={d.weekReminderEnabled}
              disabled={off}
              onChange={(e) => set({ weekReminderEnabled: e.target.checked })}
            />
            <span>
              Remind people during the week
              <span className="block text-[12px] text-ac-muted">
                To people on a project that week whose timesheet is not
                submitted.
              </span>
            </span>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label="Reminder day"
              value={d.weekReminderWeekday}
              disabled={off || !d.weekReminderEnabled}
              options={weekdayOptions}
              onChange={(e) => set({ weekReminderWeekday: e.target.value })}
            />
            <TextField
              label="Reminder time"
              hint="24-hour, like 16:00."
              inputMode="numeric"
              value={d.weekReminderTime}
              disabled={off || !d.weekReminderEnabled}
              error={errors.weekReminderTime}
              onChange={(e) => set({ weekReminderTime: e.target.value })}
            />
          </div>
          <label className="flex items-start gap-2 text-[13px] text-ac-fg">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-ac-primary"
              checked={d.dueReminderEnabled}
              disabled={off}
              onChange={(e) => set({ dueReminderEnabled: e.target.checked })}
            />
            <span>
              Remind them again before the deadline
              <span className="block text-[12px] text-ac-muted">
                In the week after, before the deadline.
              </span>
            </span>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label="Second reminder day"
              value={d.dueReminderWeekday}
              disabled={off || !d.dueReminderEnabled}
              options={weekdayOptions}
              onChange={(e) => set({ dueReminderWeekday: e.target.value })}
            />
            <TextField
              label="Second reminder time"
              hint="24-hour, like 10:00."
              inputMode="numeric"
              value={d.dueReminderTime}
              disabled={off || !d.dueReminderEnabled}
              error={errors.dueReminderTime}
              onChange={(e) => set({ dueReminderTime: e.target.value })}
            />
          </div>
        </fieldset>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">
            Entries and approval
          </legend>
          <TextField
            label="Ask for a note on a day over (hours)"
            hint="Quarter hours from 1 to 12. 12 means never: a day holds at most 12 hours."
            inputMode="decimal"
            value={d.noteAboveHours}
            disabled={off}
            error={errors.noteAboveHours}
            className="sm:max-w-xs"
            onChange={(e) => set({ noteAboveHours: e.target.value })}
          />
          <label className="flex items-start gap-2 text-[13px] text-ac-fg">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-ac-primary"
              checked={d.reopenEnabled}
              disabled={off}
              onChange={(e) => set({ reopenEnabled: e.target.checked })}
            />
            <span>
              Let approvers reopen an approved week
              <span className="block text-[12px] text-ac-muted">
                With a reason. The week goes back to the employee as a draft.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-[13px] text-ac-fg">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-ac-primary"
              checked={d.donePercentEnabled}
              disabled={off}
              onChange={(e) => set({ donePercentEnabled: e.target.checked })}
            />
            <span>
              Show Done % on entries
              <span className="block text-[12px] text-ac-muted">
                How much of each task is done, 0 to 100. Optional for
                employees.
              </span>
            </span>
          </label>
        </fieldset>
        {editable && dated.control({ disabled: busy, error: errors.applyFrom })}
        {problem && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
          >
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-ac-error"
            />
            {problem}
          </p>
        )}
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…" icon={Save}>
                Save
              </Busy>
            </button>
            {draft && (
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                onClick={() => {
                  setDraft(null);
                  setErrors({});
                }}
              >
                Undo changes
              </button>
            )}
          </div>
        )}
      </form>
    </section>
  );
}
