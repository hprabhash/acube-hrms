"use client";
// Pieces shared by the requester's help desk and a handler's queue (HELP-001; IMP-118;
// Tickets.dc.html): the header card with its KPI strip (`.ig-hcard.hk-head` L1047-1059, `.hk-*`
// L652-660), the status and priority badges (STT and PRT L2288, badge L1343, `.tstat` L662-665),
// the category tile (CI L2309), the person cell (L1341), the SLA meter (L1349, `.tmeter` L528),
// and the tickets table in the kit's table pattern (L1074-1371): search, Filter with chips, the
// status segment, Sort and Group (UX-E-200), and "Showing n of N" with page buttons (UX-E-201).
// The Table / Card view toggle (.tview L1097-1099) draws the same tickets as cards (.tcards L1182,
// .tcard L1258): the ticket, then its other columns as labelled lines, then Open. The choice is kept
// in this browser, per table, as the design keeps it.
import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChartColumn, ChevronLeft, ChevronRight, CircleCheck, IndianRupee, Laptop, Layers, LayoutGrid, Search, Table as TableIcon, TriangleAlert, User, Warehouse, X } from "lucide-react";
import { buttonClass, IconTip, inputClass } from "@/components/app/kit";
import { FilterMenu, type FilterField as FilterMenuField, type FilterValue } from "@/components/app/filter-menu";
import { RadioGroup } from "@/components/app/radio-group";
import { avatarColour, initials } from "@/components/shell/account-menu";
import { cn } from "@/lib/utils";
import type { Category, Priority, Status, Ticket } from "./helpdesk-client";
import {
  applyFilters,
  CATEGORIES,
  CATEGORY_TONE,
  CATEGORY_WORDS,
  FILTER_WORDS,
  filterValueWords,
  inSegment,
  matches,
  PRIORITIES,
  PRIORITY,
  SEGMENTS,
  slaCell,
  STATUSES,
  statusWords,
  updatedWords,
  type Filter,
  type FilterField,
  type Segment,
  type Tone,
  type Viewer,
} from "./helpdesk-logic";

export const SOFT: Record<Tone, string> = {
  error: "bg-ac-error-soft text-ac-error",
  warning: "bg-ac-warning-soft text-ac-warning",
  info: "bg-ac-info-soft text-ac-info",
  success: "bg-ac-success-soft text-ac-success",
  neutral: "bg-ac-surface-2 text-ac-fg-2",
  primary: "bg-ac-primary-soft text-ac-primary-soft-fg",
};
const TEXT: Record<Tone, string> = {
  error: "text-ac-error",
  warning: "text-ac-warning",
  info: "text-ac-info",
  success: "text-ac-success",
  neutral: "text-ac-muted",
  primary: "text-ac-link",
};

// ---- Badges ----

/** The status pill (`.tstat-b` L663): 22px, round, 12px/600 with a 6px dot. */
export function StatusPill({ status, viewer }: { status: Status; viewer: Viewer }) {
  const [label, tone] = statusWords(status, viewer);
  return (
    <span className={cn("inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-2 text-[12px] font-semibold whitespace-nowrap", SOFT[tone])}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

/** The priority badge (L1343): 22px, 4px radius, 12px/600 with a 6px dot. */
export function PriorityBadge({ priority }: { priority: Priority }) {
  const [label, tone] = PRIORITY[priority];
  return (
    <span className={cn("inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded px-2 text-[12px] font-semibold whitespace-nowrap", SOFT[tone])}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

// The category icons (CI L2309; UX-E-206): IT is the laptop; Facilities' building with a peaked
// roof has no lucide twin, so the nearest, Warehouse, stands in (recorded).
const CATEGORY_ICON = { it: Laptop, hr: User, payroll: IndianRupee, facilities: Warehouse, reports: ChartColumn } as const;

/** The category tile (`.tent-lead` L525, CI L2309): 34px, 9px radius, in the category's tone. */
export function CategoryTile({ category }: { category: Category }) {
  const Icon = CATEGORY_ICON[category];
  return (
    <span aria-hidden="true" className={cn("grid size-[34px] shrink-0 place-items-center rounded-[9px]", SOFT[CATEGORY_TONE[category]])}>
      <Icon className="size-4" strokeWidth={1.9} />
    </span>
  );
}

export function Avatar({ name, size = 30 }: { name: string; size?: 30 | 36 }) {
  return (
    <span
      aria-hidden="true"
      className={cn("grid shrink-0 place-items-center rounded-full font-semibold text-white", size === 30 ? "size-[30px] text-[11px]" : "size-9 text-[12px]")}
      style={{ background: avatarColour(name) }}
    >
      {initials(name)}
    </span>
  );
}

/** A person with a line under the name (C.person L2010, L1341). The design links the name to a
 * profile; the API gives no employee ID a reader may open, so it is plain text (recorded). */
function PersonCell({ name, sub }: { name: string; sub: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar name={name} />
      <span className="grid min-w-0">
        <span className="truncate font-medium text-ac-fg">{name}</span>
        <span className="truncate text-[12px] text-ac-muted">{sub}</span>
      </span>
    </span>
  );
}

// ---- The header card and its KPIs (L1047-1059, hk() L2030) ----

export function HeaderCard({ title, description, action, kpis }: { title: string; description: string; action?: ReactNode; kpis?: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[14px] border border-ac-border bg-ac-card shadow-xs">
      <div className="flex flex-wrap items-end gap-4 px-5 py-[18px]">
        <div className="grid min-w-0 flex-[1_1_360px] gap-1">
          <h1 className="text-[24px] leading-8 font-semibold tracking-[-.01em] break-words text-ac-fg">{title}</h1>
          <p className="text-[13px] text-ac-muted">{description}</p>
        </div>
        {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
      </div>
      {kpis}
    </div>
  );
}

/** The KPI strip (`.hk-stats` L652): cells of at least 180px, reflowing. */
export function KpiStrip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] overflow-hidden border-t border-ac-border">
      {children}
    </section>
  );
}

/** One KPI (`.hk-stat` L655-660): a 34px icon chip in the tone, the label, the figure and a line
 * under it, coloured when the design colours it. */
export function HkKpi({ icon: Icon, tone, label, value, sub, subTone }: { icon: typeof User; tone: Tone; label: string; value: ReactNode; sub: string; subTone?: Tone }) {
  return (
    <div className="-mt-px -ml-px flex items-start gap-3 border-t border-l border-ac-border px-5 py-3.5">
      <span aria-hidden="true" className={cn("grid size-[34px] shrink-0 place-items-center rounded-[10px]", SOFT[tone])}>
        <Icon className="size-[17px]" strokeWidth={1.9} />
      </span>
      <div className="grid min-w-0">
        <p className="text-[12px] text-ac-muted">{label}</p>
        <p className="text-[19px] leading-[1.3] font-bold tracking-[-.01em] text-ac-fg tabular-nums">{value}</p>
        <p className={cn("truncate text-[11.5px]", subTone ? TEXT[subTone] : "text-ac-muted")}>{sub}</p>
      </div>
    </div>
  );
}

// ---- The SLA meter (L1349) ----

const METER: Record<ReturnType<typeof slaCell>["tone"], [string, string]> = {
  default: ["text-ac-fg", "bg-ac-c2"],
  warning: ["text-ac-warning", "bg-ac-warning"],
  error: ["text-ac-error", "bg-ac-error"],
  success: ["text-ac-success", "bg-ac-success"],
};

export function SlaMeter({ ticket }: { ticket: Ticket }) {
  const c = slaCell(ticket);
  const [text, fill] = METER[c.tone];
  return (
    <span className="block min-w-0">
      <span className="flex items-baseline justify-between gap-2">
        <span className={cn("text-[13px] font-semibold tabular-nums", text)}>{c.label}</span>
        <span className="text-[11.5px] whitespace-nowrap text-ac-muted tabular-nums">{c.sub}</span>
      </span>
      <span aria-hidden="true" className="mt-1.5 block h-[5px] overflow-hidden rounded-[3px] bg-ac-surface-2">
        <span className={cn("block h-full rounded-[3px] transition-[width] duration-(--duration-slow) ease-(--ease-out)", fill)} style={{ width: `${c.percent}%` }} />
      </span>
    </span>
  );
}

// ---- The tickets table ----

const OPTIONS: Record<FilterField, readonly string[]> = { category: CATEGORIES, priority: PRIORITIES, status: STATUSES };
// The filter fields' icons (L2314; UX-E-202): layers, alert and circle-check.
const FIELD_ICON: Record<FilterField, typeof Layers> = { category: Layers, priority: TriangleAlert, status: CircleCheck };
const th = "px-3 py-2 font-semibold";

// Sort and Group (.tblbar L1083, L1086; UX-E-200), over the tickets already loaded.
type SortBy = "default" | "priority" | "newest" | "oldest";
type GroupBy = "none" | FilterField;
const SORTS: [SortBy, string][] = [
  ["default", "Recently updated"],
  ["priority", "Priority"],
  ["newest", "Newest first"],
  ["oldest", "Oldest first"],
];
const GROUPS: [GroupBy, string][] = [
  ["none", "No grouping"],
  ["status", "Status"],
  ["category", "Team"],
  ["priority", "Priority"],
];
const RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
function sorted(rows: readonly Ticket[], by: SortBy): Ticket[] {
  const list = [...rows];
  if (by === "priority") list.sort((a, b) => RANK[a.priority] - RANK[b.priority]);
  if (by === "newest") list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  if (by === "oldest") list.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  return list;
}
/** The page size of the tickets table (.tfoot L1364-1369). */
export const PAGE_SIZE = 25;

// The view a table was last left in (the design's store("acube.view." + key)), read without an effect.
type View = "table" | "cards";
const viewListeners = new Set<() => void>();
function watchView(onChange: () => void) {
  viewListeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    viewListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}
function readView(key: string): View {
  try {
    return window.localStorage.getItem(key) === "cards" ? "cards" : "table";
  } catch {
    return "table";
  }
}
function writeView(key: string, view: View) {
  try {
    window.localStorage.setItem(key, view);
  } catch {
    // Storage is off: the choice lasts for this visit only, through the listeners below.
  }
  viewListeners.forEach((l) => l());
}

/** One labelled line of a ticket's card (.tckv). */
function CardLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-2">
      <dt className="text-[12px] text-ac-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

export function TicketTable({
  viewer,
  title,
  rows,
  timeZone,
  empty,
  onOpen,
}: {
  viewer: Viewer;
  /** The table's heading and accessible name: "My tickets" or "Ticket queue" (L2312). */
  title: string;
  rows: readonly Ticket[];
  timeZone: string;
  /** Shown when there are no tickets at all. */
  empty: ReactNode;
  onOpen: (t: Ticket, shown: readonly Ticket[]) => void;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [seg, setSeg] = useState<Segment>("open");
  const [filters, setFilters] = useState<Filter[]>([]);
  const handler = viewer === "handler";
  const [sortBy, setSortBy] = useState<SortBy>("default");
  const [groupBy, setGroupBy] = useState<GroupBy>("none");
  const [page, setPage] = useState(0);
  const viewKey = `acube.view.tickets.${viewer}`;
  const view = useSyncExternalStore(
    watchView,
    () => readView(viewKey),
    (): View => "table",
  );
  const shown = useMemo(
    () => sorted(applyFilters(rows, filters).filter((t) => inSegment(t.status, seg) && matches(t, q)), sortBy),
    [rows, filters, seg, q, sortBy],
  );
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const pageRows = shown.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE);
  // Groups keep the sort inside them, in the field's own order.
  const grouped: [string, Ticket[]][] =
    groupBy === "none"
      ? [["", pageRows]]
      : (OPTIONS[groupBy] as readonly string[])
          .map((v): [string, Ticket[]] => [v, pageRows.filter((t) => t[groupBy] === v)])
          .filter(([, list]) => list.length > 0);
  const cols = handler ? 7 : 5;
  const count = (s: Segment) => rows.filter((t) => inSegment(t.status, s)).length;

  const setFilter = (field: FilterField, values: string[]) => {
    setPage(0);
    setFilters((fs) => {
      const at = fs.findIndex((f) => f.field === field);
      if (values.length === 0) return fs.filter((f) => f.field !== field);
      if (at < 0) return [...fs, { field, values, not: false }];
      return fs.map((f, i) => (i === at ? { ...f, values } : f));
    });
  };
  // The kit's Filter popover (Main.dc.html .ac-filter; L1080, L2314): each field with its icon, its
  // values with their counts, several values a field.
  const filterFields: FilterMenuField[] = (Object.keys(OPTIONS) as FilterField[]).map((field) => ({
    id: field,
    label: FILTER_WORDS[field],
    icon: FIELD_ICON[field],
    options: OPTIONS[field].map((v) => ({ value: v, label: filterValueWords(field, v, viewer), count: rows.filter((t) => t[field] === v).length })),
  }));
  const filterValue: FilterValue = Object.fromEntries(filters.map((f) => [f.field, f.values]));
  const pickFilters = (v: FilterValue) => {
    setPage(0);
    setFilters((fs) => {
      const kept = fs.filter((f) => v[f.field]?.length).map((f) => ({ ...f, values: v[f.field]! }));
      const added = (Object.keys(v) as FilterField[]).filter((k) => v[k]?.length && !fs.some((f) => f.field === k)).map((k) => ({ field: k, values: v[k]!, not: false }));
      return [...kept, ...added];
    });
  };
  const flip = (field: FilterField) => setFilters((fs) => fs.map((f) => (f.field === field ? { ...f, not: !f.not } : f)));

  return (
    <section aria-labelledby={`${id}-h`} className="min-w-0 overflow-hidden rounded-[10px] border border-ac-border bg-ac-card shadow-xs">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        {/* The design names the table by aria-label only (L1074; UX-E-211): the heading stays for
            screen readers, which the candidate's heading outline asks for. */}
        <h2 id={`${id}-h`} className="sr-only">
          {title}
        </h2>
        <span className="relative max-[720px]:w-full">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ac-muted" />
          <input
            type="search"
            aria-label="Search tickets"
            placeholder="Search tickets"
            value={q}
            onChange={(e) => (setQ(e.target.value), setPage(0))}
            className={cn(inputClass, "h-8 w-[250px] max-w-full pl-8 text-[13px] max-[720px]:w-full")}
          />
        </span>
        <FilterMenu fields={filterFields} value={filterValue} onChange={pickFilters} />
        <select aria-label="Sort" value={sortBy} onChange={(e) => (setSortBy(e.target.value as SortBy), setPage(0))} className={cn(inputClass, "h-8 w-auto border-transparent bg-transparent text-[13px] text-ac-fg-2 hover:bg-ac-hover")}>
          {SORTS.map(([v, words]) => (
            <option key={v} value={v}>
              {`Sort: ${words}`}
            </option>
          ))}
        </select>
        <select aria-label="Group" value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className={cn(inputClass, "h-8 w-auto border-transparent bg-transparent text-[13px] text-ac-fg-2 hover:bg-ac-hover")}>
          {GROUPS.map(([v, words]) => (
            <option key={v} value={v}>
              {v === "none" ? words : `Group: ${words}`}
            </option>
          ))}
        </select>
        <div className="ml-auto flex flex-wrap items-center gap-2 max-[720px]:ml-0">
        <RadioGroup aria-label="Status" className="flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5">
          {SEGMENTS.map(([s, words]) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={seg === s}
              onClick={() => (setSeg(s), setPage(0))}
              className={cn(
                "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                seg === s && "bg-ac-card font-semibold text-ac-fg shadow-xs",
              )}
            >
              {words}
              <span className="text-[11px] text-ac-muted tabular-nums">{count(s)}</span>
            </button>
          ))}
        </RadioGroup>
        {/* The view toggle (.tview L1097-1099; UX-E-200): two pressed buttons, each with its tooltip. */}
        <div role="group" aria-label="View" className="flex gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5">
          {(
            [
              ["table", "Table view", TableIcon],
              ["cards", "Card view", LayoutGrid],
            ] as const
          ).map(([v, words, Icon]) => (
            <IconTip key={v} tip={words}>
              <button
                type="button"
                aria-label={words}
                aria-pressed={view === v}
                onClick={() => writeView(viewKey, v)}
                className={cn(
                  "grid h-[26px] w-[30px] place-items-center rounded-[7px] text-ac-muted outline-none ac-hit transition-colors duration-(--duration-fast) hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  view === v && "bg-ac-card text-ac-fg shadow-(--ac-shadow)",
                )}
              >
                <Icon aria-hidden="true" className="size-[15px]" />
              </button>
            </IconTip>
          ))}
        </div>
        </div>
      </div>
      {filters.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
          {filters.map((f) => {
            const label = FILTER_WORDS[f.field];
            const value = f.values.map((v) => filterValueWords(f.field, v, viewer)).join(" or ");
            const op = f.not ? "is not" : "is";
            return (
              <span key={f.field} role="group" aria-label={`Filter: ${label} ${op} ${value}`} className="inline-flex h-[30px] items-center overflow-hidden rounded-lg border border-ac-border bg-ac-card text-[12px]">
                {(() => {
                  const Icon = FIELD_ICON[f.field];
                  return <Icon aria-hidden="true" className="ml-2.5 size-3.5 text-ac-muted" />;
                })()}
                <span className="pr-1 pl-1.5 text-ac-muted">{label}</span>
                <button
                  type="button"
                  aria-label={`Operator ${op}. Switch to ${f.not ? "is" : "is not"}`}
                  onClick={() => flip(f.field)}
                  className="h-full px-1 text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
                >
                  {op}
                </button>
                <span className="px-1 font-semibold text-ac-fg">{value}</span>
                <button
                  type="button"
                  aria-label={`Remove ${label} filter`}
                  onClick={() => setFilter(f.field, [])}
                  className="grid h-full place-items-center px-2 text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </span>
            );
          })}
          <button type="button" onClick={() => setFilters([])} className="h-[30px] rounded-[7px] px-2 text-[12px] font-medium text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            Clear all
          </button>
        </div>
      )}
      {rows.length === 0 ? (
        <div className="border-t border-ac-border px-4 py-10 text-center">{empty}</div>
      ) : shown.length === 0 ? (
        <div className="border-t border-ac-border px-4 py-10 text-center">
          <p className="text-[13px] font-semibold text-ac-fg">Nothing matches</p>
          <p className="mt-0.5 text-[12px] text-ac-muted">Try a different filter or search.</p>
        </div>
      ) : view === "cards" ? (
        // The cards (.tcards L1182, .tcard L1258): the ticket, its other columns as labelled lines, Open.
        <div className="grid gap-4 border-t border-ac-border bg-linear-to-b from-ac-surface-2 to-transparent to-[240px] p-4">
          {grouped.map(([g, list]) => {
            const groupWords = groupBy === "none" ? "" : filterValueWords(groupBy, g, viewer);
            return (
              <div key={g || "all"} className="grid gap-2.5">
                {groupBy !== "none" && (
                  <h3 className="text-[12px] font-semibold text-ac-fg-2">
                    {groupWords} <span className="font-normal text-ac-muted tabular-nums">{list.length}</span>
                  </h3>
                )}
                <ul aria-label={groupWords ? `${title}, cards: ${groupWords}` : `${title}, cards`} className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">
                  {list.map((t) => (
                    <li key={t.id} className="min-w-0">
                      <article
                        aria-label={t.number}
                        className="flex h-full min-w-0 flex-col gap-3 rounded-xl border border-ac-border bg-ac-card p-3.5 text-[13px] shadow-(--ac-shadow) transition-[translate,border-color,box-shadow] duration-(--duration-popover) ease-(--ease-out) hover:border-ac-border-strong motion-safe:hover:-translate-y-0.5"
                      >
                        <span className="flex min-w-0 items-start gap-[11px]">
                          <CategoryTile category={t.category} />
                          <span className="grid min-w-0">
                            <span className="line-clamp-2 font-semibold break-words text-ac-fg">{t.subject}</span>
                            <span className="truncate text-[12px] text-ac-muted">{`${t.number} · ${CATEGORY_WORDS[t.category]}`}</span>
                          </span>
                        </span>
                        <dl className="grid gap-2 border-t border-ac-border pt-3">
                          {handler && (
                            <CardLine label="Requested by">
                              <span className="block truncate text-ac-fg">{t.requester.name}</span>
                            </CardLine>
                          )}
                          <CardLine label="Priority">
                            <PriorityBadge priority={t.priority} />
                          </CardLine>
                          {handler && (
                            <CardLine label="SLA">
                              <SlaMeter ticket={t} />
                            </CardLine>
                          )}
                          <CardLine label={handler ? "Assignee" : "Assigned to"}>
                            <span className={cn("block truncate", t.assignee ? "text-ac-fg" : "text-ac-muted")}>{t.assignee?.name ?? "Unassigned"}</span>
                          </CardLine>
                          <CardLine label="Status">
                            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                              <StatusPill status={t.status} viewer={viewer} />
                              <span className="truncate text-[11.5px] text-ac-muted">{`Updated ${updatedWords(t.updatedAt, timeZone)}`}</span>
                            </span>
                          </CardLine>
                        </dl>
                        <div className="mt-auto flex justify-end">
                          <button type="button" aria-label={`Open ${t.number}`} className={cn(buttonClass, "h-7 border-ac-border-strong px-2.5 text-[12px] font-semibold")} onClick={() => onOpen(t, shown)}>
                            Open
                          </button>
                        </div>
                      </article>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table aria-labelledby={`${id}-h`} className={cn("w-full table-fixed border-collapse text-left text-[13px]", handler ? "min-w-[1000px]" : "min-w-[800px]")}>
            <thead>
              <tr className="border-y border-ac-border bg-ac-surface-2 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                <th scope="col" className={cn(th, "pl-4", handler ? "w-[30%]" : "w-[40%]")}>
                  Ticket
                </th>
                {handler && (
                  <th scope="col" className={cn(th, "w-[17%]")}>
                    Requested by
                  </th>
                )}
                <th scope="col" className={cn(th, handler ? "w-[92px]" : "w-[100px]")}>
                  Priority
                </th>
                {handler && (
                  <th scope="col" className={cn(th, "w-[15%]")}>
                    SLA
                  </th>
                )}
                <th scope="col" className={cn(th, handler ? "w-[16%]" : "w-[24%]")}>
                  {handler ? "Assignee" : "Assigned to"}
                </th>
                <th scope="col" className={th}>
                  Status
                </th>
                <th scope="col" className={cn(th, "w-[80px] pr-4 text-right")}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            {grouped.map(([g, list]) => (
            <tbody key={g || "all"}>
              {groupBy !== "none" && (
                <tr className="border-b border-ac-border bg-ac-surface-2/60">
                  <th scope="rowgroup" colSpan={cols} className="py-1.5 pl-4 text-left text-[12px] font-semibold text-ac-fg-2">
                    {filterValueWords(groupBy, g, viewer)}{" "}
                    <span className="font-normal text-ac-muted tabular-nums">{list.length}</span>
                  </th>
                </tr>
              )}
              {list.map((t) => (
                <tr key={t.id} className="border-b border-ac-border last:border-b-0 hover:bg-ac-hover">
                  <td className="py-2.5 pr-3 pl-4">
                    <span className="flex min-w-0 items-center gap-[11px]">
                      <CategoryTile category={t.category} />
                      <span className="grid min-w-0">
                        <span className="line-clamp-2 font-semibold break-words text-ac-fg">{t.subject}</span>
                        <span className="truncate text-[12px] text-ac-muted">{`${t.number} · ${CATEGORY_WORDS[t.category]}`}</span>
                      </span>
                    </span>
                  </td>
                  {handler && (
                    <td className="px-3 py-2.5">
                      <PersonCell name={t.requester.name} sub={t.branch?.name || "No branch"} />
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    <PriorityBadge priority={t.priority} />
                  </td>
                  {handler && (
                    <td className="px-3 py-2.5">
                      <SlaMeter ticket={t} />
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    {t.assignee ? (
                      <PersonCell name={t.assignee.name} sub={handler ? "Assignee" : `${CATEGORY_WORDS[t.category]} team`} />
                    ) : (
                      <span className="grid">
                        <span className="text-ac-muted">Unassigned</span>
                        <span className={cn("text-[12px]", handler ? "text-ac-warning" : "text-ac-muted")}>{handler ? "Pick it up" : "Waiting for the team"}</span>
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="flex min-w-0 flex-col items-start gap-[3px]">
                      <StatusPill status={t.status} viewer={viewer} />
                      <span className="max-w-full truncate text-[11.5px] text-ac-muted">{`Updated ${updatedWords(t.updatedAt, timeZone)}`}</span>
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 pl-3 text-right">
                    <button type="button" aria-label={`Open ${t.number}`} className={cn(buttonClass, "h-7 border-ac-border-strong px-2.5 text-[12px] font-semibold")} onClick={() => onOpen(t, shown)}>
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            ))}
          </table>
        </div>
      )}
      {rows.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-t border-ac-border px-4 py-2">
          <p className="text-[12px] text-ac-muted">{`Showing ${pageRows.length} of ${rows.length}`}</p>
          {pages > 1 && (
            <div className="flex items-center gap-1">
              <IconTip tip="Previous page">
                <button type="button" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)} className={cn(buttonClass, "h-7 w-7 px-0")}>
                  <ChevronLeft aria-hidden="true" className="size-3.5" />
                </button>
              </IconTip>
              <span className="px-1 text-[12px] text-ac-muted tabular-nums">{`${at + 1} / ${pages}`}</span>
              <IconTip tip="Next page">
                <button type="button" aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)} className={cn(buttonClass, "h-7 w-7 px-0")}>
                  <ChevronRight aria-hidden="true" className="size-3.5" />
                </button>
              </IconTip>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** A neighbour in the list a ticket was opened from, for the sheet's Previous and Next cards. */
export type Neighbour = { number: string; subject: string };

/** The open ticket: its ID and the list it was opened from, so previous and next follow that list. */
export function useOpened() {
  const [opened, setOpened] = useState<{ list: Neighbour[]; ids: string[]; index: number } | null>(null);
  return {
    id: opened ? (opened.ids[opened.index] ?? null) : null,
    position: opened
      ? { index: opened.index, total: opened.ids.length, prev: opened.list[opened.index - 1], next: opened.list[opened.index + 1] }
      : { index: 0, total: 0 },
    open: (t: Ticket, list: readonly Ticket[]) => {
      const ids = list.map((x) => x.id);
      setOpened({ ids, list: list.map((x) => ({ number: x.number, subject: x.subject })), index: Math.max(0, ids.indexOf(t.id)) });
    },
    move: (by: -1 | 1) => setOpened((o) => (o ? { ...o, index: Math.min(o.ids.length - 1, Math.max(0, o.index + by)) } : o)),
    goTo: (id: string) => setOpened((o) => (o && o.ids.includes(id) ? { ...o, index: o.ids.indexOf(id) } : o)),
    close: () => setOpened(null),
  };
}
