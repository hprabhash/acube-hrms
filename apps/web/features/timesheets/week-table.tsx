"use client";
// The week's days and entries in the design's two layouts.
//  - From 900px (Timesheet.dc.html L1030-1088): the day strip of anchor tiles, then one table with
//    column headers, a 44px band per day and an aligned week-total row (UX-C-004 to UX-C-008).
//  - Below 900px (TimesheetMobile.dc.html, authoritative per 06-modules/timesheets.md): a day
//    tablist of 64px tiles, the selected day's entry cards or a dashed empty state, and a bottom
//    bar with the week total, Add entry and Submit week (UX-C-015).
// Day bars are measured against the week's daily limit: the API gives no daily target.
import { useRef, type KeyboardEvent } from "react";
import { Clock, Copy, Lock, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { Busy, cardClass, primaryClass, IconTip } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { DateTile, DayTag, ProjectDot, ProjectDots, dayProjects, daySurface, projectColours, type Holidays } from "./day-marks";
import {
  dayLabel,
  hoursShort,
  hrs,
  isWeekend,
  sumHours,
  weekLabel,
  weekdayShort,
  type TimesheetEntry,
  type TimesheetWeek,
} from "./timesheets-client";

export type EntryActions = {
  onAdd: (date: string) => void;
  onEdit: (e: TimesheetEntry) => void;
  onCopy: (e: TimesheetEntry) => void;
  onDelete: (e: TimesheetEntry) => void;
};

const byDay = (w: TimesheetWeek, d: string) =>
  w.entries.filter((e) => e.workDate === d);

const dayTone = (d: string, today: string) =>
  d === today ? "text-ac-fg" : isWeekend(d) ? "text-ac-muted" : "text-ac-fg-2";

/** Why a row can't change: the week waits for approval or is approved. */
const lockText = (w: TimesheetWeek) =>
  w.status === "approved"
    ? "Locked: this week is approved"
    : "Locked while awaiting approval";

const iconButton =
  "ac-hit grid size-7 place-items-center rounded-xs border border-transparent text-ac-fg-2 outline-none transition-colors duration-(--duration-fast) hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-60";

/** The design's day tiles: anchors to each day's band, today ringed, weekends tinted (UX-C-008). */
export function DayStrip({
  week,
  days,
  today,
  holidays,
  onPick,
}: {
  week: TimesheetWeek;
  days: string[];
  today: string;
  holidays: Holidays;
  onPick: (d: string) => void;
}) {
  const colours = projectColours(week);
  return (
    <nav aria-label="Days of the week">
      <ul
        aria-label={`Days of ${weekLabel(week.weekStart)}`}
        className="grid grid-cols-7 gap-2"
      >
        {days.map((d) => {
          const es = byDay(week, d);
          const h = sumHours(es, "actualHours");
          const holiday = holidays.get(d);
          const pct = Math.min(100, (h / week.dailyLimitHours) * 100);
          return (
            <li key={d} className="min-w-0">
              <a
                href={`#day-${d}`}
                aria-current={d === today ? "date" : undefined}
                onClick={() => onPick(d)}
                className={cn(
                  "flex min-w-0 flex-col gap-1.5 rounded-sm border px-3 py-2.5 text-ac-fg outline-none transition-colors duration-(--duration-fast) hover:border-ac-ring/60 focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  d === today ? "border-ac-ring" : holiday ? "border-ac-holiday/30" : "border-ac-border",
                  daySurface(d, holidays, "bg-ac-card"),
                )}
              >
                <span
                  aria-hidden="true"
                  className="flex items-center justify-between gap-1 text-[12px] text-ac-muted"
                >
                  <span className={cn("font-semibold", holiday ? "text-ac-holiday" : dayTone(d, today))}>
                    {weekdayShort(d)}
                  </span>
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <span className={cn("num min-w-5 rounded-full px-1 text-center font-semibold", d === today ? "bg-ac-primary text-ac-primary-fg" : "text-ac-fg")}>{Number(d.slice(8))}</span>
                    <span className="truncate">{dayLabel(d).split(" ")[2]}</span>
                  </span>
                </span>
                {/* A zero day shows a dash in muted text, not the design's --faint: faint fails
                    contrast as placeholder text (candidate accessibility.md). */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "num flex h-6 min-w-0 items-center justify-between gap-2 text-[18px] leading-6 font-semibold",
                    h > 0 ? "text-ac-fg" : "text-ac-muted",
                  )}
                >
                  {h === 0 && holiday ? <span className="truncate text-[12px] text-ac-holiday">{holiday}</span> : h > 0 ? hoursShort(h) : "–"}
                  <ProjectDots entries={es} colours={colours} />
                </span>
                <span
                  aria-hidden="true"
                  data-day-bar=""
                  className="h-1 overflow-hidden rounded-[2px] bg-ac-surface-2"
                >
                  <span
                    className="transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full bg-ac-c2"
                    style={{ width: `${pct}%` }}
                  />
                </span>
                <span className="sr-only">
                  {h > 0
                    ? `${hrs(h)} on ${dayLabel(d)}`
                    : `nothing on ${dayLabel(d)}`}
                  {es.length > 0 ? `: ${dayProjects(es).map((p) => p.name).join(", ")}` : ""}
                  {holiday ? `, holiday: ${holiday}` : ""}
                  {d === today ? ", today" : ""}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function DoneBar({ pct }: { pct: number | null | undefined }) {
  if (pct == null)
    return (
      <div role="cell" className="text-[12px] text-ac-muted">
        <span aria-hidden="true">—</span>
        <span className="sr-only">Not set</span>
      </div>
    );
  return (
    <div
      role="cell"
      aria-label={`${pct}% complete`}
      className="flex items-center gap-1.5"
    >
      <span
        aria-hidden="true"
        className="h-[5px] flex-1 overflow-hidden rounded-[3px] bg-ac-surface-2"
      >
        <span
          data-done-bar=""
          className={cn(
            "transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full rounded-[3px]",
            pct >= 100 ? "bg-ac-success" : "bg-ac-c2",
          )}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </span>
      <span
        aria-hidden="true"
        className="num w-8 text-right text-[12px] text-ac-fg-2"
      >
        {pct}%
      </span>
    </div>
  );
}

function RowActions({
  week,
  entry: e,
  canEdit,
  deleting,
  actions,
  size,
}: {
  week: TimesheetWeek;
  entry: TimesheetEntry;
  canEdit: boolean;
  deleting: string | null;
  actions: EntryActions;
  size: "row" | "card";
}) {
  const cls =
    size === "row" ? iconButton : cn(iconButton, "h-9 w-11");
  const icon = size === "row" ? "size-3.5" : "size-4";
  const day = dayLabel(e.workDate);
  if (!canEdit)
    return (
      <span
        role="img"
        aria-label={lockText(week)}
        title={lockText(week)}
        className={cn(
          "grid place-items-center text-ac-muted",
          size === "row" ? "size-7" : "h-9 w-11",
        )}
      >
        <Lock aria-hidden="true" className={icon} />
      </span>
    );
  return (
    <>
      <IconTip tip={`Edit “${e.title}” on ${day}`}>
        <button
          type="button"
          className={cls}
          aria-label={`Edit “${e.title}” on ${day}`}
          onClick={() => actions.onEdit(e)}
        >
          <Pencil aria-hidden="true" className={icon} />
        </button>
      </IconTip>
      <IconTip tip={`Copy “${e.title}” on ${day} to a day`}>
        <button
          type="button"
          className={cls}
          aria-label={`Copy “${e.title}” on ${day} to a day`}
          onClick={() => actions.onCopy(e)}
        >
          <Copy aria-hidden="true" className={icon} />
        </button>
      </IconTip>
      <button
        type="button"
        className={cls}
        aria-label={`Delete “${e.title}” on ${day}`}
        disabled={deleting === e.id}
        onClick={() => actions.onDelete(e)}
      >
        <Busy
          busy={deleting === e.id}
          label="Deleting entry"
          icon={Trash2}
          iconClassName={icon}
        >
          {null}
        </Busy>
      </button>
    </>
  );
}

const GRID_DONE =
  "grid grid-cols-[minmax(160px,1.4fr)_96px_minmax(200px,2fr)_64px_64px_90px_96px] gap-3";
const GRID =
  "grid grid-cols-[minmax(160px,1.4fr)_96px_minmax(200px,2fr)_64px_64px_96px] gap-3";

/** The week as one table: column headers, a band per day, entry rows and the week total (UX-C-004). */
export function EntriesTable({
  week,
  days,
  today,
  holidays,
  canEdit,
  deleting,
  actions,
}: {
  week: TimesheetWeek;
  days: string[];
  today: string;
  holidays: Holidays;
  canEdit: boolean;
  deleting: string | null;
  actions: EntryActions;
}) {
  const done = week.rules.donePercentEnabled;
  const grid = done ? GRID_DONE : GRID;
  const colours = projectColours(week);
  const n = week.entries.length;
  return (
    <section
      aria-label="Timesheet entries"
      className={cn(cardClass, "min-w-0 overflow-hidden rounded-md")}
    >
      <div className="overflow-x-auto">
        <div
          role="table"
          aria-label={`Entries for ${weekLabel(week.weekStart)}`}
          className={done ? "min-w-[876px]" : "min-w-[772px]"}
        >
          <div
            role="row"
            className={cn(
              grid,
              "px-4 py-2.5 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase",
            )}
          >
            <span role="columnheader">Client · project</span>
            <span role="columnheader">Jira ref</span>
            <span role="columnheader">Task description</span>
            <span role="columnheader" className="text-right">
              Est.
            </span>
            <span role="columnheader" className="text-right">
              Actual
            </span>
            {done && <span role="columnheader">Done</span>}
            <span role="columnheader">
              <span className="sr-only">Actions</span>
            </span>
          </div>
          {days.map((d) => {
            const es = byDay(week, d);
            return (
              <div
                key={d}
                id={`day-${d}`}
                role="rowgroup"
                aria-label={`Entries on ${dayLabel(d)}`}
                className="scroll-mt-24 border-t border-ac-border"
              >
                <div
                  role="row"
                  className={cn("flex min-h-[52px] items-center gap-2.5 px-4 py-2", daySurface(d, holidays, "bg-ac-surface-2"))}
                >
                  <span
                    role="rowheader"
                    className={cn(
                      "inline-flex items-center gap-2.5 text-[13px] font-semibold",
                      dayTone(d, today),
                    )}
                  >
                    <DateTile date={d} today={today} holidays={holidays} />
                    {d === today && (
                      <span className="h-5 rounded-xs bg-ac-primary-soft px-1.5 text-[11px] leading-5 font-semibold text-ac-primary-soft-fg">
                        Today
                      </span>
                    )}
                    <DayTag date={d} holidays={holidays} />
                  </span>
                  <span
                    role="cell"
                    className="ml-auto inline-flex shrink-0 items-center gap-2.5"
                  >
                    {/* A day without entries is this one row (IMP-421): the words stand where the
                        total would, not on a second row under it. */}
                    {es.length === 0 ? (
                      <span className="inline-flex items-center gap-1.5 text-[12px] text-ac-muted">
                        <span aria-hidden="true" className="size-1.5 rounded-full border border-ac-border-strong" />
                        {d > today && !isWeekend(d) ? "Not logged yet" : d === today && canEdit ? "No entries yet" : "No entries"}
                      </span>
                    ) : (
                      <span className="num text-[13px] text-ac-muted">
                        Day total{" "}
                        <strong className="font-semibold text-ac-fg">
                          {hrs(sumHours(es, "actualHours"))}
                        </strong>
                      </span>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={`Add entry for ${dayLabel(d)}`}
                        onClick={() => actions.onAdd(d)}
                        // A soft pill that fills on hover; today's is filled already, as the likeliest one to use (IMP-422).
                        className={cn(
                          "ac-hit inline-flex h-7 items-center gap-1 rounded-full border pr-3 pl-2 text-[12px] font-semibold outline-none transition-colors duration-(--duration-fast) hover:border-ac-primary hover:bg-ac-primary hover:text-ac-primary-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                          d === today
                            ? "border-ac-primary bg-ac-primary text-ac-primary-fg"
                            : "border-ac-border bg-ac-card text-ac-link",
                        )}
                      >
                        <Plus aria-hidden="true" className="size-3.5" />
                        Add
                      </button>
                    )}
                  </span>
                </div>
                {es.map((e) => (
                  <div
                    key={e.id}
                    role="row"
                    className={cn(
                      grid,
                      "items-center border-t border-ac-border px-4 py-2.5 text-[13px]",
                    )}
                  >
                    <div role="cell" className="flex min-w-0 items-start gap-2">
                      <ProjectDot id={e.project.id} colour={colours.get(e.project.id)} className="mt-1.5" />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-ac-fg">
                          {e.project.name}
                        </div>
                        <div className="truncate text-[12px] text-ac-muted">
                          {e.client.name}
                        </div>
                      </div>
                    </div>
                    <div role="cell" className="min-w-0">
                      {e.jiraRef ? (
                        <span className="inline-block max-w-full rounded-xs border border-ac-border px-1.5 py-0.5 font-mono text-[12px] break-all text-ac-fg-2">
                          {e.jiraRef}
                        </span>
                      ) : (
                        <span className="text-ac-muted">
                          <span aria-hidden="true">—</span>
                          <span className="sr-only">None</span>
                        </span>
                      )}
                    </div>
                    <div role="cell" className="min-w-0 text-ac-fg-2">
                      <span className="break-words">{e.title}</span>
                      {e.note && (
                        <span className="block text-[12px] break-words text-ac-muted">
                          {e.note}
                        </span>
                      )}
                    </div>
                    <div
                      role="cell"
                      className="num text-right text-ac-muted"
                    >
                      {e.estimatedHours.toFixed(2)}
                    </div>
                    <div
                      role="cell"
                      className="num text-right font-semibold text-ac-fg"
                    >
                      {e.actualHours.toFixed(2)}
                    </div>
                    {done && <DoneBar pct={e.donePercent} />}
                    <div role="cell" className="flex justify-end gap-0.5">
                      <RowActions
                        week={week}
                        entry={e}
                        canEdit={canEdit}
                        deleting={deleting}
                        actions={actions}
                        size="row"
                      />
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
          <div role="rowgroup">
            <div
              role="row"
              className={cn(
                grid,
                "border-t border-ac-border-strong px-4 py-3 text-[13px] font-semibold text-ac-fg",
              )}
            >
              <span role="rowheader">Week total</span>
              <span role="cell" />
              <span role="cell" className="font-normal text-ac-muted">
                {n} {n === 1 ? "entry" : "entries"}
              </span>
              <span role="cell" className="num text-right text-ac-muted">
                {sumHours(week.entries, "estimatedHours").toFixed(2)}
              </span>
              <span role="cell" className="num text-right">
                {sumHours(week.entries, "actualHours").toFixed(2)}
              </span>
              {done && <span role="cell" />}
              <span role="cell" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** "Tuesday 1 Dec". */
const longDay = (d: string) =>
  `${new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long" }).format(new Date(`${d}T00:00:00Z`))} ${dayLabel(d).slice(4)}`;

/** Below 900px: the day tablist and the selected day's entry cards (UX-C-015). */
export function MobileWeek({
  week,
  days,
  today,
  selected,
  holidays,
  onSelect,
  canEdit,
  deleting,
  actions,
}: {
  week: TimesheetWeek;
  days: string[];
  today: string;
  selected: string;
  holidays: Holidays;
  onSelect: (d: string) => void;
  canEdit: boolean;
  deleting: string | null;
  actions: EntryActions;
}) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const sel = days.includes(selected) ? selected : days[0]!;
  const es = byDay(week, sel);
  const colours = projectColours(week);
  function onKey(ev: KeyboardEvent, i: number) {
    const to =
      ev.key === "ArrowRight"
        ? (i + 1) % 7
        : ev.key === "ArrowLeft"
          ? (i + 6) % 7
          : ev.key === "Home"
            ? 0
            : ev.key === "End"
              ? 6
              : -1;
    if (to < 0) return;
    ev.preventDefault();
    onSelect(days[to]!);
    tabs.current[to]?.focus();
  }
  return (
    <div className="grid gap-2.5">
      <div
        role="tablist"
        aria-label="Day"
        className="grid grid-cols-7 gap-1"
      >
        {days.map((d, i) => {
          const des = byDay(week, d);
          const h = sumHours(des, "actualHours");
          const on = d === sel;
          const holiday = holidays.get(d);
          return (
            <button
              key={d}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${d}`}
              aria-selected={on}
              aria-controls="day-panel"
              tabIndex={on ? 0 : -1}
              onClick={() => onSelect(d)}
              onKeyDown={(ev) => onKey(ev, i)}
              className={cn(
                "flex h-[74px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-sm border py-1.5 outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                on
                  ? "border-ac-primary bg-ac-primary text-ac-primary-fg"
                  : cn(
                      daySurface(d, holidays, "bg-ac-card"),
                      holiday ? "border-ac-holiday/30 text-ac-holiday" : isWeekend(d) ? "border-ac-border text-ac-muted" : "border-ac-border text-ac-fg",
                      d === today && "border-ac-ring",
                    ),
              )}
            >
              <span aria-hidden="true" className="text-[11px] leading-[14px] font-semibold">
                {weekdayShort(d)}
              </span>
              <span
                aria-hidden="true"
                className="num text-[15px] leading-5 font-semibold"
              >
                {Number(d.slice(8))}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "num text-[10px] leading-[14px]",
                  on ? "text-ac-primary-fg" : "text-ac-muted",
                )}
              >
                {h > 0 ? hrs(h) : "—"}
              </span>
              {/* On the selected tab's blue the dots sit on their own light strip, to keep their colours. */}
              <span className={cn("flex h-2.5 items-center rounded-full px-1", on && des.length > 0 && "bg-ac-card")}>
                <ProjectDots entries={des} colours={colours} most={3} className="gap-0.5 [&_i]:size-1.5" />
              </span>
              <span className="sr-only">
                {`${dayLabel(d)}, ${h > 0 ? hrs(h) : "no time"}${des.length > 0 ? `: ${dayProjects(des).map((p) => p.name).join(", ")}` : ""}${holiday ? `, holiday: ${holiday}` : ""}${d === today ? ", today" : ""}`}
              </span>
            </button>
          );
        })}
      </div>
      <section
        role="tabpanel"
        id="day-panel"
        aria-labelledby={`tab-${sel}`}
        className="grid gap-2.5"
      >
        <div className="flex items-baseline justify-between gap-2 px-1 pt-1">
          <h2 className="text-[15px] font-semibold text-ac-fg">
            {longDay(sel)}
            {sel === today ? " · today" : ""}
          </h2>
          <span className="num text-[13px] whitespace-nowrap text-ac-muted">
            Day total{" "}
            <strong className="text-ac-fg">
              {hrs(sumHours(es, "actualHours"))}
            </strong>
          </span>
        </div>
        {(holidays.has(sel) || isWeekend(sel)) && (
          <p className="flex px-1">
            <DayTag date={sel} holidays={holidays} />
          </p>
        )}
        {es.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 rounded-md border border-dashed border-ac-border-strong px-4 py-7 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-ac-surface-2 text-ac-muted">
              <Clock aria-hidden="true" className="size-[18px]" />
            </span>
            <p className="text-[14px] font-semibold text-ac-fg">
              No time logged
            </p>
            <p className="max-w-[240px] text-[12px] text-ac-muted">
              {!canEdit
                ? "Nothing was logged on this day."
                : holidays.has(sel)
                  ? "Holiday. Add time only if you worked."
                  : isWeekend(sel)
                  ? "Weekend. Add time only if you worked."
                  : "Tap Add entry to log time for this day."}
            </p>
          </div>
        ) : (
          <ul
            aria-label={`Entries on ${dayLabel(sel)}`}
            className="grid gap-2.5"
          >
            {es.map((e) => (
              <li
                key={e.id}
                // min-w-0: the card is as wide as the list, not as wide as its one-line project name
                // (a long name made the phone page 493px wide; found by the browser suite).
                className={cn(cardClass, "flex min-w-0 flex-col gap-2 rounded-md p-3.5")}
              >
                <div className="flex items-start gap-2.5">
                  <ProjectDot id={e.project.id} colour={colours.get(e.project.id)} className="mt-[7px]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-semibold text-ac-fg">
                      {e.project.name}
                    </p>
                    <p className="truncate text-[12px] text-ac-muted">
                      {e.client.name}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="num text-[18px] leading-[22px] font-semibold text-ac-fg">
                      {e.actualHours.toFixed(2)} h
                    </p>
                    <p className="num text-[11px] text-ac-muted">
                      est {e.estimatedHours.toFixed(2)}
                    </p>
                  </div>
                </div>
                <p className="text-[13px] break-words text-ac-fg-2">
                  {e.title}
                </p>
                {e.note && (
                  <p className="text-[12px] break-words text-ac-muted">
                    {e.note}
                  </p>
                )}
                {week.rules.donePercentEnabled && e.donePercent != null && (
                  <p className="text-[12px] text-ac-muted">
                    {e.donePercent}% done
                  </p>
                )}
                <div className="flex items-center gap-2">
                  {e.jiraRef && (
                    <span className="min-w-0 rounded-xs border border-ac-border px-1.5 py-0.5 font-mono text-[12px] break-all text-ac-fg-2">
                      {e.jiraRef}
                    </span>
                  )}
                  <span className="ml-auto flex">
                    <RowActions
                      week={week}
                      entry={e}
                      canEdit={canEdit}
                      deleting={deleting}
                      actions={actions}
                      size="card"
                    />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Below 900px: the sticky bar with the week total, Add entry and Submit week (UX-C-015). */
export function MobileBar({
  week,
  selected,
  canEdit,
  onAdd,
  onSubmit,
}: {
  week: TimesheetWeek;
  selected: string;
  canEdit: boolean;
  onAdd: () => void;
  onSubmit: () => void;
}) {
  const n = week.entries.length;
  return (
    <div className="sticky bottom-2 z-10 flex flex-col gap-2.5 rounded-xl border border-ac-border bg-ac-card p-3 shadow-(--ac-shadow-pop)">
      <p className="flex justify-between text-[13px]">
        <span className="text-ac-muted">Week total</span>
        <span className="num font-semibold text-ac-fg">
          {hrs(sumHours(week.entries, "actualHours"))} · {n}{" "}
          {n === 1 ? "entry" : "entries"}
        </span>
      </p>
      {canEdit && (
        <div className="flex gap-2">
          <button
            type="button"
            aria-label={`Add entry for ${dayLabel(selected)}`}
            onClick={onAdd}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xs border border-ac-border-strong bg-ac-card text-[14px] font-semibold text-ac-fg outline-none transition-colors duration-(--duration-fast) hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
          >
            <Plus aria-hidden="true" className="size-4" />
            Add entry
          </button>
          <button
            type="button"
            className={cn(primaryClass, "h-11 flex-1 text-[14px]")}
            disabled={n === 0}
            onClick={onSubmit}
          >
            <Send aria-hidden="true" className="size-4" />
            Submit week
          </button>
        </div>
      )}
    </div>
  );
}
