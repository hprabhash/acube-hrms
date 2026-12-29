"use client";
// The employee's payroll (PAY-008, X-28; Payslips.dc.html): the overview (the latest net pay, tax
// deducted this tax year and the net pay trend) and the Payslips tab: the library of paid months
// beside the selected payslip (UX-D-001 to UX-D-007, L1221-1327). Only runs marked paid appear. The
// PDF is downloaded without the design's PAN password (IMP-100; NFP-06). Not drawn: salary advances
// (KL-101); Form 16 in the to-do list (Form 130 is payroll's draft, not yet the employee's); "Email to me", because payslip email is not built
// (IMP-100 item 5, recorded against IMP-074); the company's own logo on the page (no image read for
// it yet: the ACUBE mark stands in; the PDF draws the company's logo).
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Check, ChevronRight, CircleAlert, Download, FileText, Mail, Printer } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { bringIntoStrip, buttonClass, cardClass, EmptyState, ErrorState, LoadingRows, primaryClass } from "@/components/app/kit";
import { Busy } from "@/components/app/busy";
import { toasts } from "@/components/app/toast";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate } from "@/features/employees/employees";
import { saveFile } from "@/lib/save-file";
import { emailMyPayslipLink, myDeclaration, myPayslip, myPayslipPdf, myPayslips, mySalary, myTaxStatement, runRefusal } from "./payroll-client";
import { myTaxProofs } from "./tax-proofs-client";
import { progress } from "./tax-proofs-logic";
import { days, fileStem, monthName, money, runName, shortMonth, taxYearOf, taxYearSlips } from "./payroll-logic";
import { PayBreakdown } from "./run";
import { shown } from "@/features/organization/legal-details-client";
import { myTaxCertificates, certificateForm, taxYearName } from "./tax-certificates-client";

type Summary = Schemas["PayslipSummary"];
type Payslip = Schemas["Payslip"];

const sumPaise = (xs: string[]) => xs.reduce((a, x) => a + Math.round(Number(x) * 100), 0);
const fromPaise = (p: number) => `${p < 0 ? "-" : ""}${Math.floor(Math.abs(p) / 100)}.${String(Math.abs(p) % 100).padStart(2, "0")}`;
const yearName = (y: number) => `Tax year ${y}–${String(y + 1).slice(2)}`;

/**
 * The Overview tab (Payslips.dc.html L1180-1218, UX-D-015 to UX-D-020): the latest net pay with the
 * credited account and the take-home and deductions bar, tax this year as paid of the year's tax
 * (the tax statement's figures), four KPIs of the tax year, the net pay trend and the year's to-do
 * list. Every figure comes from the API; the screen only adds up amounts the payslips carry. Each
 * card beside the payslips loads on its own, so one failing read leaves the others in place.
 */
export function MyPayroll({ api, today }: { api: ApiClient; /** The company's today, for the salary in force. */ today?: string }) {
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
  // Display only: sums of amounts the API already computed, in paise to stay exact.
  const sum = (pick: (s: Summary) => string) => fromPaise(sumPaise(year.map(pick)));
  const months = new Set(year.map((s) => s.period)).size;
  const span = `${shortMonth(year[0]!.period).slice(0, 3)} – ${shortMonth(year.at(-1)!.period)}`;

  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-3 items-stretch gap-5 max-[1100px]:grid-cols-1">
        <LatestPay api={api} latest={latest} />
        <TaxThisYear api={api} taxYear={ty} />
      </div>
      <section aria-label="This tax year so far" className={cn(cardClass, "grid grid-cols-4 gap-px overflow-hidden bg-ac-border max-[1100px]:grid-cols-2")}>
        <OverviewKpi label="Earned so far" value={money(sum((s) => s.gross))} sub={span} />
        <OverviewKpi label="Take-home so far" value={money(sum((s) => s.net))} sub="After deductions" />
        <OverviewKpi label="Tax deducted" value={money(sum((s) => s.tds))} sub={`${months} of 12 months`} />
        <AnnualCtc api={api} today={today ?? latest.payDate} />
      </section>
      <div className="grid grid-cols-2 gap-5 max-[760px]:grid-cols-1">
        <NetPayTrend year={year} />
        <ToDo api={api} taxYear={ty} paidLastYear={slips.some((s) => taxYearOf(s.period) === ty - 1)} />
      </div>
    </div>
  );
}

const panel = cn(cardClass, "flex min-w-0 flex-col gap-3.5 px-5 py-[18px]");
const panelHead = "flex-1 text-[15px] leading-[22px] font-semibold text-ac-fg";

/** The latest payslip (.paycard L827, L1182-1201). */
function LatestPay({ api, latest }: { api: ApiClient; latest: Summary }) {
  // The credited account is on the payslip itself (masked to its last four digits).
  const [slip] = useLoad<Payslip | null>(() => (latest.held ? Promise.resolve({ kind: "ok" as const, data: null }) : myPayslip(api, latest.lineId)), [api, latest.lineId, latest.held]);
  const account = slip.kind === "ok" ? slip.data?.bankAccount : null;
  const net = Math.max(0, sumPaise([latest.net]));
  const gross = sumPaise([latest.gross]);
  const netPct = gross > 0 ? Math.min(100, Math.round((net / gross) * 100)) : 0;
  return (
    <section
      aria-label="Latest payslip"
      className="col-span-2 flex min-w-0 flex-col justify-between gap-[18px] rounded-[10px] border border-ac-border px-[22px] py-5 shadow-(--ac-shadow) max-[1100px]:col-auto"
      style={{ background: "radial-gradient(420px 200px at 100% 0%, var(--ac-primary-soft), transparent 70%), var(--ac-card)" }}
    >
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[1_1_260px]">
          <p className="text-[12px] font-semibold text-ac-muted">{runName(latest)} · net pay</p>
          <p className="mt-0.5 text-[34px] leading-10 font-bold tracking-[-.02em] text-ac-fg tabular-nums">{money(latest.net)}</p>
          <p className="text-[12px] text-ac-fg-2">
            {latest.held
              ? "On hold: not paid to your bank. Ask payroll why."
              : account
                ? `Credited ${formatDate(latest.payDate)} to account ${account}`
                : `Pay date ${formatDate(latest.payDate)}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/me/payroll/${latest.lineId}`} className={buttonClass}>
            <FileText aria-hidden="true" className="size-3.5" />
            View payslip
          </Link>
          <DownloadPdf api={api} lineId={latest.lineId} name={`Payslip_${fileStem(latest)}.pdf`} />
        </div>
      </div>
      <div className="grid gap-2">
        <div
          role="img"
          aria-label={`Gross ${money(latest.gross)}: take-home ${money(latest.net)}, deductions ${money(latest.deductions)}`}
          className="flex h-3 gap-[3px] overflow-hidden rounded-md"
        >
          <span className="bg-ac-c2 transition-[width] duration-(--duration-slow) ease-(--ease-out) motion-reduce:transition-none" style={{ width: `${netPct}%` }} />
          <span className="flex-1 bg-ac-warning" />
        </div>
        <div className="flex flex-wrap gap-x-[18px] gap-y-1.5 text-[12px] text-ac-fg-2">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-[3px] bg-ac-c2" />
            Take-home <strong className="font-semibold text-ac-fg tabular-nums">{money(latest.net)}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-[3px] bg-ac-warning" />
            Deductions <strong className="font-semibold text-ac-fg tabular-nums">{money(latest.deductions)}</strong>
          </span>
          <span className="ml-auto">
            Gross <strong className="font-semibold text-ac-fg tabular-nums">{money(latest.gross)}</strong>
          </span>
        </div>
      </div>
    </section>
  );
}

const RING = 2 * Math.PI * 40;

/** Tax this year (L1203): the tax deducted against the year's tax, from the tax statement (PAY-012). */
function TaxThisYear({ api, taxYear }: { api: ApiClient; taxYear: number }) {
  const [state] = useLoad(() => myTaxStatement(api, taxYear), [api, taxYear]);
  const s = state.kind === "ok" ? state.data : null;
  const paid = s ? sumPaise([s.taxDeducted]) : 0;
  const total = s ? sumPaise([s.netTax]) : 0;
  const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 100;
  return (
    <section aria-labelledby="tax-year-h" className={panel}>
      <div className="flex items-baseline gap-2">
        <h2 id="tax-year-h" className={panelHead}>
          Tax this year
        </h2>
        <span className="text-[12px] text-ac-muted">{yearName(taxYear)}</span>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading your tax this year" />
      ) : !s ? (
        <p className="text-[13px] text-ac-muted">The year&apos;s tax can&apos;t be shown now. Each payslip shows the TDS deducted.</p>
      ) : (
        <div className="flex items-center gap-4">
          <svg width="92" height="92" viewBox="0 0 92 92" role="img" aria-label={`Tax paid ${pct} percent`} className="shrink-0">
            <circle cx="46" cy="46" r="40" className="fill-none stroke-ac-surface-2" strokeWidth="9" />
            {/* A round-ended arc of no length would still draw a dot. */}
            {pct > 0 && <circle cx="46" cy="46" r="40" transform="rotate(-90 46 46)" className="fill-none stroke-ac-c2" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${((RING * pct) / 100).toFixed(1)} ${RING.toFixed(1)}`} />}
            <text x="50%" y="52" textAnchor="middle" fontSize="17" fontWeight="700" className="fill-ac-fg">{`${pct}%`}</text>
          </svg>
          <div className="grid gap-1.5 text-[13px]">
            <p>
              <span className="font-bold tabular-nums">{money(s.taxDeducted)}</span> <span className="text-ac-muted">paid of</span>{" "}
              <span className="font-semibold tabular-nums">{money(s.netTax)}</span>
            </p>
            {s.monthsLeft > 0 && (
              <p className="text-ac-muted">
                {s.monthsLeft} {s.monthsLeft === 1 ? "month" : "months"} left · <span className="tabular-nums">{money(s.perMonth)}</span>/month
              </p>
            )}
            <p>
              <span className="inline-block h-5 rounded-[10px] bg-ac-primary-soft px-2 text-[11px] leading-5 font-semibold text-ac-primary-soft-fg">
                {s.regime === "old" ? "Old regime" : "New regime"}
              </span>
            </p>
          </div>
        </div>
      )}
      <Link href="/me/payroll?tab=stmt" className="inline-flex w-fit items-center gap-1 text-[13px] font-medium text-ac-link outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
        See tax statement
        <ChevronRight aria-hidden="true" className="size-3.5" />
      </Link>
    </section>
  );
}

/** One KPI of the tax year (.pgrid4 L1206-1208, L2563). */
function OverviewKpi({ label, value, sub }: { label: string; value: ReactNode; sub: string }) {
  return (
    <div className="min-w-0 bg-ac-card px-5 py-3.5 max-sm:px-4">
      <p className="text-[12px] text-ac-muted">{label}</p>
      <p className="mt-0.5 text-[20px] font-bold tracking-[-.01em] text-ac-fg tabular-nums">{value}</p>
      <p className="truncate text-[12px] text-ac-muted">{sub}</p>
    </div>
  );
}

/** The annual CTC in force today (GET /me/salary: newest first; the first whose date has come). */
// UX-F-044: the value has a placeholder of its shape while it loads, not "Loading" text.
function AnnualCtc({ api, today }: { api: ApiClient; today: string }) {
  const [state] = useLoad(() => mySalary(api), [api]);
  const current = state.kind === "ok" ? state.data.find((r) => r.effectiveFrom <= today) : undefined;
  return (
    <OverviewKpi
      label="Annual CTC"
      value={state.kind === "loading" ? <span role="status" aria-label="Loading the annual CTC" className="ac-shimmer inline-block h-6 w-28 rounded align-middle" /> : current ? money(current.annualCtc) : "—"}
      sub={current ? `From ${formatDate(current.effectiveFrom)}` : state.kind === "loading" ? "\u00a0" : "No salary recorded"}
    />
  );
}

/** Net pay by month (L1210-1211): hatched bars, the highest month solid. */
function NetPayTrend({ year }: { year: Summary[] }) {
  const values = year.map((s) => Math.max(0, Number(s.net)));
  const top = Math.max(...values, 1);
  const peak = values.indexOf(Math.max(...values));
  const few = year.length <= 6; // room for each bar's amount, and for wider bars
  return (
    <section aria-labelledby="trend-h" className={panel}>
      <div className="flex items-baseline gap-2">
        <h2 id="trend-h" className={panelHead}>
          Net pay trend
        </h2>
        <span className="text-[12px] text-ac-muted">
          {shortMonth(year[0]!.period).slice(0, 3)} – {shortMonth(year.at(-1)!.period)}
        </span>
      </div>
      <ul className="flex min-h-[140px] flex-1 gap-1.5" aria-label="Net pay by month">
        {year.map((s, i) => (
          <li key={s.lineId} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span className="sr-only">
              {runName(s)}: {money(s.net)}
            </span>
            {few && (
              <span aria-hidden="true" className={cn("text-[11px] font-medium text-ac-fg-2 tabular-nums", year.length > 3 && "max-[1100px]:hidden")}>
                {money(s.net)}
              </span>
            )}
            <span aria-hidden="true" className="flex w-full flex-1 items-end justify-center">
              <span
                className={cn("ac-grow-y rounded-[5px_5px_2px_2px]", few ? "w-[min(44px,70%)]" : "w-[min(22px,70%)]")}
                style={{
                  height: `${Math.max(4, (values[i]! / top) * 100)}%`,
                  background: i === peak ? "var(--ac-c2)" : "repeating-linear-gradient(135deg, var(--ac-c2) 0 2px, transparent 2px 5px)",
                }}
                title={money(s.net)}
              />
            </span>
            <span aria-hidden="true" className="text-[10px] text-ac-muted">
              {shortMonth(s.period).slice(0, 3)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Todo = { title: string; sub: string; done: boolean; action: string; href: string };

/** To do this year (L1212-1217, L2568-2572): the declaration, the regime, the proofs, the tax
 * statement and the year just ended's Form 16 (UX-D-020; D-81 (4)), each from its own read. Proofs
 * count on the old regime only (MyTaxProofs.regime). */
function ToDo({ api, taxYear, paidLastYear }: { api: ApiClient; taxYear: number; paidLastYear: boolean }) {
  const [decl] = useLoad(() => myDeclaration(api, taxYear), [api, taxYear]);
  const [proofs] = useLoad(() => myTaxProofs(api, taxYear), [api, taxYear]);
  const [certs] = useLoad(() => myTaxCertificates(api), [api]);
  const items: Todo[] = [];
  if (decl.kind === "ok") {
    const d = decl.data;
    const submitted = d.status === "submitted";
    items.push({
      title: submitted ? "Tax regime chosen" : "Choose your tax regime",
      sub: submitted ? `${d.values.regime === "old" ? "Old" : "New"} regime · submitted ${formatDate(d.submittedAt?.slice(0, 10))}` : "The new regime applies until you submit a declaration",
      done: submitted,
      action: "Review",
      href: "/me/payroll?tab=decl",
    });
    items.push({
      title: submitted ? "Investments declared" : d.status === "draft" ? "Declaration saved as a draft" : "Declare your investments",
      sub: submitted ? (d.editable ? "Submitted · you can still update it" : "Submitted") : d.status === "draft" ? "Submit it so payroll uses it" : "Not started",
      done: submitted,
      action: d.editable ? "Edit" : "View",
      href: "/me/payroll?tab=decl",
    });
  }
  if (proofs.kind === "ok" && proofs.data.regime === "old") {
    const p = progress(proofs.data.items);
    if (p.req > 0)
      items.push({
        title: "Submit investment proofs",
        sub: `${p.done} of ${p.req} submitted${proofs.data.proofsDue ? ` · due ${formatDate(proofs.data.proofsDue)}` : ""}`,
        done: p.done >= p.req,
        action: "Upload",
        href: "/me/payroll?tab=proofs",
      });
  }
  items.push({ title: `Tax statement for ${yearName(taxYear).replace("Tax year ", "")}`, sub: "The year's tax worked out from your declaration", done: true, action: "View", href: "/me/payroll?tab=stmt" });
  // The year just ended's certificate, once the read answers: ready once any part is issued.
  if (certs.kind === "ok") {
    const last = taxYear - 1;
    const issued = certs.data.filter((c) => c.taxYear === last);
    if (issued.length > 0 || paidLastYear)
      items.push({
        title: `${certificateForm(last)} for ${taxYearName(last)}`,
        sub: issued.length > 0 ? `Issued ${formatDate(issued.map((c) => c.issuedAt).sort().at(-1)!.slice(0, 10))}` : "Not issued yet · you'll be told when it's ready",
        done: issued.length > 0,
        action: issued.length > 0 ? "Download" : "View",
        href: "/me/payroll?tab=f16",
      });
  }
  const loading = decl.kind === "loading" || proofs.kind === "loading";
  items.sort((a, b) => Number(a.done) - Number(b.done)); // what is still to do comes first
  return (
    <section aria-labelledby="todo-h" className={panel}>
      <h2 id="todo-h" className={panelHead}>
        To do this year
      </h2>
      {loading ? (
        <LoadingRows rows={3} label="Loading your to-do list" />
      ) : (
        <ul className="grid gap-3">
          {items.map((t) => (
            <li key={t.title} className="flex items-center gap-3">
              <span aria-hidden="true" className={cn("grid size-7 shrink-0 place-items-center rounded-lg", t.done ? "bg-ac-success-soft text-ac-success" : "bg-ac-warning-soft text-ac-warning")}>
                {t.done ? <Check className="size-3.5" strokeWidth={2.2} /> : <CircleAlert className="size-3.5" strokeWidth={2.2} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-ac-fg">{t.title}</p>
                <p className="text-[12px] text-ac-muted">{t.sub}</p>
              </div>
              <Link href={t.href} aria-label={`${t.action}: ${t.title}`} className={cn(buttonClass, "h-7 px-2.5 text-[12px] font-semibold")}>
                {t.action}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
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
        <div className="flex items-center gap-2.5 border-b border-ac-border px-5 py-4 max-[899px]:border-b-0 max-[899px]:pb-1.5">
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
        {/* On a phone the months are a strip that scrolls sideways, so the payslip stays near the top. */}
        <ul data-strip className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-2 pt-1.5 pb-2 max-[899px]:flex max-[899px]:gap-1.5 max-[899px]:overflow-x-auto max-[899px]:[scrollbar-width:none]">
          {shownSlips.map((s) => {
            const on = s.lineId === selected;
            const tag = tagOf(s);
            return (
              <li key={s.lineId} className="mt-px first:mt-0 max-[899px]:mt-0 max-[899px]:flex-none">
                <Link
                  ref={on ? bringIntoStrip : undefined}
                  href={`/me/payroll/${s.lineId}`}
                  aria-current={on ? "page" : undefined}
                  className={cn(
                    "relative flex min-w-0 items-center gap-2.5 rounded-lg py-2 pr-1.5 pl-3 text-ac-fg max-[899px]:pr-3 outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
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
          {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG brand mark, which next/image does not optimise */}
          <img src="/brand/logo-mark-light.svg" alt="" width={40} height={40} className="size-10 shrink-0 dark:hidden" />
          {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG brand mark, which next/image does not optimise */}
          <img src="/brand/logo-mark-dark.svg" alt="" width={40} height={40} className="hidden size-10 shrink-0 dark:block" />
          <span className="flex flex-col leading-none">
            <span className="text-[18px] font-bold tracking-wide text-ac-logo-ink dark:text-ac-fg">ACUBE</span>
            <span className="mt-0.5 text-[9px] font-semibold tracking-[0.18em] text-ac-logo-sub dark:text-ac-muted">HRMS</span>
          </span>
        </div>
        <div className="grid gap-0.5 text-right max-sm:text-left">
          <h2 id="slip-h" className="text-[16px] font-semibold text-ac-fg">
            {title}
          </h2>
          <p className="text-[12px] text-ac-muted">{city ? `${company} · ${city}` : company}</p>
          <p className="flex flex-wrap items-center justify-end gap-2 text-[12px] text-ac-fg-2 max-sm:justify-start">
            Pay date {formatDate(p.payDate)}
            {p.held && <span className="rounded-md bg-ac-error-soft px-1.5 py-0.5 text-[11px] font-semibold text-ac-error">On hold: not paid to the bank</span>}
          </p>
          {/* UX-D-006's actions, at the top (IMP-426): in the footer they were a page's scroll away. */}
          <div role="group" aria-label="Payslip actions" className="mt-2 flex flex-wrap justify-end gap-2 max-sm:justify-start print:hidden">
            <button type="button" className={buttonClass} onClick={() => window.print()}>
              <Printer aria-hidden="true" className="size-3.5" />
              Print
            </button>
            <EmailToMe api={api} lineId={p.lineId} month={monthName(p.period)} />
            <DownloadPdf api={api} lineId={p.lineId} name={`Payslip_${fileStem(p)}.pdf`} />
          </div>
        </div>
      </header>
      {/* UX-D-003: the employee's facts in an auto-fit grid (150px, so nine take two rows). */}
      <div role="group" aria-label="Employee details">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] border-b border-ac-border px-3 py-1.5">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0 px-3 py-2">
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
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4 text-[13px]">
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
            <div key={k} className="grid min-w-0 content-start gap-0.5">
              <dt className="text-[12px] text-ac-muted">{k}</dt>
              <dd className={cn("font-medium break-words whitespace-pre-line", v ? "text-ac-fg" : "text-ac-muted")}>{shown(v)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </article>
  );
}

/** UX-D-006 (D-80 (8)): emails the person a link to sign in and open this payslip; the email holds
 * no pay details. The outcome is a toast; another ask within 10 minutes is refused (recently_sent). */
function EmailToMe({ api, lineId, month }: { api: ApiClient; lineId: string; month: string }) {
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    const r = await emailMyPayslipLink(api, lineId);
    setBusy(false);
    if (r.kind === "ok") return toasts.success({ title: "Link emailed", description: `We emailed you a link to sign in and open your ${month} payslip. The email holds no pay details.` });
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "conflict" && r.code === "recently_sent")
      return toasts.success({ title: "Already emailed", description: "The link was emailed a few minutes ago. Check your inbox, or ask again in 10 minutes." });
    toasts.error({ title: "Couldn't email the link", description: failMessage(r) });
  }
  return (
    <button type="button" className={buttonClass} onClick={go} aria-disabled={busy || undefined}>
      <Busy busy={busy} label="Emailing the link" icon={Mail} iconClassName="size-3.5">
        Email to me
      </Busy>
    </button>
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
