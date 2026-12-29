"use client";
// IMP-141: the resource planner (Resources.dc.html; PRJ-006), from GET /resource-planner (IMP-140).
// The header with a month picker (IMP-074: the design shows one fixed month) and the KPIs; the
// allocation card with a legend built from the projects present and a row per person (real column
// headers, the total in text, the bar labelled with its total). "Adjust {name}" (assignment
// managers) opens a 520px drawer that edits through the assignment API only: change an
// allocation, end an assignment, or add one; a change from a date is two steps, end then add.
// Readers get "View" and a read-only drawer. Never a rate. Thresholds are provisional defaults
// until saved, which the note says; their source is on the project settings page (X-32, IMP-427).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChartLine, ChevronLeft, ChevronRight, CircleCheck, Clock, TriangleAlert, Users, UserPlus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, NoAccess, PageHeader, SelectField, TextField, buttonClass, primaryClass, IconTip } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { HkKpi, KpiStrip } from "@/features/helpdesk/helpdesk-parts";
import { initials } from "./directory-logic";
import {
  barLabel,
  legendOf,
  monthLabel,
  monthsBetween,
  segmentName,
  segmentWidths,
  shiftMonth,
  subLine,
  toneOf,
  tonesOf,
  totalText,
  type PlannerData,
  type PlannerRow,
  type Tone,
} from "./planner-logic";
import { createAssignmentKeyed, formatDate, getPmDashboard, getResourcePlanner, listAllAssignments, listAllProjects, listStaffingRequests, updateAssignment, type Assignment, type Project } from "./projects-client";
import { RequestPerson } from "./staffing";
import { Busy } from "@/components/app/busy";

const RANGE = 12;
const BG: Record<Tone, string> = { c1: "bg-ac-c1", c2: "bg-ac-c2", c3: "bg-ac-c3", c4: "bg-ac-c4", c5: "bg-ac-c5", c6: "bg-ac-c6", other: "bg-ac-muted" };
const GRID = "grid grid-cols-[minmax(200px,1.2fr)_minmax(220px,2.4fr)_172px_76px] items-center gap-4 max-[720px]:grid-cols-[minmax(0,1fr)_auto] max-[720px]:gap-x-3 max-[720px]:gap-y-2";

export function ResourcePlanner({
  api,
  today,
  canEdit,
  initialMonth,
  canRequest = false,
}: {
  api: ApiClient;
  today: string;
  canEdit: boolean;
  initialMonth?: string;
  /** The viewer has an employee record, so may manage projects and ask HR for a person (D-61 (d)). */
  canRequest?: boolean;
}) {
  // A month from the address beyond the API's range would 422 and strand the page: open the current one.
  const [month, setMonth] = useState<string | undefined>(initialMonth && Math.abs(monthsBetween(today.slice(0, 7), initialMonth)) <= RANGE ? initialMonth : undefined);
  const [state, reload] = useLoad(() => getResourcePlanner(api, month), [api, month]);
  const [open, setOpen] = useState<PlannerRow | null>(null);
  // UX-C-043: "Request a person" for the projects the viewer manages (the PM dashboard's list; a 403
  // means none). UX-C-044: "Open demand", the open staffing requests, for those who see the queue
  // (projects.assignments.manage); others keep the People figure.
  const [managed] = useLoad(
    (): Promise<Result<{ id: string; code: string; name: string }[]>> =>
      canRequest
        ? getPmDashboard(api).then((r) => (r.kind === "ok" ? { kind: "ok", data: r.data.projects.filter((p) => p.managedByMe).map((p) => ({ id: p.id, code: p.code, name: p.name })) } : r))
        : Promise.resolve({ kind: "forbidden" }),
    [api, canRequest],
  );
  const [demand] = useLoad(
    (): Promise<Result<number>> =>
      canEdit ? listStaffingRequests(api).then((r) => (r.kind === "ok" ? { kind: "ok", data: r.data.data.filter((x) => x.status === "open").length } : r)) : Promise.resolve({ kind: "forbidden" }),
    [api, canEdit],
  );
  useEffect(() => {
    if (state.kind === "signed_out") goToSignIn();
  }, [state.kind]);

  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the resource planner" />;
  if (state.kind === "signed_out") return null;
  if (state.kind === "forbidden")
    return (
      <>
        <PageHeader title="Resource planner" />
        <NoAccess what="the resource planner" />
      </>
    );
  if (state.kind !== "ok") return <ErrorState message="The resource planner could not be loaded. Try again in a moment." onRetry={reload} />;

  const d = state.data;
  const current = today.slice(0, 7);
  const shown = month ?? d.month.month;
  const away = monthsBetween(current, shown);
  return (
    <div className="grid gap-5">
      <Header
        d={d}
        openDemand={demand.kind === "ok" ? demand.data : null}
        action={managed.kind === "ok" ? <RequestPerson api={api} today={today} projects={managed.data} /> : null}
      >
        <IconTip tip="Previous month">
          <button type="button" aria-label="Previous month" className={cn(buttonClass, "w-9 px-0")} disabled={away <= -RANGE} onClick={() => setMonth(shiftMonth(shown, -1))}>
            <ChevronLeft aria-hidden="true" className="size-4" />
          </button>
        </IconTip>
        <span className="min-w-[120px] text-center text-[13px] font-medium text-ac-fg tabular-nums">{monthLabel(shown)}</span>
        <IconTip tip="Next month">
          <button type="button" aria-label="Next month" className={cn(buttonClass, "w-9 px-0")} disabled={away >= RANGE} onClick={() => setMonth(shiftMonth(shown, 1))}>
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        </IconTip>
      </Header>
      <Allocation d={d} canEdit={canEdit} onOpen={setOpen} />
      {open && (
        <AdjustDrawer
          api={api}
          d={d}
          row={open}
          canEdit={canEdit}
          today={today}
          onClose={() => setOpen(null)}
          onSaved={(msg) => {
            setOpen(null);
            // The outcome is a toast (D-68).
            toasts.success({ title: msg });
            reload();
          }}
        />
      )}
    </div>
  );
}

function Header({ d, children, action, openDemand }: { d: PlannerData; children: ReactNode; action?: ReactNode; openDemand: number | null }) {
  const k = d.kpis;
  const s = d.settings;
  return (
    <section aria-labelledby="rp-title" className="overflow-hidden rounded-[14px] border border-ac-border bg-ac-card shadow-xs">
      <div className="flex flex-wrap items-end gap-4 px-5 py-[18px]">
        <div className="grid min-w-0 flex-[1_1_360px] gap-0.5">
          <h1 id="rp-title" className="text-[24px] leading-8 font-semibold tracking-[-.01em] text-ac-fg">
            Resource planner
          </h1>
          <p className="mt-1 text-[13px] text-ac-muted">Who is on which project, at what allocation, for the month. Spot over-allocation and the bench early.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {children}
          {action}
        </div>
      </div>
      <KpiStrip label={`Figures for ${monthLabel(d.month.month)}`}>
        {/* The export's tone icons (Resources script; UX-C-044): circle-check or clock, triangle-alert, chart-line. */}
        <HkKpi
          icon={k.plannedUtilisationPercent !== null && k.plannedUtilisationPercent >= s.targetPercent ? CircleCheck : Clock}
          tone={k.plannedUtilisationPercent !== null && k.plannedUtilisationPercent >= s.targetPercent ? "success" : "warning"}
          label="Planned utilisation"
          value={k.plannedUtilisationPercent === null ? "—" : `${k.plannedUtilisationPercent}%`}
          sub={`Target ${s.targetPercent}%`}
        />
        <HkKpi icon={TriangleAlert} tone="error" label="Over-allocated" value={k.overAllocatedCount} sub={`Above ${s.overAllocatedAbovePercent}%`} subTone={k.overAllocatedCount > 0 ? "error" : undefined} />
        <HkKpi icon={ChartLine} tone="primary" label="On the bench" value={k.benchCount} sub={`Below ${s.benchBelowPercent}% allocated`} />
        {openDemand !== null ? (
          <HkKpi icon={UserPlus} tone="info" label="Open demand" value={openDemand} sub="Staffing requests open" />
        ) : (
          <HkKpi icon={Users} tone="info" label="People" value={k.people} sub={d.scope === "all" ? "Active in the month" : "On your projects"} />
        )}
      </KpiStrip>
    </section>
  );
}

function Allocation({ d, canEdit, onOpen }: { d: PlannerData; canEdit: boolean; onOpen: (r: PlannerRow) => void }) {
  const tones = tonesOf(d.rows);
  const legend = legendOf(d.rows);
  const label = monthLabel(d.month.month);
  return (
    <section aria-labelledby="rp-alloc" className="min-w-0 overflow-hidden rounded-[10px] border border-ac-border bg-ac-card shadow-xs">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-ac-border px-4 py-3.5">
        <h2 id="rp-alloc" className="text-[15px] leading-[22px] font-semibold text-ac-fg">
          {`Allocation · ${label}`}
        </h2>
        <p className="flex-1 text-[12px] whitespace-nowrap text-ac-muted">{`${d.kpis.people} ${d.kpis.people === 1 ? "person" : "people"}`}</p>
        <ul aria-label="Legend" className="flex flex-wrap gap-x-3.5 gap-y-1.5 text-[12px] text-ac-fg-2">
          {[...legend, { label: "Unallocated", tone: null }].map((l) => (
            <li key={l.label} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={cn("size-2 rounded-[3px]", l.tone ? BG[l.tone] : "border border-ac-border bg-ac-surface-2")} />
              {l.label}
            </li>
          ))}
        </ul>
      </div>
      {d.rows.length === 0 ? (
        <p className="px-4 py-5 text-[13px] text-ac-muted">{d.scope === "all" ? `No employees are active in ${label}.` : `No one is on your projects in ${label}.`}</p>
      ) : (
        <div role="table" aria-label="Allocation by person">
          <div role="rowgroup">
            <div role="row" className={cn(GRID, "px-4 py-2 text-[12px] font-medium text-ac-muted max-[720px]:sr-only")}>
              <span role="columnheader">Person</span>
              <span role="columnheader">Allocation</span>
              <span role="columnheader" className="text-right">
                Total
              </span>
              <span role="columnheader" className="text-right">
                Action
              </span>
            </div>
          </div>
          <div role="rowgroup">
            {d.rows.map((r) => {
              const widths = segmentWidths(r);
              const name = r.employee.displayName;
              return (
                <div key={r.employee.id} role="row" className={cn(GRID, "border-t border-ac-border px-4 py-3")}>
                  <span role="cell" className="flex min-w-0 items-center gap-2.5 max-[720px]:col-span-2">
                    <span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center rounded-full bg-ac-primary text-[11px] font-semibold text-ac-primary-fg">
                      {initials(name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold break-words text-ac-fg">{name}</span>
                      <span className="block text-[12px] break-words text-ac-muted">{subLine(r, d.month.month, d.month.workingDays)}</span>
                    </span>
                  </span>
                  <span role="cell" className="max-[720px]:col-span-2">
                    <span role="img" aria-label={barLabel(r)} className="flex h-3.5 gap-0.5 overflow-hidden rounded-[7px] bg-ac-surface-2">
                      {r.segments.map((g, i) => (
                        <span key={`${g.projectId ?? "other"}-${i}`} title={`${segmentName(g)} · ${Math.round(g.percent)}%`} className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full", BG[toneOf(tones, g)])} style={{ width: `${widths[i]}%` }} />
                      ))}
                    </span>
                  </span>
                  <span role="cell" className={cn("text-right text-[13px] font-bold tabular-nums max-[720px]:text-left", r.overAllocated ? "text-ac-error" : r.bench ? "text-ac-warning" : "text-ac-fg")}>
                    {totalText(r)}
                  </span>
                  <span role="cell" className="text-right">
                    <button
                      type="button"
                      aria-label={`${canEdit ? "Adjust" : "View"} ${name}`}
                      className={cn(buttonClass, "h-7 px-2.5 text-[12px] font-semibold")}
                      onClick={() => onOpen(r)}
                    >
                      {canEdit ? "Adjust" : "View"}
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <p className="border-t border-ac-border px-4 py-3 text-[12px] text-ac-muted">
        {`${d.settings.isDefault ? "The target and limits are provisional until your company sets them. " : ""}Planned from assignments: each share is weighted by the person's working days of the month it covers, weekly offs and their branch's holidays left out (${d.month.workingDays} for the company). Timesheets are not used, and rates never appear here.`}
      </p>
    </section>
  );
}

type Mode = { kind: "alloc" | "end"; id: string } | { kind: "add" } | null;

function AdjustDrawer({
  api,
  d,
  row,
  canEdit,
  today,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  d: PlannerData;
  row: PlannerRow;
  canEdit: boolean;
  today: string;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const name = row.employee.displayName;
  const named = new Set(row.segments.flatMap((g) => (g.projectId ? [g.projectId] : [])));
  const other = row.segments.filter((g) => !g.projectId).reduce((s, g) => s + g.percent, 0);
  const [list, reloadList] = useLoad(() => listAllAssignments(api, { employeeId: row.employee.id, from: d.month.start, to: d.month.end }), [api, row.employee.id, d.month.start]);
  const [projects, setProjects] = useState<Project[] | "failed" | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState({ projectId: "", allocation: "", startDate: "", endDate: "", billable: "" });
  const [addErr, setAddErr] = useState<Record<string, string>>({});
  const firstField = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (mode?.kind !== "add" || projects) return;
    void listAllProjects(api).then((r) => setProjects(r.kind === "ok" ? r.data.filter((p) => p.status !== "closed") : "failed"));
  }, [api, mode, projects]);
  useEffect(() => {
    if (mode) firstField.current?.querySelector<HTMLElement>("input, select")?.focus();
  }, [mode]);

  // A refusal sits in the form just used, above its buttons (UX-F-047).
  const alert = problem && (
    <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
      {problem}
    </p>
  );
  const mine = list.kind === "ok" ? list.data.filter((a) => a.employee.id === row.employee.id && named.has(a.project.id)) : [];
  const begin = (m: Mode, v = "") => (setMode(m), setValue(v), setError(null), setProblem(null), setAddErr({}));

  function refused(r: { kind: string; code?: string; fields?: Record<string, string> }): string {
    if (r.kind === "stale") return "Someone changed this assignment a moment ago. Close and open it again to see the latest.";
    if (r.kind === "conflict" && r.code === "overlapping_assignment") return `${name} already has an assignment on this project for some of these dates. End it first, then add the new one.`;
    return failMessage(r as Parameters<typeof failMessage>[0]);
  }

  async function saveAlloc(a: Assignment) {
    const n = Number(value);
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(value.trim()) || n < 1 || n > 100) return setError("Enter 1 to 100.");
    setBusy(true);
    const r = await updateAssignment(api, a.project.id, a.id, a.version, { allocationPercent: value.trim() });
    setBusy(false);
    if (r.kind === "ok") return onSaved("Allocation updated");
    setProblem(refused(r));
  }

  async function saveEnd(a: Assignment) {
    if (!value) return setError("Choose the last day.");
    if (value < a.startDate) return setError(`The last day can't be before ${formatDate(a.startDate)}, when the assignment starts.`);
    setBusy(true);
    const r = await updateAssignment(api, a.project.id, a.id, a.version, { endDate: value });
    setBusy(false);
    if (r.kind === "ok") return onSaved("Assignment ended");
    setProblem(refused(r));
  }

  async function saveAdd() {
    const e: Record<string, string> = {};
    const n = Number(add.allocation);
    if (!add.projectId) e.projectId = "Choose a project.";
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(add.allocation.trim()) || n < 1 || n > 100) e.allocation = "Enter 1 to 100.";
    if (!add.startDate) e.startDate = "Choose the first day.";
    if (add.endDate && add.startDate && add.endDate < add.startDate) e.endDate = "The last day can't be before the first.";
    const project = Array.isArray(projects) ? projects.find((p) => p.id === add.projectId) : undefined;
    const billable = add.billable === "" ? project?.billable : add.billable === "true";
    setAddErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const r = await createAssignmentKeyed(api, add.projectId, {
      employeeId: row.employee.id,
      allocationPercent: add.allocation.trim(),
      startDate: add.startDate,
      ...(add.endDate ? { endDate: add.endDate } : {}),
      billable: billable ?? false,
    });
    setBusy(false);
    if (r.kind === "ok") return onSaved(`${name} added to ${project?.name ?? "the project"}`);
    if (r.kind === "invalid") {
      const f: Record<string, string> = {};
      if (r.fields.allocationPercent) f.allocation = "Enter 1 to 100.";
      if (r.fields.startDate) f.startDate = r.fields.startDate;
      if (r.fields.endDate) f.endDate = r.fields.endDate;
      setAddErr(f);
    }
    setProblem(refused(r));
  }

  const title = canEdit ? `Adjust ${name}` : name;
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[520px]")}>
        <div className="grid gap-1 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{`${monthLabel(d.month.month)} · ${totalText(row)}. ${canEdit ? "Changes apply to the assignment's whole range; to change from a date, end it and add a new one." : "Read only."}`}</DialogDescription>
        </div>
        <div role="region" aria-label={`${title} details`} tabIndex={0} className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-5 py-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset">
          {list.kind === "loading" && <LoadingRows rows={2} label="Loading the assignments" />}
          {list.kind !== "loading" && list.kind !== "ok" && <ErrorState message="The assignments could not be loaded." onRetry={reloadList} />}
          {list.kind === "ok" && (
            <ul className="grid gap-2.5">
              {mine.map((a) => (
                <li key={a.id} className="grid gap-2 rounded-lg border border-ac-border px-3.5 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold break-words text-ac-fg">{a.project.name}</p>
                      <p className="text-[12px] text-ac-muted">
                        {`${a.project.client.name} · ${Number(a.allocationPercent)}% · ${formatDate(a.startDate)} to ${a.endDate ? formatDate(a.endDate) : "open"} · ${a.billable ? "Billable" : "Not billable"}`}
                      </p>
                    </div>
                    {canEdit && !mode && (
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" aria-label={`Change allocation on ${a.project.name}`} className={cn(buttonClass, "h-7 px-2.5 text-[12px]")} onClick={() => begin({ kind: "alloc", id: a.id }, String(Number(a.allocationPercent)))}>
                          Change allocation
                        </button>
                        <button type="button" aria-label={`End assignment on ${a.project.name}`} className={cn(buttonClass, "h-7 px-2.5 text-[12px]")} onClick={() => begin({ kind: "end", id: a.id }, today < a.startDate ? a.startDate : today)}>
                          End assignment
                        </button>
                      </div>
                    )}
                  </div>
                  {mode && "id" in mode && mode.id === a.id && (
                    <div ref={firstField} className="grid gap-2">
                      {mode.kind === "alloc" ? (
                        <TextField label="Allocation (%)" type="number" inputMode="decimal" min={1} max={100} value={value} onChange={(e) => setValue(e.target.value)} error={error ?? undefined} hint="1 to 100. Totals over 100% across projects are allowed and flagged." />
                      ) : (
                        <TextField label="Last day" type="date" value={value} onChange={(e) => setValue(e.target.value)} error={error ?? undefined} hint="Time can't be logged on this project after it." />
                      )}
                      {alert}
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={cn(primaryClass, "h-8 px-3")} disabled={busy} onClick={() => void (mode.kind === "alloc" ? saveAlloc(a) : saveEnd(a))}>
                          <Busy busy={busy} label="Saving…">
                            {mode.kind === "alloc" ? "Save allocation" : "Confirm end"}
                          </Busy>
                        </button>
                        <button type="button" className={cn(buttonClass, "h-8 px-3")} disabled={busy} onClick={() => begin(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
              {other > 0 && (
                <li className="grid gap-0.5 rounded-lg border border-dashed border-ac-border px-3.5 py-3">
                  <p className="text-[13px] font-semibold text-ac-fg">Other projects</p>
                  <p className="text-[12px] text-ac-muted">{`${Math.round(other)}% this month on projects other managers run. Ask them or HR to change it.`}</p>
                </li>
              )}
              {mine.length === 0 && other === 0 && <li className="text-[13px] text-ac-muted">{`${name} has no assignments in ${monthLabel(d.month.month)}.`}</li>}
            </ul>
          )}
          {canEdit && list.kind === "ok" && mode?.kind !== "add" && !mode && (
            <button type="button" className={cn(buttonClass, "h-8 justify-self-start px-3")} onClick={() => begin({ kind: "add" })}>
              Add to project
            </button>
          )}
          {canEdit && mode?.kind === "add" && (
            <div ref={firstField} className="grid gap-3 rounded-lg border border-ac-border px-3.5 py-3">
              <h3 className="text-[13px] font-semibold text-ac-fg">Add to project</h3>
              {projects === "failed" ? (
                <ErrorState message="The projects could not be loaded." onRetry={() => setProjects(null)} />
              ) : (
                <SelectField
                  label="Project"
                  value={add.projectId}
                  onChange={(e) => setAdd((x) => ({ ...x, projectId: e.target.value, billable: "" }))}
                  error={addErr.projectId}
                  options={[{ value: "", label: projects === null ? "Loading projects…" : "Choose a project" }, ...(projects ?? []).map((p) => ({ value: p.id, label: p.name }))]}
                />
              )}
              <TextField label="Allocation (%)" type="number" inputMode="decimal" min={1} max={100} value={add.allocation} onChange={(e) => setAdd((x) => ({ ...x, allocation: e.target.value }))} error={addErr.allocation} />
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField label="From" type="date" value={add.startDate} onChange={(e) => setAdd((x) => ({ ...x, startDate: e.target.value }))} error={addErr.startDate} />
                <TextField label="Until" type="date" value={add.endDate} onChange={(e) => setAdd((x) => ({ ...x, endDate: e.target.value }))} error={addErr.endDate} hint="Empty follows the project end" />
              </div>
              <SelectField
                label="Billing"
                value={add.billable === "" ? String((Array.isArray(projects) ? projects.find((p) => p.id === add.projectId) : undefined)?.billable ?? "") : add.billable}
                onChange={(e) => setAdd((x) => ({ ...x, billable: e.target.value }))}
                hint="Taken from the project; change it for this person if needed."
                options={[
                  { value: "", label: "Choose the project first" },
                  { value: "true", label: "Billable" },
                  { value: "false", label: "Not billable" },
                ]}
              />
              {alert}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={cn(primaryClass, "h-8 px-3")} disabled={busy || !Array.isArray(projects)} onClick={() => void saveAdd()}>
                  <Busy busy={busy} label="Adding…">
                    Add assignment
                  </Busy>
                </button>
                <button type="button" className={cn(buttonClass, "h-8 px-3")} disabled={busy} onClick={() => begin(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
