"use client";
// The entry form as the design's right-side drawer (Timesheet.dc.html L1132-1170; UX-C-012, UX-C-013):
// 480px wide, a header with the title and "Saved to your draft…", a scrolling body and a footer with
// Cancel and "Save entry". It adds, edits, or copies an entry to a day (prefilled, actual hours empty).
// The client then project selects stay two fields (the client narrows the projects, TIME-003).
import { useId, useRef, useState, type ReactNode } from "react";
import type { ApiClient } from "@acube/api-client";
import { Check, Info, TriangleAlert, X } from "lucide-react";
import {
  Busy,
  buttonClass,
  primaryClass,
  IconTip,
} from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  addEntry,
  dayLabel,
  entryProblem,
  hrs,
  isQuarter,
  replaceEntry,
  weekDays,
  type EntryField,
  type TimesheetEntry,
  type TimesheetProject,
  type TimesheetWeek,
} from "./timesheets-client";

export type EntryMode = "add" | "edit" | "copy";

const TITLES: Record<EntryMode, string> = {
  add: "Add entry",
  edit: "Edit entry",
  copy: "Copy entry to a day",
};

// The design's 36px fields with a 4px radius, 44px tall below 900px (candidate accessibility.md).
const fieldClass =
  "w-full rounded-xs border border-ac-input bg-ac-card px-2.5 text-[13px] text-ac-fg outline-none placeholder:text-ac-muted focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/30 aria-invalid:border-ac-error disabled:opacity-60";
const lineClass = cn(fieldClass, "h-9 max-md:h-11");

function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p
      id={id}
      className="mt-1.5 flex items-center gap-1.5 text-[12px] text-ac-error"
    >
      <TriangleAlert aria-hidden="true" className="size-[13px] shrink-0" />
      {error}
    </p>
  );
}

/** A labelled field with an optional hint and an error line with the design's alert icon. */
function Field({
  label,
  optional,
  hint,
  error,
  children,
}: {
  label: string;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  children: (a: {
    id: string;
    "aria-invalid"?: true;
    "aria-describedby"?: string;
  }) => ReactNode;
}) {
  const id = useId();
  const described =
    [hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") ||
    undefined;
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-[12px] font-medium text-ac-fg-2"
      >
        {label}
        {optional && (
          <span className="font-normal text-ac-muted"> (optional)</span>
        )}
      </label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": described,
      })}
      {hint && (
        <p id={`${id}-h`} className="mt-1.5 text-[12px] text-ac-muted">
          {hint}
        </p>
      )}
      <FieldError id={`${id}-e`} error={error} />
    </div>
  );
}

const DONE_STEPS = [0, 25, 50, 75, 100];

/** Task completion as the design's segmented radio group (.seg); native radios keep arrow keys. */
function TaskCompletion({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  const name = useId();
  const own = value !== "" && !DONE_STEPS.includes(Number(value));
  // "Not set" keeps Done % optional (the API takes null); a value saved earlier that is not a
  // step (for example 60) stays choosable, so opening an entry never changes it.
  const options = [
    { v: "", label: "Not set" },
    ...[...DONE_STEPS, ...(own ? [Number(value)] : [])]
      .sort((a, b) => a - b)
      .map((p) => ({ v: String(p), label: `${p}%` })),
  ];
  return (
    <fieldset
      aria-describedby={`${name}-h${error ? ` ${name}-e` : ""}`}
      className="min-w-0"
    >
      <legend className="mb-1.5 block text-[12px] font-medium text-ac-fg-2">
        Task completion
      </legend>
      <div
        role="radiogroup"
        aria-label="Task completion"
        className="flex flex-wrap overflow-hidden rounded-md border border-ac-border-strong bg-ac-surface-2"
      >
        {options.map((o) => (
          <label
            key={o.v}
            className={cn(
              "relative flex h-8 min-w-0 flex-[1_1_auto] cursor-pointer items-center justify-center border-r border-ac-border px-2.5 text-[12px] font-medium whitespace-nowrap text-ac-muted transition-colors duration-(--duration-fast) last:border-r-0 hover:text-ac-fg max-md:h-11",
              "has-[:checked]:bg-ac-card has-[:checked]:font-semibold has-[:checked]:text-ac-fg has-[:checked]:shadow-[inset_0_0_0_1px_var(--ac-border-strong)]",
              "has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ac-ring/50 has-[:focus-visible]:ring-inset",
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.v}
              checked={value === o.v}
              onChange={() => onChange(o.v)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
      <p id={`${name}-h`} className="mt-1.5 text-[12px] text-ac-muted">
        How much of this task is finished.
      </p>
      <FieldError id={`${name}-e`} error={error} />
    </fieldset>
  );
}

export function EntrySheet({
  api,
  week,
  projects,
  date,
  entry,
  mode,
  onClose,
  onDone,
}: {
  api: ApiClient;
  week: TimesheetWeek;
  projects: readonly TimesheetProject[];
  date: string;
  /** The entry edited, or copied from. */
  entry?: TimesheetEntry;
  mode: EntryMode;
  onClose: () => void;
  onDone: (e: TimesheetEntry, added: boolean) => void;
}) {
  const editing = mode === "edit" ? entry : undefined;
  const from = entry;
  const [workDate, setWorkDate] = useState(
    mode === "edit" && entry ? entry.workDate : date,
  );
  const [clientId, setClientId] = useState(from?.client.id ?? "");
  const [projectId, setProjectId] = useState(from?.project.id ?? "");
  const [jiraRef, setJiraRef] = useState(from?.jiraRef ?? "");
  const [title, setTitle] = useState(from?.title ?? "");
  const [est, setEst] = useState(from ? String(from.estimatedHours) : "");
  // A copy starts with no actual hours: the person fills in what they worked that day.
  const [act, setAct] = useState(editing ? String(editing.actualHours) : "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [done, setDone] = useState(
    editing?.donePercent != null ? String(editing.donePercent) : "",
  );
  const showDone = week.rules.donePercentEnabled;
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [errors, setErrors] = useState<
    Partial<Record<EntryField | "clientId", string>>
  >({});
  const [problem, setProblem] = useState<string | null>(null);

  const onDay = projects.filter((p) => p.from <= workDate && p.to >= workDate);
  const clients = [
    ...new Map(onDay.map((p) => [p.client.id, p.client])).values(),
  ];
  const forClient = onDay.filter((p) => p.client.id === clientId);
  const ws = week.weekStart;
  const others = week.entries
    .filter((x) => x.workDate === workDate && x.id !== editing?.id)
    .reduce((n, x) => n + x.actualHours, 0);

  async function submit() {
    if (busy || inFlight.current) return;
    const e: typeof errors = {};
    const estimated = Number(est);
    const actual = Number(act);
    if (!clientId) e.clientId = "Choose a client.";
    if (!projectId || !forClient.some((p) => p.project.id === projectId))
      e.projectId = "Choose a project you are assigned to on this day.";
    if (
      jiraRef.trim() &&
      !/^[A-Za-z][A-Za-z0-9_]{0,19}-[0-9]{1,9}$/.test(jiraRef.trim())
    )
      e.jiraRef = "Write the Jira reference like KRT-1051.";
    if (!title.trim()) e.title = "Say what you worked on.";
    if (est.trim() === "" || !isQuarter(estimated))
      e.estimatedHours = "Use hours from 0 to 24 in quarter hours (0.25).";
    if (act.trim() === "" || !isQuarter(actual))
      e.actualHours = "Use hours from 0 to 24 in quarter hours (0.25).";
    else if (others + actual > week.dailyLimitHours)
      e.actualHours = `A day holds at most ${week.dailyLimitHours} hours; ${dayLabel(workDate)} already has ${hrs(others)}.`;
    const pct = Number(done);
    if (
      showDone &&
      done.trim() !== "" &&
      (!Number.isInteger(pct) || pct < 0 || pct > 100)
    )
      e.donePercent = "Give a Done % from 0 to 100.";
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    inFlight.current = true;
    setBusy(true);
    const body = {
      workDate,
      projectId,
      jiraRef: jiraRef.trim() || null,
      title: title.trim(),
      estimatedHours: estimated,
      actualHours: actual,
      note: note.trim() || null,
      // Done % only while the week's rules use it (the API refuses it otherwise).
      ...(showDone ? { donePercent: done.trim() === "" ? null : pct } : {}),
    };
    const r = editing
      ? await replaceEntry(api, editing.id, body)
      : await addEntry(api, ws, body);
    inFlight.current = false;
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data, !editing);
    const p = entryProblem(r, week.dailyLimitHours);
    if (p?.field) setErrors({ [p.field]: p.message });
    else setProblem(p?.message ?? failMessage(r));
  }

  return (
    <Sheet open onOpenChange={(o) => !o && !busy && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="inset-y-3 right-3 h-[calc(100%-24px)] w-[480px] max-w-[calc(100%-24px)] gap-0 overflow-hidden rounded-[16px] border border-ac-border bg-ac-popover text-ac-fg shadow-(--ac-shadow-pop) sm:max-w-[480px]"
      >
        <div className="flex flex-none items-center gap-3 border-b border-ac-border px-5 py-4">
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-[16px] font-semibold text-ac-fg">
              {TITLES[mode]}
            </SheetTitle>
            <SheetDescription className="mt-0.5 text-[12px] text-ac-muted">
              Saved to your draft. Nothing is sent until you submit the week.
            </SheetDescription>
          </div>
          <IconTip tip="Close">
            <button
              type="button"
              aria-label="Close"
              disabled={busy}
              onClick={onClose}
              className="ac-hit grid size-8 place-items-center rounded-xs text-ac-fg-2 outline-none transition-colors duration-(--duration-fast) hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-60"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
        </div>
        <form
          noValidate
          onSubmit={(ev) => {
            ev.preventDefault();
            void submit();
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto p-5">
            {problem && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg"
              >
                <TriangleAlert
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-ac-error"
                />
                {problem}
              </p>
            )}
            <Field label="Date" error={errors.workDate}>
              {(a) => (
                <select
                  {...a}
                  className={lineClass}
                  value={workDate}
                  onChange={(ev) => {
                    setWorkDate(ev.target.value);
                    setErrors({});
                  }}
                >
                  {weekDays(ws).map((d) => (
                    <option key={d} value={d}>
                      {dayLabel(d)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {onDay.length === 0 ? (
              <p
                role="note"
                className="rounded-sm bg-ac-surface-2 px-3 py-2 text-[13px] text-ac-fg"
              >
                You have no project assignment on {dayLabel(workDate)}. Ask
                your project manager to assign you.
              </p>
            ) : (
              <div className="grid gap-[18px]">
                <Field label="Client" error={errors.clientId}>
                  {(a) => (
                    <select
                      {...a}
                      required
                      className={lineClass}
                      value={clientId}
                      onChange={(ev) => {
                        setClientId(ev.target.value);
                        setProjectId("");
                      }}
                    >
                      <option value="">Choose a client</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field
                  label="Project"
                  hint="Only projects you are assigned to on the selected date can be used."
                  error={errors.projectId}
                >
                  {(a) => (
                    <select
                      {...a}
                      required
                      disabled={!clientId}
                      className={lineClass}
                      value={projectId}
                      onChange={(ev) => setProjectId(ev.target.value)}
                    >
                      <option value="">
                        {clientId ? "Choose a project" : "Choose a client first"}
                      </option>
                      {forClient.map((p) => (
                        <option key={p.project.id} value={p.project.id}>
                          {p.project.name}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              </div>
            )}
            <Field
              label="Jira ticket reference"
              optional
              hint="Typed reference only. ACUBE does not connect to Jira."
              error={errors.jiraRef}
            >
              {(a) => (
                <input
                  {...a}
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="e.g. KRT-1052"
                  maxLength={30}
                  className={cn(lineClass, "font-mono")}
                  value={jiraRef}
                  onChange={(ev) => setJiraRef(ev.target.value)}
                />
              )}
            </Field>
            <Field label="Task description" error={errors.title}>
              {(a) => (
                <textarea
                  {...a}
                  required
                  rows={3}
                  maxLength={120}
                  placeholder="What did you work on?"
                  className={cn(fieldClass, "resize-y py-2 leading-normal")}
                  value={title}
                  onChange={(ev) => setTitle(ev.target.value)}
                />
              )}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Estimated hours" error={errors.estimatedHours}>
                {(a) => (
                  <input
                    {...a}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={24}
                    step={0.25}
                    required
                    className={cn(lineClass, "num")}
                    value={est}
                    onChange={(ev) => setEst(ev.target.value)}
                  />
                )}
              </Field>
              <Field label="Actual hours" error={errors.actualHours}>
                {(a) => (
                  <input
                    {...a}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={24}
                    step={0.25}
                    required
                    className={cn(lineClass, "num")}
                    value={act}
                    onChange={(ev) => setAct(ev.target.value)}
                  />
                )}
              </Field>
            </div>
            <Field
              label="Note"
              optional
              hint={
                week.rules.noteAboveHours < week.dailyLimitHours
                  ? `Needed on one entry of a day over ${week.rules.noteAboveHours} h.`
                  : undefined
              }
              error={errors.note}
            >
              {(a) => (
                <input
                  {...a}
                  type="text"
                  maxLength={500}
                  className={lineClass}
                  value={note}
                  onChange={(ev) => setNote(ev.target.value)}
                />
              )}
            </Field>
            {showDone && (
              <TaskCompletion
                value={done}
                onChange={setDone}
                error={errors.donePercent}
              />
            )}
            <p className="flex gap-2 rounded-sm bg-ac-surface-2 p-3 text-[12px] text-ac-muted">
              <Info aria-hidden="true" className="mt-px size-3.5 shrink-0" />
              <span>
                {dayLabel(workDate)} already has {hrs(others)} logged.
              </span>
            </p>
          </div>
          <div className="flex flex-none justify-end gap-2 border-t border-ac-glass-border bg-ac-popover px-5 py-3.5">
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
            {/* aria-disabled, not disabled, while busy: the button keeps focus (UX-F-040). */}
            <button
              type="submit"
              className={primaryClass}
              aria-disabled={busy || undefined}
            >
              <Busy busy={busy} label="Saving entry" icon={Check}>
                Save entry
              </Busy>
            </button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
