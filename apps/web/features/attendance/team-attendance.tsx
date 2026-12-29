"use client";
// The team attendance view (Z-32c; owner decisions D-01, D-22b (8); KL-128 part): a manager's
// current direct reports, each one's month in counts, read as their own month reads it. Marks are
// recorded only; flags are questions for HR, never loss of pay until HR confirms one. In the current
// month, "Today" first (D-77, UX-C-030): each report's day today with figures, as their month reads it;
// "Remind" on someone not checked in tells them in the app and by email, once a day (D-80 (7)).
import { useState } from "react";
import { Bell, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Busy } from "@/components/app/busy";
import { goToSignIn } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { RadioGroup } from "@/components/app/radio-group";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, NoMatch, buttonClass, cardClass, inputClass, IconTip } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Avatar, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { clock, monthName, remindCheckIn, shiftMonth, teamMonth, type AttendanceDay } from "./attendance-client";
import { hm } from "./flags-logic";

const COLUMNS = ["Worked days", "Leave", "Work from home", "Late", "Left early", "Missed check-out", "Flags", "Hours"] as const;

type TodayRow = { employee: { id: string; displayName: string; employeeCode: string }; today?: AttendanceDay };
type TodayStatus = "present" | "wfh" | "leave" | "holiday" | "off" | "missing";

/** What a report's day today is, from their month's day (worked, work from home, leave, a holiday, a weekly off, nothing yet). */
function todayStatus(d: AttendanceDay): TodayStatus {
  if (d.kind === "leave") return "leave";
  if (d.kind === "holiday") return "holiday";
  if (d.kind === "weekly_off") return "off";
  if (d.workFromHome) return "wfh";
  return d.firstIn ? "present" : "missing";
}
const STATUS_WORDS: Record<TodayStatus, string> = { present: "Present", wfh: "Working from home", leave: "On leave", holiday: "Holiday", off: "Weekly off", missing: "Not checked in" };
const STATUS_TONE: Record<TodayStatus, string> = {
  present: "bg-ac-success-soft text-ac-success",
  wfh: "bg-ac-info-soft text-ac-info",
  leave: "bg-ac-warning-soft text-ac-warning",
  holiday: "bg-ac-surface-2 text-ac-fg-2",
  off: "bg-ac-surface-2 text-ac-fg-2",
  missing: "bg-ac-error-soft text-ac-error",
};

/** Today (D-77, UX-C-030; Attendance.dc.html L1076-1100, L2356): one row a person; Remind on those not checked in. */
function TeamToday({ api, rows, today, timeZone }: { api: ApiClient; rows: readonly TodayRow[]; today: string; timeZone: string }) {
  const [show, setShow] = useState<"all" | "away">("all");
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [reminded, setReminded] = useState<ReadonlySet<string>>(new Set());
  async function remind(id: string, name: string) {
    setBusy(id);
    const r = await remindCheckIn(api, [id]);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't send the reminder", description: failMessage(r) });
    // No Undo: a reminder is a notification already sent (D-68).
    if (r.data.notPending > 0) return void toasts.success({ title: "No reminder needed", description: `${name} has checked in, is away today or does not work today.` });
    setReminded((s) => new Set(s).add(id));
    if (r.data.reminded > 0) toasts.success({ title: `Reminder sent to ${name}`, description: "In the app and by email. One reminder a day." });
    else toasts.success({ title: "Already reminded today", description: `${name} was reminded today already. One reminder a day.` });
  }
  const people = rows.filter((r): r is TodayRow & { today: AttendanceDay } => !!r.today);
  const status = (r: { today: AttendanceDay }) => todayStatus(r.today);
  const late = (r: { today: AttendanceDay }) => r.today.marks.includes("late");
  const n = (s: TodayStatus) => people.filter((r) => status(r) === s).length;
  const needle = find.trim().toLowerCase();
  const shown = people
    .filter((r) => show === "all" || status(r) === "leave" || status(r) === "missing" || late(r))
    .filter((r) => !needle || r.employee.displayName.toLowerCase().includes(needle) || r.employee.employeeCode.toLowerCase().includes(needle));
  const day = new Date(`${today}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const figures: [string, number, string][] = [
    ["Present", n("present"), "text-ac-success"],
    ["Working from home", n("wfh"), "text-ac-info"],
    ["On leave", n("leave"), "text-ac-warning"],
    ["Not checked in", n("missing"), "text-ac-error"],
  ];
  if (people.length === 0) return null;
  return (
    <section aria-labelledby="team-today-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-5 py-3">
        <h2 id="team-today-h" className="text-[15px] font-semibold text-ac-fg">
          Today
        </h2>
        <span className="text-[13px] text-ac-muted">{day}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="relative w-full sm:w-[220px]">
            <span className="sr-only">Search people</span>
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ac-muted" />
            <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search people" className={cn(inputClass, "h-8 pl-8 text-[13px]")} />
          </label>
          <RadioGroup role="radiogroup" aria-label="Show" className="flex gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5">
            {(
              [
                ["all", "All"],
                ["away", "Away or late"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={show === value}
                onClick={() => setShow(value)}
                className={cn(
                  "inline-flex h-[26px] items-center rounded-[7px] px-2.5 text-[12px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  show === value ? "bg-ac-card font-semibold text-ac-fg shadow-sm" : "text-ac-fg-2 hover:text-ac-fg",
                )}
              >
                {label}
              </button>
            ))}
          </RadioGroup>
        </div>
      </div>
      <ul aria-label="Today in figures" className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] border-b border-ac-border">
        {figures.map(([label, value, tone]) => (
          <li key={label} className="grid gap-0.5 border-r border-ac-border px-5 py-3 last:border-r-0">
            <span className="text-[12px] text-ac-muted">{label}</span>
            <span className={cn("text-[22px] leading-7 font-semibold tabular-nums", value > 0 ? tone : "text-ac-fg")}>{value}</span>
          </li>
        ))}
      </ul>
      {shown.length === 0 ? (
        <NoMatch title="No one matches">{show === "away" ? "Nobody is away or late today." : "Try another name or employee ID."}</NoMatch>
      ) : (
        <ScrollRegion label="Your team today, scrollable">
          <table aria-label="Your team today" className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>Person</th>
                <th scope="col" className={thClass}>Status</th>
                <th scope="col" className={thClass}>Check-in</th>
                <th scope="col" className={thClass}>Location</th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Reminder</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const s = status(r);
                const first = r.today.punches.find((p) => p.direction === "in");
                return (
                  <tr key={r.employee.id} className="border-b border-ac-border last:border-0">
                    <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                      <span className="flex items-center gap-3">
                        <Avatar name={r.employee.displayName} />
                        <span className="grid min-w-0">
                          <span className="truncate font-medium text-ac-fg">{r.employee.displayName}</span>
                          <span className="font-mono text-[12px] text-ac-muted">{r.employee.employeeCode}</span>
                        </span>
                      </span>
                    </th>
                    <td className={tdClass}>
                      <span className="flex flex-wrap gap-1.5">
                        <span className={cn("rounded-full px-2 py-0.5 text-[12px] font-medium", STATUS_TONE[s])}>{s === "leave" && r.today.leave ? r.today.leave : STATUS_WORDS[s]}</span>
                        {late(r) && <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[12px] font-medium text-ac-warning">Late</span>}
                      </span>
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap tabular-nums text-ac-fg")}>{r.today.firstIn ? clock(r.today.firstIn, timeZone) : "—"}</td>
                    <td className={cn(tdClass, "text-ac-fg-2")}>
                      {first?.location === "inside" ? "In the office" : first?.location === "outside" ? "Outside the office" : s === "wfh" ? "Home" : "—"}
                    </td>
                    <td className={cn(tdClass, "text-right whitespace-nowrap")}>
                      {s === "missing" &&
                        (reminded.has(r.employee.id) ? (
                          <span className="text-[12px] text-ac-muted">Reminded</span>
                        ) : (
                          <button
                            type="button"
                            className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                            aria-label={`Remind ${r.employee.displayName} to check in`}
                            disabled={busy !== null}
                            onClick={() => void remind(r.employee.id, r.employee.displayName)}
                          >
                            <Busy busy={busy === r.employee.id} label="Reminding…" icon={Bell}>
                              Remind
                            </Busy>
                          </button>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </section>
  );
}

export function TeamAttendance({ api, today, timeZone = "Asia/Kolkata" }: { api: ApiClient; today: string; timeZone?: string }) {
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [state, reload] = useLoad(() => teamMonth(api, month), [api, month]);
  const name = monthName(month);
  const count = (n: number) => (n === 0 ? <span className="text-ac-muted">0</span> : n);

  return (
    <>
    {month === current && state.kind === "ok" && <TeamToday api={api} rows={state.data.data} today={today} timeZone={timeZone} />}
    <section aria-labelledby="team-attendance-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex items-center justify-between gap-3 border-b border-ac-border px-5 py-3">
        <h2 id="team-attendance-h" className="text-[15px] font-semibold text-ac-fg">
          {name}
        </h2>
        <div className="flex gap-2">
          <IconTip tip="Previous month">
            <button type="button" className={cn(buttonClass, "px-2")} aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
          <IconTip tip="Next month">
            <button
              type="button"
              className={cn(buttonClass, "px-2")}
              aria-label="Next month"
              disabled={month >= current}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
        </div>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading team attendance" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <EmptyState title="Nobody to show">{`None of your direct reports for ${name}.`}</EmptyState>
      ) : (
        <ScrollRegion label="Team attendance, scrollable">
          <table aria-label={`Team attendance, ${name}`} className="w-full min-w-[860px] text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Person
                </th>
                {COLUMNS.map((c) => (
                  <th key={c} scope="col" className={cn(thClass, "text-right")}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {state.data.data.map((r) => (
                <tr key={r.employee.id} className="border-b border-ac-border last:border-0">
                  <td className={tdClass}>
                    <div className="flex items-center gap-3">
                      <Avatar name={r.employee.displayName} />
                      <div className="grid min-w-[120px]">
                        <a href={`/team/members/${r.employee.id}`} className="truncate font-medium text-ac-link hover:underline">
                          {r.employee.displayName}
                        </a>
                        <span className="text-[12px] whitespace-nowrap text-ac-muted">{r.employee.employeeCode}</span>
                      </div>
                    </div>
                  </td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.workedDays)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.leaveDays)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.workFromHomeDays)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.lateDays)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.earlyLeaveDays)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.missedCheckOuts)}</td>
                  <td className={cn(tdClass, "text-right")}>
                    {r.openFlags > 0 ? (
                      <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[12px] font-medium text-ac-fg">{`${r.openFlags} for HR`}</span>
                    ) : (
                      <span className="text-ac-muted">None</span>
                    )}
                  </td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{r.workedMinutes === 0 ? <span className="text-ac-muted">0 h</span> : hm(r.workedMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      <p className="border-t border-ac-border px-5 py-3 text-[12px] text-ac-muted">
        Marks are recorded only, never leave or pay. Flags are questions for HR; nothing is deducted until HR confirms one.
      </p>
    </section>
    </>
  );
}
