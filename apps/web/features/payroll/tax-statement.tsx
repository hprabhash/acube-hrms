"use client";
// The employee's Tax statement tab (PAY-012; IMP-385; Payslips.dc.html tab "stmt", L1515-1541,
// logic L2648-2672): the KPI strip, the income tax computation with sections A-F that open to show
// their rows and the lines H-N, and the tax deducted each month. Deviations recorded in IMP-385 (IMP-074
// rule): the slab-by-slab table and "Print" are not drawn (the API gives the slab tax as one figure,
// and Form 16 is the printed record); section G (loss of pay) is left out, since the statement
// projects a full year of the salary in force; surcharge is a line of its own when there is any;
// the regime is the declared one, or the new regime by default, which the subtitle says.
import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { buttonClass, cardClass, EmptyState, ErrorState, LoadingRows } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { taxYearName } from "./declaration";
import { money, paise, rupees } from "./payroll-logic";
import { myTaxStatement, type TaxStatement } from "./payroll-client";
import { certificateForm } from "./tax-certificates-client";

const DECL = "/me/payroll?tab=decl";
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-04" as "Apr 26". */
export function monthShort(period: string): string {
  const [y = "", m = "1"] = period.split("-");
  return `${SHORT[Number(m) - 1]} ${y.slice(2)}`;
}

type Section = { code: string; title: string; total: string; adds: boolean; rows: [string, string][]; note?: string };

export function sections(s: TaxStatement): Section[] {
  const isNew = s.regime === "new";
  const prev = paise(s.previousEmployment.salary) > 0n;
  const salaryHere = rupees(paise(s.grossSalary) - paise(s.previousEmployment.salary));
  return [
    {
      code: "A",
      title: "Gross salary",
      total: s.grossSalary,
      adds: true,
      rows: [
        ["Salary here (twelve months of the salary in force)", money(salaryHere)],
        ...(paise(s.otherIncome) > 0n ? ([["Other income declared", money(s.otherIncome)]] as [string, string][]) : []),
      ],
    },
    {
      code: "B",
      title: "Exemptions under section 10",
      total: s.hraExempt,
      adds: false,
      rows: [["House rent allowance", money(s.hraExempt)]],
      note: isNew ? "The HRA exemption doesn't apply under the new regime." : undefined,
    },
    {
      code: "C",
      title: "Professional tax",
      total: s.professionalTax,
      adds: false,
      rows: [["Professional tax deducted", money(s.professionalTax)]],
      note: isNew ? "Professional tax isn't deducted under the new regime." : undefined,
    },
    {
      code: "D",
      title: "Income from previous employment",
      total: s.previousEmployment.salary,
      adds: true,
      rows: [
        ["Income after exemptions", prev ? money(s.previousEmployment.salary) : "Not applicable"],
        ["Tax deducted by previous employer", prev ? money(s.previousEmployment.taxDeducted) : "Not applicable"],
      ],
      note: prev ? "Included in A." : undefined,
    },
    {
      code: "E",
      title: "Deductions under Chapter VI-A",
      total: s.chapterVIA,
      adds: false,
      rows: [["80C, 80D, 80CCD(1B), 80DD, 80DDB, 80E and 80G, after their limits", money(s.chapterVIA)]],
      note: isNew ? "Chapter VI-A deductions don't apply under the new regime." : undefined,
    },
    {
      code: "F",
      title: "Home loan interest (section 24)",
      total: s.homeLoanInterest,
      adds: false,
      rows: [["Interest on housing loan, after its limit", money(s.homeLoanInterest)]],
      note: isNew ? "Not available for a self-occupied home under the new regime." : undefined,
    },
  ];
}

function SectionRow({ x, open, onToggle }: { x: Section; open: boolean; onToggle: () => void }) {
  const some = paise(x.total) > 0n;
  return (
    <div className="border-b border-ac-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-12 w-full items-center gap-2.5 px-5 text-left hover:bg-ac-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ac-primary"
      >
        <ChevronRight aria-hidden="true" className={cn("size-3.5 text-ac-muted transition-transform", open && "rotate-90")} />
        <span
          aria-hidden="true"
          className={cn(
            "grid size-6 flex-none place-items-center rounded-[7px] text-[11px] font-bold",
            x.adds ? "bg-ac-success-soft text-ac-success" : "bg-ac-error-soft text-ac-error",
          )}
        >
          {x.code}
        </span>
        <span className="flex-1 text-[13px] font-semibold">{x.title}</span>
        <span className={cn("tabular-nums text-[13px] font-semibold", x.adds ? "text-ac-success" : some ? "text-ac-error" : "text-ac-muted")}>
          {!x.adds && some ? "− " : ""}
          {money(x.total)}
        </span>
      </button>
      {open && (
        <div className="px-5 pb-3.5 sm:pl-[74px]">
          {x.rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-dashed border-ac-border py-1.5 text-[13px] text-ac-fg-2">
              <span>{k}</span>
              <span className="tabular-nums text-ac-fg">{v}</span>
            </div>
          ))}
          {x.note && <p className="mt-2 text-xs text-ac-muted">{x.note}</p>}
        </div>
      )}
    </div>
  );
}

export function MyTaxStatement({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => myTaxStatement(api), [api]);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  if (state.kind === "loading") return <LoadingRows rows={5} label="Loading your tax statement" />;
  if (state.kind === "conflict" && state.code === "no_employee_record")
    return <EmptyState title="No tax statement for this account">A tax statement needs an employee record, and your account has none.</EmptyState>;
  if (state.kind === "conflict" && state.code === "no_salary")
    return <EmptyState title="No salary yet">Your tax statement appears once payroll records your salary.</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;

  const s = state.data;
  const secs = sections(s);
  const allOpen = secs.every((x) => open[x.code]);
  const first = s.months.find((m, i) => i >= 12 - s.monthsLeft);
  const span = s.monthsLeft > 0 && first ? `${monthShort(first.period).split(" ")[0]} – Mar` : "none left";
  const regime = s.regime === "new" ? (s.regimeDeclared ? "New regime" : "New regime, by default") : "Old regime";
  const kpis: [string, string, string][] = [
    ["Net tax", money(s.netTax), "text-ac-fg"],
    ["Tax paid", money(s.taxDeducted), "text-ac-success"],
    ["Tax per month", money(s.perMonth), "text-ac-fg"],
    ["Months left", String(s.monthsLeft), "text-ac-fg"],
    ["Tax due", money(s.taxDue), "text-ac-warning"],
  ];
  const calc: [string, string, string, string, boolean][] = [
    ["H", "Standard deduction", "", money(s.standardDeduction), false],
    ["I", "Gross taxable income", "(A − B − C − E − F − H)", money(s.taxable), false],
    ["J", "Tax on income", "as per slabs", money(s.slabTax), false],
    ["K", "Rebate u/s 87A", "", paise(s.rebate) > 0n ? `− ${money(s.rebate)}` : money(s.rebate), false],
    ...(paise(s.surcharge) > 0n ? ([["", "Surcharge", "", money(s.surcharge), false]] as [string, string, string, string, boolean][]) : []),
    ["L", "Health & education cess", "4%", money(s.cess), false],
    ["M", "Net tax for the year", "rounded", money(s.netTax), true],
    ["N", `Tax per month (${span})`, `after ${money(s.taxDeducted)} deducted here${paise(s.previousEmployment.taxDeducted) > 0n ? ` and ${money(s.previousEmployment.taxDeducted)} earlier` : ""}`, money(s.perMonth), false],
  ];

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Tax summary" className={cn(cardClass, "grid grid-cols-2 gap-px overflow-hidden bg-ac-border p-0 md:grid-cols-5")}>
        {kpis.map(([label, value, tone]) => (
          <div key={label} className="bg-ac-card px-[18px] py-3.5 last:max-md:col-span-2">
            <div className="text-xs text-ac-muted">{label}</div>
            <div className={cn("mt-0.5 text-xl font-bold tabular-nums", tone)}>{value}</div>
          </div>
        ))}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section aria-labelledby="stmt-calc" className={cn(cardClass, "overflow-hidden p-0")}>
          <div className="flex flex-wrap items-center gap-2.5 border-b border-ac-border px-5 py-3.5">
            <div className="flex-[1_1_240px]">
              <h2 id="stmt-calc" className="text-[15px] leading-[22px] font-semibold">
                Income tax computation
              </h2>
              <p className="mt-0.5 text-xs leading-[18px] text-ac-muted">
                {regime} · Tax Year {taxYearName(s.taxYear)} · a provisional estimate by the configured rates, which updates as you change your
                declaration. {certificateForm(s.taxYear)} is the record.
              </p>
            </div>
            <button
              type="button"
              className={buttonClass}
              onClick={() => setOpen(allOpen ? {} : Object.fromEntries(secs.map((x) => [x.code, true])))}
            >
              {allOpen ? "Collapse all" : "Expand all"}
            </button>
          </div>
          {secs.map((x) => (
            <SectionRow key={x.code} x={x} open={!!open[x.code]} onToggle={() => setOpen((o) => ({ ...o, [x.code]: !o[x.code] }))} />
          ))}
          <ul className="px-5 pt-1.5 pb-4">
            {calc.map(([code, label, hint, value, strong]) => (
              <li key={label} className={cn("flex items-center gap-2.5 border-b py-2 text-[13px]", strong ? "border-ac-border-strong" : "border-ac-border")}>
                <span aria-hidden="true" className="grid size-6 flex-none place-items-center rounded-[7px] bg-ac-surface-2 text-[11px] font-bold text-ac-fg-2">
                  {code}
                </span>
                <span className={cn("flex-1", strong && "font-bold")}>
                  <span>{label}</span>
                  {hint && <span className="ml-1.5 text-xs text-ac-muted">{hint}</span>}
                </span>
                <span className={cn("tabular-nums", strong ? "text-[15px] font-bold" : "font-medium")}>{value}</span>
              </li>
            ))}
          </ul>
          {!s.regimeDeclared && (
            <p className="border-t border-ac-border px-5 py-3 text-[13px] text-ac-fg-2">
              You haven&apos;t declared a regime for this year, so the new regime is shown.{" "}
              <Link href={DECL} className="font-medium text-ac-link underline-offset-2 hover:underline">
                Declare your investments
              </Link>
            </p>
          )}
        </section>

        <section aria-labelledby="stmt-months" className={cn(cardClass, "p-5")}>
          <h2 id="stmt-months" className="text-[15px] leading-[22px] font-semibold">
            Tax deducted each month
          </h2>
          <p className="mt-0.5 text-xs text-ac-muted">Months paid show the TDS deducted; the months left show the projection.</p>
          <ul className="mt-3 grid grid-cols-3 gap-2">
            {s.months.map((m, i) => {
              // Before the months left and not deducted: a past month without a payslip, not a projection.
              const none = !m.deducted && i < 12 - s.monthsLeft;
              return (
              <li
                key={m.period}
                className={cn(
                  "rounded-lg border px-2.5 py-2",
                  m.deducted ? "border-transparent bg-ac-surface-2 text-ac-fg" : "border-dashed border-ac-border-strong text-ac-fg-2",
                )}
              >
                <div className="text-[11.5px] text-ac-muted">{monthShort(m.period)}</div>
                <div className="text-[13px] font-semibold tabular-nums">{none ? "—" : money(m.tds)}</div>
                <div className="text-[11px] text-ac-muted">{m.deducted ? "Deducted" : none ? "No payslip" : "Projected"}</div>
              </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
