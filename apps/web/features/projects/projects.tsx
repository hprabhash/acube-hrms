"use client";
// Clients & projects (12-01; PRJ-001, PRJ-002): the projects table with status filters and a
// New project dialog, and the clients list. People with projects.master.manage add and edit;
// with project scope (a branch-limited grant) they see and change only the projects they
// manage, and clients need all scope (IMP-064). Each edit sends the row's version as If-Match.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Pencil, Plus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, FormDialog, LoadingRows, SelectField, StatusPill, TextField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { fieldMessage, goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listEmployees } from "@/features/employees/employees-client";
import { RecordEditor, type FieldSpec, type Values } from "@/features/organization/record-editor";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  createClient,
  createProject,
  listClients,
  listProjects,
  period,
  updateClient,
  updateProject,
  type Client,
  type Project,
  type ProjectStatus,
} from "./projects-client";

export const PROJECT_STATUS: { value: ProjectStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "on_hold", label: "On hold" },
  { value: "closed", label: "Closed" },
];

export function ProjectStatusPill({ status }: { status: ProjectStatus }) {
  return <StatusPill status={status === "on_hold" ? "pending" : status === "closed" ? "past" : status} label={PROJECT_STATUS.find((s) => s.value === status)?.label} />;
}

export function BillablePill({ billable }: { billable: boolean }) {
  return <StatusPill status={billable ? "approved" : "past"} label={billable ? "Billable" : "Not billable"} />;
}

// ---- Projects ----

export function ProjectsPanel({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [status, setStatus] = useState<ProjectStatus | "all">("all");
  const [state, reload] = useLoad(() => listProjects(api, status === "all" ? {} : { status }), [api, status]);
  const [adding, setAdding] = useState(false);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Show projects" className="inline-flex flex-wrap gap-1 rounded-lg border border-ac-border bg-ac-card p-1">
          {[{ value: "all" as const, label: "All" }, ...PROJECT_STATUS].map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={status === s.value}
              onClick={() => setStatus(s.value)}
              className={cn(
                "h-8 rounded-md px-3 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                status === s.value ? "bg-ac-primary-soft font-semibold text-ac-primary-soft-fg" : "text-ac-muted hover:text-ac-fg",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        {canManage && (
          <button type="button" className={primaryClass} onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" className="size-4" />
            New project
          </button>
        )}
      </div>
      {state.kind === "loading" ? (
        <LoadingRows label="Loading projects" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <EmptyState title={status === "all" ? "No projects yet" : "No projects with this status"}>
          Projects organise who works for which client, and later their timesheets.
        </EmptyState>
      ) : (
        <section className={cn(cardClass, "min-w-0")}>
          <ScrollRegion label="Projects, scrollable">
            <table aria-label="Projects" className="w-full min-w-[820px] border-collapse text-[13px]">
              <thead className="bg-ac-surface-2">
                <tr>
                  {["Project", "Manager", "Timeline", "Billing", "Status", ""].map((h, i) => (
                    <th key={i} scope="col" className={thClass}>
                      {h || <span className="sr-only">Actions</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ac-border">
                {state.data.data.map((p) => (
                  <tr key={p.id}>
                    <td className={tdClass}>
                      <div className="flex items-center gap-3">
                        <span aria-hidden="true" className="grid h-8 min-w-10 shrink-0 place-items-center rounded-md bg-ac-primary-soft px-1.5 font-mono text-[11px] font-bold text-ac-primary-soft-fg">
                          {p.code.slice(0, 4)}
                        </span>
                        <div className="grid min-w-0">
                          <span className="font-semibold break-words text-ac-fg">{p.name}</span>
                          <span className="text-[12px] break-words text-ac-muted">
                            {p.client.name} · <span className="font-mono">{p.code}</span>
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className={cn(tdClass, "text-ac-fg")}>{p.manager?.displayName ?? <span className="text-ac-muted">No manager</span>}</td>
                    <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>
                      {period(p.startDate, p.endDate)}
                      {p.estimatedHours && <span className="block text-[12px] text-ac-muted">Budget {Number(p.estimatedHours).toLocaleString("en-IN")} h</span>}
                    </td>
                    <td className={tdClass}>
                      <BillablePill billable={p.billable} />
                    </td>
                    <td className={tdClass}>
                      <ProjectStatusPill status={p.status} />
                    </td>
                    <td className={cn(tdClass, "text-right")}>
                      <Link href={`/projects/${p.id}`} className={buttonClass}>
                        Open <span className="sr-only">{p.name}</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
          <p className="border-t border-ac-border px-4 py-3 text-[13px] text-ac-muted">
            Showing {state.data.data.length} {state.data.data.length === 1 ? "project" : "projects"}
            {state.data.nextCursor ? " (the first 50)" : ""}
          </p>
        </section>
      )}
      {adding && <ProjectDialog api={api} onClose={() => setAdding(false)} onSaved={(p) => window.location.assign(`/projects/${p.id}`)} />}
    </div>
  );
}

type Choice = { value: string; label: string };

/** Active clients and the first 100 people of the directory, for the project form. */
function useChoices(api: ApiClient) {
  const [clients, setClients] = useState<Choice[] | null>(null);
  const [people, setPeople] = useState<Choice[] | null | "none">(null);
  useEffect(() => {
    let live = true;
    void listClients(api).then((r) => live && setClients(r.kind === "ok" ? r.data.data.filter((c) => c.status === "active").map((c) => ({ value: c.id, label: `${c.name} · ${c.code}` })) : []));
    void listEmployees(api, { limit: 100 }).then(
      (r) => live && setPeople(r.kind === "ok" ? r.data.data.map((p) => ({ value: p.id, label: `${p.displayName} · ${p.employeeCode}` })) : "none"),
    );
    return () => {
      live = false;
    };
  }, [api]);
  return { clients, people };
}

const PROJECT_LABELS: Record<string, string> = {
  clientId: "Client",
  code: "Code",
  name: "Name",
  description: "Description",
  managerEmployeeId: "Manager",
  estimatedHours: "Estimated hours",
  startDate: "Start date",
  endDate: "End date",
};

/** Adds a project, or edits one (code, client and start date are fixed once created). */
export function ProjectDialog({ api, project, onClose, onSaved }: { api: ApiClient; project?: Project; onClose: () => void; onSaved: (p: Project) => void }) {
  const { clients, people } = useChoices(api);
  const [f, setF] = useState({
    clientId: "",
    code: "",
    name: project?.name ?? "",
    description: project?.description ?? "",
    managerEmployeeId: project?.manager?.id ?? "",
    billable: project ? String(project.billable) : "false",
    estimatedHours: project?.estimatedHours ?? "",
    startDate: "",
    endDate: project?.endDate ?? "",
    status: project?.status ?? "active",
  });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit() {
    const missing: Record<string, string | undefined> = {};
    if (!f.name.trim()) missing.name = "Enter a name.";
    if (!project) {
      if (!f.clientId) missing.clientId = "Choose a client.";
      if (!f.code.trim()) missing.code = "Enter a code.";
      if (!f.startDate) missing.startDate = "Enter a start date.";
    }
    setErrors(missing);
    setProblem(null);
    if (Object.values(missing).some(Boolean)) return;
    setBusy(true);
    const hours = f.estimatedHours.trim();
    const r: Result<Project> = project
      ? await updateProject(api, project.id, project.version, {
          name: f.name.trim(),
          description: f.description.trim() || null,
          managerEmployeeId: f.managerEmployeeId || null,
          billable: f.billable === "true",
          estimatedHours: hours || null,
          endDate: f.endDate || null,
          status: f.status as ProjectStatus,
        })
      : await createProject(api, {
          clientId: f.clientId,
          code: f.code.trim(),
          name: f.name.trim(),
          startDate: f.startDate,
          billable: f.billable === "true",
          ...(f.description.trim() ? { description: f.description.trim() } : {}),
          ...(f.managerEmployeeId ? { managerEmployeeId: f.managerEmployeeId } : {}),
          ...(hours ? { estimatedHours: hours } : {}),
          ...(f.endDate ? { endDate: f.endDate } : {}),
        });
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict") return setErrors({ code: "Another project already uses this code." });
    if (r.kind === "invalid") {
      const next: Record<string, string | undefined> = {};
      for (const [k, code] of Object.entries(r.fields)) {
        if (PROJECT_LABELS[k]) next[k] = k === "endDate" && code === "before_start" ? "The end date cannot be before the start date." : fieldMessage(code, PROJECT_LABELS[k]!);
      }
      setErrors(next);
      if (!Object.keys(next).length) setProblem(failMessage(r));
      return;
    }
    setProblem(r.kind === "forbidden" ? "You can add or change only projects you manage. Choose yourself as the manager, or ask an administrator." : failMessage(r));
  }

  const managerOptions: Choice[] = [
    { value: "", label: "No manager" },
    ...(project?.manager && Array.isArray(people) && !people.some((p) => p.value === project.manager!.id)
      ? [{ value: project.manager.id, label: project.manager.displayName }]
      : []),
    ...(Array.isArray(people) ? people : []),
  ];
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={project ? `Edit ${project.name}` : "New project"}
      description={project ? "The code, client and start date stay as they are." : "New projects are not billable unless you say so."}
      submitLabel={project ? "Save changes" : "Create project"}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {!project && (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Client"
            value={f.clientId}
            onChange={set("clientId")}
            error={errors.clientId}
            options={[{ value: "", label: clients === null ? "Loading…" : clients.length ? "Choose" : "No active clients" }, ...(clients ?? [])]}
          />
          <TextField
            label="Code"
            value={f.code}
            maxLength={20}
            autoComplete="off"
            onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })}
            error={errors.code}
            hint="Up to 20 capital letters, digits, - or _. Cannot change later."
          />
        </div>
      )}
      <TextField label="Name" value={f.name} maxLength={200} onChange={set("name")} error={errors.name} />
      <TextField label="Description (optional)" value={f.description} maxLength={4000} onChange={set("description")} error={errors.description} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Manager"
          value={f.managerEmployeeId}
          onChange={set("managerEmployeeId")}
          error={errors.managerEmployeeId}
          hint={people === "none" ? "Choosing a manager needs access to the employee directory." : "The first 100 people in the directory"}
          options={managerOptions}
        />
        <SelectField
          label="Billing"
          value={f.billable}
          onChange={set("billable")}
          options={[
            { value: "false", label: "Not billable" },
            { value: "true", label: "Billable" },
          ]}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {!project && <TextField label="Start date" type="date" value={f.startDate} onChange={set("startDate")} error={errors.startDate} />}
        <TextField label="End date (optional)" type="date" value={f.endDate} onChange={set("endDate")} error={errors.endDate} />
        <TextField label="Estimated hours (optional)" inputMode="decimal" value={f.estimatedHours} onChange={set("estimatedHours")} error={errors.estimatedHours} />
      </div>
      {project && <SelectField label="Status" value={f.status} onChange={set("status")} options={PROJECT_STATUS} />}
    </FormDialog>
  );
}

// ---- Clients ----

export function ClientsPanel({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => listClients(api), [api]);
  const [edit, setEdit] = useState<{ row?: Client } | null>(null);
  const fields: FieldSpec[] = [
    { name: "code", label: "Code", required: true, maxLength: 20, upper: true, createOnly: true, hint: "Up to 20 capital letters, digits, - or _. Cannot change later." },
    { name: "name", label: "Name", required: true, maxLength: 200 },
    {
      name: "status",
      label: "Status",
      kind: "select",
      options: [
        { value: "active", label: "Active" },
        { value: "inactive", label: "Inactive" },
      ],
      hint: "Inactive clients stay on their projects but cannot be chosen for new ones.",
    },
  ];
  if (state.kind === "loading") return <LoadingRows label="Loading clients" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const row = edit?.row;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-ac-muted">
          {state.data.data.length} {state.data.data.length === 1 ? "client" : "clients"}
        </p>
        {canManage && (
          <button type="button" className={primaryClass} onClick={() => setEdit({})}>
            <Plus aria-hidden="true" className="size-4" />
            Add client
          </button>
        )}
      </div>
      {state.data.data.length === 0 ? (
        <EmptyState title="No clients yet">Add the companies you deliver projects for, and an internal client for your own work.</EmptyState>
      ) : (
        <section className={cn(cardClass, "min-w-0")}>
          <ScrollRegion label="Clients, scrollable">
            <table aria-label="Clients" className="w-full min-w-[520px] border-collapse text-[13px]">
              <thead className="bg-ac-surface-2">
                <tr>
                  {["Client", "Code", "Status", ""].map((h, i) => (
                    <th key={i} scope="col" className={thClass}>
                      {h || <span className="sr-only">Actions</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ac-border">
                {state.data.data.map((c) => (
                  <tr key={c.id}>
                    <td className={cn(tdClass, "font-semibold break-words text-ac-fg")}>{c.name}</td>
                    <td className={cn(tdClass, "font-mono text-ac-fg")}>{c.code}</td>
                    <td className={tdClass}>
                      <StatusPill status={c.status} />
                    </td>
                    <td className={cn(tdClass, "text-right")}>
                      {canManage && (
                        <button type="button" className={buttonClass} onClick={() => setEdit({ row: c })}>
                          <Pencil aria-hidden="true" className="size-4" />
                          Edit <span className="sr-only">{c.name}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </section>
      )}
      <RecordEditor<Client>
        open={edit !== null}
        onOpenChange={(o) => !o && setEdit(null)}
        title={row ? `Edit ${row.name}` : "Add client"}
        submitLabel={row ? "Save changes" : "Add client"}
        fields={row ? fields : fields.filter((x) => x.name !== "status")}
        editing={!!row}
        conflictField="code"
        codeTaken="Another client already uses this code."
        initial={row ? { code: row.code, name: row.name, status: row.status } : { code: "", name: "" }}
        save={(v: Values) =>
          row
            ? updateClient(api, row.id, row.version, { name: v.name!.trim(), status: v.status as Client["status"] })
            : createClient(api, { code: v.code!.trim(), name: v.name!.trim() })
        }
        onSaved={reload}
      />
    </div>
  );
}
