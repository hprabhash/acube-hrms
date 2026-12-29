"use client";
// A project (12-01, 12-02; PRJ-002, PRJ-003, BR-PRJ-001): its facts, its assignments, and —
// for all-scope billing holders only — the rate in force today for each billable assignment,
// with its history and a Set rate dialog. Assignments never carry rates; rates come from the
// billing endpoints, which refuse everyone else.
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, History, Pencil, Plus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, FormDialog, LoadingRows, SelectField, StatusPill, TextField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { fieldMessage, goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { PersonPicker } from "@/features/employees/person-picker";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  createAssignment,
  formatDate,
  formatMoney,
  getProject,
  listAssignmentRates,
  listAssignments,
  listProjectRatesOn,
  period,
  setAssignmentRate,
  updateAssignment,
  type Assignment,
  type AssignmentRate,
  type Project,
} from "./projects-client";
import { BillablePill, ProjectDialog, ProjectStatusPill } from "./projects";
import { ProjectHours } from "./project-hours";
import { ProjectIncome } from "./income";
import { assignmentConflict, assignmentFieldText } from "./assignment-rules";
import { initials } from "./directory-logic";

export function ProjectDetail({
  api,
  projectId,
  today,
  canManage,
  canAssign,
  canViewRates,
  canSetRates,
  canExportHours = false,
}: {
  api: ApiClient;
  projectId: string;
  today: string;
  canManage: boolean;
  canAssign: boolean;
  canViewRates: boolean;
  canSetRates: boolean;
  /** Z-34c (D-23 (5), D-08): the caller holds timesheets.export. */
  canExportHours?: boolean;
}) {
  const [state, reload] = useLoad(() => getProject(api, projectId), [api, projectId]);
  const [editing, setEditing] = useState(false);
  // The project as saved here, kept with the load it was saved over: the next load replaces it.
  const [edited, setEdited] = useState<{ project: Project; over: typeof state } | null>(null);
  const project = edited && edited.over === state ? edited.project : null;
  // Bumped when assignments change, so the rates (which list billable assignments) reload.
  const [changes, setChanges] = useState(0);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the project" />;
  if (state.kind === "not_found") return <EmptyState title="Project not found">It does not exist, or it is not one of the projects you can see.</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const p = project ?? state.data;
  return (
    <div className="grid gap-6">
      <Link href="/projects" className="inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-ac-link hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        All projects
      </Link>
      <section aria-labelledby="project-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start gap-4 px-5 py-5">
          <span aria-hidden="true" className="grid h-12 min-w-14 shrink-0 place-items-center rounded-lg bg-ac-primary-soft px-2 text-[15px] font-bold text-ac-primary-soft-fg max-sm:hidden">
            {initials(p.name)}
          </span>
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 id="project-h" className="text-[20px] leading-7 font-bold break-words text-ac-fg">
                {p.name}
              </h1>
              <ProjectStatusPill status={p.status} />
              <BillablePill billable={p.billable} />
            </div>
            <p className="text-[13px] text-ac-muted">
              {p.client.name} · <span className="font-mono whitespace-nowrap">{p.code}</span>
            </p>
            {p.description && <p className="mt-1 max-w-[720px] text-[13px] break-words text-ac-fg-2">{p.description}</p>}
          </div>
          {canManage && (
            <button type="button" className={buttonClass} onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" className="size-4" />
              Edit project
            </button>
          )}
        </div>
        <dl className="grid gap-4 border-t border-ac-border px-5 py-4 text-[13px] sm:grid-cols-3">
          <Fact label="Manager" value={p.manager?.displayName ?? "No manager"} />
          <Fact label="Timeline" value={period(p.startDate, p.endDate)} />
          <Fact label="Estimated effort" value={p.estimatedHours ? `${Number(p.estimatedHours).toLocaleString("en-IN")} hours` : "Not set"} />
        </dl>
      </section>
      <Assignments api={api} project={p} canAssign={canAssign} onChanged={() => setChanges((n) => n + 1)} />
      {canViewRates && <Rates api={api} project={p} today={today} canSetRates={canSetRates} changes={changes} />}
      {/* Z-36 (D-26 (8)): the project's income, for billing holders. */}
      {canViewRates && <ProjectIncome api={api} projectId={p.id} today={today} />}
      {/* Z-34a (D-23 (1)): the hours booked, for the project's manager or HR. */}
      <ProjectHours api={api} projectId={p.id} today={today} canExport={canExportHours} />
      {editing && (
        <ProjectDialog
          api={api}
          project={p}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setEdited({ project: saved, over: state });
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-[12px] text-ac-muted">{label}</dt>
      <dd className="font-medium break-words text-ac-fg">{value}</dd>
    </div>
  );
}

// ---- Assignments ----

function Assignments({ api, project, canAssign, onChanged }: { api: ApiClient; project: Project; canAssign: boolean; onChanged: () => void }) {
  const [state, reload] = useLoad(() => listAssignments(api, project.id), [api, project.id]);
  const [edit, setEdit] = useState<{ row?: Assignment } | null>(null);
  return (
    <section aria-labelledby="assign-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ac-border px-5 py-4">
        <div>
          <h2 id="assign-h" className="text-[15px] font-semibold text-ac-fg">
            Assignments
          </h2>
          <p className="text-[13px] text-ac-muted">Who works on the project, for how much of their time, and whether it is billable.</p>
        </div>
        {canAssign && (
          <button type="button" className={primaryClass} onClick={() => setEdit({})}>
            <Plus aria-hidden="true" className="size-4" />
            Assign someone
          </button>
        )}
      </div>
      {state.kind === "loading" ? (
        <div className="p-5">
          <LoadingRows rows={2} label="Loading assignments" />
        </div>
      ) : state.kind !== "ok" ? (
        <div className="p-5">
          <ErrorState message={state.kind === "forbidden" ? "You don't have access to this project's assignments." : failMessage(state)} onRetry={reload} />
        </div>
      ) : state.data.data.length === 0 ? (
        <div className="-mt-px">
          <EmptyState inCard title="Nobody is assigned yet" />
        </div>
      ) : (
        <ScrollRegion label="Assignments, scrollable">
          <table aria-label="Assignments" className="w-full min-w-[760px] border-collapse text-[13px]">
            <thead className="bg-ac-surface-2">
              <tr>
                {["Person", "Role", "Allocation", "Period", "Billing", ""].map((h, i) => (
                  <th key={i} scope="col" className={thClass}>
                    {h || <span className="sr-only">Actions</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ac-border">
              {state.data.data.map((a) => (
                <tr key={a.id}>
                  <td className={tdClass}>
                    <span className="block font-semibold break-words text-ac-fg">{a.employee.displayName}</span>
                    <span className="font-mono text-[12px] text-ac-muted">{a.employee.employeeCode}</span>
                  </td>
                  <td className={cn(tdClass, "break-words text-ac-fg")}>{a.roleOnProject ?? <span className="text-ac-muted">—</span>}</td>
                  <td className={cn(tdClass, "text-ac-fg")}>
                    <Allocation percent={a.allocationPercent} />
                  </td>
                  <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>{period(a.startDate, a.endDate)}</td>
                  <td className={tdClass}>
                    <BillablePill billable={a.billable} />
                  </td>
                  <td className={cn(tdClass, "text-right")}>
                    {canAssign && (
                      <button type="button" className={buttonClass} onClick={() => setEdit({ row: a })}>
                        <Pencil aria-hidden="true" className="size-4" />
                        Edit <span className="sr-only">the assignment of {a.employee.displayName}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {edit && (
        <AssignmentDialog
          api={api}
          project={project}
          row={edit.row}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            reload();
            onChanged();
          }}
        />
      )}
    </section>
  );
}

export function Allocation({ percent }: { percent: string }) {
  const n = Math.min(100, Number(percent));
  return (
    <span className="grid w-28 gap-1">
      <span className="font-medium">{Number(percent)}%</span>
      <span aria-hidden="true" className="h-1.5 rounded-full bg-ac-hover">
        <span className="transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-1.5 rounded-full bg-ac-primary" style={{ width: `${n}%` }} />
      </span>
    </span>
  );
}

const ASSIGN_LABELS: Record<string, string> = {
  employeeId: "Person",
  startDate: "Start date",
  endDate: "End date",
  allocationPercent: "Allocation",
  billable: "Billing",
  roleOnProject: "Role",
};

function AssignmentDialog({ api, project, row, onClose, onSaved }: { api: ApiClient; project: Project; row?: Assignment; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    employeeId: "",
    startDate: "",
    endDate: row?.endDate ?? "",
    allocationPercent: row ? String(Number(row.allocationPercent)) : "",
    // Billable has no default for assignments (BR-PRJ-001): the person adding chooses.
    billable: row ? String(row.billable) : "",
    roleOnProject: row?.roleOnProject ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit() {
    const missing: Record<string, string | undefined> = {};
    if (!row && !f.employeeId) missing.employeeId = "Choose a person.";
    if (!row && !f.startDate) missing.startDate = "Enter a start date.";
    if (!f.allocationPercent.trim()) missing.allocationPercent = "Enter the allocation.";
    if (!f.billable) missing.billable = "Say whether the work is billable.";
    setErrors(missing);
    setProblem(null);
    if (Object.values(missing).some(Boolean)) return;
    setBusy(true);
    const pct = f.allocationPercent.trim();
    const r: Result<Assignment> = row
      ? await updateAssignment(api, project.id, row.id, row.version, {
          endDate: f.endDate || null,
          allocationPercent: pct,
          billable: f.billable === "true",
          roleOnProject: f.roleOnProject.trim() || null,
        })
      : await createAssignment(api, project.id, {
          employeeId: f.employeeId,
          startDate: f.startDate,
          allocationPercent: pct,
          billable: f.billable === "true",
          ...(f.endDate ? { endDate: f.endDate } : {}),
          ...(f.roleOnProject.trim() ? { roleOnProject: f.roleOnProject.trim() } : {}),
        });
    setBusy(false);
    if (r.kind === "ok") return onSaved();
    if (r.kind === "signed_out") return goToSignIn();
    // Z-36 (D-26 (1), (3)): a closed project or a leaver is refused in words.
    if (r.kind === "conflict") return setProblem(assignmentConflict(r.code) ?? "This person is already assigned to the project for some of these dates.");
    if (r.kind === "invalid") {
      const next: Record<string, string | undefined> = {};
      for (const [k, code] of Object.entries(r.fields)) {
        if (!ASSIGN_LABELS[k]) continue;
        next[k] =
          k === "allocationPercent"
            ? "Enter an allocation above 0 and up to 100."
            : k === "endDate" && code === "before_start"
              ? "The end date cannot be before the start date."
              : (assignmentFieldText(code) ?? fieldMessage(code, ASSIGN_LABELS[k]!));
      }
      setErrors(next);
      if (!Object.keys(next).length) setProblem(failMessage(r));
      return;
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={row ? `Edit the assignment of ${row.employee.displayName}` : `Assign someone to ${project.name}`}
      description={row ? `Started ${formatDate(row.startDate)}. Changing billing does not change rates already set.` : "Allocation across projects can add up to more than 100%."}
      submitLabel={row ? "Save changes" : "Assign"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {!row && (
        <PersonPicker
          api={api}
          label="Person"
          findLabel="Find a person"
          value={f.employeeId}
          onChange={(id) => setF({ ...f, employeeId: id })}
          error={errors.employeeId}
          emptyLabel="Choose"
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {!row && <TextField label="Start date" type="date" value={f.startDate} onChange={set("startDate")} error={errors.startDate} />}
        <TextField label="End date (optional)" type="date" value={f.endDate} onChange={set("endDate")} error={errors.endDate} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Allocation (%)" inputMode="decimal" value={f.allocationPercent} onChange={set("allocationPercent")} error={errors.allocationPercent} />
        <SelectField
          label="Billing"
          value={f.billable}
          onChange={set("billable")}
          error={errors.billable}
          options={[
            { value: "", label: "Choose" },
            { value: "true", label: "Billable" },
            { value: "false", label: "Not billable" },
          ]}
        />
      </div>
      <TextField label="Role on the project (optional)" value={f.roleOnProject} maxLength={100} onChange={set("roleOnProject")} error={errors.roleOnProject} />
    </FormDialog>
  );
}

// ---- Billing rates ----

function Rates({ api, project, today, canSetRates, changes }: { api: ApiClient; project: Project; today: string; canSetRates: boolean; changes: number }) {
  const [state, reload] = useLoad(() => listProjectRatesOn(api, project.id, today), [api, project.id, today, changes]);
  const [setting, setSetting] = useState<{ assignmentId: string; name: string } | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  return (
    <section aria-labelledby="rates-h" className={cn(cardClass, "min-w-0")}>
      <div className="border-b border-ac-border px-5 py-4">
        <h2 id="rates-h" className="text-[15px] font-semibold text-ac-fg">
          Billing rates
        </h2>
        <p className="text-[13px] text-ac-muted">Hourly rates in force today, {formatDate(today)}, for billable work. Visible only to people with billing access.</p>
      </div>
      {state.kind === "loading" ? (
        <div className="p-5">
          <LoadingRows rows={2} label="Loading rates" />
        </div>
      ) : state.kind !== "ok" ? (
        <div className="p-5">
          <ErrorState message={state.kind === "forbidden" ? "Billing rates need billing access for all branches." : failMessage(state)} onRetry={reload} />
        </div>
      ) : state.data.length === 0 ? (
        <div className="-mt-px">
          <EmptyState inCard title="No billable work today">{project.billable ? "Billable assignments in force today appear here." : "This project is not billable."}</EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Billing rates, scrollable">
          <table aria-label="Billing rates" className="w-full min-w-[560px] border-collapse text-[13px]">
            <thead className="bg-ac-surface-2">
              <tr>
                {["Person", "Rate today", ""].map((h, i) => (
                  <th key={i} scope="col" className={thClass}>
                    {h || <span className="sr-only">Actions</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ac-border">
              {state.data.map((l) => (
                <tr key={l.assignmentId}>
                  <td className={tdClass}>
                    <span className="block font-semibold text-ac-fg">{l.employee.displayName}</span>
                    <span className="font-mono text-[12px] text-ac-muted">{l.employee.employeeCode}</span>
                  </td>
                  <td className={tdClass}>
                    {l.hourlyRate ? (
                      <span className="font-medium text-ac-fg">{formatMoney(l.hourlyRate)} / hour</span>
                    ) : (
                      <StatusPill status="pending" label="No rate: earns nothing" />
                    )}
                  </td>
                  <td className={cn(tdClass, "text-right")}>
                    <span className="inline-flex flex-wrap justify-end gap-2">
                      <button type="button" className={buttonClass} aria-expanded={history === l.assignmentId} onClick={() => setHistory(history === l.assignmentId ? null : l.assignmentId)}>
                        <History aria-hidden="true" className="size-4" />
                        History <span className="sr-only">of {l.employee.displayName}</span>
                      </button>
                      {canSetRates && (
                        <button type="button" className={buttonClass} onClick={() => setSetting({ assignmentId: l.assignmentId, name: l.employee.displayName })}>
                          Set rate <span className="sr-only">for {l.employee.displayName}</span>
                        </button>
                      )}
                    </span>
                    {history === l.assignmentId && <RateHistory api={api} projectId={project.id} assignmentId={l.assignmentId} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {setting && (
        <RateDialog
          api={api}
          projectId={project.id}
          target={setting}
          today={today}
          onClose={() => setSetting(null)}
          onSaved={() => {
            setSetting(null);
            setHistory(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

function RateHistory({ api, projectId, assignmentId }: { api: ApiClient; projectId: string; assignmentId: string }) {
  const [state] = useLoad(() => listAssignmentRates(api, projectId, assignmentId), [api, projectId, assignmentId]);
  // Two lines of the list's shape while it loads (UX-F-044).
  if (state.kind === "loading")
    return (
      <div role="status" aria-label="Loading history" className="mt-2 grid gap-1.5">
        <span aria-hidden="true" className="ac-shimmer h-3 w-3/5 rounded" />
        <span aria-hidden="true" className="ac-shimmer h-3 w-2/5 rounded" />
      </div>
    );
  if (state.kind !== "ok") return <p className="mt-2 text-left text-[12px] text-ac-error">{failMessage(state)}</p>;
  if (state.data.length === 0) return <p className="mt-2 text-left text-[12px] text-ac-muted">No rates set yet.</p>;
  return (
    <ul aria-label="Rate history" className="mt-2 grid gap-1 text-left text-[12px]">
      {state.data.map((r: AssignmentRate) => (
        <li key={r.id} className="flex flex-wrap justify-between gap-3 rounded-md bg-ac-surface-2 px-2 py-1">
          <span className="text-ac-muted">{period(r.effectiveFrom, r.effectiveTo ? previousDay(r.effectiveTo) : null)}</span>
          <span className="font-medium text-ac-fg">{formatMoney(r.hourlyRate)} / hour</span>
        </li>
      ))}
    </ul>
  );
}

/** Rates end on their effective-to date exclusive; people read the last day they applied. */
function previousDay(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, day! - 1));
  return t.toISOString().slice(0, 10);
}

function RateDialog({
  api,
  projectId,
  target,
  today,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  projectId: string;
  target: { assignmentId: string; name: string };
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({ effectiveFrom: today, amount: "", currency: "INR" });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: k === "currency" ? e.target.value.toUpperCase() : e.target.value });
  async function submit() {
    const missing: Record<string, string | undefined> = {};
    if (!f.effectiveFrom) missing.effectiveFrom = "Enter the date the rate starts.";
    if (!f.amount.trim()) missing.amount = "Enter the hourly rate.";
    if (!/^[A-Z]{3}$/.test(f.currency)) missing.currency = "Enter a 3-letter currency code.";
    setErrors(missing);
    setProblem(null);
    if (Object.values(missing).some(Boolean)) return;
    setBusy(true);
    const r = await setAssignmentRate(api, projectId, target.assignmentId, { effectiveFrom: f.effectiveFrom, hourlyRate: { amount: f.amount.trim(), currency: f.currency } });
    setBusy(false);
    if (r.kind === "ok") return onSaved();
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict")
      return setProblem(
        r.code === "not_billable"
          ? "Rates are set only on billable assignments of billable projects."
          : "A rate already starts on or after this date. Choose a later date.",
      );
    if (r.kind === "invalid") {
      const next = {
        amount: r.fields["hourlyRate/amount"] ? "Enter a rate above 0, with up to 2 decimal places." : undefined,
        currency: r.fields["hourlyRate/currency"] ? "Enter a 3-letter currency code." : undefined,
      };
      setErrors(next);
      if (!next.amount && !next.currency) setProblem(failMessage(r));
      return;
    }
    setProblem(failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Set a rate for ${target.name}`}
      description="The current rate ends the day the new one starts."
      submitLabel="Set rate"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Starts on" type="date" value={f.effectiveFrom} onChange={set("effectiveFrom")} error={errors.effectiveFrom} />
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <TextField label="Hourly rate" inputMode="decimal" value={f.amount} onChange={set("amount")} error={errors.amount} />
        <TextField label="Currency" maxLength={3} value={f.currency} onChange={set("currency")} error={errors.currency} />
      </div>
    </FormDialog>
  );
}
