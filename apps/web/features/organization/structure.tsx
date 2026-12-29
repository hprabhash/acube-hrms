"use client";
// Organisation · branches, departments, designations and grades (02-02, 02-03; ORG-004 to ORG-006;
// grades IMP-145).
// Lists come from the API; people with organization.structure.manage add and edit records.
// Each edit sends the row's version as If-Match, so a change made meanwhile is refused.
import Link from "next/link";
import { useMemo, useState } from "react";
import { BadgeCheck, CalendarDays, Layers, LayoutGrid, Pencil, Plus, Search } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, StatusPill, buttonClass, cardClass, primaryClass, inputClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { Busy } from "@/components/app/busy";
import { toasts } from "@/components/app/toast";
import { FilterMenu, type FilterValue } from "@/components/app/filter-menu";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  createBranch,
  createDepartment,
  createDesignation,
  createGrade,
  listBranches,
  listDepartments,
  listDesignations,
  listGrades,
  setBranchHead,
  setHeadOffice,
  updateBranch,
  updateDepartment,
  updateDesignation,
  updateGrade,
  type Branch,
  type Department,
  type Designation,
  type Grade,
} from "./org-client";
import { listShifts, setBranchShift } from "@/features/attendance/attendance-client";
import { RecordEditor, optional, type FieldSpec, type Values } from "./record-editor";
import { FormDialog } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { PersonPicker } from "@/features/employees/person-picker";
import { HeaderAction, useHeaderSlot } from "./header-slot";

export type StructureTab = "branches" | "departments" | "designations" | "lists";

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
  const slot = useHeaderSlot();
  const add = canManage && (
    <button type="button" className={primaryClass} onClick={onAdd}>
      <Plus aria-hidden="true" className="size-4" />
      Add {noun}
    </button>
  );
  // On the Organisation page the add action is the header's (Organisation.dc.html L2510; UX-B-025),
  // and the count is the tab's chip, so the panel has no row of its own.
  if (slot) return <HeaderAction>{add}</HeaderAction>;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-[13px] text-ac-muted">
        {count} {count === 1 ? noun : noun.endsWith("h") ? `${noun}es` : `${noun}s`}
      </p>
      {add}
    </div>
  );
}

/** The state limits a branch's state gets (IMP-146): its state's, else the company values. */
function stateRulesWords(b: Branch): string {
  if (b.stateCode) return `${b.state} limits`;
  return b.state ? "Not recognised: company values" : "Not set: company values";
}

/**
 * Branches; IMP-147 adds each branch's state limits and shift, and with canSetShift
 * (attendance.manage) the drawer's "Default shift". Without attendance rights the shifts are
 * not read, so the shift row and field stay hidden.
 */
/** canOpenHolidays: holidays.calendar.manage, for the footer's Holiday list link (UX-B-026). */
export function BranchesPanel({ api, canManage, canSetShift = false, canOpenHolidays = false }: { api: ApiClient; canManage: boolean; canSetShift?: boolean; canOpenHolidays?: boolean }) {
  const [state, reloadList] = useLoad(() => listBranches(api), [api]);
  const slot = useHeaderSlot();
  // A save also recounts the page header's tabs (UX-B-024).
  const reload = () => {
    reloadList();
    slot?.changed();
  };
  const [shiftList] = useLoad(() => listShifts(api), [api]);
  const shifts = shiftList.kind === "ok" ? shiftList.data.data : null;
  const shiftName = (id: string | null) => {
    const s = id ? shifts?.find((x) => x.id === id) : null;
    return s ? `${s.name} · ${s.startTime}–${s.endTime}` : "No shift";
  };
  const ed = useEditor<Branch>();
  const [fresh, setFresh] = useState<Record<string, Branch>>({});
  const [moving, setMoving] = useState<string | null>(null);
  // UX-B-026 (D-79): moving the head office changes two branches, so the list is read again.
  async function makeHeadOffice(b: Branch) {
    setMoving(b.id);
    const r = await setHeadOffice(api, b.id, b.version);
    setMoving(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't change the head office", description: failMessage(r) });
    toasts.success({ title: `${b.name} is the head office`, description: "The branch that was the head office no longer is." });
    setFresh({});
    reload();
  }
  const [headOf, setHeadOf] = useState<Branch | null>(null);
  const fields: FieldSpec[] = [
    { name: "code", label: "Code", required: true, maxLength: 20, upper: true, createOnly: true, hint: "Up to 20 capital letters, digits, - or _. Cannot change later." },
    { name: "name", label: "Name", required: true, maxLength: 200 },
    { name: "city", label: "City", maxLength: 100 },
    { name: "state", label: "State", maxLength: 100, hint: "The state decides which state rules apply to the branch, such as Professional Tax and the daily hours limit." },
    STATUS_FIELD,
    ...(canSetShift && shifts
      ? [
          {
            name: "defaultShiftId",
            label: "Default shift",
            kind: "select" as const,
            createOnly: false,
            options: [{ value: "", label: "No shift" }, ...shifts.filter((s) => s.active).map((s) => ({ value: s.id, label: `${s.name} (${s.startTime}–${s.endTime})` }))],
            hint: "For people here without a shift of their own. Set it after the branch is added.",
          },
        ]
      : []),
  ];
  if (state.kind === "loading") return <LoadingRows label="Loading branches" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const shown = (b: Branch) => fresh[b.id] ?? b;
  const editing = ed.edit?.mode === "edit";
  const row = ed.edit?.mode === "edit" ? ed.edit.row : undefined;
  return (
    <div className="grid gap-4">
      <Toolbar count={state.data.length} noun="branch" canManage={canManage} onAdd={ed.add} />
      {state.data.length === 0 ? (
        <EmptyState title="No branches yet">Add the offices and sites where people work.</EmptyState>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4" aria-label="Branches">
          {state.data.map(shown).map((b) => (
            <li key={b.id} className={cn(cardClass, "grid content-start")}>
              <div className="flex items-start gap-3 p-4">
                <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-[13px] font-bold text-ac-primary-soft-fg">
                  {initials(b.name)}
                </span>
                <div className="grid min-w-0 flex-1 gap-0.5">
                  {/* An h2: the page's h1 is the only heading above a branch card. */}
                  <h2 className="text-[15px] font-semibold break-words text-ac-fg">{b.name}</h2>
                  <p className="text-[13px] break-words text-ac-muted">{[b.city, b.state].filter(Boolean).join(", ") || "No location"}</p>
                </div>
                {/* L1090: the "Head office" tag (D-79). */}
                {b.headOffice && <span className="h-5 shrink-0 rounded-[4px] bg-ac-surface-2 px-[7px] text-[11px] leading-5 font-semibold text-ac-fg-2">Head office</span>}
                <StatusPill status={b.status} />
              </div>
              {b.summary && (
                // Z-51b (IMP-347; Organisation.dc.html): the card's figures.
                <dl className="grid grid-cols-3 border-t border-ac-border text-center">
                  <div className="flex flex-col-reverse gap-0.5 px-4 py-3">
                    <dt className="text-[12px] text-ac-muted">Active</dt>
                    <dd className="text-[18px] font-semibold text-ac-fg tabular-nums">{b.summary.activePeople}</dd>
                  </div>
                  {/* D-80 (5): the positions of the branch's open job openings. */}
                  <div className="flex flex-col-reverse gap-0.5 border-l border-ac-border px-4 py-3">
                    <dt className="text-[12px] text-ac-muted">Open roles</dt>
                    <dd className="text-[18px] font-semibold text-ac-fg tabular-nums">{b.summary.openPositions}</dd>
                  </div>
                  <div className="flex flex-col-reverse gap-0.5 border-l border-ac-border px-4 py-3">
                    <dt className="text-[12px] text-ac-muted">Holidays</dt>
                    <dd className="text-[18px] font-semibold text-ac-fg tabular-nums">{b.summary.holidaysThisYear ?? "—"}</dd>
                  </div>
                </dl>
              )}
              <dl className="grid gap-2 border-t border-ac-border px-4 py-3 text-[13px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-ac-muted">Code</dt>
                  <dd className="font-mono font-medium break-all text-ac-fg">{b.code}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ac-muted">State</dt>
                  <dd className="text-right font-medium text-ac-fg">{b.state ?? "Not set"}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ac-muted">State limits</dt>
                  <dd className="text-right font-medium text-ac-fg">{stateRulesWords(b)}</dd>
                </div>
                {b.summary && (
                  <>
                    <div className="flex justify-between gap-3">
                      <dt className="text-ac-muted">Branch head</dt>
                      <dd className="min-w-0 text-right font-medium break-words text-ac-fg">{b.head?.displayName ?? "Not set"}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-ac-muted">Geofence radius</dt>
                      <dd className="text-right font-medium text-ac-fg">{b.summary.geofenceRadiusM != null ? `${b.summary.geofenceRadiusM} m` : "No geofence"}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-ac-muted">Professional Tax</dt>
                      <dd className="text-right font-medium text-ac-fg">{b.summary.ptRegistered ? "Registered" : "Not recorded"}</dd>
                    </div>
                  </>
                )}
                {shifts && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-ac-muted">Shift</dt>
                    <dd className="text-right font-medium text-ac-fg">{shiftName(b.defaultShiftId)}</dd>
                  </div>
                )}
              </dl>
              {/* The tinted footer (Organisation.dc.html L1083-1101): Holiday list on the left, 28px
                  buttons on the right (UX-B-026). */}
              {(canManage || canOpenHolidays) && (
                <div className="mt-auto flex flex-wrap items-center gap-2 rounded-b-[10px] border-t border-ac-border bg-ac-surface-2 px-4 py-2.5">
                  {canOpenHolidays && (
                    <Link href="/organisation/holidays" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ac-link hover:underline">
                      <CalendarDays aria-hidden="true" className="size-4" />
                      Holiday list <span className="sr-only">{b.name}</span>
                    </Link>
                  )}
                  {canManage && (
                    <span className="ml-auto flex flex-wrap gap-2">
                      {!b.headOffice && b.status === "active" && (
                        <button
                          type="button"
                          className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                          disabled={moving !== null}
                          onClick={() => void makeHeadOffice(b)}
                        >
                          {/* The visible words start the accessible name (WCAG 2.5.3), the branch after them. */}
                          <Busy busy={moving === b.id} label="Changing…">
                            Make head office<span className="sr-only">: {b.name}</span>
                          </Busy>
                        </button>
                      )}
                      <button type="button" className={cn(buttonClass, "h-7 px-2.5 text-[12px]")} aria-label={`Change head of ${b.name}`} onClick={() => setHeadOf(b)}>
                        Change head
                      </button>
                      <button type="button" className={cn(buttonClass, "h-7 px-2.5 text-[12px]")} onClick={() => ed.change(b)}>
                        <Pencil aria-hidden="true" className="size-3.5" />
                        Edit branch <span className="sr-only">{b.name}</span>
                      </button>
                    </span>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {headOf && (
        <BranchHeadDialog
          api={api}
          branch={headOf}
          onClose={() => setHeadOf(null)}
          onSaved={(next) => {
            setFresh((f) => ({ ...f, [next.id]: next }));
            setHeadOf(null);
          }}
        />
      )}
      <RecordEditor<Branch>
        open={ed.edit !== null}
        onOpenChange={(o) => !o && ed.close()}
        title={editing ? `Edit ${row?.name}` : "Add branch"}
        submitLabel={editing ? "Save changes" : "Add branch"}
        fields={editing ? fields : fields.filter((f) => f.name !== "status" && f.name !== "defaultShiftId")}
        editing={editing}
        conflictField="code"
        initial={
          row
            ? { code: row.code, name: row.name, city: row.city ?? "", state: row.state ?? "", status: row.status, defaultShiftId: row.defaultShiftId ?? "" }
            : { code: "", name: "", city: "", state: "" }
        }
        invalidMessages={{
          defaultShiftId: {
            daily_cap: "That shift is longer than this state's daily limit (provisional default, BR-ATT-001).",
            inactive: "This shift is inactive. Choose an active shift.",
            not_found: "The shift no longer exists. Choose another.",
          },
        }}
        save={async (v: Values) => {
          if (!row)
            return createBranch(api, { code: v.code!.trim(), name: v.name!.trim(), city: optional(v.city, false) ?? undefined, state: optional(v.state, false) ?? undefined });
          const details = { name: v.name!.trim(), city: optional(v.city, true), state: optional(v.state, true), status: v.status as Branch["status"] };
          const changed = details.name !== row.name || details.city !== row.city || details.state !== row.state || details.status !== row.status;
          const shift = v.defaultShiftId === undefined ? undefined : v.defaultShiftId || null;
          const shiftChanged = shift !== undefined && shift !== (row.defaultShiftId ?? null);
          if (!shiftChanged) return updateBranch(api, row.id, row.version, details);
          // The shift first (a separate, audited action): a refusal lands on its field and saves
          // nothing. The details follow with the version it returns; if they fail, the drawer moves
          // to the saved branch, so a retry sends the details only, with the current version.
          const r = await setBranchShift(api, row.id, shift);
          if (r.kind === "invalid") return { kind: "invalid" as const, fields: { defaultShiftId: r.fields.shiftId ?? "invalid" } };
          if (r.kind !== "ok" || !changed) return r;
          const saved = await updateBranch(api, row.id, r.data.version, details);
          if (saved.kind !== "ok") {
            ed.change(r.data);
            reload();
          }
          return saved;
        }}
        onSaved={reload}
      />
    </div>
  );
}

export function DepartmentsPanel({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reloadList] = useLoad(() => listDepartments(api), [api]);
  const slot = useHeaderSlot();
  // A save also recounts the page header's tabs (UX-B-024).
  const reload = () => {
    reloadList();
    slot?.changed();
  };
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
  // Headcount (Organisation.dc.html L2520-2524; UX-B-027): the list gives each department's people
  // only to someone who may read the directory, so the column is there only when it does. The
  // meter is the design's: each figure against the largest in the list.
  const counted = state.data.some((d) => d.headcount !== undefined);
  const largest = Math.max(0, ...state.data.map((d) => d.headcount ?? 0));
  return (
    <div className="grid gap-4">
      <Toolbar count={state.data.length} noun="department" canManage={canManage} onAdd={ed.add} />
      {state.data.length === 0 ? (
        <EmptyState title="No departments yet">Add departments to group people for approvals and reports.</EmptyState>
      ) : (
        <RecordTable
          caption="Departments"
          groupLabel="Part of"
          headings={["Department", "Part of", ...(counted ? ["Headcount"] : []), "Status"]}
          note={counted ? "Headcount is the people whose position today is in the department itself; sub-departments are counted on their own rows." : undefined}
          rows={ordered.map((d) => ({
            id: d.id,
            name: d.name,
            cells: [
              d.parentDepartmentId ? (names.get(d.parentDepartmentId) ?? "Unknown") : "Top level",
              ...(counted ? [d.headcount === undefined ? "—" : <HeadcountMeter key="h" people={d.headcount} largest={largest} />] : []),
              <StatusPill key="s" status={d.status} />,
            ],
            group: d.parentDepartmentId ? { value: d.parentDepartmentId, label: names.get(d.parentDepartmentId) ?? "Unknown" } : { value: "", label: "Top level" },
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

/** The design's meter cell (Organisation.dc.html `C.meter`, `.tmeter`): the figure in words over a
 * 5px bar, filled to its share of the largest figure in the list. The bar repeats the figure, so
 * it is hidden from screen readers. The design's "% of company" is left out: the list gives no
 * company total. */
function HeadcountMeter({ people, largest }: { people: number; largest: number }) {
  const pct = largest > 0 ? Math.round((people / largest) * 100) : 0;
  return (
    <span className="block max-w-[220px] min-w-[120px]">
      <span className="block text-[13px] font-semibold text-ac-fg tabular-nums">{plural(people, "person", "people")}</span>
      <span aria-hidden="true" className="mt-1.5 block h-[5px] overflow-hidden rounded-[3px] bg-ac-surface-2">
        <span className="block h-full rounded-[3px] bg-(--ac-c2)" style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}

const gradeLabel = (g: Pick<Grade, "code" | "name">) => `${g.code} ${g.name}`;

type Linked = { api: ApiClient; canManage: boolean; /** Bumped when the other panel saves. */ refresh?: number; onChanged?: () => void };

export function DesignationsPanel({ api, canManage, refresh = 0, onChanged }: Linked) {
  const [state, reloadList] = useLoad(() => listDesignations(api), [api, refresh]);
  const slot = useHeaderSlot();
  // A save also recounts the page header's tabs (UX-B-024).
  const reload = () => {
    reloadList();
    slot?.changed();
  };
  // IMP-145: each designation's grade. Without the grades (an older answer or a refusal) the
  // designations still show, without the grade column.
  const [grades] = useLoad(() => listGrades(api), [api, refresh]);
  const ed = useEditor<Designation>();
  if (state.kind === "loading") return <LoadingRows label="Loading designations" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const editing = ed.edit?.mode === "edit";
  const row = ed.edit?.mode === "edit" ? ed.edit.row : undefined;
  const gradeList = grades.kind === "ok" ? grades.data.data : null;
  const byId = new Map((gradeList ?? []).map((g) => [g.id, g]));
  // Active grades, plus the designation's own even if it was made inactive since.
  const offered = (gradeList ?? []).filter((g) => g.status === "active" || g.id === row?.gradeId);
  const gradeField: FieldSpec = {
    name: "gradeId",
    label: "Grade",
    kind: "select",
    options: [{ value: "", label: "No grade" }, ...offered.map((g) => ({ value: g.id, label: g.status === "active" ? gradeLabel(g) : `${gradeLabel(g)} (inactive)` }))],
    hint: "Only administrators for every branch can change a designation's grade.",
  };
  const fields: FieldSpec[] = [
    { name: "name", label: "Name", required: true, maxLength: 200 },
    ...(editing ? [STATUS_FIELD] : []),
    ...(editing && gradeList ? [gradeField] : []),
  ];
  return (
    <div className="grid gap-4">
      <Toolbar count={state.data.length} noun="designation" canManage={canManage} onAdd={ed.add} />
      {state.data.length === 0 ? (
        <EmptyState title="No designations yet">Add the job titles people hold.</EmptyState>
      ) : (
        <RecordTable
          caption="Designations"
          groupLabel="Grade"
          headings={gradeList ? ["Designation", "Grade", "Status"] : ["Designation", "Status"]}
          rows={[...state.data]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((d) => {
              const g = d.gradeId ? byId.get(d.gradeId) : undefined;
              const grade = g ? gradeLabel(g) : "No grade";
              return {
                id: d.id,
                name: d.name,
                cells: [...(gradeList ? [grade] : []), <StatusPill key="s" status={d.status} />],
                group: gradeList ? { value: d.gradeId ?? "", label: grade } : undefined,
                onEdit: canManage ? () => ed.change(d) : undefined,
              };
            })}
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
        initial={row ? { name: row.name, status: row.status, gradeId: row.gradeId ?? "" } : { name: "" }}
        invalidMessages={{ gradeId: { inactive: "This grade is inactive. Pick an active grade.", not_found: "This grade no longer exists." } }}
        save={(v: Values) =>
          row
            ? updateDesignation(api, row.id, row.version, {
                name: v.name!.trim(),
                status: v.status as Designation["status"],
                // The grade is sent only when it changes: a branch-limited manager can still rename.
                ...(gradeList && (v.gradeId || null) !== (row.gradeId ?? null) ? { gradeId: v.gradeId || null } : {}),
              })
            : createDesignation(api, { name: v.name!.trim() })
        }
        onSaved={() => {
          reload();
          onChanged?.();
        }}
      />
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** Grades (ORG-005; Organisation.dc.html "Designations & grades"): code, band name and level, the
 * designations linked to each and the people holding them. A CTC band is pay data kept on Payroll
 * settings (Z-41b), so the column says where it lives and the form has no band fields. Grades are made inactive, never deleted. */
export function GradesPanel({ api, canManage, refresh = 0, onChanged }: Linked) {
  const [state, reload] = useLoad(() => listGrades(api), [api, refresh]);
  const ed = useEditor<Grade>();
  if (state.kind === "loading") return <LoadingRows label="Loading grades" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const editing = ed.edit?.mode === "edit";
  const row = ed.edit?.mode === "edit" ? ed.edit.row : undefined;
  const grades = [...state.data.data].sort((a, b) => a.level - b.level || a.code.localeCompare(b.code));
  const fields: FieldSpec[] = [
    { name: "code", label: "Grade code", required: true, maxLength: 20, upper: true, hint: "Up to 20 letters, digits, - or _, such as G3." },
    { name: "name", label: "Band name", required: true, maxLength: 100 },
    { name: "level", label: "Level", required: true, inputType: "number", hint: "0 to 99; higher is more senior. Used to sort." },
    ...(editing ? [STATUS_FIELD] : []),
  ];
  return (
    <section className="grid gap-4" aria-labelledby="grades-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-0.5">
          <h2 id="grades-title" className="text-[15px] font-semibold text-ac-fg">
            Grades
          </h2>
          <p className="text-[13px] text-ac-muted">
            {plural(grades.length, "grade", "grades")}. CTC bands are pay data: payroll settings managers set them on Payroll settings.
          </p>
        </div>
        {canManage && (
          <button type="button" className={primaryClass} onClick={ed.add}>
            <Plus aria-hidden="true" className="size-4" />
            Add grade
          </button>
        )}
      </div>
      {grades.length === 0 ? (
        <EmptyState title="No grades yet">Add the grades designations sit in, such as G1 to G8.</EmptyState>
      ) : (
        <RecordTable
          caption="Grades"
          headings={["Grade", "Level", "Designations", "CTC band", "People", "Status"]}
          rows={grades.map((g) => ({
            id: g.id,
            name: gradeLabel(g),
            editLabel: `Edit ${g.code}`,
            cells: [
              <span key="l" className="tabular-nums">
                {g.level}
              </span>,
              g.designations.length ? g.designations.map((d) => d.name).join(", ") : <span className="text-ac-muted">No designations</span>,
              <span key="c" className="text-ac-muted">
                {state.data.ctcBand.note}
              </span>,
              <span key="p" className="tabular-nums">
                {plural(g.people, "person", "people")}
              </span>,
              <StatusPill key="s" status={g.status} />,
            ],
            onEdit: canManage ? () => ed.change(g) : undefined,
          }))}
        />
      )}
      <RecordEditor<Grade>
        open={ed.edit !== null}
        onOpenChange={(o) => !o && ed.close()}
        title={editing ? `Edit ${row?.code}` : "Add grade"}
        submitLabel="Save grade"
        fields={fields}
        editing={editing}
        conflictField="code"
        codeTaken="This grade code is already in use."
        invalidMessages={{ code: { duplicate: "This grade code is already in use." }, level: { out_of_range: "Give a whole number from 0 to 99." } }}
        check={(v) => ({ level: /^\d{1,2}$/.test(v.level?.trim() ?? "") ? undefined : "Give a whole number from 0 to 99." })}
        initial={row ? { code: row.code, name: row.name, level: String(row.level), status: row.status } : { code: "", name: "", level: "" }}
        save={(v: Values) => {
          const body = { code: v.code!.trim(), name: v.name!.trim(), level: Number(v.level) };
          return row ? updateGrade(api, row.id, row.version, { ...body, status: v.status as Grade["status"] }) : createGrade(api, body);
        }}
        onSaved={() => {
          reload();
          onChanged?.();
        }}
      />
    </section>
  );
}

// The shared table's look (Organisation.dc.html L2457-2460; UX-B-027): the 11px/600 uppercase header
// row on surface-2, a 30px lead tile per row (a grid for departments, a badge for designations and
// grades, not the branch building), and 28px Edit buttons.
const recordTh = "bg-ac-surface-2 px-4 py-[9px] text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase";
const LEADS = { departments: LayoutGrid, designations: BadgeCheck, grades: Layers } as const;

function RecordTable({
  caption,
  headings,
  rows,
  groupLabel,
  note,
}: {
  caption: "Departments" | "Designations" | "Grades";
  /** A line under the table that says what a column holds. */
  note?: string;
  headings: string[];
  rows: { id: string; name: string; editLabel?: string; cells: React.ReactNode[]; onEdit?: () => void; group?: { value: string; label: string } }[];
  /** The Filter menu's field for the rows' group ("Part of", "Grade"; Organisation.dc.html Group filter). */
  groupLabel?: string;
}) {
  // The export's table toolbar (Organisation.dc.html L2457-2460; UX-B-027): a search by name and,
  // where the rows have a group, a Filter menu by it. Both work on the list already loaded.
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<FilterValue>({});
  const groups = new Map<string, { value: string; label: string; count: number }>();
  for (const r of rows) {
    if (!r.group) continue;
    const g = groups.get(r.group.value) ?? { ...r.group, count: 0 };
    g.count += 1;
    groups.set(r.group.value, g);
  }
  const picked = filter.group ?? [];
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => (!needle || r.name.toLowerCase().includes(needle)) && (picked.length === 0 || (r.group && picked.includes(r.group.value))));
  const noun = caption.slice(0, -1).toLowerCase();
  const editable = rows.some((r) => r.onEdit);
  const Lead = LEADS[caption.toLowerCase() as keyof typeof LEADS];
  return (
    <div className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center gap-2 border-b border-ac-border px-4 py-3">
        <div className="relative w-[250px] max-sm:w-full">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ac-muted" />
          <input
            type="search"
            aria-label={`Search ${caption.toLowerCase()}`}
            placeholder={`Search ${caption.toLowerCase()}`}
            value={q}
            maxLength={100}
            onChange={(e) => setQ(e.target.value)}
            className={cn(inputClass, "h-8 pl-8 text-[13px]")}
          />
        </div>
        {groupLabel && groups.size > 1 && (
          <FilterMenu
            fields={[{ id: "group", label: groupLabel, icon: Layers, options: [...groups.values()].sort((x, y) => x.label.localeCompare(y.label)) }]}
            value={filter}
            onChange={setFilter}
          />
        )}
      </div>
      <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] border-collapse text-left text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-ac-border">
            {headings.map((h) => (
              <th key={h} scope="col" className={recordTh}>
                {h}
              </th>
            ))}
            {editable && (
              <th scope="col" className={recordTh}>
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 && (
            <tr>
              <td colSpan={headings.length + (editable ? 1 : 0)} className="px-4 py-8 text-center">
                <p className="text-[13px] font-semibold text-ac-fg">{`No ${noun} matches`}</p>
                <p className="mt-1 text-[12px] text-ac-muted">Try another name or filter.</p>
              </td>
            </tr>
          )}
          {shown.map((r) => (
            <tr key={r.id} className="border-b border-ac-border last:border-0">
              <th scope="row" className="px-4 py-3 font-semibold text-ac-fg">
                <span className="flex items-center gap-2.5">
                  <span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-ac-primary-soft-fg">
                    <Lead className="size-4" />
                  </span>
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
                    <button type="button" className={cn(buttonClass, "h-7 px-2.5 text-[12px]")} onClick={r.onEdit} aria-label={r.editLabel ?? `Edit ${r.name}`}>
                      <Pencil aria-hidden="true" className="size-3.5" />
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
      {note && <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">{note}</p>}
      {/* The footer (UX-B-009): how many of the whole list are shown. The list is not paged, so
          there is no previous or next. */}
      <p aria-live="polite" className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted tabular-nums">
        {`Showing ${shown.length} of ${rows.length} ${caption.toLowerCase()}`}
      </p>
    </div>
  );
}

/** "Designations & grades" (IMP-145): both panels, each refreshed when the other saves, so a new
 * grade is offered to designations at once and a grade shows its newly linked designations. */
export function DesignationsAndGrades({ api, canManage, canManageAll }: { api: ApiClient; canManage: boolean; canManageAll: boolean }) {
  const [desigSaved, setDesigSaved] = useState(0);
  const [gradeSaved, setGradeSaved] = useState(0);
  return (
    <div className="grid gap-8">
      <DesignationsPanel api={api} canManage={canManage} refresh={gradeSaved} onChanged={() => setDesigSaved((n) => n + 1)} />
      {/* KL-118: grades need the permission for every branch (00067); designations take any scope (00017). */}
      <GradesPanel api={api} canManage={canManageAll} refresh={desigSaved} onChanged={() => setGradeSaved((n) => n + 1)} />
    </div>
  );
}

/** Sets or clears a branch's head (Z-51b, IMP-347): an active employee, at the branch's version. */
function BranchHeadDialog({ api, branch, onClose, onSaved }: { api: ApiClient; branch: Branch; onClose: () => void; onSaved: (b: Branch) => void }) {
  const [person, setPerson] = useState(branch.head?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  async function submit() {
    setBusy(true);
    setProblem(null);
    const r = await setBranchHead(api, branch.id, branch.version, person || null);
    setBusy(false);
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") return setError("Choose someone who works here now.");
    if (r.kind === "stale") return setProblem("This branch changed meanwhile. Close and open it again.");
    setProblem(failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Branch head of ${branch.name}`}
      description="Shown on the branch card. Choose no one to clear it."
      submitLabel="Save head"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <PersonPicker
        api={api}
        label="Branch head"
        findLabel="Find a person"
        value={person}
        error={error}
        emptyLabel="No branch head"
        status="active"
        keep={branch.head ? [{ value: branch.head.id, label: `${branch.head.displayName} · ${branch.head.employeeCode}` }] : []}
        onChange={(id) => setPerson(id)}
      />
    </FormDialog>
  );
}
