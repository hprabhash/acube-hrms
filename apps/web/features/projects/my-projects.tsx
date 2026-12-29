"use client";
// My projects (12-03; PRJ-004): the signed-in person's current and past assignments, with
// their role, allocation and dates, and (Z-91c) their own logged hours from GET
// /me/project-hours: this month and all time on each current project, in the header's figures and
// by client. No permission is needed: everyone sees their own.
// MyProjects.dc.html (UX-C-039 to 042): the header card with Log time and four figures, the project
// cards, Hours by client as a donut with its legend, the career timeline, and the All projects table
// with its search, segment and filters, and the Details sheet (my-project-sheet.tsx), opened from a
// card or a table row. A card names the project manager and draws the last eight weeks when the
// hours read sends them. Left out (recorded in the audit): Export history (no export of one's own
// projects).
import { useRef, useState } from "react";
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { Briefcase, Building2, CircleCheckBig, Clock, Search, Timer, User } from "lucide-react";
import { EmptyState, ErrorState, LoadingRows, PageHeader, StatusPill, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { FilterMenu, type FilterValue } from "@/components/app/filter-menu";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ListExportButton } from "@/features/files/list-export";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { formatDate, listMyAssignments, myProjectHours, period, type Assignment } from "./projects-client";
import { MyProjectSheet, hoursText, weekLabel, weeksInWords, type HoursRow } from "./my-project-sheet";

type When = "current" | "upcoming" | "past";

export function when(a: Assignment, today: string): When {
  if (a.startDate > today) return "upcoming";
  if (a.endDate && a.endDate < today) return "past";
  return "current";
}

const WHEN_LABEL: Record<When, { status: string; label: string }> = {
  current: { status: "active", label: "Current" },
  upcoming: { status: "pending", label: "Upcoming" },
  past: { status: "past", label: "Past" },
};

// The export's project colours, in order (MyProjects.dc.html p.bg; the chart palette tokens).
const COLOURS = ["bg-ac-c1", "bg-ac-c2", "bg-ac-c3", "bg-ac-c4", "bg-ac-c5", "bg-ac-c6"];
// The initials on each colour: whichever of white and black passes 4.5:1 there, per theme.
const INKS = [
  "text-white dark:text-black",
  "text-white dark:text-black",
  "text-black",
  "text-black dark:text-white",
  "text-black dark:text-white",
  "text-black dark:text-white",
];
// The same colours at 35%, for the sparkline's earlier weeks (L2290).
const FADED = ["bg-ac-c1/35", "bg-ac-c2/35", "bg-ac-c3/35", "bg-ac-c4/35", "bg-ac-c5/35", "bg-ac-c6/35"];
const STROKES = ["var(--ac-c1)", "var(--ac-c2)", "var(--ac-c3)", "var(--ac-c4)", "var(--ac-c5)", "var(--ac-c6)"];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

const HEADER = { title: "My projects", description: "The projects you work on now, and everything you have worked on." };
function logTime() {
  return (
    <Link href="/timesheets" className={primaryClass}>
      <Clock aria-hidden="true" className="size-4" />
      Log time
    </Link>
  );
}

/** The header's actions (UX-C-039): Export history (D-75, for projects.own_export holders), then Log time. */
function headerActions(api: ApiClient, canExport: boolean) {
  return (
    <>
      {canExport && <ListExportButton api={api} kind="myProjectHours" label="Export history" />}
      {logTime()}
    </>
  );
}

export function MyProjects({ api, today, canExport = false }: { api: ApiClient; today: string; canExport?: boolean }) {
  const [state, reload] = useLoad(() => listMyAssignments(api), [api]);
  // Z-91c: loaded on its own, so the projects stay when the hours cannot be read.
  const [hours] = useLoad(() => myProjectHours(api), [api]);
  const rows: readonly HoursRow[] | null = hours.kind === "ok" ? hours.data.data : null;
  // The Details sheet, opened from a card or a table row; focus goes back to the button that opened it.
  const [openId, setOpenId] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const openDetails = (id: string, from: HTMLButtonElement) => {
    opener.current = from;
    setOpenId(id);
  };
  if (state.kind === "loading")
    return (
      <div className="grid gap-5">
        <PageHeader {...HEADER} actions={headerActions(api, canExport)} />
        <LoadingRows rows={4} label="Loading your projects" />
      </div>
    );
  if (state.kind !== "ok")
    return (
      <div className="grid gap-5">
        <PageHeader {...HEADER} actions={headerActions(api, canExport)} />
        <ErrorState message={failMessage(state)} onRetry={reload} />
      </div>
    );
  const all = state.data.data;
  const current = all.filter((a) => when(a, today) === "current");
  const total = Math.round(current.reduce((n, a) => n + Number(a.allocationPercent), 0) * 100) / 100;
  const projects = new Set(all.map((a) => a.project.id)).size;
  const clients = new Set(all.map((a) => a.project.client.id)).size;
  const sum = (k: "totalHours" | "monthHours" | "yearHours") => (rows ? hoursText(rows.reduce((n, r) => n + (r[k] ?? 0), 0)) : "–");
  // D-77 (UX-C-039): the financial year's hours, from 1 April, when the API gives them.
  const yearFrom = hours.kind === "ok" ? hours.data.yearFrom : undefined;
  const hoursOf = (projectId: string) => rows?.find((r) => r.project.id === projectId);
  const open = all.find((a) => a.id === openId);
  return (
    <div className="grid gap-5">
      <PageHeader
        {...HEADER}
        actions={headerActions(api, canExport)}
        stats={
          <ul aria-label="Summary" className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] overflow-hidden border-t border-ac-border">
            <Kpi icon={Briefcase} tone="bg-ac-primary-soft text-ac-primary" label="Active projects" value={String(current.length)} sub={total > 100 ? `${total}% allocated: more than 100%, talk to your manager` : `${total}% of your time allocated`} warn={total > 100} />
            <Kpi icon={Building2} tone="bg-ac-info-soft text-ac-info" label="Clients served" value={String(clients)} sub={`Across ${projects} ${projects === 1 ? "project" : "projects"} so far`} />
            {yearFrom ? (
              <Kpi icon={Clock} tone="bg-ac-success-soft text-ac-success" label="Hours this FY" value={sum("yearHours")} sub={`Since ${formatDate(yearFrom)} · ${sum("monthHours")} this month`} />
            ) : (
              <Kpi icon={Clock} tone="bg-ac-success-soft text-ac-success" label="Hours this month" value={sum("monthHours")} sub={rows ? "From your timesheets" : "Hours logged: not available"} />
            )}
            <Kpi icon={Timer} tone="bg-ac-warning-soft text-ac-warning" label="Total hours logged" value={sum("totalHours")} sub="All time, rejected weeks left out" />
          </ul>
        }
      />
      {all.length === 0 ? (
        <EmptyState title="No projects yet">When a project manager assigns you to a project, it appears here.</EmptyState>
      ) : (
        <>
          {current.length > 0 && (
            <section aria-labelledby="now-h" className="grid gap-3">
              <h2 id="now-h" className="text-[15px] font-semibold text-ac-fg">
                Working on now
              </h2>
              <ul className="grid grid-cols-3 gap-4 max-[1100px]:grid-cols-2 max-sm:grid-cols-1">
                {current.map((a, i) => {
                  const h = hoursOf(a.project.id);
                  const pct = Math.max(0, Math.min(100, Number(a.allocationPercent)));
                  return (
                    <li key={a.id} className={cn(cardClass, "flex flex-col gap-4 p-[18px]")}>
                      <div className="flex items-start gap-3">
                        <span aria-hidden="true" className={cn("grid size-[42px] flex-none place-items-center rounded-[11px] text-[13px] font-bold", COLOURS[i % COLOURS.length], INKS[i % INKS.length])}>
                          {initials(a.project.name)}
                        </span>
                        <div className="grid min-w-0 flex-1">
                          <h3 className="truncate text-[14px] font-semibold text-ac-fg">{a.project.name}</h3>
                          {/* A long client name is cut; the project code after it stays in view (on a phone the
                              whole code was cut away with the name's tail; found by the browser suite). */}
                          <p className="flex min-w-0 gap-1 text-[12px] text-ac-muted">
                            <span className="min-w-0 truncate">{a.project.client.name}</span>
                            {" · "}
                            <span className="shrink-0 font-mono">{a.project.code}</span>
                          </p>
                        </div>
                        <StatusPill status="active" label="Active" />
                      </div>
                      <div>
                        <div className="mb-1.5 flex justify-between text-[12px] text-ac-muted">
                          <span>Your allocation</span>
                          <span className="num font-semibold text-ac-fg">{Number(a.allocationPercent)}%</span>
                        </div>
                        <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-[3px] bg-ac-surface-2">
                          <span className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full rounded-[3px]", COLOURS[i % COLOURS.length])} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      <dl className="grid grid-cols-2 gap-3 text-[13px]">
                        <div className="grid gap-0.5">
                          <dt className="text-[12px] text-ac-muted">Role</dt>
                          <dd className="font-medium break-words text-ac-fg">{a.roleOnProject ?? "—"}</dd>
                        </div>
                        <div className="grid gap-0.5">
                          <dt className="text-[12px] text-ac-muted">Since</dt>
                          <dd className="font-medium text-ac-fg">{formatDate(a.startDate)}</dd>
                        </div>
                        <div className="grid gap-0.5">
                          <dt className="text-[12px] text-ac-muted">Billing</dt>
                          <dd className="font-medium text-ac-fg">{a.billable ? "Billable" : "Not billable"}</dd>
                        </div>
                        <div className="grid gap-0.5">
                          <dt className="text-[12px] text-ac-muted">Hours logged</dt>
                          {rows ? (
                            <dd className="font-medium text-ac-fg tabular-nums">
                              {hoursText(h?.totalHours ?? 0)} <span aria-hidden="true" className="text-ac-muted">·</span>{" "}
                              <span className="font-normal text-ac-muted">{hoursText(h?.monthHours ?? 0)} this month</span>
                            </dd>
                          ) : (
                            <dd className="font-medium text-ac-fg">—</dd>
                          )}
                        </div>
                        {/* The project manager comes with the hours, and only for a project that has
                            one (L1047); its line keeps its place while the hours are on their way. */}
                        {h?.managerName ? (
                          <div className="col-span-2 grid gap-0.5">
                            <dt className="text-[12px] text-ac-muted">Project manager</dt>
                            <dd className="flex min-w-0 items-center gap-1.5 font-medium text-ac-fg">
                              <span aria-hidden="true" className="grid size-[18px] flex-none place-items-center rounded-full bg-ac-primary-soft text-[8px] font-bold text-ac-primary-soft-fg">
                                {initials(h.managerName)}
                              </span>
                              <span className="min-w-0 break-words">{h.managerName}</span>
                            </dd>
                          </div>
                        ) : (
                          hours.kind === "loading" && <div data-pending="" aria-hidden="true" className="ac-shimmer col-span-2 h-[39px] w-2/3 rounded" />
                        )}
                      </dl>
                      {/* The last eight weeks of the person's hours (L1051), when the hours read sends them. */}
                      {h?.weeks && h.weeks.length > 0 ? (
                        <Sparkline name={a.project.name} weeks={h.weeks} colour={i % COLOURS.length} />
                      ) : (
                        hours.kind === "loading" && <div data-pending="" aria-hidden="true" className="ac-shimmer h-[34px] rounded" />
                      )}
                      <div className="mt-auto flex gap-2">
                        <Link href="/timesheets" className={cn(buttonClass, "flex-1 border-ac-border-strong")} aria-label={`Log time on ${a.project.name}`}>
                          <Clock aria-hidden="true" className="size-4" />
                          Log time
                        </Link>
                        <button type="button" className={cn(buttonClass, "flex-1 border-ac-border-strong")} aria-label={`Details for ${a.project.name}`} onClick={(e) => openDetails(a.id, e.currentTarget)}>
                          Details
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <div className="grid gap-5 lg:grid-cols-2">
            {rows && rows.length > 0 && <HoursByClient rows={rows} />}
            <Career all={all} today={today} />
          </div>
          <AllProjects all={all} today={today} rows={rows} onDetails={openDetails} />
        </>
      )}
      {open && <MyProjectSheet assignment={open} hours={rows ? hoursOf(open.project.id) : null} status={{ ...WHEN_LABEL[when(open, today)], when: when(open, today) }} onClose={() => setOpenId(null)} onClosed={() => opener.current?.focus()} />}
    </div>
  );
}

/** A card's sparkline (L1051-1053): the person's hours on the project in each of the last eight
 * weeks, oldest first, the latest in the project's full colour. One image whose name gives every
 * week's figure; each bar grows from its foot once (.ac-grow-y). */
function Sparkline({ name, weeks, colour }: { name: string; weeks: NonNullable<HoursRow["weeks"]>; colour: number }) {
  const most = Math.max(1, ...weeks.map((w) => w.hours));
  return (
    <div role="img" aria-label={`Your hours on ${name} in the last ${weeks.length} weeks: ${weeksInWords(weeks)}`} className="flex h-[34px] items-end gap-1">
      {weeks.map((w, i) => (
        <span
          key={w.weekStart}
          data-bar=""
          title={`Week of ${weekLabel(w.weekStart)} · ${hoursText(w.hours)}`}
          className={cn("ac-grow-y block min-h-0.5 flex-1 rounded-t-[3px] rounded-b-[1px]", i === weeks.length - 1 ? COLOURS[colour] : FADED[colour])}
          style={{ height: `${Math.round((w.hours / most) * 100)}%` }}
        />
      ))}
    </div>
  );
}

function Kpi({ icon: Icon, tone, label, value, sub, warn }: { icon: typeof Clock; tone: string; label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <li className="-mt-px -ml-px flex items-start gap-3 border-t border-l border-ac-border px-5 py-3.5">
      <span aria-hidden="true" className={cn("grid size-[34px] shrink-0 place-items-center rounded-[10px]", tone)}>
        <Icon className="size-[17px]" strokeWidth={1.9} />
      </span>
      <div className="grid min-w-0">
        <p className="text-[12px] text-ac-muted">{label}</p>
        <p className="text-[19px] leading-[1.3] font-bold tracking-[-.01em] text-ac-fg tabular-nums">{value}</p>
        <p className={cn("text-[11.5px]", warn ? "text-ac-warning" : "text-ac-muted")}>{sub}</p>
      </div>
    </li>
  );
}

/** Z-91c: all-time hours by client (MyProjects.dc.html "Hours by client · All time"), largest first,
 * as a donut with its legend (UX-C-041). */
function HoursByClient({ rows }: { rows: readonly HoursRow[] }) {
  const by = new Map<string, { name: string; hours: number }>();
  for (const r of rows) {
    const c = by.get(r.client.id) ?? { name: r.client.name, hours: 0 };
    c.hours += r.totalHours;
    by.set(r.client.id, c);
  }
  const list = [...by.values()].sort((a, b) => b.hours - a.hours);
  const sum = list.reduce((n, c) => n + c.hours, 0);
  // The donut: one arc per client on a circle of circumference 100.
  const arcs: { len: number; offset: number; stroke: string }[] = [];
  let at = 0;
  for (const [i, c] of list.entries()) {
    const len = sum ? (c.hours / sum) * 100 : 0;
    arcs.push({ len, offset: -at, stroke: STROKES[i % STROKES.length]! });
    at += len;
  }
  return (
    <section aria-labelledby="by-client-h" className={cn(cardClass, "grid content-start gap-3.5 px-5 py-[18px]")}>
      <div className="grid gap-0.5">
        <h2 id="by-client-h" className="text-[15px] font-semibold text-ac-fg">
          Hours by client
        </h2>
        <p className="text-[12px] text-ac-muted">All time, from your timesheets (rejected weeks left out)</p>
      </div>
      <div className="flex flex-wrap items-center gap-5">
        <svg role="img" aria-label={`Hours by client: ${list.map((c) => `${c.name} ${hoursText(c.hours)}`).join(", ")}`} viewBox="0 0 42 42" className="size-[120px] shrink-0 -rotate-90">
          <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--ac-surface-2)" strokeWidth="6" />
          {arcs.map((a, i) => (
            <circle key={i} cx="21" cy="21" r="15.9155" fill="none" stroke={a.stroke} strokeWidth="6" strokeDasharray={`${a.len} ${100 - a.len}`} strokeDashoffset={a.offset} />
          ))}
        </svg>
        <ul className="grid min-w-0 flex-1 gap-1">
          {list.map((c, i) => (
            <li key={c.name} className="flex items-center gap-2 py-1 text-[13px]">
              <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-[3px]", COLOURS[i % COLOURS.length])} />
              <span className="min-w-0 flex-1 break-words text-ac-fg">{c.name}</span>
              <span className="font-semibold whitespace-nowrap text-ac-fg tabular-nums">{hoursText(c.hours)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** "Your career so far" (UX-C-041): the assignments newest first, as a dot-and-connector timeline. */
function Career({ all, today }: { all: readonly Assignment[]; today: string }) {
  const list = [...all].sort((a, b) => b.startDate.localeCompare(a.startDate));
  return (
    <section aria-labelledby="career-h" className={cn(cardClass, "grid content-start gap-3.5 px-5 py-[18px]")}>
      <h2 id="career-h" className="text-[15px] font-semibold text-ac-fg">
        Your career so far
      </h2>
      <ol aria-label="Your projects over time">
        {list.map((a, i) => (
          <li key={a.id} className="flex gap-3">
            <span className="w-[86px] shrink-0 pt-px text-right text-[12px] text-ac-muted tabular-nums">{formatDate(a.startDate)}</span>
            <span aria-hidden="true" className="flex flex-col items-center">
              <span className={cn("mt-[5px] size-2.5 rounded-full border-2", when(a, today) === "past" ? "border-ac-border-strong" : "border-ac-primary")} />
              {i < list.length - 1 && <span className="my-[3px] min-h-3 w-px flex-1 bg-ac-border" />}
            </span>
            <div className="min-w-0 pb-3">
              <p className="text-[13px] font-semibold break-words text-ac-fg">{a.project.name}</p>
              <p className="text-[12px] break-words text-ac-muted">
                {a.project.client.name}
                {a.roleOnProject ? ` · ${a.roleOnProject}` : ""}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

const SEGMENTS = [
  { id: "all", label: "All" },
  { id: "current", label: "Current" },
  { id: "past", label: "Past" },
] as const;

const count = <T,>(list: readonly T[], key: (x: T) => string | undefined) => {
  const n = new Map<string, number>();
  for (const x of list) {
    const k = key(x);
    if (k !== undefined) n.set(k, (n.get(k) ?? 0) + 1);
  }
  return n;
};

/** All projects (UX-C-042): search, the All, Current and Past segment, the filters by client, status
 * and project manager, the Client and Hours columns, and Details, which opens the sheet (the page owns it). */
function AllProjects({ all, today, rows, onDetails }: { all: readonly Assignment[]; today: string; rows: readonly HoursRow[] | null; onDetails: (assignmentId: string, from: HTMLButtonElement) => void }) {
  const [query, setQuery] = useState("");
  const [seg, setSeg] = useState<(typeof SEGMENTS)[number]["id"]>("all");
  const [filter, setFilter] = useState<FilterValue>({});
  const q = query.trim().toLowerCase();
  const hoursOf = (a: Assignment) => rows?.find((r) => r.project.id === a.project.id);
  // The project manager comes with the hours, and only for a project that has one.
  const managerOf = (a: Assignment) => hoursOf(a)?.managerName;
  const has = (field: string, v: string | undefined) => !filter[field]?.length || (v !== undefined && filter[field].includes(v));
  const shown = all.filter(
    (a) =>
      (seg === "all" || (seg === "past" ? when(a, today) === "past" : when(a, today) !== "past")) &&
      (!q || [a.project.name, a.project.code, a.project.client.name, a.roleOnProject ?? ""].some((t) => t.toLowerCase().includes(q))) &&
      has("client", a.project.client.id) &&
      has("status", when(a, today)) &&
      has("manager", managerOf(a)),
  );
  const clients = count(all, (a) => a.project.client.id);
  const statuses = count(all, (a) => when(a, today));
  const managers = count(all, managerOf);
  const fields = [
    { id: "client", label: "Client", icon: Building2, options: [...clients].map(([id, n]) => ({ value: id, label: all.find((a) => a.project.client.id === id)!.project.client.name, count: n })) },
    { id: "status", label: "Status", icon: CircleCheckBig, options: (["current", "upcoming", "past"] as const).filter((w) => statuses.has(w)).map((w) => ({ value: w, label: WHEN_LABEL[w].label, count: statuses.get(w) })) },
    ...(managers.size > 0 ? [{ id: "manager", label: "Project manager", icon: User, options: [...managers].sort(([x], [y]) => x.localeCompare(y)).map(([name, n]) => ({ value: name, label: name, count: n })) }] : []),
  ];
  return (
    <section aria-labelledby="all-h" className={cn(cardClass, "min-w-0 overflow-hidden")}>
      <div className="flex flex-wrap items-center gap-2 border-b border-ac-border px-4 py-3">
        <h2 id="all-h" className="mr-2 text-[15px] font-semibold text-ac-fg">
          All projects
        </h2>
        <label className="relative">
          <span className="sr-only">Search projects or clients</span>
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ac-muted" />
          <input
            type="search"
            value={query}
            placeholder="Search projects or clients"
            onChange={(e) => setQuery(e.target.value)}
            className="h-8 w-[250px] max-w-full rounded-xs border border-ac-input bg-ac-card pr-2.5 pl-8 text-[13px] text-ac-fg outline-none placeholder:text-ac-muted focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/30 max-md:h-11"
          />
        </label>
        <FilterMenu fields={fields} value={filter} onChange={setFilter} />
        <div role="group" aria-label="Show" className="ml-auto flex gap-1 rounded-lg border border-ac-border p-0.5">
          {SEGMENTS.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={seg === s.id}
              onClick={() => setSeg(s.id)}
              className={cn("rounded-md px-2.5 py-1 text-[12px] font-medium max-md:min-h-11", seg === s.id ? "bg-ac-primary-soft text-ac-fg" : "text-ac-muted hover:text-ac-fg")}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="px-5 py-6 text-center text-[13px] text-ac-muted">No projects match.</p>
      ) : (
        <ScrollRegion label="All my projects, scrollable">
          <table aria-label="All my projects" className="w-full min-w-[860px] border-collapse text-[13px]">
            <thead className="bg-ac-surface-2">
              <tr>
                {["Project", "Client", "Your role", "Period", "Hours", "Allocation", "Status"].map((h) => (
                  <th key={h} scope="col" className={cn(thClass, h === "Hours" && "text-right")}>
                    {h}
                  </th>
                ))}
                <th scope="col" className={thClass}>
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ac-border">
              {shown.map((a) => {
                const w = WHEN_LABEL[when(a, today)];
                const h = hoursOf(a);
                return (
                  <tr key={a.id}>
                    <td className={tdClass}>
                      <span className="block font-semibold break-words text-ac-fg">{a.project.name}</span>
                      <span className="font-mono text-[12px] text-ac-muted">{a.project.code}</span>
                    </td>
                    <td className={cn(tdClass, "break-words text-ac-fg")}>{a.project.client.name}</td>
                    <td className={cn(tdClass, "break-words text-ac-fg")}>{a.roleOnProject ?? "—"}</td>
                    <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>{period(a.startDate, a.endDate)}</td>
                    <td className={cn(tdClass, "text-right whitespace-nowrap text-ac-fg tabular-nums")}>{rows ? hoursText(h?.totalHours ?? 0) : "—"}</td>
                    <td className={cn(tdClass, "text-ac-fg")}>{Number(a.allocationPercent)}%</td>
                    <td className={tdClass}>
                      <StatusPill status={w.status} label={w.label} />
                    </td>
                    <td className={cn(tdClass, "text-right")}>
                      <button
                        type="button"
                        className={buttonClass}
                        aria-label={`Details for ${a.project.name}`}
                        onClick={(e) => onDetails(a.id, e.currentTarget)}
                      >
                        Details
                      </button>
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
