"use client";
// Hours booked to a project (Z-34a; owner decision D-23 (1)): every entry booked to it in a month,
// in any week status, for its manager or an all-branch timesheet viewer (the API answers anyone
// else with an empty list). The manager queries an entry with a note the employee sees; a
// submitted week goes back to the employee. Project managers approve nothing: the reporting
// manager approves the week.
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, FormDialog, LoadingRows, buttonClass, cardClass, IconTip } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { TimesheetStatusPill } from "@/features/timesheets/my-timesheet";
import { ExportFileButton } from "@/features/files/export-button";
import { exportHours, projectEntries, queryEntry, type ProjectTimesheetEntries } from "@/features/timesheets/timesheets-client";

type Row = ProjectTimesheetEntries["data"][number];

const pad = (n: number) => String(n).padStart(2, "0");
/** The first and last day of the month of a YYYY-MM-DD date, shifted by `by` months. */
export function monthRange(day: string, by = 0): { from: string; to: string; label: string } {
  const [y, m] = day.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1 + by, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
  const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return { from: iso(first), to: iso(last), label: new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(first) };
}

const dayText = (d: string) => new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const hours = (h: number) => `${h.toLocaleString("en-IN", { maximumFractionDigits: 2 })} h`;

export function ProjectHours({
  api,
  projectId,
  today,
  canExport = false,
  openUrl = (url) => window.location.assign(url),
}: {
  api: ApiClient;
  projectId: string;
  today: string;
  /** Z-34c (D-23 (5), D-08): the caller holds timesheets.export. */
  canExport?: boolean;
  openUrl?: (url: string) => void;
}) {
  const [shift, setShift] = useState(0);
  const month = monthRange(today, shift);
  const [state, reload] = useLoad(() => projectEntries(api, projectId, month.from, month.to), [api, projectId, month.from, month.to]);
  const showDone = state.kind === "ok" && state.data.data.some((r) => r.donePercent != null);
  const [asking, setAsking] = useState<Row | null>(null);

  return (
    <section aria-labelledby="hours-h" className={cn(cardClass, "grid min-w-0 gap-3 px-5 py-4")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-0.5">
          <h2 id="hours-h" className="text-[15px] font-semibold text-ac-fg">
            Hours booked
          </h2>
          <p className="text-[13px] text-ac-muted">Every timesheet entry on this project. Reporting managers approve the weeks; you can query an entry.</p>
        </div>
        <div className="flex items-center gap-1">
          <IconTip tip="Previous month">
            <button type="button" className={cn(buttonClass, "px-2")} aria-label="Previous month" onClick={() => setShift((s) => s - 1)}>
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
          <span aria-live="polite" className="min-w-[120px] text-center text-[13px] font-semibold text-ac-fg">
            {month.label}
          </span>
          <IconTip tip="Next month">
            <button type="button" className={cn(buttonClass, "px-2")} aria-label="Next month" disabled={shift >= 0} onClick={() => setShift((s) => s + 1)}>
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
          {canExport && (
            <ExportFileButton
              api={api}
              start={() => exportHours(api, { from: month.from, to: month.to, projectId })}
              openUrl={openUrl}
              forbidden="You need the timesheet export permission to export. Ask an administrator."
            />
          )}
        </div>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={3} label="Loading hours" />
      ) : state.kind === "signed_out" ? (
        (goToSignIn(), null)
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <p className="text-[13px] text-ac-muted">No hours booked to this project in {month.label}.</p>
      ) : (
        <>
          <p className="text-[13px] font-semibold text-ac-fg">{hours(state.data.totalHours)} in total</p>
          {/* D-45 (Z-92b): each entry's Done % as entered, never averaged; only when one has it. */}
          <ScrollRegion label="Hours booked to this project, scrollable">
            <table aria-label="Hours booked to this project" className="w-full min-w-[640px] text-[13px]">
              <thead>
                <tr>
                  <th scope="col" className={thClass}>Day</th>
                  <th scope="col" className={thClass}>Person</th>
                  <th scope="col" className={thClass}>Work</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Hours</th>
                  {showDone && <th scope="col" className={cn(thClass, "text-right")}>Done %</th>}
                  <th scope="col" className={thClass}>Week</th>
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.data.data.map((r) => (
                  <tr key={r.id} className="border-t border-ac-border">
                    <td className={cn(tdClass, "whitespace-nowrap")}>{dayText(r.workDate)}</td>
                    <td className={tdClass}>
                      {r.employee.displayName} <span className="text-ac-muted">({r.employee.employeeCode})</span>
                    </td>
                    <td className={cn(tdClass, "break-words")}>
                      {r.jiraRef && <span className="mr-1 font-mono text-[12px] text-ac-muted">{r.jiraRef}</span>}
                      {r.title}
                      {r.note && <span className="block text-[12px] text-ac-muted">{r.note}</span>}
                    </td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{hours(r.actualHours)}</td>
                    {showDone && (
                      <td className={cn(tdClass, "text-right tabular-nums")}>{r.donePercent == null ? "—" : `${r.donePercent}%`}</td>
                    )}
                    <td className={tdClass}>
                      <TimesheetStatusPill status={r.weekStatus} />
                    </td>
                    <td className={cn(tdClass, "text-right")}>
                      {r.canQuery && (
                        <button type="button" className={buttonClass} aria-label={`Query ${r.title}`} onClick={() => setAsking(r)}>
                          Query
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </>
      )}
      {asking && (
        <QueryDialog
          api={api}
          row={asking}
          onClose={() => setAsking(null)}
          onSent={(sentBack) => {
            // The outcome is a toast (D-68). No Undo: the person has been notified.
            toasts.success({
              title: "Question sent",
              description: `Question sent to ${asking.employee.displayName}.${sentBack ? " Their week went back to them to fix." : ""}`,
            });
            setAsking(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

function QueryDialog({ api, row, onClose, onSent }: { api: ApiClient; row: Row; onClose: () => void; onSent: (sentBack: boolean) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    setProblem(null);
    const n = note.trim();
    if (n.length < 3 || n.length > 1000) return setError("Write a question of 3 to 1,000 characters.");
    setError(null);
    setBusy(true);
    const r = await queryEntry(api, row.id, n);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSent(r.data.sentBack);
    setProblem(
      r.kind === "conflict"
        ? r.code === "approved"
          ? "This week is approved. Ask the employee's reporting manager to reopen it."
          : "You can't query your own entry."
        : r.kind === "not_found"
          ? "Only the project's manager can query its entries."
          : failMessage(r),
    );
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Query ${row.employee.displayName}'s entry`}
      description={`${row.title}, ${dayText(row.workDate)}, ${hours(row.actualHours)}. ${row.employee.displayName} sees your question${row.weekStatus === "submitted" ? ", and the week goes back to them to fix" : ""}.`}
      submitLabel="Send question"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <label className="grid gap-1.5 text-[13px] font-medium text-ac-fg">
        Question
        <textarea
          className="min-h-24 rounded-md border border-ac-border bg-ac-card px-3 py-2 text-[13px] font-normal text-ac-fg"
          value={note}
          maxLength={1000}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "query-error" : undefined}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      {error && (
        <p id="query-error" className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </FormDialog>
  );
}
