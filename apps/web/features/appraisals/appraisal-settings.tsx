"use client";
// HR › Appraisals settings (IMP-183; owner decision 2026-12-16 item 23 and the directive that every
// policy is configurable, versioned, audited and lockable): the rating scale's labels, whether a
// cycle asks for a self-review, and the days the opening form suggests for each stage. Area
// appraisals of IMP-152; an org admin's lock makes it read-only. A cycle keeps the values it opened
// with. Provisional defaults with their source.
import { useState } from "react";
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { Lock, Minus, Plus, Save } from "lucide-react";
import { Busy, ErrorState, LoadingRows, PageHeader, TextField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { lockLine } from "@/features/policy-settings/policy-settings-logic";
import { daysError, getSettings, labelsError, minServiceError, reminderDaysError, saveSettings, type AppraisalSettings } from "./appraisals-client";
import { Problem, refusal } from "./appraisal-parts";
import { plainSource } from "@/lib/plain-source";

type Form = { labels: string[]; selfReviewEnabled: boolean; selfReviewDays: string; managerReviewDays: string; minServiceDays: string; reminderDays: string };

const toForm = (s: AppraisalSettings): Form => ({
  labels: [...s.ratingLabels],
  selfReviewEnabled: s.selfReviewEnabled,
  selfReviewDays: String(s.selfReviewDays),
  managerReviewDays: String(s.managerReviewDays),
  minServiceDays: String(s.minServiceDays),
  reminderDays: String(s.reminderDays),
});

function SettingsForm({ api, s, etag, locked, onSaved }: { api: ApiClient; s: AppraisalSettings; etag: string; locked: boolean; onSaved: (s: AppraisalSettings) => void }) {
  const [f, setF] = useState<Form>(() => toForm(s));
  const [errors, setErrors] = useState<{ labels?: string; selfReviewDays?: string; managerReviewDays?: string; minServiceDays?: string; reminderDays?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const off = busy || locked;

  async function submit() {
    const e = {
      labels: labelsError(f.labels),
      selfReviewDays: daysError(f.selfReviewDays),
      managerReviewDays: daysError(f.managerReviewDays),
      minServiceDays: minServiceError(f.minServiceDays),
      reminderDays: reminderDaysError(f.reminderDays),
    };
    setErrors(e);
    setProblem(null);
    if (e.labels || e.selfReviewDays || e.managerReviewDays || e.minServiceDays || e.reminderDays) return;
    setBusy(true);
    const r = await saveSettings(
      api,
      {
        ratingLabels: f.labels.map((l) => l.trim()),
        selfReviewEnabled: f.selfReviewEnabled,
        selfReviewDays: Number(f.selfReviewDays),
        managerReviewDays: Number(f.managerReviewDays),
        minServiceDays: Number(f.minServiceDays),
        reminderDays: Number(f.reminderDays),
      },
      etag,
    );
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "invalid")
      return setErrors({
        labels: r.fields.ratingLabels ? "Give 3 to 10 different labels of 1 to 40 characters." : undefined,
        selfReviewDays: r.fields.selfReviewDays ? "Choose 1 to 90 days." : undefined,
        managerReviewDays: r.fields.managerReviewDays ? "Choose 1 to 90 days." : undefined,
        minServiceDays: r.fields.minServiceDays ? "Choose 0 to 365 days." : undefined,
        reminderDays: r.fields.reminderDays ? "Choose 0 to 30 days." : undefined,
      });
    setProblem(r.kind === "stale" ? "Someone else changed the settings. Reload the page to see them." : refusal(r));
  }

  const setLabel = (i: number, v: string) => setF({ ...f, labels: f.labels.map((l, j) => (j === i ? v : l)) });
  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset className="grid gap-3" aria-describedby={errors.labels ? "labels-e" : "labels-h"}>
        <legend className="text-[14px] font-semibold text-ac-fg">Rating scale</legend>
        <p id="labels-h" className="text-[12px] text-ac-muted">
          The appraiser picks one point; 1 is the lowest. 3 to 10 points.
        </p>
        <ol className="grid gap-2">
          {f.labels.map((l, i) => (
            <li key={i} className="flex items-end gap-2">
              <TextField className="min-w-0 flex-1" label={`Point ${i + 1}`} value={l} maxLength={40} disabled={off} onChange={(e) => setLabel(i, e.target.value)} />
              {f.labels.length > 3 && i === f.labels.length - 1 && (
                <button
                  type="button"
                  className={buttonClass}
                  aria-label={`Remove point ${i + 1}`}
                  disabled={off}
                  onClick={() => setF({ ...f, labels: f.labels.slice(0, -1) })}
                >
                  <Minus aria-hidden="true" className="size-4" />
                  Remove
                </button>
              )}
            </li>
          ))}
        </ol>
        {f.labels.length < 10 && (
          <div>
            <button type="button" className={buttonClass} disabled={off} onClick={() => setF({ ...f, labels: [...f.labels, ""] })}>
              <Plus aria-hidden="true" className="size-4" />
              Add a point
            </button>
          </div>
        )}
        {errors.labels && (
          <p id="labels-e" className="text-[12px] text-ac-error">
            {errors.labels}
          </p>
        )}
      </fieldset>
      <fieldset className="grid gap-3">
        <legend className="text-[14px] font-semibold text-ac-fg">Stages</legend>
        <label className="flex items-start gap-2 text-[13px] text-ac-fg">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-ac-primary"
            checked={f.selfReviewEnabled}
            disabled={off}
            onChange={(e) => setF({ ...f, selfReviewEnabled: e.target.checked })}
          />
          <span className="grid gap-0.5">
            Ask each employee for a self-review first
            <span className="text-[12px] text-ac-muted">Without it, the appraiser rates as soon as the cycle opens.</span>
          </span>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Days for self-reviews"
            inputMode="numeric"
            value={f.selfReviewDays}
            disabled={off || !f.selfReviewEnabled}
            error={errors.selfReviewDays}
            hint="From opening the cycle; the opening form suggests this due date."
            onChange={(e) => setF({ ...f, selfReviewDays: e.target.value })}
          />
          <TextField
            label="Days for ratings"
            inputMode="numeric"
            value={f.managerReviewDays}
            disabled={off}
            error={errors.managerReviewDays}
            hint="After the self-reviews are due (or after opening, without them)."
            onChange={(e) => setF({ ...f, managerReviewDays: e.target.value })}
          />
          <TextField
            label="Minimum service (days)"
            inputMode="numeric"
            value={f.minServiceDays}
            disabled={off}
            error={errors.minServiceDays}
            hint="Service needed by the end of the period to be in a cycle. People on probation are in; people serving notice are not, unless you add them."
            onChange={(e) => setF({ ...f, minServiceDays: e.target.value })}
          />
          <TextField
            label="Reminder (days before each due date)"
            inputMode="numeric"
            value={f.reminderDays}
            disabled={off}
            error={errors.reminderDays}
            hint="People still waiting are reminded this many days before self-reviews and ratings are due. 0 turns automatic reminders off."
            onChange={(e) => setF({ ...f, reminderDays: e.target.value })}
          />
        </div>
      </fieldset>
      <div className="grid justify-items-start gap-3">
        {problem && <Problem>{problem}</Problem>}
        <button type="submit" className={primaryClass} disabled={off}>
          <Busy busy={busy} label="Saving…" icon={Save}>
            Save settings
          </Busy>
        </button>
      </div>
    </form>
  );
}

export function AppraisalSettingsPage({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const lock = area.kind === "ok" ? area.data.data.find((x) => x.area === "appraisals")?.lock : undefined;
  const header = (
    <PageHeader
      title="Appraisals settings"
      description="The rating scale and the stages a new cycle opens with. Each change is a new version; a cycle keeps the values it opened with."
      actions={
        <Link href="/hr/appraisals" className={buttonClass}>
          Appraisal cycles
        </Link>
      }
    />
  );
  if (state.kind === "loading")
    return (
      <>
        {header}
        <LoadingRows rows={3} label="Loading the appraisals settings" />
      </>
    );
  if (state.kind !== "ok")
    return (
      <>
        {header}
        <ErrorState message={failMessage(state)} onRetry={reload} />
      </>
    );
  const s = state.data;
  return (
    <>
      {header}
      <section aria-labelledby="appraisal-settings-h" className={cn(cardClass, "grid gap-4 px-5 py-4")}>
        <h2 id="appraisal-settings-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
          Appraisals
          <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">Provisional</span>
        </h2>
        <p className="text-[12px] text-ac-muted">Source: {plainSource(s.source)}.</p>
        {lock && (
          <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
            <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {lockLine(lock)}. These settings, and opening or closing cycles, are read-only until an org admin unlocks them in Admin › Policy settings.
          </p>
        )}
        <SettingsForm
          key={s.version}
          api={api}
          s={s}
          etag={state.etag ?? s.version}
          locked={!!lock}
          onSaved={() => {
            toasts.success({ title: "Settings saved", description: "Saved as a new version. Cycles already open keep their scale and dates." });
            reload();
          }}
        />
      </section>
    </>
  );
}
