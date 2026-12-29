"use client";
// Pieces of Exits & settlement (Exits.dc.html): the status chip, the clearance bar (C.bar L2069),
// the person cell (C.person L2066), and the Exits table in the kit's table pattern (L1128-1425):
// search ("Search people"), Filter with chips, the status segment, the table/card toggle
// remembered per table (key `acube.view.x`), the card view (L1311-1373) and "Showing n of N".
// Additions and deviations (recorded in IMP-126 as built): the API's list has no fit-to-rehire or
// settlement status, so the Rehire and F&F columns and filters give way to a Status column and
// filter; Sort, Group and paging are not drawn, as in the help desk's tables; the person's name is
// plain text because clearers and managers may not open employee records.
import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  ChevronLeft,
  Flag,
  Layers,
  LayoutGrid,
  ListFilter,
  Search,
  TableProperties,
  X,
  type LucideIcon,
} from "lucide-react";
import { buttonClass, inputClass, IconTip } from "@/components/app/kit";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RadioGroup } from "@/components/app/radio-group";
import { cn } from "@/lib/utils";
import { Avatar, SOFT } from "@/features/helpdesk/helpdesk-parts";
import type { ExitStatus, ExitSummary } from "./exits-client";
import {
  applyFilters,
  clearanceCell,
  dayWords,
  FILTER_WORDS,
  filterValueWords,
  inSegment,
  lastDay,
  matches,
  noticeCell,
  roleLine,
  SEGMENTS,
  STATUSES,
  statusWords,
  TYPE_WORDS,
  TYPES,
  type Filter,
  type FilterField,
  type Segment,
  type Tone,
} from "./exits-logic";

const badge =
  "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded px-2 text-[12px] font-semibold whitespace-nowrap";

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={cn(badge, SOFT[tone])}>{children}</span>;
}

/** The exit's status as a round chip with a dot (the sheet's status, L1500). */
export function StatusChip({ status }: { status: ExitStatus }) {
  const [label, tone] = statusWords(status);
  return (
    <span
      className={cn(
        "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-2 text-[12px] font-semibold whitespace-nowrap",
        SOFT[tone],
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

export function ClearanceBar({ x }: { x: ExitSummary }) {
  const c = clearanceCell(x);
  return (
    <span className="grid min-w-0 gap-1.5">
      <span className="text-[12.5px] text-ac-fg tabular-nums">{c.label}</span>
      <span
        aria-hidden="true"
        className="block h-1.5 overflow-hidden rounded-[3px] bg-ac-surface-2"
      >
        <span
          className={cn(
            "transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full rounded-[3px]",
            c.warn ? "bg-ac-warning" : "bg-ac-c2",
          )}
          style={{ width: `${c.percent}%` }}
        />
      </span>
    </span>
  );
}

export function PersonCell({ x }: { x: ExitSummary }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar name={x.employee.displayName} />
      <span className="grid min-w-0">
        <span className="line-clamp-2 font-medium break-words text-ac-fg">
          {x.employee.displayName}
        </span>
        <span className="text-[12px] break-words text-ac-muted">
          {roleLine(x) || "No branch or designation"}
        </span>
      </span>
    </span>
  );
}

/** The Last working day cell: the final one once HR confirms it, else the one asked for. */
function LwdCell({ x }: { x: ExitSummary }) {
  const sub = !x.finalLastWorkingDay
    ? "Requested"
    : `${x.separationType === "resignation" ? "Resigned" : "Recorded"} ${dayWords(x.submittedOn)}`;
  return (
    <span className="grid">
      <span className="text-ac-fg tabular-nums">{dayWords(lastDay(x))}</span>
      <span className="text-[12px] text-ac-muted">{sub}</span>
    </span>
  );
}

function NoticeCell({ x }: { x: ExitSummary }) {
  const n = noticeCell(x);
  return (
    <span
      className={cn("break-words", n.warn ? "text-ac-warning" : "text-ac-fg")}
    >
      {n.text}
    </span>
  );
}

const OPTIONS: Record<FilterField, readonly string[]> = {
  separationType: TYPES,
  status: STATUSES,
};
// The filter menu's field icons (Exits L2354: Type is `layers`). The design's other fields (fit to
// rehire, F&F status) are not in the API's list; Status takes `flag`, from the design's icon set
// (recorded).
const FIELD_ICON: Record<FilterField, LucideIcon> = {
  separationType: Layers,
  status: Flag,
};
const menuItem =
  "flex h-[34px] cursor-pointer items-center gap-2.5 rounded-xs px-2 text-[13px] text-ac-fg outline-none select-none focus:bg-ac-hover data-[highlighted]:bg-ac-hover";
const th = "px-3 py-2 font-semibold";
const VIEW_KEY = "acube.view.x";
type View = "table" | "cards";

/** The view remembered for this table; the table where nothing is, or storage is blocked. */
function rememberedView(): View {
  try {
    return window.localStorage.getItem(VIEW_KEY) === "cards" ? "cards" : "table";
  } catch {
    return "table";
  }
}
// What is remembered changes only through the switch below, which re-renders by itself.
const noChange = () => () => {};

function useView(): [View, (v: View) => void] {
  // The table on the server and while hydrating, then what is remembered.
  const remembered = useSyncExternalStore(noChange, rememberedView, () => "table" as View);
  // A choice made here wins, so the switch works even where it cannot be remembered.
  const [chosen, setChosen] = useState<View | null>(null);
  return [
    chosen ?? remembered,
    (v: View) => {
      setChosen(v);
      try {
        window.localStorage.setItem(VIEW_KEY, v);
      } catch {
        // Not remembered, but still switched.
      }
    },
  ];
}

function FieldIcon({ field }: { field: FilterField }) {
  const Icon = FIELD_ICON[field];
  return <Icon aria-hidden="true" className="size-3.5" strokeWidth={1.9} />;
}

export function ExitTable({
  rows,
  empty,
  onOpen,
}: {
  rows: readonly ExitSummary[];
  empty: ReactNode;
  onOpen: (x: ExitSummary, shown: readonly ExitSummary[]) => void;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [seg, setSeg] = useState<Segment>("active");
  const [filters, setFilters] = useState<Filter[]>([]);
  // The filter menu (`.popin` L1182-1201): the fields first, then one field's values.
  const [picking, setPicking] = useState<FilterField | null>(null);
  const [view, setView] = useView();
  const filtered = useMemo(
    () => applyFilters(rows, filters).filter((x) => matches(x, q)),
    [rows, filters, q],
  );
  const shown = filtered.filter((x) => inSegment(x.status, seg));
  const count = (s: Segment) =>
    rows.filter((x) => inSegment(x.status, s)).length;

  // Ticks or unticks one value of a field; a field with nothing ticked has no filter. The values
  // keep the menu's order, and the field keeps its place among the chips.
  const toggleValue = (field: FilterField, value: string) =>
    setFilters((fs) => {
      const old = fs.find((f) => f.field === field);
      const ticked = old?.values ?? [];
      const values = OPTIONS[field].filter((v) => (v === value ? !ticked.includes(v) : ticked.includes(v)));
      if (!values.length) return fs.filter((f) => f.field !== field);
      return old ? fs.map((f) => (f.field === field ? { ...f, values } : f)) : [...fs, { field, values, not: false }];
    });
  const clearField = (field: FilterField) => setFilters((fs) => fs.filter((f) => f.field !== field));
  const flip = (field: FilterField) =>
    setFilters((fs) =>
      fs.map((f) => (f.field === field ? { ...f, not: !f.not } : f)),
    );
  const openButton = (x: ExitSummary) => (
    <button
      type="button"
      aria-label={`Open ${x.employee.displayName}`}
      className={cn(
        buttonClass,
        "h-7 border-ac-border-strong px-2.5 text-[12px] font-semibold",
      )}
      onClick={() => onOpen(x, shown)}
    >
      Open
    </button>
  );

  return (
    <section
      aria-labelledby={`${id}-h`}
      className="min-w-0 overflow-hidden rounded-[10px] border border-ac-border bg-ac-card shadow-xs"
    >
      <h2 id={`${id}-h`} className="sr-only">
        Exits
      </h2>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <span className="relative max-[720px]:w-full">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ac-muted"
          />
          <input
            type="search"
            aria-label="Search people"
            placeholder="Search people"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className={cn(
              inputClass,
              "h-8 w-[250px] max-w-full pl-8 text-[13px] max-[720px]:w-full",
            )}
          />
        </span>
        <DropdownMenu onOpenChange={(o) => !o && setPicking(null)}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={
                filters.length ? `Filter, ${filters.length} active` : "Filter"
              }
              className={cn(
                buttonClass,
                "h-8 border-ac-border-strong px-2.5 text-ac-fg-2 hover:text-ac-fg data-[state=open]:bg-ac-hover",
              )}
            >
              <ListFilter aria-hidden="true" className="size-4" />
              Filter
              {filters.length > 0 && (
                <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-ac-primary px-1 text-[11px] font-semibold text-ac-primary-fg tabular-nums">
                  {filters.length}
                </span>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-[250px] rounded-[10px] border-ac-border bg-ac-popover p-1.5 shadow-ac-pop"
          >
            {picking === null ? (
              <>
                <DropdownMenuLabel className="px-2 text-[12px] font-semibold text-ac-muted">
                  Filter by
                </DropdownMenuLabel>
                {(Object.keys(OPTIONS) as FilterField[]).map((field) => {
                  const Icon = FIELD_ICON[field];
                  return (
                    <DropdownMenuItem
                      key={field}
                      className={menuItem}
                      onSelect={(e) => {
                        e.preventDefault();
                        setPicking(field);
                      }}
                    >
                      <Icon
                        aria-hidden="true"
                        className="size-4 text-ac-muted"
                        strokeWidth={1.9}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {FILTER_WORDS[field]}
                      </span>
                      <span className="text-[11px] text-ac-muted tabular-nums">
                        {filters.find((f) => f.field === field)
                          ? `${filters.find((f) => f.field === field)!.values.length} on`
                          : OPTIONS[field].length}
                      </span>
                    </DropdownMenuItem>
                  );
                })}
              </>
            ) : (
              <>
                <DropdownMenuItem
                  className={cn(
                    menuItem,
                    "h-[30px] text-[12px] font-semibold text-ac-muted",
                  )}
                  onSelect={(e) => {
                    e.preventDefault();
                    setPicking(null);
                  }}
                >
                  <ChevronLeft aria-hidden="true" className="size-3.5" />
                  {`Back to fields`}
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-ac-border" />
                <DropdownMenuItem
                  className={cn(menuItem, "pl-8")}
                  disabled={!filters.some((f) => f.field === picking)}
                  onSelect={(e) => {
                    e.preventDefault();
                    clearField(picking);
                  }}
                >
                  <span className="min-w-0 flex-1 truncate">Any</span>
                  <span className="text-[11px] text-ac-muted tabular-nums">{rows.length}</span>
                </DropdownMenuItem>
                {OPTIONS[picking].map((v) => (
                  <DropdownMenuCheckboxItem
                    key={v}
                    checked={filters.find((f) => f.field === picking)?.values.includes(v) ?? false}
                    // The menu stays open, so several values can be ticked.
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={() => toggleValue(picking, v)}
                    className={cn(menuItem, "pl-8")}
                  >
                    <span className="min-w-0 flex-1 truncate">{filterValueWords(picking, v)}</span>
                    <span className="text-[11px] text-ac-muted tabular-nums">
                      {rows.filter((x) => x[picking] === v).length}
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="ml-auto flex flex-wrap items-center gap-2 max-[720px]:ml-0">
          <RadioGroup
            aria-label="Status"
            className="flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5"
          >
            {SEGMENTS.map(([s, words]) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={seg === s}
                onClick={() => setSeg(s)}
                className={cn(
                  "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  seg === s && "bg-ac-card font-semibold text-ac-fg shadow-xs",
                )}
              >
                {words}
                <span className="text-[11px] text-ac-muted tabular-nums">
                  {count(s)}
                </span>
              </button>
            ))}
          </RadioGroup>
          <div
            role="group"
            aria-label="View"
            className="flex gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5"
          >
            {(
              [
                // The design's glyph is rows with a column line (L1152); TableProperties is the
                // nearest lucide match.
                ["table", "Table view", TableProperties],
                ["cards", "Card view", LayoutGrid],
              ] as const
            ).map(([v, label, Icon]) => (
              <IconTip key={v} tip={label}>
                <button
                  type="button"
                  aria-pressed={view === v}
                  aria-label={label}
                  onClick={() => setView(v)}
                  className={cn(
                    "grid size-[26px] place-items-center rounded-[7px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    view === v && "bg-ac-card text-ac-fg shadow-xs",
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className="size-3.5"
                    strokeWidth={1.75}
                  />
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
            const value = f.values.map((v) => filterValueWords(f.field, v)).join(", ");
            const op = f.not ? "is not" : "is";
            return (
              <span
                key={f.field}
                role="group"
                aria-label={`Filter: ${label} ${op} ${value}`}
                className="inline-flex h-[30px] items-center overflow-hidden rounded-lg border border-ac-border bg-ac-card text-[12px]"
              >
                <span className="inline-flex items-center gap-1 pr-1 pl-2.5 text-ac-muted">
                  <FieldIcon field={f.field} />
                  {label}
                </span>
                <button
                  type="button"
                  aria-label={`Operator ${op}. Switch to ${f.not ? "is" : "is not"}`}
                  onClick={() => flip(f.field)}
                  className="h-full px-1 text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
                >
                  {op}
                </button>
                <span className="px-1 font-semibold text-ac-fg">{value}</span>
                <IconTip tip={`Remove ${label} filter`}>
                  <button
                    type="button"
                    aria-label={`Remove ${label} filter`}
                    onClick={() => clearField(f.field)}
                    className="grid h-full place-items-center px-2 text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </IconTip>
              </span>
            );
          })}
          <button
            type="button"
            onClick={() => setFilters([])}
            className="h-[30px] rounded-[7px] px-2 text-[12px] font-medium text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
          >
            Clear all
          </button>
        </div>
      )}
      {rows.length === 0 ? (
        <div className="border-t border-ac-border px-4 py-10 text-center">
          {empty}
        </div>
      ) : shown.length === 0 ? (
        <div className="border-t border-ac-border px-4 py-10 text-center">
          <p className="text-[13px] font-semibold text-ac-fg">
            Nothing matches
          </p>
          <p className="mt-0.5 text-[12px] text-ac-muted">
            Try a different filter or search.
          </p>
        </div>
      ) : view === "cards" ? (
        <ul
          aria-labelledby={`${id}-h`}
          className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3 border-t border-ac-border p-4"
        >
          {shown.map((x) => (
            <li
              key={x.id}
              className="grid min-w-0 content-start gap-3 rounded-[10px] border border-ac-border bg-ac-card p-4 shadow-xs"
            >
              <PersonCell x={x} />
              <dl className="grid gap-2 text-[13px]">
                <CardRow
                  k="Type"
                  v={
                    <Badge tone="neutral">{TYPE_WORDS[x.separationType]}</Badge>
                  }
                />
                <CardRow k="Last working day" v={<LwdCell x={x} />} />
                <CardRow k="Notice" v={<NoticeCell x={x} />} />
                <CardRow k="Clearance" v={<ClearanceBar x={x} />} />
                <CardRow k="Status" v={<StatusChip status={x.status} />} />
              </dl>
              <div className="flex justify-end border-t border-ac-border pt-3">
                {openButton(x)}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="overflow-x-auto">
          <table
            aria-labelledby={`${id}-h`}
            className="w-full min-w-[1040px] table-fixed border-collapse text-left text-[13px]"
          >
            <thead>
              <tr className="border-y border-ac-border bg-ac-surface-2 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                <th scope="col" className={cn(th, "w-[27%] pl-4")}>
                  Employee
                </th>
                <th scope="col" className={cn(th, "w-[130px]")}>
                  Type
                </th>
                <th scope="col" className={cn(th, "w-[140px]")}>
                  Last working day
                </th>
                <th scope="col" className={th}>
                  Notice
                </th>
                <th scope="col" className={cn(th, "w-[150px]")}>
                  Clearance
                </th>
                <th scope="col" className={cn(th, "w-[120px]")}>
                  Status
                </th>
                <th scope="col" className={cn(th, "w-[80px] pr-4 text-right")}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((x) => (
                <tr
                  key={x.id}
                  className="border-b border-ac-border last:border-b-0 hover:bg-ac-hover"
                >
                  <td className="py-2.5 pr-3 pl-4">
                    <PersonCell x={x} />
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone="neutral">{TYPE_WORDS[x.separationType]}</Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    <LwdCell x={x} />
                  </td>
                  <td className="px-3 py-2.5">
                    <NoticeCell x={x} />
                  </td>
                  <td className="px-3 py-2.5">
                    <ClearanceBar x={x} />
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusChip status={x.status} />
                  </td>
                  <td className="py-2.5 pr-4 pl-3 text-right">
                    {openButton(x)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && (
        <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">{`Showing ${shown.length} of ${filtered.length}`}</p>
      )}
    </section>
  );
}

function CardRow({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2">
      <dt className="text-[12px] text-ac-muted">{k}</dt>
      <dd className="min-w-0">{v}</dd>
    </div>
  );
}

/** The open exit and the list it was opened from, so previous and next follow that list. */
export function useOpened(initial: string | null = null) {
  const [opened, setOpened] = useState<{
    ids: string[];
    names: string[];
    index: number;
  } | null>(initial ? { ids: [initial], names: [""], index: 0 } : null);
  return {
    id: opened ? (opened.ids[opened.index] ?? null) : null,
    // The neighbours' names go to the sheet's Previous and Next cards (`.shnav`).
    position: opened
      ? {
          index: opened.index,
          total: opened.ids.length,
          prev: opened.names[opened.index - 1],
          next: opened.names[opened.index + 1],
        }
      : { index: 0, total: 0 },
    open: (x: ExitSummary, list: readonly ExitSummary[]) => {
      const ids = list.map((y) => y.id);
      setOpened({
        ids,
        names: list.map((y) => y.employee.displayName),
        index: Math.max(0, ids.indexOf(x.id)),
      });
    },
    move: (by: -1 | 1) =>
      setOpened((o) =>
        o
          ? {
              ...o,
              index: Math.min(o.ids.length - 1, Math.max(0, o.index + by)),
            }
          : o,
      ),
    close: () => setOpened(null),
  };
}
