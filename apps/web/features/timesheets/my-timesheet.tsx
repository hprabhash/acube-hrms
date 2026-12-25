"use client";
// Timesheet (13-01, 13-02; TIME-001 to TIME-008): a week of entries on assigned projects, saved as
// each entry is saved, copy last week, and submit for approval. Provisional rules (IMP-068): 12
// actual hours a day, the same approver as leave, approved weeks locked. The company's rules
// (IMP-160/161): the deadline, a late or overdue mark, a note on a long day, Done % when the company
// uses it, and a reopened week's reason. On narrow screens only the selected day's entries show.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Copy,
  PencilLine,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import {
  Busy,
  ErrorState,
  FormDialog,
  LoadingRows,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  STATUS_WORDS,
  addDays,
  addEntry,
  copyLastWeek,
  dayLabel,
  daysNeedingNote,
  deadlineText,
  deleteEntry,
  entryProblem,
  hrs,
  isQuarter,
  mondayOf,
  myProjects,
  myWeek,
  myWeeks,
  replaceEntry,
  submitWeek,
  withdrawWeek,
  weekDays,
  weekLabel,
  weekdayShort,
  type EntryField,
  type TimesheetEntry,
  type TimesheetProject,
  type TimesheetStatus,
  type TimesheetWeek,
} from "./timesheets-client";

const NO_RECORD =
  "Your account is not linked to an employee record. Ask HR to link it.";

/** A week submitted after its deadline, or still open after it (IMP-160): flagged, never blocked. */
export function WeekFlag({ kind }: { kind: "late" | "overdue" }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-ac-fg",
        kind === "late" ? "bg-ac-warning-soft" : "bg-ac-error-soft",
      )}
    >
      {kind === "late" ? "Submitted late" : "Overdue"}
    </span>
  );
}

export function TimesheetStatusPill({ status }: { status: TimesheetStatus }) {
  return (
    <StatusPill
      status={status === "submitted" ? "pending" : status}
      label={STATUS_WORDS[status]}
    />
  );
}

const sum = (
  xs: readonly TimesheetEntry[],
  k: "actualHours" | "estimatedHours",
) => xs.reduce((n, e) => n + e[k], 0);
const isWeekend = (d: string) => {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  return w === 0 || w === 6;
};

export function MyTimesheet({
  api,
  today,
  week: start,
  timeZone,
}: {
  api: ApiClient;
  today: string;
  week?: string;
  timeZone: string;
}) {
  const [ws, setWs] = useState(mondayOf(start ?? today));
  const [selected, setSelected] = useState(
    start && mondayOf(start) !== mondayOf(today) ? mondayOf(start) : today,
  );
  const [week, reloadWeek] = useLoad(() => myWeek(api, ws), [api, ws]);
  const [projects] = useLoad(() => myProjects(api, ws), [api, ws]);
  const [recent, reloadRecent] = useLoad(() => myWeeks(api), [api]);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    entry?: TimesheetEntry;
    date: string;
  } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  const go = (monday: string) => {
    setWs(monday);
    setSelected(mondayOf(today) === monday ? today : monday);
    setMessage(null);
    setProblem(null);
  };
  const reload = () => {
    reloadWeek();
    reloadRecent();
  };

  async function doDelete(e: TimesheetEntry) {
    setMessage(null);
    setProblem(null);
    setDeleting(e.id);
    const r = await deleteEntry(api, e.id);
    setDeleting(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok")
      setMessage(`Deleted “${e.title}” from ${dayLabel(e.workDate)}.`);
    else
      setProblem(
        r.kind === "conflict"
          ? "This week can't change now: it is waiting for approval or approved."
          : failMessage(r),
      );
    reload();
  }

  async function doCopy() {
    setMessage(null);
    setProblem(null);
    setCopying(true);
    const r = await copyLastWeek(api, ws);
    setCopying(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      const n = r.data.entries.length;
      setMessage(
        n === 0
          ? "Nothing was copied: last week's projects aren't assigned to you this week."
          : `Copied ${n} ${n === 1 ? "entry" : "entries"} from last week, with actual hours at zero. Fill in the hours you worked.`,
      );
    } else if (r.kind === "conflict") {
      setProblem(
        r.code === "nothing_to_copy"
          ? "Last week has no entries to copy."
          : r.code === "week_not_empty"
            ? "This week already has entries, so last week isn't copied."
            : r.code === "no_employee_record"
              ? NO_RECORD
              : "This week can't change now: it is waiting for approval or approved.",
      );
    } else setProblem(failMessage(r));
    reload();
  }

  const w = week.kind === "ok" ? week.data : null;
  const canEdit = w ? w.status === "draft" || w.status === "rejected" : false;
  const days = weekDays(ws);
  const byDay = (d: string) =>
    w ? w.entries.filter((e) => e.workDate === d) : [];
  const projectList = projects.kind === "ok" ? projects.data.data : [];

  return (
    <div className="grid gap-6">
      <section
        aria-labelledby="week-h"
        className={cn(cardClass, "grid gap-3 px-5 py-4")}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              className={cn(buttonClass, "px-2")}
              aria-label="Previous week"
              onClick={() => go(addDays(ws, -7))}
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
            <h2
              id="week-h"
              className="min-w-[150px] text-center text-[14px] font-semibold text-ac-fg"
              aria-live="polite"
            >
              {weekLabel(ws)}
            </h2>
            <button
              type="button"
              className={cn(buttonClass, "px-2")}
              aria-label="Next week"
              onClick={() => go(addDays(ws, 7))}
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
            {ws !== mondayOf(today) && (
              <button
                type="button"
                className={cn(buttonClass, "ml-1")}
                onClick={() => go(mondayOf(today))}
              >
                This week
              </button>
            )}
          </div>
          {w?.canWithdraw && (
            <button
              type="button"
              className={buttonClass}
              onClick={() => setWithdrawing(true)}
            >
              Withdraw week
            </button>
          )}
          {w && canEdit && (
            <div className="flex flex-wrap gap-2">
              {w.entries.length === 0 && (
                <button
                  type="button"
                  className={buttonClass}
                  disabled={copying}
                  onClick={() => void doCopy()}
                >
                  <Busy busy={copying} label="Copying…">
                    <Copy aria-hidden="true" className="size-4" />
                    Copy last week
                  </Busy>
                </button>
              )}
              <button
                type="button"
                className={primaryClass}
                disabled={w.entries.length === 0}
                onClick={() => setConfirming(true)}
              >
                <Send aria-hidden="true" className="size-4" />
                Submit week
              </button>
            </div>
          )}
        </div>
        {w && (
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-ac-border pt-3 text-[12px] text-ac-muted">
            <TimesheetStatusPill status={w.status} />
            {w.late && <WeekFlag kind="late" />}
            {w.overdue && <WeekFlag kind="overdue" />}
            <span>Due {deadlineText(w.rules.deadlineAt, timeZone)}</span>
            <span>
              {w.updatedAt
                ? `All changes saved · last saved ${new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23", day: "numeric", month: "short" }).format(new Date(w.updatedAt))}`
                : "Nothing saved yet"}
            </span>
            <span>
              {w.approver
                ? `Approver: ${w.approver}`
                : "No approver yet: ask HR to set your reporting manager"}
            </span>
            <span>
              Daily limit {w.dailyLimitHours} h (provisional policy value)
            </span>
          </p>
        )}
      </section>

      {w?.status === "rejected" && w.decisionComment && (
        <p
          role="note"
          className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          <CircleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-ac-error"
          />
          <span>
            <strong className="font-semibold">
              Returned by your approver:
            </strong>{" "}
            {w.decisionComment}
            {/[.!?]$/.test(w.decisionComment.trim()) ? "" : "."} Fix the entries
            and submit the week again.
          </span>
        </p>
      )}
      {w && w.queries.length > 0 && (
        <section
          aria-labelledby="queries-h"
          className="grid gap-2 rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          <h3 id="queries-h" className="font-semibold">
            Questions from project managers
          </h3>
          <ul aria-label="Questions from project managers" className="grid gap-1.5">
            {w.queries.map((q) => (
              <li key={q.id}>
                <span className="text-ac-fg-2">
                  {q.askedBy} on {q.project.name}
                  {q.sentBack ? " (sent the week back)" : ""}:
                </span>{" "}
                {q.note}
              </li>
            ))}
          </ul>
        </section>
      )}
      {w && canEdit && w.reopened && (
        <p
          role="note"
          className="flex items-start gap-2 rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong className="font-semibold">
              Reopened by {w.reopened.by}:
            </strong>{" "}
            {w.reopened.reason}
            {/[.!?]$/.test(w.reopened.reason.trim()) ? "" : "."} Correct the
            entries and submit the week again.
          </span>
        </p>
      )}
      {message && (
        <p
          role="status"
          className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          {message}
        </p>
      )}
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

      {week.kind === "loading" ? (
        <LoadingRows rows={5} label="Loading your week" />
      ) : week.kind !== "ok" || !w ? (
        <ErrorState
          message={
            week.kind === "conflict"
              ? NO_RECORD
              : week.kind === "ok"
                ? ""
                : failMessage(week)
          }
          onRetry={reloadWeek}
        />
      ) : (
        <>
          <ul
            aria-label={`Days of ${weekLabel(ws)}`}
            className="grid grid-cols-7 gap-1.5 sm:gap-2"
          >
            {days.map((d) => {
              const h = sum(byDay(d), "actualHours");
              return (
                <li key={d} className="min-w-0">
                  <button
                    type="button"
                    aria-pressed={selected === d}
                    onClick={() => setSelected(d)}
                    className={cn(
                      "grid w-full gap-0.5 rounded-lg border p-1.5 text-left sm:p-3",
                      selected === d
                        ? "border-ac-primary ring-1 ring-ac-primary"
                        : "border-ac-border hover:border-ac-primary/50",
                      isWeekend(d) ? "bg-ac-bg/60" : "bg-ac-card",
                    )}
                  >
                    <span className="flex justify-between gap-1 text-[11px] text-ac-muted sm:text-[12px]">
                      <span className="font-medium text-ac-fg">
                        {weekdayShort(d)}
                      </span>
                      <span className="max-sm:hidden">
                        {d.slice(8) === "01" || d === ws
                          ? dayLabel(d).slice(4)
                          : Number(d.slice(8))}
                      </span>
                    </span>
                    <span className="text-[14px] font-semibold text-ac-fg sm:text-[18px]">
                      {h > 0 ? h : "–"}
                    </span>
                    <span className="sr-only">
                      {h > 0
                        ? `${hrs(h)} on ${dayLabel(d)}`
                        : `nothing on ${dayLabel(d)}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            <section
              aria-label="Entries"
              className={cn(cardClass, "min-w-0 divide-y divide-ac-border")}
            >
              {days.map((d) => {
                const es = byDay(d);
                return (
                  <section
                    key={d}
                    aria-labelledby={`day-${d}`}
                    className={cn(
                      "grid gap-2 px-4 py-3",
                      selected !== d && "max-md:hidden",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3
                        id={`day-${d}`}
                        className="text-[13px] font-semibold text-ac-fg"
                      >
                        {dayLabel(d)}
                        {d === today && (
                          <span className="ml-2 rounded-full bg-ac-primary-soft px-2 py-0.5 text-[11px] text-ac-primary-soft-fg">
                            Today
                          </span>
                        )}
                        {isWeekend(d) && (
                          <span className="ml-2 text-[12px] font-normal text-ac-muted">
                            Weekend
                          </span>
                        )}
                      </h3>
                      <div className="flex items-center gap-3 text-[12px] text-ac-muted">
                        <span>
                          Day total{" "}
                          <strong className="text-ac-fg">
                            {hrs(sum(es, "actualHours"))}
                          </strong>
                        </span>
                        {canEdit && (
                          <button
                            type="button"
                            className={buttonClass}
                            aria-label={`Add entry on ${dayLabel(d)}`}
                            onClick={() => setEditing({ date: d })}
                          >
                            <Plus aria-hidden="true" className="size-4" />
                            Add entry
                          </button>
                        )}
                      </div>
                    </div>
                    {es.length === 0 ? (
                      <p className="text-[13px] text-ac-muted">
                        {isWeekend(d)
                          ? "No entries — weekend"
                          : "Not logged yet"}
                      </p>
                    ) : (
                      <ul
                        aria-label={`Entries on ${dayLabel(d)}`}
                        className="grid gap-2"
                      >
                        {es.map((e) => (
                          <li
                            key={e.id}
                            className="grid gap-1 rounded-lg border border-ac-border px-3 py-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_auto] sm:items-center sm:gap-3"
                          >
                            <div className="grid min-w-0">
                              <span className="truncate text-[13px] font-medium text-ac-fg">
                                {e.project.name}
                              </span>
                              <span className="truncate text-[12px] text-ac-muted">
                                {e.client.name}
                              </span>
                            </div>
                            <div className="grid min-w-0 gap-0.5">
                              <span className="text-[13px] text-ac-fg">
                                {e.title}
                              </span>
                              {e.jiraRef && (
                                <span className="w-fit rounded border border-ac-border px-1.5 font-mono text-[12px] text-ac-fg-2">
                                  {e.jiraRef}
                                </span>
                              )}
                              {e.note && (
                                <span className="text-[12px] break-words text-ac-muted">
                                  {e.note}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-3 sm:justify-end">
                              <span className="text-right text-[13px] whitespace-nowrap">
                                <strong className="font-semibold text-ac-fg">
                                  {hrs(e.actualHours)}
                                </strong>
                                <span className="block text-[12px] text-ac-muted">
                                  est {hrs(e.estimatedHours)}
                                </span>
                                {w.rules.donePercentEnabled &&
                                  e.donePercent != null && (
                                    <span className="block text-[12px] text-ac-muted">
                                      {e.donePercent}% done
                                    </span>
                                  )}
                              </span>
                              {canEdit && (
                                <span className="flex gap-1">
                                  <button
                                    type="button"
                                    className={cn(buttonClass, "px-2")}
                                    aria-label={`Edit “${e.title}” on ${dayLabel(d)}`}
                                    onClick={() =>
                                      setEditing({ entry: e, date: d })
                                    }
                                  >
                                    <PencilLine
                                      aria-hidden="true"
                                      className="size-4"
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    className={cn(buttonClass, "px-2")}
                                    aria-label={`Delete “${e.title}” on ${dayLabel(d)}`}
                                    disabled={deleting === e.id}
                                    onClick={() => void doDelete(e)}
                                  >
                                    <Trash2
                                      aria-hidden="true"
                                      className="size-4"
                                    />
                                  </button>
                                </span>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
              <p className="flex justify-between px-4 py-3 text-[13px]">
                <span className="font-semibold text-ac-fg">Week total</span>
                <span className="text-ac-muted">
                  {w.entries.length}{" "}
                  {w.entries.length === 1 ? "entry" : "entries"} · est{" "}
                  {hrs(sum(w.entries, "estimatedHours"))} ·{" "}
                  <strong className="text-ac-fg">
                    {hrs(sum(w.entries, "actualHours"))}
                  </strong>
                </span>
              </p>
            </section>

            <div className="grid gap-6">
              <WeekSummary week={w} />
              {canEdit && <BeforeSubmit week={w} days={days} />}
              <section
                aria-labelledby="recent-h"
                className={cn(cardClass, "grid gap-2 p-5")}
              >
                <h2
                  id="recent-h"
                  className="text-[15px] font-semibold text-ac-fg"
                >
                  Recent weeks
                </h2>
                {recent.kind === "loading" ? (
                  <LoadingRows rows={2} label="Loading recent weeks" />
                ) : recent.kind !== "ok" ? (
                  <p className="text-[13px] text-ac-muted">
                    {recent.kind === "conflict"
                      ? NO_RECORD
                      : failMessage(recent)}
                  </p>
                ) : recent.data.data.length === 0 ? (
                  <p className="text-[13px] text-ac-muted">
                    Weeks you save appear here.
                  </p>
                ) : (
                  <ul className="grid divide-y divide-ac-border">
                    {recent.data.data.map((s) => (
                      <li
                        key={s.id}
                        className="flex items-center justify-between gap-2 py-2 text-[13px]"
                      >
                        <button
                          type="button"
                          className="text-left font-medium text-ac-link hover:underline"
                          onClick={() => go(s.weekStart)}
                        >
                          {weekLabel(s.weekStart)}
                        </button>
                        <span className="flex items-center gap-2">
                          <span className="whitespace-nowrap text-ac-muted">
                            {hrs(s.actualHours)}
                          </span>
                          <TimesheetStatusPill status={s.status} />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </>
      )}

      {editing && w && (
        <EntryDialog
          api={api}
          week={w}
          projects={projectList}
          date={editing.date}
          entry={editing.entry}
          onClose={() => setEditing(null)}
          onDone={(e, added) => {
            setEditing(null);
            setProblem(null);
            setSelected(e.workDate);
            setMessage(
              `${added ? "Added" : "Saved"} “${e.title}” on ${dayLabel(e.workDate)}.`,
            );
            reload();
          }}
        />
      )}
      {withdrawing && w && (
        <WithdrawDialog
          api={api}
          week={w}
          onClose={() => setWithdrawing(false)}
          onDone={() => {
            setWithdrawing(false);
            setProblem(null);
            setMessage("Week withdrawn. It is back in draft.");
            reload();
          }}
        />
      )}
      {confirming && w && (
        <SubmitDialog
          api={api}
          week={w}
          onClose={() => setConfirming(false)}
          onDone={(after) => {
            setConfirming(false);
            setProblem(null);
            setMessage(
              `Submitted ${weekLabel(after.weekStart)} for approval${after.approver ? ` to ${after.approver}` : ""}.`,
            );
            reload();
          }}
        />
      )}
    </div>
  );
}

/** Z-34a (D-23 (3)): withdraw a submitted week while the approver has not acted. */
function WithdrawDialog({
  api,
  week,
  onClose,
  onDone,
}: {
  api: ApiClient;
  week: TimesheetWeek;
  onClose: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    const r = await withdrawWeek(api, week.weekStart);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone();
    setProblem(
      r.kind === "conflict"
        ? r.code === "decided"
          ? "Your approver has already acted on this week, so it can't be withdrawn."
          : "This week is not waiting for approval."
        : failMessage(r),
    );
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Withdraw this week?"
      description={`It comes back to you in draft and leaves ${week.approver ?? "your approver"}'s queue. Submit it again when it is ready.`}
      submitLabel="Withdraw"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      {null}
    </FormDialog>
  );
}

function WeekSummary({ week }: { week: TimesheetWeek }) {
  const actual = sum(week.entries, "actualHours");
  const est = sum(week.entries, "estimatedHours");
  const mix = new Map<string, { name: string; client: string; h: number }>();
  for (const e of week.entries) {
    const m = mix.get(e.project.id) ?? {
      name: e.project.name,
      client: e.client.name,
      h: 0,
    };
    m.h += e.actualHours;
    mix.set(e.project.id, m);
  }
  const diff = actual - est;
  return (
    <section
      aria-labelledby="sum-h"
      className={cn(cardClass, "grid gap-3 p-5")}
    >
      <div className="grid gap-0.5">
        <h2 id="sum-h" className="text-[15px] font-semibold text-ac-fg">
          Week summary
        </h2>
        <p className="text-[12px] text-ac-muted">
          {weekLabel(week.weekStart)} · {week.entries.length}{" "}
          {week.entries.length === 1 ? "entry" : "entries"}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-[13px]">
        <dt className="text-ac-muted">Actual</dt>
        <dd className="text-right font-semibold text-ac-fg">{hrs(actual)}</dd>
        <dt className="text-ac-muted">Estimated</dt>
        <dd className="text-right font-semibold text-ac-fg">{hrs(est)}</dd>
      </dl>
      {week.entries.length > 0 && diff !== 0 && (
        <p className="w-fit rounded-full bg-ac-warning-soft px-2.5 py-0.5 text-[12px] font-medium text-ac-fg">
          {diff > 0
            ? `+${hrs(diff)} over estimate`
            : `${hrs(-diff)} under estimate`}
        </p>
      )}
      {mix.size > 0 && (
        <ul
          aria-label="Hours by project"
          className="grid gap-2 border-t border-ac-border pt-3"
        >
          {[...mix.values()].map((m) => (
            <li
              key={m.name + m.client}
              className="flex justify-between gap-2 text-[13px]"
            >
              <span className="grid min-w-0">
                <span className="truncate font-medium text-ac-fg">
                  {m.name}
                </span>
                <span className="truncate text-[12px] text-ac-muted">
                  {m.client}
                </span>
              </span>
              <span className="text-right">
                <span className="font-semibold whitespace-nowrap text-ac-fg">
                  {hrs(m.h)}
                </span>
                <span className="block text-[12px] text-ac-muted">
                  {actual > 0 ? `${Math.round((m.h / actual) * 100)}%` : "–"}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BeforeSubmit({ week, days }: { week: TimesheetWeek; days: string[] }) {
  const empty = days.filter(
    (d) => !isWeekend(d) && !week.entries.some((e) => e.workDate === d),
  );
  const n = week.rules.noteAboveHours;
  const need = daysNeedingNote(week);
  return (
    <section
      aria-labelledby="before-h"
      className={cn(cardClass, "grid gap-2 p-5")}
    >
      <h2 id="before-h" className="text-[15px] font-semibold text-ac-fg">
        Before you submit
      </h2>
      <ul className="grid list-disc gap-1.5 pl-5 text-[13px] text-ac-fg-2">
        <li>Every entry uses a project you were assigned to on that day.</li>
        <li>No day goes over the {week.dailyLimitHours} h daily limit.</li>
        {n < week.dailyLimitHours && (
          <li>
            {need.length
              ? `A day over ${n} h needs a note on one of its entries: ${need.map(dayLabel).join(", ")}.`
              : `A day over ${n} h needs a note on one of its entries.`}
          </li>
        )}
        <li>
          {empty.length === 0
            ? "Every weekday has an entry."
            : `${empty.map(weekdayShort).join(", ")} ${empty.length === 1 ? "has" : "have"} no entries. That is allowed; add time if you worked.`}
        </li>
      </ul>
    </section>
  );
}

function EntryDialog({
  api,
  week,
  projects,
  date,
  entry,
  onClose,
  onDone,
}: {
  api: ApiClient;
  week: TimesheetWeek;
  projects: readonly TimesheetProject[];
  date: string;
  entry?: TimesheetEntry;
  onClose: () => void;
  onDone: (e: TimesheetEntry, added: boolean) => void;
}) {
  const [workDate, setWorkDate] = useState(entry?.workDate ?? date);
  const [clientId, setClientId] = useState(entry?.client.id ?? "");
  const [projectId, setProjectId] = useState(entry?.project.id ?? "");
  const [jiraRef, setJiraRef] = useState(entry?.jiraRef ?? "");
  const [title, setTitle] = useState(entry?.title ?? "");
  const [est, setEst] = useState(entry ? String(entry.estimatedHours) : "");
  const [act, setAct] = useState(entry ? String(entry.actualHours) : "");
  const [note, setNote] = useState(entry?.note ?? "");
  const [done, setDone] = useState(
    entry?.donePercent != null ? String(entry.donePercent) : "",
  );
  const showDone = week.rules.donePercentEnabled;
  const [busy, setBusy] = useState(false);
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

  async function submit() {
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
    else {
      const others = week.entries
        .filter((x) => x.workDate === workDate && x.id !== entry?.id)
        .reduce((n, x) => n + x.actualHours, 0);
      if (others + actual > week.dailyLimitHours)
        e.actualHours = `A day holds at most ${week.dailyLimitHours} hours; ${dayLabel(workDate)} already has ${hrs(others)}.`;
    }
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
    const r = entry
      ? await replaceEntry(api, entry.id, body)
      : await addEntry(api, ws, body);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data, !entry);
    const p = entryProblem(r, week.dailyLimitHours);
    if (p?.field) setErrors({ [p.field]: p.message });
    else setProblem(p?.message ?? failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={entry ? "Edit entry" : "Add entry"}
      description="Log time against a project you are assigned to. The Jira reference is plain text; nothing is looked up."
      submitLabel={entry ? "Save" : "Add"}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <SelectField
        label="Day"
        value={workDate}
        error={errors.workDate}
        options={weekDays(ws).map((d) => ({ value: d, label: dayLabel(d) }))}
        onChange={(e) => {
          setWorkDate(e.target.value);
          setErrors({});
        }}
      />
      {onDay.length === 0 ? (
        <p
          role="note"
          className="rounded-lg bg-ac-hover px-3 py-2 text-[13px] text-ac-fg"
        >
          You have no project assignment on {dayLabel(workDate)}. Ask your
          project manager to assign you.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Client"
            value={clientId}
            required
            error={errors.clientId}
            options={[
              { value: "", label: "Choose a client" },
              ...clients.map((c) => ({ value: c.id, label: c.name })),
            ]}
            onChange={(e) => {
              setClientId(e.target.value);
              setProjectId("");
            }}
          />
          <SelectField
            label="Project"
            value={projectId}
            required
            disabled={!clientId}
            error={errors.projectId}
            options={[
              {
                value: "",
                label: clientId ? "Choose a project" : "Choose a client first",
              },
              ...forClient.map((p) => ({
                value: p.project.id,
                label: p.project.name,
              })),
            ]}
            onChange={(e) => setProjectId(e.target.value)}
          />
        </div>
      )}
      <TextField
        label="Jira reference (optional)"
        hint="For example KRT-1051"
        value={jiraRef}
        maxLength={30}
        error={errors.jiraRef}
        onChange={(e) => setJiraRef(e.target.value)}
      />
      <TextField
        label="Title"
        value={title}
        required
        maxLength={120}
        error={errors.title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Estimated hours"
          type="number"
          inputMode="decimal"
          min={0}
          max={24}
          step={0.25}
          value={est}
          required
          error={errors.estimatedHours}
          onChange={(e) => setEst(e.target.value)}
        />
        <TextField
          label="Actual hours"
          type="number"
          inputMode="decimal"
          min={0}
          max={24}
          step={0.25}
          value={act}
          required
          error={errors.actualHours}
          onChange={(e) => setAct(e.target.value)}
        />
      </div>
      <TextField
        label="Note (optional)"
        hint={
          week.rules.noteAboveHours < week.dailyLimitHours
            ? `Needed on one entry of a day over ${week.rules.noteAboveHours} h.`
            : undefined
        }
        value={note}
        maxLength={500}
        error={errors.note}
        onChange={(e) => setNote(e.target.value)}
      />
      {showDone && (
        <TextField
          label="Done % (optional)"
          hint="How much of the task is done, 0 to 100."
          inputMode="numeric"
          value={done}
          error={errors.donePercent}
          onChange={(e) => setDone(e.target.value)}
        />
      )}
    </FormDialog>
  );
}

function SubmitDialog({
  api,
  week,
  onClose,
  onDone,
}: {
  api: ApiClient;
  week: TimesheetWeek;
  onClose: () => void;
  onDone: (w: TimesheetWeek) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const days = weekDays(week.weekStart);
  const zero = days.filter(
    (d) =>
      !isWeekend(d) &&
      sum(
        week.entries.filter((e) => e.workDate === d),
        "actualHours",
      ) === 0,
  );

  const n = week.rules.noteAboveHours;
  const need = daysNeedingNote(week);

  async function submit() {
    if (need.length) {
      setProblem(
        `Add a note to an entry on ${need.map(dayLabel).join(", ")}: a day over ${n} h needs one.`,
      );
      return;
    }
    setBusy(true);
    setProblem(null);
    const r = await submitWeek(api, week.weekStart);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid" && r.fields.entries === "note_required")
      return setProblem(
        `A day over ${n} h needs a note on one of its entries. Add the note and submit again.`,
      );
    if (r.kind === "conflict")
      setProblem(
        r.code === "no_approver"
          ? "Nobody can approve your timesheet yet. Ask HR to set your reporting manager."
          : r.code === "empty_week"
            ? "Add at least one entry before submitting the week."
            : "This week was already submitted.",
      );
    else setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Submit timesheet for ${weekLabel(week.weekStart)}?`}
      description={`It goes to ${week.approver ?? "your approver"}. You can't change it while it waits; if it is returned, you can fix it and submit again.`}
      submitLabel="Submit week"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <table aria-label="Hours by day" className="w-full text-[13px]">
        <tbody>
          {days.map((d) => (
            <tr key={d} className="border-b border-ac-border last:border-0">
              <th
                scope="row"
                className="py-1.5 text-left font-normal text-ac-fg-2"
              >
                {dayLabel(d)}
              </th>
              <td className="py-1.5 text-right font-medium text-ac-fg">
                {hrs(
                  sum(
                    week.entries.filter((e) => e.workDate === d),
                    "actualHours",
                  ),
                )}
              </td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="pt-2 text-left font-semibold text-ac-fg">
              Week total
            </th>
            <td className="pt-2 text-right font-semibold text-ac-fg">
              {hrs(sum(week.entries, "actualHours"))}
            </td>
          </tr>
        </tbody>
      </table>
      {zero.length > 0 && (
        <p
          role="note"
          className="rounded-lg bg-ac-warning-soft px-3 py-2 text-[13px] text-ac-fg"
        >
          {zero.map(dayLabel).join(", ")} {zero.length === 1 ? "has" : "have"}{" "}
          zero hours.
        </p>
      )}
    </FormDialog>
  );
}
