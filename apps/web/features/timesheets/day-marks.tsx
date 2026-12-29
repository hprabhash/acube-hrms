// What marks a timesheet's days (IMP-422; owner requests, 2026-12-29): one colour per project through
// the week, the date tile, and the weekend and holiday tags. The design's --ac-c* are shades of one
// blue, too alike as small dots, so projects have their own --ac-p* set. Colour is never alone: the
// project's name, "Weekend" or the holiday's name is always written or read out with it.
import { TreePalm } from "lucide-react";
import { cn } from "@/lib/utils";
import { dayLabel, isWeekend, type TimesheetEntry, type TimesheetWeek } from "./timesheets-client";

const COLOURS = ["bg-ac-p1", "bg-ac-p2", "bg-ac-p3", "bg-ac-p4", "bg-ac-p5", "bg-ac-p6"];

/** Each project's colour, in the order the week first names it; a seventh project starts over. */
export function projectColours(week: TimesheetWeek): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of week.entries) if (!m.has(e.project.id)) m.set(e.project.id, COLOURS[m.size % COLOURS.length]!);
  return m;
}

export function ProjectDot({ id, colour, className }: { id: string; colour: string | undefined; className?: string }) {
  return <i aria-hidden="true" data-project-dot={id} className={cn("inline-block size-2 shrink-0 rounded-full", colour, className)} />;
}

/** The projects a day's entries name, once each. */
export const dayProjects = (es: TimesheetEntry[]) => [...new Map(es.map((e) => [e.project.id, e.project])).values()];

/** A day's projects as dots; past `most`, the rest are counted. */
export function ProjectDots({ entries, colours, most = 4, className }: { entries: TimesheetEntry[]; colours: Map<string, string>; most?: number; className?: string }) {
  const ps = dayProjects(entries);
  if (ps.length === 0) return null;
  return (
    <span aria-hidden="true" className={cn("inline-flex items-center gap-1", className)}>
      {ps.slice(0, most).map((p) => (
        <ProjectDot key={p.id} id={p.id} colour={colours.get(p.id)} />
      ))}
      {ps.length > most && <span className="text-[10px] leading-none font-semibold text-ac-muted">+{ps.length - most}</span>}
    </span>
  );
}

/** Holidays by date: the name of each day the person has off. */
export type Holidays = ReadonlyMap<string, string>;

/** A day's surface: a holiday's, a weekend's or a plain one. A holiday on a weekend is a holiday. */
export const daySurface = (d: string, holidays: Holidays, plain: string) =>
  holidays.has(d) ? "bg-ac-holiday-soft" : isWeekend(d) ? "ac-weekend" : plain;

export function DayTag({ date, holidays }: { date: string; holidays: Holidays }) {
  const holiday = holidays.get(date);
  if (holiday)
    return (
      <span className="inline-flex min-w-0 items-center gap-1 rounded-full border border-ac-holiday/30 px-2 py-0.5 text-[11px] leading-4 font-semibold text-ac-holiday">
        <TreePalm aria-hidden="true" className="size-3 shrink-0" />
        <span className="sr-only">Holiday: </span>
        <span className="min-w-0 break-words">{holiday}</span>
      </span>
    );
  return isWeekend(date) ? (
    <span className="rounded-full border border-ac-border bg-ac-card px-2 py-0.5 text-[11px] leading-4 font-medium text-ac-muted">Weekend</span>
  ) : null;
}

const part = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(new Date(`${d}T00:00:00Z`));

/** A day's date in the entries table: its number on a tile, then the weekday and the month. */
export function DateTile({ date, today, holidays }: { date: string; today: string; holidays: Holidays }) {
  return (
    <>
      <span aria-hidden="true" className="inline-flex items-center gap-2.5">
        <span
          className={cn(
            "num grid size-9 shrink-0 place-items-center rounded-lg border text-[15px] font-bold",
            date === today
              ? "border-ac-primary bg-ac-primary text-ac-primary-fg"
              : holidays.has(date)
                ? "border-ac-holiday/30 bg-ac-card text-ac-holiday"
                : isWeekend(date)
                  ? "border-ac-border bg-ac-card text-ac-muted"
                  : "border-ac-border bg-ac-card text-ac-fg",
          )}
        >
          {Number(date.slice(8))}
        </span>
        <span className="grid">
          <span className="text-[13px] leading-[18px] font-semibold text-ac-fg">{part(date, { weekday: "long" })}</span>
          <span className="text-[11px] leading-[14px] font-normal text-ac-muted">{part(date, { month: "long" })}</span>
        </span>
      </span>
      <span className="sr-only">{dayLabel(date)}</span>
    </>
  );
}
