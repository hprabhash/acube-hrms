"use client";
// The employee's payroll (PAY-008, X-28; Payslips.dc.html): the overview (the latest net pay, tax
// deducted this tax year and the net pay trend) and the Payslips tab: the library of paid months
// beside the selected payslip (UX-D-001 to UX-D-007, L1221-1327). Only runs marked paid appear. The
// PDF is downloaded without the design's PAN password (IMP-100; NFP-06). Not drawn: salary advances
// and the declarations to-do list (KL-101); "Email to me", because payslip email is not built
// (IMP-100 item 5, recorded against IMP-074); the company's own logo on the page (no image read for
// it yet: the ACUBE mark stands in; the PDF draws the company's logo).
import Link from "next/link";
import { useState } from "react";
import { Download, Printer } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { buttonClass, cardClass, EmptyState, ErrorState, LoadingRows, primaryClass } from "@/components/app/kit";
import { Busy } from "@/components/app/busy";
import { toasts } from "@/components/app/toast";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate } from "@/features/employees/employees";
import { saveFile } from "@/lib/save-file";
import { myPayslip, myPayslipPdf, myPayslips, runRefusal } from "./payroll-client";
import { days, fileStem, money, runName, shortMonth, taxYearOf, taxYearSlips } from "./payroll-logic";
import { PayBreakdown } from "./run";
import { shown } from "@/features/organization/legal-details-client";

type Summary = Schemas["PayslipSummary"];
type Payslip = Schemas["Payslip"];

const sumPaise = (xs: string[]) => xs.reduce((a, x) => a + Math.round(Number(x) * 100), 0);
const fromPaise = (p: number) => `${p < 0 ? "-" : ""}${Math.floor(Math.abs(p) / 100)}.${String(Math.abs(p) % 100).padStart(2, "0")}`;
const yearName = (y: number) => `Tax year ${y}–${String(y + 1).slice(2)}`;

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
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/me/payroll/${latest.lineId}`} className={buttonClass}>
              View payslip
            </Link>
            <DownloadPdf api={api} lineId={latest.lineId} name={`Payslip_${fileStem(latest)}.pdf`} />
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
    </div>
  );
}

/** The run's kind or hold, as the library's tag (Payslips.dc.html .slib-badge). */
function tagOf(s: Summary): { text: string; tone: string } | null {
  if (s.held) return { text: "On hold", tone: "bg-ac-error-soft text-ac-error" };
  if (s.kind === "off_cycle") return { text: "Off-cycle", tone: "bg-ac-success-soft text-ac-success" };
  if (s.kind === "settlement") return { text: "Settlement", tone: "bg-ac-info-soft text-ac-info" };
  return null;
}

/**
 * The Payslips tab (UX-D-001; Payslips.dc.html L1221-1327): the library of one tax year's paid months
 * (sticky, beside the payslip; stacked above it below 900px) and the selected payslip. `lineId` is
 * the deep link's month (/me/payroll/[lineId]); without one, the newest.
 */
export function MyPayslips({ api, lineId, organization }: { api: ApiClient; lineId?: string; organization: string }) {
  const [state, reload] = useLoad(() => myPayslips(api), [api]);
  const [chosenYear, setChosenYear] = useState<number | null>(null);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading your payslips" />;
  if (state.kind === "conflict" && state.code === "no_employee_record")
    return <EmptyState title="No payslips for this account">{runRefusal("no_employee_record")}</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const slips = state.data;
  if (slips.length === 0 && !lineId) return <EmptyState title="No payslips yet">Your payslip appears here once payroll marks the month paid.</EmptyState>;

  const linked = slips.find((s) => s.lineId === lineId);
  const years = [...new Set(slips.map((s) => taxYearOf(s.period)))].sort((a, b) => b - a);
  const year = chosenYear ?? (linked ? taxYearOf(linked.period) : years[0]);
  const shownSlips = slips.filter((s) => taxYearOf(s.period) === year);
  const selected = linked && taxYearOf(linked.period) === year ? linked.lineId : lineId && !linked ? lineId : shownSlips[0]?.lineId;

  return (
    <div className="flex flex-wrap items-start gap-5">
      <nav
        aria-label="Payslips"
        className={cn(
          cardClass,
          "flex max-h-[calc(100vh-108px)] min-w-0 flex-[1_1_240px] flex-col overflow-hidden rounded-xl min-[900px]:sticky min-[900px]:top-[84px] min-[900px]:max-w-[280px] max-[899px]:basis-full print:hidden",
        )}
      >
        <div className="flex items-center gap-2.5 border-b border-ac-border px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] leading-5 font-semibold text-ac-fg">Payslips</h2>
            <p className="mt-0.5 text-[12.5px] leading-[18px] text-ac-muted">{year === undefined ? "" : yearName(year)}</p>
          </div>
          <span className="h-5 rounded-[10px] border border-ac-border bg-ac-surface-2 px-2 text-[11px] leading-[18px] font-semibold text-ac-fg-2 tabular-nums">
            {shownSlips.length}
          </span>
        </div>
        {years.length > 1 && (
          <div className="px-2.5 pt-2.5">
            <label className="grid gap-1 text-[12px] text-ac-muted">
              Tax year
              <select
                className="h-8 rounded-lg border border-ac-input bg-ac-card px-2 text-[13px] text-ac-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                value={year}
                onChange={(e) => setChosenYear(Number(e.target.value))}
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}–{String(y + 1).slice(2)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <ul className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pt-1.5 pb-2">
          {shownSlips.map((s) => {
            const on = s.lineId === selected;
            const tag = tagOf(s);
            return (
              <li key={s.lineId} className="mt-px first:mt-0">
                <Link
                  href={`/me/payroll/${s.lineId}`}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "relative flex min-w-0 items-center gap-2.5 rounded-lg py-2 pr-1.5 pl-3 text-ac-fg outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    on
                      ? "bg-ac-primary-soft before:absolute before:top-[9px] before:bottom-[9px] before:left-0 before:w-[3px] before:rounded-r-[2px] before:bg-ac-primary"
                      : "hover:bg-ac-surface-2",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-[13px]", on ? "font-semibold" : "font-medium")}>{runName(s)}</span>
                    <span className="mt-px block truncate text-[11.5px] text-ac-muted">Net {money(s.net)}</span>
                  </span>
                  {tag && <span className={cn("inline-flex h-[18px] items-center rounded-[5px] px-1.5 text-[10.5px] font-semibold whitespace-nowrap", tag.tone)}>{tag.text}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {selected && <PayslipView key={selected} api={api} lineId={selected} organization={organization} />}
    </div>
  );
}

function PayslipView({ api, lineId, organization }: { api: ApiClient; lineId: string; organization: string }) {
  const [state, reload] = useLoad(() => myPayslip(api, lineId), [api, lineId]);
  const box = "min-w-0 flex-[999_1_560px]";
  if (state.kind === "loading")
    return (
      <div className={box}>
        <LoadingRows rows={6} label="Loading the payslip" />
      </div>
    );
  if (state.kind === "not_found")
    return (
      <div className={box}>
        <EmptyState title="Payslip not found">It isn&apos;t yours, or the month isn&apos;t marked paid yet.</EmptyState>
      </div>
    );
  if (state.kind !== "ok")
    return (
      <div className={box}>
        <ErrorState message={failMessage(state)} onRetry={reload} />
      </div>
    );
  return <PayslipArticle api={api} p={state.data} organization={organization} />;
}

/** The registered office's last line, the city as the design's header prints it. */
const cityOf = (address: string | null) =>
  address
    ?.split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .at(-1) ?? null;

/** One payslip as the design's article (UX-D-002 to UX-D-007; Payslips.dc.html L1302-1326). */
function PayslipArticle({ api, p, organization }: { api: ApiClient; p: Payslip; organization: string }) {
  const title = `Payslip · ${runName(p)}`;
  const company = p.issuer.legalName ?? organization;
  const city = cityOf(p.issuer.registeredAddress);
  const facts: [string, string, boolean?][] = [
    ["Employee", p.employee.name],
    ["Employee code", p.employee.code],
    ["Designation", p.designation ?? "—"],
    ["Department", p.department ?? "—"],
    ["Date of joining", formatDate(p.joiningDate)],
    ["PAN", p.pan ?? "Not furnished"],
    ["UAN", p.uan ?? "Not recorded"],
    ["Paid days", `${days(p.paidDays)} of ${p.periodDays}${p.lopDays ? ` (${days(p.lopDays)} loss of pay)` : ""}`],
    ["Branch", p.branch ?? "—"],
  ];
  const credit = p.held ? " · on hold, not paid to your bank" : p.bankAccount ? ` · credited to account ${p.bankAccount}` : "";
  return (
    <article
      aria-labelledby="slip-h"
      className="print-sheet min-w-0 flex-[999_1_560px] overflow-hidden rounded-[10px] border border-ac-border bg-ac-card shadow-(--ac-shadow) print:rounded-none print:border-0 print:shadow-none"
    >
      {/* UX-D-002: the header band. */}
      <header className="flex flex-wrap items-center gap-4 border-b border-ac-border bg-[linear-gradient(180deg,var(--ac-surface-2),var(--ac-card))] px-6 py-5 [print-color-adjust:exact]">
        <div className="flex flex-[1_1_200px] items-center gap-2.5" aria-hidden="true">
          <img src="/brand/logo-mark-light.svg" alt="" width={40} height={40} className="size-10 shrink-0 dark:hidden" />
          <img src="/brand/logo-mark-dark.svg" alt="" width={40} height={40} className="hidden size-10 shrink-0 dark:block" />
          <span className="flex flex-col leading-none">
            <span className="text-[18px] font-bold tracking-wide text-ac-logo-ink dark:text-ac-fg">ACUBE</span>
            <span className="mt-0.5 text-[9px] font-semibold tracking-[0.18em] text-ac-logo-sub dark:text-ac-muted">HRMS</span>
          </span>
        </div>
        <div className="grid gap-0.5 text-right">
          <h2 id="slip-h" className="text-[16px] font-semibold text-ac-fg">
            {title}
          </h2>
          <p className="text-[12px] text-ac-muted">{city ? `${company} · ${city}` : company}</p>
          <p className="flex flex-wrap items-center justify-end gap-2 text-[12px] text-ac-fg-2">
            Pay date {formatDate(p.payDate)}
            {p.held && <span className="rounded-md bg-ac-error-soft px-1.5 py-0.5 text-[11px] font-semibold text-ac-error">On hold: not paid to the bank</span>}
          </p>
        </div>
      </header>
      {/* UX-D-003: the employee's facts in the 170px auto-fit grid. */}
      <div role="group" aria-label="Employee details">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] border-b border-ac-border">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0 px-6 py-2.5">
              <dt className="text-[11px] text-ac-muted">{k}</dt>
              <dd className="mt-0.5 text-[13px] font-medium break-words text-ac-fg tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="px-6 py-4">
        <PayBreakdown
          items={p.items}
          parts={p.salaryParts}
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
          perquisite={p.loanPerquisite}
          netBand={
            // UX-D-005: the net pay band: the credited account, the amount in words and the 28px figure.
            <div role="group" aria-label="Net pay" className="flex flex-wrap items-center gap-4 rounded-[10px] bg-ac-primary-soft px-[18px] py-4 [print-color-adjust:exact]">
              <div className="min-w-0 flex-[1_1_240px]">
                <p className="text-[12px] font-semibold text-ac-primary-soft-fg">Net pay{credit}</p>
                {p.netInWords && <p className="text-[12px] text-ac-fg-2">{p.netInWords}</p>}
              </div>
              <p className="text-[28px] leading-9 font-bold tracking-[-.02em] text-ac-fg tabular-nums">{money(p.net)}</p>
            </div>
          }
        />
      </div>
      {/* IMP-175: the company's legal details as of the run's approval; "Not set" until entered. */}
      <section aria-labelledby="slip-employer-h" className="grid gap-3 border-t border-ac-border px-6 py-4">
        <h3 id="slip-employer-h" className="text-[13px] font-semibold text-ac-fg">
          Employer details
        </h3>
        <dl className="grid grid-cols-3 gap-4 text-[13px] max-md:grid-cols-1">
          {(
            [
              ["Registered name", p.issuer.legalName],
              ["Registered office", p.issuer.registeredAddress],
              ["PAN", p.issuer.pan],
              ["TAN", p.issuer.tan],
              ["GSTIN", p.issuer.gstin],
              ["EPF establishment code", p.issuer.epfEstablishmentCode],
              ["ESI employer code", p.issuer.esiEmployerCode],
              ["Professional tax registration", p.issuer.ptRegistration],
              ["Labour welfare fund registration", p.issuer.lwfRegistration],
              ["Shops and establishments registration", p.issuer.shopsActRegistration],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="grid min-w-0 gap-0.5">
              <dt className="text-[12px] text-ac-muted">{k}</dt>
              <dd className={cn("font-medium break-words whitespace-pre-line", v ? "text-ac-fg" : "text-ac-muted")}>{shown(v)}</dd>
            </div>
          ))}
        </dl>
      </section>
      {/* UX-D-006: the actions in the article's footer, right-aligned, 14px icons. */}
      <div role="group" aria-label="Payslip actions" className="flex flex-wrap justify-end gap-2 px-6 pb-5 print:hidden">
        <button type="button" className={buttonClass} onClick={() => window.print()}>
          <Printer aria-hidden="true" className="size-3.5" />
          Print
        </button>
        <DownloadPdf api={api} lineId={p.lineId} name={`Payslip_${fileStem(p)}.pdf`} />
      </div>
    </article>
  );
}

/** Fetches the payslip PDF with the session and saves it (IMP-100); the outcome is a toast (D-68). */
function DownloadPdf({ api, lineId, name }: { api: ApiClient; lineId: string; name: string }) {
  const [busy, setBusy] = useState(false);
  async function go() {
    const id = `payslip-pdf-${lineId}`;
    setBusy(true);
    toasts.loading({ title: "Preparing the payslip PDF…", description: name }, id);
    const r = await myPayslipPdf(api, lineId);
    setBusy(false);
    if (r.kind === "ok") {
      saveFile(name, r.data);
      return toasts.success({ title: "Payslip downloaded", description: name }, id);
    }
    if (r.kind === "signed_out") return (toasts.dismiss(id), goToSignIn());
    toasts.error({ title: "Couldn't download the PDF", description: "Try again.", actions: [{ label: "Retry", onClick: () => void go(), primary: true }] }, id);
  }
  return (
    <button type="button" className={primaryClass} onClick={go} disabled={busy}>
      <Busy busy={busy} label="Downloading the payslip PDF" icon={Download} iconClassName="size-3.5">
        Download PDF
      </Busy>
    </button>
  );
}
