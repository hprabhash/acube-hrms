"use client";
// Employees (03-02 directory, 01-02 a person's profile; HR-001 to HR-004, HR-016). The
// directory lists the company's people (no personal data); a profile shows the record the
// caller's branch scope allows, its position history, and, for records managers, edits with
// the record's version and position changes from a date. The server decides and answers;
// nothing here is optimistic.
import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { BadgeCheck, CalendarDays, IdCard, Mail, Phone, UserRound } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { fieldMessage, goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listBranches, listDepartments, listDesignations } from "@/features/organization/org-client";
import {
  changePosition,
  createEmployee,
  getEmployee,
  listEmployees,
  listPositions,
  updateEmployee,
  type DirectorySort,
  type Employee,
  type EmployeeCreate,
  type EmployeePatch,
  type EmployeeStatus,
  type EmployeeSummary,
  type Position,
} from "./employees-client";

// ---- Shared ----

const STATUSES: { id: "" | EmployeeStatus; label: string }[] = [
  { id: "", label: "All" },
  { id: "active", label: "Active" },
  { id: "probation", label: "Probation" },
  { id: "on_notice", label: "On notice" },
  { id: "exited", label: "Exited" },
];

/** A calendar date (YYYY-MM-DD) as "12 Jul 2021". */
export function formatDate(d: string | null | undefined): string {
  if (!d) return "—";
  const [y, m, day] = d.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y!, m! - 1, day!)),
  );
}

/** Today in the browser's calendar, as YYYY-MM-DD. */
const todayISO = () => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? "")
    .join("")
    .toUpperCase();

function Avatar({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-ac-primary-soft font-semibold text-ac-primary-soft-fg",
        size === "lg" ? "size-16 text-[20px]" : "size-9 text-[12px]",
      )}
    >
      {initials(name)}
    </span>
  );
}

/** Words for the employee field codes this module's API answers with. */
function employeeFieldMessage(code: string | undefined, label: string): string | undefined {
  switch (code) {
    case "not_found":
      return "Choose one from the list.";
    case "inactive":
      return "This branch is closed. Choose an active branch.";
    case "not_after_current":
      return "The new position must start after the current one.";
    case "self":
      return "A person cannot report to themselves.";
    case "after_joining":
      return "The date of birth must be before the joining date.";
    case "after_exit":
      return "The joining date must be on or before the exit date.";
    case "format":
    case "email":
      return `${label} is not valid.`;
  }
  return fieldMessage(code, label);
}

const thClass = "px-4 py-2.5 text-left text-[12px] font-semibold tracking-wide text-ac-muted uppercase";
const tdClass = "px-4 py-3 align-middle";

type Choices = {
  branches: { value: string; label: string }[];
  departments: { value: string; label: string }[];
  designations: { value: string; label: string }[];
} | null;

/** Active branches, departments and designations to choose from; null if out of reach. */
function useChoices(api: ApiClient) {
  const [state] = useLoad(async () => {
    const [b, d, g] = await Promise.all([listBranches(api), listDepartments(api), listDesignations(api)]);
    if (b.kind !== "ok" || d.kind !== "ok" || g.kind !== "ok") return { kind: "ok" as const, data: null as Choices };
    const opts = (xs: { id: string; name: string; status: string }[]) => xs.filter((x) => x.status === "active").map((x) => ({ value: x.id, label: x.name }));
    return { kind: "ok" as const, data: { branches: opts(b.data), departments: opts(d.data), designations: opts(g.data) } as Choices };
  }, [api]);
  return state.kind === "ok" ? state.data : null;
}

// ---- 03-02 Directory ----

type Query = { q?: string; status?: EmployeeStatus; branchId?: string; departmentId?: string; sort?: DirectorySort };

export function EmployeeDirectory({ api, canViewRecords, canManage }: { api: ApiClient; canViewRecords: boolean; canManage: boolean }) {
  const [query, setQuery] = useState<Query>({});
  const [text, setText] = useState("");
  const [branch, setBranch] = useState("");
  const [department, setDepartment] = useState("");
  const [sort, setSort] = useState<DirectorySort>("lastName");
  const [textError, setTextError] = useState<string | undefined>();
  const [more, setMore] = useState<{ rows: EmployeeSummary[]; next: string | null; busy: boolean; fail?: Fail }>({ rows: [], next: null, busy: false });
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const choices = useChoices(api);
  const generation = useRef(0);

  const key = JSON.stringify(query);
  // The query the rows on screen answer; until the current one's answer arrives, the old
  // rows and their next-page cursor are not shown (CL-S6A-1 #3).
  const [shown, setShown] = useState<string | null>(null);
  const [page, reload] = useLoad(async () => {
    const gen = ++generation.current;
    const r = await listEmployees(api, query);
    if (gen === generation.current) {
      setMore({ rows: [], next: r.kind === "ok" ? (r.data.page.nextCursor ?? null) : null, busy: false });
      setShown(key);
    }
    return r;
  }, [api, query]);
  const settled = shown === key;

  const build = (status = query.status): Query | null => {
    const q = text.trim();
    if (q.length === 1) {
      setTextError("Enter at least 2 characters.");
      return null;
    }
    setTextError(undefined);
    return {
      ...(q ? { q } : {}),
      ...(status ? { status } : {}),
      ...(branch ? { branchId: branch } : {}),
      ...(department ? { departmentId: department } : {}),
      ...(sort !== "lastName" ? { sort } : {}),
    };
  };

  function search(e: FormEvent) {
    e.preventDefault();
    const next = build();
    if (next) setQuery(next);
  }

  function pickStatus(status: "" | EmployeeStatus) {
    const next = build(status || undefined);
    if (next) setQuery(next);
  }

  async function showMore() {
    if (!more.next) return;
    const gen = generation.current;
    setMore((m) => ({ ...m, busy: true, fail: undefined }));
    const r = await listEmployees(api, { ...query, cursor: more.next });
    if (gen !== generation.current) return;
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setMore((m) => ({ ...m, busy: false, fail: r }));
    setMore((m) => ({ rows: [...m.rows, ...r.data.data], next: r.data.page.nextCursor ?? null, busy: false }));
  }

  const rows = page.kind === "ok" ? [...page.data.data, ...more.rows] : [];

  return (
    <section aria-labelledby="directory-h" className={cn(cardClass, "min-w-0")}>
      <div className="grid gap-3 border-b border-ac-border px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="directory-h" className="text-[15px] font-semibold text-ac-fg">
            Directory
          </h2>
          {canManage && (
            <button
              type="button"
              className={primaryClass}
              onClick={() => {
                setMessage(null);
                setAdding(true);
              }}
            >
              Add employee
            </button>
          )}
        </div>
        <div role="group" aria-label="Status" className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s.id || "all"}
              type="button"
              aria-pressed={(query.status ?? "") === s.id}
              onClick={() => pickStatus(s.id)}
              className={cn(buttonClass, "h-8", (query.status ?? "") === s.id && "border-ac-primary bg-ac-primary-soft text-ac-primary-soft-fg")}
            >
              {s.label}
            </button>
          ))}
        </div>
        <form role="search" aria-label="Find employees" onSubmit={search} noValidate className="flex flex-wrap items-end gap-3">
          <TextField
            label="Search employees"
            hint="Name or employee ID"
            value={text}
            maxLength={100}
            onChange={(e) => setText(e.target.value)}
            error={textError}
            className="min-w-[200px] flex-1"
          />
          {choices && (
            <>
              <SelectField
                label="Branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                options={[{ value: "", label: "All branches" }, ...choices.branches]}
                className="w-[180px]"
              />
              <SelectField
                label="Department"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                options={[{ value: "", label: "All departments" }, ...choices.departments]}
                className="w-[180px]"
              />
            </>
          )}
          <SelectField
            label="Sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as DirectorySort)}
            options={[
              { value: "lastName", label: "Last name, A to Z" },
              { value: "-lastName", label: "Last name, Z to A" },
              { value: "employeeCode", label: "Employee ID, lowest first" },
              { value: "-employeeCode", label: "Employee ID, highest first" },
            ]}
            className="w-[200px]"
          />
          <button type="submit" className={cn(buttonClass, "mb-[22px]")}>
            Search
          </button>
        </form>
        {message && (
          <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
            {message}
          </p>
        )}
      </div>

      {page.kind === "loading" || !settled ? (
        <div className="p-5">
          <LoadingRows rows={5} label="Loading employees" />
        </div>
      ) : page.kind !== "ok" ? (
        <div className="p-5">
          <ErrorState message={failMessage(page)} onRetry={reload} />
        </div>
      ) : rows.length === 0 ? (
        <div className="p-5">
          <EmptyState title="No one matches">Try another name, status or branch.</EmptyState>
        </div>
      ) : (
        <>
          <ScrollRegion label="Employees, scrollable">
            <table aria-label="Employees" className="w-full min-w-[900px] border-collapse text-[13px]">
              <thead className="bg-ac-surface-2">
                <tr>
                  {["Employee", "Department", "Designation", "Branch", "Manager", "Status"].map((h) => (
                    <th key={h} scope="col" className={thClass}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ac-border">
                {rows.map((x) => (
                  <tr key={x.id}>
                    <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                      <span className="flex items-center gap-3">
                        <Avatar name={x.displayName} />
                        <span className="grid min-w-0">
                          {canViewRecords ? (
                            <a href={`/hr/employees/${x.id}`} className="font-medium break-words text-ac-link hover:underline">
                              {x.displayName}
                            </a>
                          ) : (
                            <span className="font-medium break-words text-ac-fg">{x.displayName}</span>
                          )}
                          <span className="text-[12px] break-all text-ac-muted">{[x.employeeCode, x.workEmail].filter(Boolean).join(" · ")}</span>
                        </span>
                      </span>
                    </th>
                    {x.position ? (
                      <>
                        <td className={cn(tdClass, "text-ac-fg")}>{x.position.department.name}</td>
                        <td className={cn(tdClass, "text-ac-fg")}>{x.position.designation.name}</td>
                        <td className={cn(tdClass, "text-ac-fg")}>{x.position.branch.name}</td>
                        <td className={cn(tdClass, "text-ac-fg")}>{x.position.reportingManager?.displayName ?? "—"}</td>
                      </>
                    ) : (
                      <td colSpan={4} className={cn(tdClass, "text-ac-muted")}>
                        No position today
                      </td>
                    )}
                    <td className={tdClass}>
                      <StatusPill status={x.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
          {settled && (more.next || more.fail) && (
            <div className="flex items-center gap-3 border-t border-ac-border px-5 py-3">
              {more.fail && <p className="text-[13px] text-ac-error">{failMessage(more.fail)}</p>}
              {more.next && (
                <button type="button" className={buttonClass} disabled={more.busy} onClick={showMore}>
                  <Busy busy={more.busy} label="Loading…">
                    Show more
                  </Busy>
                </button>
              )}
            </div>
          )}
        </>
      )}

      {adding && (
        <AddEmployeeDialog
          api={api}
          choices={choices}
          onClose={() => setAdding(false)}
          onDone={(x) => {
            setAdding(false);
            setMessage(`${x.displayName} added as ${x.employeeCode}. Send an invitation from their profile when they need to sign in.`);
            reload();
          }}
        />
      )}
    </section>
  );
}

/** A wide table's sideways scroll, reachable by keyboard (WCAG 2.1.1). */
function ScrollRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
      {children}
    </div>
  );
}

type CreateForm = {
  firstName: string;
  middleName: string;
  lastName: string;
  preferredName: string;
  workEmail: string;
  mobilePhone: string;
  birthDate: string;
  joiningDate: string;
  status: "probation" | "active";
  branchId: string;
  departmentId: string;
  designationId: string;
};

const EMPTY: CreateForm = {
  firstName: "",
  middleName: "",
  lastName: "",
  preferredName: "",
  workEmail: "",
  mobilePhone: "",
  birthDate: "",
  joiningDate: "",
  status: "probation",
  branchId: "",
  departmentId: "",
  designationId: "",
};

const POINTERS: Record<string, keyof CreateForm> = {
  "position/branchId": "branchId",
  "position/departmentId": "departmentId",
  "position/designationId": "designationId",
};

function AddEmployeeDialog({ api, choices, onClose, onDone }: { api: ApiClient; choices: Choices; onClose: () => void; onDone: (x: Employee) => void }) {
  const [f, setF] = useState<CreateForm>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof CreateForm, string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: keyof CreateForm) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const LABELS: Record<keyof CreateForm, string> = {
    firstName: "First name",
    middleName: "Middle name",
    lastName: "Last name",
    preferredName: "Preferred name",
    workEmail: "Work email",
    mobilePhone: "Mobile",
    birthDate: "Date of birth",
    joiningDate: "Joining date",
    status: "Status",
    branchId: "Branch",
    departmentId: "Department",
    designationId: "Designation",
  };

  async function submit() {
    const e: typeof errors = {};
    if (!f.firstName.trim()) e.firstName = "Enter a first name.";
    if (!f.lastName.trim()) e.lastName = "Enter a last name.";
    if (!f.joiningDate) e.joiningDate = "Enter the joining date.";
    if (!f.branchId) e.branchId = "Choose a branch.";
    if (!f.departmentId) e.departmentId = "Choose a department.";
    if (!f.designationId) e.designationId = "Choose a designation.";
    if (f.mobilePhone && !/^\+?[0-9 ()-]{6,20}$/.test(f.mobilePhone)) e.mobilePhone = "Enter digits, spaces and + only.";
    if (f.birthDate && f.joiningDate && f.birthDate >= f.joiningDate) e.birthDate = "The date of birth must be before the joining date.";
    setErrors(e);
    if (Object.keys(e).length) return;
    const opt = (v: string) => (v.trim() ? v.trim() : undefined);
    const body: EmployeeCreate = {
      firstName: f.firstName.trim(),
      ...(opt(f.middleName) && { middleName: opt(f.middleName) }),
      lastName: f.lastName.trim(),
      ...(opt(f.preferredName) && { preferredName: opt(f.preferredName) }),
      ...(opt(f.workEmail) && { workEmail: opt(f.workEmail) }),
      ...(opt(f.mobilePhone) && { mobilePhone: opt(f.mobilePhone) }),
      ...(f.birthDate && { birthDate: f.birthDate }),
      joiningDate: f.joiningDate,
      status: f.status,
      position: { branchId: f.branchId, departmentId: f.departmentId, designationId: f.designationId },
    };
    setBusy(true);
    setProblem(null);
    const r = await createEmployee(api, body);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid") {
      const next: typeof errors = {};
      for (const [ptr, code] of Object.entries(r.fields)) {
        const k = POINTERS[ptr] ?? (ptr as keyof CreateForm);
        if (k in LABELS) next[k] = employeeFieldMessage(code, LABELS[k]);
      }
      setErrors(next);
      if (!Object.keys(next).length) setProblem(failMessage(r));
      return;
    }
    setProblem(r.kind === "not_found" ? "You can only add people to branches in your scope." : failMessage(r));
  }

  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title="Add employee" description="The employee ID is issued when you save." submitLabel="Add employee" busy={busy} problem={problem} onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="First name" value={f.firstName} maxLength={100} onChange={set("firstName")} error={errors.firstName} autoComplete="off" />
        <TextField label="Last name" value={f.lastName} maxLength={100} onChange={set("lastName")} error={errors.lastName} autoComplete="off" />
        <TextField label="Middle name (optional)" value={f.middleName} maxLength={100} onChange={set("middleName")} error={errors.middleName} />
        <TextField label="Preferred name (optional)" value={f.preferredName} maxLength={100} onChange={set("preferredName")} error={errors.preferredName} />
        <TextField label="Work email (optional)" type="email" value={f.workEmail} maxLength={320} onChange={set("workEmail")} error={errors.workEmail} hint="Needed later to invite them to sign in" />
        <TextField label="Mobile (optional)" type="tel" value={f.mobilePhone} maxLength={20} onChange={set("mobilePhone")} error={errors.mobilePhone} />
        <TextField label="Date of birth (optional)" type="date" value={f.birthDate} onChange={set("birthDate")} error={errors.birthDate} />
        <TextField label="Joining date" type="date" value={f.joiningDate} onChange={set("joiningDate")} error={errors.joiningDate} />
        <SelectField
          label="Status"
          value={f.status}
          onChange={set("status")}
          options={[
            { value: "probation", label: "Probation" },
            { value: "active", label: "Active" },
          ]}
        />
      </div>
      {choices ? (
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-2 text-[13px] font-semibold text-ac-fg">First position, from the joining date</legend>
          <SelectField label="Branch" value={f.branchId} onChange={set("branchId")} error={errors.branchId} options={[{ value: "", label: "Choose" }, ...choices.branches]} />
          <SelectField label="Department" value={f.departmentId} onChange={set("departmentId")} error={errors.departmentId} options={[{ value: "", label: "Choose" }, ...choices.departments]} />
          <SelectField label="Designation" value={f.designationId} onChange={set("designationId")} error={errors.designationId} options={[{ value: "", label: "Choose" }, ...choices.designations]} />
        </fieldset>
      ) : (
        <p className="text-[13px] text-ac-muted">Choosing a branch, department and designation needs access to the organisation structure.</p>
      )}
    </FormDialog>
  );
}

// ---- 01-02 A person's profile ----

type Tab = "overview" | "employment";

export function EmployeeProfile({ api, employeeId, canManage }: { api: ApiClient; employeeId: string; canManage: boolean }) {
  const [state, reload] = useLoad(() => getEmployee(api, employeeId), [api, employeeId]);
  const [tab, setTab] = useState<Tab>("overview");
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [record, setRecord] = useState<{ x: Employee; etag?: string } | null>(null);
  const tabs: { id: Tab; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "employment", label: "Employment" },
  ];
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  if (state.kind === "loading") return <LoadingRows rows={5} label="Loading the profile" />;
  if (state.kind !== "ok")
    return (
      <ErrorState
        message={state.kind === "not_found" ? "This employee can't be found, or is outside your branches." : failMessage(state)}
        onRetry={state.kind === "not_found" ? undefined : reload}
      />
    );
  const current = record && record.x.id === state.data.id ? record : { x: state.data, etag: state.etag };
  const x = current.x;
  const position = x.position;

  function keyTabs(e: KeyboardEvent) {
    const i = tabs.findIndex((t) => t.id === tab);
    const next = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : e.key === "ArrowLeft" ? tabs[(i + tabs.length - 1) % tabs.length] : null;
    if (next) {
      e.preventDefault();
      setTab(next.id);
      refs.current[next.id]?.focus();
    }
  }

  return (
    <div className="grid min-w-0 gap-6">
      <section aria-labelledby="person-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start gap-4 px-5 py-5">
          <Avatar name={x.displayName} size="lg" />
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="person-h" className="text-[20px] font-bold break-words text-ac-fg">
                {x.displayName}
              </h2>
              <StatusPill status={x.status} />
            </div>
            {position ? (
              <>
                <p className="text-[14px] text-ac-fg">{position.designation.name}</p>
                <p className="text-[13px] text-ac-muted">{`${position.department.name} · ${position.branch.name}`}</p>
              </>
            ) : (
              <p className="text-[13px] text-ac-muted">No position in effect today</p>
            )}
          </div>
          {canManage && (
            <button
              type="button"
              className={buttonClass}
              onClick={() => {
                setMessage(null);
                setEditing(true);
              }}
            >
              Edit details
            </button>
          )}
        </div>
        <ul aria-label="Key facts" className="grid gap-4 border-t border-ac-border px-5 py-4 sm:grid-cols-2 lg:grid-cols-5">
          <Fact icon={Mail} label="Work email" value={x.workEmail ?? "—"} />
          <Fact icon={Phone} label="Mobile" value={x.mobilePhone ?? "—"} />
          <Fact icon={UserRound} label="Reports to" value={position?.reportingManager?.displayName ?? "—"} />
          <Fact icon={IdCard} label="Employee ID" value={x.employeeCode} />
          <Fact icon={CalendarDays} label="Joined" value={formatDate(x.joiningDate)} />
        </ul>
        <div role="tablist" aria-label="Profile sections" onKeyDown={keyTabs} className="flex gap-1 border-t border-ac-border px-3">
          {tabs.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => setTab(t.id)}
              className={cn(
                "-mb-px border-b-2 px-3 py-3 text-[13px] font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                tab === t.id ? "border-ac-primary text-ac-fg" : "border-transparent text-ac-muted hover:text-ac-fg",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="min-w-0">
        {tab === "overview" ? (
          <Overview x={x} />
        ) : (
          <Employment
            api={api}
            employee={x}
            canManage={canManage}
            onChanged={(text) => {
              // The record changed on the server: drop the edited copy and read it again (CL-S6A-1 #1).
              setRecord(null);
              setMessage(text);
              reload();
            }}
          />
        )}
      </div>

      {editing && (
        <EditDialog
          api={api}
          employee={x}
          etag={current.etag}
          onClose={() => setEditing(false)}
          onSaved={(next, etag) => {
            setEditing(false);
            setRecord({ x: next, etag });
            setMessage("Details saved.");
          }}
        />
      )}
    </div>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof Mail; label: string; value: string }) {
  return (
    <li className="flex min-w-0 items-start gap-3">
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-muted" />
      <span className="grid min-w-0">
        <span className="text-[12px] text-ac-muted">{label}</span>
        <span className="text-[14px] break-all text-ac-fg">{value}</span>
      </span>
    </li>
  );
}

function Overview({ x }: { x: Employee }) {
  const rows: [string, ReactNode][] = [
    ["First name", x.firstName],
    ["Middle name", x.middleName ?? "—"],
    ["Last name", x.lastName],
    ["Preferred name", x.preferredName ?? "—"],
    ["Date of birth", formatDate(x.birthDate)],
    ["Joining date", formatDate(x.joiningDate)],
    ["Exit date", formatDate(x.exitDate)],
    [
      "Sign-in account",
      x.hasSignIn ? (
        <span className="inline-flex items-center gap-1.5">
          <BadgeCheck aria-hidden="true" className="size-4 text-ac-success" />
          Yes
        </span>
      ) : (
        "Not yet: invite them to sign in"
      ),
    ],
  ];
  return (
    <section aria-labelledby="about-h" className={cardClass}>
      <div className="border-b border-ac-border px-5 py-4">
        <h3 id="about-h" className="text-[15px] font-semibold text-ac-fg">
          Personal details
        </h3>
        <p className="text-[13px] text-ac-muted">Bank accounts, documents and invitations arrive in the next release.</p>
      </div>
      <dl className="grid gap-x-6 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-4">
        {rows.map(([k, v]) => (
          <div key={k} className="grid min-w-0 gap-0.5">
            <dt className="text-[12px] text-ac-muted">{k}</dt>
            <dd className="text-[14px] break-words text-ac-fg">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function positionState(p: Position, today: string): "Current" | "Scheduled" | "Past" {
  if (p.effectiveFrom > today) return "Scheduled";
  if (p.effectiveTo && p.effectiveTo <= today) return "Past";
  return "Current";
}

function Employment({ api, employee, canManage, onChanged }: { api: ApiClient; employee: Employee; canManage: boolean; onChanged: (text: string) => void }) {
  const [state, reload] = useLoad(() => listPositions(api, employee.id), [api, employee.id]);
  const [changing, setChanging] = useState(false);
  const today = todayISO();
  return (
    <section aria-labelledby="history-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ac-border px-5 py-4">
        <div>
          <h3 id="history-h" className="text-[15px] font-semibold text-ac-fg">
            Position history
          </h3>
          <p className="text-[13px] text-ac-muted">Branch, department, designation and manager over time. Earlier history is never rewritten.</p>
        </div>
        {canManage && (
          <button type="button" className={primaryClass} onClick={() => setChanging(true)}>
            Change position
          </button>
        )}
      </div>
      {state.kind === "loading" ? (
        <div className="p-5">
          <LoadingRows rows={3} label="Loading positions" />
        </div>
      ) : state.kind !== "ok" ? (
        <div className="p-5">
          <ErrorState message={failMessage(state)} onRetry={reload} />
        </div>
      ) : state.data.length === 0 ? (
        <div className="p-5">
          <EmptyState title="No positions yet" />
        </div>
      ) : (
        <ScrollRegion label="Position history, scrollable">
          <table aria-label="Position history" className="w-full min-w-[760px] border-collapse text-[13px]">
            <thead className="bg-ac-surface-2">
              <tr>
                {["From", "Until", "Branch", "Department", "Designation", "Reports to", "State"].map((h) => (
                  <th key={h} scope="col" className={thClass}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ac-border">
              {state.data.map((p) => {
                const s = positionState(p, today);
                return (
                  <tr key={p.id}>
                    <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>{formatDate(p.effectiveFrom)}</td>
                    <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>{p.effectiveTo ? formatDate(p.effectiveTo) : "—"}</td>
                    <td className={cn(tdClass, "text-ac-fg")}>{p.branch.name}</td>
                    <td className={cn(tdClass, "text-ac-fg")}>{p.department.name}</td>
                    <td className={cn(tdClass, "text-ac-fg")}>{p.designation.name}</td>
                    <td className={cn(tdClass, "text-ac-fg")}>{p.reportingManager?.displayName ?? "—"}</td>
                    <td className={tdClass}>
                      <StatusPill status={s === "Current" ? "active" : s === "Scheduled" ? "scheduled" : "past"} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {changing && (
        <PositionDialog
          api={api}
          employee={employee}
          onClose={() => setChanging(false)}
          onDone={(p) => {
            setChanging(false);
            reload();
            onChanged(`New position from ${formatDate(p.effectiveFrom)}.`);
          }}
        />
      )}
    </section>
  );
}

function PositionDialog({ api, employee, onClose, onDone }: { api: ApiClient; employee: Employee; onClose: () => void; onDone: (p: Position) => void }) {
  const choices = useChoices(api);
  const [people] = useLoad(() => listEmployees(api, { limit: 100 }), [api]);
  const cur = employee.position;
  const [f, setF] = useState({
    effectiveFrom: "",
    branchId: cur?.branch.id ?? "",
    departmentId: cur?.department.id ?? "",
    designationId: cur?.designation.id ?? "",
    reportingManagerId: cur?.reportingManager?.id ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof f, string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const managers = useMemo(
    () => (people.kind === "ok" ? people.data.data.filter((p) => p.id !== employee.id && p.status !== "exited") : []),
    [people, employee.id],
  );
  const LABELS = { effectiveFrom: "Starts on", branchId: "Branch", departmentId: "Department", designationId: "Designation", reportingManagerId: "Reports to" };

  async function submit() {
    const e: typeof errors = {};
    if (!f.effectiveFrom) e.effectiveFrom = "Enter the date the position starts.";
    if (!f.branchId) e.branchId = "Choose a branch.";
    if (!f.departmentId) e.departmentId = "Choose a department.";
    if (!f.designationId) e.designationId = "Choose a designation.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const r = await changePosition(api, employee.id, {
      effectiveFrom: f.effectiveFrom,
      branchId: f.branchId,
      departmentId: f.departmentId,
      designationId: f.designationId,
      ...(f.reportingManagerId ? { reportingManagerId: f.reportingManagerId } : {}),
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid") {
      const next: typeof errors = {};
      for (const [ptr, code] of Object.entries(r.fields)) {
        if (ptr in LABELS) next[ptr as keyof typeof f] = employeeFieldMessage(code, LABELS[ptr as keyof typeof LABELS]);
      }
      setErrors(next);
      if (!Object.keys(next).length) setProblem(failMessage(r));
      return;
    }
    setProblem(r.kind === "not_found" ? "You can only move people within branches in your scope." : failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Change position"
      description={`For ${employee.displayName}. The current position ends the day the new one starts.`}
      submitLabel="Change position"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Starts on" type="date" value={f.effectiveFrom} onChange={set("effectiveFrom")} error={errors.effectiveFrom} />
      {choices ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField label="Branch" value={f.branchId} onChange={set("branchId")} error={errors.branchId} options={[{ value: "", label: "Choose" }, ...choices.branches]} />
          <SelectField label="Department" value={f.departmentId} onChange={set("departmentId")} error={errors.departmentId} options={[{ value: "", label: "Choose" }, ...choices.departments]} />
          <SelectField label="Designation" value={f.designationId} onChange={set("designationId")} error={errors.designationId} options={[{ value: "", label: "Choose" }, ...choices.designations]} />
        </div>
      ) : (
        <p className="text-[13px] text-ac-muted">Choosing a branch, department and designation needs access to the organisation structure.</p>
      )}
      <SelectField
        label="Reports to (optional)"
        value={f.reportingManagerId}
        onChange={set("reportingManagerId")}
        error={errors.reportingManagerId}
        hint="The first 100 people in the directory"
        options={[
          { value: "", label: "No manager" },
          ...(cur?.reportingManager && !managers.some((m) => m.id === cur.reportingManager!.id)
            ? [{ value: cur.reportingManager.id, label: cur.reportingManager.displayName }]
            : []),
          ...managers.map((m) => ({ value: m.id, label: `${m.displayName} · ${m.employeeCode}` })),
        ]}
      />
    </FormDialog>
  );
}

type EditForm = {
  firstName: string;
  middleName: string;
  lastName: string;
  preferredName: string;
  workEmail: string;
  mobilePhone: string;
  birthDate: string;
  joiningDate: string;
};

function EditDialog({
  api,
  employee,
  etag,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  employee: Employee;
  etag?: string;
  onClose: () => void;
  onSaved: (x: Employee, etag?: string) => void;
}) {
  const start: EditForm = {
    firstName: employee.firstName,
    middleName: employee.middleName ?? "",
    lastName: employee.lastName,
    preferredName: employee.preferredName ?? "",
    workEmail: employee.workEmail ?? "",
    mobilePhone: employee.mobilePhone ?? "",
    birthDate: employee.birthDate ?? "",
    joiningDate: employee.joiningDate,
  };
  const [f, setF] = useState<EditForm>(start);
  const [errors, setErrors] = useState<Partial<Record<keyof EditForm, string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: keyof EditForm) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const LABELS: Record<keyof EditForm, string> = {
    firstName: "First name",
    middleName: "Middle name",
    lastName: "Last name",
    preferredName: "Preferred name",
    workEmail: "Work email",
    mobilePhone: "Mobile",
    birthDate: "Date of birth",
    joiningDate: "Joining date",
  };

  async function submit() {
    const e: typeof errors = {};
    if (!f.firstName.trim()) e.firstName = "Enter a first name.";
    if (!f.lastName.trim()) e.lastName = "Enter a last name.";
    if (!f.joiningDate) e.joiningDate = "Enter the joining date.";
    if (f.mobilePhone.trim() && !/^\+?[0-9 ()-]{6,20}$/.test(f.mobilePhone.trim())) e.mobilePhone = "Enter digits, spaces and + only.";
    if (f.birthDate && f.joiningDate && f.birthDate >= f.joiningDate) e.birthDate = "The date of birth must be before the joining date.";
    setErrors(e);
    if (Object.keys(e).length) return;
    if (!etag) return setProblem("This record can't be edited right now. Refresh the page.");
    // Only what changed; an emptied optional field is sent as null, which clears it.
    const body: Record<string, string | null> = {};
    for (const k of Object.keys(start) as (keyof EditForm)[]) {
      const v = f[k].trim();
      if (v === start[k]) continue;
      body[k] = v === "" && k !== "firstName" && k !== "lastName" && k !== "joiningDate" ? null : v;
    }
    if (Object.keys(body).length === 0) return onClose();
    setBusy(true);
    setProblem(null);
    const r = await updateEmployee(api, employee.id, etag, body as EmployeePatch);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data, r.etag);
    if (r.kind === "stale") return setProblem("This record changed since you opened it. Close this, refresh the page and edit again.");
    if (r.kind === "invalid") {
      const next: typeof errors = {};
      for (const [ptr, code] of Object.entries(r.fields)) if (ptr in LABELS) next[ptr as keyof EditForm] = employeeFieldMessage(code, LABELS[ptr as keyof EditForm]);
      setErrors(next);
      if (!Object.keys(next).length) setProblem(failMessage(r));
      return;
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title="Edit details" description={`${employee.displayName} · ${employee.employeeCode}`} submitLabel="Save" busy={busy} problem={problem} onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="First name" value={f.firstName} maxLength={100} onChange={set("firstName")} error={errors.firstName} />
        <TextField label="Last name" value={f.lastName} maxLength={100} onChange={set("lastName")} error={errors.lastName} />
        <TextField label="Middle name (optional)" value={f.middleName} maxLength={100} onChange={set("middleName")} error={errors.middleName} />
        <TextField label="Preferred name (optional)" value={f.preferredName} maxLength={100} onChange={set("preferredName")} error={errors.preferredName} />
        <TextField label="Work email (optional)" type="email" value={f.workEmail} maxLength={320} onChange={set("workEmail")} error={errors.workEmail} />
        <TextField label="Mobile (optional)" type="tel" value={f.mobilePhone} maxLength={20} onChange={set("mobilePhone")} error={errors.mobilePhone} />
        <TextField label="Date of birth (optional)" type="date" value={f.birthDate} onChange={set("birthDate")} error={errors.birthDate} />
        <TextField label="Joining date" type="date" value={f.joiningDate} onChange={set("joiningDate")} error={errors.joiningDate} />
      </div>
    </FormDialog>
  );
}
