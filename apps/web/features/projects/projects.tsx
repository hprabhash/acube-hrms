"use client";
// Projects (12-02; PRJ-001): the status and billing pills and the project dialog used on a
// project's page. People with projects.master.manage edit; with project scope (a branch-limited
// grant) only the projects they manage. Each edit sends the row's version as If-Match. The
// projects and clients lists are in directory.tsx (IMP-134).
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { FormDialog, SelectField, StatusPill, TextField } from "@/components/app/kit";
import { fieldMessage, goToSignIn } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { PersonPicker } from "@/features/employees/person-picker";
import { createProject, listClients, updateProject, type Project, type ProjectStatus } from "./projects-client";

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

type Choice = { value: string; label: string };

/** Active clients, for the project form. The manager is found with the person picker (KL-81). */
function useChoices(api: ApiClient) {
  const [clients, setClients] = useState<Choice[] | null>(null);
  useEffect(() => {
    let live = true;
    void listClients(api).then((r) => live && setClients(r.kind === "ok" ? r.data.data.filter((c) => c.status === "active").map((c) => ({ value: c.id, label: `${c.name} · ${c.code}` })) : []));
    return () => {
      live = false;
    };
  }, [api]);
  return { clients };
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
  const { clients } = useChoices(api);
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
      <PersonPicker
        api={api}
        label="Manager"
        findLabel="Find a manager"
        value={f.managerEmployeeId}
        onChange={(id) => setF({ ...f, managerEmployeeId: id })}
        error={errors.managerEmployeeId}
        emptyLabel="No manager"
        keep={project?.manager ? [{ value: project.manager.id, label: project.manager.displayName }] : []}
      />
      <div className="grid gap-4 sm:grid-cols-2">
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
