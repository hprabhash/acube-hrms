"use client";
// Saved reports (IMP-181; RPT-002, owner decision 2026-12-16 item 23): the viewer's saved reports and
// those shared with a role they hold; one saved report run now under the viewer's own access, with an
// export the API records; and, for its owner, changing, scheduling and deleting it. A schedule tells
// the chosen people by email with a link, never the figures (the design's Schedule drawer; its format
// and free-text recipients are not built, IMP-181 as-built).
import { useId, useState } from "react";
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { Clock, Download, Pencil, Trash2 } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  SelectField,
  TextField,
  buttonClass,
  cardClass,
  dangerClass,
} from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { Skeleton } from "@/components/ui/skeleton";
import { RadioGroup } from "@/components/app/radio-group";
import { ExportFormats } from "./export-formats";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  AttendanceResult,
  HeadcountResult,
  LeaveResult,
  MovementResult,
  TimesheetResult,
  BillableExpenseResult,
  UtilisationResult,
  AssetResult,
  HelpdeskResult,
  ClaimsAdvancesResult,
  AccessReviewResult,
  TITLES,
} from "./reports";
import { SaveReportDialog } from "./save-report-dialog";
import {
  WEEKDAYS,
  deleteSaved,
  exportSaved,
  getSaved,
  listSaved,
  dayOptions,
  ordinal,
  periodLabel,
  removeSchedule,
  runSaved,
  savedAudience,
  scheduleLabel,
  setSchedule,
  type ReportCadence,
  type SavedReport,
} from "./saved-reports-client";

const shortDate = (d: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${d}T00:00:00Z`));

function filters(s: SavedReport): string {
  const parts = [s.branch?.name ?? "All branches", s.department?.name ?? "All departments"];
  return parts.join(" · ");
}

// ---- The list ----

export function SavedReportsList({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => listSaved(api), [api]);
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading saved reports" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const rows = Array.from(state.data.data);
  const scheduled = rows.some((r) => r.mine && r.schedule);
  if (rows.length === 0)
    return (
      <EmptyState
        title="No saved reports yet"
        action={
          <Link href="/reports" className={buttonClass}>
            Open reports
          </Link>
        }
      >
        Open a report, choose its period and filters, then save it. Saved
        reports shared with your roles show here too.
      </EmptyState>
    );
  return (
    <div className="grid gap-4">
      {scheduled && !state.data.emailReady && (
        <p
          role="status"
          className="rounded-lg border border-ac-border bg-ac-hover px-4 py-3 text-[13px] text-ac-fg"
        >
          Your company does not send email yet, so scheduled reports wait. They
          go once an administrator turns on email sending.
        </p>
      )}
      <section aria-label="Saved reports" className={cn(cardClass, "min-w-0")}>
        <ScrollRegion label="Saved reports, scrollable">
          <table
            aria-label="Saved reports"
            className="w-full min-w-[720px] text-[13px]"
          >
            <thead>
              <tr className="border-b border-ac-border">
                {["Name", "Report", "Period", "Shared with", "Owner", "Schedule"].map(
                  (h) => (
                    <th key={h} scope="col" className={thClass}>
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-ac-border last:border-0"
                >
                  <td className={tdClass}>
                    <Link
                      href={`/reports/saved/${r.id}`}
                      className="font-medium text-ac-fg underline-offset-2 hover:underline"
                    >
                      {r.name}
                    </Link>
                  </td>
                  <td className={tdClass}>{TITLES[r.reportKey]}</td>
                  <td className={tdClass}>{periodLabel(r)}</td>
                  <td className={tdClass}>
                    {r.sharedWith.length === 0
                      ? "Only the owner"
                      : r.sharedWith.map((x) => x.name).join(", ")}
                  </td>
                  <td className={tdClass}>
                    {r.mine ? "You" : r.owner.displayName}
                  </td>
                  <td className={tdClass}>
                    {r.schedule ? scheduleLabel(r.schedule) : "Not scheduled"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </section>
    </div>
  );
}

// ---- One saved report ----

export function SavedReportView({
  api,
  id,
  onDeleted,
  canExport = true,
  openUrl = (url) => window.location.assign(url),
}: {
  api: ApiClient;
  id: string;
  onDeleted: () => void;
  /** reports.export (D-08): without it the report shows no export. */
  canExport?: boolean;
  openUrl?: (url: string) => void;
}) {
  const [state, reload] = useLoad(() => getSaved(api, id), [api, id]);
  const [dialog, setDialog] = useState<
    null | "edit" | "schedule" | "delete"
  >(null);
  const [note, setNote] = useState<string | null>(null);
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the saved report" />;
  if (state.kind === "not_found")
    return (
      <EmptyState
        title="Saved report not found"
        action={
          <Link href="/reports/saved" className={buttonClass}>
            Back to saved reports
          </Link>
        }
      >
        It was deleted, or it is no longer shared with you.
      </EmptyState>
    );
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  return (
    <div className="grid gap-4">
      <section
        aria-label="About this saved report"
        className={cn(cardClass, "grid gap-3 px-5 py-4")}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid gap-0.5">
            <h2 className="text-[17px] font-semibold text-ac-fg">{s.name}</h2>
            <p className="text-[13px] text-ac-muted">
              {TITLES[s.reportKey]} · {periodLabel(s)} · {filters(s)}
            </p>
            <p className="text-[12px] text-ac-muted">
              {s.mine ? "Saved by you" : `Saved by ${s.owner.displayName}`}
              {s.sharedWith.length > 0 &&
                ` · Shared with ${s.sharedWith.map((r) => r.name).join(", ")}`}
            </p>
          </div>
          {s.mine && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass}
                onClick={() => setDialog("edit")}
              >
                <Pencil aria-hidden="true" className="size-4" />
                Change
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() => setDialog("schedule")}
              >
                <Clock aria-hidden="true" className="size-4" />
                Schedule
              </button>
              <button
                type="button"
                className={dangerClass}
                onClick={() => setDialog("delete")}
              >
                <Trash2 aria-hidden="true" className="size-4" />
                Delete
              </button>
            </div>
          )}
        </div>
        {s.schedule && (
          <ScheduleSummary
            api={api}
            s={s}
            onRemoved={() => {
              setNote("The schedule is stopped.");
              reload();
            }}
          />
        )}
        {note && (
          <p role="status" className="text-[13px] text-ac-fg">
            {note}
          </p>
        )}
      </section>
      <RunView api={api} s={s} exportButton={canExport ? <ExportSavedButton api={api} id={s.id} openUrl={openUrl} /> : undefined} />
      {dialog === "edit" && (
        <SaveReportDialog
          api={api}
          reportKey={s.reportKey}
          existing={s}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            setNote("Saved.");
            reload();
          }}
        />
      )}
      {dialog === "schedule" && (
        <ScheduleDialog
          api={api}
          s={s}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            setNote("Report scheduled.");
            reload();
          }}
        />
      )}
      {dialog === "delete" && (
        <DeleteDialog
          api={api}
          s={s}
          onClose={() => setDialog(null)}
          onDeleted={onDeleted}
        />
      )}
    </div>
  );
}

function ScheduleSummary({
  api,
  s,
  onRemoved,
}: {
  api: ApiClient;
  s: SavedReport;
  onRemoved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sc = s.schedule!;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-ac-hover px-3 py-2">
      <div className="grid gap-0.5 text-[13px]">
        <p className="font-medium text-ac-fg">{scheduleLabel(sc)}</p>
        <p className="text-[12px] text-ac-muted">
          Next on {shortDate(sc.nextRunOn)}
          {sc.recipients &&
            ` · To ${sc.recipients.map((u) => u.displayName).join(", ")}`}
          . An email with a link, never the figures.
        </p>
        {problem && (
          <p role="alert" className="text-[12px] text-ac-error">
            {problem}
          </p>
        )}
      </div>
      {s.mine && (
        <button
          type="button"
          className={buttonClass}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setProblem(null);
            const r = await removeSchedule(api, s.id);
            setBusy(false);
            if (r.kind === "ok" || r.kind === "not_found") onRemoved();
            else setProblem(failMessage(r));
          }}
        >
          Stop schedule
        </button>
      )}
    </div>
  );
}

/** Why a saved-report export was refused, in words (D-08). */
/** The saved report's export (D-08), made by the API (features/files/export-button.tsx). */
function ExportSavedButton({ api, id, openUrl }: { api: ApiClient; id: string; openUrl: (url: string) => void }) {
  return (
    <ExportFormats
      api={api}
      start={(format) => exportSaved(api, id, format)}
      openUrl={openUrl}
      forbidden="You need the report export permission to export. Ask an administrator."
    />
  );
}

function RunView({ api, s, exportButton }: { api: ApiClient; s: SavedReport; exportButton: React.ReactNode }) {
  const [state, reload] = useLoad(
    () => runSaved(api, s.id),
    [api, s.id, s.version],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Running the report" />;
  if (state.kind === "forbidden")
    return (
      <EmptyState title="You can't run this report">
        It needs access you don't have, such as the employee directory or the
        report's module. Ask an administrator.
      </EmptyState>
    );
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const r = state.data;
  return (
    <div className="grid gap-2">
      <p className="text-[12px] text-ac-muted">
        Run now for{" "}
        {r.accessReview
          ? shortDate(r.accessReview.asOf)
          : r.headcount
          ? shortDate(r.to)
          : `${shortDate(r.from)} to ${shortDate(r.to)}`}
        , showing only what your access shows.
      </p>
      {r.headcount ? (
        <HeadcountResult r={r.headcount} exportButton={exportButton} />
      ) : r.movement ? (
        <MovementResult r={r.movement} exportButton={exportButton} />
      ) : r.leave ? (
        <LeaveResult r={r.leave} exportButton={exportButton} />
      ) : r.attendance ? (
        <AttendanceResult r={r.attendance} exportButton={exportButton} />
      ) : r.timesheets ? (
        <TimesheetResult r={r.timesheets} exportButton={exportButton} />
      ) : r.billableExpenses ? (
        <BillableExpenseResult r={r.billableExpenses} exportButton={exportButton} />
      ) : r.utilisation ? (
        <UtilisationResult r={r.utilisation} exportButton={exportButton} />
      ) : r.assets ? (
        <AssetResult r={r.assets} exportButton={exportButton} />
      ) : r.helpdesk ? (
        <HelpdeskResult r={r.helpdesk} exportButton={exportButton} />
      ) : r.claimsAdvances ? (
        <ClaimsAdvancesResult r={r.claimsAdvances} exportButton={exportButton} />
      ) : r.accessReview ? (
        <AccessReviewResult r={r.accessReview} exportButton={exportButton} />
      ) : null}
    </div>
  );
}

// ---- Scheduling ----

const CADENCES: { value: ReportCadence; label: string }[] = [
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
];

export function ScheduleDialog({
  api,
  s,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  s: SavedReport;
  onClose: () => void;
  onSaved: () => void;
}) {
  const cadenceId = useId();
  const sc = s.schedule;
  const [cadence, setCadence] = useState<ReportCadence>(
    sc?.cadence ?? "monthly",
  );
  const [weekday, setWeekday] = useState(String(sc?.weekday ?? 1));
  const [day, setDay] = useState(String(sc?.dayOfMonth ?? 1));
  const [time, setTime] = useState(sc?.sendTime ?? "09:00");
  const [chosen, setChosen] = useState<string[]>(
    sc?.recipients ? sc.recipients.map((u) => u.id) : [],
  );
  const [people] = useLoad(() => savedAudience(api, s.id), [api, s.id]);
  // Z-40e1 (D-30 (2)): a file only for an aggregate report while the company allows it.
  const [attach, setAttach] = useState<string>(sc?.attachFormat ?? "");
  const attachable = people.kind === "ok" && people.data.attachable;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit() {
    setProblem(null);
    const e: Record<string, string> = {};
    if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time))
      e.sendTime = "Choose a time of day.";
    if (chosen.length === 0) e.recipientIds = "Choose at least one person.";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setBusy(true);
    const r = await setSchedule(api, s.id, {
      cadence,
      weekday: cadence === "weekly" ? Number(weekday) : null,
      dayOfMonth: cadence === "weekly" ? null : Number(day),
      sendTime: time,
      recipientIds: chosen,
      attachFormat: attachable && attach ? (attach as "csv" | "xlsx" | "pdf") : null,
    });
    setBusy(false);
    if (r.kind === "ok") {
      onSaved();
      return;
    }
    if (r.kind === "invalid" && r.fields.recipientIds) {
      setErrors({
        recipientIds:
          "Someone chosen can no longer open this report. Choose again.",
      });
      return;
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Schedule · ${s.name}`}
      description="Delivered by email to the people you choose: the report's name and period and a link to it. Each of them sees only what their own access shows."
      submitLabel="Schedule"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      {/* UX-E-422: "How often" as a segmented chip group (Reports.dc.html script L2273). */}
      <div className="grid gap-1.5">
        <span id={cadenceId} className="text-[13px] text-ac-fg">
          How often
        </span>
        <RadioGroup aria-labelledby={cadenceId} className="flex flex-wrap gap-1.5">
          {CADENCES.map((c) => (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={cadence === c.value}
              onClick={() => setCadence(c.value)}
              className={cn(
                "ac-hit h-8 rounded-[16px] border px-3.5 text-[13px] outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                cadence === c.value
                  ? "border-ac-primary bg-ac-primary-soft font-semibold text-ac-primary-soft-fg"
                  : "border-ac-border bg-ac-card font-medium text-ac-fg-2 hover:bg-ac-hover hover:text-ac-fg",
              )}
            >
              {c.label}
            </button>
          ))}
        </RadioGroup>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {cadence === "weekly" ? (
          <SelectField
            label="Send on"
            value={weekday}
            options={WEEKDAYS.map((d, i) => ({ value: String(i + 1), label: d }))}
            onChange={(e) => setWeekday(e.target.value)}
          />
        ) : (
          <SelectField
            label="Send on"
            value={day}
            hint={
              cadence === "quarterly"
                ? day === "31"
                  ? "The last day of March, June, September and December."
                  : "That day of January, April, July and October."
                : day === "31"
                  ? "The last day of every month: the 28th, 29th, 30th or 31st."
                  : "Days 1 to 28, so every month has one, or the last day."
            }
            options={dayOptions()}
            onChange={(e) => setDay(e.target.value)}
          />
        )}
        <TextField
          label="At"
          type="time"
          step={60}
          value={time}
          error={errors.sendTime}
          hint="Your company's time zone."
          onChange={(e) => setTime(e.target.value)}
        />
      </div>
      {attachable && (
        <SelectField
          label="Attach a file"
          value={attach}
          hint="Made for each recipient under their own access when it is sent. Recipients who must use two-step verification, or who may not export reports, get the link only."
          options={[
            { value: "", label: "No file, a link only" },
            { value: "csv", label: "CSV" },
            { value: "xlsx", label: "Excel workbook" },
            { value: "pdf", label: "PDF" },
          ]}
          onChange={(e) => setAttach(e.target.value)}
        />
      )}
      <fieldset className="grid gap-1.5">
        <legend className="mb-1 text-[13px] text-ac-fg">Recipients</legend>
        <p className="text-[12px] text-ac-muted">
          People who can open this saved report: you, and people in the roles
          it is shared with.
        </p>
        {people.kind === "loading" ? (
          // The shape of the people list that replaces it (UX-F-044).
          <div role="status" aria-label="Loading people" className="grid gap-2 rounded-lg border border-ac-border p-2">
            <Skeleton className="h-4 w-1/2 rounded" />
            <Skeleton className="h-4 w-2/5 rounded" />
            <Skeleton className="h-4 w-3/5 rounded" />
          </div>
        ) : people.kind !== "ok" ? (
          <p role="alert" className="text-[13px] text-ac-error">
            {failMessage(people)}
          </p>
        ) : (
          <div className="grid max-h-[180px] gap-1 overflow-y-auto rounded-lg border border-ac-border p-2">
            {people.data.data.map((u) => (
              <label
                key={u.id}
                className="flex items-center gap-2 text-[13px] text-ac-fg"
              >
                <input
                  type="checkbox"
                  checked={chosen.includes(u.id)}
                  onChange={(e) =>
                    setChosen((c) =>
                      e.target.checked
                        ? [...c, u.id]
                        : c.filter((x) => x !== u.id),
                    )
                  }
                />
                {u.displayName}
              </label>
            ))}
          </div>
        )}
        {errors.recipientIds && (
          <p role="alert" className="text-[12px] text-ac-error">
            {errors.recipientIds}
          </p>
        )}
      </fieldset>
    </FormDialog>
  );
}

function DeleteDialog({
  api,
  s,
  onClose,
  onDeleted,
}: {
  api: ApiClient;
  s: SavedReport;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <FormDialog
      open
      tone="danger"
      onOpenChange={(o) => !o && onClose()}
      title={`Delete ${s.name}?`}
      description="It goes for everyone it is shared with, and its schedule stops. The reports themselves stay."
      submitLabel="Delete"
      busy={busy}
      problem={problem}
      onSubmit={async () => {
        setBusy(true);
        const r = await deleteSaved(api, s.id);
        setBusy(false);
        if (r.kind === "ok" || r.kind === "not_found") onDeleted();
        else setProblem(failMessage(r));
      }}
    >
      <p className="text-[13px] text-ac-fg">This cannot be undone.</p>
    </FormDialog>
  );
}
