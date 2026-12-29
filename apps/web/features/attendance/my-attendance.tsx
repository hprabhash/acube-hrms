"use client";
// Attendance (06-01; ATT-001, ATT-003, ATT-005): check in and out on the web, the month's days
// with punches and hours, and corrections with cancel. No geofence, devices, shifts, late
// marks or work from home: those rules are open (BR-ATT-001, BR-DATA-001; IMP-067).
import { useState, type ReactNode } from "react";
import type { ApiClient } from "@acube/api-client";
import { Check, LogIn, LogOut, Pencil } from "lucide-react";
import { FormDrawer, Segmented, TextAreaField } from "@/components/app/form-drawer";
import { Busy, EmptyLine, ErrorState, LoadingRows, PageHeader, StatusPill, TextField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { ListExportButton } from "@/features/files/list-export";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { allPages } from "@/features/leave/leave-client";
import {
  cancelCorrection,
  clock,
  correctionProblem,
  daysBefore,
  getToday,
  hours,
  myCorrections,
  myMonth,
  punch,
  outsideWords,
  LOCATION_NOTICE,
  correctionTimes,
  requestCorrection,
  shortDay,
  CORRECTION_FIXES,
  type AttendanceDay,
  type Correction,
  type CorrectionFix,
} from "./attendance-client";
import { DayPanel, MonthCalendar, MonthStats } from "./month-view";
import { OnDutySection } from "./on-duty";
import { AttendancePolicyActions } from "./attendance-policy";

const STATUS_LABEL: Record<Correction["status"], string> = { pending: "Pending", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" };

/** Z-31c (D-21): "With HR" while a pending correction waits for HR's second step. */
export function CorrectionStatusPill({ status, secondStep }: { status: Correction["status"]; secondStep?: boolean }) {
  return (
    <StatusPill status={status === "cancelled" ? "inactive" : status} label={status === "pending" && secondStep ? "With HR" : STATUS_LABEL[status]} />
  );
}

/** How far back a correction may go until the month is read (KL-119, IMP-388: the company's
 * attendance setting comes with the month; the API refuses older days). */
const DEFAULT_CORRECTION_DAYS = 60;

export function MyAttendance({
  api,
  today,
  timeZone,
  header,
  canExport = false,
}: {
  api: ApiClient;
  today: string;
  timeZone: string;
  /** The page header (UX-C-023): drawn here so Download report exports the month on screen. */
  header?: { title: string; description?: ReactNode; actions?: ReactNode; tabs?: ReactNode };
  /** D-75: Download report, the month on screen as a private CSV file, for attendance.own_export holders. */
  canExport?: boolean;
}) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState<string | null>(today);
  const [now, reloadNow] = useLoad(() => getToday(api), [api]);
  const [days, reloadDays] = useLoad(() => myMonth(api, month), [api, month]);
  const [corrections, reloadCorrections] = useLoad(() => allPages((c) => myCorrections(api, c)), [api]);
  const [punching, setPunching] = useState(false);
  // Outcomes are toasts (D-68). A correction just sent can be cancelled from its toast: the same
  // cancel as the row's button, refused once it is decided.
  const [correcting, setCorrecting] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);

  const reload = () => {
    reloadNow();
    reloadDays();
    reloadCorrections();
  };

  async function doPunch(direction: "in" | "out") {
    setPunching(true);
    const r = await punch(api, direction, now.kind === "ok" && now.data.locationRequested);
    setPunching(false);
    if (r.kind === "signed_out") return goToSignIn();
    const failed = direction === "in" ? "Couldn't check in" : "Couldn't check out";
    if (r.kind === "ok")
      toasts.success({
        title: direction === "in" ? "Checked in" : "Checked out",
        description: `${direction === "in" ? "Checked in" : "Checked out"} at ${clock(r.data.punchedAt, timeZone)}.${outsideWords(r.data)}`,
      });
    else if (r.kind === "conflict" && r.code === "no_employee_record")
      toasts.error({ title: failed, description: "Your account is not linked to an employee record. Ask HR to link it." });
    else toasts.error({ title: failed, description: r.kind === "conflict" ? "Your check-in changed in another window. The page is up to date now." : failMessage(r) });
    reload();
  }

  async function doCancel(c: Correction) {
    setCancelling(c.id);
    const r = await cancelCorrection(api, c.id);
    setCancelling(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") toasts.success({ title: "Correction cancelled", description: `Your correction for ${shortDay(c.workDate)} is cancelled.` });
    else toasts.error({ title: "Couldn't cancel the correction", description: r.kind === "conflict" ? "This correction was already decided." : failMessage(r) });
    reload();
  }

  const t = now.kind === "ok" ? now.data : null;
  const last = t?.punches.at(-1);
  const day = days.kind === "ok" ? (days.data.data.find((d) => d.date === selected) ?? null) : null;
  const windowDays = days.kind === "ok" ? days.data.correctionDays : DEFAULT_CORRECTION_DAYS;
  const correctable = (d: string) => d <= today && d >= daysBefore(today, windowDays);

  return (
    <>
      {header && (
        <PageHeader
          title={header.title}
          description={header.description}
          tabs={header.tabs}
          actions={
            <>
              {canExport && <ListExportButton api={api} kind="myAttendance" body={{ month }} label="Download report" />}
              {header.actions}
              {/* UX-C-032 (D-82): the attendance policy, when HR linked one this person may read; last, so
                  its arrival after the page loads moves no other action. */}
              <AttendancePolicyActions api={api} />
            </>
          }
        />
      )}
    <div className="grid gap-6">
      <section aria-labelledby="today-h" className={cn(cardClass, "flex flex-wrap items-center justify-between gap-4 px-5 py-4")}>
        <div className="grid gap-0.5">
          <h2 id="today-h" className="text-[15px] font-semibold text-ac-fg">
            Today
          </h2>
          {now.kind === "loading" ? (
            // A line of the final shape while today's punches load (UX-F-044).
            <p className="text-[13px] text-ac-muted">
              <span className="sr-only">Loading today</span>
              <span aria-hidden="true" className="ac-shimmer inline-block h-3 w-64 max-w-full rounded align-middle" />
            </p>
          ) : now.kind !== "ok" ? (
            <p className="text-[13px] text-ac-muted">
              {now.kind === "conflict" ? "Your account is not linked to an employee record. Ask HR to link it." : failMessage(now)}
            </p>
          ) : (
            <p className="text-[13px] text-ac-muted">
              {!last
                ? "You haven't checked in today."
                : t?.checkedIn
                  ? `Checked in at ${clock(last.punchedAt, timeZone)}.`
                  : `Checked out at ${clock(last.punchedAt, timeZone)}.`}{" "}
              {t?.locationRequested ? LOCATION_NOTICE : "Check-ins are recorded on the web, without your location."}
            </p>
          )}
        </div>
        {t && (
          <button type="button" className={primaryClass} disabled={punching} onClick={() => void doPunch(t.checkedIn ? "out" : "in")}>
            <Busy busy={punching} label="Saving…" icon={t.checkedIn ? LogOut : LogIn}>
              {t.checkedIn ? "Check out" : "Check in"}
            </Busy>
          </button>
        )}
      </section>

      {days.kind === "loading" ? (
        <LoadingRows rows={5} label="Loading your month" />
      ) : days.kind !== "ok" ? (
        <ErrorState message={days.kind === "conflict" ? "Your account is not linked to an employee record. Ask HR to link it." : failMessage(days)} onRetry={reloadDays} />
      ) : (
        <>
          <MonthStats days={days.data.data} />
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <MonthCalendar
              month={month}
              days={days.data.data}
              selected={selected}
              today={today}
              timeZone={timeZone}
              onSelect={setSelected}
              onMonth={(m) => {
                setMonth(m);
                setSelected(m === today.slice(0, 7) ? today : `${m}-01`);
              }}
            />
            <aside aria-label="Day detail" className="grid min-w-0 content-start gap-4">
              {day ? (
                <DayPanel
                  day={day}
                  today={today}
                  timeZone={timeZone}
                  action={
                    correctable(day.date) && day.correction !== "pending" ? (
                      <button type="button" className={cn(buttonClass, "w-full border-ac-border-strong")} onClick={() => setCorrecting(day.date)}>
                        <Pencil aria-hidden="true" className="size-4" />
                        Request correction
                      </button>
                    ) : null
                  }
                />
              ) : (
                <p className={cn(cardClass, "p-5 text-[13px] text-ac-muted")}>Select a day to see its check-ins.</p>
              )}
              <AttendanceRules days={days.data.data} today={today} correctionDays={windowDays} rules={days.data.rules} />
            </aside>
          </div>
        </>
      )}

      <section aria-labelledby="cor-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="grid gap-0.5">
            <h2 id="cor-h" className="text-[15px] font-semibold text-ac-fg">
              My corrections
            </h2>
            <p className="text-[12px] text-ac-muted">Missed a check-in or check-out? Ask for a correction; your approver decides it.</p>
          </div>
          <button type="button" className={buttonClass} onClick={() => setCorrecting(today)}>
            <Pencil aria-hidden="true" className="size-4" />
            Request correction
          </button>
        </div>
        {corrections.kind === "loading" ? (
          <LoadingRows rows={3} label="Loading your corrections" />
        ) : corrections.kind !== "ok" ? (
          <ErrorState message={corrections.kind === "conflict" ? "Your account is not linked to an employee record." : failMessage(corrections)} onRetry={reloadCorrections} />
        ) : corrections.data.data.length === 0 ? (
          <EmptyLine title="No corrections yet">When you ask to correct a day, it appears here with its decision.</EmptyLine>
        ) : (
          <ScrollRegion label="My corrections, scrollable">
            <table aria-label="My corrections" role="table" className="ac-stack w-full sm:min-w-[620px] border-t border-ac-border text-[13px]">
              <thead role="rowgroup">
                <tr role="row" className="border-b border-ac-border">
                  <th scope="col" role="columnheader" className={thClass}>
                    Day
                  </th>
                  <th scope="col" role="columnheader" className={thClass}>
                    Times asked for
                  </th>
                  <th scope="col" role="columnheader" className={thClass}>
                    Status
                  </th>
                  <th scope="col" role="columnheader" className={cn(thClass, "text-right")}>
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {corrections.data.data.map((c) => (
                  <tr key={c.id} role="row" className="border-b border-ac-border last:border-0">
                    <td role="cell" className={tdClass}>
                      <div className="grid">
                        <span className="font-medium text-ac-fg">{shortDay(c.workDate)}</span>
                        <span className="max-w-[260px] truncate text-[12px] text-ac-muted">{c.reason}</span>
                      </div>
                    </td>
                    <td role="cell" className={tdClass}>
                      {correctionTimes(c)}
                    </td>
                    <td role="cell" className={tdClass}>
                      <div className="grid justify-items-start gap-0.5">
                        <CorrectionStatusPill status={c.status} secondStep={c.secondStep} />
                        {c.decisionComment && <span className="max-w-[220px] truncate text-[12px] text-ac-muted">{c.decisionComment}</span>}
                      </div>
                    </td>
                    <td role="cell" className={cn(tdClass, "text-right")}>
                      {c.status === "pending" && (
                        <button
                          type="button"
                          className={buttonClass}
                          disabled={cancelling === c.id}
                          aria-label={`Cancel the correction for ${shortDay(c.workDate)}`}
                          onClick={() => void doCancel(c)}
                        >
                          <Busy busy={cancelling === c.id} label="Cancelling…">
                            Cancel
                          </Busy>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </section>

      {/* UX-A-034 (D-82): on duty, decided by the approver; an approved day changes the month. */}
      <OnDutySection api={api} today={today} onChanged={reloadDays} />

      {correcting && (
        <CorrectionDialog
          api={api}
          today={today}
          windowDays={windowDays}
          date={correcting}
          onClose={() => setCorrecting(null)}
          onDone={(c) => {
            setCorrecting(null);
            toasts.success({
              title: "Correction requested",
              description: `Your correction for ${shortDay(c.workDate)} (${correctionTimes(c)}) is waiting for approval.`,
              actions: [{ label: "Cancel request", onClick: () => void doCancel(c) }],
            });
            reload();
          }}
        />
      )}
    </div>
    </>
  );
}

// "What needs fixing?" leads the reason the approver reads (CORRECTION_FIXES; UX-C-029).
const FIXES = CORRECTION_FIXES;
type Fix = CorrectionFix;

/** The correction form as the export's right drawer (UX-C-029). */
/**
 * Attendance rules (Attendance.dc.html L1071-1074; UX-C-026): what the person's month is read against,
 * from what their month carries: the shift, how far back a correction may go, and, from the rules in
 * force today (D-77), the grace time, the half-day threshold, the early-leave margin and the office
 * geofence's radius. Late marks and early leave are recorded only.
 */
function AttendanceRules({
  days,
  today,
  correctionDays,
  rules,
}: {
  days: readonly AttendanceDay[];
  today: string;
  correctionDays: number;
  rules?: { graceMinutes: number; halfDayMinutes: number; earlyLeaveMinutes: number; geofenceRadiusMetres: number | null };
}) {
  const shift = (days.find((d) => d.date === today) ?? days.find((d) => d.shift))?.shift ?? null;
  const rows: [string, string][] = [
    ["Shift", shift ? `${shift.name} · ${shift.startTime}–${shift.endTime}` : "No shift assigned"],
    ...(rules
      ? ([
          ["Grace time", `${rules.graceMinutes} ${rules.graceMinutes === 1 ? "minute" : "minutes"}, then late`],
          ["Half day", rules.halfDayMinutes > 0 ? `Under ${hours(rules.halfDayMinutes)} worked` : "Not flagged"],
          ["Early leave", rules.earlyLeaveMinutes > 0 ? `More than ${rules.earlyLeaveMinutes} minutes early` : "Not marked"],
          ["Office location", rules.geofenceRadiusMetres != null ? `Within ${rules.geofenceRadiusMetres} m of the office` : "Not checked"],
        ] as [string, string][])
      : []),
    ["Corrections", `Up to ${correctionDays} days back`],
    ["Late marks", "Recorded only, never leave or pay"],
  ];
  return (
    <section aria-labelledby="rules-h" className={cn(cardClass, "grid gap-3 px-5 py-[18px]")}>
      <h2 id="rules-h" className="text-[15px] font-semibold text-ac-fg">
        Attendance rules
      </h2>
      <dl className="grid gap-2.5 text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-ac-muted">{k}</dt>
            <dd className="text-right font-semibold text-ac-fg">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="rounded-lg bg-ac-surface-2 px-3 py-2.5 text-[12px] text-ac-fg-2">Grace time, half days and the office location are set by HR. Ask HR if a day looks wrong.</p>
    </section>
  );
}

function CorrectionDialog({
  api,
  today,
  windowDays,
  date,
  onClose,
  onDone,
}: {
  api: ApiClient;
  today: string;
  /** How many days back a correction may go (the company's setting). */
  windowDays: number;
  date: string;
  onClose: () => void;
  onDone: (c: Correction) => void;
}) {
  const [workDate, setWorkDate] = useState(date);
  const [fix, setFix] = useState<Fix | "">("");
  const [checkIn, setCheckIn] = useState("09:00");
  const [checkOut, setCheckOut] = useState("18:00");
  // Z-32b (D-22b (7)): a night shift's check-out falls the next day; the day stays the shift's start.
  const [nextDay, setNextDay] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<"workDate" | "fix" | "checkIn" | "checkOut" | "reason", string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const min = daysBefore(today, windowDays);

  async function submit() {
    const e: typeof errors = {};
    if (!workDate || workDate > today || workDate < min) e.workDate = `Choose today or a day in the last ${windowDays} days.`;
    if (!fix) e.fix = "Choose what needs fixing.";
    if (!/^\d{2}:(00|15|30|45)$/.test(checkIn)) e.checkIn = "Use a time in 15-minute steps, before check-out.";
    if (!/^\d{2}:(00|15|30|45)$/.test(checkOut)) e.checkOut = "Use a time in 15-minute steps, after check-in.";
    else if (!e.checkIn && !nextDay && checkOut <= checkIn)
      e.checkOut = "Check-out comes after check-in.";
    else if (!e.checkIn && nextDay && checkOut >= checkIn) e.checkOut = "A check-out the next day comes before the check-in time.";
    if (!reason.trim()) e.reason = "Say what happened, for your approver.";
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await requestCorrection(api, { workDate, checkIn, checkOut, ...(nextDay ? { checkOutNextDay: true } : {}), reason: `${fix}: ${reason.trim()}` });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    const p = correctionProblem(r);
    if (p?.field) setErrors({ [p.field]: p.message });
    else setProblem(p?.message ?? failMessage(r));
  }

  return (
    <FormDrawer
      title="Request correction"
      description="Goes to your approver for approval. Once approved, the times replace the day's check-ins."
      submitLabel="Send request"
      submitIcon={<Check aria-hidden="true" className="size-4" />}
      busy={busy}
      problem={problem}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <TextField label="Day" type="date" value={workDate} min={min} max={today} required error={errors.workDate} onChange={(e) => setWorkDate(e.target.value)} />
      <Segmented label="What needs fixing?" required value={fix} options={FIXES.map((f) => ({ value: f, label: f }))} error={errors.fix} onChange={setFix} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Correct check-in" type="time" step={900} value={checkIn} required error={errors.checkIn} onChange={(e) => setCheckIn(e.target.value)} />
        <TextField label="Correct check-out" type="time" step={900} value={checkOut} required error={errors.checkOut} onChange={(e) => setCheckOut(e.target.value)} />
      </div>
      <label className="flex items-center gap-2 text-[13px] text-ac-fg">
        <input type="checkbox" className="size-4 accent-ac-primary" checked={nextDay} onChange={(e) => setNextDay(e.target.checked)} />
        Check-out is the next day (night shift)
      </label>
      <TextAreaField
        label="Reason"
        required
        value={reason}
        maxLength={480}
        placeholder="e.g. Phone battery died before check-out"
        error={errors.reason}
        onChange={setReason}
      />
    </FormDrawer>
  );
}
