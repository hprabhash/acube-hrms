"use client";
// The timesheet's side column (Timesheet.dc.html L1090-1122, CSS L748-772): the week summary card,
// the checks before submitting and the recent weeks, plus the 4px-radius status badge the header band
// and the recent weeks share (UX-C-003, UX-C-009 to UX-C-011).
//
// The design's donut ring and "Left to log" measure the week against its target hours: the shift's
// scheduled hours less holidays and approved leave, from the API (UX-C-009, D-78 (3)); without a
// shift there is no target and both are left out. Day bars are scaled against the daily limit.
import { Check, Info, X } from "lucide-react";
import { LoadingRows, cardClass } from "@/components/app/kit";
import type { Loaded } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import type { Page } from "@/features/leave/leave-client";
import {
  STATUS_WORDS,
  dayLabel,
  daysNeedingNote,
  hrs,
  isWeekend,
  sumHours,
  weekDays,
  weekLabel,
  weekdayShort,
  type TimesheetStatus,
  type TimesheetSummary,
  type TimesheetWeek,
} from "./timesheets-client";

const BADGE_TONE: Record<TimesheetStatus, string> = {
  draft: "bg-ac-surface-2 text-ac-fg-2",
  submitted: "bg-ac-warning-soft text-ac-warning",
  approved: "bg-ac-success-soft text-ac-success",
  rejected: "bg-ac-error-soft text-ac-error",
};

/** A week's status as the design's 22px badge with a 4px radius (UX-C-003, UX-C-011). */
export function WeekBadge({
  status,
  dot = false,
  className,
}: {
  status: TimesheetStatus;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      data-badge={status}
      className={cn(
        "inline-flex h-[22px] items-center gap-1.5 rounded-xs px-2 text-[12px] whitespace-nowrap",
        dot ? "font-semibold" : "font-medium",
        BADGE_TONE[status],
        className,
      )}
    >
      {dot && (
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      )}
      {STATUS_WORDS[status]}
    </span>
  );
}

// The design's project colours, in its order (PC = c2, c3, c4, c1).
const PROJECT_COLOURS = ["bg-ac-c2", "bg-ac-c3", "bg-ac-c4", "bg-ac-c1"];

export function WeekSummary({
  week,
  today,
}: {
  week: TimesheetWeek;
  today: string;
}) {
  const actual = sumHours(week.entries, "actualHours");
  const est = sumHours(week.entries, "estimatedHours");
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
  const projects = [...mix.values()];
  const days = weekDays(week.weekStart).map((d) => ({
    d,
    h: sumHours(
      week.entries.filter((e) => e.workDate === d),
      "actualHours",
    ),
  }));
  const scale = Math.max(week.dailyLimitHours, ...days.map((x) => x.h));
  const diff = actual - est;
  const n = week.entries.length;
  const variance =
    n === 0
      ? null
      : est === 0
        ? "No estimates"
        : Math.abs(diff) < 0.005
          ? "On estimate"
          : diff > 0
            ? `+${hrs(diff)} over estimate`
            : `${hrs(-diff)} under estimate`;
  const over = diff > 0 && est > 0;
  const target = week.targetHours != null && week.targetHours > 0 ? week.targetHours : null;
  const pct = target ? Math.round((actual / target) * 100) : 0;
  // The design's ring: r 34 in an 84 box, 9 wide; the arc stops at a full circle.
  const C = 2 * Math.PI * 34;
  const arc = Math.min(1, target ? actual / target : 0) * C;
  return (
    <section
      aria-labelledby="sum-h"
      className="flex flex-col gap-3.5 overflow-hidden rounded-2xl border border-ac-border bg-ac-card pb-4 shadow-(--ac-shadow)"
    >
      <header className="border-b border-ac-border px-[18px] pt-4 pb-3">
        <h2 id="sum-h" className="text-[15px] font-semibold text-ac-fg">
          Week summary
        </h2>
        <p className="mt-0.5 text-[12px] text-ac-muted">
          {weekLabel(week.weekStart)} · {n} {n === 1 ? "entry" : "entries"}
        </p>
      </header>
      <div className="flex items-center gap-4 px-[18px]">
        {target && (
          <svg width="84" height="84" viewBox="0 0 84 84" role="img" aria-label={`${hrs(actual)} of ${hrs(target)}`} className="shrink-0">
            <circle cx="42" cy="42" r="34" fill="none" strokeWidth="9" className="stroke-ac-surface-2" />
            <circle
              cx="42"
              cy="42"
              r="34"
              fill="none"
              strokeWidth="9"
              strokeLinecap="round"
              transform="rotate(-90 42 42)"
              strokeDasharray={`${arc} ${C}`}
              className="stroke-ac-c2 transition-[stroke-dasharray] duration-(--duration-slow) ease-(--ease-out)"
            />
            <text x="42" y="42" textAnchor="middle" fontSize="16" fontWeight="700" className="fill-ac-fg">
              {`${pct}%`}
            </text>
            <text x="42" y="56" textAnchor="middle" fontSize="10" className="fill-ac-muted">
              {`of ${hrs(target)}`}
            </text>
          </svg>
        )}
      <div className="flex flex-1 flex-col gap-1.5">
        <dl className="contents">
          <div className="flex items-baseline justify-between text-[12.5px] text-ac-muted">
            <dt>Actual</dt>
            <dd className="num text-[15px] font-bold text-ac-fg">
              {hrs(actual)}
            </dd>
          </div>
          <div className="flex items-baseline justify-between text-[12.5px] text-ac-muted">
            <dt>Estimated</dt>
            <dd className="num text-[15px] font-bold text-ac-fg-2">
              {hrs(est)}
            </dd>
          </div>
          {target && (
            <div className="flex items-baseline justify-between text-[12.5px] text-ac-muted">
              <dt>Left to log</dt>
              <dd className="num text-[15px] font-bold text-ac-fg">{hrs(Math.max(0, target - actual))}</dd>
            </div>
          )}
        </dl>
        {variance && (
          <p
            data-tone={over ? "warning" : "success"}
            className={cn(
              "mt-0.5 inline-flex h-[22px] w-fit items-center rounded-full px-2 text-[11px] font-semibold whitespace-nowrap",
              over
                ? "bg-ac-warning-soft text-ac-warning"
                : "bg-ac-success-soft text-ac-success",
            )}
          >
            {variance}
          </p>
        )}
        {!target && <p className="text-[11.5px] text-ac-muted">No weekly target: no shift is set for this week.</p>}
      </div>
      </div>
      <div
        role="img"
        aria-label={`Hours by day: ${days.map((x) => `${weekdayShort(x.d)} ${hrs(x.h)}`).join(", ")}`}
        className="grid h-16 grid-cols-7 gap-1.5 px-[18px]"
      >
        {days.map((x) => (
          <div key={x.d} className="flex flex-col items-center gap-1">
            <span className="flex w-full max-w-[22px] flex-1 items-end">
              <i
                className={cn(
                  "block w-full rounded-t-[4px] rounded-b-[2px]",
                  x.h === 0
                    ? "bg-ac-border"
                    : x.d === today
                      ? "bg-ac-primary"
                      : "bg-ac-c2",
                )}
                style={{
                  height: `${x.h ? Math.max(6, Math.round((x.h / scale) * 100)) : 4}%`,
                }}
              />
            </span>
            <span
              className={cn(
                "text-[10.5px] font-semibold",
                x.d === today
                  ? "text-ac-fg"
                  : isWeekend(x.d)
                    ? "text-ac-muted"
                    : "text-ac-fg-2",
              )}
            >
              {weekdayShort(x.d)}
            </span>
          </div>
        ))}
      </div>
      {projects.length > 0 && (
        <>
          <div
            aria-hidden="true"
            className="mx-[18px] flex h-2 gap-0.5 overflow-hidden rounded-xs bg-ac-surface-2"
          >
            {projects.map((m, i) => (
              <i
                key={m.name + m.client}
                className={cn(
                  "transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full",
                  PROJECT_COLOURS[i % PROJECT_COLOURS.length],
                )}
                style={{ width: `${actual > 0 ? (m.h / actual) * 100 : 0}%` }}
              />
            ))}
          </div>
          <ul
            aria-label="Hours by project"
            className="flex flex-col gap-2.5 px-[18px]"
          >
            {projects.map((m, i) => (
              <li
                key={m.name + m.client}
                className="flex items-center gap-2.5 text-[13px]"
              >
                <i
                  aria-hidden="true"
                  className={cn(
                    "size-2.5 flex-none rounded-[3px]",
                    PROJECT_COLOURS[i % PROJECT_COLOURS.length],
                  )}
                />
                <span className="min-w-0 flex-1">
                  <b className="block truncate font-semibold text-ac-fg">
                    {m.name}
                  </b>
                  <small className="block truncate text-[11.5px] text-ac-muted">
                    {m.client}
                  </small>
                </span>
                <span className="num flex flex-col items-end font-bold text-ac-fg">
                  {hrs(m.h)}
                  <small className="text-[11.5px] font-medium text-ac-muted">
                    {actual > 0 ? `${Math.round((m.h / actual) * 100)}%` : "–"}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

type CheckState = "ok" | "bad" | "note";
const CHECK = {
  ok: { Icon: Check, sr: "Passed: ", tone: "bg-ac-success-soft text-ac-success" },
  bad: { Icon: X, sr: "Blocking: ", tone: "bg-ac-error-soft text-ac-error" },
  note: { Icon: Info, sr: "Note: ", tone: "bg-ac-info-soft text-ac-info" },
} as const;

/** The checks before submitting, each with its pass, blocking or note state (UX-C-010). */
export function BeforeSubmit({ week, today }: { week: TimesheetWeek; today: string }) {
  const days = weekDays(week.weekStart);
  const empty = days.filter(
    (d) => !isWeekend(d) && !week.entries.some((e) => e.workDate === d),
  );
  // IMP-421: a day still to come is not a day without entries.
  const missed = empty.filter((d) => d <= today);
  const ahead = empty.filter((d) => d > today);
  const names = (ds: string[]) => ds.map(weekdayShort).join(", ");
  const be = (ds: string[], one: string, many: string) => (ds.length === 1 ? one : many);
  const limit = week.dailyLimitHours;
  const overLimit = days.filter(
    (d) =>
      sumHours(
        week.entries.filter((e) => e.workDate === d),
        "actualHours",
      ) > limit,
  );
  const n = week.rules.noteAboveHours;
  const need = daysNeedingNote(week);
  const checks: { state: CheckState; text: string }[] = [
    {
      state: "ok",
      text: "Every entry uses a project you were assigned to on that day.",
    },
    overLimit.length
      ? {
          state: "bad",
          text: `${overLimit.map(dayLabel).join(", ")} ${overLimit.length === 1 ? "goes" : "go"} over the ${limit} h daily limit.`,
        }
      : { state: "ok", text: `No day goes over the ${limit} h daily limit.` },
  ];
  if (n < limit)
    checks.push(
      need.length
        ? {
            state: "bad",
            text: `A day over ${n} h needs a note on one of its entries: ${need.map(dayLabel).join(", ")}.`,
          }
        : {
            state: "ok",
            text: `A day over ${n} h needs a note on one of its entries.`,
          },
    );
  checks.push(
    empty.length === 0
      ? { state: "ok", text: "Every weekday has an entry." }
      : {
          state: "note",
          text: [
            missed.length > 0 && `${names(missed)} ${be(missed, "has", "have")} no entries. That is allowed; add time if you worked.`,
            ahead.length > 0 && `${names(ahead)} ${be(ahead, "is", "are")} still to come.`,
          ]
            .filter(Boolean)
            .join(" "),
        },
  );
  return (
    <section
      aria-labelledby="before-h"
      className={cn(cardClass, "flex flex-col gap-3 rounded-md px-5 py-[18px]")}
    >
      <h2 id="before-h" className="text-[15px] font-semibold text-ac-fg">
        Before you submit
      </h2>
      <ul className="flex flex-col gap-2.5 text-[13px] text-ac-fg-2">
        {checks.map((c) => {
          const { Icon, sr, tone } = CHECK[c.state];
          return (
            <li
              key={c.text}
              data-check={c.state}
              className="flex items-start gap-2"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "mt-px grid size-[18px] flex-none place-items-center rounded-full",
                  tone,
                )}
              >
                <Icon className="size-[11px]" strokeWidth={3} />
              </span>
              <span>
                <span className="sr-only">{sr}</span>
                <span>{c.text}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function RecentWeeks({
  recent,
  noRecord,
  onOpen,
}: {
  recent: Loaded<Page<TimesheetSummary>>;
  noRecord: string;
  onOpen: (weekStart: string) => void;
}) {
  return (
    <section
      aria-labelledby="recent-h"
      className={cn(cardClass, "rounded-md px-5 pt-[18px] pb-2")}
    >
      <h2 id="recent-h" className="mb-1.5 text-[15px] font-semibold text-ac-fg">
        Recent weeks
      </h2>
      {recent.kind === "loading" ? (
        <div className="pb-3">
          <LoadingRows rows={2} label="Loading recent weeks" />
        </div>
      ) : recent.kind !== "ok" ? (
        <p className="pb-3 text-[13px] text-ac-muted">
          {recent.kind === "conflict" ? noRecord : failMessage(recent)}
        </p>
      ) : recent.data.data.length === 0 ? (
        <p className="pb-3 text-[13px] text-ac-muted">
          Weeks you save appear here.
        </p>
      ) : (
        <ul>
          {recent.data.data.map((s) => (
            <li
              key={s.id}
              className="flex items-center gap-2.5 border-t border-ac-border py-2.5 text-[13px]"
            >
              <button
                type="button"
                className="num ac-hit flex-1 text-left font-medium text-ac-link outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                onClick={() => onOpen(s.weekStart)}
              >
                {weekLabel(s.weekStart)}
              </button>
              <span className="num whitespace-nowrap text-ac-muted">
                {hrs(s.actualHours)}
              </span>
              <WeekBadge status={s.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
