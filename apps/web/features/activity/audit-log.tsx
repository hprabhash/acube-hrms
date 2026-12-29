"use client";
// The audit log (15-03; AUD-001): every recorded change in the company, newest first, with its
// result and address, filtered by category (an action prefix, or the sensitive views of D-80 (4)),
// action, record type and business-day range, with an event's details, changes, source and related
// events, under today's key figures (their own request; UX-B-039). It needs
// audit.view for all branches (IMP-065). Records are append-only. With audit.export, the filtered
// period (the last 30 days when none is chosen) is exported to CSV in the background (Z-09a; owner
// decision D-08): the file is the starter's alone, through a 5-minute link, for 24 hours.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CircleCheck, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Code, Download, FileText, GitCompare, Globe, Info, Layers, Link2, Lock, Search, TriangleAlert } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, IconTip, LoadingRows, StatusPill, TextField, buttonClass, cardClass, primaryClass, tabClass, tabStripClass, Busy, PageHeader } from "@/components/app/kit";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { getRetention } from "@/features/privacy/privacy-client";
import { cn } from "@/lib/utils";
import { FilterMenu, type FilterField, type FilterValue } from "@/components/app/filter-menu";
import { ScrollRegion, formatDate, tdClass, thClass } from "@/features/employees/employees";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { isWebUrl } from "@/features/files/file-parts";
import { downloadLink } from "@/features/files/documents-client";
import { exportRefusal } from "@/features/files/export-messages";
import {
  getAuditSummary,
  getOperation,
  AUDIT_PAGE,
  listAuditEvents,
  nextDay,
  startAuditExport,
  zonedMidnight,
  type AuditEvent,
  type AuditQuery,
  type Operation,
} from "./activity-client";

const ACTION_RE = /^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/;
const ENTITY_RE = /^[a-z][a-z_]{1,49}$/;

/** The form's fields; the list is also narrowed by the toolbar: the category chosen on the segment
 * (`prefix`), the search (`q`) and the Filter menu's modules and results (`pick`). */
type Form = { action: string; entityType: string; from: string; to: string };
type Filters = Form & { prefix: string; q: string; pick: FilterValue };
const BLANK: Form = { action: "", entityType: "", from: "", to: "" };
const NONE: Filters = { ...BLANK, prefix: "", q: "", pick: {} };

// The Filter menu (Audit.dc.html L2303; UX-B-040): Module, each the action prefixes its events use
// (app.application_audit_actions), and Result. The design's Severity is not recorded on an event.
const MODULES: readonly (readonly [string, string])[] = [
  ["Employees", "employee,employees,employee_records,aadhaar"],
  ["Payroll", "payroll,payroll_run,payroll_report,payroll_settings,employee_salary,salary_component,salary_structure,loan,settlement,statutory_filing,statutory_format,statutory_rule,tax_declaration,tax_declaration_window,tax_proof"],
  ["Leave", "leave,comp_off,holiday,holiday_calendar"],
  ["Attendance", "attendance,attendance_flag,shift,wfh"],
  ["Timesheets and projects", "timesheet,project,projects,client"],
  ["Reimbursements", "claim,claim_type,reimbursement"],
  ["IT assets", "asset,assets,asset_request,accessory"],
  ["Helpdesk", "helpdesk"],
  ["Onboarding", "onboarding"],
  ["Exits", "exit,clearance"],
  ["Appraisals", "appraisal,appraisals"],
  ["Organisation", "organization,branch,department,designation,grade,job_opening,staffing,policy,policy_setting,announcement"],
  ["Security", "auth,user,role,role_change,role_grant,account_action,first_admin,second_admin"],
  ["System", "audit,company_suspension,email,licence,notification,reminder,report,retention,retention_terms,file"],
];
const FILTER_FIELDS: FilterField[] = [
  { id: "module", label: "Module", icon: Layers, options: MODULES.map(([label, value]) => ({ label, value })) },
  {
    id: "result",
    label: "Result",
    icon: CircleCheck,
    options: [
      { label: "Success", value: "success" },
      { label: "Failed", value: "failure" },
    ],
  },
];
const isNone = (f: Filters) => !(f.action || f.entityType || f.from || f.to || f.prefix || f.q || Object.keys(f.pick).length);

// The category segment (Audit.dc.html L2302; UX-B-040), in the list's toolbar. "Sensitive data" is
// the reads the API marks (D-80 (4): someone else's bank details, PAN, Aadhaar, salary, payslips or
// documents; ?sensitive=true); "Settings" every company settings change (?settings=true, an action
// ending in settings_updated); Approvals approval.* (the approval steps decided, delegations and
// the approval settings); the design's "Sign-ins" is every auth.* action (sign-ins, sign-outs,
// passwords, two-step codes and sessions).
const SENSITIVE = "*sensitive";
const SETTINGS = "*settings";
const CATEGORIES = [
  { prefix: "", label: "All" },
  { prefix: SENSITIVE, label: "Sensitive data" },
  { prefix: "approval", label: "Approvals" },
  { prefix: SETTINGS, label: "Settings" },
  { prefix: "auth", label: "Sign-in and security" },
] as const;

/** What a sensitive view showed (D-80 (4)), in words. */
const SENSITIVE_WORDS: Record<NonNullable<AuditEvent["sensitive"]>, string> = {
  bank: "bank details",
  pan: "PAN",
  aadhaar: "Aadhaar",
  salary: "salary",
  payslip: "a payslip",
  document: "a document",
};
const fieldWords = (f: string) => sentence(f.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_+/g, " ").toLowerCase().trim());
function valueText(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return detailText(v);
}
const ResultPill = ({ result }: { result: AuditEvent["result"] }) => (result === "failure" ? <StatusPill status="rejected" label="Failed" /> : <StatusPill status="active" label="Success" />);

function stamp(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone }).format(
    new Date(iso),
  );
}

function actorName(e: AuditEvent) {
  return e.actor.user?.displayName ?? (e.actor.type === "platform" ? "Platform" : e.actor.type === "unauthenticated" ? "Not signed in" : "System");
}

function detailText(v: unknown): string {
  if (Array.isArray(v)) return v.map(detailText).join(", ");
  if (v && typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** Today's date (YYYY-MM-DD) in the time zone, and the date `days` before it. */
function zonedDate(at: Date, timeZone: string, days = 0) {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, day! - days)).toISOString().slice(0, 10);
}

/** Why an export did not start or did not finish, in words (D-08). */
const exportProblem = (code: string | undefined) => exportRefusal(code, "events");

type ExportState = { kind: "idle" } | { kind: "working" } | { kind: "ready"; op: Operation } | { kind: "problem"; message: string };

// The action in words and its module (Audit.dc.html L2304; UX-B-041), read from the action code
// itself: "employee.bank_account_added" is "Employee bank account added" in the Employee module.
// Words only; the code stays beside them, and nothing is inferred beyond its spelling.
const sentence = (t: string) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
export function actionWords(action: string): string {
  return sentence(action.replace(/[._]+/g, " ").trim());
}
export function moduleWords(action: string): string {
  return sentence((action.split(".")[0] ?? "").replace(/_+/g, " ").trim()) || "—";
}

export function AuditLog({
  api,
  timeZone,
  canExport = false,
  canSeeRetention = false,
  pollMs = 2000,
  openUrl = (url) => window.location.assign(url),
  now = () => new Date(),
  header,
}: {
  /** The page header (UX-B-040): the log draws it so Export log sits among its actions. */
  header?: { title: string; description?: ReactNode; actions?: ReactNode };
  api: ApiClient;
  timeZone: string;
  /** audit.export for all branches (D-08: never implied by audit.view). */
  canExport?: boolean;
  /** organization.settings.view: the key figures' Retention cell reads the retention settings (D-77, UX-B-039). */
  canSeeRetention?: boolean;
  pollMs?: number;
  openUrl?: (url: string) => void;
  now?: () => Date;
}) {
  const [draft, setDraft] = useState<Form>(BLANK);
  const [search, setSearch] = useState("");
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchId = useId();
  const [applied, setApplied] = useState<Filters>(NONE);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  // UX-B-009 (D-79): the pages read after the first, for the filters they were read with, and
  // the page on screen (0 is the first). Previous shows a page already read; Next reads one.
  const [paged, setPaged] = useState<{ key: Filters; pages: { items: AuditEvent[]; next: string | null }[]; index: number; busy: boolean } | null>(null);
  const [open, setOpen] = useState<AuditEvent | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [exp, setExp] = useState<ExportState>({ kind: "idle" });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const query = (f: Filters): AuditQuery => ({
    ...(f.action ? { action: f.action } : {}),
    ...(f.prefix === SENSITIVE ? { sensitive: true } : f.prefix === SETTINGS ? { settings: true } : f.prefix ? { actionPrefix: f.prefix } : {}),
    ...(f.q ? { q: f.q } : {}),
    ...(f.pick.module?.length ? { modules: f.pick.module.flatMap((m) => m.split(",")) } : {}),
    // Both results picked narrow nothing.
    ...(f.pick.result?.length === 1 ? { result: f.pick.result[0] as "success" | "failure" } : {}),
    ...(f.entityType ? { entityType: f.entityType } : {}),
    ...(f.from ? { from: zonedMidnight(f.from, timeZone).toISOString() } : {}),
    ...(f.to ? { to: zonedMidnight(nextDay(f.to), timeZone).toISOString() } : {}),
  });
  const [state, reload] = useLoad(() => listAuditEvents(api, query(applied)), [api, applied, timeZone]);
  const filtered = applied !== NONE;

  function apply(e: FormEvent) {
    e.preventDefault();
    const f = { action: draft.action.trim(), entityType: draft.entityType.trim(), from: draft.from, to: draft.to };
    const errs: typeof errors = {};
    if (f.action && !ACTION_RE.test(f.action)) errs.action = "Use an action name such as employee.updated.";
    if (f.entityType && !ENTITY_RE.test(f.entityType)) errs.entityType = "Use a record type such as employee.";
    if (f.from && f.to && f.to < f.from) errs.to = "The end is before the start.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setPaged(null);
    show({ ...applied, ...f });
  }
  // No filter at all is the one NONE, which the empty and export words compare against.
  function show(f: Filters) {
    setApplied(isNone(f) ? NONE : f);
  }
  // The search applies on Enter: two characters at least, as the API takes; emptied, it is gone.
  function applySearch(e: FormEvent) {
    e.preventDefault();
    const q = search.trim();
    if (q.length === 1) return setSearchError("Type 2 characters or more.");
    setSearchError(null);
    if (q === applied.q) return;
    setPaged(null);
    show({ ...applied, q });
  }
  function pickFilters(pick: FilterValue) {
    setPaged(null);
    show({ ...applied, pick });
  }
  // A category applies at once, with the filters already applied (not what is typed and not yet applied).
  function pickCategory(prefix: string) {
    if (prefix === applied.prefix) return;
    setPaged(null);
    show({ ...applied, prefix });
  }
  function clear() {
    setDraft(BLANK);
    setSearch("");
    setSearchError(null);
    setErrors({});
    setPaged(null);
    setApplied(NONE);
  }
  async function nextPage() {
    if (state.kind !== "ok") return;
    const done = paged?.key === applied ? paged.pages : [];
    const index = paged?.key === applied ? paged.index : 0;
    if (index < done.length) return setPaged({ key: applied, pages: done, index: index + 1, busy: false });
    const cursor = index === 0 ? state.data.nextCursor : done[index - 1]!.next;
    if (!cursor) return;
    setPaged({ key: applied, pages: done, index, busy: true });
    const r = await listAuditEvents(api, { ...query(applied), cursor });
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      setPaged({ key: applied, pages: done, index, busy: false });
      return setProblem(failMessage(r));
    }
    setPaged({ key: applied, pages: [...done, { items: r.data.data, next: r.data.nextCursor }], index: index + 1, busy: false });
  }
  function previousPage() {
    if (paged?.key === applied && paged.index > 0) setPaged({ ...paged, index: paged.index - 1 });
  }

  async function startExport() {
    if (exp.kind === "working") return;
    const q = query(applied);
    const body = {
      from: q.from ?? zonedMidnight(zonedDate(now(), timeZone, 29), timeZone).toISOString(),
      to: q.to ?? zonedMidnight(nextDay(zonedDate(now(), timeZone)), timeZone).toISOString(),
      ...(q.action ? { action: q.action } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
    };
    setExp({ kind: "working" });
    const r = await startAuditExport(api, body);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setExp({ kind: "problem", message: r.kind === "conflict" ? exportProblem(r.code) : failMessage(r) });
    let op = r.data;
    while (alive.current && (op.status === "queued" || op.status === "running")) {
      await new Promise((done) => setTimeout(done, pollMs));
      const s = await getOperation(api, op.id);
      if (s.kind === "signed_out") return goToSignIn();
      if (s.kind !== "ok") return setExp({ kind: "problem", message: failMessage(s) });
      op = s.data;
    }
    if (!alive.current) return;
    if (op.status === "succeeded" && op.result?.fileId) return setExp({ kind: "ready", op });
    setExp({ kind: "problem", message: exportProblem((op.error as { code?: string } | null)?.code) });
  }
  async function download(fileId: string) {
    const r = await downloadLink(api, fileId);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" && isWebUrl(r.data.url)) return openUrl(r.data.url);
    setExp({ kind: "problem", message: r.kind === "not_found" ? "This export has been deleted. Export again." : failMessage(r.kind === "ok" ? { kind: "error" } : r) });
  }

  const pager = paged?.key === applied ? paged : null;
  const index = pager?.index ?? 0;
  const current = index > 0 ? pager!.pages[index - 1]! : state.kind === "ok" ? { items: state.data.data, next: state.data.nextCursor } : { items: [], next: null };
  const items = current.items;
  const cursor = current.next;
  const total = state.kind === "ok" ? state.data.total : undefined;
  const capped = state.kind === "ok" && state.data.totalCapped === true;
  const first = index * AUDIT_PAGE + 1;
  const showing =
    items.length === 0
      ? "Showing 0 events"
      : `Showing ${first.toLocaleString("en-IN")}–${(first + items.length - 1).toLocaleString("en-IN")}` +
        (total === undefined ? "" : ` of ${total.toLocaleString("en-IN")}${capped ? "+" : ""}`);
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  // The export takes the action, the record type and the period, not a category.
  const exportFiltered = !!(applied.action || applied.entityType || applied.from || applied.to);

  // Audit.dc.html L2296: "Export log" (download) is a header action beside Active sessions.
  const exportButton = canExport ? (
    <button type="button" className={buttonClass} onClick={startExport} aria-disabled={exp.kind === "working" || undefined}>
      <Busy busy={exp.kind === "working"} icon={Download} label="Exporting">
        Export log
      </Busy>
    </button>
  ) : null;
  // The list's toolbar (Audit.dc.html L1028-1049 .tblbar; UX-B-040): the search, the Filter menu and,
  // on the right, the category segment (.tseg: a filter, so pressed buttons, not tabs). The line
  // beneath says what the category lists, and is always there, so choosing one moves nothing.
  const toolbar = (
    <div role="search" aria-label="Audit events" className="grid gap-1.5 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <form noValidate onSubmit={applySearch} className="grid gap-1">
          <label className="flex h-8 w-[250px] max-w-full items-center gap-2 rounded-lg border border-ac-input bg-ac-card px-2.5 text-ac-muted focus-within:ring-[3px] focus-within:ring-ac-ring/50">
            <Search aria-hidden="true" className="size-3.5 shrink-0" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (searchError) setSearchError(null);
              }}
              placeholder="Search people, records, IPs or actions"
              aria-label="Search people, records, IPs or actions"
              aria-invalid={searchError ? true : undefined}
              aria-describedby={searchError ? `${searchId}-error` : undefined}
              maxLength={100}
              className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-ac-fg outline-none placeholder:text-ac-muted"
            />
          </label>
        </form>
        <FilterMenu fields={FILTER_FIELDS} value={applied.pick} onChange={pickFilters} />
        <div role="group" aria-label="Category" className="ml-auto flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5">
          {CATEGORIES.map((c) => {
            const on = applied.prefix === c.prefix;
            return (
              <button
                key={c.prefix || "all"}
                type="button"
                aria-pressed={on}
                onClick={() => pickCategory(c.prefix)}
                className={cn(
                  "inline-flex h-[26px] items-center rounded-[7px] px-2.5 text-[12px] outline-none ac-hit transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  on ? "bg-ac-card font-semibold text-ac-fg shadow-(--ac-shadow)" : "font-medium text-ac-muted hover:text-ac-fg",
                )}
              >
                {c.label}
              </button>
            );
          })}
        </div>
      </div>
      {/* One line, always there: the search's problem, or what the category lists. */}
      {searchError ? (
        <p id={`${searchId}-error`} className="text-[12px] text-ac-error">
          {searchError}
        </p>
      ) : (
        <p className="text-[12px] text-ac-muted">
          {applied.prefix === SENSITIVE ? (
            <>Reads of someone else&apos;s bank details, PAN, Aadhaar, salary, payslips or documents.</>
          ) : applied.prefix === SETTINGS ? (
            <>Changes of the company&apos;s settings, in every module.</>
          ) : applied.prefix ? (
            <>
              Actions that start with <code className="font-mono text-ac-fg-2">{applied.prefix}</code>.
            </>
          ) : (
            <>Every recorded action.</>
          )}
          {canExport && (applied.prefix || applied.q || Object.keys(applied.pick).length > 0) && " Export log takes the period, action and record type only."}
        </p>
      )}
    </div>
  );
  return (
    <div className="grid gap-4">
      {header ? (
        <PageHeader title={header.title} description={header.description} actions={header.actions || exportButton ? <>{header.actions}{exportButton}</> : undefined} />
      ) : (
        exportButton && <div className="flex justify-end">{exportButton}</div>
      )}
      <KeyFigures api={api} canSeeRetention={canSeeRetention} />
      <form noValidate onSubmit={apply} aria-label="Filter audit events" className={cn(cardClass, "grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto_auto_auto] lg:items-end")}>
        <TextField label="Action" placeholder="employee.updated" value={draft.action} onChange={set("action")} error={errors.action} />
        <TextField label="Record type" placeholder="employee" value={draft.entityType} onChange={set("entityType")} error={errors.entityType} />
        <TextField label="From" type="date" value={draft.from} onChange={set("from")} />
        <TextField label="To" type="date" value={draft.to} onChange={set("to")} error={errors.to} />
        <div className="flex gap-2">
          <button type="submit" className={primaryClass}>
            Apply
          </button>
          {filtered && !(state.kind === "ok" && items.length === 0) && (
            <button type="button" className={buttonClass} onClick={clear}>
              Clear filters
            </button>
          )}
        </div>
      </form>
      {exp.kind === "working" && (
        <p role="status" className="text-[13px] text-ac-muted">
          Exporting audit log{exportFiltered ? " for these filters" : " for the last 30 days"}…
        </p>
      )}
      {exp.kind === "ready" && exp.op.result && (
        <div role="status" className={cn(cardClass, "flex flex-wrap items-center justify-between gap-3 p-4")}>
          <div className="grid gap-0.5">
            <p className="text-[14px] font-semibold">Audit export ready</p>
            <p className="text-[13px] text-ac-muted">
              {exp.op.result.rowCount.toLocaleString("en-IN")} {exp.op.result.rowCount === 1 ? "event" : "events"}. Only you can download it; it is deleted after 24 hours.
            </p>
          </div>
          {exp.op.result.fileId && (
            <button type="button" className={cn(primaryClass, "gap-1.5")} onClick={() => download(exp.op.result!.fileId!)}>
              <Download aria-hidden className="size-4" />
              Download CSV
            </button>
          )}
        </div>
      )}
      {exp.kind === "problem" && (
        <p role="alert" className="text-[13px] text-ac-error">
          {exp.message}
        </p>
      )}
      {problem && (
        <p role="alert" className="text-[13px] text-ac-error">
          {problem}
        </p>
      )}
      {/* One list card at one place, its toolbar first, so the toolbar (and what is typed in it)
          stays while the list loads, empties or fails. */}
      {state.kind !== "forbidden" && (
        <section className={cn(cardClass, "overflow-hidden")} aria-label="Audit events list">
          <div className={cn(state.kind === "ok" && items.length > 0 && "border-b border-ac-border")}>{toolbar}</div>
          {state.kind === "ok" && items.length > 0 && (
            <>
            <ScrollRegion label="Audit events, scrollable">
              <table aria-label="Audit events" className="w-full min-w-[760px] text-[13px]">
                <thead className="bg-ac-muted-bg">
                  <tr>
                    {["Time", "Actor", "Action", "Module", "Result", "IP address"].map((h) => (
                      <th key={h} scope="col" className={thClass}>
                        {h}
                      </th>
                    ))}
                    <th scope="col" className={thClass}>
                      <span className="sr-only">Details</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ac-border">
                  {items.map((e) => (
                    <tr key={e.id}>
                      <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>
                        <time dateTime={e.occurredAt}>{stamp(e.occurredAt, timeZone)}</time>
                      </td>
                      <td className={tdClass}>
                        <span className="block font-medium break-words text-ac-fg">{actorName(e)}</span>
                        <span className="text-[12px] text-ac-muted">{e.actor.type === "user" ? "User" : e.actor.type === "platform" ? "Platform" : e.actor.type === "unauthenticated" ? "Sign-in attempt" : "Database"}</span>
                      </td>
                      <td className={tdClass}>
                        <span className="block font-medium break-words text-ac-fg">{actionWords(e.action)}</span>
                        <span className="font-mono text-[11px] break-words text-ac-muted">{e.action}</span>
                      </td>
                      <td className={cn(tdClass, "text-ac-fg-2")}>{moduleWords(e.action)}</td>
                      <td className={tdClass}>
                        <ResultPill result={e.result} />
                      </td>
                      <td className={cn(tdClass, "font-mono text-[12px] whitespace-nowrap text-ac-fg-2")}>{e.ip ?? "—"}</td>
                      <td className={cn(tdClass, "text-right")}>
                        <button type="button" className={cn(buttonClass, "h-7 border-transparent bg-transparent px-2.5 text-[12px]")} aria-label={`View ${e.action}`} onClick={() => setOpen(e)}>
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
            {/* The table foot (.tfoot; UX-B-009): "Showing 51–100 of 1,284" (10,000+ past the count's
                cap) and Previous / Next, the log being read a page at a time by cursor. */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ac-border px-4 py-3 text-[12px] text-ac-muted">
              <div className="grid gap-0.5">
                <span className="tabular-nums" aria-live="polite">
                  {showing}
                </span>
                <span>Audit records can&apos;t be edited or deleted.</span>
              </div>
              {(index > 0 || cursor) && (
                <nav aria-label="Audit log pages" className="flex items-center gap-2">
                  <button type="button" className={buttonClass} disabled={index === 0 || pager?.busy} onClick={previousPage}>
                    <ChevronLeft aria-hidden="true" className="size-4" />
                    Previous page
                  </button>
                  <button type="button" className={buttonClass} disabled={!cursor} aria-disabled={pager?.busy || undefined} onClick={() => !pager?.busy && void nextPage()}>
                    <Busy busy={!!pager?.busy} label="Loading the next page">
                      Next page
                      <ChevronRight aria-hidden="true" className="size-4" />
                    </Busy>
                  </button>
                </nav>
              )}
            </div>
            </>
          )}
        </section>
      )}
      {state.kind === "loading" ? (
        <LoadingRows label="Loading audit events" />
      ) : state.kind === "forbidden" ? (
        <ErrorState message="The audit log needs access for all branches. Ask your organisation administrator if you need it." />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : items.length === 0 ? (
        filtered ? (
          <EmptyState
            title="No events match these filters"
            action={
              <button type="button" className={buttonClass} onClick={clear}>
                Clear filters
              </button>
            }
          />
        ) : (
          <EmptyState title="No audit events yet">Changes to people, access and settings are recorded here.</EmptyState>
        )
      ) : null}
      {open && <EventSheet api={api} event={open} events={items} timeZone={timeZone} onPick={setOpen} onClose={() => setOpen(null)} />}
    </div>
  );
}

// The key figures (Audit.dc.html L1017-1025, L2297; UX-B-039): one card of cells, the three figures
// GET /audit-events/summary gives: the day's events, its sensitive views (D-80 (4)) and its failed
// sign-ins (the design's "last 24 hours" is today's here, as the API counts it). Its "Retention" is the audit log's term in the retention settings (D-77), for
// a viewer who may read them. The summary is counted on request and can take longer than the
// list, so it is a load of its own: the list never waits for it, the cells hold their final shape
// while it runs, and a failure stays inside the card.
function KeyFigures({ api, canSeeRetention }: { api: ApiClient; canSeeRetention: boolean }) {
  const [state, retry] = useLoad(() => getAuditSummary(api), [api]);
  const [terms] = useLoad(() => (canSeeRetention ? getRetention(api) : Promise.resolve({ kind: "forbidden" as const })), [api, canSeeRetention]);
  const audit = terms.kind === "ok" ? terms.data.categories.find((c) => c.key === "audit") : undefined;
  // Nothing to draw: an API without the summary, or a caller it refuses (the list says why).
  if (state.kind === "not_found" || state.kind === "forbidden" || state.kind === "signed_out") return null;
  const loading = state.kind === "loading";
  const data = state.kind === "ok" ? state.data : null;
  const cells = [
    { label: "Events today", value: data?.eventsToday, note: data ? `All recorded actions on ${formatDate(data.date)}` : "All recorded actions" },
    { label: "Sensitive views", value: data?.sensitiveViewsToday, note: "Bank, ID, pay or documents seen by others" },
    { label: "Failed sign-ins today", value: data?.failedSignInsToday, note: "Failed sign-in attempts among them" },
  ];
  const retention = audit
    ? audit.kind === "kept"
      ? { value: "Kept", note: "No erase option; append-only" }
      : { value: audit.months ? `${audit.months} months` : "Kept", note: audit.months ? "Then removed" : "Kept indefinitely" }
    : null;
  return (
    <section aria-label="Key figures" aria-busy={loading || undefined} className={cn(cardClass, "grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] overflow-hidden")}>
      {cells.map((c) => (
        <div key={c.label} role="group" aria-label={c.label} className="flex flex-col gap-0.5 border-r border-ac-border px-5 py-4">
          <span className="text-[12px] font-medium text-ac-muted">{c.label}</span>
          <span className="flex h-8 items-center">
            {loading ? (
              <Skeleton aria-hidden="true" className="h-6 w-14 rounded" />
            ) : (
              <span className="text-[24px] leading-8 font-semibold tracking-[-.01em] text-ac-fg tabular-nums">{c.value != null ? c.value.toLocaleString("en-IN") : "—"}</span>
            )}
          </span>
          {loading || data ? (
            <span className="text-[11px] leading-4 text-ac-muted">{c.note}</span>
          ) : (
            <button
              type="button"
              className="w-fit rounded-sm text-left text-[11px] leading-4 text-ac-error underline outline-none ac-hit focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
              onClick={retry}
              aria-label={`Could not load ${c.label.toLowerCase()}. Try again`}
            >
              Could not load. Try again
            </button>
          )}
        </div>
      ))}
      {retention && (
        <div role="group" aria-label="Retention" className="flex flex-col gap-0.5 border-r border-ac-border px-5 py-4">
          <span className="text-[12px] font-medium text-ac-muted">Retention</span>
          <span className="flex h-8 items-center text-[24px] leading-8 font-semibold tracking-[-.01em] text-ac-fg">{retention.value}</span>
          <span className="text-[11px] leading-4 text-ac-muted">{retention.note}</span>
        </div>
      )}
    </section>
  );
}

// The event's side sheet (Audit.dc.html L1393-1420, L2319-2335; UX-B-042): an icon tile and the
// action; Overview, Changes (a settings change field by field, before and after), Source (the
// session's address and user agent), Related (the other events on the same record, read on
// opening, at most 20) and Raw tabs; previous and next over the events on screen.
type SheetTab = "overview" | "changes" | "source" | "related" | "raw";
const RELATED_MAX = 20;
function EventSheet({
  api,
  event,
  events,
  timeZone,
  onPick,
  onClose,
}: {
  api: ApiClient;
  event: AuditEvent;
  events: readonly AuditEvent[];
  timeZone: string;
  onPick: (e: AuditEvent) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<SheetTab>("overview");
  const tabsId = useId();
  const at = events.findIndex((e) => e.id === event.id);
  const prev = at > 0 ? events[at - 1] : undefined;
  const next = at >= 0 && at < events.length - 1 ? events[at + 1] : undefined;
  const [relatedState, retryRelated] = useLoad(
    () =>
      event.entityId
        ? listAuditEvents(api, { entityType: event.entityType, entityId: event.entityId, limit: RELATED_MAX + 1 })
        : Promise.resolve({ kind: "ok" as const, data: { data: [] as AuditEvent[], nextCursor: null } }),
    [api, event.id],
  );
  const related = relatedState.kind === "ok" ? relatedState.data.data.filter((e) => e.id !== event.id).slice(0, RELATED_MAX) : null;
  const changes = event.changes ?? [];
  const tabs: readonly (readonly [SheetTab, string, typeof Info, number | null])[] = [
    ["overview", "Overview", Info, null],
    ["changes", "Changes", GitCompare, changes.length || null],
    ["source", "Source", Globe, null],
    ["related", "Related", Link2, event.entityId && related ? related.length : null],
    ["raw", "Raw", Code, null],
  ];
  const ids = tabs.map((t) => t[0]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[520px]")}>
        <div className="flex items-start gap-3 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-ac-primary-soft text-ac-primary-soft-fg">
            <FileText className="size-4" />
          </span>
          <div className="grid min-w-0 flex-1 gap-0.5">
            <DialogTitle className="font-mono text-[15px] leading-[22px] font-semibold break-all text-ac-fg">{event.action}</DialogTitle>
            <DialogDescription className="text-[12px] text-ac-muted">
              {actionWords(event.action)} · {moduleWords(event.action)} · {stamp(event.occurredAt, timeZone)} · database time
            </DialogDescription>
          </div>
        </div>
        <div className="flex items-center gap-2 border-b border-ac-border px-3">
          <div role="tablist" aria-label="Event" className={cn(tabStripClass, "mx-0 flex-1 overflow-x-auto border-b-0")}>
            {tabs.map(([id, label, Icon, count]) => (
              <button
                key={id}
                id={`${tabsId}-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-controls={`${tabsId}-pane`}
                tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                    e.preventDefault();
                    const i = ids.indexOf(tab);
                    const other = ids[(i + (e.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length]!;
                    setTab(other);
                    document.getElementById(`${tabsId}-tab-${other}`)?.focus();
                  }
                }}
                className={cn(tabClass(tab === id), "h-9 shrink-0 max-[900px]:h-11")}
              >
                <Icon aria-hidden="true" className="size-[15px]" strokeWidth={1.8} />
                {label}
                {count != null && <span className="ml-0.5 rounded-full bg-ac-surface-2 px-1.5 text-[11px] leading-4 font-semibold text-ac-fg-2 tabular-nums">{count}</span>}
              </button>
            ))}
          </div>
          <IconTip tip="Previous event">
            <button type="button" aria-label="Previous event" disabled={!prev} onClick={() => prev && onPick(prev)} className={cn(buttonClass, "w-8 px-0")}>
              <ChevronUp aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
          <IconTip tip="Next event">
            <button type="button" aria-label="Next event" disabled={!next} onClick={() => next && onPick(next)} className={cn(buttonClass, "w-8 px-0")}>
              <ChevronDown aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
        </div>
        <div role="tabpanel" id={`${tabsId}-pane`} aria-labelledby={`${tabsId}-tab-${tab}`} className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4">
          {tab === "overview" ? (
            <>
              {event.sensitive && (
                <p className="flex items-start gap-2 rounded-lg bg-ac-warning-soft px-3 py-2 text-[13px] text-ac-fg">
                  <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-warning" />
                  <span>Sensitive data viewed: {SENSITIVE_WORDS[event.sensitive]}. Someone else&apos;s record was read.</span>
                </p>
              )}
              <dl className="grid grid-cols-[minmax(0,140px)_1fr] gap-x-4 gap-y-2 text-[13px]">
                <dt className="text-ac-muted">Actor</dt>
                <dd className="break-words text-ac-fg">
                  {actorName(event)} ({event.actor.type})
                </dd>
                <dt className="text-ac-muted">Result</dt>
                <dd>
                  <ResultPill result={event.result} />
                </dd>
                <dt className="text-ac-muted">Record</dt>
                <dd className="font-mono text-[12px] break-all text-ac-fg">
                  {event.entityType}
                  {event.entityId ? ` · ${event.entityId}` : ""}
                </dd>
                <dt className="text-ac-muted">Request ID</dt>
                <dd className="font-mono text-[12px] break-all text-ac-fg">{event.requestId ?? "—"}</dd>
                {Object.entries(event.details).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-ac-muted">{k}</dt>
                    <dd className="break-words text-ac-fg">{detailText(v)}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : tab === "changes" ? (
            changes.length ? (
              <table aria-label="Changes" className="w-full table-fixed overflow-hidden rounded-xl border border-ac-border text-[12.5px]">
                <thead className="bg-ac-surface-2 text-[11px] font-semibold tracking-[.04em] text-ac-muted uppercase">
                  <tr>
                    {["Field", "Before", "After"].map((h) => (
                      <th key={h} scope="col" className="px-3 py-2 text-left font-semibold">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-ac-border">
                  {changes.map((c) => (
                    <tr key={c.field} className="align-top">
                      <th scope="row" className="px-3 py-2 text-left font-medium break-words text-ac-fg-2">
                        {fieldWords(c.field)}
                      </th>
                      <td className="px-3 py-2 break-words text-ac-muted line-through decoration-ac-muted/50">{valueText(c.before)}</td>
                      <td className="px-3 py-2 font-medium break-words text-ac-fg">{valueText(c.after)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-[13px] text-ac-muted">This event changed no company settings. The fields it touched are under Overview.</p>
            )
          ) : tab === "source" ? (
            <dl className="grid grid-cols-[minmax(0,140px)_1fr] gap-x-4 gap-y-2 text-[13px]">
              <dt className="text-ac-muted">IP address</dt>
              <dd className="font-mono text-[12px] break-all text-ac-fg">{event.ip ?? "—"}</dd>
              <dt className="text-ac-muted">User agent</dt>
              <dd className="font-mono text-[12px] break-all text-ac-fg">{event.client ?? "—"}</dd>
              <dt className="text-ac-muted">Request ID</dt>
              <dd className="font-mono text-[12px] break-all text-ac-fg">{event.requestId ?? "—"}</dd>
              {!event.ip && !event.client && <dd className="col-span-full text-[12px] text-ac-muted">Not recorded: the event was not made in a signed-in session.</dd>}
            </dl>
          ) : tab === "related" ? (
            !event.entityId ? (
              <p className="text-[13px] text-ac-muted">This event is not about one record.</p>
            ) : relatedState.kind === "loading" ? (
              <LoadingRows label="Loading related events" />
            ) : relatedState.kind === "signed_out" ? null : relatedState.kind !== "ok" ? (
              <ErrorState message={failMessage(relatedState)} onRetry={retryRelated} />
            ) : related && related.length ? (
              <ul aria-label="Related events" className="grid gap-1.5">
                {related.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setTab("overview");
                        onPick(r);
                      }}
                      className="grid w-full gap-0.5 rounded-lg border border-ac-border px-3 py-2 text-left outline-none ac-hit transition-colors duration-(--duration-fast) hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                    >
                      <span className="text-[13px] font-medium text-ac-fg">{actionWords(r.action)}</span>
                      <span className="text-[12px] text-ac-muted">
                        {stamp(r.occurredAt, timeZone)} · {actorName(r)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-ac-muted">No other events on this record.</p>
            )
          ) : (
            <pre className="overflow-x-auto rounded-lg border border-ac-border bg-ac-surface-2 p-3 font-mono text-[12px] leading-5 whitespace-pre-wrap break-all text-ac-fg">
              {JSON.stringify(event.details, null, 2)}
            </pre>
          )}
          <p className="flex items-start gap-2 rounded-lg bg-ac-primary-soft px-3 py-2 text-[12px] text-ac-fg">
            <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            Tokens, passwords, codes and full account numbers never appear in audit details.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
