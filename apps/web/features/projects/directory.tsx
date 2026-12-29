"use client";
// IMP-134: Clients & projects (Clients.dc.html): projects with their timeline, approved hours
// against budget and team; clients with their primary contact, active projects and hours; and
// assignments with what is left of them. Search and filters run in the browser over what the
// caller may read (the API scopes it: all, project or team). Editing follows the permissions:
// projects.master.manage for projects and (all scope) clients, projects.assignments.manage for
// assignments; without it a person asks for an assignment change through the help desk.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowDownUp, Building2, IndianRupee, LayoutGrid, List, Pencil, Plus, Search, User, UserPlus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, IconTip, LoadingRows, NoMatch, PageHeader, StatusPill, TabLinks, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { FilterMenu, type FilterField, type FilterValue } from "@/components/app/filter-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RadioGroup } from "@/components/app/radio-group";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  addDays,
  addMonths,
  allocationSub,
  assignmentState,
  assignmentSub,
  budget,
  hoursLabel,
  initials,
  matches,
  monthOf,
  percent,
  timeline,
  trend,
} from "./directory-logic";
import { AssignForm, ChangeAssignmentForm, ClientForm, ProjectForm, type Choice } from "./directory-forms";
import { Meter, ProjectSheet } from "./project-sheet";
import { ProjectStatusPill } from "./projects";
import { formatDate, getProjectHours, listAllAssignments, listAllClients, listAllProjects, type Assignment, type Client, type Project } from "./projects-client";

export type DirectoryTab = "projects" | "clients" | "assignments";
export type DirectoryCan = { manageProjects: boolean; manageClients: boolean; viewAssignments: boolean; manageAssignments: boolean; viewIncome: boolean };

type Data = {
  projects: Project[];
  clients: Client[] | null;
  assignments: Assignment[] | null;
  /** Null when the hours could not be loaded: the clients' trend says so. */
  months: { projectId: string; periodStart: string; approvedHours: string }[] | null;
};

async function loadAll(api: ApiClient, can: DirectoryCan, today: string): Promise<Result<Data>> {
  const [projects, clients, assignments, months] = await Promise.all([
    listAllProjects(api),
    listAllClients(api),
    can.viewAssignments ? listAllAssignments(api) : Promise.resolve(null),
    // The six complete months before this one, for the clients' trend.
    getProjectHours(api, { grain: "month", from: addMonths(today, -6), to: addDays(monthOf(today), -1) }),
  ]);
  if (projects.kind !== "ok") return projects;
  return {
    kind: "ok",
    data: {
      projects: projects.data,
      clients: clients.kind === "ok" ? clients.data : null,
      assignments: assignments && assignments.kind === "ok" ? assignments.data : null,
      months: months.kind === "ok" ? Array.from(months.data.data) : null,
    },
  };
}

type Drawer =
  | { kind: "project"; project?: Project }
  | { kind: "client"; client?: Client }
  | { kind: "assign"; initial?: { employeeId?: string; projectId?: string; roleOnProject?: string } }
  | { kind: "change"; assignment: Assignment }
  | null;

export function ClientsProjects({ api, tab, today, can, initialQuery = "" }: { api: ApiClient; tab: DirectoryTab; today: string; can: DirectoryCan; initialQuery?: string }) {
  const [state, reload] = useLoad(() => loadAll(api, can, today), [api, can.viewAssignments, today]);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const assignments = state.kind === "ok" ? state.data.assignments : null;
  const people = useMemo(() => assignedPeople(assignments), [assignments]);
  useEffect(() => {
    if (state.kind === "signed_out") goToSignIn();
  }, [state.kind]);

  function done(title: string, detail?: string) {
    setDrawer(null);
    // The outcome is a toast (D-68), not a banner above the list.
    toasts.success({ title, description: detail });
    reload();
  }

  const data = state.kind === "ok" ? state.data : null;
  const tabs = [
    { id: "projects", label: "Projects", icon: "brief" as const, href: "/projects?tab=projects", count: data?.projects.length },
    { id: "clients", label: "Clients", icon: "org" as const, href: "/projects?tab=clients", count: data?.clients?.length },
    ...(can.viewAssignments ? [{ id: "assignments", label: "Assignments", icon: "users" as const, href: "/projects?tab=assignments", count: data?.assignments?.length }] : []),
    ...(can.viewIncome ? [{ id: "income", label: "Income", icon: "rupee" as const, href: "/projects/income" }] : []),
    // Z-52c (KL-121): the dashboard and planner settings, for those who may change them.
    ...(can.manageClients ? [{ id: "settings", label: "Settings", icon: "gear" as const, href: "/projects/settings" }] : []),
  ];
  const actions: ReactNode[] = [];
  // One primary action per tab (Clients.dc.html L2549-2550; UX-B-043): "Assign people" is the
  // Assignments tab's. A manager's "Request assignment change" stays on every tab, as it is their
  // only way to ask for one.
  if (tab === "assignments" || !can.manageAssignments)
    actions.push(
      <button key="asg" type="button" className={tab === "assignments" ? primaryClass : buttonClass} onClick={() => setDrawer({ kind: "assign" })}>
        <UserPlus aria-hidden="true" className="size-4" />
        {can.manageAssignments ? "Assign people" : "Request assignment change"}
      </button>,
    );
  if (tab === "projects" && can.manageProjects)
    actions.push(
      <button key="new" type="button" className={primaryClass} onClick={() => setDrawer({ kind: "project" })}>
        <Plus aria-hidden="true" className="size-4" />
        New project
      </button>,
    );
  if (tab === "clients" && can.manageClients)
    actions.push(
      <button key="client" type="button" className={primaryClass} onClick={() => setDrawer({ kind: "client" })}>
        <Plus aria-hidden="true" className="size-4" />
        Add client
      </button>,
    );

  const open = data?.projects.find((p) => p.id === sheet);
  return (
    <>
      <PageHeader title="Clients & projects" description="Projects exist to organise timesheets: who can log time where, for how long, and against what budget." actions={actions}
          tabs={<TabLinks label="Project sections" current={tab} tabs={tabs} />}
        />
      {state.kind === "loading" && <LoadingRows rows={4} label="Loading projects" />}
      {state.kind !== "loading" && state.kind !== "ok" && state.kind !== "signed_out" && <ErrorState message={failMessage(state)} onRetry={reload} />}
      {data && tab === "projects" && <ProjectsView data={data} today={today} initialQuery={initialQuery} onOpen={setSheet} />}
      {data && tab === "clients" &&
        (data.clients ? (
          <ClientsView data={data} clients={data.clients} canEdit={can.manageClients} onEdit={(c) => setDrawer({ kind: "client", client: c })} />
        ) : (
          <ErrorState message="Clients could not be loaded." onRetry={reload} />
        ))}
      {data && tab === "assignments" &&
        (data.assignments ? (
          <AssignmentsView
            assignments={data.assignments}
            today={today}
            canEdit={can.manageAssignments}
            onChange={(a) => setDrawer({ kind: "change", assignment: a })}
            onReassign={(a) => setDrawer({ kind: "assign", initial: { employeeId: a.employee.id, projectId: a.project.id, roleOnProject: a.roleOnProject ?? undefined } })}
          />
        ) : (
          <ErrorState message="Assignments could not be loaded." onRetry={reload} />
        ))}
      {open && data && (
        <ProjectSheet
          api={api}
          project={open}
          team={data.assignments ? data.assignments.filter((a) => a.project.id === open.id) : null}
          today={today}
          onClose={() => setSheet(null)}
          actions={
            can.manageProjects || can.manageAssignments ? (
              <>
                {can.manageAssignments && open.status !== "closed" && (
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={() => {
                      setSheet(null);
                      setDrawer({ kind: "assign", initial: { projectId: open.id } });
                    }}
                  >
                    <UserPlus aria-hidden="true" className="size-4" />
                    Assign people
                  </button>
                )}
                {can.manageProjects && (
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setSheet(null);
                  setDrawer({ kind: "project", project: open });
                }}
              >
                <Pencil aria-hidden="true" className="size-4" />
                Edit project
              </button>
                )}
              </>
            ) : undefined
          }
        />
      )}
      {drawer?.kind === "project" && (
        <ProjectForm
          api={api}
          project={drawer.project}
          people={people}
          onClose={() => setDrawer(null)}
          onSaved={(p, created) => done(created ? `${p.name} created` : `${p.name} updated`, created ? "Assign people so they can log time to it." : "Changes apply to timesheets from today.")}
        />
      )}
      {drawer?.kind === "client" && (
        <ClientForm
          api={api}
          client={drawer.client}
          onClose={() => setDrawer(null)}
          onSaved={(c, created) => done(created ? `${c.name} added` : `${c.name} updated`, created ? "Create a project for them next." : undefined)}
        />
      )}
      {drawer?.kind === "assign" && data && (
        <AssignForm api={api} people={people} projects={data.projects} request={!can.manageAssignments} initial={drawer.initial} onClose={() => setDrawer(null)} onSaved={done} />
      )}
      {drawer?.kind === "change" && <ChangeAssignmentForm api={api} assignment={drawer.assignment} onClose={() => setDrawer(null)} onSaved={() => done("Assignment updated")} />}
    </>
  );
}

/** The people already on assignments, kept listed in the forms' person pickers so a caller
 * without the employee directory can still choose them; the pickers search the directory (KL-81). */
function assignedPeople(assignments: Assignment[] | null): Choice[] {
  const seen = new Map<string, Choice>();
  for (const a of assignments ?? []) seen.set(a.employee.id, { value: a.employee.id, label: `${a.employee.displayName} · ${a.employee.employeeCode}` });
  return [...seen.values()];
}

// ---- The toolbar ----

function Segment<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; n?: number }[]; onChange: (v: T) => void }) {
  return (
    <RadioGroup role="radiogroup" aria-label={label} className="flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
            value === o.value ? "bg-ac-card font-semibold text-ac-fg shadow-sm" : "text-ac-fg-2 hover:text-ac-fg",
          )}
        >
          {o.label}
          {o.n !== undefined && <span className="text-[11px] text-ac-muted tabular-nums">{o.n}</span>}
        </button>
      ))}
    </RadioGroup>
  );
}

function Toolbar({ q, onQ, placeholder, tools, children }: { q: string; onQ: (q: string) => void; placeholder: string; tools?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-3">
      <label className="flex h-8 w-[250px] max-w-full items-center gap-2 rounded-lg border border-ac-border bg-ac-card px-2.5 text-ac-muted focus-within:ring-[3px] focus-within:ring-ac-ring/50">
        <Search aria-hidden="true" className="size-4 shrink-0" />
        <input type="search" aria-label={placeholder} placeholder={placeholder} value={q} onChange={(e) => onQ(e.target.value)} className="min-w-0 flex-1 bg-transparent text-[13px] text-ac-fg outline-none" />
      </label>
      {tools}
      <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

function Avatars({ names }: { names: string[] }) {
  if (!names.length) return <span className="text-[13px] text-ac-muted">Not staffed</span>;
  const shown = names.slice(0, 3);
  return (
    <span role="img" aria-label={`${names.length} ${names.length === 1 ? "person" : "people"} assigned`} className="flex -space-x-1">
      {shown.map((n) => (
        <span key={n} title={n} className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-ac-card bg-ac-hover text-[10px] font-semibold text-ac-fg-2">
          {initials(n)}
        </span>
      ))}
      {names.length > 3 && <span className="grid size-7 shrink-0 place-items-center rounded-full border-2 border-ac-card bg-ac-hover text-[10px] font-semibold text-ac-fg-2">+{names.length - 3}</span>}
    </span>
  );
}

function Timeline({ t }: { t: ReturnType<typeof timeline> }) {
  return (
    <span className="grid gap-1">
      {t.pct !== null && (
        <span aria-hidden="true" className="h-1 w-full overflow-hidden rounded-full bg-ac-hover">
          <span className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full rounded-full", t.tone === "warning" ? "bg-ac-warning" : "bg-ac-primary/70")} style={{ width: `${t.pct}%` }} />
        </span>
      )}
      <span className={cn("text-[12px]", t.tone === "warning" ? "text-ac-warning" : "text-ac-muted")}>{t.sub}</span>
    </span>
  );
}

// ---- Projects ----

type ProjectSort = "name" | "ending" | "used";
const SORTS: [ProjectSort, string][] = [
  ["name", "Name"],
  ["ending", "Ending soonest"],
  ["used", "Most of budget used"],
];

function projectFilterFields(projects: Project[]): FilterField[] {
  const tally = (key: (p: Project) => [string, string]) => {
    const m = new Map<string, { label: string; count: number }>();
    for (const p of projects) {
      const [value, label] = key(p);
      const e = m.get(value);
      if (e) e.count++;
      else m.set(value, { label, count: 1 });
    }
    return [...m.entries()].map(([value, e]) => ({ value, label: e.label, count: e.count })).sort((a, b) => a.label.localeCompare(b.label));
  };
  return [
    { id: "manager", label: "Manager", icon: User, options: tally((p) => (p.manager ? [p.manager.id, p.manager.displayName] : ["none", "No manager"])) },
    { id: "client", label: "Client", icon: Building2, options: tally((p) => [p.client.id, p.client.name]) },
    { id: "billing", label: "Billing", icon: IndianRupee, options: tally((p) => (p.billable ? ["billable", "Billable"] : ["non_billable", "Non-billable"])) },
  ];
}

function passes(filter: FilterValue, p: Project): boolean {
  const ok = (field: string, value: string) => !filter[field]?.length || filter[field]!.includes(value);
  return ok("manager", p.manager?.id ?? "none") && ok("client", p.client.id) && ok("billing", p.billable ? "billable" : "non_billable");
}

function sortProjects(rows: Project[], sort: ProjectSort): Project[] {
  const used = (p: Project) => budget(p.approvedHours, p.estimatedHours ?? null, p.warnAtPercent).pct ?? -1;
  const out = [...rows];
  if (sort === "name") out.sort((a, b) => a.name.localeCompare(b.name));
  // Projects with no end date go last.
  if (sort === "ending") out.sort((a, b) => (a.endDate ?? "9999-12-31").localeCompare(b.endDate ?? "9999-12-31"));
  if (sort === "used") out.sort((a, b) => used(b) - used(a));
  return out;
}

function SortMenu({ value, onChange }: { value: ProjectSort; onChange: (v: ProjectSort) => void }) {
  const words = SORTS.find(([v]) => v === value)![1];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={buttonClass} aria-label={`Sort, by ${words.toLowerCase()}`}>
        <ArrowDownUp aria-hidden="true" className="size-4" />
        Sort
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[200px]">
        <DropdownMenuLabel className="text-[12px] text-ac-muted">Sort by</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as ProjectSort)}>
          {SORTS.map(([v, label]) => (
            <DropdownMenuRadioItem key={v} value={v}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type ProjectFilter = "all" | "active" | "on_hold" | "closed";

function ProjectsView({ data, today, initialQuery, onOpen }: { data: Data; today: string; initialQuery: string; onOpen: (id: string) => void }) {
  const [q, setQ] = useState(initialQuery);
  const [status, setStatus] = useState<ProjectFilter>("all");
  const [view, setView] = useState<"table" | "cards">("table");
  const team = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const a of data.assignments ?? []) {
      if (assignmentState(a, today) === "ended") continue;
      const list = m.get(a.project.id) ?? [];
      if (!list.includes(a.employee.displayName)) list.push(a.employee.displayName);
      m.set(a.project.id, list);
    }
    return m;
  }, [data.assignments, today]);
  // The Filter and Sort popovers of the shared table (Clients.dc.html; UX-B-044): Manager, Client
  // and Billing, several values a field; the sort runs over what is shown.
  const [filter, setFilter] = useState<FilterValue>({});
  const [sort, setSort] = useState<ProjectSort>("name");
  const fields = useMemo(() => projectFilterFields(data.projects), [data.projects]);
  const searched = data.projects.filter((p) => matches(q, p.name, p.code, p.client.name, p.manager?.displayName, p.externalKey) && passes(filter, p));
  const rows = sortProjects(
    searched.filter((p) => status === "all" || p.status === status),
    sort,
  );
  const count = (s: ProjectFilter) => searched.filter((p) => s === "all" || p.status === s).length;
  return (
    <section aria-label="Projects" className={cn(cardClass, "overflow-hidden")}>
      <Toolbar
        q={q}
        onQ={setQ}
        placeholder="Search projects or clients"
        tools={
          <>
            <FilterMenu fields={fields} value={filter} onChange={setFilter} />
            <SortMenu value={sort} onChange={setSort} />
          </>
        }
      >
        <Segment
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: "All", n: count("all") },
            { value: "active", label: "Active", n: count("active") },
            { value: "on_hold", label: "On hold", n: count("on_hold") },
            { value: "closed", label: "Closed", n: count("closed") },
          ]}
        />
        <RadioGroup role="radiogroup" aria-label="View" className="flex gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5">
          {(
            [
              ["table", "Table", List],
              ["cards", "Cards", LayoutGrid],
            ] as const
          ).map(([v, label, Icon]) => (
            <IconTip key={v} tip={label}>
              <button
                type="button"
                role="radio"
                aria-checked={view === v}
                aria-label={label}
                onClick={() => setView(v)}
                className={cn("grid size-[26px] place-items-center rounded-[7px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50", view === v ? "bg-ac-card text-ac-fg shadow-sm" : "text-ac-muted")}
              >
                <Icon aria-hidden="true" className="size-3.5" />
              </button>
            </IconTip>
          ))}
        </RadioGroup>
      </Toolbar>
      {rows.length === 0 ? (
        <div className="border-t border-ac-border p-4">
          {data.projects.length === 0 ? (
            <EmptyState title="No projects yet">Create a project, then assign people so they can log time to it.</EmptyState>
          ) : (
            <NoMatch title="Nothing matches">Try another search or status.</NoMatch>
          )}
        </div>
      ) : view === "table" ? (
        <ScrollRegion label="Projects table">
          <table aria-label="Projects" className="w-full min-w-[960px] border-t border-ac-border text-[13px]">
            <thead className="bg-ac-surface-2">
              <tr>
                <th scope="col" className={thClass}>Project</th>
                <th scope="col" className={thClass}>Manager</th>
                <th scope="col" className={cn(thClass, "w-[170px]")}>Timeline</th>
                <th scope="col" className={cn(thClass, "w-[170px]")}>Hours vs budget</th>
                <th scope="col" className={thClass}>Team</th>
                <th scope="col" className={thClass}>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const b = budget(p.approvedHours, p.estimatedHours ?? null, p.warnAtPercent);
                return (
                  <tr key={p.id} className="border-t border-ac-border hover:bg-ac-hover/50">
                    <td className={tdClass}>
                      <span className="grid">
                        <button type="button" aria-label={`Open ${p.name}`} onClick={() => onOpen(p.id)} className="w-fit text-left font-medium text-ac-fg outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
                          {p.name}
                        </button>
                        <span className="text-[12px] text-ac-muted">{p.client.name}</span>
                      </span>
                    </td>
                    <td className={tdClass}>{p.manager ? p.manager.displayName : <span className="text-ac-muted">No manager</span>}</td>
                    <td className={tdClass}>
                      <Timeline t={timeline(p.startDate, p.endDate ?? null, p.status, today)} />
                    </td>
                    <td className={tdClass}>
                      <Budget b={b} />
                    </td>
                    <td className={tdClass}>{data.assignments ? <Avatars names={team.get(p.id) ?? []} /> : <span className="text-ac-muted">—</span>}</td>
                    <td className={tdClass}>
                      <ProjectStatusPill status={p.status} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      ) : (
        <ul aria-label="Projects" className="grid gap-3 border-t border-ac-border p-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((p) => {
            const b = budget(p.approvedHours, p.estimatedHours ?? null, p.warnAtPercent);
            const t = timeline(p.startDate, p.endDate ?? null, p.status, today);
            return (
              <li key={p.id} className="grid gap-3 rounded-xl border border-ac-border bg-ac-card p-4">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-ac-primary-soft text-[12px] font-semibold text-ac-primary-soft-fg">
                    {initials(p.name)}
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <button type="button" aria-label={`Open ${p.name}`} onClick={() => onOpen(p.id)} className="truncate text-left font-semibold text-ac-fg outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
                      {p.name}
                    </button>
                    <span className="truncate text-[12px] text-ac-muted">{p.client.name}</span>
                  </span>
                  <ProjectStatusPill status={p.status} />
                </div>
                <dl className="grid gap-2 text-[13px]">
                  <div className="grid gap-1">
                    <dt className="text-[12px] text-ac-muted">Hours vs budget</dt>
                    <dd>
                      <Budget b={b} />
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ac-muted">Project manager</dt>
                    <dd className="text-right text-ac-fg">{p.manager?.displayName ?? "No manager"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-ac-muted">Ends</dt>
                    <dd className="text-right text-ac-fg">{p.endDate ? formatDate(p.endDate) : "No end date"}</dd>
                  </div>
                </dl>
                <div className="flex items-center justify-between gap-2 border-t border-ac-border pt-3">
                  <span className={cn("text-[12px]", t.tone === "warning" ? "text-ac-warning" : "text-ac-muted")}>{t.sub}</span>
                  {data.assignments && <Avatars names={team.get(p.id) ?? []} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="border-t border-ac-border px-4 py-3 text-[13px] text-ac-muted">
        Showing {rows.length} of {data.projects.length} {data.projects.length === 1 ? "project" : "projects"}
      </p>
    </section>
  );
}

function Budget({ b }: { b: ReturnType<typeof budget> }) {
  if (b.pct === null)
    return (
      <span className="grid gap-0.5">
        <span className="text-ac-fg tabular-nums">{b.label}</span>
        <span className="text-[12px] text-ac-muted">{b.note}</span>
      </span>
    );
  return (
    <span className="grid gap-1">
      <span className="flex items-baseline justify-between gap-2">
        <span className={cn("font-semibold tabular-nums", b.tone === "over" ? "text-ac-error" : b.tone === "warning" ? "text-ac-warning" : "text-ac-fg")}>{b.pct}%</span>
        <span className="text-[12px] whitespace-nowrap text-ac-muted tabular-nums">{b.label}</span>
      </span>
      <Meter pct={b.pct} tone={b.tone} label={`${b.pct}% of the budget used`} />
    </span>
  );
}

// ---- Clients ----

function ClientsView({ data, clients, canEdit, onEdit }: { data: Data; clients: Client[]; canEdit: boolean; onEdit: (c: Client) => void }) {
  const [q, setQ] = useState("");
  const byClient = useMemo(() => {
    const m = new Map<string, { active: Project[]; months: Map<string, number> }>();
    for (const c of clients) m.set(c.id, { active: [], months: new Map() });
    const clientOf = new Map<string, string>();
    for (const p of data.projects) {
      clientOf.set(p.id, p.client.id);
      if (p.status === "active") m.get(p.client.id)?.active.push(p);
    }
    for (const r of data.months ?? []) {
      const e = m.get(clientOf.get(r.projectId) ?? "");
      if (e) e.months.set(r.periodStart, (e.months.get(r.periodStart) ?? 0) + Number(r.approvedHours));
    }
    return m;
  }, [clients, data.projects, data.months]);
  const months = useMemo(() => [...new Set((data.months ?? []).map((r) => r.periodStart))].sort(), [data.months]);
  const rows = clients.filter((c) => matches(q, c.name, c.code, c.industry, c.city, c.contactName));
  return (
    <section aria-label="Clients" className={cn(cardClass, "overflow-hidden")}>
      <Toolbar q={q} onQ={setQ} placeholder="Search clients or contacts" />
      {rows.length === 0 ? (
        <div className="border-t border-ac-border p-4">
          {clients.length === 0 ? <EmptyState title="No clients yet">Add a client, then create projects for them.</EmptyState> : <NoMatch title="Nothing matches">Try another search.</NoMatch>}
        </div>
      ) : (
        <ScrollRegion label="Clients table">
          <table aria-label="Clients" className="w-full min-w-[900px] border-t border-ac-border text-[13px]">
            <thead className="bg-ac-surface-2">
              <tr>
                <th scope="col" className={thClass}>Client</th>
                <th scope="col" className={thClass}>Primary contact</th>
                <th scope="col" className={thClass}>Projects</th>
                <th scope="col" className={thClass}>Approved hours</th>
                <th scope="col" className={thClass}>Status</th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const e = byClient.get(c.id)!;
                const t = trend(months.map((m) => ({ month: m, hours: e.months.get(m) ?? 0 })));
                const sub = [c.industry, c.city].filter(Boolean).join(" · ");
                return (
                  <tr key={c.id} className="border-t border-ac-border">
                    <td className={tdClass}>
                      <span className="flex items-center gap-3">
                        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-[11px] font-semibold text-ac-primary-soft-fg">
                          {initials(c.name)}
                        </span>
                        <span className="grid min-w-0">
                          <span className="font-medium text-ac-fg">{c.name}</span>
                          <span className="text-[12px] text-ac-muted">{sub || <span className="font-mono">{c.code}</span>}</span>
                        </span>
                      </span>
                    </td>
                    <td className={tdClass}>
                      {c.contactName ? (
                        <span className="grid">
                          <span className="text-ac-fg">{c.contactName}</span>
                          <span className="text-[12px] text-ac-muted">{[c.contactRole, c.contactPhone].filter(Boolean).join(" · ")}</span>
                        </span>
                      ) : (
                        <span className="text-ac-muted">No contact</span>
                      )}
                    </td>
                    <td className={tdClass}>
                      {e.active.length ? (
                        <span className="grid">
                          <span className="text-ac-fg">{`${e.active.length} active ${e.active.length === 1 ? "project" : "projects"}`}</span>
                          <span className="text-[12px] text-ac-muted">{e.active.map((p) => p.name).join(", ")}</span>
                        </span>
                      ) : (
                        <span className="text-ac-muted">No active projects</span>
                      )}
                    </td>
                    <td className={tdClass}>
                      {Number(c.approvedHours) > 0 ? (
                        <span className="flex items-center gap-3">
                          {data.months && <Spark values={months.map((m) => e.months.get(m) ?? 0)} />}
                          <span className="grid">
                            <span className="font-medium whitespace-nowrap text-ac-fg tabular-nums">{hoursLabel(c.approvedHours)}</span>
                            {t && <span className="text-[12px] whitespace-nowrap text-ac-muted">{t}</span>}
                          </span>
                        </span>
                      ) : (
                        <span className="text-ac-muted">No hours yet</span>
                      )}
                    </td>
                    <td className={tdClass}>
                      <StatusPill status={c.status === "active" ? "active" : "past"} label={c.status === "active" ? "Active" : "Inactive"} />
                    </td>
                    <td className={cn(tdClass, "text-right whitespace-nowrap")}>
                      <span className="inline-flex gap-2">
                        <Link href={`/projects?tab=projects&q=${encodeURIComponent(c.name)}`} aria-label={`View projects for ${c.name}`} className={buttonClass}>
                          View projects
                        </Link>
                        {canEdit && (
                          <button type="button" aria-label={`Edit ${c.name}`} className={buttonClass} onClick={() => onEdit(c)}>
                            <Pencil aria-hidden="true" className="size-4" />
                            Edit
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      <p className="border-t border-ac-border px-4 py-3 text-[13px] text-ac-muted">
        Approved hours are from approved timesheets
        {data.months === null ? ". The monthly trend could not be loaded." : months.length ? `; the trend compares ${formatMonth(months.at(-1)!)} with the month before.` : "."}
      </p>
    </section>
  );
}

/** Approved hours by month as a small line (decorative: the total and the trend are in text). */
function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 60},${22 - (v / max) * 20}`).join(" ");
  return (
    <svg aria-hidden="true" viewBox="0 0 60 24" className="h-6 w-[60px] shrink-0">
      <polyline points={pts} fill="none" strokeWidth={1.5} strokeLinejoin="round" className="stroke-ac-primary" />
    </svg>
  );
}

const formatMonth = (d: string) => new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

// ---- Assignments ----

type AssignmentFilter = "all" | "current" | "ending" | "upcoming" | "ended";
const STATE_PILL = {
  current: { status: "active", label: "Current" },
  ending: { status: "pending", label: "Ending soon" },
  upcoming: { status: "draft", label: "Upcoming" },
  ended: { status: "past", label: "Ended" },
} as const;

function AssignmentsView({
  assignments,
  today,
  canEdit,
  onChange,
  onReassign,
}: {
  assignments: Assignment[];
  today: string;
  canEdit: boolean;
  onChange: (a: Assignment) => void;
  onReassign: (a: Assignment) => void;
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<AssignmentFilter>("all");
  const searched = assignments.filter((a) => matches(q, a.employee.displayName, a.employee.employeeCode, a.project.name, a.project.client.name, a.roleOnProject));
  const fits = (a: Assignment, f: AssignmentFilter) => {
    const s = assignmentState(a, today);
    return f === "all" || s === f || (f === "current" && s === "ending");
  };
  const rows = searched.filter((a) => fits(a, filter));
  const n = (f: AssignmentFilter) => searched.filter((a) => fits(a, f)).length;
  return (
    <section aria-label="Assignments" className={cn(cardClass, "overflow-hidden")}>
      <Toolbar q={q} onQ={setQ} placeholder="Search people or projects">
        <Segment
          label="Show assignments"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All", n: n("all") },
            { value: "current", label: "Current", n: n("current") },
            { value: "ending", label: "Ending in 30 days", n: n("ending") },
            { value: "upcoming", label: "Upcoming", n: n("upcoming") },
            { value: "ended", label: "Ended", n: n("ended") },
          ]}
        />
      </Toolbar>
      {rows.length === 0 ? (
        <div className="border-t border-ac-border p-4">
          {assignments.length === 0 ? (
            <EmptyState title="No assignments yet">People can log time to a project only while they are assigned to it.</EmptyState>
          ) : (
            <NoMatch title="Nothing matches">Try another search or filter.</NoMatch>
          )}
        </div>
      ) : (
        <ScrollRegion label="Assignments table">
          <table aria-label="Assignments" className="w-full min-w-[920px] border-t border-ac-border text-[13px]">
            <thead className="bg-ac-surface-2">
              <tr>
                <th scope="col" className={thClass}>Person</th>
                <th scope="col" className={thClass}>Project</th>
                <th scope="col" className={thClass}>Allocation</th>
                <th scope="col" className={cn(thClass, "w-[190px]")}>Dates</th>
                <th scope="col" className={thClass}>Status</th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const s = assignmentState(a, today);
                const pct = a.endDate && s !== "upcoming" ? Math.min(100, Math.max(0, Math.round((daysFrom(a.startDate, today) / Math.max(1, daysFrom(a.startDate, a.endDate))) * 100))) : null;
                return (
                  <tr key={a.id} className={cn("border-t border-ac-border", s === "ended" && "text-ac-fg-2")}>
                    <td className={tdClass}>
                      <span className="flex items-center gap-3">
                        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-ac-hover text-[11px] font-semibold text-ac-fg-2">
                          {initials(a.employee.displayName)}
                        </span>
                        <span className="grid min-w-0">
                          <span className="font-medium text-ac-fg">{a.employee.displayName}</span>
                          <span className="text-[12px] text-ac-muted">{a.roleOnProject ?? "No role"}</span>
                        </span>
                      </span>
                    </td>
                    <td className={tdClass}>
                      <span className="grid">
                        <span className="text-ac-fg">{a.project.name}</span>
                        <span className="text-[12px] text-ac-muted">{a.project.client.name}</span>
                      </span>
                    </td>
                    <td className={tdClass}>
                      <span className="grid">
                        <span className="font-medium text-ac-fg tabular-nums">{percent(a.allocationPercent)}</span>
                        <span className="text-[12px] text-ac-muted">{allocationSub(a.allocationPercent)}</span>
                      </span>
                    </td>
                    <td className={tdClass}>
                      <span className="grid gap-1">
                        {pct !== null && (
                          <span aria-hidden="true" className="h-1 w-full overflow-hidden rounded-full bg-ac-hover">
                            <span className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full rounded-full", s === "ended" ? "bg-ac-border-strong" : s === "ending" ? "bg-ac-warning" : "bg-ac-primary/70")} style={{ width: `${pct}%` }} />
                          </span>
                        )}
                        <span className={cn("text-[12px]", s === "ending" ? "text-ac-warning" : "text-ac-muted")}>{assignmentSub(a, today)}</span>
                      </span>
                    </td>
                    <td className={tdClass}>
                      <StatusPill status={STATE_PILL[s].status} label={STATE_PILL[s].label} />
                    </td>
                    <td className={cn(tdClass, "text-right")}>
                      {s === "ended" ? (
                        <button type="button" aria-label={`Reassign ${a.employee.displayName}`} className={buttonClass} onClick={() => onReassign(a)}>
                          Reassign
                        </button>
                      ) : (
                        canEdit && (
                          <button type="button" aria-label={`Change ${a.employee.displayName} on ${a.project.name}`} className={buttonClass} onClick={() => onChange(a)}>
                            Change
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      <p className="border-t border-ac-border px-4 py-3 text-[13px] text-ac-muted">People can log time to a project only between their assignment&apos;s dates.</p>
    </section>
  );
}

const daysFrom = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
