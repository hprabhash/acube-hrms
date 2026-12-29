"use client";
// The report library (UX-E-414, UX-E-415, UX-E-421; Reports.dc.html L1023-1096 `nav.slib`): a
// sticky card that lists the viewer's reports by module, each group with its tinted icon, count and
// a disclosure, each report with a one-line description, a search, expand or collapse all, and the
// viewer's saved reports as the first group (the design's favourites). The list is the reports the
// viewer may open; nothing here widens it.
import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Bookmark,
  Calendar,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardList,
  Clock,
  Headset,
  IndianRupee,
  Laptop,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Users,
  type LucideIcon,
} from "lucide-react";
import { IconTip } from "@/components/app/kit";
import { cn } from "@/lib/utils";

export type LibraryGroupId = "people" | "attendance" | "leave" | "timesheets" | "payroll" | "assets" | "helpdesk" | "access";

/** Each group's words, icon and tint (Reports.dc.html script L2244-2260). */
const GROUPS: Record<LibraryGroupId, { label: string; icon: LucideIcon; tint: string }> = {
  people: { label: "People", icon: Users, tint: "bg-ac-primary-soft text-ac-primary-soft-fg" },
  attendance: { label: "Attendance", icon: Clock, tint: "bg-ac-success-soft text-ac-success" },
  leave: { label: "Leave", icon: Calendar, tint: "bg-ac-warning-soft text-ac-warning" },
  timesheets: { label: "Timesheets", icon: ClipboardList, tint: "bg-ac-info-soft text-ac-info" },
  payroll: { label: "Payroll", icon: IndianRupee, tint: "bg-ac-primary-soft text-ac-primary-soft-fg" },
  assets: { label: "Assets", icon: Laptop, tint: "bg-ac-surface-2 text-ac-fg-2" },
  helpdesk: { label: "Help desk", icon: Headset, tint: "bg-ac-surface-2 text-ac-fg-2" },
  access: { label: "Access", icon: ShieldCheck, tint: "bg-ac-error-soft text-ac-error" },
};
const ORDER: LibraryGroupId[] = ["people", "attendance", "leave", "timesheets", "payroll", "assets", "helpdesk", "access"];

export type LibraryItem = { id: string; name: string; desc: string; group: LibraryGroupId };
export type LibraryLink = { id: string; name: string; desc: string; href: string };

const matches = (q: string, ...words: string[]) => words.some((w) => w.toLowerCase().includes(q));

export function ReportLibrary({
  items,
  current,
  onPick,
  saved = null,
  favourites = null,
  onStar,
  onRequest,
  sub,
}: {
  items: LibraryItem[];
  current: string;
  onPick: (id: string) => void;
  /** The viewer's saved reports, the first group; null leaves the group out. */
  saved?: LibraryLink[] | null;
  /** The viewer's starred reports (UX-E-415), newest first; null while unknown or unavailable, which
   * leaves the stars out. */
  favourites?: string[] | null;
  onStar?: (id: string, on: boolean) => void;
  /** "Missing a report? Request" (UX-E-414): the library's footer, left out without it. */
  onRequest?: () => void;
  /** The line under the title. */
  sub: string;
}) {
  const headId = useId();
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const q = query.trim().toLowerCase();
  const groups: { id: string; label: string; icon: LucideIcon; tint: string; rows: ReactNode[] }[] = [];
  const favs = (saved ?? []).filter((s) => !q || matches(q, s.name, s.desc));
  const starred = new Set(favourites ?? []);
  // A report's row: its name is the button (WCAG 2.5.3; with the description inside it, the browser
  // suite's check found the two differ), its hit area and focus ring the whole row, the description
  // describing it; the star (Reports.dc.html .slib-star) sits above the row's hit area.
  const row = (i: LibraryItem, group: string) => {
    const on = i.id === current;
    const nameId = `${headId}-${group}-${i.id}`;
    const fav = starred.has(i.id);
    return (
      <li
        key={i.id}
        data-on={on}
        className={cn(
          "group/it relative min-w-0 rounded-[8px] py-2 pl-3 transition-colors duration-(--duration-fast)",
          favourites && onStar ? "pr-9" : "pr-1.5",
          on ? "bg-ac-primary-soft before:absolute before:top-2 before:bottom-2 before:-left-[11px] before:w-0.5 before:rounded-[1px] before:bg-ac-primary" : "hover:bg-ac-surface-2",
        )}
      >
        <button
          type="button"
          id={nameId}
          aria-current={on ? "true" : undefined}
          aria-describedby={`${nameId}-d`}
          onClick={() => onPick(i.id)}
          className={cn(
            "block max-w-full truncate text-left text-[13px] text-ac-fg outline-none after:absolute after:inset-0 after:rounded-[8px] focus-visible:after:ring-[3px] focus-visible:after:ring-ac-ring/50",
            on ? "font-semibold" : "font-medium",
          )}
        >
          {i.name}
        </button>
        <span id={`${nameId}-d`} className="mt-px block text-[11.5px] leading-4 break-words text-ac-muted">
          {i.desc}
        </span>
        {favourites && onStar && (
          <IconTip tip={fav ? "Remove from favourites" : "Add to favourites"}>
            <button
              type="button"
              aria-pressed={fav}
              aria-label={fav ? `Remove ${i.name} from favourites` : `Add ${i.name} to favourites`}
              onClick={() => onStar(i.id, !fav)}
              className={cn(
                "ac-hit absolute top-1/2 right-1 z-[1] grid size-7 -translate-y-1/2 place-items-center rounded-[7px] outline-none transition-[opacity,color,transform] duration-(--duration-fast) hover:scale-110 hover:text-ac-star focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 motion-reduce:transition-none motion-reduce:hover:scale-100",
                fav ? "text-ac-star opacity-100" : "text-ac-muted opacity-0 group-hover/it:opacity-100 [@media(hover:none)]:opacity-100",
              )}
            >
              <Star aria-hidden="true" className="size-3.5" strokeWidth={1.8} fill={fav ? "currentColor" : "none"} />
            </button>
          </IconTip>
        )}
      </li>
    );
  };
  // The favourites head the library while nothing is searched (Reports.dc.html script L2255).
  const favItems = q ? [] : (favourites ?? []).map((id) => items.find((i) => i.id === id)).filter((i): i is LibraryItem => !!i);
  if (favItems.length > 0)
    groups.push({ id: "favourites", label: "Favourites", icon: Star, tint: "bg-ac-warning-soft text-ac-warning", rows: favItems.map((i) => row(i, "favourites")) });
  if (saved && saved.length > 0 && favs.length > 0)
    groups.push({
      id: "saved",
      label: "Saved reports",
      icon: Bookmark,
      tint: "bg-ac-warning-soft text-ac-warning",
      rows: favs.map((s) => (
        <li key={s.id} className="relative flex min-w-0 items-center rounded-[8px] transition-colors duration-(--duration-fast) hover:bg-ac-surface-2">
          <Link href={s.href} className="ac-hit flex min-w-0 flex-1 items-center gap-2.5 rounded-[8px] py-2 pr-1.5 pl-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            <Bookmark aria-hidden="true" className="size-3.5 shrink-0 text-ac-muted" strokeWidth={1.9} />
            <ItemText name={s.name} desc={s.desc} />
          </Link>
        </li>
      )),
    });
  for (const g of ORDER) {
    const list = items.filter((i) => i.group === g && (!q || matches(q, i.name, i.desc)));
    if (list.length === 0) continue;
    groups.push({
      id: g,
      ...GROUPS[g],
      rows: list.map((i) => row(i, g)),
    });
  }
  const allOpen = groups.every((g) => !closed.has(g.id));
  const count = items.length + (saved?.length ?? 0);
  return (
    <nav
      aria-labelledby={headId}
      className={cn(
        "flex min-w-0 flex-[1_1_264px] flex-col overflow-hidden rounded-[12px] border border-ac-border bg-ac-card shadow-(--ac-shadow) md:max-w-[300px]",
        "md:sticky md:top-[84px] md:max-h-[calc(100vh-108px)]",
      )}
    >
      <div className="flex items-center gap-2.5 border-b border-ac-border px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 id={headId} className="text-[15px] leading-5 font-semibold text-ac-fg">
            Report library
          </h2>
          <p className="mt-0.5 text-[12.5px] leading-[18px] text-ac-muted">{sub}</p>
        </div>
        <span className="h-5 rounded-[10px] border border-ac-border bg-ac-surface-2 px-2 text-[11px] leading-[18px] font-semibold text-ac-fg-2 tabular-nums">
          {count}
        </span>
        {groups.length > 1 && (
          <IconTip tip={allOpen ? "Collapse all groups" : "Expand all groups"}>
            <button
              type="button"
              aria-label={allOpen ? "Collapse all groups" : "Expand all groups"}
              onClick={() => setClosed(allOpen ? new Set(groups.map((g) => g.id)) : new Set())}
              className="ac-hit -mr-1.5 grid size-[30px] shrink-0 place-items-center rounded-[8px] border border-ac-border bg-ac-card text-ac-fg-2 outline-none transition-colors duration-(--duration-fast) hover:bg-ac-surface-2 hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
            >
              {allOpen ? <ChevronsDownUp aria-hidden="true" className="size-4" strokeWidth={1.9} /> : <ChevronsUpDown aria-hidden="true" className="size-4" strokeWidth={1.9} />}
            </button>
          </IconTip>
        )}
      </div>
      <div className="px-2.5 pt-2.5 pb-0.5">
        <label className="flex h-[34px] items-center gap-2 rounded-[9px] border border-ac-input bg-ac-card px-2.5 text-ac-muted focus-within:border-ac-ring focus-within:ring-[3px] focus-within:ring-ac-ring/30">
          <Search aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="sr-only">Search reports</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search reports"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ac-fg outline-none placeholder:text-ac-muted"
          />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pt-1.5 pb-2">
        {groups.length === 0 ? (
          <p role="status" className="px-2.5 py-6 text-center text-[12.5px] text-ac-muted">
            No report matches “{query.trim()}”.
          </p>
        ) : (
          groups.map((g) => {
            // A search shows every group open, so a match is never hidden.
            const open = !!q || !closed.has(g.id);
            const listId = `${headId}-g-${g.id}`;
            const Icon = g.icon;
            return (
              <section key={g.id} className="mt-0.5 first:mt-0">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={listId}
                  onClick={() =>
                    setClosed((c) => {
                      const n = new Set(c);
                      if (n.has(g.id)) n.delete(g.id);
                      else n.add(g.id);
                      return n;
                    })
                  }
                  className="ac-hit flex h-9 w-full items-center gap-[9px] rounded-[8px] px-2 text-[12.5px] font-semibold text-ac-fg outline-none transition-colors duration-(--duration-fast) hover:bg-ac-surface-2 focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                >
                  <span aria-hidden="true" className={cn("grid size-6 shrink-0 place-items-center rounded-[7px]", g.tint)}>
                    <Icon className="size-[13px]" strokeWidth={2} />
                  </span>
                  <span className="flex-1 text-left">{g.label}</span>
                  <span className="h-[18px] min-w-5 rounded-[9px] bg-ac-surface-2 px-1.5 text-center text-[11px] leading-[18px] font-semibold text-ac-muted tabular-nums">
                    {g.rows.length}
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className={cn("size-4 text-ac-muted transition-transform duration-(--duration-fast) motion-reduce:transition-none", open && "rotate-90")}
                  />
                </button>
                {open && (
                  <ul id={listId} aria-label={g.label} className="relative mt-0.5 mb-1.5 ml-[19px] min-w-0 border-l border-ac-border pl-2.5">
                    {g.rows}
                  </ul>
                )}
              </section>
            );
          })
        )}
      </div>
      {onRequest && (
        <div className="flex items-center gap-2.5 border-t border-ac-border bg-ac-card px-3.5 py-3">
          <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-ac-primary-soft text-ac-primary-soft-fg">
            <Plus className="size-3.5" strokeWidth={1.75} />
          </span>
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ac-fg">Missing a report?</span>
          <button
            type="button"
            onClick={onRequest}
            className="ac-hit h-7 shrink-0 rounded-[7px] border border-ac-border-strong bg-ac-card px-2.5 text-[12px] font-semibold text-ac-fg outline-none transition-colors duration-(--duration-fast) hover:bg-ac-surface-2 focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
          >
            Request
          </button>
        </div>
      )}
    </nav>
  );
}

function ItemText({ name, desc }: { name: string; desc: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-[13px] font-medium text-ac-fg">{name}</span>
      <span className="mt-px block text-[11.5px] leading-4 break-words text-ac-muted">{desc}</span>
    </span>
  );
}

export type PeriodPreset = "month" | "quarter" | "year";
const PRESETS: { id: PeriodPreset; label: string }[] = [
  { id: "month", label: "Month" },
  { id: "quarter", label: "Quarter" },
  { id: "year", label: "Year" },
];

/** UX-E-416: the calendar month, quarter or year to today, as the reports' own default (the year
 * from 1 January) counts; no other period rule is assumed. */
export function presetRange(preset: PeriodPreset, today: string): { from: string; to: string } {
  const y = today.slice(0, 4);
  const m = Number(today.slice(5, 7));
  if (preset === "month") return { from: `${today.slice(0, 8)}01`, to: today };
  if (preset === "quarter") return { from: `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}-01`, to: today };
  return { from: `${y}-01-01`, to: today };
}

/** Which preset a period is, or null for custom dates. */
export function presetOf(from: string, to: string, today: string): PeriodPreset | null {
  return PRESETS.find((p) => {
    const r = presetRange(p.id, today);
    return r.from === from && r.to === to;
  })?.id ?? null;
}

/** The segmented Month / Quarter / Year control of the report card's header (Reports.dc.html
 * L1100-1102); custom dates stay in the filters. */
export function PeriodControl({ from, to, today, onPick }: { from: string; to: string; today: string; onPick: (r: { from: string; to: string }) => void }) {
  const on = presetOf(from, to, today);
  return (
    <div role="radiogroup" aria-label="Period" className="flex gap-0.5 rounded-[7px] border border-ac-border bg-ac-surface-2 p-0.5">
      {PRESETS.map((p) => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={on === p.id}
          tabIndex={on === p.id || (on === null && p.id === "month") ? 0 : -1}
          onKeyDown={(e) => {
            const at = PRESETS.findIndex((x) => x.id === p.id);
            const to2 = e.key === "ArrowRight" || e.key === "ArrowDown" ? (at + 1) % 3 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (at + 2) % 3 : -1;
            if (to2 < 0) return;
            e.preventDefault();
            onPick(presetRange(PRESETS[to2]!.id, today));
            (e.currentTarget.parentElement?.children[to2] as HTMLElement | undefined)?.focus();
          }}
          onClick={() => onPick(presetRange(p.id, today))}
          className={cn(
            "ac-hit h-7 rounded-[5px] px-2.5 text-[12px] font-medium outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
            on === p.id ? "bg-ac-card text-ac-fg shadow-xs" : "text-ac-fg-2 hover:text-ac-fg",
          )}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
