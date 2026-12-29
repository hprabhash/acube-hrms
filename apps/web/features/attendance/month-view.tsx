"use client";
// The month of attendance days (06-01; ATT-003): a calendar of days with their hours or what
// the day was, the day's detail with punches, and the month's facts. IMP-147: the day's shift and its
// marks (late; over the daily limit, HR view only), recorded only: never leave or pay. IMP-157: a day's
// half-day or "Absent?" flag for HR, and HR's decision; nothing is deducted until HR confirms it.
import type { ReactNode } from "react";
import { CalendarCheck, CalendarX, ChartLine, ChevronLeft, ChevronRight, Clock, House, TreePalm, type LucideIcon } from "lucide-react";
import { buttonClass, cardClass, IconTip } from "@/components/app/kit";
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
      // An approved on-duty day counts as present too (UX-A-034, D-82).
      if (d.onDuty && d.punches.length === 0) return "On duty";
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
      return d.date === today ? "Not checked in yet" : "Upcoming";
  }
}

/** The day in a phone's narrow cell: a short form of its words, which the button's name says in full
 * (IMP-420). A holiday is its mark alone; the day's panel names it. */
function shortWords(d: AttendanceDay, today: string): string {
  switch (d.kind) {
    case "worked":
      if (d.workedMinutes >= 60) return `${Math.floor(d.workedMinutes / 60)}h`;
      if (d.workedMinutes > 0) return hours(d.workedMinutes);
      return d.punches.length > 0 ? "" : d.workFromHome ? "Home" : d.onDuty ? "Duty" : "";
    case "weekly_off":
      return "Off";
    case "leave":
      return "Leave";
    case "no_record":
      return "No rec";
    case "upcoming":
      return d.date === today ? "Today" : "";
    default:
      return "";
  }
}

// The export's legend (Attendance.dc.html L1060; UX-C-027): Present, Late or left early, WFH and Leave;
// Holiday and No record are additions.
const dot: Record<AttendanceDay["kind"], string> = {
  worked: "bg-ac-success",
  leave: "bg-ac-primary",
  holiday: "bg-ac-muted/50",
  weekly_off: "",
  no_record: "bg-ac-error",
  upcoming: "",
};
function dayDot(d: AttendanceDay): string {
  if (d.kind === "worked" && (d.workFromHome || (d.onDuty && d.punches.length === 0))) return "bg-ac-info";
  if (d.kind === "worked" && (d.marks.includes("late") || d.marks.includes("early_leave"))) return "bg-ac-warning";
  return dot[d.kind];
}
/** Leave is a square: its blue is too near work from home's to tell apart by colour (IMP-420). */
const markShape = (leave: boolean) => (leave ? "rounded-[2px]" : "rounded-full");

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
          <IconTip tip={`Show ${monthName(shiftMonth(month, -1))}`}>
            <button type="button" className={cn(buttonClass, "px-2")} aria-label={`Show ${monthName(shiftMonth(month, -1))}`} onClick={() => onMonth(shiftMonth(month, -1))}>
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
          <IconTip tip={`Show ${monthName(shiftMonth(month, 1))}`}>
            <button type="button" className={cn(buttonClass, "px-2")} aria-label={`Show ${monthName(shiftMonth(month, 1))}`} onClick={() => onMonth(shiftMonth(month, 1))}>
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
        </div>
      </div>
      {/* Below 640px each day is its number, its mark and a short word, so the whole week fits a phone
          (IMP-420; it scrolled sideways, with the weekend past the edge). The day's panel has the rest. */}
      <div className="p-3 max-sm:p-2">
        <div aria-hidden="true" className="grid grid-cols-7 gap-1.5 max-sm:gap-1 pb-1.5 text-center text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <ol aria-label={`Days of ${monthName(month)}`} className="grid grid-cols-7 gap-1.5 max-sm:gap-1">
          {Array.from({ length: lead }, (_, i) => (
            <li key={`lead-${i}`} aria-hidden="true" />
          ))}
          {days.map((d) => {
            const n = Number(d.date.slice(8));
            const isToday = d.date === today;
            const quiet = d.kind === "weekly_off" || (d.kind === "upcoming" && !isToday);
            return (
              <li key={d.date} className="min-w-0">
                <button
                  type="button"
                  aria-pressed={selected === d.date}
                  aria-current={isToday ? "date" : undefined}
                  onClick={() => onSelect(d.date)}
                  className={cn(
                    "grid h-full min-h-[84px] w-full content-start gap-1 rounded-lg border p-2 max-sm:min-h-[52px] max-sm:p-1 text-left text-[11px] outline-none transition-[border-color,box-shadow] duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    selected === d.date ? "border-ac-ring shadow-[0_0_0_3px_var(--ac-primary-soft)]" : "border-ac-border hover:border-ac-primary/50",
                    quiet ? "bg-ac-bg/60" : "bg-ac-card",
                  )}
                >
                  {/* The visible words are the button's name (WCAG 2.5.3), after the date for screen readers. */}
                  <span className="sr-only">{longDate(d.date)},</span>{" "}
                  <span className="flex items-center justify-between gap-1">
                    <span
                      aria-hidden="true"
                      className={cn("text-[13px] font-semibold", isToday ? "-my-0.5 -ml-1 min-w-6 rounded-full bg-ac-primary px-1 py-0.5 text-center text-ac-primary-fg max-sm:ml-0 max-sm:min-w-5 max-sm:px-0.5" : "text-ac-fg")}
                    >
                      {n}
                    </span>
                    {dayDot(d) && <span aria-hidden="true" className={cn("size-[7px]", markShape(d.kind === "leave"), dayDot(d))} />}
                  </span>
                  <span aria-hidden="true" className={cn("overflow-hidden text-[10px] whitespace-nowrap sm:hidden", d.kind === "no_record" ? "text-ac-error" : "text-ac-muted")}>
                    {shortWords(d, today)}
                  </span>
                  <span className={cn("truncate max-sm:sr-only", d.kind === "no_record" ? "text-ac-error" : quiet ? "text-ac-muted" : "text-ac-fg")}>
                    {d.kind === "worked" && d.workFromHome && d.punches.length === 0
                      ? "From home"
                      : d.kind === "worked" && d.onDuty && d.punches.length === 0
                        ? "On duty"
                        : d.kind === "worked" ? (d.workedMinutes > 0 ? hours(d.workedMinutes) : openWords(d, today)) : isToday && d.kind === "upcoming" ? "Today" : dayWords(d, today)}
                  </span>
                  {d.kind === "worked" && d.firstIn && (
                    <span className="truncate text-ac-muted max-sm:sr-only">
                      {clock(d.firstIn, timeZone)}
                      {d.lastOut ? `–${clock(d.lastOut, timeZone)}` : ""}
                    </span>
                  )}
                  {d.marks.includes("late") && <span className="truncate max-sm:sr-only"><span className="sr-only">, </span><span className="rounded bg-ac-warning-soft px-1 text-[11px] font-semibold text-ac-warning">Late</span></span>}
                  {d.flag && dayFlagChip(d.flag) && (
                    <span className="truncate max-sm:sr-only">
                      <span className="sr-only">, </span>
                      <span className={cn("rounded px-1 text-[11px] font-semibold", d.flag.status === "confirmed_lop" ? "bg-ac-error-soft text-ac-error" : "bg-ac-warning-soft text-ac-warning")}>
                        {dayFlagChip(d.flag)}
                      </span>
                    </span>
                  )}
                  {d.correction === "pending" && (
                    <span className="text-ac-muted max-sm:sr-only">
                      <span className="sr-only">, </span>
                      <span className="inline-block first-letter:uppercase">correction pending</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
        <ul aria-label="Key" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ac-muted">
          {(
            [
              ["bg-ac-success", "Present"],
              ["bg-ac-warning", "Late or left early"],
              ["bg-ac-info", "WFH"],
              ["bg-ac-primary", "Leave"],
              ["bg-ac-muted/50", "Holiday"],
              ["bg-ac-error", "No record"],
            ] as const
          ).map(([c, t]) => (
            <li key={t} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={cn("size-2", markShape(t === "Leave"), c)} />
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
          {day.onDuty ? ` · on duty at ${day.onDuty.place}${day.onDuty.fromTime ? `, ${day.onDuty.fromTime}–${day.onDuty.toTime}` : ""}` : ""}
          {day.correction === "approved" ? " · corrected" : day.correction === "pending" ? " · correction pending" : ""}
        </p>
        {day.marks.length > 0 && <p className="justify-self-start rounded bg-ac-warning-soft px-2 py-0.5 text-[12px] font-semibold text-ac-warning">{markWords(day)}</p>}
        {day.flag && (
          <p className={cn("justify-self-start rounded px-2 py-0.5 text-[12px] font-semibold", day.flag.status === "confirmed_lop" ? "bg-ac-error-soft text-ac-error" : "bg-ac-warning-soft text-ac-warning")}>
            {dayFlagWords(day.flag)}
          </p>
        )}
      </div>
      {/* The punch timeline (Attendance.dc.html L1044-1052; UX-C-028): ring dots with a connector, in
          success for a check-in, warning for a late one, muted for a check-out. */}
      {day.punches.length > 0 ? (
        <ol aria-label="Punches">
          {day.punches.map((p, i) => (
            <li key={p.id} className="flex gap-3">
              <span aria-hidden="true" className="flex flex-col items-center">
                <span
                  className={cn(
                    "mt-[5px] size-2.5 rounded-full border-2",
                    p.direction === "in" ? (i === 0 && day.marks.includes("late") ? "border-ac-warning" : "border-ac-success") : "border-ac-muted",
                  )}
                />
                {i < day.punches.length - 1 && <span className="my-[3px] min-h-3 w-px flex-1 bg-ac-border" />}
              </span>
              <div className="pb-3">
                <p className="text-[13px] font-semibold text-ac-fg">
                  <span className="num">{clock(p.punchedAt, timeZone)}</span> · {p.direction === "in" ? "Check-in" : "Check-out"}
                </p>
                <p className="text-[12px] text-ac-muted">{punchWords(p)}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-[13px] text-ac-muted">{day.date === today ? "No check-ins yet." : "No check-ins this day."}</p>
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
        {day.punches.length > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-ac-muted">Source</dt>
            <dd className="font-semibold text-ac-fg">
              {[...new Set(day.punches.map((p) => (p.source === "device" ? "Device" : "Web")))].join(" and ")}
            </dd>
          </div>
        )}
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

/** The month's facts (Attendance.dc.html L1022, KPI_IC; UX-C-025): days present, from home, on leave,
 * the average day and late arrivals, each with its own icon (IMP-420). "No record"
 * is an addition the export does not draw: past working days without a check-in. */
export function MonthStats({ days }: { days: readonly AttendanceDay[] }) {
  const worked = days.filter((d) => d.kind === "worked");
  const timed = worked.filter((d) => d.workedMinutes > 0);
  const avg = timed.length ? Math.round(timed.reduce((s, d) => s + d.workedMinutes, 0) / timed.length) : 0;
  const stats: { label: string; value: string; note: string; tone: "primary" | "warning" | "error"; icon: LucideIcon }[] = [
    { label: "Days present", value: String(worked.length), note: "With a check-in or an approved correction", tone: "primary", icon: CalendarCheck },
    { label: "Work from home", value: String(worked.filter((d) => d.workFromHome).length), note: "Approved days from home", tone: "primary", icon: House },
    { label: "On leave", value: String(days.filter((d) => d.kind === "leave").length), note: "Approved full days of leave", tone: "primary", icon: TreePalm },
    { label: "Average day", value: timed.length ? hours(avg) : "–", note: "Check-in to check-out", tone: "primary", icon: ChartLine },
    { label: "Late marks", value: String(days.filter((d) => d.marks.includes("late")).length), note: "Recorded only, never leave or pay", tone: "warning", icon: Clock },
    { label: "No record", value: String(days.filter((d) => d.kind === "no_record").length), note: "Past working days without a check-in", tone: "error", icon: CalendarX },
  ];
  const toneClass = { primary: "bg-ac-primary-soft text-ac-primary", warning: "bg-ac-warning-soft text-ac-warning", error: "bg-ac-error-soft text-ac-error" };
  return (
    // Two to a row on a phone, three on a tablet, six on a desktop; the note is never cut (IMP-420).
    <ul aria-label="This month" className={cn(cardClass, "grid grid-cols-2 overflow-hidden sm:grid-cols-3 xl:grid-cols-6")}>
      {stats.map((s) => (
        <li key={s.label} className="-mr-px -mb-px grid content-start gap-0.5 border-r border-b border-ac-border px-4 py-3.5">
          <p className="flex min-h-7 items-center gap-2 text-[13px] text-ac-muted">
            <span aria-hidden="true" className={cn("grid size-6 shrink-0 place-items-center rounded-md", toneClass[s.tone])}>
              <s.icon size={14} strokeWidth={1.75} />
            </span>
            {s.label}
          </p>
          <p className="text-[22px] leading-tight font-bold text-ac-fg">{s.value}</p>
          <p className="text-[12px] text-ac-muted">{s.note}</p>
        </li>
      ))}
    </ul>
  );
}
