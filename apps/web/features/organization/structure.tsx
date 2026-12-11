"use client";
// Organisation · branches, departments and designations (02-02, 02-03; ORG-004 to ORG-006).
// Lists come from the API; people with organization.structure.manage add and edit records.
// Each edit sends the row's version as If-Match, so a change made meanwhile is refused.
import { useMemo, useState } from "react";
import { Building2, Pencil, Plus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, StatusPill, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  createBranch,
  createDepartment,
  createDesignation,
  listBranches,
  listDepartments,
  listDesignations,
  updateBranch,
  updateDepartment,
  updateDesignation,
  type Branch,
  type Department,
  type Designation,
} from "./org-client";
import { RecordEditor, optional, type FieldSpec, type Values } from "./record-editor";

export type StructureTab = "branches" | "departments" | "designations";

const STATUS_FIELD: FieldSpec = {
  name: "status",
  label: "Status",
  kind: "select",
  createOnly: false,
  options: [
    { value: "active", label: "Active" },
    { value: "inactive", label: "Inactive" },
  ],
  hint: "Inactive records stay on past records but cannot be chosen for new ones.",
};

type Edit<T> = { mode: "add" } | { mode: "edit"; row: T } | null;

function useEditor<T>() {
  const [edit, setEdit] = useState<Edit<T>>(null);
  return { edit, add: () => setEdit({ mode: "add" }), change: (row: T) => setEdit({ mode: "edit", row }), close: () => setEdit(null) };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function Toolbar({ count, noun, canManage, onAdd }: { count: number; noun: string; canManage: boolean; onAdd: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-[13px] text-ac-muted">
        {count} {count === 1 ? noun : noun.endsWith("h") ? `${noun}es` : `${noun}s`}
      </p>
      {canManage && (
        <button type="button" className={primaryClass} onClick={onAdd}>
          <Plus aria-hidden="true" className="size-4" />
          Add {noun}
        </button>
      )}
    </div>
  );
}

export function BranchesPanel({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => listBranches(api), [api]);
  const ed = useEditor<Branch>();
  const fields: FieldSpec[] = [
    { name: "code", label: "Code", required: true, maxLength: 20, upper: true, createOnly: true, hint: "Up to 20 capital letters, digits, - or _. Cannot change later." },
    { name: "name", label: "Name", required: true, maxLength: 200 },
    { name: "city", label: "City", maxLength: 100 },
    { name: "state", label: "State", maxLength: 100, hint: "The state decides which state rules apply to the branch, such as Professional Tax." },
    STATUS_FIELD,
  ];
  if (state.kind === "loading") return <LoadingRows label="Loading branches" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const editing = ed.edit?.mode === "edit";
  const row = ed.edit?.mode === "edit" ? ed.edit.row : undefined;
  return (
    <div className="grid gap-4">
      <Toolbar count={state.data.length} noun="branch" canManage={canManage} onAdd={ed.add} />
      {state.data.length === 0 ? (
        <EmptyState title="No branches yet">Add the offices and sites where people work.</EmptyState>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4" aria-label="Branches">
          {state.data.map((b) => (
            <li key={b.id} className={cn(cardClass, "grid content-start")}>
              <div className="flex items-start gap-3 p-4">
                <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-[13px] font-bold text-ac-primary-soft-fg">
                  {initials(b.name)}
                </span>
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <h3 className="text-[15px] font-semibold break-words text-ac-fg">{b.name}</h3>
                  <p className="text-[13px] break-words text-ac-muted">{[b.city, b.state].filter(Boolean).join(", ") || "No location"}</p>
                </div>
                <StatusPill status={b.status} />
              </div>
              <dl className="grid gap-2 border-t border-ac-border px-4 py-3 text-[13px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-ac-muted">Code</dt>
                  <dd className="font-mono font-medium break-all text-ac-fg">{b.code}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ac-muted">State</dt>
                  <dd className="text-right font-medium text-ac-fg">{b.state ?? "Not set"}</dd>
                </div>
              </dl>
              {canManage && (
                <div className="flex justify-end border-t border-ac-border px-4 py-3">
                  <button type="button" className={buttonClass} onClick={() => ed.change(b)}>
                    <Pencil aria-hidden="true" className="size-4" />
                    Edit branch <span className="sr-only">{b.name}</span>
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <RecordEditor<Branch>
        open={ed.edit !== null}
        onOpenChange={(o) => !o && ed.close()}
        title={editing ? `Edit ${row?.name}` : "Add branch"}
        submitLabel={editing ? "Save changes" : "Add branch"}
        fields={editing ? fields : fields.filter((f) => f.name !== "status")}
        editing={editing}
        conflictField="code"
        initial={row ? { code: row.code, name: row.name, city: row.city ?? "", state: row.state ?? "", status: row.status } : { code: "", name: "", city: "", state: "" }}
        save={(v: Values) =>
          row
            ? updateBranch(api, row.id, row.version, {
                name: v.name!.trim(),
                city: optional(v.city, true),
                state: optional(v.state, true),
                status: v.status as Branch["status"],
              })
            : createBranch(api, { code: v.code!.trim(), name: v.name!.trim(), city: optional(v.city, false) ?? undefined, state: optional(v.state, false) ?? undefined })
        }
        onSaved={reload}
      />
    </div>
  );
}

export function DepartmentsPanel({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => listDepartments(api), [api]);
  const ed = useEditor<Department>();
  const names = useMemo(() => new Map(state.kind === "ok" ? state.data.map((d) => [d.id, d.name]) : []), [state]);
  if (state.kind === "loading") return <LoadingRows label="Loading departments" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const editing = ed.edit?.mode === "edit";
  const row = ed.edit?.mode === "edit" ? ed.edit.row : undefined;
  // Active departments, plus the current parent even if it was deactivated since, so the
  // form shows (and keeps) what the record holds.
  const parents = state.data.filter((d) => d.id !== row?.id && (d.status === "active" || d.id === row?.parentDepartmentId));
  const fields: FieldSpec[] = [
    { name: "name", label: "Name", required: true, maxLength: 200 },
    {
      name: "parentDepartmentId",
      label: "Part of",
      kind: "select",
      options: [{ value: "", label: "No parent (top level)" }, ...parents.map((d) => ({ value: d.id, label: d.status === "active" ? d.name : `${d.name} (inactive)` }))],
    },
    ...(editing ? [STATUS_FIELD] : []),
  ];
  // Top-level departments first, each followed by its sub-departments.
  const ordered = [...state.data].sort((a, b) => {
    const ka = (a.parentDepartmentId ? `${names.get(a.parentDepartmentId) ?? ""}\u0001` : "") + a.name;
    const kb = (b.parentDepartmentId ? `${names.get(b.parentDepartmentId) ?? ""}\u0001` : "") + b.name;
    return ka.localeCompare(kb);
  });
  return (
    <div className="grid gap-4">
      <Toolbar count={state.data.length} noun="department" canManage={canManage} onAdd={ed.add} />
      {state.data.length === 0 ? (
        <EmptyState title="No departments yet">Add departments to group people for approvals and reports.</EmptyState>
      ) : (
        <RecordTable
          caption="Departments"
          headings={["Department", "Part of", "Status"]}
          rows={ordered.map((d) => ({
            id: d.id,
            name: d.name,
            cells: [d.parentDepartmentId ? (names.get(d.parentDepartmentId) ?? "Unknown") : "Top level", <StatusPill key="s" status={d.status} />],
            onEdit: canManage ? () => ed.change(d) : undefined,
          }))}
        />
      )}
      <RecordEditor<Department>
        open={ed.edit !== null}
        onOpenChange={(o) => !o && ed.close()}
        title={editing ? `Edit ${row?.name}` : "Add department"}
        submitLabel={editing ? "Save changes" : "Add department"}
        fields={fields}
        editing={editing}
        conflictField="name"
        initial={row ? { name: row.name, parentDepartmentId: row.parentDepartmentId ?? "", status: row.status } : { name: "", parentDepartmentId: "" }}
        save={(v: Values) =>
          row
            ? updateDepartment(api, row.id, row.version, {
                name: v.name!.trim(),
                parentDepartmentId: v.parentDepartmentId || null,
                status: v.status as Department["status"],
              })
            : createDepartment(api, { name: v.name!.trim(), ...(v.parentDepartmentId ? { parentDepartmentId: v.parentDepartmentId } : {}) })
        }
        onSaved={reload}
      />
    </div>
  );
}

export function DesignationsPanel({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => listDesignations(api), [api]);
  const ed = useEditor<Designation>();
  if (state.kind === "loading") return <LoadingRows label="Loading designations" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const editing = ed.edit?.mode === "edit";
  const row = ed.edit?.mode === "edit" ? ed.edit.row : undefined;
  const fields: FieldSpec[] = [{ name: "name", label: "Name", required: true, maxLength: 200 }, ...(editing ? [STATUS_FIELD] : [])];
  return (
    <div className="grid gap-4">
      <Toolbar count={state.data.length} noun="designation" canManage={canManage} onAdd={ed.add} />
      {state.data.length === 0 ? (
        <EmptyState title="No designations yet">Add the job titles people hold.</EmptyState>
      ) : (
        <RecordTable
          caption="Designations"
          headings={["Designation", "Status"]}
          rows={[...state.data]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((d) => ({ id: d.id, name: d.name, cells: [<StatusPill key="s" status={d.status} />], onEdit: canManage ? () => ed.change(d) : undefined }))}
        />
      )}
      <RecordEditor<Designation>
        open={ed.edit !== null}
        onOpenChange={(o) => !o && ed.close()}
        title={editing ? `Edit ${row?.name}` : "Add designation"}
        submitLabel={editing ? "Save changes" : "Add designation"}
        fields={fields}
        editing={editing}
        conflictField="name"
        initial={row ? { name: row.name, status: row.status } : { name: "" }}
        save={(v: Values) =>
          row
            ? updateDesignation(api, row.id, row.version, { name: v.name!.trim(), status: v.status as Designation["status"] })
            : createDesignation(api, { name: v.name!.trim() })
        }
        onSaved={reload}
      />
    </div>
  );
}

function RecordTable({
  caption,
  headings,
  rows,
}: {
  caption: string;
  headings: string[];
  rows: { id: string; name: string; cells: React.ReactNode[]; onEdit?: () => void }[];
}) {
  const editable = rows.some((r) => r.onEdit);
  return (
    <div className={cn(cardClass, "overflow-x-auto")}>
      <table className="w-full min-w-[480px] border-collapse text-left text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-ac-border text-[12px] text-ac-muted">
            {headings.map((h) => (
              <th key={h} scope="col" className="px-4 py-2.5 font-medium">
                {h}
              </th>
            ))}
            {editable && (
              <th scope="col" className="px-4 py-2.5">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-ac-border last:border-0">
              <th scope="row" className="px-4 py-3 font-semibold text-ac-fg">
                <span className="flex items-center gap-2">
                  <Building2 aria-hidden="true" className="size-4 shrink-0 text-ac-muted" />
                  {r.name}
                </span>
              </th>
              {r.cells.map((c, i) => (
                <td key={i} className="px-4 py-3 text-ac-fg-2">
                  {c}
                </td>
              ))}
              {editable && (
                <td className="px-4 py-2 text-right">
                  {r.onEdit && (
                    <button type="button" className={buttonClass} onClick={r.onEdit} aria-label={`Edit ${r.name}`}>
                      <Pencil aria-hidden="true" className="size-4" />
                      Edit
                    </button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
