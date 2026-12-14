"use client";
// The employee's payroll (PAY-008, X-28; Payslips.dc.html): the latest net pay, tax deducted
// this tax year, the net pay trend and every payslip; and one payslip in full. Only runs
// marked paid appear. Not drawn: the PDF download (its PAN password waits for the privacy
// review and a PAN field), salary advances and the declarations to-do list (KL-101).
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { buttonClass, cardClass, EmptyState, ErrorState, LoadingRows } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { myPayslip, myPayslips, runRefusal } from "./payroll-client";
import { days, money, monthName, runName, shortMonth, taxYearOf, taxYearSlips } from "./payroll-logic";
import { PayBreakdown } from "./run";

const sumPaise = (xs: string[]) => xs.reduce((a, x) => a + Math.round(Number(x) * 100), 0);
const fromPaise = (p: number) => `${p < 0 ? "-" : ""}${Math.floor(Math.abs(p) / 100)}.${String(Math.abs(p) % 100).padStart(2, "0")}`;

export function MyPayroll({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => myPayslips(api), [api]);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading your payslips" />;
  if (state.kind === "conflict" && state.code === "no_employee_record")
    return <EmptyState title="No payslips for this account">{runRefusal("no_employee_record")}</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const slips = state.data;
  if (slips.length === 0) return <EmptyState title="No payslips yet">Your payslip appears here once payroll marks the month paid.</EmptyState>;

  const latest = slips[0]!;
  const year = taxYearSlips(slips, latest.period);
  const ty = taxYearOf(latest.period);
  // Display only: a sum of amounts the API already computed, in paise to stay exact.
  const tds = fromPaise(sumPaise(year.map((s) => s.tds)));
  const top = Math.max(...year.map((s) => Number(s.net)), 1);

  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5 max-lg:grid-cols-1">
        <section className={cn(cardClass, "grid gap-4 p-5 shadow-sm")} aria-label="Latest payslip">
          <div className="grid gap-1">
            <span className="text-[13px] text-ac-muted">{runName(latest)} · net pay</span>
            <span className="text-[34px] leading-10 font-semibold tracking-tight text-ac-fg tabular-nums">{money(latest.net)}</span>
            <span className="text-[13px] text-ac-fg-2">
              {latest.held ? "On hold: not paid to your bank. Ask payroll why." : `Pay date ${formatDate(latest.payDate)}`}
            </span>
          </div>
          <div>
            <Link href={`/me/payroll/${latest.lineId}`} className={buttonClass}>
              View payslip
            </Link>
          </div>
          <dl className="grid grid-cols-3 gap-3 border-t border-ac-border pt-4 max-sm:grid-cols-1">
            {(
              [
                ["Take-home", latest.net],
                ["Deductions", latest.deductions],
                ["Gross", latest.gross],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="grid gap-0.5">
                <dt className="text-[12px] text-ac-muted">{k}</dt>
                <dd className="text-[16px] font-semibold text-ac-fg tabular-nums">{money(v)}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className={cn(cardClass, "grid content-start gap-2 p-5 shadow-sm")} aria-label="Tax this year">
          <h2 className="text-[15px] font-semibold text-ac-fg">Tax this year</h2>
          <p className="text-[12px] text-ac-muted">
            Tax year {ty}–{String(ty + 1).slice(2)}
          </p>
          <p className="text-[24px] font-semibold text-ac-fg tabular-nums">{money(tds)}</p>
          <p className="text-[13px] text-ac-fg-2">
            deducted over {year.length} {year.length === 1 ? "month" : "months"}. Each payslip shows the projected salary the tax is worked out on.
          </p>
        </section>
      </div>

      {year.length > 1 && (
        <section className={cn(cardClass, "grid gap-3 p-5 shadow-sm")} aria-labelledby="trend-h">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="trend-h" className="text-[15px] font-semibold text-ac-fg">
              Net pay trend
            </h2>
            <span className="text-[12px] text-ac-muted">
              {shortMonth(year[0]!.period)} – {shortMonth(year.at(-1)!.period)}
            </span>
          </div>
          <ul className="flex h-[140px] items-end gap-3" aria-label="Net pay by month">
            {year.map((s) => (
              <li key={s.lineId} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                <span className="sr-only">
                  {runName(s)}: {money(s.net)}
                </span>
                <span
                  aria-hidden="true"
                  className="w-full max-w-[44px] rounded-t-md bg-ac-primary"
                  style={{ height: `${Math.max(4, (Math.max(0, Number(s.net)) / top) * 100)}%` }}
                  title={money(s.net)}
                />
                <span aria-hidden="true" className="text-[11px] text-ac-muted">
                  {shortMonth(s.period).slice(0, 3)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={cn(cardClass, "overflow-hidden")} aria-label="All payslips">
        <ScrollRegion label="Payslips table">
          <table className="w-full min-w-[640px] border-collapse text-[13px]">
            <thead className="border-b border-ac-border bg-ac-surface-2">
              <tr>
                <th scope="col" className={thClass}>Month</th>
                <th scope="col" className={cn(thClass, "text-right")}>Gross</th>
                <th scope="col" className={cn(thClass, "text-right")}>Deductions</th>
                <th scope="col" className={cn(thClass, "text-right")}>Net pay</th>
                <th scope="col" className={thClass}>Pay date</th>
              </tr>
            </thead>
            <tbody>
              {slips.map((s) => (
                <tr key={s.lineId} className="border-b border-ac-border last:border-0 hover:bg-ac-hover">
                  <td className={tdClass}>
                    <Link href={`/me/payroll/${s.lineId}`} className="font-semibold text-ac-link outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
                      {runName(s)}
                    </Link>
                    {s.held && <span className="ml-2 rounded-md bg-ac-error-soft px-1.5 py-0.5 text-[11px] font-semibold text-ac-error">On hold</span>}
                  </td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{money(s.gross)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{money(s.deductions)}</td>
                  <td className={cn(tdClass, "text-right font-semibold tabular-nums")}>{money(s.net)}</td>
                  <td className={tdClass}>{formatDate(s.payDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </section>
    </div>
  );
}

export function MyPayslip({ api, lineId, organization }: { api: ApiClient; lineId: string; organization: string }) {
  const [state, reload] = useLoad(() => myPayslip(api, lineId), [api, lineId]);
  const back = (
    <Link href="/me/payroll" className="inline-flex w-fit items-center gap-1.5 text-[13px] text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 print:hidden">
      <ArrowLeft aria-hidden="true" className="size-4" />
      All payslips
    </Link>
  );
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the payslip" />;
  if (state.kind === "not_found")
    return (
      <div className="grid gap-4">
        {back}
        <EmptyState title="Payslip not found">It isn&apos;t yours, or the month isn&apos;t marked paid yet.</EmptyState>
      </div>
    );
  if (state.kind === "conflict" && state.code === "no_employee_record")
    return <EmptyState title="No payslips for this account">{runRefusal("no_employee_record")}</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const p = state.data;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {back}
        <button type="button" className={cn(buttonClass, "print:hidden")} onClick={() => window.print()}>
          <Printer aria-hidden="true" className="size-4" />
          Print
        </button>
      </div>
      <article className={cn(cardClass, "grid gap-5 p-6 shadow-sm print:border-0 print:shadow-none")} aria-labelledby="slip-h">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-ac-border pb-4">
          <div className="grid gap-1">
            <span className="text-[12px] font-semibold tracking-wide text-ac-muted uppercase">{organization}</span>
            <h1 id="slip-h" className="text-[22px] font-semibold text-ac-fg">
              {p.label ? `Payslip: ${runName(p)}` : `Payslip for ${monthName(p.period)}`}
            </h1>
            <span className="text-[13px] text-ac-fg-2">Pay date {formatDate(p.payDate)}</span>
          </div>
          {p.held && <span className="rounded-md bg-ac-error-soft px-2 py-1 text-[12px] font-semibold text-ac-error">On hold: not paid to the bank</span>}
        </header>
        <dl className="grid grid-cols-4 gap-4 text-[13px] max-md:grid-cols-2">
          {(
            [
              ["Employee", p.employee.name],
              ["Employee code", p.employee.code],
              ["PAN", p.pan ?? "Not furnished"],
              ["Branch", p.branch ?? "—"],
              ["Days paid", `${days(p.paidDays)} of ${p.periodDays}${p.lopDays ? ` (${days(p.lopDays)} loss of pay)` : ""}`],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="grid gap-0.5">
              <dt className="text-[12px] text-ac-muted">{k}</dt>
              <dd className="font-medium text-ac-fg">{v}</dd>
            </div>
          ))}
        </dl>
        <PayBreakdown
          items={p.items}
          gross={p.gross}
          deductions={p.deductions}
          net={p.net}
          employer={[
            ["EPF (employer)", p.employer.epf],
            ["EPS", p.employer.eps],
            ["EDLI", p.employer.edli],
            ["ESI (employer)", p.employer.esi],
            ["LWF (employer)", p.employer.lwf],
          ]}
          taxable={p.taxable}
          projected={p.projectedTaxable}
        />
      </article>
    </div>
  );
}
