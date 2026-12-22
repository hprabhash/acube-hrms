"use client";
// The month of attendance days (06-01; ATT-003): a calendar of days with their hours or what
// the day was, the day's detail with punches, and the month's facts. IMP-147: the day's shift and its
// marks (late; over the daily limit, HR view only), recorded only: never leave or pay. IMP-157: a day's
// half-day or "Absent?" flag for HR, and HR's decision; nothing is deducted until HR confirms it.
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Clock3, LogIn, LogOut } from "lucide-react";
import { buttonClass, cardClass } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { clock, hours, longDate, monthName, shiftMonth, type AttendanceDay } from "./attendance-client";
import { dayFlagChip, dayFlagWords } from "./flags-logic";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Z-32a (D-22b (1), (2)): left early and a missed check-out are marks too.
const MARK_WORDS: Record<AttendanceDay["marks"][number], string> = {
  late: "Late",
  over_daily_limit: "Over the daily limit",
  early_leave: "Left early",
  missed_check_out: "Missed check-out",
  // Z-33a (D-22): a punch outside the branch geofence without approved work from home (HR and managers).
  outside_office: "Outside the office",
};

/**
 * A punch in words: its direction and source (the web, or a biometric device, Z-33b), and where the
 * branch geofence placed it (Z-33a, D-22).
 */
export function punchWords(p: AttendanceDay["punches"][number]): string {
  const what = `${p.direction === "in" ? "Check-in" : "Check-out"} ${p.source === "device" ? "on a device" : "on the web"}`;
  if (!p.location) return what;
  const far = p.distanceMetres === undefined ? "location not given" : `${p.distanceMetres.toLocaleString("en-IN")} m`;
  return `${what}, ${p.location === "inside" ? "at the office" : "outside the office"} (${far})`;
}

/** The day's marks in words: "Late · Over the daily limit". */
export function markWords(d: AttendanceDay): string {
  return d.marks.map((m) => MARK_WORDS[m]).join(" · ");
}

/** A check-in with nothing after it: still running today, missing on a past day. */
function openWords(d: AttendanceDay, today: string): string {
  return d.date < today ? "No check-out" : "Checked in";
}

/** What the day was, in words. */
export function dayWords(d: AttendanceDay, today: string): string {
  switch (d.kind) {
    case "worked":
      // An approved work-from-home day counts as present (IMP-155, item 21).
      if (d.workFromHome) return d.workedMinutes > 0 ? `Worked ${hours(d.workedMinutes)} from home` : d.punches.length === 0 ? "Work from home" : openWords(d, today);
      return d.workedMinutes > 0 ? `Worked ${hours(d.workedMinutes)}` : d.lastOut ? "Worked" : openWords(d, today);
    case "weekly_off":
      return "Weekly off";
    case "holiday":
      return d.holiday ?? "Holiday";
    case "leave":
      return d.leave ?? "Leave";
    case "no_record":
      return "No record";
    default:
      return "Upcoming";
  }
}

const dot: Record<AttendanceDay["kind"], string> = {
  worked: "bg-ac-primary",
  leave: "bg-ac-muted/50",
  holiday: "bg-ac-warning",
  weekly_off: "",
  no_record: "bg-ac-error",
  upcoming: "",
};

export function MonthCalendar({
  month,
  days,
  selected,
  today,
  timeZone,
  onSelect,
  onMonth,
}: {
  month: string;
  days: readonly AttendanceDay[];
  selected: string | null;
  today: string;
  timeZone: string;
  onSelect: (date: string) => void;
  onMonth: (month: string) => void;
}) {
  const lead = days[0] ? (new Date(`${days[0].date}T00:00:00Z`).getUTCDay() + 6) % 7 : 0;
  return (
    <section aria-labelledby="month-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex items-center justify-between gap-3 border-b border-ac-border px-5 py-3">
        <h2 id="month-h" className="text-[15px] font-semibold text-ac-fg">
          {monthName(month)}
        </h2>
        <div className="flex gap-2">
          <button type="button" className={cn(buttonClass, "px-2")} aria-label={`Show ${monthName(shiftMonth(month, -1))}`} onClick={() => onMonth(shiftMonth(month, -1))}>
            <ChevronLeft aria-hidden="true" className="size-4" />
          </button>
          <button type="button" className={cn(buttonClass, "px-2")} aria-label={`Show ${monthName(shiftMonth(month, 1))}`} onClick={() => onMonth(shiftMonth(month, 1))}>
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
      <div className="p-3 sm:p-4">
        <div aria-hidden="true" className="grid grid-cols-7 gap-1 pb-2 text-center text-[11px] font-semibold tracking-wide text-ac-muted uppercase sm:gap-2">
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <ol aria-label={`Days of ${monthName(month)}`} className="grid grid-cols-7 gap-1 sm:gap-2">
          {Array.from({ length: lead }, (_, i) => (
            <li key={`lead-${i}`} aria-hidden="true" />
          ))}
          {days.map((d) => {
            const n = Number(d.date.slice(8));
            const quiet = d.kind === "weekly_off" || d.kind === "upcoming";
            return (
              <li key={d.date} className="min-w-0">
                <button
                  type="button"
                  aria-pressed={selected === d.date}
                  onClick={() => onSelect(d.date)}
                  className={cn(
                    "grid h-full min-h-14 w-full content-start gap-0.5 rounded-lg border p-1.5 text-left text-[11px] sm:min-h-20 sm:p-2 sm:text-[12px]",
                    selected === d.date ? "border-ac-primary ring-1 ring-ac-primary" : "border-ac-border hover:border-ac-primary/50",
                    quiet ? "bg-ac-bg/60" : "bg-ac-card",
                  )}
                >
                  {/* The visible words are the button's name (WCAG 2.5.3), after the date for screen readers. */}
                  <span className="sr-only">{longDate(d.date)},</span>{" "}
                  <span className="flex items-center justify-between gap-1">
                    <span aria-hidden="true" className="text-[13px] font-semibold text-ac-fg">
                      {n}
                    </span>
                    {dot[d.kind] && <span aria-hidden="true" className={cn("size-1.5 rounded-full", dot[d.kind])} />}
                  </span>
                  <span className={cn("truncate", d.kind === "no_record" ? "text-ac-error" : quiet ? "text-ac-muted" : "text-ac-fg")}>
                    {d.kind === "worked" && d.workFromHome && d.punches.length === 0 ? "From home" : d.kind === "worked" ? (d.workedMinutes > 0 ? hours(d.workedMinutes) : openWords(d, today)) : dayWords(d, today)}
                  </span>
                  {d.kind === "worked" && d.firstIn && (
                    <span className="truncate text-ac-muted max-md:hidden">
                      {clock(d.firstIn, timeZone)}
                      {d.lastOut ? `–${clock(d.lastOut, timeZone)}` : ""}
                    </span>
                  )}
                  {d.marks.includes("late") && <span className="truncate"><span className="sr-only">, </span><span className="rounded bg-ac-warning-soft px-1 text-[11px] font-semibold text-ac-warning">Late</span></span>}
                  {d.flag && dayFlagChip(d.flag) && (
                    <span className="truncate">
                      <span className="sr-only">, </span>
                      <span className={cn("rounded px-1 text-[11px] font-semibold", d.flag.status === "confirmed_lop" ? "bg-ac-error-soft text-ac-error" : "bg-ac-warning-soft text-ac-warning")}>
                        {dayFlagChip(d.flag)}
                      </span>
                    </span>
                  )}
                  {d.correction === "pending" && <span className="sr-only text-ac-muted md:not-sr-only md:truncate">, correction pending</span>}
                </button>
              </li>
            );
          })}
        </ol>
        <ul aria-label="Key" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ac-muted">
          {(
            [
              ["bg-ac-primary", "Worked"],
              ["bg-ac-muted/50", "Leave"],
              ["bg-ac-warning", "Holiday"],
              ["bg-ac-error", "No record"],
            ] as const
          ).map(([c, t]) => (
            <li key={t} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn("size-2 rounded-full", c)} />
              {t}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function DayPanel({ day, today, timeZone, action }: { day: AttendanceDay; today: string; timeZone: string; action?: ReactNode }) {
  return (
    <section aria-labelledby="day-h" className={cn(cardClass, "grid content-start gap-4 p-5")}>
      <div className="grid gap-0.5">
        <h2 id="day-h" className="text-[15px] font-semibold text-ac-fg">
          {longDate(day.date)}
        </h2>
        <p className="text-[13px] text-ac-muted">
          {dayWords(day, today)}
          {day.leave && day.kind !== "leave" ? ` · ${day.leave} (half day)` : ""}
          {day.correction === "approved" ? " · corrected" : day.correction === "pending" ? " · correction pending" : ""}
        </p>
        {day.marks.length > 0 && <p className="justify-self-start rounded bg-ac-warning-soft px-2 py-0.5 text-[12px] font-semibold text-ac-warning">{markWords(day)}</p>}
        {day.flag && (
          <p className={cn("justify-self-start rounded px-2 py-0.5 text-[12px] font-semibold", day.flag.status === "confirmed_lop" ? "bg-ac-error-soft text-ac-error" : "bg-ac-warning-soft text-ac-warning")}>
            {dayFlagWords(day.flag)}
          </p>
        )}
      </div>
      {day.punches.length > 0 ? (
        <ol aria-label="Punches" className="grid gap-2">
          {day.punches.map((p) => (
            <li key={p.id} className="flex items-center gap-2 text-[13px] text-ac-fg">
              {p.direction === "in" ? (
                <LogIn aria-hidden="true" className="size-4 text-ac-success" />
              ) : (
                <LogOut aria-hidden="true" className="size-4 text-ac-muted" />
              )}
              <span className="font-semibold">{clock(p.punchedAt, timeZone)}</span>
              <span className="text-ac-muted">· {punchWords(p)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-[13px] text-ac-muted">No check-ins this day.</p>
      )}
      <dl className="grid gap-2 border-t border-ac-border pt-3 text-[13px]">
        {day.shift && (
          <div className="flex justify-between gap-3">
            <dt className="text-ac-muted">Shift</dt>
            <dd className="font-semibold text-ac-fg">
              {day.shift.name} · {day.shift.startTime}–{day.shift.endTime}
            </dd>
          </div>
        )}
        <div className="flex justify-between gap-3">
          <dt className="text-ac-muted">Worked</dt>
          <dd className="font-semibold text-ac-fg">{hours(day.workedMinutes)}</dd>
        </div>
        {day.firstIn && (
          <div className="flex justify-between gap-3">
            <dt className="text-ac-muted">{day.correction === "approved" ? "Corrected times" : "First in, last out"}</dt>
            <dd className="font-semibold text-ac-fg">
              {clock(day.firstIn, timeZone)} – {day.lastOut ? clock(day.lastOut, timeZone) : "not checked out"}
            </dd>
          </div>
        )}
      </dl>
      {action}
    </section>
  );
}

/** The month's facts: days worked, days on leave, days without a record, the average day. */
export function MonthStats({ days }: { days: readonly AttendanceDay[] }) {
  const worked = days.filter((d) => d.kind === "worked");
  const timed = worked.filter((d) => d.workedMinutes > 0);
  const avg = timed.length ? Math.round(timed.reduce((s, d) => s + d.workedMinutes, 0) / timed.length) : 0;
  const stats = [
    { label: "Days worked", value: String(worked.length), note: "Days with a check-in or an approved correction" },
    { label: "On leave", value: String(days.filter((d) => d.kind === "leave").length), note: "Approved full days of leave" },
    { label: "No record", value: String(days.filter((d) => d.kind === "no_record").length), note: "Past working days without a check-in" },
    { label: "Average day", value: timed.length ? hours(avg) : "–", note: "Check-in to check-out" },
    { label: "Late marks", value: String(days.filter((d) => d.marks.includes("late")).length), note: "Recorded only, never leave or pay" },
  ];
  return (
    <ul aria-label="This month" className={cn(cardClass, "grid divide-ac-border sm:grid-cols-2 sm:divide-x lg:grid-cols-5 max-sm:divide-y")}>
      {stats.map((s) => (
        <li key={s.label} className="flex items-start gap-3 px-5 py-4">
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-ac-primary">
            <Clock3 size={16} strokeWidth={1.75} />
          </span>
          <div className="grid min-w-0 gap-0.5">
            <p className="text-[13px] text-ac-muted">{s.label}</p>
            <p className="text-[22px] leading-tight font-bold text-ac-fg">{s.value}</p>
            <p className="truncate text-[12px] text-ac-muted">{s.note}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
