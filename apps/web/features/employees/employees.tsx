"use client";
// Employees (03-02 directory, 01-02 a person's profile; HR-001 to HR-004, HR-016). The
// directory lists the company's people (no personal data); a profile shows the record the
// caller's branch scope allows, its position history, and, for records managers, edits with
// the record's version and position changes from a date. The server decides and answers;
// nothing here is optimistic.
import { dropParam, onQuickAction } from "@/features/shell/header-logic";
import Link from "next/link";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { BadgeCheck, ChevronLeft, ChevronRight, CalendarDays, IdCard, LayoutGrid, Mail, Pencil, Phone, Plus, TableProperties, Undo2, UserRound, Save, ArrowUpDown, Building2, Search, Users, X, Megaphone, UsersRound, FolderInput, Lock } from "lucide-react";
import { SelectionBar, type SelectionAction } from "@/components/app/selection-bar";
import { BulkActionDialog, type BulkKind, type Selected } from "./bulk-actions";
import type { ApiClient } from "@acube/api-client";
import { Busy, EmptyState, ErrorState, FormDialog, LoadingRows, PageHeader, SelectField, StatusPill, TabCount, TextField, buttonClass, cardClass, primaryClass, tabClass, tabStripClass, IconTip, inputClass } from "@/components/app/kit";
import { FormDrawer } from "@/components/app/form-drawer";
import { FilterMenu, type FilterValue } from "@/components/app/filter-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { fieldMessage, goToSignIn, useLoad, type Loaded } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listBranches, listDepartments, listDesignations } from "@/features/organization/org-client";
import { employeeMonth, type AttendanceMonth } from "@/features/attendance/attendance-client";
import { employeeBalances, listRequests, type LeaveBalance, type LeaveRequest } from "@/features/leave/leave-client";
import {
  addBankAccount,
  changeBankAccount,
  changePosition,
  getEmployeePan,
  getEmployeePtExemption,
  revealEmployeePan,
  setEmployeePan,
  setEmployeePtExemption,
  getEmployeeStatutoryNumbers,
  setEmployeeStatutoryNumbers,
  statutoryNumber,
  createEmployee,
  inviteEmployee,
  invitationProblem,
  listBankAccounts,
  getEmployee,
  getProfileStatus,
  verifyEmployee,
  CLEARED_WORDS,
  type ProfileStatus,
  listEmployees,
  listPositions,
  updateEmployee,
  type BankAccount,
  type BankAction,
  type DirectorySort,
  type Employee,
  type EmployeeCreate,
  type EmployeePan,
  type EmployeePtExemption,
  type EmployeeStatutoryNumbers,
  type PtExemptionClass,
  type Gender,
  type EmploymentType,
  type EmployeePatch,
  type EmployeeStatus,
  type EmployeePage,
  type EmployeeSummary,
  type Position,
} from "./employees-client";
import { BankStatus } from "./bank-status";
import { PersonPicker } from "./person-picker";
import { addressLine, dash, validateContact } from "./profile-changes-logic";
import { CopyButton, ProfileHero, heroButtonClass, heroPrimaryClass } from "./profile-hero";
import { joinedOn, tenure, tenureWords } from "./profile-logic";
import { ProfileOverview, panelActionClass, shiftToday } from "./profile-overview";
import { getSkills, type SkillsView } from "./skills-client";
import { ListExportButton } from "@/features/files/list-export";
import { avatarColour } from "@/components/shell/account-menu";
import { listDocuments } from "@/features/files/documents-client";

// ---- Shared ----

/**
 * An employee status in words. "onboarding" (IMP-121: added by HR's onboarding, not yet joined)
 * reads "Joining": the design has no pre-joining word (IMP-122).
 */
export const EMPLOYEE_STATUS_WORDS: Record<EmployeeStatus, string> = {
  onboarding: "Joining",
  probation: "Probation",
  active: "Active",
  on_notice: "On notice",
  exited: "Exited",
};

/** An employee's status pill, in the words above. */
export function EmployeeStatusPill({ status }: { status: EmployeeStatus }) {
  return <StatusPill status={status} label={EMPLOYEE_STATUS_WORDS[status] ?? undefined} />;
}

const STATUSES: { id: "" | EmployeeStatus; label: string }[] = [
  { id: "", label: "All" },
  { id: "onboarding", label: EMPLOYEE_STATUS_WORDS.onboarding },
  { id: "active", label: "Active" },
  { id: "probation", label: "Probation" },
  { id: "on_notice", label: "On notice" },
  { id: "exited", label: "Exited" },
];

/** The directory's orders (the API's sort values). */
const SORTS: { value: DirectorySort; label: string }[] = [
  { value: "lastName", label: "Last name, A to Z" },
  { value: "-lastName", label: "Last name, Z to A" },
  { value: "employeeCode", label: "Employee ID, lowest first" },
  { value: "-employeeCode", label: "Employee ID, highest first" },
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
export const todayISO = () => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? "")
    .join("")
    .toUpperCase();

/** sm is the design's 30px table avatar (Employees.dc.html L2232; UX-B-013); card is the 40px
 * avatar of the card view (`.ecard`; UX-B-014). */
/** A person's initials on their own colour from the design's palette (Main.dc.html `AV`; UX-B-013),
 * picked by name so it is the same on every screen; white initials pass 4.5:1 on each (IMP-075). */
export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" | "card" }) {
  return (
    <span
      aria-hidden="true"
      style={{ background: avatarColour(name) }}
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-semibold text-white",
        size === "lg" ? "size-16 text-[20px]" : size === "sm" ? "size-[30px] text-[11px]" : size === "card" ? "size-10 text-[13px]" : "size-9 text-[12px]",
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

// The design's table header row (Main.dc.html .tbl th: surface-2, 11px/600, .06em, uppercase, 9px 16px;
// UX-B-009, UX-E-106, UX-E-419). Every table that uses it gets the tinted row.
export const thClass = "bg-ac-surface-2 px-4 py-[9px] text-left text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase";
export const tdClass = "px-4 py-3 align-middle";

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

/** UX-B-013: the most people one bulk action takes (the API's limit, D-80 (13)). */
const BULK_MAX = 200;

type Query = { q?: string; status?: EmployeeStatus; branchId?: string; departmentId?: string; sort?: DirectorySort };

// The directory's two views (Employees.dc.html `.tview`, `.tcards`; UX-B-014). The choice is
// remembered as the export remembers it (store("acube.view." + key)); until one is made, a screen
// under 720px shows the cards, so a phone does not scroll the table sideways. Only one view is
// rendered, so each name and link exists once.
type DirectoryView = "table" | "cards";
const VIEW_KEY = "acube.view.employees";
const PHONE = "(max-width: 719.98px)";

function rememberedView(): DirectoryView | null {
  try {
    const v = window.localStorage.getItem(VIEW_KEY);
    return v === "cards" || v === "table" ? v : null;
  } catch {
    return null;
  }
}
// What is remembered changes only through the switch below, which re-renders by itself.
const noChange = () => () => {};

function watchPhone(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const m = window.matchMedia(PHONE);
  m.addEventListener?.("change", onChange);
  return () => m.removeEventListener?.("change", onChange);
}
const isPhone = () => typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches;

function useDirectoryView(): [DirectoryView, (v: DirectoryView) => void] {
  // The table on the server and while hydrating, then what is remembered or what fits the screen.
  const remembered = useSyncExternalStore(noChange, rememberedView, () => null);
  const phone = useSyncExternalStore(watchPhone, isPhone, () => false);
  // A choice made here wins, so the switch works even where it cannot be remembered.
  const [chosen, setChosen] = useState<DirectoryView | null>(null);
  return [
    chosen ?? remembered ?? (phone ? "cards" : "table"),
    (v: DirectoryView) => {
      setChosen(v);
      try {
        window.localStorage.setItem(VIEW_KEY, v);
      } catch {
        // Not remembered, but still switched.
      }
    },
  ];
}

/** One person as a card (Employees.dc.html `.ecard`): the same facts as their table row. */
function EmployeeCard({ x, canViewRecords, today }: { x: EmployeeSummary; canViewRecords: boolean; today: string }) {
  const p = x.position;
  // The directory gives the joining date only to those who may read the record; without one the
  // row is left out. Time served is counted to today, so it is left off for someone who has left:
  // the directory has no exit date.
  const since = joinedOn(x);
  const months = x.status === "exited" ? null : tenure(since, today);
  // A joiner has no position yet: a phone, one card to a row, skips their three dashes (IMP-428).
  const quiet = p ? undefined : "max-sm:hidden";
  const facts: [string, string][] = [
    ["Department", p?.department.name ?? "—"],
    ["Branch", p?.branch.name ?? "—"],
    ["Reports to", p?.reportingManager?.displayName ?? "—"],
    ...(since ? [["Joined", [formatDate(since), months != null ? tenureWords(months) : null].filter(Boolean).join(" · ")] as [string, string]] : []),
  ];
  return (
    <article aria-label={x.displayName} className="flex h-full min-w-0 flex-col rounded-[10px] border border-ac-border bg-ac-card">
      <div className="flex min-w-0 items-center gap-3 px-4 pt-4">
        <Avatar name={x.displayName} size="card" />
        <div className="grid min-w-0">
          {canViewRecords ? (
            <Link href={`/hr/employees/${x.id}`} className="text-[14px] font-semibold break-words text-ac-link hover:underline">
              {x.displayName}
            </Link>
          ) : (
            <span className="text-[14px] font-semibold break-words text-ac-fg">{x.displayName}</span>
          )}
          <span className="text-[12px] break-words text-ac-muted">{p ? p.designation.name : "No position today"}</span>
        </div>
      </div>
      <dl className="grid flex-1 content-start gap-1.5 px-4 py-3 text-[12.5px]">
        {facts.map(([k, v]) => (
          <div key={k} className={cn("grid grid-cols-[88px_minmax(0,1fr)] gap-2", k !== "Joined" && quiet)}>
            <dt className="text-ac-muted">{k}</dt>
            <dd className="break-words text-ac-fg">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-ac-border px-4 py-2.5">
        <EmployeeStatusPill status={x.status} />
        <span className="font-mono text-[12px] break-all text-ac-muted">{x.employeeCode}</span>
        {canViewRecords && (
          <Link href={`/hr/employees/${x.id}`} aria-label={`View ${x.displayName}`} className={cn(buttonClass, "ml-auto h-7 border-transparent bg-transparent px-2.5 text-[12px]")}>
            View
          </Link>
        )}
      </div>
    </article>
  );
}

export function EmployeeDirectory({
  api,
  canViewRecords,
  canManage,
  startAdding = false,
  header,
  canExport = false,
  canAnnounce = false,
  canManageDocuments = false,
  canManageUsers = false,
}: {
  api: ApiClient;
  canViewRecords: boolean;
  canManage: boolean;
  /** UX-B-013 (D-80 (13)): the bulk actions each right allows: Announce (announcements.manage),
   * Send document request (employees.documents.manage), Revoke portal access (users.manage);
   * Assign manager and Move branch come with canManage. */
  canAnnounce?: boolean;
  canManageDocuments?: boolean;
  canManageUsers?: boolean;
  /** D-75 (UX-B-011): Export, the whole directory as a private CSV file, for employees.export holders. */
  canExport?: boolean;
  /** Opened from the top bar's quick action (IMP-075); only for someone who may add. */
  startAdding?: boolean;
  /** The page header (UX-B-010): the directory draws it so Add employee sits beside the title. */
  header?: { title: string; description?: ReactNode; actions?: ReactNode };
}) {
  const [query, setQuery] = useState<Query>({});
  const [text, setText] = useState("");
  const [branch, setBranch] = useState("");
  const [department, setDepartment] = useState("");
  const [sort, setSort] = useState<DirectorySort>("lastName");
  const [textError, setTextError] = useState<string | undefined>();
  // UX-B-009 (D-79): the pages read after the first and the one on screen (0 is the first);
  // Previous shows a page already read, Next reads the one after it by cursor.
  const [more, setMore] = useState<{ pages: { rows: readonly EmployeeSummary[]; next: string | null; total?: number }[]; index: number; busy: boolean; fail?: Fail }>({
    pages: [],
    index: 0,
    busy: false,
  });
  const [adding, setAdding] = useState(startAdding && canManage);
  // The quick action's ?new=1 has done its work: a reload should not reopen the dialog.
  useEffect(() => {
    if (startAdding) dropParam("new");
  }, [startAdding]);
  // On this page already, the top bar's Add employee asks by event (IMP-075).
  useEffect(() => (canManage ? onQuickAction("add-employee", () => setAdding(true)) : undefined), [canManage]);
  const choices = useChoices(api);
  const generation = useRef(0);
  const toolbarId = useId();
  const [view, setView] = useDirectoryView();
  const [selected, setSelected] = useState<Selected[]>([]);
  const [bulk, setBulk] = useState<BulkKind | null>(null);

  const key = JSON.stringify(query);
  // The query the rows on screen answer; until the current one's answer arrives, the old
  // rows and their next-page cursor are not shown (CL-S6A-1 #3).
  const [shown, setShown] = useState<string | null>(null);
  const [page, reload] = useLoad(async () => {
    const gen = ++generation.current;
    const r = await listEmployees(api, query);
    if (gen === generation.current) {
      setMore({ pages: [], index: 0, busy: false });
      setShown(key);
    }
    return r;
  }, [api, query]);
  const settled = shown === key;

  type Picks = { status?: EmployeeStatus; text: string; branch: string; department: string; sort: DirectorySort };
  const picks = (): Picks => ({ status: query.status, text, branch, department, sort });
  // Turns the toolbar's choices into the API query; null while the search text is one character.
  const build = (p: Picks, strict: boolean): Query | null => {
    const q = p.text.trim();
    if (q.length === 1) {
      if (strict) setTextError("Enter at least 2 characters.");
      return null;
    }
    setTextError(undefined);
    return {
      ...(q ? { q } : {}),
      ...(p.status ? { status: p.status } : {}),
      ...(p.branch ? { branchId: p.branch } : {}),
      ...(p.department ? { departmentId: p.department } : {}),
      ...(p.sort !== "lastName" ? { sort: p.sort } : {}),
    };
  };
  const apply = (over: Partial<Picks>, strict = false) => {
    const next = build({ ...picks(), ...over }, strict);
    if (next) setQuery(next);
  };

  // UX-B-012: the search runs as you type, after a short pause; Enter runs it at once.
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) return;
    const t = setTimeout(() => apply({}), 350);
    return () => clearTimeout(t);
    // Only the text starts the pause; the other choices apply at once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  function search(e: FormEvent) {
    e.preventDefault();
    apply({}, true);
  }

  function pickStatus(status: "" | EmployeeStatus) {
    apply({ status: status || undefined });
  }

  function pickFilters(v: FilterValue) {
    // One value per field: the directory's API filters by one branch and one department.
    const last = (xs?: string[]) => xs?.at(-1) ?? "";
    const nextBranch = last(v.branch);
    const nextDepartment = last(v.department);
    setBranch(nextBranch);
    setDepartment(nextDepartment);
    apply({ branch: nextBranch, department: nextDepartment });
  }

  function pickSort(next: DirectorySort) {
    setSort(next);
    apply({ sort: next });
  }

  const firstPage = page.kind === "ok" ? { rows: page.data.data, next: page.data.page.nextCursor ?? null, total: page.data.total } : { rows: [], next: null };
  const current = more.index === 0 ? firstPage : more.pages[more.index - 1]!;
  async function nextPage() {
    if (more.busy) return;
    if (more.index < more.pages.length) return setMore((m) => ({ ...m, index: m.index + 1, fail: undefined }));
    if (!current.next) return;
    const gen = generation.current;
    setMore((m) => ({ ...m, busy: true, fail: undefined }));
    const r = await listEmployees(api, { ...query, cursor: current.next });
    if (gen !== generation.current) return;
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setMore((m) => ({ ...m, busy: false, fail: r }));
    setMore((m) => ({ pages: [...m.pages, { rows: r.data.data as readonly EmployeeSummary[], next: r.data.page.nextCursor ?? null, total: r.data.total }], index: m.index + 1, busy: false }));
  }
  function previousPage() {
    setMore((m) => (m.index > 0 ? { ...m, index: m.index - 1, fail: undefined } : m));
  }

  const rows = current.rows;
  // Where the page on screen starts: the rows of the pages before it.
  const before = more.index === 0 ? 0 : firstPage.rows.length + more.pages.slice(0, more.index - 1).reduce((n, x) => n + x.rows.length, 0);
  const hasNext = !!current.next || more.index < more.pages.length;
  // What the list says of itself (UX-B-009, UX-B-012, UX-B-013), each only when it is given: how
  // many people match (the newest answer's figure; never a count of the pages loaded), how many
  // have each status under the same search and filters, and a joining date for the people whose
  // record the viewer may read.
  const total = page.kind === "ok" ? (more.pages.at(-1)?.total ?? page.data.total) : undefined;
  const statusCounts = page.kind === "ok" ? page.data.statusCounts : undefined;
  const countOf = (id: "" | EmployeeStatus) => (statusCounts ? (id ? statusCounts[id] : STATUSES.reduce((n, x) => n + (x.id ? statusCounts[x.id] : 0), 0)) : undefined);
  const showJoined = rows.some((x) => joinedOn(x));

  // UX-B-013: the rows picked for a bulk action, in the order picked, at most 200 (the API's limit).
  const bulkActions: SelectionAction[] = [
    ...(canAnnounce ? [{ label: "Announce", icon: Megaphone, primary: true, onClick: () => setBulk("announce") }] : []),
    ...(canManage
      ? [
          { label: "Assign manager", icon: UsersRound, onClick: () => setBulk("manager") },
          { label: "Move branch", icon: Building2, onClick: () => setBulk("branch") },
        ]
      : []),
    ...(canManageDocuments ? [{ label: "Send document request", icon: FolderInput, onClick: () => setBulk("document") }] : []),
    ...(canManageUsers ? [{ label: "Revoke portal access", icon: Lock, danger: true, onClick: () => setBulk("revoke") }] : []),
  ] as SelectionAction[];
  const selectable = bulkActions.length > 0 && view === "table";
  const picked = new Set(selected.map((s) => s.id));
  const full = selected.length >= BULK_MAX;
  const togglePerson = (x: EmployeeSummary, on: boolean) =>
    setSelected((s) => (on ? (s.length >= BULK_MAX || s.some((y) => y.id === x.id) ? s : [...s, { id: x.id, name: x.displayName }]) : s.filter((y) => y.id !== x.id)));
  const allOnScreen = rows.slice(0, BULK_MAX);
  const everyPicked = rows.length > 0 && allOnScreen.every((x) => picked.has(x.id));
  const headings = ["Employee", "Department", "Designation", "Branch", "Manager", "Status", ...(showJoined ? ["Joined"] : [])];

  // Add employee beside the title (Employees.dc.html L2228, plus icon); inside the card only when
  // the page draws no header.
  const addButton = canManage ? (
    <button type="button" className={primaryClass} onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" className="size-4" />
      Add employee
    </button>
  ) : null;
  return (
    <>
    {header && (
      <PageHeader
        title={header.title}
        description={header.description}
        actions={
          header.actions || addButton || canExport ? (
            <>
              {header.actions}
              {canExport && <ListExportButton api={api} kind="directory" ghost />}
              {addButton}
            </>
          ) : undefined
        }
      />
    )}
    <section aria-label="Directory" className={cn(cardClass, "min-w-0")}>
      {/* The export's table toolbar (Employees.dc.html L1019-1045; UX-B-012): the inline search
          with its icon, the Filter and Sort menus, and the status segment on the right. */}
      <div className="grid gap-2.5 border-b border-ac-border px-4 py-3">
        {!header && addButton && <div className="flex justify-end">{addButton}</div>}
        <div className="flex flex-wrap items-start gap-2">
          <form role="search" aria-label="Find employees" onSubmit={search} noValidate className="grid w-[250px] gap-1 max-sm:w-full">
            <div className="relative">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ac-muted" />
              <input
                type="search"
                aria-label="Search employees"
                placeholder="Search name or employee ID"
                value={text}
                maxLength={100}
                onChange={(e) => {
                  typed.current = true;
                  setText(e.target.value);
                }}
                aria-invalid={textError ? true : undefined}
                aria-describedby={textError ? `${toolbarId}-q` : undefined}
                className={cn(inputClass, "h-8 pl-8 text-[13px]")}
              />
            </div>
            {textError && (
              <p id={`${toolbarId}-q`} className="text-[12px] text-ac-error">
                {textError}
              </p>
            )}
          </form>
          {choices && (
            <FilterMenu
              fields={[
                { id: "branch", label: "Branch", icon: Building2, options: choices.branches },
                { id: "department", label: "Department", icon: Users, options: choices.departments },
              ]}
              value={{ ...(branch ? { branch: [branch] } : {}), ...(department ? { department: [department] } : {}) }}
              onChange={pickFilters}
            />
          )}
          <DropdownMenu>
            <DropdownMenuTrigger className={buttonClass}>
              <ArrowUpDown aria-hidden="true" className="size-4" />
              Sort
              <span className="sr-only">{`, ${SORTS.find((o) => o.value === sort)?.label}`}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[220px]">
              <DropdownMenuRadioGroup value={sort} onValueChange={(v) => pickSort(v as DirectorySort)}>
                {SORTS.map((o) => (
                  <DropdownMenuRadioItem key={o.value} value={o.value}>
                    {o.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {/* The status segment (.tseg): a filter, so pressed buttons, not tabs. Each shows how many
              people have the status when the list counts them (Employees.dc.html L1033-1036): the
              answer's own figures under the search and filters, whatever status is chosen. Their
              place is kept while the first answer loads, and the figures of the last answer stay,
              dimmed, while a new search loads, so the toolbar does not move. */}
          <div role="group" aria-label="Status" className="ml-auto flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5 max-md:ml-0">
            {STATUSES.map((s) => {
              const on = (query.status ?? "") === s.id;
              const n = countOf(s.id);
              return (
                <button
                  key={s.id || "all"}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pickStatus(s.id)}
                  className={cn(
                    "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] outline-none ac-hit transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    on ? "bg-ac-card font-semibold text-ac-fg shadow-(--ac-shadow)" : "font-medium text-ac-muted hover:text-ac-fg",
                  )}
                >
                  {s.label}
                  {n !== undefined ? (
                    // Drawn as the figure alone; read as "Probation, 2 people".
                    <>
                      <span aria-hidden="true" className={cn("min-w-[2ch] text-center text-[11px] font-medium text-ac-muted tabular-nums", !settled && "opacity-50")}>
                        {n.toLocaleString("en-IN")}
                      </span>
                      <span className="sr-only">{`, ${n.toLocaleString("en-IN")} ${n === 1 ? "person" : "people"}`}</span>
                    </>
                  ) : (
                    page.kind === "loading" && <span aria-hidden="true" className="min-w-[2ch]" />
                  )}
                </button>
              );
            })}
          </div>
          {/* The view switch (.tview): the table, or the same people as cards. */}
          <div role="group" aria-label="View" className="flex gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5">
            {(
              [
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
                    "grid size-[26px] place-items-center rounded-[7px] outline-none ac-hit transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    view === v ? "bg-ac-card text-ac-fg shadow-(--ac-shadow)" : "text-ac-muted hover:text-ac-fg",
                  )}
                >
                  <Icon aria-hidden="true" className="size-[15px]" />
                </button>
              </IconTip>
            ))}
          </div>
        </div>
        {(branch || department) && choices && (
          <ul aria-label="Applied filters" className="flex flex-wrap gap-1.5">
            {(
              [
                ["branch", "Branch", Building2, branch, choices.branches],
                ["department", "Department", Users, department, choices.departments],
              ] as const
            )
              .filter(([, , , v]) => v)
              .map(([field, label, Icon, v, opts]) => {
                const words = opts.find((o) => o.value === v)?.label ?? v;
                return (
                  <li key={field} className="inline-flex h-7 items-center gap-1.5 rounded-full border border-ac-border bg-ac-card pr-1 pl-2.5 text-[12px] text-ac-fg-2">
                    <Icon aria-hidden="true" className="size-3.5 text-ac-muted" />
                    {label}: <span className="font-semibold text-ac-fg">{words}</span>
                    <IconTip tip="Remove filter">
                      <button
                        type="button"
                        aria-label={`Remove filter ${label}: ${words}`}
                        onClick={() => pickFilters({ ...(field !== "branch" && branch ? { branch: [branch] } : {}), ...(field !== "department" && department ? { department: [department] } : {}) })}
                        className="grid size-5 place-items-center rounded-full text-ac-muted outline-none ac-hit hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                      >
                        <X aria-hidden="true" className="size-3.5" />
                      </button>
                    </IconTip>
                  </li>
                );
              })}
          </ul>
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
      ) : (
        <>
          {view === "cards" ? (
            rows.length === 0 ? (
              // The same words as the table's empty row (UX-B-049).
              <div className="px-4 py-10 text-center">
                <p className="text-[13px] font-semibold text-ac-fg">No one matches</p>
                <p className="mt-1 text-[12px] text-ac-muted">Try another name, status or branch.</p>
              </div>
            ) : (
              // Three columns, two under 1100px, one under 640px (Employees.dc.html `.tcards`).
              <ul aria-label="Employees" className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
                {rows.map((x) => (
                  <li key={x.id} className="min-w-0">
                    <EmployeeCard x={x} canViewRecords={canViewRecords} today={todayISO()} />
                  </li>
                ))}
              </ul>
            )
          ) : (
          <ScrollRegion label="Employees, scrollable">
            <table aria-label="Employees" className={cn("w-full border-collapse text-[13px] [&_td]:px-3 [&_th]:px-3", showJoined ? "min-w-[1040px]" : "min-w-[940px]")}>
              <thead className="bg-ac-surface-2">
                <tr>
                  {selectable && (
                    <th scope="col" className={cn(thClass, "w-10 pr-0")}>
                      <input
                        type="checkbox"
                        aria-label="Select all on screen"
                        className="block size-4 accent-(--ac-primary)"
                        checked={everyPicked}
                        ref={(el) => {
                          if (el) el.indeterminate = selected.length > 0 && !everyPicked;
                        }}
                        onChange={(e) => setSelected(e.target.checked ? allOnScreen.map((x) => ({ id: x.id, name: x.displayName })) : [])}
                      />
                    </th>
                  )}
                  {headings.map((h) => (
                    <th key={h} scope="col" className={thClass}>
                      {h}
                    </th>
                  ))}
                  {canViewRecords && (
                    <th scope="col" className={cn(thClass, "w-[72px]")}>
                      <span className="sr-only">Open</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-ac-border">
                {/* No match is a row inside the table (Employees.dc.html L1184), not a second card (UX-B-049). */}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={headings.length + (canViewRecords ? 1 : 0) + (selectable ? 1 : 0)} className="px-4 py-10 text-center">
                      <p className="text-[13px] font-semibold text-ac-fg">No one matches</p>
                      <p className="mt-1 text-[12px] text-ac-muted">Try another name, status or branch.</p>
                    </td>
                  </tr>
                )}
                {rows.map((x) => (
                  <tr key={x.id} className={cn(picked.has(x.id) && "bg-ac-primary-soft/40")}>
                    {selectable && (
                      <td className={cn(tdClass, "w-10 pr-0")}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${x.displayName}`}
                          className="block size-4 accent-(--ac-primary)"
                          checked={picked.has(x.id)}
                          disabled={full && !picked.has(x.id)}
                          onChange={(e) => togglePerson(x, e.target.checked)}
                        />
                      </td>
                    )}
                    <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                      <span className="flex items-center gap-3">
                        <Avatar name={x.displayName} size="sm" />
                        {/* The ID sits beside the name, so the email has a line of its own and is never cut
                            mid-word (the export draws "ID · email" on one line; IMP-428). */}
                        <span className="grid min-w-0">
                          <span className="flex items-baseline gap-x-2">
                            {canViewRecords ? (
                              <a href={`/hr/employees/${x.id}`} className="font-medium break-words text-ac-link hover:underline">
                                {x.displayName}
                              </a>
                            ) : (
                              <span className="font-medium break-words text-ac-fg">{x.displayName}</span>
                            )}{" "}
                            <span className="text-[12px] whitespace-nowrap text-ac-muted">{x.employeeCode}</span>
                          </span>
                          {x.workEmail && (
                            <span title={x.workEmail} className="max-w-[260px] truncate text-[12px] text-ac-muted">
                              {x.workEmail}
                            </span>
                          )}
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
                      <EmployeeStatusPill status={x.status} />
                    </td>
                    {/* Joined (Employees.dc.html L2232): the list gives the date only for a record
                        the viewer may read; anyone else's cell holds the dash of an empty value. */}
                    {showJoined && <td className={cn(tdClass, "whitespace-nowrap text-ac-fg tabular-nums")}>{formatDate(joinedOn(x))}</td>}
                    {canViewRecords && (
                      <td className={cn(tdClass, "text-right")}>
                        <a href={`/hr/employees/${x.id}`} aria-label={`View ${x.displayName}`} className={cn(buttonClass, "h-7 border-transparent bg-transparent px-2.5 text-[12px]")}>
                          View
                        </a>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
          )}
          {/* The table's footer (Employees.dc.html L1307-1312; UX-B-009): "Showing 26–50 of N" from
              the list's own total (only the range when it gives none), with Previous and Next at its
              right; the directory reads a page at a time by cursor. */}
          {settled && (total !== undefined || hasNext || more.index > 0 || more.fail) && (
            <div className="flex min-h-14 flex-wrap items-center gap-3 border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">
              {total !== undefined && (
                <p className="tabular-nums" aria-live="polite">
                  {rows.length === 0
                    ? `Showing 0 of ${total.toLocaleString("en-IN")}`
                    : `Showing ${(before + 1).toLocaleString("en-IN")}–${(before + rows.length).toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")}`}
                </p>
              )}
              {more.fail && <p className="text-[13px] text-ac-error">{failMessage(more.fail)}</p>}
              {(hasNext || more.index > 0) && (
                <nav aria-label="Directory pages" className="ml-auto flex items-center gap-2">
                  <button type="button" className={buttonClass} disabled={more.index === 0 || more.busy} onClick={previousPage}>
                    <ChevronLeft aria-hidden="true" className="size-4" />
                    Previous page
                  </button>
                  <button type="button" className={buttonClass} disabled={!hasNext} aria-disabled={more.busy || undefined} onClick={() => void nextPage()}>
                    <Busy busy={more.busy} label="Loading the next page">
                      Next page
                      <ChevronRight aria-hidden="true" className="size-4" />
                    </Busy>
                  </button>
                </nav>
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
            toasts.success({ title: "Employee added", description: `${x.displayName} added as ${x.employeeCode}. Send an invitation from their profile when they need to sign in.` });
            reload();
          }}
        />
      )}
      {selectable && (
        <SelectionBar
          count={selected.length}
          noun={["person", "people"]}
          selectAll={rows.length <= BULK_MAX ? { n: rows.length, onClick: () => setSelected(rows.map((x) => ({ id: x.id, name: x.displayName }))) } : undefined}
          actions={bulkActions}
          onClear={() => setSelected([])}
        />
      )}
      {bulk && (
        <BulkActionDialog
          api={api}
          kind={bulk}
          selected={selected}
          branches={choices?.branches ?? null}
          onClose={(finished, changed) => {
            setBulk(null);
            if (finished) setSelected([]);
            if (changed) reload();
          }}
        />
      )}
    </section>
    </>
  );
}

/** A wide table's sideways scroll, reachable by keyboard (WCAG 2.1.1). */
export function ScrollRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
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
  gender: "" | Gender;
  joiningDate: string;
  employmentType: EmploymentType;
  contractEnds: string;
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
  gender: "",
  joiningDate: "",
  employmentType: "full_time",
  contractEnds: "",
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

/** The design's choices (Profile, Personal); used for a state's women's professional-tax table (IMP-097). */
const GENDER_WORDS: Record<Gender, string> = { female: "Female", male: "Male", other: "Other" };
const GENDER_OPTIONS = [{ value: "", label: "Not recorded" }, ...(Object.keys(GENDER_WORDS) as Gender[]).map((g) => ({ value: g, label: GENDER_WORDS[g] }))];

/** The design's choices (Employees, "Employment type"); a fixed term carries its end (Z-22a). */
export const EMPLOYMENT_WORDS: Record<EmploymentType, string> = { full_time: "Full-time", fixed_term: "Contract (fixed-term)", intern: "Intern" };
const EMPLOYMENT_OPTIONS = (Object.keys(EMPLOYMENT_WORDS) as EmploymentType[]).map((t) => ({ value: t, label: EMPLOYMENT_WORDS[t] }));
const CONTRACT_ENDS_MISSING = "Enter the date the contract ends, after the joining date.";

/** "Contract (fixed-term), ends 11 Jul 2027", or the type's word. */
// D-61 (c): the working share of a full-time week, for part-time staff (10 to 100 in steps of 5).
const WORK_PERCENT_OPTIONS = Array.from({ length: 19 }, (_, i) => 100 - i * 5).map((n) => ({ value: String(n), label: n === 100 ? "Full time (100%)" : `Part time, ${n}%` }));
const workWords = (n: number) => (n >= 100 ? "Full time" : `Part time, ${n}% of a full-time week`);

function employmentWords(x: Pick<Employee, "employmentType" | "contractEnds">): string {
  const words = EMPLOYMENT_WORDS[x.employmentType];
  return x.employmentType === "fixed_term" && x.contractEnds ? `${words}, ends ${formatDate(x.contractEnds)}` : words;
}

/** A drawer's field group heading (Employees.dc.html .dw-head: 12px/700 uppercase, a dashed rule above). */
function DrawerSection({ title, note, first = false }: { title: string; note?: string; first?: boolean }) {
  return (
    <div className={cn("-mx-5 flex items-baseline gap-2 px-5", !first && "border-t border-dashed border-ac-border pt-3.5")}>
      <h3 className="text-[12px] font-bold tracking-[.06em] text-ac-fg-2 uppercase">{title}</h3>
      {note && <p className="text-[12px] text-ac-muted">{note}</p>}
    </div>
  );
}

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
    gender: "Gender",
    joiningDate: "Joining date",
    employmentType: "Employment type",
    contractEnds: "Contract ends",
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
    if (f.employmentType === "fixed_term" && (!f.contractEnds || (f.joiningDate && f.contractEnds <= f.joiningDate))) e.contractEnds = CONTRACT_ENDS_MISSING;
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
      ...(f.gender && { gender: f.gender }),
      joiningDate: f.joiningDate,
      ...(f.employmentType !== "full_time" && { employmentType: f.employmentType }),
      ...(f.employmentType === "fixed_term" && { contractEnds: f.contractEnds }),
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
    // The export's right drawer (Employees.dc.html L1338-1360; UX-B-015): fields under the Basics
    // and Job headings, required ones marked with the red asterisk.
    <FormDrawer title="Add employee" description="The employee ID is issued when you save." submitLabel="Add employee" submitIcon={<Plus aria-hidden="true" className="size-4" />} busy={busy} problem={problem} onClose={onClose} onSubmit={submit}>
      <DrawerSection title="Basics" first />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="First name" required value={f.firstName} maxLength={100} onChange={set("firstName")} error={errors.firstName} autoComplete="off" />
        <TextField label="Last name" required value={f.lastName} maxLength={100} onChange={set("lastName")} error={errors.lastName} autoComplete="off" />
        <TextField label="Middle name" value={f.middleName} maxLength={100} onChange={set("middleName")} error={errors.middleName} />
        <TextField label="Preferred name" value={f.preferredName} maxLength={100} onChange={set("preferredName")} error={errors.preferredName} />
        <TextField label="Work email" type="email" value={f.workEmail} maxLength={320} onChange={set("workEmail")} error={errors.workEmail} hint="Needed later to invite them to sign in" />
        <TextField label="Mobile" type="tel" value={f.mobilePhone} maxLength={20} onChange={set("mobilePhone")} error={errors.mobilePhone} />
        <TextField label="Date of birth" type="date" value={f.birthDate} onChange={set("birthDate")} error={errors.birthDate} />
        <SelectField label="Gender" value={f.gender} onChange={set("gender")} error={errors.gender} options={GENDER_OPTIONS} />
      </div>
      <DrawerSection title="Job" note="The first position runs from the joining date" />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Joining date" required type="date" value={f.joiningDate} onChange={set("joiningDate")} error={errors.joiningDate} />
        <SelectField label="Employment type" required value={f.employmentType} onChange={set("employmentType")} error={errors.employmentType} options={EMPLOYMENT_OPTIONS} />
        {f.employmentType === "fixed_term" && (
          <TextField label="Contract ends" required type="date" value={f.contractEnds} onChange={set("contractEnds")} error={errors.contractEnds} />
        )}
        <SelectField
          label="Status"
          required
          value={f.status}
          onChange={set("status")}
          options={[
            { value: "probation", label: "Probation" },
            { value: "active", label: "Active" },
          ]}
        />
        {choices ? (
          <>
            <SelectField label="Branch" required value={f.branchId} onChange={set("branchId")} error={errors.branchId} options={[{ value: "", label: "Choose" }, ...choices.branches]} />
            <SelectField label="Department" required value={f.departmentId} onChange={set("departmentId")} error={errors.departmentId} options={[{ value: "", label: "Choose" }, ...choices.departments]} />
            <SelectField label="Designation" required value={f.designationId} onChange={set("designationId")} error={errors.designationId} options={[{ value: "", label: "Choose" }, ...choices.designations]} />
          </>
        ) : (
          <p className="text-[13px] text-ac-muted sm:col-span-2">Choosing a branch, department and designation needs access to the organisation structure.</p>
        )}
      </div>
    </FormDrawer>
  );
}

// ---- 01-02 A person's profile ----

type Tab = "overview" | "personal" | "employment" | "bank" | "family" | "education" | "skills" | "travel" | "leave" | "attendance" | "documents" | "assets" | "separation";
type Person = { id: string; name: string };

/** The employee's sign-in account as HR sees it (KL-84). An invitation is offered only before acceptance. */
const SIGN_IN_TEXT: Record<Employee["signInStatus"], string> = {
  none: "No sign-in yet",
  invited: "Invitation sent, not accepted yet",
  active: "Signs in",
  disabled: "Sign-in disabled",
};

/** The answer of a read the viewer has no right to: nothing is asked of the API. */
function notAsked<T>(): Promise<Result<T>> {
  return Promise.resolve({ kind: "forbidden" });
}

/**
 * A read made about one thing (a person, a department), named by `made`. Its answer counts only
 * while `shown` names the same thing: when the profile moves to another person the earlier answer
 * is still loading, so one person's figures never sit under another's name.
 */
function useReadFor<T>(made: string, shown: string | undefined, load: () => Promise<Result<T>>, deps: readonly unknown[]): [Loaded<T>, () => void] {
  const [state, reload] = useLoad<{ of: string; value: T }>(async () => {
    const r = await load();
    return r.kind === "ok" ? { kind: "ok", data: { of: made, value: r.data } } : r;
  }, deps);
  if (state.kind !== "ok") return [state, reload];
  return [state.data.of === shown ? { kind: "ok", data: state.data.value } : { kind: "loading" }, reload];
}

export function EmployeeProfile({
  api,
  employeeId,
  canManage,
  canInvite = false,
  canViewBank = false,
  canManageBank = false,
  canViewDirectory = false,
  today,
  leave,
  attendance,
  documents,
  assets,
  separation,
  aadhaar,
  family,
  education,
  skills,
  travel,
}: {
  api: ApiClient;
  employeeId: string;
  canManage: boolean;
  canInvite?: boolean;
  canViewBank?: boolean;
  canManageBank?: boolean;
  /** employees.directory.view: the Overview's Team panel reads the person's department from the directory (UX-B-019). */
  canViewDirectory?: boolean;
  /** The company's business date (YYYY-MM-DD); the browser's date where the page gives none. */
  today?: string;
  /** The Leave tab's content (S10), for those who may see the person's leave. */
  leave?: (person: Person) => ReactNode;
  /** The Attendance tab's content (S9), for those who may see the person's attendance. */
  attendance?: (person: Person) => ReactNode;
  /** The Documents tab's content (IMP-120), for those who may see the person's documents. */
  documents?: (person: Person) => ReactNode;
  /** The Assets tab's content (Z-37a, D-27 (5)): the devices the person holds, for asset holders. */
  assets?: (person: Person) => ReactNode;
  /** The Separation tab's content (IMP-126), for exit managers. */
  separation?: (person: Person) => ReactNode;
  /** The Aadhaar last 4 digits on the Personal tab (IMP-171), for employee records holders. */
  aadhaar?: (person: Person) => ReactNode;
  /** The Family tab (Z-22c, IMP-251): members and nominations, for employee records holders. */
  family?: (person: Person) => ReactNode;
  /** The Education tab (HR-016, IMP-383): education and previous employment, for employee records holders. */
  education?: (person: Person) => ReactNode;
  /** The Skills tab (Z-41c1, IMP-341): skills and certifications, for employee records holders. It
   * reports each change, so the tab's count and the Overview stay current. */
  skills?: (person: Person, onChanged: (next: SkillsView) => void) => ReactNode;
  /** The Passport & visas tab (Z-41d, IMP-343), for employee records holders; never the manager. */
  travel?: (person: Person) => ReactNode;
}) {
  const [state, reloadRecord] = useLoad(() => getEmployee(api, employeeId), [api, employeeId]);
  const [tab, setTab] = useState<Tab>("overview");
  const [editing, setEditing] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [record, setRecord] = useState<{ x: Employee; etag?: string } | null>(null);
  const current = state.kind !== "ok" ? null : record && record.x.id === state.data.id ? record : { x: state.data, etag: state.etag };

  // The Overview's reads (UX-B-019). Each is made only where the viewer already has the right to
  // it: the same rights that give the Attendance, Leave and Skills tabs, and the directory. They
  // sit here, not in the panel, because the Skills tab's count and the Employment tab's shift
  // read them too.
  const day = today ?? todayISO();
  const canMonth = Boolean(attendance);
  const canLeave = Boolean(leave);
  const canSkills = Boolean(skills);
  // The person on screen: the earlier one, until the record asked for has arrived.
  const shownId = current?.x.id;
  const departmentId = canViewDirectory ? current?.x.position?.department.id : undefined;
  const [monthState, reloadMonth] = useReadFor<AttendanceMonth>(employeeId, shownId, () => (canMonth ? employeeMonth(api, employeeId, day.slice(0, 7)) : notAsked<AttendanceMonth>()), [api, employeeId, day, canMonth]);
  const [balances, reloadBalances] = useReadFor<LeaveBalance[]>(employeeId, shownId, () => (canLeave ? employeeBalances(api, employeeId, Number(day.slice(0, 4))) : notAsked<LeaveBalance[]>()), [api, employeeId, day, canLeave]);
  // Coming up (UX-B-019): the person's approved leave from today, for a viewer who reads their leave.
  const [comingLeave, reloadComingLeave] = useReadFor<LeaveRequest[]>(
    employeeId,
    shownId,
    async () => {
      if (!canLeave) return notAsked<LeaveRequest[]>();
      const r = await listRequests(api, { employeeId, status: "approved", from: day });
      return r.kind === "ok" ? { kind: "ok", data: [...r.data.data] } : r;
    },
    [api, employeeId, day, canLeave],
  );
  const [skillsLoad, reloadSkills] = useReadFor<SkillsView>(employeeId, shownId, () => (canSkills ? getSkills(api, { kind: "employee", employeeId, name: "" }) : notAsked<SkillsView>()), [api, employeeId, canSkills]);
  // D-77 (UX-B-018): the Documents tab's count, from the record's document list, for a viewer who
  // may see the documents; read again on leaving the tab, where an upload may have added one.
  const hasDocuments = !!documents;
  const onDocuments = tab === "documents";
  const [documentsLoad] = useReadFor<unknown[]>(employeeId, shownId, () => (hasDocuments && !onDocuments ? listDocuments(api, { kind: "employee", employeeId }) : notAsked<unknown[]>()), [api, employeeId, hasDocuments, onDocuments]);
  const [documentCount, setDocumentCount] = useState<{ id: string; n: number } | null>(null);
  // The last count read is kept while the tab is open (no read is made there); set while rendering,
  // only when it changed.
  const readCount = documentsLoad.kind === "ok" && shownId ? documentsLoad.data.length : null;
  if (readCount !== null && shownId && (documentCount?.id !== shownId || documentCount.n !== readCount)) setDocumentCount({ id: shownId, n: readCount });
  // UX-B-016, UX-B-019 (D-80 (1)-(3)): online, Verified by HR and Profile strength; the answer of
  // "Mark verified" is kept until the status is read again.
  const [statusLoad, reloadStatus] = useReadFor<ProfileStatus>(employeeId, shownId, () => getProfileStatus(api, employeeId), [api, employeeId]);
  const [marked, setMarked] = useState<{ id: string; s: ProfileStatus } | null>(null);
  const [verifying, setVerifying] = useState(false);
  const profileStatus = marked && marked.id === shownId ? marked.s : statusLoad.kind === "ok" ? statusLoad.data : null;
  const [team, reloadTeam] = useReadFor<EmployeePage>(departmentId ?? "", departmentId, () => (departmentId ? listEmployees(api, { departmentId }) : notAsked<EmployeePage>()), [api, departmentId]);
  // What the Skills tab answered with after a change there, until the profile reads them again.
  const [changedSkills, setChangedSkills] = useState<{ id: string; view: SkillsView } | null>(null);
  const skillsState: typeof skillsLoad = changedSkills && changedSkills.id === shownId ? { kind: "ok", data: changedSkills.view } : skillsLoad;

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "overview", label: "Overview" },
    // The design's order (Profile.dc.html L2598-2601: Overview, Personal, Employment, Skills, Bank &
    // IDs, Family, Education, Documents, Separation); the app's own tabs follow Documents (UX-B-018).
    { id: "personal", label: "Personal" },
    { id: "employment", label: "Employment" },
    // The export counts the certifications on Skills; shown once the profile has read them.
    ...(skills ? [{ id: "skills" as const, label: "Skills", count: skillsState.kind === "ok" ? skillsState.data.certifications.length : undefined }] : []),
    ...(canViewBank || canManageBank ? [{ id: "bank" as const, label: "Bank & IDs" }] : []),
    ...(family ? [{ id: "family" as const, label: "Family" }] : []),
    ...(education ? [{ id: "education" as const, label: "Education" }] : []),
    ...(documents ? [{ id: "documents" as const, label: "Documents", count: documentCount && documentCount.id === shownId ? documentCount.n : undefined }] : []),
    ...(travel ? [{ id: "travel" as const, label: "Passport & visas" }] : []),
    ...(leave ? [{ id: "leave" as const, label: "Leave" }] : []),
    ...(attendance ? [{ id: "attendance" as const, label: "Attendance" }] : []),
    ...(assets ? [{ id: "assets" as const, label: "Assets" }] : []),
    ...(separation ? [{ id: "separation" as const, label: "Separation" }] : []),
  ];
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  // Reading the record again drops the copy an edit answered with, so the server's current
  // record is shown (CL-S6A-1 #1; also after an invitation).
  const reload = () => {
    setRecord(null);
    reloadRecord();
  };

  if (state.kind === "loading") return <LoadingRows rows={5} label="Loading the profile" />;
  if (!current)
    return (
      <ErrorState
        message={state.kind === "not_found" ? "This employee can't be found, or is outside your branches." : failMessage(state as Fail)}
        onRetry={state.kind === "not_found" ? undefined : reload}
      />
    );
  const x = current.x;
  const position = x.position;
  const manager = position?.reportingManager;
  const person = { id: x.id, name: x.displayName };

  async function markVerified() {
    setVerifying(true);
    const r = await verifyEmployee(api, x.id);
    setVerifying(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't mark it verified", description: failMessage(r) });
    setMarked({ id: x.id, s: r.data });
    // No Undo: a change of bank account, PAN or address, or an approved change, clears it (D-80 (3)).
    toasts.success({ title: "Marked verified", description: `${x.displayName}'s record shows Verified by HR until their bank account, PAN or address changes.` });
  }

  async function sendInvitation() {
    setInviting(true);
    const r = await inviteEmployee(api, x.id);
    setInviting(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      const until = formatDate(r.data.expiresAt.slice(0, 10));
      toasts.success({ title: "Invitation sent", description: `Invitation sent to ${r.data.email}. The link works until ${until}; sending again replaces it.` });
      return reload();
    }
    toasts.error({ title: "Couldn't send the invitation", description: invitationProblem(r) });
  }

  function openTab(next: Tab, focus = false) {
    // Leave and attendance change on their own tabs; the Overview's figures are read again after them.
    if (tab === "leave" || tab === "attendance") {
      if (canMonth) reloadMonth();
      if (canLeave) reloadBalances();
    }
    setTab(next);
    if (focus) refs.current[next]?.focus();
  }

  function keyTabs(e: KeyboardEvent) {
    const i = tabs.findIndex((t) => t.id === tab);
    const next = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : e.key === "ArrowLeft" ? tabs[(i + tabs.length - 1) % tabs.length] : null;
    if (next) {
      e.preventDefault();
      openTab(next.id, true);
    }
  }

  const offerInvitation = canInvite && (x.signInStatus === "none" || x.signInStatus === "invited");
  const month = monthState.kind === "ok" ? monthState.data : null;
  const shift = canMonth && month ? shiftToday(month, day) : null;
  const label = tabs.find((t) => t.id === tab)?.label ?? "";

  return (
    <div className="grid min-w-0 gap-5">
      {/* The export's hero (Profile.dc.html L1076-1113; UX-B-016): the actions on the band, the name
          as the page's h1, the facts, and the tabs along the card's bottom edge. */}
      <ProfileHero
        headingId="person-h"
        name={x.displayName}
        pill={<EmployeeStatusPill status={x.status} />}
        title={position?.designation.name}
        sub={position ? `${position.department.name} · ${position.branch.name}` : "No position in effect today"}
        note={SIGN_IN_TEXT[x.signInStatus]}
        online={profileStatus?.online}
        verified={profileStatus?.verified}
        notice={
          profileStatus?.cleared && !profileStatus.verified
            ? `Verification cleared on ${formatDate(profileStatus.cleared.at.slice(0, 10))}: ${CLEARED_WORDS[profileStatus.cleared.reason]}.`
            : undefined
        }
        actions={
          offerInvitation || separation || canManage || (profileStatus?.canVerify && !profileStatus.verified) ? (
            <>
              {profileStatus?.canVerify && !profileStatus.verified && (
                <button type="button" className={heroButtonClass} disabled={verifying} onClick={() => void markVerified()}>
                  <Busy busy={verifying} label="Marking…" icon={BadgeCheck}>
                    Mark verified
                  </Busy>
                </button>
              )}
              {offerInvitation && (
                <button type="button" className={canManage || x.signInStatus === "invited" ? heroButtonClass : heroPrimaryClass} disabled={inviting} onClick={sendInvitation}>
                  <Busy busy={inviting} label="Sending…" icon={Mail}>
                    {x.signInStatus === "invited" ? "Resend invitation" : "Send invitation"}
                  </Busy>
                </button>
              )}
              {/* Profile.dc.html L2605: Initiate exit (undo) for exit managers, opening the Separation tab. */}
              {separation && (
                <button type="button" className={heroButtonClass} onClick={() => openTab("separation", true)}>
                  <Undo2 aria-hidden="true" className="size-4" />
                  Initiate exit
                </button>
              )}
              {canManage && (
                <button type="button" className={heroPrimaryClass} onClick={() => setEditing(true)}>
                  <Pencil aria-hidden="true" className="size-4" />
                  Edit profile
                </button>
              )}
            </>
          ) : undefined
        }
        facts={[
          { icon: Mail, label: "Work email", plain: true, value: x.workEmail ?? "—" },
          { icon: Phone, label: "Mobile", plain: true, value: x.mobilePhone ?? "No mobile number" },
          manager
            ? {
                icon: UserRound,
                label: "Reports to",
                person: manager.displayName,
                value: (
                  <Link href={`/hr/employees/${manager.id}`} className="text-ac-link hover:underline">
                    {manager.displayName}
                  </Link>
                ),
              }
            : { icon: UserRound, label: "Reports to", value: "—" },
          { icon: IdCard, label: "Employee ID", value: <span className="font-mono">{x.employeeCode}</span>, after: <CopyButton value={x.employeeCode} label="Copy employee ID" /> },
          { icon: CalendarDays, label: "Joined", value: formatDate(x.joiningDate) },
        ]}
        tabs={
          <div role="tablist" aria-label="Profile sections" onKeyDown={keyTabs} className={cn(tabStripClass, "mx-0 border-b-0 px-0")}>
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
                onClick={() => openTab(t.id)}
                // The row scrolls sideways when the tabs outgrow a narrow screen.
                className={tabClass(tab === t.id)}
              >
                {t.label}
                {t.count !== undefined && <TabCount n={t.count} />}
              </button>
            ))}
          </div>
        }
      />

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="min-w-0">
        {/* The section's heading, for the outline: the name above is the h1 and the cards below are h3. */}
        <h2 className="sr-only">{label}</h2>
        {tab === "overview" ? (
          <ProfileOverview
            person={{
              id: x.id,
              joiningDate: x.joiningDate,
              exitDate: x.exitDate,
              department: position?.department.name,
              branch: position?.branch.name,
              manager,
              designation: position?.designation.name,
              grade: position?.grade,
              about: x.about,
              employment: employmentWords(x),
              birthDate: x.birthDate,
            }}
            today={day}
            year={Number(day.slice(0, 4))}
            reads={{
              month: canMonth ? { state: monthState, retry: reloadMonth } : undefined,
              balances: canLeave ? { state: balances, retry: reloadBalances } : undefined,
              leave: canLeave ? { state: comingLeave, retry: reloadComingLeave } : undefined,
              skills: canSkills ? { state: skillsState, retry: reloadSkills } : undefined,
              team: departmentId ? { state: team, retry: reloadTeam } : undefined,
              status: { state: marked && marked.id === shownId ? { kind: "ok", data: marked.s } : statusLoad, retry: reloadStatus },
            }}
            monthAction={
              <button type="button" className={panelActionClass} onClick={() => openTab("attendance", true)}>
                Attendance
              </button>
            }
            skillsAction={
              <button type="button" className={panelActionClass} onClick={() => openTab("skills", true)}>
                View all
              </button>
            }
            leaveAction={
              <button type="button" className={panelActionClass} onClick={() => openTab("leave", true)}>
                Leave
              </button>
            }
            teamLink={(count) => (
              <Link href="/hr/employees" className="text-ac-link hover:underline">
                {count != null ? `See all ${count} in the directory` : "See everyone in the directory"}
              </Link>
            )}
          />
        ) : tab === "personal" ? (
          <div className="grid min-w-0 gap-4">
            <Personal x={x} />
            {aadhaar?.(person)}
          </div>
        ) : tab === "family" && family ? (
          family(person)
        ) : tab === "education" && education ? (
          education(person)
        ) : tab === "skills" && skills ? (
          skills(person, (view) => setChangedSkills({ id: x.id, view }))
        ) : tab === "travel" && travel ? (
          travel(person)
        ) : tab === "leave" && leave ? (
          leave(person)
        ) : tab === "attendance" && attendance ? (
          attendance(person)
        ) : tab === "documents" && documents ? (
          documents(person)
        ) : tab === "assets" && assets ? (
          assets(person)
        ) : tab === "separation" && separation ? (
          separation(person)
        ) : tab === "bank" ? (
          <div className="grid min-w-0 gap-4">
            <BankAccounts
              api={api}
              employee={x}
              canManage={canManageBank}
              onAdded={(text) => toasts.success({ title: "Bank accounts updated", description: text })}
            />
            <StatutoryIds
              key={x.id}
              api={api}
              employee={x}
              canManage={canManageBank}
              onSaved={(text) => toasts.success({ title: "Statutory IDs saved", description: text })}
            />
          </div>
        ) : (
          <div className="grid min-w-0 gap-4">
            <Role x={x} shift={shift} />
            <Employment
              api={api}
              employee={x}
              canManage={canManage}
              onChanged={(text) => {
                toasts.success({ title: "Position changed", description: text });
                reload();
              }}
            />
          </div>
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
            toasts.success({ title: "Details saved", description: "Details saved." });
          }}
        />
      )}
    </div>
  );
}

export function Fact({ icon: Icon, label, value }: { icon: typeof Mail; label: string; value: string }) {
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

// Bordered key/value cells (Profile.dc.html L1133-1148, UX-B-023): auto-fit 200px columns, each
// cell ruled right and below; the negative margins tuck the outer rules under the card's edge.
export function KeyValues({ id, title, items }: { id: string; title: string; items: [string, ReactNode][] }) {
  return (
    <section aria-labelledby={id} className={cardClass}>
      <div className="border-b border-ac-border px-5 py-3.5">
        <h3 id={id} className="text-[14px] font-semibold text-ac-fg">
          {title}
        </h3>
      </div>
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] overflow-hidden rounded-b-[10px]">
        {items.map(([k, v]) => (
          <div key={k} className="-mr-px -mb-px grid min-w-0 grid-cols-1 gap-0.5 border-r border-b border-ac-border px-5 py-3">
            <dt className="text-[12px] text-ac-muted">{k}</dt>
            <dd className="text-[13px] font-medium break-words text-ac-fg">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The Personal tab (Profile.dc.html L2610-2613; UX-B-018): who the person is and how to reach them. */
function Personal({ x }: { x: Employee }) {
  const c = x.contact;
  const emergency = [c?.emergencyContactName, c?.emergencyContactRelation ? `(${c.emergencyContactRelation})` : null].filter(Boolean).join(" ");
  return (
    <div className="grid min-w-0 gap-4">
      <KeyValues
        id="about-h"
        title="Personal details"
        items={[
          ["First name", x.firstName],
          ["Middle name", x.middleName ?? "—"],
          ["Last name", x.lastName],
          ["Preferred name", x.preferredName ?? "—"],
          ["Date of birth", formatDate(x.birthDate)],
          ["Gender", x.gender ? GENDER_WORDS[x.gender] : "—"],
        ]}
      />
      {/* Contact details (IMP-142, IMP-143): HR edits all but the preferred name and mobile here. */}
      {c && (
        <KeyValues
          id="contact-h"
          title="Contact details"
          items={[
            ["Personal email", dash(c.personalEmail)],
            ["Current address", addressLine(c.currentAddress, c.currentCity, c.currentPin)],
            ["Permanent address", addressLine(c.permanentAddress, c.permanentCity, c.permanentPin)],
            ["Emergency contact", dash([emergency, c.emergencyContactPhone].filter(Boolean).join(" · "))],
          ]}
        />
      )}
    </div>
  );
}

/** The Employment tab's lists (Profile.dc.html L2614-2615; UX-B-018): the role and the work location. */
function Role({ x, shift }: { x: Employee; shift: string | null }) {
  const p = x.position;
  return (
    <div className="grid min-w-0 gap-4">
      <KeyValues
        id="role-h"
        title="Role"
        items={[
          ["Designation", p?.designation.name ?? "—"],
          ["Department", p?.department.name ?? "—"],
          ["Reporting manager", p?.reportingManager?.displayName ?? "—"],
          ["Employment type", employmentWords(x)],
          ["Working time", workWords(x.workPercent)],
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
              "Not yet: send an invitation to sign in"
            ),
          ],
        ]}
      />
      {/* The shift is today's, from the attendance month the viewer already reads; left out otherwise. */}
      <KeyValues id="place-h" title="Work location" items={[["Branch", p?.branch.name ?? "—"], ...(shift ? [["Shift", shift] as [string, ReactNode]] : [])]} />
    </div>
  );
}

/** Words for an invitation the server did not send. */
function BankAccounts({ api, employee, canManage, onAdded }: { api: ApiClient; employee: Employee; canManage: boolean; onAdded: (text: string) => void }) {
  const [state, reload] = useLoad(() => listBankAccounts(api, employee.id), [api, employee.id]);
  const [adding, setAdding] = useState(false);
  const [acting, setActing] = useState<{ account: BankAccount; action: BankAction } | null>(null);
  return (
    <section aria-labelledby="bank-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ac-border px-5 py-4">
        <div>
          <h3 id="bank-h" className="text-[15px] font-semibold text-ac-fg">
            Bank accounts
          </h3>
          <p className="text-[13px] text-ac-muted">Shown masked: the full number is stored encrypted and never displayed. Each view is recorded.</p>
        </div>
        {canManage && (
          <button type="button" className={primaryClass} onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" className="size-4" />
            Add bank account
          </button>
        )}
      </div>
      {state.kind === "loading" ? (
        <div className="p-5">
          <LoadingRows rows={2} label="Loading bank accounts" />
        </div>
      ) : state.kind !== "ok" ? (
        <div className="p-5">
          <ErrorState message={state.kind === "forbidden" ? "You can add accounts here, but viewing them needs the bank view permission." : failMessage(state)} onRetry={state.kind === "forbidden" ? undefined : reload} />
        </div>
      ) : state.data.length === 0 ? (
        <div className="p-5">
          <EmptyState title="No bank account yet">{canManage ? "Add the person's bank account." : undefined}</EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Bank accounts, scrollable">
          <table aria-label="Bank accounts" className="w-full min-w-[560px] border-collapse text-[13px]">
            <thead className="bg-ac-surface-2">
              <tr>
                {["Account", "Holder", "IFSC", "Status", ...(canManage ? ["Actions"] : [])].map((h) => (
                  <th key={h} scope="col" className={thClass}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ac-border">
              {state.data.map((a) => (
                <tr key={a.id}>
                  <td className={cn(tdClass, "font-mono whitespace-nowrap text-ac-fg")}>
                    <span className="sr-only">Account ending </span>
                    <span aria-hidden="true">•••• </span>
                    {a.accountNumberLast4}
                  </td>
                  <td className={cn(tdClass, "break-words text-ac-fg")}>{a.accountHolderName}</td>
                  <td className={cn(tdClass, "font-mono text-ac-fg")}>{a.ifsc}</td>
                  <td className={tdClass}>
                    <BankStatus account={a} />
                  </td>
                  {canManage && (
                    <td className={tdClass}>
                      {!a.closedAt && (
                        <span className="flex flex-wrap gap-1.5">
                          {!a.isPrimary && (
                            <button type="button" className={smallButtonClass} aria-label={`Make primary: account ending ${a.accountNumberLast4}`} onClick={() => setActing({ account: a, action: "primary" })}>
                              Make primary
                            </button>
                          )}
                          {!a.verifiedAt && (
                            <button type="button" className={smallButtonClass} aria-label={`Mark verified: account ending ${a.accountNumberLast4}`} onClick={() => setActing({ account: a, action: "verify" })}>
                              Mark verified
                            </button>
                          )}
                          {!a.isPrimary && (
                            <button type="button" className={smallButtonClass} aria-label={`Close account ending ${a.accountNumberLast4}`} onClick={() => setActing({ account: a, action: "close" })}>
                              Close
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {acting && (
        <BankActionDialog
          api={api}
          employee={employee}
          account={acting.account}
          action={acting.action}
          onClose={() => setActing(null)}
          onDone={(text) => {
            setActing(null);
            reload();
            onAdded(text);
          }}
        />
      )}
      {adding && (
        <BankDialog
          api={api}
          employee={employee}
          first={state.kind === "ok" && state.data.length === 0}
          onClose={() => setAdding(false)}
          onDone={(a) => {
            setAdding(false);
            reload();
            onAdded(`Account ending ${a.accountNumberLast4} added${a.isPrimary ? " as the primary account" : ""}.`);
          }}
        />
      )}
    </section>
  );
}

const smallButtonClass = cn(buttonClass, "h-8 px-2.5 text-[12px]");

const BANK_ACTION = {
  primary: {
    title: (n: string) => `Make account ending ${n} primary?`,
    body: "Salary is paid to the primary account. The current primary stays as a non-primary account. A payroll run already computed must be computed again.",
    submit: "Make primary",
    done: (n: string) => `Account ending ${n} is now the primary account. Salary is paid to it from the next payroll run.`,
  },
  verify: {
    title: (n: string) => `Mark account ending ${n} verified?`,
    body: "Confirm you have seen proof of this account, such as a cancelled cheque or a bank statement. This is recorded with your name and can't be undone.",
    submit: "Mark verified",
    done: (n: string) => `Account ending ${n} marked verified.`,
  },
  close: {
    title: (n: string) => `Close account ending ${n}?`,
    body: "A closed account is kept on record but never paid, and can't be reopened. Add the correct account if one is needed.",
    submit: "Close account",
    done: (n: string) => `Account ending ${n} closed.`,
  },
} as const;

const BANK_REFUSAL: Record<string, string> = {
  own_record: "You can't change bank accounts on your own record. Ask for the change from My profile.",
  primary_account: "Make another account primary before closing this one.",
  already_primary: "This account is already the primary one.",
  already_verified: "This account is already verified.",
  account_closed: "This account is closed and can't change.",
};

/** Confirms one change to an account (IMP-220, KL-83); closing asks for a reason. */
function BankActionDialog({
  api,
  employee,
  account,
  action,
  onClose,
  onDone,
}: {
  api: ApiClient;
  employee: Employee;
  account: BankAccount;
  action: BankAction;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const words = BANK_ACTION[action];
  const n = account.accountNumberLast4;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    if (action === "close" && !reason.trim()) return setError("Say why the account is closed.");
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const r = await changeBankAccount(api, employee.id, account.id, action, reason.trim());
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(words.done(n));
    const code = r.kind === "forbidden" || r.kind === "conflict" ? r.code : undefined;
    setProblem((code && BANK_REFUSAL[code]) || failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={words.title(n)}
      description={words.body}
      submitLabel={words.submit}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
      tone={action === "close" ? "danger" : undefined}
    >
      {action === "close" && <TextField label="Reason" value={reason} maxLength={200} error={error} onChange={(e) => setReason(e.target.value)} />}
    </FormDialog>
  );
}

function BankDialog({ api, employee, first, onClose, onDone }: { api: ApiClient; employee: Employee; first: boolean; onClose: () => void; onDone: (a: BankAccount) => void }) {
  const [f, setF] = useState({ holder: employee.displayName, number: "", confirm: "", ifsc: "", primary: first });
  const [errors, setErrors] = useState<Partial<Record<"holder" | "number" | "confirm" | "ifsc", string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: "holder" | "number" | "confirm" | "ifsc") => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit() {
    const number = f.number.replace(/\s+/g, "");
    const ifsc = f.ifsc.trim().toUpperCase();
    const e: typeof errors = {};
    if (!f.holder.trim()) e.holder = "Enter the account holder's name.";
    if (!/^[0-9]{9,18}$/.test(number)) e.number = "Enter 9 to 18 digits."; // D-28 (1)
    else if (f.confirm.replace(/\s+/g, "") !== number) e.confirm = "The account numbers don't match.";
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) e.ifsc = "Enter an IFSC such as HDFC0001234: 4 letters, 0, then 6 letters or digits.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const r = await addBankAccount(api, employee.id, { accountHolderName: f.holder.trim(), accountNumber: number, ifsc, isPrimary: f.primary });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid") {
      const map: Record<string, "holder" | "number" | "ifsc"> = { accountHolderName: "holder", accountNumber: "number", ifsc: "ifsc" };
      const labels = { holder: "Account holder", number: "Account number", ifsc: "IFSC" };
      const next: typeof errors = {};
      for (const [ptr, code] of Object.entries(r.fields)) if (map[ptr]) next[map[ptr]] = employeeFieldMessage(code, labels[map[ptr]]);
      setErrors(next);
      if (!Object.keys(next).length) setProblem(failMessage(r));
      return;
    }
    setProblem(r.kind === "not_found" ? "This employee can't be found, or is outside your branches." : failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Add bank account"
      description={`For ${employee.displayName}. The number is stored encrypted; only its last 4 digits are shown afterwards.`}
      submitLabel="Add account"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Account holder" value={f.holder} maxLength={200} onChange={set("holder")} error={errors.holder} autoComplete="off" />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Account number" inputMode="numeric" autoComplete="off" value={f.number} maxLength={40} onChange={set("number")} error={errors.number} />
        <TextField
          label="Confirm account number"
          inputMode="numeric"
          autoComplete="off"
          value={f.confirm}
          maxLength={40}
          onChange={set("confirm")}
          error={errors.confirm}
          hint="Type it again"
        />
      </div>
      <TextField label="IFSC" value={f.ifsc} maxLength={11} onChange={set("ifsc")} error={errors.ifsc} autoComplete="off" className="sm:max-w-[240px]" />
      <label className="flex items-start gap-2 text-[14px] text-ac-fg">
        <input type="checkbox" className="mt-1" checked={f.primary} onChange={(e) => setF((x) => ({ ...x, primary: e.target.checked }))} />
        <span>
          Primary account
          <span className="block text-[12px] text-ac-muted">A person has one primary account. Choosing this replaces the current one.</span>
        </span>
      </label>
    </FormDialog>
  );
}

const REVEAL_REASONS = ["Payroll processing", "Statutory filing", "Employee request", "Background verification"];
const INDIVIDUAL_PAN = /^[A-Z]{3}P[A-Z][0-9]{4}[A-Z]$/;

/** The PAN, masked by default (design: Profile, Statutory IDs). Revealing it asks for a reason the audit log keeps; it is masked again when the page is left. */
function StatutoryIds({ api, employee, canManage, onSaved }: { api: ApiClient; employee: Employee; canManage: boolean; onSaved: (text: string) => void }) {
  const [state, reload] = useLoad(() => getEmployeePan(api, employee.id), [api, employee.id]);
  const [full, setFull] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"reveal" | "edit" | null>(null);
  const [saved, setSaved] = useState<EmployeePan | null>(null);
  const pan = saved ?? (state.kind === "ok" ? state.data : null);
  return (
    <section aria-labelledby="ids-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ac-border px-5 py-4">
        <div>
          <h3 id="ids-h" className="text-[15px] font-semibold text-ac-fg">
            Statutory IDs
          </h3>
          <p className="text-[13px] text-ac-muted">Masked by default. Each reveal is recorded with its reason.</p>
        </div>
        {canManage && pan && (
          <button type="button" className={buttonClass} aria-label="Edit PAN" onClick={() => setDialog("edit")}>
            {pan.status === "none" ? "Add PAN" : "Edit"}
          </button>
        )}
      </div>
      {state.kind === "loading" ? (
        <div className="p-5">
          <LoadingRows rows={1} label="Loading statutory IDs" />
        </div>
      ) : !pan ? (
        <div className="p-5">
          <ErrorState message={state.kind === "ok" ? "" : failMessage(state)} onRetry={reload} />
        </div>
      ) : (
        <dl className="grid grid-cols-1 overflow-hidden rounded-b-[10px] sm:grid-cols-2 lg:grid-cols-3">
          <div className="-mb-px border-b border-ac-border px-5 py-3">
            <dt className="text-[12px] text-ac-muted">PAN</dt>
            <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] font-medium text-ac-fg">
              {pan.status === "none" ? (
                <>
                  <span>Not on file</span>
                  <span className="basis-full text-[12px] font-normal text-ac-muted">Without a PAN, salary tax is deducted at the higher rate.</span>
                </>
              ) : (
                <>
                  <span className="font-mono">{full ?? pan.masked}</span>
                  {canManage && !full && (
                    <button
                      type="button"
                      aria-label="Reveal PAN"
                      className="h-[22px] rounded-[4px] bg-ac-surface-2 px-2 text-[11px] font-semibold text-ac-link hover:bg-ac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ac-focus"
                      onClick={() => setDialog("reveal")}
                    >
                      Reveal
                    </button>
                  )}
                  {pan.status === "inoperative" && <StatusPill status="pending" label="Inoperative" />}
                  {pan.status === "inoperative" && (
                    <span className="basis-full text-[12px] font-normal text-ac-muted">Treated as not furnished: salary tax is deducted at the higher rate.</span>
                  )}
                </>
              )}
            </dd>
          </div>
          <PtExemptionRow api={api} employee={employee} canManage={canManage} onSaved={onSaved} />
          <StatutoryNumbersRows api={api} employee={employee} canManage={canManage} onSaved={onSaved} />
        </dl>
      )}
      {dialog === "reveal" && (
        <RevealPanDialog
          api={api}
          employee={employee}
          onClose={() => setDialog(null)}
          onDone={(p) => {
            setDialog(null);
            setFull(p);
          }}
        />
      )}
      {dialog === "edit" && pan && (
        <PanDialog
          api={api}
          employee={employee}
          current={pan}
          onClose={() => setDialog(null)}
          onDone={(next) => {
            setDialog(null);
            setFull(null);
            setSaved(next);
            onSaved("PAN saved.");
          }}
        />
      )}
    </section>
  );
}

/** The classes a state's professional-tax law may exempt (IMP-099); a class exempts only where the state lists it. */
const PT_CLASSES: { value: PtExemptionClass; label: string }[] = [
  { value: "armed_forces", label: "Armed forces" },
  { value: "disability", label: "Benchmark disability (40% or more)" },
  { value: "disability_guardian", label: "Parent or guardian of a child with a benchmark disability" },
];

/** The professional-tax exemption class, in the Statutory IDs card. It may reveal a disability, so it is shown only with the financial-identifier permissions, as the PAN. */
function PtExemptionRow({ api, employee, canManage, onSaved }: { api: ApiClient; employee: Employee; canManage: boolean; onSaved: (text: string) => void }) {
  const [state, reload] = useLoad(() => getEmployeePtExemption(api, employee.id), [api, employee.id]);
  const [saved, setSaved] = useState<EmployeePtExemption | null>(null);
  const [editing, setEditing] = useState(false);
  const current = saved ?? (state.kind === "ok" ? state.data : null);
  const label = current?.class ? PT_CLASSES.find((c) => c.value === current.class)?.label : null;
  return (
    <div className="-mb-px border-b border-ac-border px-5 py-3">
      <dt className="text-[12px] text-ac-muted">Professional-tax exemption</dt>
      <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] font-medium text-ac-fg">
        {state.kind === "loading" && !current ? (
          <LoadingRows rows={1} label="Loading the professional-tax exemption" />
        ) : !current ? (
          <span className="flex flex-wrap items-center gap-2 font-normal text-ac-muted">
            Couldn&apos;t load.
            <button type="button" className="text-ac-link underline-offset-2 hover:underline" onClick={reload}>
              Try again
            </button>
          </span>
        ) : (
          <>
            <span>{label ?? "None recorded"}</span>
            {canManage && (
              <button
                type="button"
                aria-label="Edit professional-tax exemption"
                className="h-[22px] rounded-[4px] bg-ac-surface-2 px-2 text-[11px] font-semibold text-ac-link hover:bg-ac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ac-focus"
                onClick={() => setEditing(true)}
              >
                Edit
              </button>
            )}
            <span className="basis-full text-[12px] font-normal text-ac-muted">Age 65 or over is read from the date of birth where the state exempts it.</span>
          </>
        )}
      </dd>
      {editing && current && (
        <PtExemptionDialog
          api={api}
          employee={employee}
          current={current.class ?? null}
          onClose={() => setEditing(false)}
          onDone={(next) => {
            setEditing(false);
            setSaved(next);
            onSaved("Exemption saved.");
          }}
        />
      )}
    </div>
  );
}

function PtExemptionDialog({ api, employee, current, onClose, onDone }: { api: ApiClient; employee: Employee; current: PtExemptionClass | null; onClose: () => void; onDone: (next: EmployeePtExemption) => void }) {
  const [value, setValue] = useState<string>(current ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    setProblem(null);
    const r = await setEmployeePtExemption(api, employee.id, value ? (value as PtExemptionClass) : null);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    setProblem(r.kind === "not_found" ? "This employee can't be found, or is outside your branches." : failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Professional-tax exemption"
      description={`For ${employee.displayName}. A class exempts only where the state's law lists it (for example Maharashtra, or Telangana for a disability). People 65 or over are exempt by their date of birth in Maharashtra and Karnataka. Keep the certificate on file; it is not stored here.`}
      submitLabel="Save"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <SelectField label="Exemption" value={value} onChange={(e) => setValue(e.target.value)} options={[{ value: "", label: "None" }, ...PT_CLASSES]} />
    </FormDialog>
  );
}

/** The UAN and ESI insurance number (IMP-178), in the Statutory IDs card: what the ECR and the ESI register identify the person by. Formats only; never checked with EPFO or ESIC. With them, whether the person is in the pension scheme (EPS, IMP-191), and the PF options (Z-21c). */
function StatutoryNumbersRows({ api, employee, canManage, onSaved }: { api: ApiClient; employee: Employee; canManage: boolean; onSaved: (text: string) => void }) {
  const [state, reload] = useLoad(() => getEmployeeStatutoryNumbers(api, employee.id), [api, employee.id]);
  const [saved, setSaved] = useState<EmployeeStatutoryNumbers | null>(null);
  const [editing, setEditing] = useState(false);
  const current = saved ?? (state.kind === "ok" ? state.data : null);
  const edit = canManage && current && (
    <button
      type="button"
      aria-label="Edit UAN, ESI number and pension scheme"
      className="h-[22px] rounded-[4px] bg-ac-surface-2 px-2 text-[11px] font-semibold text-ac-link hover:bg-ac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ac-focus"
      onClick={() => setEditing(true)}
    >
      Edit
    </button>
  );
  const value = (v: string | null | undefined, none: string) =>
    state.kind === "loading" && !current ? (
      <LoadingRows rows={1} label="Loading the UAN and ESI number" />
    ) : !current ? (
      <span className="flex flex-wrap items-center gap-2 font-normal text-ac-muted">
        Couldn&apos;t load.
        <button type="button" className="text-ac-link underline-offset-2 hover:underline" onClick={reload}>
          Try again
        </button>
      </span>
    ) : v ? (
      <span className="font-mono">{v}</span>
    ) : (
      <span className="font-normal text-ac-muted">{none}</span>
    );
  return (
    <>
      <div className="-mb-px border-b border-ac-border px-5 py-3">
        <dt className="text-[12px] text-ac-muted">UAN (EPF)</dt>
        <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] font-medium text-ac-fg">
          {value(current?.uan, "No UAN recorded")}
          {edit}
        </dd>
      </div>
      <div className="-mb-px border-b border-ac-border px-5 py-3">
        <dt className="text-[12px] text-ac-muted">ESI insurance number</dt>
        <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] font-medium text-ac-fg">
          {value(current?.esiIpNumber, "No ESI number recorded")}
          <span className="basis-full text-[12px] font-normal text-ac-muted">Used on the ECR and the ESI register.</span>
        </dd>
      </div>
      <div className="-mb-px border-b border-ac-border px-5 py-3">
        <dt className="text-[12px] text-ac-muted">Pension scheme (EPS)</dt>
        <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] font-medium text-ac-fg">
          {current ? epsLine(current) : value(null, "")}
          <span className="basis-full text-[12px] font-normal text-ac-muted">
            Outside EPS, or from the month the person is 58, the whole employer PF share goes to EPF.
          </span>
        </dd>
      </div>
      <div className="-mb-px border-b border-ac-border px-5 py-3">
        <dt className="text-[12px] text-ac-muted">PF on higher wages</dt>
        <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] font-medium text-ac-fg">
          {current ? pfLine(current) : value(null, "")}
          <span className="basis-full text-[12px] font-normal text-ac-muted">EPS and EDLI stay on the wage ceiling.</span>
        </dd>
      </div>
      {editing && current && (
        <StatutoryNumbersDialog
          api={api}
          employee={employee}
          current={current}
          onClose={() => setEditing(false)}
          onDone={(next) => {
            setEditing(false);
            setSaved(next);
            onSaved("UAN, ESI number and pension scheme saved.");
          }}
        />
      )}
    </>
  );
}

function StatutoryNumbersDialog({ api, employee, current, onClose, onDone }: { api: ApiClient; employee: Employee; current: EmployeeStatutoryNumbers; onClose: () => void; onDone: (next: EmployeeStatutoryNumbers) => void }) {
  const [uan, setUan] = useState(current.uan ?? "");
  const [ip, setIp] = useState(current.esiIpNumber ?? "");
  const [eps, setEps] = useState<EpsChoice>(current.epsMember ? "member" : (current.epsExclusion ?? "other"));
  const [joined, setJoined] = useState(current.epfFirstJoinedOn ?? "");
  const [higher, setHigher] = useState<PfHigherWages>(current.pfHigherWages ?? "none");
  const [pension, setPension] = useState(current.epsHigherPension ?? false);
  const [deferred, setDeferred] = useState(current.epsDeferred ?? false);
  const member = eps === "member";
  const [errors, setErrors] = useState<{ uan?: string; ip?: string; joined?: string }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    const u = statutoryNumber(uan, 12);
    const i = statutoryNumber(ip, 10);
    const e = {
      uan: u === "bad" ? "A UAN is 12 digits." : undefined,
      ip: i === "bad" ? "An ESI insurance number is 10 digits." : undefined,
      joined: eps === "joined_above_ceiling" && !joined ? "Enter the date the person first joined EPF." : undefined,
    };
    setErrors(e);
    if (u === "bad" || i === "bad" || e.joined) return;
    setBusy(true);
    setProblem(null);
    const r = await setEmployeeStatutoryNumbers(api, employee.id, {
      uan: u,
      esiIpNumber: i,
      epsMember: eps === "member",
      epsExclusion: eps === "member" ? null : eps,
      epfFirstJoinedOn: eps === "member" || !joined ? null : joined,
      pfHigherWages: higher,
      epsHigherPension: member && higher === "joint" && pension,
      epsDeferred: member && deferred,
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid" && r.fields.epfFirstJoinedOn) {
      setErrors({ joined: EPS_DATE_WORDS[r.fields.epfFirstJoinedOn] ?? "Check the date of first joining EPF." });
      return;
    }
    setProblem(
      r.kind === "not_found"
        ? "This employee can't be found, or is outside your branches."
        : r.kind === "conflict" && r.code === "number_in_use"
          ? "Another employee in this company already has this UAN or ESI insurance number. Check the number."
          : failMessage(r),
    );
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="UAN, ESI number and pension scheme"
      description={`For ${employee.displayName}. Copy them from the EPFO and ESIC records. Only the number of digits is checked here; the numbers are not checked with EPFO or ESIC. Leave one blank to clear it.`}
      submitLabel="Save"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="UAN (12 digits)" inputMode="numeric" autoComplete="off" value={uan} error={errors.uan} onChange={(e) => setUan(e.target.value)} />
      <TextField label="ESI insurance number (10 digits)" inputMode="numeric" autoComplete="off" value={ip} error={errors.ip} onChange={(e) => setIp(e.target.value)} />
      <SelectField
        label="Pension scheme (EPS)"
        value={eps}
        onChange={(e) => setEps(e.target.value as EpsChoice)}
        options={EPS_CHOICES}
        hint="A PF member is in EPS unless a reason applies. Someone outside EPS whose wages on 17 Sep 2026 were ₹25,000 or less joined EPS that day (G.S.R. 847(E)). Provisional; check with your CA."
      />
      {eps !== "member" && (
        <TextField
          label={eps === "joined_above_ceiling" ? "First joined EPF on" : "First joined EPF on (optional)"}
          type="date"
          value={joined}
          error={errors.joined}
          onChange={(e) => setJoined(e.target.value)}
        />
      )}
      <SelectField
        label="PF on wages above the ceiling"
        value={higher}
        onChange={(e) => setHigher(e.target.value as PfHigherWages)}
        options={PF_HIGHER_CHOICES}
        hint="Only with the written option on file. EPS and EDLI stay on the wage ceiling. Provisional; check with your CA."
      />
      {member && higher === "joint" && (
        <OptionBox label="Higher pension under EPS 1995 (existing cases only): EPS on the full wages" checked={pension} onChange={setPension} />
      )}
      {member && <OptionBox label="Defers the pension: contributes to EPS to 60" checked={deferred} onChange={setDeferred} />}
    </FormDialog>
  );
}

type EpsChoice = "member" | "joined_above_ceiling" | "other";
type PfHigherWages = "none" | "employee" | "joint";

const PF_HIGHER_CHOICES: { value: PfHigherWages; label: string }[] = [
  { value: "none", label: "Up to the wage ceiling" },
  { value: "employee", label: "The employee also contributes on wages above it (para 19)" },
  { value: "joint", label: "Joint option: both contribute on the full wages (para 9(4))" },
];

function OptionBox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-start gap-1.5 text-[13px] leading-[1.35] text-ac-fg-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-px size-4 shrink-0 accent-[var(--color-ac-primary)]" />
      {label}
    </label>
  );
}

/** The PF options (Z-21c) in words. */
export function pfLine(n: EmployeeStatutoryNumbers): string {
  if (n.pfHigherWages === "employee") return "The employee contributes on the full wages; the employer on the ceiling";
  if (n.pfHigherWages === "joint") return "Joint option: both contribute on the full wages" + (n.epsHigherPension ? "; EPS-1995 higher pension" : "");
  return "Up to the wage ceiling";
}

const EPS_CHOICES: { value: EpsChoice; label: string }[] = [
  { value: "member", label: "In EPS" },
  { value: "joined_above_ceiling", label: "Not in EPS: first joined EPF from 1 Sep 2014 with pay above the ceiling" },
  { value: "other", label: "Not in EPS: another reason" },
];

const EPS_DATE_WORDS: Record<string, string> = {
  before_cutoff: "A member who first joined EPF before the cutoff date in the payroll settings stays in EPS on this ground.",
  future: "The date of first joining EPF cannot be in the future.",
  required: "Enter the date the person first joined EPF.",
};

/** "In EPS", or why not. */
export function epsLine(n: EmployeeStatutoryNumbers): string {
  if (n.epsMember) return n.epsDeferred ? "In EPS; pension deferred, EPS to 60" : "In EPS";
  if (n.epsExclusion === "joined_above_ceiling")
    return `Not in EPS: first joined EPF on ${n.epfFirstJoinedOn ? formatDate(n.epfFirstJoinedOn) : "a date not recorded"} with pay above the ceiling`;
  return "Not in EPS (another reason)";
}

function RevealPanDialog({ api, employee, onClose, onDone }: { api: ApiClient; employee: Employee; onClose: () => void; onDone: (pan: string) => void }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    if (!reason) return setError("Choose a reason.");
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const r = await revealEmployeePan(api, employee.id, note.trim() ? `${reason} · ${note.trim()}` : reason);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data.pan);
    setProblem(r.kind === "not_found" ? "No PAN is on file for this person, or they are outside your branches." : failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Reveal PAN"
      description="Your name, the reason and the time are recorded in the audit log."
      submitLabel="Reveal"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <SelectField
        label="Reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={error}
        options={[{ value: "", label: "Choose a reason" }, ...REVEAL_REASONS.map((r) => ({ value: r, label: r }))]}
      />
      <TextField label="Note (optional)" value={note} maxLength={150} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
    </FormDialog>
  );
}

function PanDialog({ api, employee, current, onClose, onDone }: { api: ApiClient; employee: Employee; current: EmployeePan; onClose: () => void; onDone: (next: EmployeePan) => void }) {
  const [value, setValue] = useState("");
  const [inoperative, setInoperative] = useState(current.status === "inoperative");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const onFile = current.status !== "none";
  async function submit() {
    const pan = value.replace(/\s+/g, "").toUpperCase();
    if (pan ? !INDIVIDUAL_PAN.test(pan) : !onFile) {
      return setError("Enter an individual's PAN, such as ABCPN3412K: five letters (the fourth is P), four digits and a letter.");
    }
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const r = await setEmployeePan(api, employee.id, pan ? { pan, inoperative } : { inoperative });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid" && r.fields.pan) return setError("Enter an individual's PAN, such as ABCPN3412K: five letters (the fourth is P), four digits and a letter.");
    setProblem(r.kind === "not_found" ? "This employee can't be found, or is outside your branches." : failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Edit PAN"
      description={`For ${employee.displayName}. The PAN is stored encrypted; only its last five characters are shown afterwards.`}
      submitLabel="Save"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField
        label="PAN"
        value={value}
        maxLength={10}
        onChange={(e) => setValue(e.target.value)}
        error={error}
        autoComplete="off"
        spellCheck={false}
        className="sm:max-w-[240px]"
        hint={onFile ? `On file: ${current.masked}. Leave empty to keep it.` : undefined}
      />
      <label className="flex items-start gap-2 text-[14px] text-ac-fg">
        <input type="checkbox" className="mt-1" checked={inoperative} onChange={(e) => setInoperative(e.target.checked)} />
        <span>
          The PAN is inoperative
          <span className="block text-[12px] text-ac-muted">For example, not linked to Aadhaar. It is then treated as not furnished, and salary tax is deducted at the higher rate.</span>
        </span>
      </label>
    </FormDialog>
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
            <Pencil aria-hidden="true" className="size-4" />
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
                      <StatusPill status={s === "Current" ? "active" : s === "Scheduled" ? "pending" : "past"} label={s} />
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
      {/* KL-81: managers are searched on the server, so anyone in the caller's scope can be chosen. */}
      <PersonPicker
        api={api}
        label="Reports to (optional)"
        findLabel="Find a manager"
        value={f.reportingManagerId}
        onChange={(id) => setF((x) => ({ ...x, reportingManagerId: id }))}
        error={errors.reportingManagerId}
        emptyLabel="No manager"
        accept={(p) => p.id !== employee.id && p.status !== "exited"}
        keep={cur?.reportingManager ? [{ value: cur.reportingManager.id, label: cur.reportingManager.displayName }] : []}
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
  gender: string;
  joiningDate: string;
  employmentType: string;
  contractEnds: string;
  workPercent: string;
} & Record<(typeof HR_CONTACT)[number]["key"], string>;

/** The contact fields HR sets on the record (IMP-142): all but the preferred name and mobile, above. */
const HR_CONTACT = [
  { key: "personalEmail", label: "Personal email", type: "email", max: 320 },
  { key: "currentAddress", label: "Current address", max: 500 },
  { key: "currentCity", label: "Current city", max: 100 },
  { key: "currentPin", label: "Current PIN code", max: 6 },
  { key: "permanentAddress", label: "Permanent address", max: 500 },
  { key: "permanentCity", label: "Permanent city", max: 100 },
  { key: "permanentPin", label: "Permanent PIN code", max: 6 },
  { key: "emergencyContactName", label: "Emergency contact", max: 200 },
  { key: "emergencyContactRelation", label: "Emergency contact's relation", max: 50 },
  { key: "emergencyContactPhone", label: "Emergency contact's phone", type: "tel", max: 20 },
] as const;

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
    gender: employee.gender ?? "",
    joiningDate: employee.joiningDate,
    employmentType: employee.employmentType,
    contractEnds: employee.contractEnds ?? "",
    workPercent: String(employee.workPercent),
    ...(Object.fromEntries(HR_CONTACT.map((f) => [f.key, employee.contact?.[f.key] ?? ""])) as Record<(typeof HR_CONTACT)[number]["key"], string>),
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
    gender: "Gender",
    joiningDate: "Joining date",
    employmentType: "Employment type",
    contractEnds: "Contract ends",
    workPercent: "Working time",
    ...(Object.fromEntries(HR_CONTACT.map((c) => [c.key, c.label])) as Record<(typeof HR_CONTACT)[number]["key"], string>),
  };

  async function submit() {
    const e: typeof errors = {};
    if (!f.firstName.trim()) e.firstName = "Enter a first name.";
    if (!f.lastName.trim()) e.lastName = "Enter a last name.";
    if (!f.joiningDate) e.joiningDate = "Enter the joining date.";
    if (f.mobilePhone.trim() && !/^\+?[0-9 ()-]{6,20}$/.test(f.mobilePhone.trim())) e.mobilePhone = "Enter digits, spaces and + only.";
    if (f.birthDate && f.joiningDate && f.birthDate >= f.joiningDate) e.birthDate = "The date of birth must be before the joining date.";
    Object.assign(e, validateContact(Object.fromEntries(HR_CONTACT.map((c) => [c.key, f[c.key]]))));
    const fixed = f.employmentType === "fixed_term";
    if (fixed && (!f.contractEnds || f.contractEnds <= f.joiningDate)) e.contractEnds = CONTRACT_ENDS_MISSING;
    setErrors(e);
    if (Object.keys(e).length) return;
    if (!etag) return setProblem("This record can't be edited right now. Refresh the page.");
    // Only what changed; an emptied optional field is sent as null, which clears it. The contract's
    // end goes only with a fixed term, so leaving one clears it.
    const now = { ...f, contractEnds: fixed ? f.contractEnds : "" };
    const body: Record<string, string | number | null> = {};
    for (const k of Object.keys(start) as (keyof EditForm)[]) {
      const v = now[k].trim();
      if (v === start[k]) continue;
      body[k] = v === "" && k !== "firstName" && k !== "lastName" && k !== "joiningDate" ? null : v;
    }
    if (fixed && "employmentType" in body) body.contractEnds = f.contractEnds;
    if ("workPercent" in body) body.workPercent = Number(f.workPercent);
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
    // The same right drawer as Add employee (UX-B-015), its fields under Basics, Job and Contact.
    <FormDrawer title="Edit profile" description={`${employee.displayName} · ${employee.employeeCode}`} submitLabel="Save" submitIcon={<Save aria-hidden="true" className="size-4" />} busy={busy} problem={problem} onClose={onClose} onSubmit={submit}>
      <DrawerSection title="Basics" first />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="First name" required value={f.firstName} maxLength={100} onChange={set("firstName")} error={errors.firstName} />
        <TextField label="Last name" required value={f.lastName} maxLength={100} onChange={set("lastName")} error={errors.lastName} />
        <TextField label="Middle name" value={f.middleName} maxLength={100} onChange={set("middleName")} error={errors.middleName} />
        <TextField label="Preferred name" value={f.preferredName} maxLength={100} onChange={set("preferredName")} error={errors.preferredName} />
        <TextField label="Work email" type="email" value={f.workEmail} maxLength={320} onChange={set("workEmail")} error={errors.workEmail} />
        <TextField label="Mobile" type="tel" value={f.mobilePhone} maxLength={20} onChange={set("mobilePhone")} error={errors.mobilePhone} />
        <TextField label="Date of birth" type="date" value={f.birthDate} onChange={set("birthDate")} error={errors.birthDate} />
        <SelectField label="Gender" value={f.gender} onChange={set("gender")} error={errors.gender} options={GENDER_OPTIONS} />
      </div>
      <DrawerSection title="Job" />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Joining date" required type="date" value={f.joiningDate} onChange={set("joiningDate")} error={errors.joiningDate} />
        <SelectField label="Employment type" required value={f.employmentType} onChange={set("employmentType")} error={errors.employmentType} options={EMPLOYMENT_OPTIONS} />
        {f.employmentType === "fixed_term" && (
          <TextField label="Contract ends" required type="date" value={f.contractEnds} onChange={set("contractEnds")} error={errors.contractEnds} />
        )}
        <SelectField label="Working time" required value={f.workPercent} onChange={set("workPercent")} error={errors.workPercent} options={WORK_PERCENT_OPTIONS} />
      </div>
      <DrawerSection title="Contact" />
      <div className="grid gap-4 sm:grid-cols-2">
        {HR_CONTACT.map((c) => (
          <TextField
            key={c.key}
            className={c.key.endsWith("Address") ? "sm:col-span-2" : undefined}
            label={c.label}
            type={"type" in c ? c.type : "text"}
            inputMode={c.key.endsWith("Pin") ? "numeric" : undefined}
            value={f[c.key]}
            maxLength={c.max}
            onChange={set(c.key)}
            error={errors[c.key]}
          />
        ))}
      </div>
    </FormDrawer>
  );
}
