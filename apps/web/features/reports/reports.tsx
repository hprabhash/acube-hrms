"use client";
// Reports & insights (14-01; RPT-001, RPT-004): headcount, joiners and leavers, leave,
// attendance and timesheet hours, each with branch and department filters, a period, a table
// with bars and a CSV export. Provisional rules (IMP-070): a report shows only what the
// viewer's module access also shows; people are grouped by their position on the last day.
// The report on screen can be saved with its period and filters (IMP-181; RPT-002).
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import type { ApiClient, Schemas } from "@acube/api-client";
import { Bookmark, ChevronLeft, ChevronRight } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  SelectField,
  TextField,
  buttonClass,
  cardClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { ExportFormats } from "./export-formats";
import { Count, DrillContext, DrillDialog, rowOf, type DrillAsk } from "./drill";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  listBranches,
  listDepartments,
} from "@/features/organization/org-client";
import {
  attendance,
  headcount,
  leave,
  movement,
  num,
  periodProblem,
  timesheetHours,
  billableExpenses,
  utilisation,
  assets,
  helpdesk,
  claimsAdvances,
  accessReview,
  exportReport,
  type AttendanceReport,
  type HeadcountReport,
  type LeaveReport,
  type MovementReport,
  type Period,
  type Scope,
  type TimesheetReport,
  type BillableExpenseReport,
  type UtilisationReport,
  type AssetReport,
  type HelpdeskReport,
  type ClaimsAdvancesReport,
  type DrillQuery,
  type AccessReviewReport,
} from "./reports-client";
import { money, paise, rupees } from "@/features/payroll/payroll-logic";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { SaveReportDialog } from "./save-report-dialog";
import { PeriodControl, ReportLibrary, type LibraryGroupId, type LibraryItem, type LibraryLink } from "./report-library";
import { listFavourites, listSaved, setFavourite, type ReportKey } from "./saved-reports-client";
import { ReportRequestDrawer } from "./report-request";

export type ReportId =
  | "headcount"
  | "movement"
  | "leave"
  | "attendance"
  | "timesheets"
  | "billable_expenses"
  | "utilisation"
  | "assets"
  | "helpdesk"
  | "claims_advances"
  | "access_review";
// Z-36: project income is exported from Clients & projects, Income, and never saved; it has a title
// for completeness only.
export const TITLES: Record<ReportId | "project_income", string> = {
  headcount: "Headcount",
  movement: "Joiners and leavers",
  leave: "Leave",
  attendance: "Attendance",
  timesheets: "Timesheet hours",
  billable_expenses: "Billable expenses",
  project_income: "Project income",
  utilisation: "Utilisation",
  assets: "Assets",
  helpdesk: "Help desk",
  claims_advances: "Claims and advances",
  access_review: "Access review",
};

/** The words of a table cell, for the chart's labels and its summary. */
function textOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "object" && "props" in node) {
    const props = (node as { props: { children?: ReactNode; n?: number } }).props;
    // The drill-down count (drill.tsx Count) shows its number, not children.
    if (props.children === undefined && typeof props.n === "number") return num(props.n);
    return textOf(props.children);
  }
  return "";
}

const CHART_ROWS = 8;

/** UX-E-417: the bar block above a report's table (Reports.dc.html L1104-1112): a label, a 12px bar
 * on the surface-2 track with the --c2 fill and the value, for the largest rows. One image with a
 * summary; the labels are drawn from attributes so the table stays the only text of each row. */
function ReportChart<T>({ label, rows, name, measure, measureText }: { label: string; rows: T[]; name: (r: T) => string; measure: (r: T) => number; measureText: (r: T) => string }) {
  const top = [...rows].sort((a, b) => measure(b) - measure(a)).slice(0, CHART_ROWS).filter((r) => measure(r) > 0);
  if (top.length === 0) return null;
  const max = Math.max(...top.map(measure));
  const summary = `${label}${rows.length > top.length ? `, the largest ${top.length} of ${rows.length}` : ""}: ${top.map((r) => `${name(r)} ${measureText(r)}`).join(", ")}`;
  return (
    <div role="img" aria-label={summary} className="grid gap-2.5 border-t border-ac-border px-5 py-[18px]">
      {top.map((r, i) => (
        <div key={i} aria-hidden="true" className="grid grid-cols-[minmax(0,170px)_minmax(0,1fr)_90px] items-center gap-3 text-[13px] max-sm:grid-cols-[minmax(0,110px)_minmax(0,1fr)_64px]">
          <span data-label={name(r)} className="truncate text-ac-fg before:content-[attr(data-label)]" />
          <span className="h-3 overflow-hidden rounded-[3px] bg-ac-surface-2">
            <span
              className="block h-full rounded-[3px] bg-ac-c2 transition-[width] duration-(--duration-slow) ease-(--ease-out) motion-reduce:transition-none"
              style={{ width: `${Math.max(2, Math.round((measure(r) / max) * 100))}%` }}
            />
          </span>
          <span data-label={measureText(r)} className="text-right font-semibold text-ac-fg tabular-nums before:content-[attr(data-label)]" />
        </div>
      ))}
    </div>
  );
}

/** A report's export button for the request, or nothing without reports.export (D-08). */
type ExportFor = ((request: Schemas["ReportExportRequest"]) => React.ReactNode) | null;

const longDate = (d: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${d}T00:00:00Z`));

const group = (g: { name: string } | null | undefined) =>
  g?.name ?? "Not recorded";

/** UX-E-414: each report's place and one-line description in the library. */
export const LIBRARY: Record<ReportId, { group: LibraryGroupId; desc: string }> = {
  headcount: { group: "people", desc: "Who is employed on a day, by branch and department" },
  movement: { group: "people", desc: "Joiners, leavers and attrition by month" },
  attendance: { group: "attendance", desc: "Days with a web check-in, by branch and department" },
  leave: { group: "leave", desc: "Approved days and waiting requests by leave type" },
  timesheets: { group: "timesheets", desc: "Approved and waiting hours by project" },
  utilisation: { group: "timesheets", desc: "Billable hours against available hours" },
  billable_expenses: { group: "payroll", desc: "Claims billable to client projects" },
  claims_advances: { group: "payroll", desc: "Claims, salary advances and loans" },
  assets: { group: "assets", desc: "Assets held, handed over and returned" },
  helpdesk: { group: "helpdesk", desc: "Tickets and their times by queue" },
  access_review: { group: "access", desc: "Sign-in accounts and the roles they hold" },
};

/** A report month (YYYY-MM) as "Nov 2026". */
const monthLabel = (m: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));

export function Reports({
  api,
  today,
  available,
  canExport = false,
  openUrl = (url) => window.location.assign(url),
}: {
  api: ApiClient;
  today: string;
  available: ReportId[];
  /** reports.export (D-08): without it the tables are not exported. */
  canExport?: boolean;
  openUrl?: (url: string) => void;
}) {
  const [tab, setTab] = useState<ReportId>(available[0] ?? "headcount");
  const [scope, setScope] = useState<Scope>({});
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`);
  const [to, setTo] = useState(today);
  const [on, setOn] = useState(today);
  const [saving, setSaving] = useState(false);
  // Z-40d2 (D-24 (8)): the count whose people are shown, with this page's period and filters.
  const [drilling, setDrilling] = useState<{ label: string; query: DrillQuery } | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  // UX-E-415: the viewer's saved reports head the library (the design's favourites); a failure
  // only leaves the group out, the full list is on /reports/saved.
  const [savedList, setSavedList] = useState<LibraryLink[] | null>(null);
  useEffect(() => {
    let live = true;
    void listSaved(api).then((r) => {
      if (!live || r.kind !== "ok") return;
      setSavedList(r.data.data.map((x) => ({ id: x.id, name: x.name, desc: TITLES[x.reportKey as ReportId] ?? "Saved report", href: `/reports/saved/${x.id}` })));
    });
    return () => {
      live = false;
    };
  }, [api, savedNote]);
  // UX-E-415 (D-79): the viewer's starred reports; a failure to read them leaves the stars out.
  const [favourites, setFavourites] = useState<string[] | null>(null);
  const [requesting, setRequesting] = useState(false);
  useEffect(() => {
    let live = true;
    void listFavourites(api).then((r) => {
      if (live && r.kind === "ok") setFavourites([...r.data.data]);
    });
    return () => {
      live = false;
    };
  }, [api]);
  // Optimistic: the star changes at once and goes back, with a toast, if the change fails.
  async function star(id: string, on: boolean) {
    const before = favourites ?? [];
    setFavourites(on ? [id, ...before.filter((f) => f !== id)] : before.filter((f) => f !== id));
    const r = await setFavourite(api, id as ReportKey, on);
    if (r.kind === "signed_out") return goToSignIn();
    const name = TITLES[id as ReportId] ?? "The report";
    if (r.kind !== "ok") {
      // Undo this change only; another star changed meanwhile stays.
      setFavourites((now) => (on ? (now ?? []).filter((f) => f !== id) : [...(now ?? []).filter((f) => f !== id), id]));
      return void toasts.error({ title: on ? "Not added to favourites" : "Not removed from favourites", description: failMessage(r) });
    }
    toasts.success({ title: on ? "Added to favourites" : "Removed from favourites", description: name });
  }
  const [branches, setBranches] = useState<
    { value: string; label: string }[] | null
  >(null);
  const [departments, setDepartments] = useState<
    { value: string; label: string }[] | null
  >(null);
  useEffect(() => {
    let live = true;
    void listBranches(api).then(
      (r) =>
        live &&
        setBranches(
          r.kind === "ok"
            ? r.data.map((b) => ({ value: b.id, label: b.name }))
            : [],
        ),
    );
    void listDepartments(api).then(
      (r) =>
        live &&
        setDepartments(
          r.kind === "ok"
            ? r.data.map((d) => ({ value: d.id, label: d.name }))
            : [],
        ),
    );
    return () => {
      live = false;
    };
  }, [api]);

  if (available.length === 0)
    return (
      <EmptyState title="No reports for you">
        Each report also needs access to its module, such as leave or
        attendance. Ask an administrator.
      </EmptyState>
    );

  // Z-40b2: the access review is as of now; it has no period or filters.
  const problem =
    tab === "access_review"
      ? null
      : tab === "headcount"
      ? on
        ? null
        : "Choose a day."
      : periodProblem(from, to);
  const period: Period = { from, to, ...scope };
  // Z-09b3a (D-08): the API makes the file, a private export file of the viewer's; as CSV, Excel or
  // PDF since Z-40d1 (D-24 (7)), CSV sending no format.
  const exportFor: ExportFor = canExport
    ? (request) => (
        <ExportFormats
          api={api}
          start={(format) => exportReport(api, format === "csv" ? request : { ...request, format })}
          openUrl={openUrl}
          forbidden="You need the report export permission to export. Ask an administrator."
        />
      )
    : null;

  const items: LibraryItem[] = available.map((id) => ({ id, name: TITLES[id], ...LIBRARY[id] }));
  const saveButton = (
    <button
      type="button"
      className={buttonClass}
      onClick={() => {
        setSavedNote(null);
        setSaving(true);
      }}
    >
      <Bookmark aria-hidden="true" className="size-4" />
      Save this report
    </button>
  );
  const periodControl =
    tab === "access_review" || tab === "headcount" ? undefined : (
      <PeriodControl
        from={from}
        to={to}
        today={today}
        onPick={(r) => {
          setFrom(r.from);
          setTo(r.to);
        }}
      />
    );

  return (
    <div className="flex flex-wrap items-start gap-5">
      <ReportLibrary
        items={items}
        current={tab}
        onPick={(id) => setTab(id as ReportId)}
        saved={savedList}
        favourites={favourites}
        onStar={(id, on) => void star(id, on)}
        onRequest={() => setRequesting(true)}
        sub={`${items.length} ${items.length === 1 ? "report" : "reports"} for your access`}
      />
      {requesting && <ReportRequestDrawer api={api} onClose={() => setRequesting(false)} />}
      <div className="grid min-w-0 flex-[999_1_620px] gap-4">
      {savedNote && (
        <p
          role="status"
          className="rounded-lg border border-ac-border bg-ac-hover px-4 py-3 text-[13px] text-ac-fg"
        >
          {savedNote}{" "}
          <Link
            href="/reports/saved"
            className="font-medium text-ac-link underline"
          >
            Open saved reports
          </Link>
        </p>
      )}
      {/* UX-E-416: custom dates, branch and department stay as an extra filter row. */}
      <section
        aria-label="Filters"
        className={cn(
          cardClass,
          "grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4",
        )}
      >
        {tab === "access_review" ? (
          <p className="text-[13px] text-ac-muted sm:col-span-2 xl:col-span-4">
            As of today. The access review has no period or filters: role grants keep no history.
          </p>
        ) : tab === "headcount" ? (
          <TextField
            label="On"
            type="date"
            value={on}
            max={today}
            onChange={(e) => setOn(e.target.value)}
          />
        ) : (
          <>
            <TextField
              label="From"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <TextField
              label="To"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </>
        )}
        {tab !== "access_review" && (
        <>
        <SelectField
          label="Branch"
          value={scope.branchId ?? ""}
          options={[
            {
              value: "",
              label: branches === null ? "Loading…" : "All branches",
            },
            ...(branches ?? []),
          ]}
          onChange={(e) =>
            setScope((s) => ({ ...s, branchId: e.target.value || undefined }))
          }
        />
        <SelectField
          label="Department"
          value={scope.departmentId ?? ""}
          options={[
            {
              value: "",
              label: departments === null ? "Loading…" : "All departments",
            },
            ...(departments ?? []),
          ]}
          onChange={(e) =>
            setScope((s) => ({
              ...s,
              departmentId: e.target.value || undefined,
            }))
          }
        />
        </>
        )}
      </section>
      <ReportCardExtras.Provider value={{ header: periodControl, footer: problem === null ? saveButton : undefined }}>
      <DrillContext.Provider
        value={(ask: DrillAsk) =>
          setDrilling({
            label: ask.label,
            query: {
              ...(tab === "headcount" ? { to: on } : { from, to }),
              ...(scope.branchId ? { branchId: scope.branchId } : {}),
              ...(scope.departmentId ? { departmentId: scope.departmentId } : {}),
              ...ask.query,
            },
          })
        }
      >
      {problem ? (
        <p
          role="alert"
          className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          {problem}
        </p>
      ) : tab === "headcount" ? (
        <HeadcountView api={api} on={on} scope={scope} exportFor={exportFor} />
      ) : tab === "movement" ? (
        <MovementView api={api} period={period} exportFor={exportFor} />
      ) : tab === "leave" ? (
        <LeaveView api={api} period={period} exportFor={exportFor} />
      ) : tab === "attendance" ? (
        <AttendanceView api={api} period={period} exportFor={exportFor} />
      ) : tab === "timesheets" ? (
        <TimesheetView api={api} period={period} exportFor={exportFor} />
      ) : tab === "utilisation" ? (
        <UtilisationView api={api} period={period} exportFor={exportFor} />
      ) : tab === "assets" ? (
        <AssetView api={api} period={period} exportFor={exportFor} />
      ) : tab === "helpdesk" ? (
        <HelpdeskView api={api} period={period} exportFor={exportFor} />
      ) : tab === "claims_advances" ? (
        <ClaimsAdvancesView api={api} period={period} exportFor={exportFor} />
      ) : tab === "access_review" ? (
        <AccessReviewView api={api} exportFor={exportFor} />
      ) : (
        <BillableExpenseView api={api} period={period} exportFor={exportFor} />
      )}
      </DrillContext.Provider>
      </ReportCardExtras.Provider>
      {drilling && (
        <DrillDialog api={api} label={drilling.label} query={drilling.query} onClose={() => setDrilling(null)} />
      )}
      {saving && (
        <SaveReportDialog
          api={api}
          reportKey={tab}
          from={tab === "headcount" ? on : from}
          to={tab === "headcount" ? on : to}
          scope={scope}
          onClose={() => setSaving(false)}
          onSaved={(name) => {
            setSaving(false);
            setSavedNote(`Saved as “${name}”.`);
          }}
        />
      )}
      </div>
    </div>
  );
}

/** What the live report page adds to each report card (UX-E-416, UX-E-418): the period control in the
 * header and the save action in the footer. A saved report's card has neither. */
export const ReportCardExtras = createContext<{ header?: ReactNode; footer?: ReactNode }>({});

function ReportCard({
  title,
  note,
  exportButton,
  children,
}: {
  title: string;
  note: string;
  exportButton?: React.ReactNode;
  children: React.ReactNode;
}) {
  const extra = useContext(ReportCardExtras);
  return (
    // An empty report is part of this card, not a card inside it.
    <section aria-label={title} className={cn(cardClass, "min-w-0 overflow-hidden [&_[data-empty-state]]:rounded-none [&_[data-empty-state]]:border-0 [&_[data-empty-state]]:shadow-none")}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="grid min-w-0 flex-[1_1_240px] gap-0.5">
          <h2 className="text-[15px] leading-[22px] font-semibold text-ac-fg">{title}</h2>
          <p className="text-[12px] leading-[18px] text-ac-muted">{note}</p>
        </div>
        {extra.header}
      </div>
      {children}
      {/* UX-E-418: the export bar along the card's foot (Reports.dc.html L1317-1321). */}
      {(exportButton || extra.footer) && (
        <div className="flex flex-wrap items-start justify-end gap-2 border-t border-ac-border bg-ac-surface-2 px-5 py-3">
          <p className="mr-auto self-center text-[12px] text-ac-muted">
            {exportButton ? "Exports are made for you alone and deleted after 24 hours." : "Save the report to share or schedule it."}
          </p>
          {extra.footer}
          {exportButton}
        </div>
      )}
    </section>
  );
}

const PAGE_ROWS = 25;

function GroupTable<T>({
  label,
  rows,
  columns,
  measure,
  measureText,
}: {
  label: string;
  rows: T[];
  columns: {
    head: string;
    cell: (r: T) => React.ReactNode;
    numeric?: boolean;
  }[];
  measure: (r: T) => number;
  /** The chart's value for a row; the measure as a number when absent. */
  measureText?: (r: T) => string;
}) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_ROWS));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PAGE_ROWS, (at + 1) * PAGE_ROWS);
  const name = (r: T) =>
    columns
      .filter((c) => !c.numeric)
      .map((c) => textOf(c.cell(r)))
      .filter(Boolean)
      .join(" · ");
  return (
    <>
      <ReportChart label={label} rows={rows} name={name} measure={measure} measureText={measureText ?? ((r) => num(measure(r)))} />
      <ScrollRegion label={`${label}, scrollable`}>
        <table
          aria-label={label}
          className="w-full min-w-[560px] border-t border-ac-border text-[13px]"
        >
          <thead>
            <tr className="border-b border-ac-border">
              {columns.map((c) => (
                <th
                  key={c.head}
                  scope="col"
                  className={cn(thClass, c.numeric && "text-right")}
                >
                  {c.head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={at * PAGE_ROWS + i} className="border-b border-ac-border last:border-0">
                {columns.map((c) => (
                  <td
                    key={c.head}
                    className={cn(
                      tdClass,
                      c.numeric && "text-right tabular-nums",
                    )}
                  >
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      {/* UX-E-419: the previous and next footer for a long report (Reports.dc.html L1310-1315). */}
      {pages > 1 && (
        <nav aria-label={`${label} pages`} className="flex flex-wrap items-center justify-between gap-3 border-t border-ac-border px-5 py-2.5 text-[12px] text-ac-muted">
          <span className="tabular-nums">
            {`${at * PAGE_ROWS + 1}–${at * PAGE_ROWS + shown.length} of ${rows.length}`}
          </span>
          <span className="flex gap-1.5">
            <button type="button" className={buttonClass} disabled={at === 0} onClick={() => setPage(at - 1)}>
              <ChevronLeft aria-hidden="true" className="size-4" />
              Previous
            </button>
            <button type="button" className={buttonClass} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
              Next
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </span>
        </nav>
      )}
    </>
  );
}

// Each report's result, given its data and an export button: the live tab exports in the browser,
// a saved report through the API, which records the export (IMP-181).
type Shown<T> = { r: T; exportButton?: React.ReactNode };

function HeadcountView({
  api,
  on,
  scope,
  exportFor,
}: {
  api: ApiClient;
  on: string;
  scope: Scope;
  exportFor: ExportFor;
}) {
  const [state, reload] = useLoad(
    () => headcount(api, on, scope),
    [api, on, scope.branchId, scope.departmentId],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const r = state.data;
  const rows = Array.from(r.rows);
  return (
    <HeadcountResult
      r={r}
      exportButton={
        rows.length > 0 && (
          exportFor?.({ report: "headcount", to: on, ...scope })
        )
      }
    />
  );
}

export function HeadcountResult({ r, exportButton }: Shown<HeadcountReport>) {
  const rows = Array.from(r.rows);
  return (
    <ReportCard
      title={`Headcount: ${num(r.total)}`}
      note={`People employed on ${longDate(r.on)}, by their branch and department.`}
      exportButton={exportButton}
    >
      {rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="Nobody to count">
            No one you can report on was employed that day.
          </EmptyState>
        </div>
      ) : (
        <GroupTable
          label="Headcount by branch and department"
          rows={rows}
          measure={(x) => x.total}
          columns={[
            { head: "Branch", cell: (x) => group(x.branch) },
            { head: "Department", cell: (x) => group(x.department) },
            {
              head: "People",
              cell: (x) => (
                <Count
                  n={x.total}
                  label={`${group(x.branch)}, ${group(x.department)}`}
                  query={{ report: "headcount", rowBranchId: rowOf(x.branch), rowDepartmentId: rowOf(x.department) }}
                />
              ),
              numeric: true,
            },
          ]}
        />
      )}
    </ReportCard>
  );
}

function MovementView({ api, period, exportFor }: { api: ApiClient; period: Period; exportFor: ExportFor }) {
  const [state, reload] = useLoad(
    () => movement(api, period),
    [api, period.from, period.to, period.branchId, period.departmentId],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const r = state.data;
  return (
    <MovementResult
      r={r}
      exportButton={
        exportFor?.({ report: "movement", ...period })
      }
    />
  );
}

export function MovementResult({ r, exportButton }: Shown<MovementReport>) {
  const months = Array.from(r.months);
  const tiles: [string, string][] = [
    ["Opening headcount", num(r.opening)],
    ["Closing headcount", num(r.closing)],
    ["Joiners", num(r.joiners)],
    ["Leavers", num(r.leavers)],
    // Z-40a (D-24 (2)): resigning is voluntary; every other exit is involuntary.
    ["Resigned", num(r.voluntaryLeavers)],
    ["Other exits", num(r.involuntaryLeavers)],
    ["Attrition", r.attritionPercent == null ? "—" : `${r.attritionPercent}%`],
    [
      `Attrition, 12 months to ${dayLabel(r.rolling12.to)}`,
      r.rolling12.attritionPercent == null ? "—" : `${r.rolling12.attritionPercent}%`,
    ],
  ];
  return (
    <ReportCard
      title="Joiners and leavers"
      note="Attrition is leavers divided by the average of opening and closing headcount, for the period, each month and the 12 months to its last day. Resigning is voluntary; every other exit is involuntary. People count in the headcount on their last day, so someone leaving on the first or last day of the period appears in both."
      exportButton={exportButton}
    >
      <dl className="grid grid-cols-2 gap-3 border-t border-ac-border px-5 py-4 sm:grid-cols-4">
        {tiles.map(([k, v]) => (
          <div
            key={k}
            className="grid gap-0.5 rounded-lg bg-ac-hover px-3 py-2"
          >
            <dt className="text-[12px] text-ac-muted">{k}</dt>
            <dd className="text-[18px] font-semibold text-ac-fg tabular-nums">
              {v}
            </dd>
          </div>
        ))}
      </dl>
      <GroupTable
        label="Joiners and leavers by month"
        rows={months}
        measure={(m) => m.joiners + m.leavers}
        columns={[
          {
            head: "Month",
            cell: (m) =>
              new Intl.DateTimeFormat("en-GB", {
                month: "short",
                year: "numeric",
                timeZone: "UTC",
              }).format(new Date(`${m.month}-01T00:00:00Z`)),
          },
          {
            head: "Joiners",
            cell: (m) => <Count n={m.joiners} label={`Joiners, ${monthLabel(m.month)}`} query={{ report: "movement", kind: "joiners", month: m.month }} />,
            numeric: true,
          },
          {
            head: "Leavers",
            cell: (m) => <Count n={m.leavers} label={`Leavers, ${monthLabel(m.month)}`} query={{ report: "movement", kind: "leavers", month: m.month }} />,
            numeric: true,
          },
          { head: "Resigned", cell: (m) => num(m.voluntaryLeavers), numeric: true },
          { head: "Other exits", cell: (m) => num(m.involuntaryLeavers), numeric: true },
          {
            head: "Attrition",
            cell: (m) => (m.attritionPercent == null ? "—" : `${m.attritionPercent}%`),
            numeric: true,
          },
        ]}
      />
    </ReportCard>
  );
}

function LeaveView({ api, period, exportFor }: { api: ApiClient; period: Period; exportFor: ExportFor }) {
  const [state, reload] = useLoad(
    () => leave(api, period),
    [api, period.from, period.to, period.branchId, period.departmentId],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const rows = Array.from(state.data.rows);
  return (
    <LeaveResult
      r={state.data}
      exportButton={
        rows.length > 0 && (
          exportFor?.({ report: "leave", ...period })
        )
      }
    />
  );
}

export function LeaveResult({ r, exportButton }: Shown<LeaveReport>) {
  const rows = Array.from(r.rows);
  return (
    <ReportCard
      title="Leave by type"
      note="Leave with a day in the period. A request that crosses the period's first or last day counts only its days inside the period. Waiting requests are counted but their days are not."
      exportButton={exportButton}
    >
      {rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No leave">
            No approved or waiting leave falls in this period.
          </EmptyState>
        </div>
      ) : (
        <GroupTable
          label="Leave by type"
          rows={rows}
          measure={(x) => x.approvedDays}
          columns={[
            { head: "Leave type", cell: (x) => x.leaveType.name },
            {
              head: "Approved days",
              cell: (x) => num(x.approvedDays),
              numeric: true,
            },
            {
              head: "Requests",
              cell: (x) => num(x.approvedRequests),
              numeric: true,
            },
            {
              head: "Waiting",
              cell: (x) => num(x.pendingRequests),
              numeric: true,
            },
            {
              head: "People",
              cell: (x) => <Count n={x.people} label={x.leaveType.name} query={{ report: "leave", leaveTypeId: x.leaveType.id }} />,
              numeric: true,
            },
          ]}
        />
      )}
    </ReportCard>
  );
}

function AttendanceView({ api, period, exportFor }: { api: ApiClient; period: Period; exportFor: ExportFor }) {
  const [state, reload] = useLoad(
    () => attendance(api, period),
    [api, period.from, period.to, period.branchId, period.departmentId],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const rows = Array.from(state.data.rows);
  return (
    <AttendanceResult
      r={state.data}
      exportButton={
        rows.length > 0 && (
          exportFor?.({ report: "attendance", ...period })
        )
      }
    />
  );
}

export function AttendanceResult({
  r,
  exportButton,
}: Shown<AttendanceReport>) {
  const rows = Array.from(r.rows);
  return (
    <ReportCard
      title="Attendance"
      note="Days with a web check-in, by branch and department."
      exportButton={exportButton}
    >
      {rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No check-ins">
            No one you can report on checked in during this period.
          </EmptyState>
        </div>
      ) : (
        <GroupTable
          label="Attendance by branch and department"
          rows={rows}
          measure={(x) => x.daysPresent}
          columns={[
            { head: "Branch", cell: (x) => group(x.branch) },
            { head: "Department", cell: (x) => group(x.department) },
            {
              head: "People",
              cell: (x) => (
                <Count
                  n={x.people}
                  label={`${group(x.branch)}, ${group(x.department)}`}
                  query={{ report: "attendance", rowBranchId: rowOf(x.branch), rowDepartmentId: rowOf(x.department) }}
                />
              ),
              numeric: true,
            },
            {
              head: "Days present",
              cell: (x) => num(x.daysPresent),
              numeric: true,
            },
          ]}
        />
      )}
    </ReportCard>
  );
}

function TimesheetView({ api, period, exportFor }: { api: ApiClient; period: Period; exportFor: ExportFor }) {
  const [state, reload] = useLoad(
    () => timesheetHours(api, period),
    [api, period.from, period.to, period.branchId, period.departmentId],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const rows = Array.from(state.data.rows);
  return (
    <TimesheetResult
      r={state.data}
      exportButton={
        rows.length > 0 && (
          exportFor?.({ report: "timesheets", ...period })
        )
      }
    />
  );
}

export function TimesheetResult({ r, exportButton }: Shown<TimesheetReport>) {
  const rows = Array.from(r.rows);
  const approved = rows.reduce((n, x) => n + x.approvedHours, 0);
  return (
    <ReportCard
      title={`Timesheet hours: ${num(approved)} h approved`}
      note="Actual hours on days in the period, from approved weeks and weeks waiting for approval. Nothing is billed from them."
      exportButton={exportButton}
    >
      {rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No hours">
            No submitted or approved hours fall in this period.
          </EmptyState>
        </div>
      ) : (
        <GroupTable
          label="Timesheet hours by project"
          rows={rows}
          measure={(x) => x.approvedHours}
          columns={[
            { head: "Client", cell: (x) => x.client.name },
            {
              head: "Project",
              cell: (x) => (
                <span className="font-medium text-ac-fg">{x.project.name}</span>
              ),
            },
            {
              head: "Approved",
              cell: (x) => `${num(x.approvedHours)} h`,
              numeric: true,
            },
            {
              head: "Waiting",
              cell: (x) => `${num(x.awaitingHours)} h`,
              numeric: true,
            },
            { head: "People", cell: (x) => num(x.people), numeric: true },
          ]}
        />
      )}
    </ReportCard>
  );
}

function BillableExpenseView({ api, period, exportFor }: { api: ApiClient; period: Period; exportFor: ExportFor }) {
  const [state, reload] = useLoad(
    () => billableExpenses(api, period),
    [api, period.from, period.to, period.branchId, period.departmentId],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const rows = Array.from(state.data.rows);
  return (
    <BillableExpenseResult
      r={state.data}
      exportButton={
        rows.length > 0 && (
          exportFor?.({ report: "billable_expenses", ...period })
        )
      }
    />
  );
}

/** Rupees as a whole number of paise, for the bars. */
const asNumber = (v: string) => Number(paise(v));

export function BillableExpenseResult({ r, exportButton }: Shown<BillableExpenseReport>) {
  const rows = Array.from(r.rows);
  const verified = rows.reduce((n, x) => n + paise(x.verified), 0n);
  return (
    <ReportCard
      title={`Billable expenses: ${money(rupees(verified))} verified`}
      note="Expense claims marked billable to a client project, by the day of the expense: verified by payroll, and still with the approver or payroll. Nothing is invoiced from them."
      exportButton={exportButton}
    >
      {rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No billable expenses">
            No claim billable to a client project falls in this period.
          </EmptyState>
        </div>
      ) : (
        <GroupTable
          label="Billable expenses by project"
          rows={rows}
          measure={(x) => asNumber(x.verified)}
          columns={[
            { head: "Client", cell: (x) => x.client.name },
            {
              head: "Project",
              cell: (x) => (
                <span className="font-medium text-ac-fg">{x.project.name}</span>
              ),
            },
            { head: "Verified", cell: (x) => money(x.verified), numeric: true },
            { head: "Waiting", cell: (x) => money(x.waiting), numeric: true },
            { head: "Claims", cell: (x) => num(x.claims), numeric: true },
            { head: "People", cell: (x) => num(x.people), numeric: true },
          ]}
        />
      )}
    </ReportCard>
  );
}

// ---- Z-40b1 (owner decision D-24 (5)): utilisation, assets and help desk ----

/** A row of figures above a report's tables. */
function Tiles({ tiles }: { tiles: [string, string][] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 border-t border-ac-border px-5 py-4 sm:grid-cols-4">
      {tiles.map(([k, v]) => (
        <div key={k} className="grid gap-0.5 rounded-lg bg-ac-hover px-3 py-2">
          <dt className="text-[12px] text-ac-muted">{k}</dt>
          <dd className="text-[18px] font-semibold text-ac-fg tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const hoursOf = (h: number | null | undefined) => (h == null ? "—" : `${num(h)} h`);
const percentOf = (p: number | null | undefined) =>
  p == null ? "—" : `${p.toFixed(2)}%`;
const personCell = (p: { displayName: string; employeeCode: string }) => (
  <span className="grid">
    <span className="font-medium text-ac-fg">{p.displayName}</span>
    <span className="text-[12px] text-ac-muted">{p.employeeCode}</span>
  </span>
);

function UtilisationView({ api, period, exportFor }: { api: ApiClient; period: Period; exportFor: ExportFor }) {
  const [state, reload] = useLoad(
    () => utilisation(api, period),
    [api, period.from, period.to, period.branchId, period.departmentId],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  return (
    <UtilisationResult
      r={state.data}
      exportButton={
        state.data.people.length > 0 &&
        exportFor?.({ report: "utilisation", ...period })
      }
    />
  );
}

export function UtilisationResult({ r, exportButton }: Shown<UtilisationReport>) {
  const people = Array.from(r.people);
  const projects = Array.from(r.projects);
  return (
    <ReportCard
      title="Timesheet utilisation"
      note={`Billable hours divided by available hours, from approved weeks. Available hours are ${num(r.weeklyHours)} hours a week over the days each person was employed in the period, less approved leave at ${num(r.leaveDayHours)} hours a day (project settings).`}
      exportButton={exportButton}
    >
      <Tiles
        tiles={[
          ["Approved hours", hoursOf(r.approvedHours)],
          ["Billable hours", hoursOf(r.billableHours)],
          ["Available hours", hoursOf(r.availableHours)],
          ["Utilisation", percentOf(r.utilisationPercent)],
        ]}
      />
      {people.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No one in this period">
            No one you can report on was employed in this period.
          </EmptyState>
        </div>
      ) : (
        <GroupTable
          label="Utilisation by person"
          rows={people}
          measure={(x) => x.utilisationPercent ?? 0}
          columns={[
            { head: "Person", cell: (x) => personCell(x.employee) },
            { head: "Branch", cell: (x) => group(x.branch) },
            { head: "Approved", cell: (x) => hoursOf(x.approvedHours), numeric: true },
            { head: "Billable", cell: (x) => hoursOf(x.billableHours), numeric: true },
            { head: "Available", cell: (x) => hoursOf(x.availableHours), numeric: true },
            { head: "Leave days", cell: (x) => num(x.leaveDays), numeric: true },
            { head: "Utilisation", cell: (x) => percentOf(x.utilisationPercent), numeric: true },
          ]}
        />
      )}
      {projects.length > 0 && (
        <GroupTable
          label="Hours by project"
          rows={projects}
          measure={(x) => x.billableHours}
          columns={[
            { head: "Client", cell: (x) => x.client.name },
            {
              head: "Project",
              cell: (x) => <span className="font-medium text-ac-fg">{x.project.name}</span>,
            },
            { head: "Approved", cell: (x) => hoursOf(x.approvedHours), numeric: true },
            { head: "Billable", cell: (x) => hoursOf(x.billableHours), numeric: true },
            { head: "People", cell: (x) => num(x.people), numeric: true },
          ]}
        />
      )}
    </ReportCard>
  );
}

const ASSET_CATEGORY: Record<AssetReport["categories"][number]["category"], string> = {
  laptop: "Laptop",
  desktop: "Desktop",
  monitor: "Monitor",
  phone: "Phone",
  tablet: "Tablet",
  accessory: "Accessory",
  other: "Other",
};

function AssetView({ api, period, exportFor }: { api: ApiClient; period: Period; exportFor: ExportFor }) {
  const [state, reload] = useLoad(
    () => assets(api, period),
    [api, period.from, period.to, period.branchId, period.departmentId],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  return (
    <AssetResult
      r={state.data}
      exportButton={
        state.data.categories.length > 0 &&
        exportFor?.({ report: "assets", ...period })
      }
    />
  );
}

export function AssetResult({ r, exportButton }: Shown<AssetReport>) {
  const categories = Array.from(r.categories);
  const holders = Array.from(r.holders);
  return (
    <ReportCard
      title="Assets"
      note="Assets held on the period's last day, handed over and returned in it, and held past their return date, for the people you can report on. A return counts as damaged or lost by its condition when handed back."
      exportButton={exportButton}
    >
      <Tiles
        tiles={[
          [`Held on ${dayLabel(r.to)}`, num(r.held)],
          ["Handed over", num(r.issued)],
          ["Returned", num(r.returned)],
          ["Overdue", num(r.overdue)],
        ]}
      />
      {categories.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No assets held or moved">
            No asset was held, handed over or returned in this period.
          </EmptyState>
        </div>
      ) : (
        <GroupTable
          label="Assets by category"
          rows={categories}
          measure={(x) => x.held}
          columns={[
            {
              head: "Category",
              cell: (x) => <span className="font-medium text-ac-fg">{ASSET_CATEGORY[x.category]}</span>,
            },
            { head: "Held", cell: (x) => num(x.held), numeric: true },
            { head: "Handed over", cell: (x) => num(x.issued), numeric: true },
            { head: "Returned", cell: (x) => num(x.returned), numeric: true },
            { head: "Damaged or lost", cell: (x) => num(x.returnedDamagedOrLost), numeric: true },
            { head: "Overdue", cell: (x) => num(x.overdue), numeric: true },
          ]}
        />
      )}
      {holders.length > 0 && (
        <GroupTable
          label="Who holds assets"
          rows={holders}
          measure={(x) => x.held}
          columns={[
            { head: "Person", cell: (x) => personCell(x.employee) },
            { head: "Branch", cell: (x) => group(x.branch) },
            { head: "Held", cell: (x) => num(x.held), numeric: true },
            { head: "Overdue", cell: (x) => num(x.overdue), numeric: true },
            { head: "Tags", cell: (x) => x.tags.join(", ") },
          ]}
        />
      )}
    </ReportCard>
  );
}

const QUEUE: Record<HelpdeskReport["categories"][number]["category"], string> = {
  it: "IT",
  hr: "HR",
  payroll: "Payroll",
  facilities: "Facilities",
  reports: "Reports",
};

function HelpdeskView({ api, period, exportFor }: { api: ApiClient; period: Period; exportFor: ExportFor }) {
  const [state, reload] = useLoad(
    () => helpdesk(api, period),
    [api, period.from, period.to, period.branchId, period.departmentId],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  return (
    <HelpdeskResult
      r={state.data}
      exportButton={
        state.data.categories.length > 0 &&
        exportFor?.({ report: "helpdesk", ...period })
      }
    />
  );
}

export function HelpdeskResult({ r, exportButton }: Shown<HelpdeskReport>) {
  const categories = Array.from(r.categories);
  return (
    <ReportCard
      title="Help desk"
      note="Tickets raised by the people you can report on, in the queues and branches you handle. Times are medians from raising, over the tickets raised in the period."
      exportButton={exportButton}
    >
      <Tiles
        tiles={[
          ["Raised", num(r.raised)],
          ["Resolved", num(r.resolved)],
          [`Open on ${dayLabel(r.to)}`, num(r.openAtEnd)],
          ["Median first response", hoursOf(r.medianFirstResponseHours)],
          ["Median resolution", hoursOf(r.medianResolutionHours)],
        ]}
      />
      {categories.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No help desk queues">
            This report counts the queues you handle. Ask an administrator if you should handle one.
          </EmptyState>
        </div>
      ) : (
        <GroupTable
          label="Help desk by queue"
          rows={categories}
          measure={(x) => x.raised}
          columns={[
            {
              head: "Queue",
              cell: (x) => <span className="font-medium text-ac-fg">{QUEUE[x.category]}</span>,
            },
            { head: "Raised", cell: (x) => num(x.raised), numeric: true },
            { head: "Resolved", cell: (x) => num(x.resolved), numeric: true },
            { head: "Open at the end", cell: (x) => num(x.openAtEnd), numeric: true },
            { head: "First response", cell: (x) => hoursOf(x.medianFirstResponseHours), numeric: true },
            { head: "Resolution", cell: (x) => hoursOf(x.medianResolutionHours), numeric: true },
          ]}
        />
      )}
    </ReportCard>
  );
}

// ---- Z-40b2 (owner decision D-24 (5), (6)): claims and advances, and the access review ----

const sumPaise = (values: string[]) => values.reduce((n, v) => n + paise(v), 0n);
const LOAN_KIND: Record<ClaimsAdvancesReport["advances"][number]["kind"], string> = {
  advance: "Salary advance",
  loan: "Loan",
};

function ClaimsAdvancesView({ api, period, exportFor }: { api: ApiClient; period: Period; exportFor: ExportFor }) {
  const [state, reload] = useLoad(
    () => claimsAdvances(api, period),
    [api, period.from, period.to, period.branchId, period.departmentId],
  );
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const any = state.data.claims.length + state.data.advances.length > 0;
  return (
    <ClaimsAdvancesResult
      r={state.data}
      exportButton={any && exportFor?.({ report: "claims_advances", ...period })}
    />
  );
}

export function ClaimsAdvancesResult({ r, exportButton }: Shown<ClaimsAdvancesReport>) {
  const claims = Array.from(r.claims);
  const advances = Array.from(r.advances);
  return (
    <ReportCard
      title="Claims and advances"
      note="Claims by the day of the expense: waiting with the approver or payroll, verified by payroll, or rejected; withdrawn claims are left out. Salary advances and loans by the day they were requested. Money data: payroll salary readers in all branches only."
      exportButton={exportButton}
    >
      <Tiles
        tiles={[
          ["Claims verified", money(rupees(sumPaise(claims.map((c) => c.verifiedAmount))))],
          ["Claims waiting", money(rupees(sumPaise(claims.map((c) => c.waitingAmount))))],
          ["Advances and loans approved", money(rupees(sumPaise(advances.map((a) => a.approvedAmount))))],
          ["Waiting for a decision", num(advances.reduce((n, a) => n + a.pending, 0))],
        ]}
      />
      {claims.length + advances.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No claims or advances">
            No claim, advance or loan falls in this period.
          </EmptyState>
        </div>
      ) : (
        <>
          {claims.length > 0 && (
            <GroupTable
              label="Claims by type"
              rows={claims}
              measure={(x) => asNumber(x.verifiedAmount)}
              columns={[
                {
                  head: "Type",
                  cell: (x) => <span className="font-medium text-ac-fg">{x.claimType.name}</span>,
                },
                { head: "Waiting", cell: (x) => `${num(x.waitingClaims)} · ${money(x.waitingAmount)}`, numeric: true },
                { head: "Verified", cell: (x) => `${num(x.verifiedClaims)} · ${money(x.verifiedAmount)}`, numeric: true },
                { head: "Rejected", cell: (x) => `${num(x.rejectedClaims)} · ${money(x.rejectedAmount)}`, numeric: true },
                { head: "People", cell: (x) => num(x.people), numeric: true },
              ]}
            />
          )}
          {advances.length > 0 && (
            <GroupTable
              label="Advances and loans"
              rows={advances}
              measure={(x) => asNumber(x.requestedAmount)}
              columns={[
                {
                  head: "Kind",
                  cell: (x) => <span className="font-medium text-ac-fg">{LOAN_KIND[x.kind]}</span>,
                },
                { head: "Requested", cell: (x) => `${num(x.requested)} · ${money(x.requestedAmount)}`, numeric: true },
                { head: "Waiting", cell: (x) => num(x.pending), numeric: true },
                { head: "Approved", cell: (x) => `${num(x.approved)} · ${money(x.approvedAmount)}`, numeric: true },
                { head: "Rejected", cell: (x) => num(x.rejected), numeric: true },
                { head: "Cancelled", cell: (x) => num(x.cancelled), numeric: true },
              ]}
            />
          )}
        </>
      )}
    </ReportCard>
  );
}

const ACCOUNT_STATUS: Record<AccessReviewReport["rows"][number]["status"], string> = {
  active: "Active",
  invited: "Invited",
  disabled: "Disabled",
};

function AccessReviewView({ api, exportFor }: { api: ApiClient; exportFor: ExportFor }) {
  const [state, reload] = useLoad(() => accessReview(api), [api]);
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the report" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  return (
    <AccessReviewResult
      r={state.data}
      exportButton={
        state.data.rows.length > 0 &&
        exportFor?.({ report: "access_review", to: state.data.asOf })
      }
    />
  );
}

export function AccessReviewResult({ r, exportButton }: Shown<AccessReviewReport>) {
  const rows = Array.from(r.rows);
  return (
    <ReportCard
      title="Access review"
      note={`Every sign-in account with the roles it holds, their branches and the sensitive permissions they give, as of ${dayLabel(r.asOf)}. Review disabled accounts that still hold a role first.`}
      exportButton={exportButton}
    >
      <Tiles
        tiles={[
          ["Accounts", num(r.users)],
          ["With a role", num(r.withRoles)],
          ["Disabled, still holding a role", num(r.disabledWithRoles)],
        ]}
      />
      <GroupTable
        label="Access by account"
        rows={rows}
        measure={(x) => x.permissions}
        columns={[
          {
            head: "Account",
            cell: (x) => (
              <span className="grid">
                <span className="font-medium text-ac-fg">{x.user.displayName}</span>
                <span className="text-[12px] text-ac-muted">{x.email}</span>
              </span>
            ),
          },
          { head: "Status", cell: (x) => ACCOUNT_STATUS[x.status] },
          {
            head: "Roles",
            cell: (x) =>
              x.roles.length === 0 ? (
                <span className="text-ac-muted">No role</span>
              ) : (
                <ul className="grid gap-0.5">
                  {x.roles.map((g, i) => (
                    <li key={i}>
                      {`${g.role.name} (${g.allBranches ? "all branches" : g.branches.map((b) => b.name).join(", ")})`}
                    </li>
                  ))}
                </ul>
              ),
          },
          { head: "Permissions", cell: (x) => num(x.permissions), numeric: true },
          {
            head: "Sensitive",
            cell: (x) =>
              x.sensitivePermissions.length === 0 ? (
                "—"
              ) : (
                <ul className="grid gap-0.5 font-mono text-[12px]">
                  {x.sensitivePermissions.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              ),
          },
        ]}
      />
    </ReportCard>
  );
}
