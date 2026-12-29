"use client";
// Payroll reports (PAY-010, IMP-102; PayrollReports.dc.html): the salary register of any
// approved month, cost by department, the current salary structure and one employee's year
// to date, each with its key figures, a table and a CSV file. Run readers see the first,
// second and fourth; salary readers see the structure. The API checks both again, and audits
// every read. The design's charts are drawn as share bars; its labour-code KPI and its tax
// declarations tab wait (IMP-102 spec). Gratuity liability (IMP-103) and tax declarations
// (IMP-107) are for salary readers.
import { createContext, useCallback, useContext, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChartLine, CircleAlert, CircleCheck, Clock, Table2, type LucideIcon } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { cardClass, EmptyState, ErrorState, inputClass, LoadingRows, PageHeader, SelectField, TabIcon, tabClass, tabStripClass, TextField } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import type { TabIconName } from "@/components/app/tab-icons";
import { useLoad, type Loaded } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScheduleEmailButton } from "./report-schedule";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { ExportFormats } from "@/features/reports/export-formats";
import { departmentCost, exportPayrollReport, gratuityLiability, listRuns, taxDeclarationsReport, runRegister, salaryStructureReport, yearToDate, yearToDatePeople, type PayrollRun } from "./payroll-client";
import { money, paise, rupees, runName, shortMonth, taxYearOf } from "./payroll-logic";
import {
  costShare,
  departmentName,
  service,
  taxYearName,
  yearToDateRows,
  yearTotal,
} from "./report-logic";
import { plainSource } from "@/lib/plain-source";

type Tab = "register" | "department" | "structure" | "declarations" | "ytd" | "gratuity";
const TABS: { id: Tab; label: string; runs: boolean; icon: TabIconName; desc: string }[] = [
  { id: "register", label: "Salary register", runs: true, icon: "sheet", desc: "Each employee's pay in an approved payroll month." },
  { id: "department", label: "Cost by department", runs: true, icon: "chart", desc: "An approved month's payroll cost by department." },
  { id: "structure", label: "Salary structure", runs: false, icon: "layers", desc: "Today's salaries, split into their components." },
  { id: "declarations", label: "Tax declarations", runs: false, icon: "receipt", desc: "The regime and deductions each employee submitted for the tax year." },
  { id: "ytd", label: "Year to date", runs: true, icon: "trend", desc: "One employee's pay, deductions and tax across the tax year." },
  { id: "gratuity", label: "Gratuity liability", runs: false, icon: "scale", desc: "The gratuity each employee has earned to a date." },
];
/** The report on screen, for its context card (UX-D-031). */
const ReportTab = createContext<(typeof TABS)[number] | null>(null);

const num = (v: string) => <span className="tabular-nums">{money(v)}</span>;

/** The export (D-08, Z-09b3b): the client and how to open a file, or null without payroll.reports.export. */
const Exporting = createContext<{ api: ApiClient; openUrl: (url: string) => void } | null>(null);

const DESCRIPTION =
  "Approved payroll by month, department and employee, and today's salary structure. With the export permission, every report is a CSV, Excel or PDF file only you can download, for 24 hours; reading or exporting one is recorded in the audit log.";

export function PayrollReports({
  api,
  canRuns,
  canSalary,
  today,
  canExport = false,
  openUrl = (url) => window.location.assign(url),
}: {
  api: ApiClient;
  canRuns: boolean;
  canSalary: boolean;
  today: string;
  /** payroll.reports.export: the API makes each table a private export file. */
  canExport?: boolean;
  openUrl?: (url: string) => void;
}) {
  const tabs = TABS.filter((t) => (t.runs ? canRuns : canSalary));
  const [tab, setTab] = useState<Tab | undefined>(tabs[0]?.id);
  // The context card's place for the report's figures (UX-D-031).
  const [figuresEl, setFiguresEl] = useState<HTMLElement | null>(null);
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  if (!tab)
    return (
      <div className="grid min-w-0 gap-4">
        <PageHeader title="Payroll reports" description={DESCRIPTION} />
        <EmptyState title="No payroll reports for you">Payroll reports need a payroll role.</EmptyState>
      </div>
    );

  function keyTabs(e: KeyboardEvent) {
    const i = tabs.findIndex((t) => t.id === tab);
    const next =
      e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : e.key === "ArrowLeft" ? tabs[(i + tabs.length - 1) % tabs.length] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs.at(-1) : undefined;
    if (next) {
      e.preventDefault();
      setTab(next.id);
      refs.current[next.id]?.focus();
    }
  }

  return (
    <Exporting.Provider value={canExport ? { api, openUrl } : null}>
    <ReportTab.Provider value={TABS.find((t) => t.id === tab)!}>
    <div className="grid min-w-0 gap-4">
      {/* UX-D-030 (PayrollReports.dc.html L2328): the report tabs along the header card's edge. */}
      <PageHeader
        title="Payroll reports"
        description={DESCRIPTION}
        // UX-D-032 (PayrollReports.dc.html L2348; D-81 (2)): the report on screen, emailed as a link.
        actions={<ScheduleEmailButton key={tab} api={api} report={tab} reportLabel={TABS.find((t) => t.id === tab)!.label} />}
        tabs={
          <div role="tablist" aria-label="Payroll reports" onKeyDown={keyTabs} className={tabStripClass}>
            {tabs.map((t) => (
              <button
                key={t.id}
                ref={(el) => {
                  refs.current[t.id] = el;
                }}
                type="button"
                role="tab"
                id={`report-tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`report-pane-${t.id}`}
                tabIndex={tab === t.id ? 0 : -1}
                onClick={() => setTab(t.id)}
                className={tabClass(tab === t.id)}
              >
                <TabIcon icon={t.icon} />
                {t.label}
              </button>
            ))}
          </div>
        }
      />
      <FiguresSlot.Provider value={{ el: figuresEl, set: setFiguresEl }}>
      <div role="tabpanel" id={`report-pane-${tab}`} aria-labelledby={`report-tab-${tab}`} className="grid min-w-0 gap-4">
        {tab === "register" && <RegisterReport api={api} />}
        {tab === "department" && <DepartmentReport api={api} />}
        {tab === "structure" && <StructureReport api={api} />}
        {tab === "declarations" && <DeclarationsReport api={api} today={today} />}
        {tab === "ytd" && <YearToDateReport api={api} today={today} />}
        {tab === "gratuity" && <GratuityReport api={api} today={today} />}
      </div>
      </FiguresSlot.Provider>
    </div>
    </ReportTab.Provider>
    </Exporting.Provider>
  );
}

// ---- Shared pieces ----

export type KpiTone = "primary" | "success" | "warning" | "error" | "info";

/** How the KPIs of one strip are drawn: plain figures, or the design's `.hk-stat` with a tone icon. */
const KpiLook = createContext<"plain" | "stat" | "card">("plain");

/** UX-D-031 (.rp-ctx .rp-stats, L860-865, L1091): the report's figures sit inside its context card,
 * under the filters. The card holds the place (`set`), and a report's `Kpis` draw into it (`el`). */
const FiguresSlot = createContext<{ el: HTMLElement | null; set: (el: HTMLElement | null) => void } | null>(null);

// The figures in the context card: two a row on phones, four on wider screens, ruled like .rp-stat.
const figuresGrid =
  "grid grid-cols-2 border-t border-ac-border md:grid-cols-4 max-md:[&>*:nth-child(odd)]:border-r max-md:[&>*:nth-child(-n+2)]:border-b md:[&>*:not(:last-child)]:border-r [&>*]:border-ac-border";
const figureTile = "grid min-h-[74px] min-w-0 content-start gap-px px-[18px] py-3";

/** While the report is read, the figures' place holds their shape, so nothing moves when they come. */
function FiguresPlaceholder() {
  return (
    <div aria-hidden="true" className={figuresGrid}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={figureTile}>
          <span className="mt-0.5 h-3 w-20 rounded bg-ac-surface-2" />
          <span className="mt-1.5 h-5 w-24 rounded bg-ac-surface-2" />
        </div>
      ))}
    </div>
  );
}

/**
 * A row of KPIs. `stats` draws the design's `.hk-stats` (Main.dc.html L652-660, kpi() L1976; UX-D-035):
 * each KPI with a 34px icon tile in its tone, a 12px label, a 19px/700 figure and a tone-coloured
 * line under it. `inHeader` leaves out the card, for the page header card's `stats` slot.
 */
export function Kpis({
  label,
  className,
  children,
  stats = false,
  inHeader = false,
}: {
  label: string;
  className?: string;
  children: ReactNode;
  stats?: boolean;
  inHeader?: boolean;
}) {
  if (stats)
    return (
      <KpiLook.Provider value="stat">
        <section
          aria-label={label}
          className={cn(
            "grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] overflow-hidden",
            inHeader ? "border-t border-ac-border" : cardClass,
            className,
          )}
        >
          {children}
        </section>
      </KpiLook.Provider>
    );
  return <PlainKpis label={label} className={className}>{children}</PlainKpis>;
}

function PlainKpis({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const slot = useContext(FiguresSlot);
  if (slot) {
    // In a report: drawn into its context card once the card is there.
    if (!slot.el) return null;
    return createPortal(
      <KpiLook.Provider value="card">
        <section aria-label={label} className={cn(figuresGrid, className)}>
          {children}
        </section>
      </KpiLook.Provider>,
      slot.el,
    );
  }
  return (
    <section aria-label={label} className={cn(cardClass, "grid grid-cols-2 divide-ac-border max-md:gap-y-4 md:grid-cols-4 md:divide-x", className)}>
      {children}
    </section>
  );
}

// The design's tone icons and tints (kpi() and KPI_IC): a trend for the primary tone, a check for
// success, a clock for warning, a triangle for error and a table for amounts (info).
const KPI_ICON: Record<KpiTone, LucideIcon> = { primary: ChartLine, success: CircleCheck, warning: Clock, error: CircleAlert, info: Table2 };
const KPI_TILE: Record<KpiTone, string> = {
  primary: "bg-ac-primary-soft text-ac-primary",
  success: "bg-ac-success-soft text-ac-success",
  warning: "bg-ac-warning-soft text-ac-warning",
  error: "bg-ac-error-soft text-ac-error",
  info: "bg-ac-info-soft text-ac-info",
};
const KPI_TEXT: Record<KpiTone, string> = {
  primary: "text-ac-primary",
  success: "text-ac-success",
  warning: "text-ac-warning",
  error: "text-ac-error",
  info: "text-ac-info",
};

export function Kpi({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: ReactNode;
  detail?: string;
  /** The design's KPI tone: colours the line under the figure, and in a `stats` strip picks the icon
   * tile. Without one, a stats KPI of an amount is info and any other primary, as the design's kpi(). */
  tone?: KpiTone;
}) {
  const look = useContext(KpiLook);
  if (look === "card")
    return (
      <div className={figureTile}>
        <p className="text-[12px] text-ac-muted">{label}</p>
        <p className="text-[18px] leading-[1.35] font-bold tracking-[-.01em] text-ac-fg tabular-nums">{value}</p>
        {detail && <p className={cn("text-[11.5px] break-words", tone ? KPI_TEXT[tone] : "text-ac-muted")}>{detail}</p>}
      </div>
    );
  if (look === "stat") {
    const t: KpiTone = tone ?? (typeof value === "string" && value.includes("₹") ? "info" : "primary");
    const Icon = KPI_ICON[t];
    return (
      <div className="-mt-px -ml-px flex min-w-0 items-start gap-3 border-t border-l border-ac-border px-5 py-3.5">
        <span aria-hidden="true" className={cn("grid size-[34px] shrink-0 place-items-center rounded-[10px]", KPI_TILE[t])}>
          <Icon className="size-[17px]" strokeWidth={1.9} />
        </span>
        <div className="grid min-w-0">
          <p className="text-[12px] text-ac-muted">{label}</p>
          <p className="text-[19px] leading-[1.3] font-bold tracking-[-.01em] text-ac-fg tabular-nums">{value}</p>
          {detail && <p className={cn("text-[11.5px]", tone ? KPI_TEXT[tone] : "text-ac-muted")}>{detail}</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="grid content-start gap-1 px-5 py-4">
      <p className="text-[12px] text-ac-muted">{label}</p>
      <p className="text-[22px] leading-tight font-bold text-ac-fg">{value}</p>
      {detail && <p className={cn("text-[12px]", tone ? KPI_TEXT[tone] : "text-ac-muted")}>{detail}</p>}
    </div>
  );
}

/** The report's filters and its export: the API makes the table it is asked for (`request`,
 * null until the report on screen is the one chosen) as a private export file. */
function Toolbar({
  children,
  request,
  loading = false,
}: {
  children?: ReactNode;
  request: Schemas["PayrollReportExportRequest"] | null;
  /** The report is being read: its figures' place is held. */
  loading?: boolean;
}) {
  const exporting = useContext(Exporting);
  const rep = useContext(ReportTab);
  const slot = useContext(FiguresSlot);
  const setSlot = slot?.set;
  const placeFigures = useCallback((el: HTMLDivElement | null) => setSlot?.(el), [setSlot]);
  return (
    // The report's context card (.rp-ctx L845-849, L1082-1091; UX-D-031): its icon, title and
    // description, the filters and the download, and under them the report's figures.
    <section aria-label={rep ? `${rep.label} options` : "Report options"} className="overflow-hidden rounded-[14px] border border-ac-border bg-ac-card shadow-(--ac-shadow)">
     <div className="flex flex-wrap items-center gap-3 px-[18px] py-3.5">
      {rep && (
        <>
          <span aria-hidden="true" className="grid size-[38px] shrink-0 place-items-center rounded-[11px] bg-ac-primary-soft text-ac-primary">
            <TabIcon icon={rep.icon} />
          </span>
          <div className="min-w-0 flex-[1_1_220px]">
            <h2 className="text-[15px] font-semibold text-ac-fg">{rep.label}</h2>
            <p className="mt-px text-[12.5px] text-ac-muted">{rep.desc}</p>
          </div>
        </>
      )}
      <div className="flex min-w-0 flex-wrap items-end gap-3">{children}</div>
      {/* UX-D-031 (D-79): CSV, Excel and PDF, as the design's export bar; CSV sends no format. */}
      {exporting && (
        <ExportFormats
          api={exporting.api}
          start={(format) => exportPayrollReport(exporting.api, format === "csv" ? request! : { ...request!, format })}
          openUrl={exporting.openUrl}
          disabled={!request}
          rows="lines"
          forbidden="You need the payroll reports export permission to export. Ask an administrator."
        />
      )}
     </div>
      {slot && (
        <div ref={placeFigures} className="empty:hidden">
          {loading && <FiguresPlaceholder />}
        </div>
      )}
    </section>
  );
}

/** How many months the segment draws (PayrollReports.dc.html L2320: four). */
const SEGMENT_MONTHS = 4;

/** The month as the design's segment (.rp-seg L850-852, L1086; UX-D-031): the latest approved
 * months as radios, the newest last. The design draws four; a company with more keeps the earlier
 * ones in a select beside the segment, so no approved month is out of reach. `options` come
 * newest first. */
function MonthSegment({ value, options, onChange }: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const recent = options.slice(0, SEGMENT_MONTHS).reverse();
  const earlier = options.slice(SEGMENT_MONTHS);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <RadioGroup aria-label="Month" className="inline-flex max-w-full flex-wrap gap-0.5 rounded-[10px] border border-ac-border bg-ac-surface-2 p-[3px]">
        {recent.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={cn(
                "h-7 rounded-[7px] px-[11px] text-[12.5px] whitespace-nowrap outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 max-md:h-11",
                on ? "bg-ac-card font-semibold text-ac-fg shadow-(--ac-shadow)" : "text-ac-fg-2 hover:text-ac-fg",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </RadioGroup>
      {earlier.length > 0 && (
        <select
          aria-label="Earlier months"
          value={earlier.some((o) => o.value === value) ? value : ""}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          className={cn(inputClass, "h-[34px] w-auto max-w-full py-0 text-[12.5px] max-md:h-11")}
        >
          <option value="">Earlier</option>
          {earlier.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/** A loaded report counts only for the selection it was asked for: until the new month's or
 * person's answer arrives, the old one is neither shown nor exported (Codex review). */
function forSelection<T>(state: Loaded<T>, isFor: (d: T) => boolean): Loaded<T> {
  return state.kind === "ok" && !isFor(state.data) ? { kind: "loading" } : state;
}

/** Loading, failure and retry around a loaded report. */
function Report<T>({ state, retry, label, children }: { state: Loaded<T>; retry: () => void; label: string; children: (d: T) => ReactNode }) {
  if (state.kind === "loading") return <LoadingRows label={`Loading ${label}`} />;
  if (state.kind !== "ok") return <ErrorState message={`Couldn't load the report. ${failMessage(state)}`} onRetry={retry} />;
  return <>{children(state.data)}</>;
}

/** A thin bar for a share of the whole; the figure is written beside it. */
function ShareBar({ percent }: { percent: number }) {
  return (
    <span aria-hidden="true" className="block h-1.5 w-24 overflow-hidden rounded-full bg-ac-surface-2">
      <span className="block h-full rounded-full bg-ac-primary transition-[width] duration-(--duration-slow) ease-(--ease-out) motion-reduce:transition-none" style={{ width: `${Math.min(100, percent)}%` }} />
    </span>
  );
}

const approved = (runs: readonly PayrollRun[]) =>
  runs.filter((r) => r.status === "approved" || r.status === "disbursed").sort((a, b) => b.period.localeCompare(a.period));

function useApprovedRuns(api: ApiClient) {
  return useLoad(async () => {
    const r = await listRuns(api);
    return r.kind === "ok" ? { ...r, data: approved(r.data) } : r;
  }, [api]);
}

function NoApproved() {
  return <EmptyState title="No approved payroll yet">Reports cover runs once they are approved.</EmptyState>;
}

// ---- Salary register ----

function RegisterReport({ api }: { api: ApiClient }) {
  const [runs, retryRuns] = useApprovedRuns(api);
  return (
    <Report state={runs} retry={retryRuns} label="approved runs">
      {(list) => (list.length === 0 ? <NoApproved /> : <RegisterOf api={api} runs={list} />)}
    </Report>
  );
}

function RegisterOf({ api, runs }: { api: ApiClient; runs: PayrollRun[] }) {
  const [runId, setRunId] = useState(runs[0]!.id);
  const [loaded, retry] = useLoad(() => runRegister(api, runId), [api, runId]);
  const state = forSelection(loaded, (d) => d.run.id === runId);
  return (
    <>
      <Toolbar request={state.kind === "ok" ? { report: "register", runId } : null} loading={state.kind === "loading"}>
        <MonthSegment value={runId} onChange={setRunId} options={runs.map((r) => ({ value: r.id, label: r.label ? `${r.label} · ${shortMonth(r.period)}` : shortMonth(r.period) }))} />
      </Toolbar>
      <Report state={state} retry={retry} label="the salary register">
        {(reg) => (
          <>
            <Kpis label="Register figures">
              <Kpi label="Employees" value={reg.run.totals.employees} detail={runName(reg.run)} />
              <Kpi label="Gross pay" value={num(reg.run.totals.gross)} />
              <Kpi label="Total deductions" value={num(reg.run.totals.deductions)} />
              <Kpi label="Net pay" value={num(reg.run.totals.net)} detail={`Employer contributions ${money(reg.run.totals.employerContributions)}`} />
            </Kpis>
            <section className={cn(cardClass, "overflow-hidden")} aria-label="Salary register">
              <ScrollRegion label="Salary register table">
                <table className="w-full min-w-[720px] border-collapse text-[13px]">
                  <thead className="border-b border-ac-border bg-ac-surface-2">
                    <tr>
                      <th scope="col" className={thClass}>Employee</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Paid days</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Gross</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Deductions</th>
                      <th scope="col" className={cn(thClass, "text-right")}>Net</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reg.lines.map((l) => (
                      <tr key={l.id} className="border-b border-ac-border last:border-0">
                        <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                          <span className="block font-semibold text-ac-fg">{l.employee.name}</span>
                          <span className="text-[12px] text-ac-muted">{l.employee.code}</span>
                        </th>
                        <td className={cn(tdClass, "text-right tabular-nums")}>{l.paidDays}</td>
                        <td className={cn(tdClass, "text-right")}>{num(l.gross)}</td>
                        <td className={cn(tdClass, "text-right")}>{num(l.deductions)}</td>
                        <td className={cn(tdClass, "text-right font-semibold")}>{num(l.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollRegion>
            </section>
          </>
        )}
      </Report>
    </>
  );
}

// ---- Cost by department ----

function DepartmentReport({ api }: { api: ApiClient }) {
  const [runs, retryRuns] = useApprovedRuns(api);
  return (
    <Report state={runs} retry={retryRuns} label="approved runs">
      {(list) => (list.length === 0 ? <NoApproved /> : <DepartmentOf api={api} periods={[...new Set(list.map((r) => r.period))]} />)}
    </Report>
  );
}

function DepartmentOf({ api, periods }: { api: ApiClient; periods: string[] }) {
  const [period, setPeriod] = useState(periods[0]!);
  const [loaded, retry] = useLoad(() => departmentCost(api, period), [api, period]);
  const state = forSelection(loaded, (d) => d.period === period);
  return (
    <>
      <Toolbar request={state.kind === "ok" ? { report: "department_cost", period } : null} loading={state.kind === "loading"}>
        <MonthSegment value={period} onChange={setPeriod} options={periods.map((p) => ({ value: p, label: shortMonth(p) }))} />
      </Toolbar>
      <Report state={state} retry={retry} label="cost by department">
        {(r) => <DepartmentTable report={r} />}
      </Report>
    </>
  );
}

function DepartmentTable({ report: r }: { report: Schemas["DepartmentCostReport"] }) {
  const top = r.departments[0];
  return (
    <>
      <Kpis label="Department cost figures">
        <Kpi label="Monthly cost to company" value={num(r.totals.cost)} detail={`${r.runs} approved ${r.runs === 1 ? "run" : "runs"}`} />
        <Kpi label="Gross pay" value={num(r.totals.gross)} />
        <Kpi label="Employer contributions" value={num(sum([r.totals.employerPf, r.totals.employerOther]))} detail="PF, ESI and LWF" />
        <Kpi label="Biggest department" value={top ? departmentName(top) : "—"} detail={top ? `${costShare(top.cost, r.totals.cost)}% of payroll cost` : undefined} />
      </Kpis>
      {r.departments.length === 0 ? (
        <EmptyState title="No pay in this month">The month's runs have no paid lines.</EmptyState>
      ) : (
        <section className={cn(cardClass, "overflow-hidden")} aria-label="Cost by department">
          <ScrollRegion label="Cost by department table">
            <table className="w-full min-w-[760px] border-collapse text-[13px]">
              <thead className="border-b border-ac-border bg-ac-surface-2">
                <tr>
                  <th scope="col" className={thClass}>Department</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Headcount</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Gross</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Employer PF</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Other employer</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Cost</th>
                  <th scope="col" className={thClass}>Share</th>
                </tr>
              </thead>
              <tbody>
                {r.departments.map((d) => {
                  const share = costShare(d.cost, r.totals.cost);
                  return (
                    <tr key={d.department?.id ?? "none"} className="border-b border-ac-border">
                      <th scope="row" className={cn(tdClass, "text-left font-semibold text-ac-fg")}>{departmentName(d)}</th>
                      <td className={cn(tdClass, "text-right tabular-nums")}>{d.headcount}</td>
                      <td className={cn(tdClass, "text-right")}>{num(d.gross)}</td>
                      <td className={cn(tdClass, "text-right")}>{num(d.employerPf)}</td>
                      <td className={cn(tdClass, "text-right")}>{num(d.employerOther)}</td>
                      <td className={cn(tdClass, "text-right font-semibold")}>{num(d.cost)}</td>
                      <td className={tdClass}>
                        <span className="flex items-center gap-2">
                          <ShareBar percent={share} />
                          <span className="text-[12px] text-ac-muted tabular-nums">{share}%</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-ac-surface-2 font-semibold">
                <tr>
                  <th scope="row" className={cn(tdClass, "text-left")}>Total</th>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{r.totals.headcount}</td>
                  <td className={cn(tdClass, "text-right")}>{num(r.totals.gross)}</td>
                  <td className={cn(tdClass, "text-right")}>{num(r.totals.employerPf)}</td>
                  <td className={cn(tdClass, "text-right")}>{num(r.totals.employerOther)}</td>
                  <td className={cn(tdClass, "text-right")}>{num(r.totals.cost)}</td>
                  <td className={tdClass} />
                </tr>
              </tfoot>
            </table>
          </ScrollRegion>
        </section>
      )}
    </>
  );
}

// ---- Salary structure ----

function StructureReport({ api }: { api: ApiClient }) {
  const [state, retry] = useLoad(() => salaryStructureReport(api), [api]);
  return (
    <>
      <Toolbar request={state.kind === "ok" ? { report: "salary_structure" } : null} loading={state.kind === "loading"} />
      <Report state={state} retry={retry} label="the salary structure">
        {(r) =>
          r.rows.length === 0 ? (
            <EmptyState title="No salaries recorded">Salaries appear here once they are set in Salary structures.</EmptyState>
          ) : (
            <>
              <Kpis label="Salary structure figures">
                <Kpi label="Employees with a salary" value={r.rows.length} detail={`As of ${r.asOf}`} />
                <Kpi label="Annual CTC, all" value={num(sum(r.rows.map((x) => x.annualCtc)))} />
                <Kpi label="Average annual CTC" value={num(average(r.rows.map((x) => x.annualCtc)))} />
                <Kpi label="Monthly gross, all" value={num(sum(r.rows.map((x) => x.gross)))} />
              </Kpis>
              <section className={cn(cardClass, "overflow-hidden")} aria-label="Salary structure">
                <ScrollRegion label="Salary structure table">
                  <table className="w-full min-w-[840px] border-collapse text-[13px]">
                    <thead className="border-b border-ac-border bg-ac-surface-2">
                      <tr>
                        <th scope="col" className={thClass}>Employee</th>
                        <th scope="col" className={thClass}>Department</th>
                        <th scope="col" className={thClass}>From</th>
                        <th scope="col" className={cn(thClass, "text-right")}>Annual CTC</th>
                        <th scope="col" className={thClass}>Components a month</th>
                        <th scope="col" className={cn(thClass, "text-right")}>Monthly gross</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.rows.map((x) => (
                        <tr key={x.employee.id} className="border-b border-ac-border last:border-0 align-top">
                          <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                            <span className="block font-semibold text-ac-fg">{x.employee.name}</span>
                            <span className="text-[12px] text-ac-muted">{x.employee.code}</span>
                          </th>
                          <td className={tdClass}>
                            {x.department ?? <span className="text-ac-muted">None</span>}
                            {x.branch && <span className="block text-[12px] text-ac-muted">{x.branch}</span>}
                          </td>
                          <td className={cn(tdClass, "tabular-nums")}>{x.effectiveFrom}</td>
                          <td className={cn(tdClass, "text-right")}>{num(x.annualCtc)}</td>
                          <td className={tdClass}>
                            <ul className="grid gap-0.5 text-[12px]">
                              {x.items.map((i) => (
                                <li key={`${i.kind}-${i.code}-${i.name}`} className="flex justify-between gap-4">
                                  <span className={i.kind === "deduction" ? "text-ac-muted" : undefined}>{i.name}</span>
                                  <span className="tabular-nums">{i.kind === "deduction" ? `−${money(i.value)}` : money(i.value)}</span>
                                </li>
                              ))}
                            </ul>
                          </td>
                          <td className={cn(tdClass, "text-right font-semibold")}>{num(x.gross)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollRegion>
              </section>
            </>
          )
        }
      </Report>
    </>
  );
}

const sum = (vs: string[]) => rupees(vs.reduce((a, v) => a + paise(v), 0n));
const average = (vs: string[]) => (vs.length ? rupees((vs.reduce((a, v) => a + paise(v), 0n) + BigInt(vs.length) / 2n) / BigInt(vs.length)) : "0.00");

// ---- Year to date ----

function YearToDateReport({ api, today }: { api: ApiClient; today: string }) {
  const current = taxYearOf(today.slice(0, 7));
  const [year, setYear] = useState(current);
  const [people, retryPeople] = useLoad(() => yearToDatePeople(api, year), [api, year]);
  const yearField = (
    <SelectField
      label="Tax year"
      value={String(year)}
      onChange={(e) => setYear(Number(e.target.value))}
      options={[current, current - 1, current - 2].map((y) => ({ value: String(y), label: taxYearName(y) }))}
    />
  );
  return (
    <Report state={people} retry={retryPeople} label="employees">
      {(list) =>
        list.length === 0 ? (
          <>
            <div className="flex flex-wrap items-end gap-3">{yearField}</div>
            <EmptyState title="No approved pay in this tax year">Year-to-date figures appear once a run of the year is approved.</EmptyState>
          </>
        ) : (
          <YearToDateOf key={year} api={api} year={year} people={list} yearField={yearField} />
        )
      }
    </Report>
  );
}

function YearToDateOf({ api, year, people, yearField }: { api: ApiClient; year: number; people: Schemas["RunPeople"][]; yearField: ReactNode }) {
  const [employeeId, setEmployeeId] = useState(people[0]!.id);
  const [loaded, retry] = useLoad(() => yearToDate(api, employeeId, year), [api, employeeId, year]);
  const state = forSelection(loaded, (d) => d.employee.id === employeeId && d.taxYear === year);
  const caption = useId();
  return (
    <>
      <Toolbar request={state.kind === "ok" ? { report: "year_to_date", employeeId, taxYear: year } : null} loading={state.kind === "loading"}>
        {yearField}
        <SelectField
          label="Employee"
          value={employeeId}
          onChange={(e) => setEmployeeId(e.target.value)}
          options={people.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
        />
      </Toolbar>
      <Report state={state} retry={retry} label="the year to date">
        {(r) => {
          const rows = yearToDateRows(r);
          return (
            <>
              <Kpis label="Year-to-date figures">
                <Kpi label="Gross so far" value={num(yearTotal(r, (m) => m.gross))} detail={`${r.months.length} ${r.months.length === 1 ? "month" : "months"} paid`} />
                <Kpi label="Deductions so far" value={num(yearTotal(r, (m) => m.deductions))} />
                <Kpi label="Net so far" value={num(yearTotal(r, (m) => m.net))} />
                <Kpi label="Income tax so far" value={num(yearTotal(r, (m) => m.tds))} detail="TDS deducted" />
              </Kpis>
              <section className={cn(cardClass, "overflow-hidden")} aria-labelledby={caption}>
                <ScrollRegion label="Year to date table">
                  <table className="w-full min-w-[640px] border-collapse text-[13px]">
                    <caption id={caption} className="px-4 py-3 text-left text-[13px] font-semibold text-ac-fg">
                      Year to date: {r.employee.name}, {taxYearName(year)}
                    </caption>
                    <thead className="border-y border-ac-border bg-ac-surface-2">
                      <tr>
                        <th scope="col" className={thClass}>Component</th>
                        {r.months.map((m) => (
                          <th key={m.period} scope="col" className={cn(thClass, "text-right")}>{shortMonth(m.period)}</th>
                        ))}
                        <th scope="col" className={cn(thClass, "text-right")}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((x) => (
                        <tr key={`${x.kind}-${x.code}`} className="border-b border-ac-border">
                          <th scope="row" className={cn(tdClass, "text-left font-normal", x.kind === "deduction" && "text-ac-muted")}>{x.name}</th>
                          {x.values.map((v, i) => (
                            <td key={r.months[i]!.period} className={cn(tdClass, "text-right")}>{num(v)}</td>
                          ))}
                          <td className={cn(tdClass, "text-right font-semibold")}>{num(x.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-ac-surface-2 font-semibold">
                      {(
                        [
                          ["Net pay", (m) => m.net],
                          ["Income tax (TDS)", (m) => m.tds],
                        ] as const satisfies readonly (readonly [string, (m: Schemas["YearToDateMonth"]) => string])[]
                      ).map(([name, pick]) => (
                        <tr key={name}>
                          <th scope="row" className={cn(tdClass, "text-left")}>{name}</th>
                          {r.months.map((m) => (
                            <td key={m.period} className={cn(tdClass, "text-right")}>{num(pick(m))}</td>
                          ))}
                          <td className={cn(tdClass, "text-right")}>{num(yearTotal(r, pick))}</td>
                        </tr>
                      ))}
                    </tfoot>
                  </table>
                </ScrollRegion>
              </section>
            </>
          );
        }}
      </Report>
    </>
  );
}

// ---- Tax declarations (IMP-107) ----

/** The old-regime declarations payroll runs use (each employee's latest submission). */
function DeclarationsReport({ api, today }: { api: ApiClient; today: string }) {
  const current = taxYearOf(today.slice(0, 7));
  const [year, setYear] = useState(current);
  const [loaded, retry] = useLoad(() => taxDeclarationsReport(api, year), [api, year]);
  const state = forSelection(loaded, (d) => d.taxYear === year);
  const yearLong = `${year}–${String((year + 1) % 100).padStart(2, "0")}`;
  return (
    <>
      <Toolbar request={state.kind === "ok" ? { report: "tax_declarations", taxYear: year } : null} loading={state.kind === "loading"}>
        <SelectField
          label="Tax year"
          value={String(year)}
          onChange={(e) => setYear(Number(e.target.value))}
          options={[current, current - 1].map((y) => ({ value: String(y), label: taxYearName(y) }))}
        />
      </Toolbar>
      <Report state={state} retry={retry} label="the tax declarations">
        {(r) => (
          <>
            <p className="text-[13px] text-ac-muted">
              Declared amounts for Tax Year {yearLong}, old-regime employees: each one&apos;s latest submission, as payroll runs use it. The 80C limit is a
              provisional default.
            </p>
            <Kpis label="Tax declaration figures">
              <Kpi label="Old-regime employees" value={r.counts.oldRegime} detail={`${r.counts.newRegime} chose the new regime`} />
              <Kpi label="Deductions declared" value={num(r.totals.declared)} detail="80C, Chapter VI-A and home loan" />
              <Kpi label="Average 80C" value={num(r.totals.average80C)} detail={`Limit ${money(r.cap80C)}`} />
              {/* PAY-010: the design's "Proofs verified", the share of the year's proofs payroll verified. */}
              <Kpi
                label="Proofs verified"
                value={r.counts.proofs > 0 ? `${Math.round((r.counts.proofsVerified / r.counts.proofs) * 100)}%` : "—"}
                detail={r.counts.proofs > 0 ? `${r.counts.proofsVerified} of ${r.counts.proofs} proofs` : "No proofs submitted yet"}
              />
            </Kpis>
            {r.rows.length === 0 ? (
              <EmptyState title="No old-regime declarations submitted">Rows appear when employees on the old regime submit their declaration.</EmptyState>
            ) : (
              <section className={cn(cardClass, "overflow-hidden")} aria-label="Tax declarations">
                <ScrollRegion label="Tax declarations table">
                  <table className="w-full min-w-[1240px] border-collapse text-[13px]">
                    <thead className="border-b border-ac-border bg-ac-surface-2">
                      <tr>
                        <th scope="col" className={thClass}>Employee</th>
                        {["80C declared", "Rent paid (HRA)", "80D self and family", "80D parents", "80DD", "80DDB", "80E", "80G", "NPS 80CCD(1B)", "Home loan interest", "Deductions"].map((h) => (
                          <th key={h} scope="col" className={cn(thClass, "text-right")}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {r.rows.map((x) => (
                        <tr key={x.employee.id} className="border-b border-ac-border">
                          <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                            <span className="block font-semibold text-ac-fg">{x.employee.name}</span>
                            <span className="text-[12px] text-ac-muted">{x.employee.code}</span>
                          </th>
                          {[x.section80C, x.rentYearly, x.d80dSelf, x.d80dParents, x.d80dd, x.d80ddb, x.d80e, x.d80g, x.nps, x.homeLoanInterest].map((v, i) => (
                            <td key={i} className={cn(tdClass, "text-right")}>
                              {paise(v) === 0n ? <span className="text-ac-muted">–</span> : num(v)}
                            </td>
                          ))}
                          <td className={cn(tdClass, "text-right font-semibold")}>{num(x.declared)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollRegion>
              </section>
            )}
          </>
        )}
      </Report>
    </>
  );
}

// ---- Gratuity liability (IMP-103) ----

function GratuityReport({ api, today }: { api: ApiClient; today: string }) {
  // The field is controlled; until someone picks a day it follows the company's today (Codex review).
  const [draft, setDraft] = useState(today);
  const [asOf, setAsOf] = useState(today);
  const [shownToday, setShownToday] = useState(today);
  if (today !== shownToday) {
    setShownToday(today);
    if (asOf === shownToday && draft === shownToday) {
      setDraft(today);
      setAsOf(today);
    }
  }
  const [loaded, retry] = useLoad(() => gratuityLiability(api, asOf), [api, asOf]);
  const state = forSelection(loaded, (d) => d.asOf === asOf);
  return (
    <>
      <Toolbar request={state.kind === "ok" ? { report: "gratuity", asOf } : null} loading={state.kind === "loading"}>
        <TextField
          label="As of"
          type="date"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setAsOf(e.target.value);
          }}
        />
      </Toolbar>
      <Report state={state} retry={retry} label="the gratuity liability">
        {(r) => (
          <>
            <p className="text-[13px] text-ac-muted">
              Provisional default, not an actuarial valuation: last monthly wages × 15 ÷ 26 × years counted (a part year over six months counts as a
              year), up to {money(r.rule.ceiling)}; payable on resignation after {r.rule.minYears} years, or {r.rule.fixedTermMinYears}{" "}
              {r.rule.fixedTermMinYears === 1 ? "year" : "years"} on a fixed term, pro rata. Basis: {plainSource(r.rule.source)} ({r.rule.tag} source, from{" "}
              {r.rule.effectiveFrom}).
            </p>
            {!r.covered && (
              <p role="note" aria-label="Not covered by Chapter V" className="rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-3 py-2 text-[13px] text-ac-fg">
                The company is not covered by Chapter V of the Code on Social Security, so these figures are contractual or voluntary only. Payroll
                settings record why.
              </p>
            )}
            <Kpis label="Gratuity figures">
              <Kpi label="Accrued liability" value={num(r.totals.accrued)} detail={`${r.totals.employees} ${r.totals.employees === 1 ? "person" : "people"}`} />
              <Kpi label="Payable on resignation" value={num(r.totals.payable)} detail={`As of ${r.asOf}`} />
              <Kpi label={`Past ${r.rule.minYears} years`} value={r.totals.eligible} />
              <Kpi label="Ceiling in use" value={num(r.rule.ceiling)} detail="Per person" />
            </Kpis>
            {r.rows.length === 0 ? (
              <EmptyState title="Nobody to report">No one employed on that day has a salary in force.</EmptyState>
            ) : (
              <section className={cn(cardClass, "overflow-hidden")} aria-label="Gratuity liability">
                <ScrollRegion label="Gratuity liability table">
                  <table className="w-full min-w-[860px] border-collapse text-[13px]">
                    <thead className="border-b border-ac-border bg-ac-surface-2">
                      <tr>
                        <th scope="col" className={thClass}>Employee</th>
                        <th scope="col" className={thClass}>Joined</th>
                        <th scope="col" className={thClass}>Service</th>
                        <th scope="col" className={thClass}>Type</th>
                        <th scope="col" className={cn(thClass, "text-right")}>Monthly wages</th>
                        <th scope="col" className={cn(thClass, "text-right")}>Years counted</th>
                        <th scope="col" className={cn(thClass, "text-right")}>Accrued</th>
                        <th scope="col" className={cn(thClass, "text-right")}>On resignation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.rows.map((x) => (
                        <tr key={x.employee.id} className="border-b border-ac-border">
                          <th scope="row" className={cn(tdClass, "text-left font-normal")}>
                            <span className="block font-semibold text-ac-fg">{x.employee.name}</span>
                            <span className="text-[12px] text-ac-muted">{x.employee.code}</span>
                          </th>
                          <td className={cn(tdClass, "tabular-nums")}>{x.joiningDate}</td>
                          <td className={cn(tdClass, "tabular-nums")}>{service(x.serviceYears, x.serviceMonths)}</td>
                          <td className={tdClass}>{x.employmentType === "fixed_term" ? "Fixed-term" : x.employmentType === "intern" ? "Intern" : "Permanent"}</td>
                          <td className={cn(tdClass, "text-right")}>{num(x.wages)}</td>
                          <td className={cn(tdClass, "text-right tabular-nums")}>{x.yearsCounted}</td>
                          <td className={cn(tdClass, "text-right")}>{num(x.accrued)}</td>
                          <td className={cn(tdClass, "text-right font-semibold")}>
                            {x.serviceYears < (x.employmentType === "fixed_term" ? r.rule.fixedTermMinYears : r.rule.minYears) ? (
                              <span className="font-normal text-ac-muted">
                                Under {x.employmentType === "fixed_term" ? r.rule.fixedTermMinYears : r.rule.minYears} {x.employmentType === "fixed_term" && r.rule.fixedTermMinYears === 1 ? "year" : "years"}
                              </span>
                            ) : (
                              num(x.payable)
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-ac-surface-2 font-semibold">
                      <tr>
                        <th scope="row" className={cn(tdClass, "text-left")} colSpan={6}>Total</th>
                        <td className={cn(tdClass, "text-right")}>{num(r.totals.accrued)}</td>
                        <td className={cn(tdClass, "text-right")}>{num(r.totals.payable)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </ScrollRegion>
              </section>
            )}
          </>
        )}
      </Report>
    </>
  );
}
