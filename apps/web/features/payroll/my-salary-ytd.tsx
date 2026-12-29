"use client";
// My payroll's Salary and YTD tabs (UX-D-014; Payslips.dc.html L1329-1372; KL-101).
//  - Salary: the salary structure in force (each component a month and a year, gross pay), the
//    deductions and take-home exactly as on the latest regular payslip (payroll's own figures; none
//    are recomputed here), where the monthly CTC goes, the voluntary PF card (UX-D-021, vpf.tsx) and
//    the revision history.
//  - YTD: a tax year's paid payslips by month (my-ytd-logic.ts): the totals, net pay month by month,
//    the summary table and its CSV. Months not paid yet stay empty: no projection.
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { buttonClass, cardClass, EmptyState, ErrorState, LoadingRows, SelectField } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { saveFile } from "@/lib/save-file";
import { formatDate, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { myPayslip, myPayslips, mySalary } from "./payroll-client";
import { changePercent, money, paise, rupees, shortMonth, taxYearOf } from "./payroll-logic";
import { ytdCsv, ytdMonths, ytdRowLabels, ytdTotals } from "./my-ytd-logic";
import { VpfCard } from "./vpf";

const panel = cn(cardClass, "flex min-w-0 flex-col gap-3.5 px-5 py-[18px]");
const panelHead = "flex-1 text-[15px] leading-[22px] font-semibold text-ac-fg";
const yearly = (monthly: string) => rupees(paise(monthly) * 12n);
const yearName = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;

// ---- Salary ----

export function MySalaryTab({ api, today, vpf = true }: { api: ApiClient; today: string; /** UX-D-021: not for a former employee. */ vpf?: boolean }) {
  const [salaries, reload] = useLoad(() => mySalary(api), [api]);
  const [slips] = useLoad(() => myPayslips(api), [api]);
  const latest = useMemo(() => {
    if (slips.kind !== "ok") return undefined;
    return [...slips.data].filter((s) => s.kind === "regular").sort((a, b) => b.period.localeCompare(a.period))[0];
  }, [slips]);
  const [slip] = useLoad(() => (latest ? myPayslip(api, latest.lineId) : Promise.resolve({ kind: "ok" as const, data: null })), [api, latest?.lineId]);

  if (salaries.kind === "loading") return <LoadingRows rows={5} label="Loading your salary" />;
  if (salaries.kind !== "ok") return <ErrorState message={failMessage(salaries)} onRetry={reload} />;
  const current = salaries.data.find((s) => s.effectiveFrom <= today) ?? salaries.data.at(-1);
  if (!current) return <EmptyState title="No salary recorded yet">Payroll adds your salary when you join or when it is revised.</EmptyState>;
  const detail = slip.kind === "ok" ? slip.data : null;
  const deductions = detail?.items.filter((i) => i.kind === "deduction") ?? [];

  return (
    <div className="grid min-w-0 items-start gap-5 min-[1100px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <section aria-labelledby="sal-h" className={cn(cardClass, "min-w-0 overflow-hidden")}>
        <div className="border-b border-ac-border px-5 py-4">
          <h2 id="sal-h" className={panelHead}>
            Salary structure
          </h2>
          <p className="mt-0.5 text-[12px] text-ac-muted">{`Latest revision effective ${formatDate(current.effectiveFrom)} · ${current.reason}`}</p>
        </div>
        <ScrollRegion label="Salary structure, scrollable">
          <table aria-label="Salary structure" className="w-full text-[13px]">
            <thead>
              <tr>
                <th scope="col" className={thClass}>Component</th>
                <th scope="col" className={cn(thClass, "text-right")}>Monthly</th>
                <th scope="col" className={cn(thClass, "text-right")}>Annual</th>
              </tr>
            </thead>
            <tbody>
              <SectionRow>Earnings</SectionRow>
              {current.lines.map((l) => (
                <Row key={l.componentId} label={l.name} monthly={l.monthly} annual={yearly(l.monthly)} />
              ))}
              <Row label="Gross pay" monthly={current.monthlyGross} annual={yearly(current.monthlyGross)} strong />
              {detail && (
                <>
                  <SectionRow>{`Deductions in your ${shortMonth(detail.period)} payslip`}</SectionRow>
                  {deductions.map((d) => (
                    <Row key={d.code} label={d.name} monthly={d.value} />
                  ))}
                  <Row label="Take-home in that payslip" monthly={detail.net} strong />
                </>
              )}
            </tbody>
          </table>
        </ScrollRegion>
      </section>
      <div className="flex min-w-0 flex-col gap-5">
        <CtcSplit salary={current} />
        {vpf && <VpfCard api={api} />}
        <section aria-labelledby="rev-h" className={panel}>
          <h2 id="rev-h" className={panelHead}>
            Revision history
          </h2>
          <ol className="grid gap-2.5">
            {salaries.data.map((s, i) => {
              const before = salaries.data[i + 1];
              const change = before ? changePercent(rupees(paise(s.annualCtc) - paise(before.annualCtc)), before.annualCtc) : "";
              return (
                <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[13px]">
                  <span className="text-ac-fg">
                    <span className="font-medium">{formatDate(s.effectiveFrom)}</span>
                    <span className="text-ac-muted"> · {s.reason}</span>
                  </span>
                  <span className="tabular-nums text-ac-fg-2">
                    {money(s.annualCtc)} a year{change && <span className="ml-1.5 text-ac-success">{change}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </div>
  );
}

function SectionRow({ children }: { children: string }) {
  return (
    <tr>
      <th scope="colgroup" colSpan={3} className="bg-ac-surface-2 px-4 py-2 text-left text-[12px] font-semibold text-ac-fg-2">
        {children}
      </th>
    </tr>
  );
}

function Row({ label, monthly, annual, strong }: { label: string; monthly: string; annual?: string; strong?: boolean }) {
  return (
    <tr className={cn("border-t border-ac-border", strong && "font-semibold")}>
      <td className={tdClass}>{label}</td>
      <td className={cn(tdClass, "text-right tabular-nums")}>{money(monthly)}</td>
      <td className={cn(tdClass, "text-right tabular-nums")}>{annual ? money(annual) : ""}</td>
    </tr>
  );
}

/** Where the monthly CTC goes (L1345): gross pay and the employer's PF, ESI and gratuity, as shares. */
function CtcSplit({ salary }: { salary: Schemas["EmployeeSalary"] }) {
  const parts: [string, string, string][] = [
    ["Gross pay", salary.monthlyGross, "var(--ac-c2)"],
    ["Employer PF", salary.employerPf, "var(--ac-c3)"],
    ["Employer ESI", salary.employerEsi, "var(--ac-c4)"],
    ["Gratuity", salary.gratuity, "var(--ac-c5)"],
  ];
  const shown = parts.filter(([, v]) => paise(v) > 0n);
  const total = shown.reduce((t, [, v]) => t + paise(v), 0n) || 1n;
  return (
    <section aria-labelledby="ctc-h" className={panel}>
      <div className="flex items-baseline gap-2">
        <h2 id="ctc-h" className={panelHead}>
          Where your CTC goes
        </h2>
        <span className="text-[12px] text-ac-muted tabular-nums">{money(salary.monthlyCtc)} a month</span>
      </div>
      <div aria-hidden="true" className="flex h-2.5 overflow-hidden rounded-full bg-ac-surface-2">
        {shown.map(([label, v, color]) => (
          <span key={label} style={{ width: `${Number((paise(v) * 1000n) / total) / 10}%`, background: color }} />
        ))}
      </div>
      <ul className="grid gap-1.5 text-[13px]">
        {shown.map(([label, v, color]) => (
          <li key={label} className="flex items-center gap-2">
            <span aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: color }} />
            <span className="flex-1 text-ac-fg">{label}</span>
            <span className="tabular-nums text-ac-fg-2">{money(v)}</span>
            <span className="w-12 text-right text-[12px] tabular-nums text-ac-muted">{`${(Number((paise(v) * 1000n) / total) / 10).toFixed(1)}%`}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- YTD ----

export function MyYtdTab({ api, today }: { api: ApiClient; today: string }) {
  const [state, reload] = useLoad(() => myPayslips(api), [api]);
  const [chosen, setChosen] = useState<number | null>(null);
  if (state.kind === "loading") return <LoadingRows rows={5} label="Loading your year to date" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const years = [...new Set([taxYearOf(today.slice(0, 7)), ...state.data.map((s) => taxYearOf(s.period))])].sort((a, b) => b - a);
  const year = chosen ?? years[0]!;
  const months = ytdMonths(state.data, year);
  const total = ytdTotals(months);
  const top = Math.max(1, ...months.map((m) => Number(m.net)));

  // A choice of one year is no choice: the summary names the year.
  const picker = years.length > 1 && (
    <div className="w-40">
      <SelectField label="Tax year" value={String(year)} options={years.map((y) => ({ value: String(y), label: yearName(y) }))} onChange={(e) => setChosen(Number(e.target.value))} />
    </div>
  );
  if (total.months === 0)
    return (
      <div className="grid gap-4">
        {picker}
        <EmptyState title="No payslips this tax year yet">Each month appears here once payroll marks it paid.</EmptyState>
      </div>
    );

  return (
    <div className="grid min-w-0 gap-5">
      {picker}
      <section aria-label="Year to date" className={cn(cardClass, "grid grid-cols-2 gap-px overflow-hidden bg-ac-border sm:grid-cols-4")}>
        {(
          [
            ["Gross pay so far", total.gross],
            ["Deductions so far", total.deductions],
            ["Income tax so far", total.tds],
            ["Net pay so far", total.net],
          ] as const
        ).map(([label, v]) => (
          <div key={label} className="min-w-0 bg-ac-card px-4 py-3.5">
            <p className="text-[12px] text-ac-muted">{label}</p>
            <p className="mt-0.5 text-[20px] font-bold tracking-[-.01em] text-ac-fg tabular-nums">{money(v)}</p>
          </div>
        ))}
      </section>
      <section aria-labelledby="ytd-bars-h" className={panel}>
        <div>
          <h2 id="ytd-bars-h" className={panelHead}>
            Net pay, month by month
          </h2>
          <p className="text-[12px] text-ac-muted">{`${total.months} ${total.months === 1 ? "month" : "months"} paid. Months not paid yet are left empty.`}</p>
        </div>
        <ul aria-label="Net pay by month" className="flex h-[150px] gap-1.5">
          {months.map((m) => (
            <li key={m.period} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1.5">
              <span className="sr-only">{`${shortMonth(m.period)}: ${m.paid ? money(m.net) : "not paid yet"}`}</span>
              {m.paid && (
                <span aria-hidden="true" className="text-[11px] font-medium text-ac-fg-2 tabular-nums max-[1100px]:hidden">
                  {money(m.net)}
                </span>
              )}
              <span aria-hidden="true" className="flex w-full flex-1 items-end justify-center">
                <span className={cn("rounded-[5px_5px_2px_2px]", m.paid ? "ac-grow-y w-[min(32px,70%)] bg-ac-c2" : "h-1 w-[min(32px,70%)] bg-ac-surface-2")} style={m.paid ? { height: `${Math.max(4, (Number(m.net) / top) * 100)}%` } : undefined} />
              </span>
              <span aria-hidden="true" className="text-[10px] text-ac-muted">
                {shortMonth(m.period).slice(0, 3)}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="ytd-h" className={cn(cardClass, "min-w-0 overflow-hidden")}>
        <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-4 py-3.5">
          <div className="flex-[1_1_240px]">
            <h2 id="ytd-h" className={panelHead}>{`Year-to-date summary · Tax year ${yearName(year)}`}</h2>
            <p className="text-[12px] text-ac-muted">Paid months are final. An off-cycle payment is added to its month.</p>
          </div>
          <button
            type="button"
            className={buttonClass}
            onClick={() => saveFile(`Year_to_date_${yearName(year)}.csv`, new Blob([ytdCsv(months, year)], { type: "text/csv;charset=utf-8" }))}
          >
            <Download aria-hidden="true" className="size-4" />
            Download CSV
          </button>
        </div>
        <ScrollRegion label="Year-to-date summary">
          <table aria-label={`Year-to-date summary, tax year ${yearName(year)}`} className="w-full text-[12.5px]">
            <thead>
              <tr>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Figure</span>
                </th>
                {months.map((m) => (
                  <th key={m.period} scope="col" className={cn(thClass, "text-right")}>
                    {shortMonth(m.period).slice(0, 3)}
                  </th>
                ))}
                <th scope="col" className={cn(thClass, "text-right")}>Total</th>
              </tr>
            </thead>
            <tbody>
              {ytdRowLabels.map(([k, label]) => (
                <tr key={k} className={cn("border-t border-ac-border", k === "net" && "font-semibold")}>
                  <th scope="row" className={cn(tdClass, "text-left font-medium whitespace-nowrap")}>
                    {label}
                  </th>
                  {months.map((m) => (
                    <td key={m.period} className={cn(tdClass, "text-right tabular-nums whitespace-nowrap", !m.paid && "text-ac-muted")}>
                      {m.paid ? money(m[k]) : "—"}
                    </td>
                  ))}
                  <td className={cn(tdClass, "text-right tabular-nums whitespace-nowrap")}>{money(total[k])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </section>
    </div>
  );
}
