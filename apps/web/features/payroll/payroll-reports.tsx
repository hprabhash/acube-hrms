"use client";
// Payroll reports (PAY-010, IMP-102; PayrollReports.dc.html): the salary register of any
// approved month, cost by department, the current salary structure and one employee's year
// to date, each with its key figures, a table and a CSV file. Run readers see the first,
// second and fourth; salary readers see the structure. The API checks both again, and audits
// every read. The design's charts are drawn as share bars; its labour-code KPI and its tax
// declarations tab wait (IMP-102 spec). Gratuity liability (IMP-103) and tax declarations
// (IMP-107) are for salary readers.
import { createContext, useContext, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { cardClass, EmptyState, ErrorState, LoadingRows, SelectField, TextField } from "@/components/app/kit";
import { useLoad, type Loaded } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ExportFileButton } from "@/features/files/export-button";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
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

type Tab = "register" | "department" | "structure" | "declarations" | "ytd" | "gratuity";
const TABS: { id: Tab; label: string; runs: boolean }[] = [
  { id: "register", label: "Salary register", runs: true },
  { id: "department", label: "Cost by department", runs: true },
  { id: "structure", label: "Salary structure", runs: false },
  { id: "declarations", label: "Tax declarations", runs: false },
  { id: "ytd", label: "Year to date", runs: true },
  { id: "gratuity", label: "Gratuity liability", runs: false },
];

const num = (v: string) => <span className="tabular-nums">{money(v)}</span>;

/** The export (D-08, Z-09b3b): the client and how to open a file, or null without payroll.reports.export. */
const Exporting = createContext<{ api: ApiClient; openUrl: (url: string) => void } | null>(null);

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
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  if (!tab) return <EmptyState title="No payroll reports for you">Payroll reports need a payroll role.</EmptyState>;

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
    <div className="grid min-w-0 gap-4">
      <div role="tablist" aria-label="Payroll reports" onKeyDown={keyTabs} className="flex gap-1 overflow-x-auto border-b border-ac-border">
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
            className={cn(
              "-mb-px shrink-0 border-b-2 px-3 py-2.5 text-[13px] font-medium whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              tab === t.id ? "border-ac-primary text-ac-fg" : "border-transparent text-ac-muted hover:text-ac-fg",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`report-pane-${tab}`} aria-labelledby={`report-tab-${tab}`} className="grid min-w-0 gap-4">
        {tab === "register" && <RegisterReport api={api} />}
        {tab === "department" && <DepartmentReport api={api} />}
        {tab === "structure" && <StructureReport api={api} />}
        {tab === "declarations" && <DeclarationsReport api={api} today={today} />}
        {tab === "ytd" && <YearToDateReport api={api} today={today} />}
        {tab === "gratuity" && <GratuityReport api={api} today={today} />}
      </div>
    </div>
    </Exporting.Provider>
  );
}

// ---- Shared pieces ----

export function Kpis({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <section aria-label={label} className={cn(cardClass, "grid grid-cols-2 divide-ac-border max-md:gap-y-4 md:grid-cols-4 md:divide-x", className)}>
      {children}
    </section>
  );
}

export function Kpi({ label, value, detail, tone }: { label: string; value: ReactNode; detail?: string; /** The detail's colour, as a design's KPI tone draws it. */ tone?: "success" }) {
  return (
    <div className="grid content-start gap-1 px-5 py-4">
      <p className="text-[12px] text-ac-muted">{label}</p>
      <p className="text-[22px] leading-tight font-semibold text-ac-fg">{value}</p>
      {detail && <p className={cn("text-[12px]", tone === "success" ? "text-ac-success" : "text-ac-muted")}>{detail}</p>}
    </div>
  );
}

/** The report's filters and its export: the API makes the table it is asked for (`request`,
 * null until the report on screen is the one chosen) as a private export file. */
function Toolbar({ children, request }: { children?: ReactNode; request: Schemas["PayrollReportExportRequest"] | null }) {
  const exporting = useContext(Exporting);
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-end gap-3">{children}</div>
      {exporting && (
        <ExportFileButton
          api={exporting.api}
          start={() => exportPayrollReport(exporting.api, request!)}
          openUrl={exporting.openUrl}
          disabled={!request}
          rows="lines"
          forbidden="You need the payroll reports export permission to export. Ask an administrator."
        />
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
      <span className="block h-full rounded-full bg-ac-primary" style={{ width: `${Math.min(100, percent)}%` }} />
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
      <Toolbar request={state.kind === "ok" ? { report: "register", runId } : null}>
        <SelectField label="Month" value={runId} onChange={(e) => setRunId(e.target.value)} options={runs.map((r) => ({ value: r.id, label: runName(r) }))} />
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
      <Toolbar request={state.kind === "ok" ? { report: "department_cost", period } : null}>
        <SelectField label="Month" value={period} onChange={(e) => setPeriod(e.target.value)} options={periods.map((p) => ({ value: p, label: shortMonth(p) }))} />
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
      <Toolbar request={state.kind === "ok" ? { report: "salary_structure" } : null} />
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
      <Toolbar request={state.kind === "ok" ? { report: "year_to_date", employeeId, taxYear: year } : null}>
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
      <Toolbar request={state.kind === "ok" ? { report: "tax_declarations", taxYear: year } : null}>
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
      <Toolbar request={state.kind === "ok" ? { report: "gratuity", asOf } : null}>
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
              {r.rule.fixedTermMinYears === 1 ? "year" : "years"} on a fixed term, pro rata. Basis: {r.rule.source} ({r.rule.tag} source, from{" "}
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
