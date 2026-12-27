"use client";
// The holiday calendar's overviews (Holidays.dc.html L1113-1215; UX-B-030, UX-B-032): holidays per
// branch, the branch tabs, the branch matrix and the year at a glance. Everything here is worked out
// from the calendars and branches the page has already read; nothing is fetched and nothing changes.
// A calendar is for the whole organisation or for one branch, so a holiday is "common" when it is in
// the organisation's calendar and "branch-specific" when it is in a branch's own.
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { CalendarClock, Check, Globe, LayoutGrid, List, Minus, Pencil, Wallet } from "lucide-react";
import { RadioGroup } from "@/components/app/radio-group";
import { cardClass } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import type { Branch, Calendar, Holiday } from "./org-client";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isWeekend = (iso: string) => [0, 6].includes(day(iso).getUTCDay());
const shortDate = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A holiday of the year with the calendars that hold it: the organisation's, or branches' own. */
export type YearHoliday = Holiday & { common: boolean; branches: { id: string; name: string }[] };

/** The year's holidays across its calendars. The same name on the same day in several calendars is
 * one holiday (HR adds a holiday to several branch calendars at once, D-25 (5)). */
export function yearHolidays(cals: readonly Calendar[], year: number): YearHoliday[] {
  const byKey = new Map<string, YearHoliday>();
  for (const c of cals) {
    if (c.year !== year) continue;
    for (const h of c.holidays) {
      const key = `${h.date}|${h.name}`;
      const at = byKey.get(key) ?? { ...h, common: false, branches: [] };
      byKey.set(key, {
        ...at,
        tentative: at.tentative || h.tentative,
        common: at.common || c.branch === null,
        branches: c.branch && !at.branches.some((b) => b.id === c.branch!.id) ? [...at.branches, { id: c.branch.id, name: c.branch.name }] : at.branches,
      });
    }
  }
  return [...byKey.values()].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

export type BranchSummary = { id: string; code: string; name: string; state: string | null; total: number; common: number; own: number; optional: number; weekends: number };

/** What each branch observes in the year: the organisation's holidays and its own, optional days apart. */
export function branchSummaries(cals: readonly Calendar[], branches: readonly Branch[], year: number): BranchSummary[] {
  const ofYear = cals.filter((c) => c.year === year);
  const common = ofYear.filter((c) => c.branch === null).flatMap((c) => c.holidays);
  return branches.map((b) => {
    const own = ofYear.filter((c) => c.branch?.id === b.id).flatMap((c) => c.holidays);
    const paid = [...common, ...own].filter((h) => !h.optional);
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      state: b.state,
      total: paid.length,
      common: common.filter((h) => !h.optional).length,
      own: own.filter((h) => !h.optional).length,
      optional: [...common, ...own].filter((h) => h.optional).length,
      weekends: paid.filter((h) => isWeekend(h.date)).length,
    };
  });
}

/** "Holidays per branch" (L1113-1125): a card per branch, pressed while its tab is open. */
export function BranchSummaryCards({ summaries, picked, onPick }: { summaries: readonly BranchSummary[]; picked: string | null; onPick: (branchId: string | null) => void }) {
  // The bar's full length is the longest list among the branches, so the cards compare.
  const most = Math.max(1, ...summaries.map((s) => s.total));
  return (
    <section aria-label="Holidays per branch" className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
      {summaries.map((s) => {
        const on = picked === s.id;
        return (
          <button
            key={s.id}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(on ? null : s.id)}
            className={cn(
              "flex min-w-0 flex-col gap-2.5 rounded-[10px] border bg-ac-card px-[18px] py-4 text-left text-ac-fg outline-none transition-[border-color,box-shadow] duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              on ? "border-ac-ring shadow-[0_0_0_3px_var(--ac-primary-soft)]" : "border-ac-border shadow-(--ac-shadow) hover:border-ac-border-strong",
            )}
          >
            <span className="flex items-center gap-2.5">
              <span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center rounded-[7px] bg-ac-primary-soft text-[11px] font-bold text-ac-primary-soft-fg">
                {s.code}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{s.name}</span>
                {s.state && <span className="block truncate text-[12px] text-ac-muted">{s.state}</span>}
              </span>
              <span className="text-[24px] leading-none font-semibold num">{s.total}</span>
            </span>
            <span aria-hidden="true" className="flex h-1.5 gap-0.5 overflow-hidden rounded-[3px] bg-ac-surface-2">
              <span className="bg-ac-c2" style={{ flexGrow: s.common }} />
              <span className="bg-ac-c4" style={{ flexGrow: s.own }} />
              <span style={{ flexGrow: most - s.total }} />
            </span>
            <span className="text-[12px] text-ac-muted num">
              {s.common} common · {s.own} branch-specific · {s.optional} optional · {s.weekends} on weekends
            </span>
          </button>
        );
      })}
    </section>
  );
}

export type ScopeTab = { id: string; label: string; n: number };

/** The branch filter (L1131-1135): a tablist with roving focus; a tab is chosen as focus reaches it. */
export function ScopeTabs({ idBase, tabs, current, onPick }: { idBase: string; tabs: readonly ScopeTab[]; current: string; onPick: (id: string) => void }) {
  const refs = useRef(new Map<string, HTMLButtonElement | null>());
  function onKey(e: KeyboardEvent) {
    const at = tabs.findIndex((t) => t.id === current);
    const n = tabs.length;
    const to = e.key === "ArrowRight" ? (at + 1) % n : e.key === "ArrowLeft" ? (at - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    const next = tabs[to]!.id;
    onPick(next);
    refs.current.get(next)?.focus();
  }
  return (
    <div role="tablist" aria-label="Filter by branch" className="flex min-w-0 flex-wrap gap-1" onKeyDown={onKey}>
      {tabs.map((t) => {
        const on = t.id === current;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current.set(t.id, el);
            }}
            id={`${idBase}-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`${idBase}-panel`}
            tabIndex={on ? 0 : -1}
            onClick={() => onPick(t.id)}
            className={cn(
              "inline-flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-md border px-2.5 text-[13px] whitespace-nowrap outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              on ? "border-ac-nav-border bg-ac-primary-soft font-semibold text-ac-nav-active" : "border-transparent font-medium text-ac-fg-2 hover:bg-ac-hover hover:text-ac-fg",
            )}
          >
            {/* A long branch name is cut to the row, so the chip never widens the page (found by the
                browser suite on a phone). */}
            <span className="min-w-0 truncate">{t.label}</span>
            <span className={cn("text-[11px] num", on ? "text-ac-nav-active" : "text-ac-muted")}>{t.n}</span>
          </button>
        );
      })}
    </div>
  );
}

export type HolidayView = "list" | "matrix";

/** List or Branch matrix (L1136-1140): a radio group, arrow keys move the choice. */
export function ViewSegment({ view, onView }: { view: HolidayView; onView: (v: HolidayView) => void }) {
  const options = [
    { value: "list" as const, label: "List", icon: List },
    { value: "matrix" as const, label: "Branch matrix", icon: LayoutGrid },
  ];
  return (
    <RadioGroup aria-label="View" className="ml-auto flex gap-0.5 rounded-[7px] border border-ac-border bg-ac-surface-2 p-0.5">
      {options.map((o) => {
        const on = o.value === view;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onView(o.value)}
            className={cn(
              "inline-flex h-[26px] items-center gap-1.5 rounded-[5px] px-2.5 text-[12px] font-medium whitespace-nowrap outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              on ? "bg-ac-card text-ac-fg shadow-(--ac-shadow)" : "text-ac-muted hover:text-ac-fg",
            )}
          >
            <o.icon aria-hidden="true" className="size-[13px]" strokeWidth={1.9} />
            {o.label}
          </button>
        );
      })}
    </RadioGroup>
  );
}

/** Where a holiday applies (L1160-1163): every branch, or the branches whose calendars hold it. */
export function WhereChips({ h }: { h: YearHoliday }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {h.common && (
        <span className="inline-flex h-6 items-center gap-1.5 rounded-full bg-ac-primary-soft px-[9px] text-[12px] font-semibold whitespace-nowrap text-ac-primary-soft-fg">
          <Globe aria-hidden="true" className="size-[13px]" strokeWidth={1.9} />
          All branches
        </span>
      )}
      {h.branches.map((b) => (
        <span key={b.id} className="inline-flex h-6 items-center rounded-full border border-ac-border-strong px-[9px] text-[12px] font-medium whitespace-nowrap text-ac-fg-2">
          {b.name}
        </span>
      ))}
    </span>
  );
}

const TYPE_LABELS: Record<Holiday["type"], string> = { national: "National", festival: "Festival", regional: "Regional", company: "Company" };

/** The branch matrix (L1176-1195): each holiday against each branch. It only reads: the API moves no
 * holiday between calendars, so the design's tick boxes are marks here. */
export function BranchMatrix({ holidays, branches }: { holidays: readonly YearHoliday[]; branches: readonly Pick<Branch, "id" | "name">[] }) {
  return (
    <div className="overflow-x-auto">
      <table aria-label="Which branches observe each holiday" className="w-full min-w-[560px] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-ac-border text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
            <th scope="col" className="px-4 py-2.5 text-left font-semibold">
              Holiday
            </th>
            {branches.map((b) => (
              <th key={b.id} scope="col" className="w-[110px] px-2 py-2.5 text-center font-semibold">
                {b.name}
              </th>
            ))}
            <th scope="col" className="w-[130px] px-4 py-2.5 text-right font-semibold">
              Coverage
            </th>
          </tr>
        </thead>
        <tbody>
          {holidays.map((h) => {
            const observed = (id: string) => h.common || h.branches.some((b) => b.id === id);
            const n = branches.filter((b) => observed(b.id)).length;
            return (
              <tr key={`${h.date}|${h.name}`} className="border-b border-ac-border last:border-b-0 hover:bg-ac-hover/50">
                <th scope="row" className="px-4 py-2.5 text-left font-medium text-ac-fg">
                  <span className="block">{h.name}</span>
                  <span className="block text-[12px] font-normal text-ac-muted num">
                    {shortDate.format(day(h.date))} · {TYPE_LABELS[h.type] ?? "Company"}
                    {h.tentative ? " · tentative" : h.optional ? " · optional" : ""}
                  </span>
                </th>
                {branches.map((b) => (
                  <td key={b.id} className="px-2 py-2.5 text-center">
                    {observed(b.id) ? <Check aria-hidden="true" className="inline size-4 text-ac-primary" /> : <Minus aria-hidden="true" className="inline size-4 text-ac-muted" />}
                    <span className="sr-only">{observed(b.id) ? "Observed" : "Not observed"}</span>
                  </td>
                ))}
                <td className="px-4 py-2.5 text-right">
                  <span className={cn("inline-flex h-[22px] items-center rounded-full px-2 text-[12px] font-semibold whitespace-nowrap", h.common ? "bg-ac-primary-soft text-ac-primary-soft-fg" : "bg-ac-surface-2 text-ac-fg-2")}>
                    {h.common ? "Common" : plural(n, "branch", "branches")}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** "Year at a glance" (L1200-1215): the twelve months with each holiday's day, toned as the legend says. */
export function YearGlance({
  scope,
  holidays,
  legend,
}: {
  scope: string;
  holidays: readonly { date: string; name: string; tone: "common" | "own" | "optional" }[];
  legend: readonly { tone: "common" | "own" | "optional"; label: string }[];
}) {
  // In dark mode c2 is a light blue (#7DA6E7), so its day number takes the dark c5 (5.7:1), not white.
  const tones = { common: "bg-ac-c2 text-ac-primary-fg dark:text-ac-c5", own: "bg-ac-c4 text-ac-c1", optional: "border border-dashed border-ac-muted text-ac-fg-2" };
  const swatch = { common: "bg-ac-c2", own: "bg-ac-c4", optional: "border border-dashed border-ac-muted" };
  return (
    <section aria-label="Year at a glance" className={cn(cardClass, "px-5 py-[18px]")}>
      <h2 className="text-[15px] font-semibold text-ac-fg">Year at a glance</h2>
      <p className="mt-1 mb-3.5 text-[12px] text-ac-muted">{scope}</p>
      <ul className="grid grid-cols-4 gap-2.5">
        {MONTHS.map((m, i) => (
          <li key={m} className="min-h-[58px] rounded-md border border-ac-border p-2">
            <span className="mb-1 block text-[11px] font-semibold text-ac-muted">{m}</span>
            <span className="flex flex-wrap gap-[3px]">
              {holidays
                .filter((h) => Number(h.date.slice(5, 7)) === i + 1)
                .map((h) => (
                  <span key={`${h.date}|${h.name}`} title={h.name} className={cn("min-w-5 rounded-[4px] px-[3px] text-center text-[10px] leading-[18px] font-semibold num", tones[h.tone])}>
                    {Number(h.date.slice(8, 10))}
                  </span>
                ))}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex flex-wrap gap-3 text-[11px] text-ac-muted">
        {legend.map((l) => (
          <span key={l.tone} className="inline-flex items-center gap-[5px]">
            <span aria-hidden="true" className={cn("size-2.5 rounded-[3px]", swatch[l.tone])} />
            {l.label}
          </span>
        ))}
      </p>
    </section>
  );
}

/**
 * "Holiday policy" (Holidays.dc.html L1216-1240; UX-B-032): what the product does with holidays,
 * every line a rule it enforces (never invented): the optional-holiday limit from the leave policy
 * (D-25 (2)), company-wide calendars observed by every branch, holidays not counted as leave or loss
 * of pay (leave.go; IMP-095), and tentative dates (D-25 (3)). The design's "Holiday on a weekend: no
 * substitute day off" is left out: no decision says so. `optional` is left out when the limit
 * could not be read; `chosen` is the viewer's own count; `editHref` links where the limit is set.
 */
export function HolidayPolicy({ optional, editHref }: { optional?: { limit: number; days: number; chosen?: number }; editHref?: string }) {
  const rows = [
    { icon: Globe, k: "Company-wide holidays", v: "Observed by every branch, new ones too", tone: "bg-ac-info-soft text-ac-info" },
    { icon: Wallet, k: "Leave and pay", v: "Not counted as leave or loss of pay", tone: "bg-ac-success-soft text-ac-success" },
    { icon: CalendarClock, k: "Tentative dates", v: "HR confirms or moves them; leave is counted again", tone: "bg-ac-surface-2 text-ac-fg-2" },
  ];
  const on = optional ? (optional.chosen ?? optional.limit) : 0;
  const bars = optional ? Math.max(optional.days, optional.limit) : 0;
  return (
    <section aria-labelledby="holiday-policy-h" className={cn(cardClass, "grid gap-3.5 px-5 py-[18px]")}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="holiday-policy-h" className="text-[15px] leading-5 font-semibold text-ac-fg">
            Holiday policy
          </h2>
          <p className="mt-px text-[12px] text-ac-muted">Applies to every branch</p>
        </div>
        {editHref && (
          <Link href={editHref} aria-label="Edit the optional-holiday limit in the leave policy" title="Edit in the leave policy" className="grid size-8 shrink-0 place-items-center rounded-[4px] text-ac-fg-2 hover:bg-ac-surface-2 focus-visible:outline-2 focus-visible:outline-ac-ring">
            <Pencil aria-hidden="true" className="size-3.5" />
          </Link>
        )}
      </div>
      {optional && (
        <div className="grid gap-2 rounded-md border border-ac-border bg-ac-surface-2 px-3 py-2.5">
          <p className="flex items-baseline justify-between gap-2.5">
            <span className="text-[12.5px] font-semibold text-ac-fg">Optional holidays</span>
            <span className="text-[12px] whitespace-nowrap text-ac-muted num">
              <strong className="text-[15px] font-bold text-ac-fg">{optional.chosen ?? optional.limit}</strong> / {optional.chosen === undefined ? optional.days : optional.limit}
              {optional.chosen !== undefined && " chosen"}
            </span>
          </p>
          {bars > 0 && (
            <span aria-hidden="true" className="flex gap-1">
              {Array.from({ length: bars }, (_, i) => (
                <span key={i} className={cn("h-1.5 flex-1 rounded-full", i < on ? "bg-ac-primary" : "bg-ac-border")} />
              ))}
            </span>
          )}
          <p className="text-[11.5px] text-ac-muted">
            {`Each employee can choose ${plural(optional.limit, "optional holiday")} a year, by a request approved like leave.`}
          </p>
        </div>
      )}
      <ul className="grid gap-2.5">
        {rows.map((r) => (
          <li key={r.k} className="flex items-center gap-2.5">
            <span aria-hidden="true" className={cn("grid size-7 shrink-0 place-items-center rounded-md", r.tone)}>
              <r.icon className="size-3.5" strokeWidth={1.9} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12px] text-ac-muted">{r.k}</span>
              <span className="block text-[13px] font-semibold text-ac-fg">{r.v}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The list card (L1128-1141): the filter row over one panel. */
export function ListCard({ toolbar, panelId, labelledBy, children }: { toolbar: ReactNode; panelId: string; labelledBy: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${panelId}-h`} className={cn(cardClass, "min-w-0 overflow-hidden")}>
      <h2 id={`${panelId}-h`} className="sr-only">
        Holidays
      </h2>
      <div className="flex flex-wrap items-center gap-2.5 border-b border-ac-border px-4 py-3">{toolbar}</div>
      <div role="tabpanel" id={panelId} aria-labelledby={labelledBy}>
        {children}
      </div>
    </section>
  );
}
