"use client";
// Timesheet (13-01, 13-02; TIME-001 to TIME-008): a week of entries on assigned projects, saved as
// each entry is saved, copy last week, and submit for approval. Provisional rules (IMP-068): 12
// actual hours a day, the same approver as leave, approved weeks locked. The company's rules
// (IMP-160/161): the deadline, a late or overdue mark, a note on a long day, Done % when the company
// uses it, and a reopened week's reason.
//
// Layout (owner design export 2026-12-12, Timesheet.dc.html; audit UX-C-001 to UX-C-015): one header
// card with the week stepper and the status band, the day strip, the entries table and the side
// column. Below 900px the mobile design (TimesheetMobile.dc.html): a day tablist, entry cards and a
// sticky bar with Add entry and Submit week. Feedback stays inline (UX-C-016: the app has no toast).
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Copy,
  Info,
  Send,
  Users,
} from "lucide-react";
import {
  Busy,
  ErrorState,
  FormDialog,
  LoadingRows,
  PageHeader,
  StatusPill,
  buttonClass,
  primaryClass,
  IconTip,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { runToast, toasts } from "@/components/app/toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { failMessage, type Result } from "@/lib/api-result";
import { listMyHolidays } from "@/features/organization/org-client";
import { cn } from "@/lib/utils";
import { EntrySheet, type EntryMode } from "./entry-sheet";
import {
  STATUS_WORDS,
  addDays,
  copyLastWeek,
  dayLabel,
  daysNeedingNote,
  deadlineText,
  deleteEntry,
  hrs,
  isWeekend,
  mondayOf,
  myProjects,
  myWeek,
  myWeeks,
  submitWeek,
  sumHours,
  withdrawWeek,
  addEntry,
  weekDays,
  weekLabel,
  type TimesheetEntry,
  type TimesheetStatus,
  type TimesheetWeek,
} from "./timesheets-client";
import type { Holidays } from "./day-marks";
import { useNarrow } from "./use-narrow";
import {
  DayStrip,
  EntriesTable,
  MobileBar,
  MobileWeek,
  type EntryActions,
} from "./week-table";
import { BeforeSubmit, RecentWeeks, WeekBadge, WeekSummary } from "./week-side";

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

// The stepper's ghost buttons (Timesheet.dc.html L1011-1013): 32×30 inside the 32px group.
const stepClass =
  "ac-hit grid h-[30px] w-8 place-items-center text-ac-fg-2 outline-none transition-colors duration-(--duration-fast) hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 first:rounded-l-[3px] last:rounded-r-[3px]";

type Editing = { mode: EntryMode; entry?: TimesheetEntry; date: string };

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
  const narrow = useNarrow();
  const [ws, setWs] = useState(mondayOf(start ?? today));
  const [selected, setSelected] = useState(
    start && mondayOf(start) !== mondayOf(today) ? mondayOf(start) : today,
  );
  const [week, reloadWeek] = useLoad(() => myWeek(api, ws), [api, ws]);
  const [projects] = useLoad(() => myProjects(api, ws), [api, ws]);
  const [recent, reloadRecent] = useLoad(() => myWeeks(api), [api]);
  // The person's own holidays, to mark their days (IMP-422). A week can run into a new year. An optional
  // holiday counts once chosen and approved (Z-35b). If the list can't be read, the days stay plain.
  const lastYear = addDays(ws, 6).slice(0, 4);
  const [holidayList] = useLoad(async (): Promise<Result<[string, string][]>> => {
    const lists = await Promise.all([...new Set([ws.slice(0, 4), lastYear])].map((y) => listMyHolidays(api, Number(y))));
    return {
      kind: "ok",
      data: lists.flatMap((l) => (l.kind === "ok" ? l.data : [])).filter((h) => !h.optional || h.choice === "approved").map((h) => [h.date, h.name]),
    };
  }, [api, ws.slice(0, 4), lastYear]);
  const holidays: Holidays = new Map(holidayList.kind === "ok" ? holidayList.data : []);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  const go = (monday: string) => {
    setWs(monday);
    setSelected(mondayOf(today) === monday ? today : monday);
  };
  const reload = () => {
    reloadWeek();
    reloadRecent();
  };

  // Outcomes are toasts (D-68); a deleted entry can be put back from the toast (Undo), which adds
  // it again with the same fields (it gets a new id).
  async function doDelete(e: TimesheetEntry) {
    setDeleting(e.id);
    const r = await deleteEntry(api, e.id);
    setDeleting(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok")
      toasts.success({
        title: "Entry deleted",
        description: `Deleted “${e.title}” from ${dayLabel(e.workDate)}.`,
        actions: [{ label: "Undo", onClick: () => void undoDelete(e) }],
      });
    else
      toasts.error({
        title: "Couldn't delete the entry",
        description:
          r.kind === "conflict"
            ? "This week can't change now: it is waiting for approval or approved."
            : failMessage(r),
      });
    reload();
  }

  async function undoDelete(e: TimesheetEntry) {
    await runToast(
      () =>
        addEntry(api, mondayOf(e.workDate), {
          projectId: e.project.id,
          workDate: e.workDate,
          title: e.title,
          jiraRef: e.jiraRef,
          estimatedHours: e.estimatedHours,
          actualHours: e.actualHours,
          ...(e.donePercent != null ? { donePercent: e.donePercent } : {}),
          ...(e.note ? { note: e.note } : {}),
        }),
      {
        loading: { title: "Restoring the entry…" },
        done: (r) => {
          if (r.kind === "signed_out") {
            goToSignIn();
            return null;
          }
          return r.kind === "ok"
            ? { phase: "success", title: "Entry restored", description: `“${e.title}” is back on ${dayLabel(e.workDate)}.` }
            : { phase: "error", title: "Couldn't restore the entry", description: failMessage(r) };
        },
      },
    );
    reload();
  }

  async function recall(weekStart: string) {
    await runToast(() => withdrawWeek(api, weekStart), {
      loading: { title: "Recalling the timesheet…" },
      done: (r) => {
        if (r.kind === "signed_out") {
          goToSignIn();
          return null;
        }
        if (r.kind === "ok") return { phase: "success", title: "Timesheet recalled", description: "Week withdrawn. It is back in draft." };
        return {
          phase: "error",
          title: "Couldn't recall the timesheet",
          description: r.kind === "conflict" ? "Your approver has already acted on this week, so it can't be withdrawn." : failMessage(r),
        };
      },
    });
    reload();
  }

  async function doCopy() {
    setCopying(true);
    const r = await copyLastWeek(api, ws);
    setCopying(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      const n = r.data.entries.length;
      toasts.success({
        title: n === 0 ? "Nothing copied" : "Last week copied",
        description:
          n === 0
            ? "Nothing was copied: last week's projects aren't assigned to you this week."
            : `Copied ${n} ${n === 1 ? "entry" : "entries"} from last week, with actual hours at zero. Fill in the hours you worked.`,
      });
    } else if (r.kind === "conflict") {
      const description =
        r.code === "nothing_to_copy"
          ? "Last week has no entries to copy."
          : r.code === "week_not_empty"
            ? "This week already has entries, so last week isn't copied."
            : r.code === "no_employee_record"
              ? NO_RECORD
              : "This week can't change now: it is waiting for approval or approved.";
      toasts.error({ title: "Couldn't copy last week", description });
    } else toasts.error({ title: "Couldn't copy last week", description: failMessage(r) });
    reload();
  }

  const w = week.kind === "ok" ? week.data : null;
  const canEdit = w ? w.status === "draft" || w.status === "rejected" : false;
  const days = weekDays(ws);
  const projectList = projects.kind === "ok" ? projects.data.data : [];
  const actions: EntryActions = {
    onAdd: (date) => setEditing({ mode: "add", date }),
    onEdit: (entry) => setEditing({ mode: "edit", entry, date: entry.workDate }),
    // A copy goes to today when today is in this week, else to the entry's own day; the form
    // lets the person pick another day.
    onCopy: (entry) =>
      setEditing({
        mode: "copy",
        entry,
        date: days.includes(today) ? today : entry.workDate,
      }),
    onDelete: (entry) => void doDelete(entry),
  };

  const toolbar = (
    <>
      <div
        role="group"
        aria-label="Week"
        className="flex h-8 items-center rounded-xs border border-ac-border-strong bg-ac-card"
      >
        <IconTip tip="Previous week">
          <button
            type="button"
            className={stepClass}
            aria-label="Previous week"
            onClick={() => go(addDays(ws, -7))}
          >
            <ChevronLeft aria-hidden="true" className="size-4" />
          </button>
        </IconTip>
        <h2
          id="week-h"
          aria-live="polite"
          className="num border-x border-ac-border px-2.5 text-[13px] leading-[30px] font-semibold whitespace-nowrap text-ac-fg"
        >
          {weekLabel(ws)}
        </h2>
        <IconTip tip="Next week">
          <button
            type="button"
            className={stepClass}
            aria-label="Next week"
            onClick={() => go(addDays(ws, 7))}
          >
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        </IconTip>
      </div>
      {ws !== mondayOf(today) && (
        <button
          type="button"
          className={buttonClass}
          onClick={() => go(mondayOf(today))}
        >
          This week
        </button>
      )}
      {w?.canWithdraw && (
        <button
          type="button"
          className={buttonClass}
          onClick={() => setWithdrawing(true)}
        >
          Withdraw week
        </button>
      )}
      {w && canEdit && w.entries.length === 0 && (
        <button
          type="button"
          className={buttonClass}
          disabled={copying}
          onClick={() => void doCopy()}
        >
          <Busy
            busy={copying}
            label="Copying last week"
            icon={Copy}
            >
            Copy last week
          </Busy>
        </button>
      )}
      {w && canEdit && !narrow && (
        <button
          type="button"
          className={primaryClass}
          disabled={w.entries.length === 0}
          onClick={() => setConfirming(true)}
        >
          <Send aria-hidden="true" className="size-4" />
          Submit week
        </button>
      )}
    </>
  );

  const band = w && (
    <div className="flex flex-wrap items-center gap-x-[18px] gap-y-2.5 rounded-b-[14px] border-t border-ac-border bg-ac-surface-2 px-5 py-[11px] text-[13px]">
      {/* On the band's own grey, Draft's grey badge needs an edge to be seen (IMP-421). */}
      <WeekBadge status={w.status} dot className={w.status === "draft" ? "border border-ac-border-strong bg-ac-card" : undefined} />
      {w.late && <WeekFlag kind="late" />}
      {w.overdue && <WeekFlag kind="overdue" />}
      <span className="text-ac-fg-2">
        {w.updatedAt
          ? `All changes saved · last saved ${new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23", day: "numeric", month: "short" }).format(new Date(w.updatedAt))}`
          : "Nothing saved yet"}
      </span>
      <span className="text-ac-muted">
        Due {deadlineText(w.rules.deadlineAt, timeZone)}
      </span>
      <span className="inline-flex items-center gap-1.5 text-ac-muted">
        <Users aria-hidden="true" className="size-3.5 shrink-0" />
        {w.approver
          ? `Approver: ${w.approver}`
          : "No approver yet: ask HR to set your reporting manager"}
      </span>
      <span className="inline-flex items-center gap-1.5 text-ac-muted md:ml-auto">
        <Info aria-hidden="true" className="size-3.5 shrink-0" />
        Daily limit {w.dailyLimitHours} h (provisional policy value)
      </span>
    </div>
  );

  const side = w && (
    <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
      <WeekSummary week={w} today={today} />
      {canEdit && <BeforeSubmit week={w} today={today} holidays={holidays} />}
      <RecentWeeks recent={recent} noRecord={NO_RECORD} onOpen={go} />
    </div>
  );

  return (
    <div className="grid gap-5">
      <PageHeader
        title="Timesheet"
        description="Log time against projects you are assigned to. Entries lock once approved."
        actions={toolbar}
        stats={band}
      />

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
      ) : narrow ? (
        <>
          <MobileWeek
            week={w}
            days={days}
            today={today}
            holidays={holidays}
            selected={selected}
            onSelect={setSelected}
            canEdit={canEdit}
            deleting={deleting}
            actions={actions}
          />
          {side}
          <MobileBar
            week={w}
            selected={days.includes(selected) ? selected : ws}
            canEdit={canEdit}
            onAdd={() =>
              setEditing({
                mode: "add",
                date: days.includes(selected) ? selected : ws,
              })
            }
            onSubmit={() => setConfirming(true)}
          />
        </>
      ) : (
        <>
          <DayStrip week={w} days={days} today={today} holidays={holidays} onPick={setSelected} />
          <div className="flex flex-wrap items-start gap-5">
            <div className="min-w-0 flex-[999_1_620px]">
              <EntriesTable
                week={w}
                days={days}
                today={today}
                holidays={holidays}
                canEdit={canEdit}
                deleting={deleting}
                actions={actions}
              />
            </div>
            {side}
          </div>
        </>
      )}

      {editing && w && (
        <EntrySheet
          api={api}
          week={w}
          projects={projectList}
          date={editing.date}
          entry={editing.entry}
          mode={editing.mode}
          onClose={() => setEditing(null)}
          onDone={(e, added) => {
            setEditing(null);
            setSelected(e.workDate);
            toasts.success({
              title: added ? "Entry added" : "Entry saved",
              description: `${added ? "Added" : "Saved"} “${e.title}” on ${dayLabel(e.workDate)}.`,
            });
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
            toasts.success({ title: "Week withdrawn", description: "Week withdrawn. It is back in draft." });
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
            // The design's toast: "Timesheet submitted" with Recall (the withdraw, while the
            // approver has not acted).
            toasts.success({
              title: "Timesheet submitted",
              description: `Submitted ${weekLabel(after.weekStart)} for approval${after.approver ? ` to ${after.approver}` : ""}.`,
              actions: [{ label: "Recall", onClick: () => void recall(after.weekStart) }],
            });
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

/** The submit confirmation (Timesheet.dc.html L1174-1186; UX-C-014): an alertdialog, 440px, with the
 *  hours by day, "Keep editing" and "Submit for approval". */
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
      sumHours(
        week.entries.filter((e) => e.workDate === d),
        "actualHours",
      ) === 0,
  );

  const n = week.rules.noteAboveHours;
  const need = daysNeedingNote(week);

  async function submit() {
    if (busy) return;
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
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        role="alertdialog"
        // An alert dialog closes only by its buttons or Escape, not by a click outside.
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        className="max-w-[440px] gap-0 rounded-[16px] bg-ac-popover p-[22px] shadow-(--ac-shadow-pop)"
      >
        <DialogTitle className="text-[16px]">
          Submit timesheet for {weekLabel(week.weekStart)}?
        </DialogTitle>
        <div className="mt-2.5 grid gap-2.5 text-[13px] text-ac-fg-2">
          <DialogDescription className="text-[13px] text-ac-fg-2">
            <strong className="num font-semibold text-ac-fg">
              {hrs(sumHours(week.entries, "actualHours"))}
            </strong>{" "}
            across {week.entries.length}{" "}
            {week.entries.length === 1 ? "entry" : "entries"} goes to{" "}
            {week.approver ?? "your approver"}. You can&apos;t change it while
            it waits; if it is returned, you can fix it and submit again.
          </DialogDescription>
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
                  <td className="num py-1.5 text-right font-medium text-ac-fg">
                    {hrs(
                      sumHours(
                        week.entries.filter((e) => e.workDate === d),
                        "actualHours",
                      ),
                    )}
                  </td>
                </tr>
              ))}
              <tr>
                <th
                  scope="row"
                  className="pt-2 text-left font-semibold text-ac-fg"
                >
                  Week total
                </th>
                <td className="num pt-2 text-right font-semibold text-ac-fg">
                  {hrs(sumHours(week.entries, "actualHours"))}
                </td>
              </tr>
            </tbody>
          </table>
          {zero.length > 0 && (
            <p
              role="note"
              className="rounded-lg bg-ac-warning-soft px-3 py-2 text-[13px] text-ac-fg"
            >
              {zero.map(dayLabel).join(", ")}{" "}
              {zero.length === 1 ? "has" : "have"} zero hours.
            </p>
          )}
        </div>
        {problem && (
          <p
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg"
          >
            <CircleAlert
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-ac-error"
            />
            {problem}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={onClose}
          >
            Keep editing
          </button>
          {/* aria-disabled, not disabled, while busy: the button keeps focus (UX-F-040). */}
          <button
            type="button"
            className={primaryClass}
            aria-disabled={busy || undefined}
            onClick={() => void submit()}
          >
            <Busy busy={busy} label="Submitting for approval">
              Submit for approval
            </Busy>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
