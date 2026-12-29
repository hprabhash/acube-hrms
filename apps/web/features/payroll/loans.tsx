"use client";
// The employee's loans and advances (LOAN-001, LOAN-002; IMP-109; Loans.dc.html, employee view;
// DESIGN_SPEC_LOANS.md). Every figure comes from the API (IMP-108): the rule in force (BR-LOAN-001
// open, provisional defaults), the limits, and each quote. The gratuity panels wait for IMP-110.
// Project additions, in the kit's tones: not-eligible chips, the statuses other than Closed, the
// empty history and cancelling a pending request.
import { useEffect, useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { CircleCheck, House, IndianRupee, Info, Layers, Plus, Receipt } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { buttonClass, cardClass, EmptyState, ErrorState, FormDialog, inputClass, LoadingRows, PageHeader, primaryClass, StatusPill } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { goToSignIn } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { saveFile } from "@/lib/save-file";
import { ScrollRegion } from "@/features/employees/employees";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Kpi, Kpis } from "./payroll-reports";
import { cancelLoan, myGratuity, myLoans, quoteLoan, requestLoan, type Loan, type LoanKind } from "./payroll-client";
import { GratuityEstimator, GratuityPanel, serviceWords, type MyGratuity } from "./gratuity";
import { money, monthName, paise, rupees, shortMonth } from "./payroll-logic";
import { Chip, Panel, Row, Segmented } from "./loan-parts";

type Mine = Schemas["MyLoans"];
type Rule = Schemas["LoanRule"];
type Quote = Schemas["LoanQuote"];

export const KIND_WORDS: Record<LoanKind, string> = { advance: "Salary advance", loan: "Personal loan" };
// Calculator and form presets (the design's chips), kept within the rule's range.
// D-81 (3): an advance is recovered over 1 to 3 months by default; the chips cover any range set.
const CHIPS: Record<LoanKind, number[]> = { advance: [1, 2, 3, 4, 6], loan: [6, 12, 18, 24] };
const DEFAULTS: Record<LoanKind, { amount: number; months: number }> = {
  advance: { amount: 30000, months: 3 },
  loan: { amount: 100000, months: 12 },
};
const STEP = 5000;

export const chips = (rule: Rule, kind: LoanKind) => {
  const r = kind === "advance" ? rule.advanceMonths : rule.loanMonths;
  return CHIPS[kind].filter((m) => m >= r.min && m <= r.max);
};
const wholeRupees = (v: string) => Number(v.split(".")[0]);
const years = (n: number) => `${n} year${n === 1 ? "" : "s"}`;
export const range = (l: { startPeriod?: string | null; endPeriod?: string | null }) =>
  l.startPeriod ? `${shortMonth(l.startPeriod)} – ${l.endPeriod ? shortMonth(l.endPeriod) : "…"}` : "";
const service = (months: number) => {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y && years(y), m && `${m} month${m === 1 ? "" : "s"}`].filter(Boolean).join(" ") || "less than a month";
};

const STATUS: Record<Loan["status"], [string, string]> = {
  pending: ["pending", "Pending"],
  active: ["active", "Active"],
  closed: ["closed", "Closed"],
  rejected: ["rejected", "Rejected"],
  cancelled: ["cancelled", "Cancelled"],
};
export const loanPill = (s: Loan["status"]) => <StatusPill status={STATUS[s][0]} label={STATUS[s][1]} />;

function reasonWords(p: Schemas["LoanProduct"], rule: Rule): string | null {
  switch (p.reason) {
    case "no_pay":
      return "Needs a paid payslip";
    case "service":
      return `Needs ${years(rule.loanMinServiceYears)} of service`;
    case "open":
      return "One already open";
    case "off":
      return "Not offered";
    default:
      return null;
  }
}

export function loanRefusal(f: Fail): string {
  if (f.kind === "conflict") {
    switch (f.code) {
      case "loan_open":
        return "You already have one open. Close it before asking for another.";
      case "not_eligible":
        return "You are not eligible for this yet.";
      case "product_off":
        return "Your company does not offer this now.";
      case "not_pending":
        return "Only a request payroll has not decided can be cancelled.";
      case "no_employee_record":
        return "Loans and advances need an employee record, and your account has none.";
    }
  }
  if (f.kind === "invalid") {
    if (f.fields.principal) return "Check the amount: it is above the limit or not a valid amount.";
    if (f.fields.months) return "Choose a recovery period within the policy.";
    if (f.fields.purpose) return "Say what it is for, in 3 to 300 characters.";
  }
  return failMessage(f);
}

/** The products the company offers (IMP-164: personal loans are off by default). */
export const offeredKinds = (m: Mine): LoanKind[] => (["advance", "loan"] as const).filter((k) => m[k].offered);

/** "one month's net pay", or the company's share of it (IMP-164). */
export const advanceShare = (rule: Rule) =>
  rule.advanceNetPercent === 100 ? "one month's net pay" : `${rule.advanceNetPercent}% of a month's net pay`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Load = { kind: "loading" } | Result<Mine>;
type Preset = { kind: LoanKind; amount?: number; months: number };

export function MyLoans({ api }: { api: ApiClient }) {
  const [state, setState] = useState<Load>({ kind: "loading" });
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState<Preset | null>(null);
  const [gratuity, setGratuity] = useState<{ kind: "loading" } | Result<MyGratuity>>({ kind: "loading" });

  // Gratuity is read apart from the loans, so one failing leaves the other on screen (IMP-110).
  useEffect(() => {
    let live = true;
    void myGratuity(api).then((r) => {
      if (!live) return;
      if (r.kind === "signed_out") goToSignIn();
      else setGratuity(r);
    });
    return () => {
      live = false;
    };
  }, [api]);

  useEffect(() => {
    let live = true;
    void myLoans(api).then((r) => {
      if (!live) return;
      if (r.kind === "signed_out") goToSignIn();
      else setState(r);
    });
    return () => {
      live = false;
    };
  }, [api, version]);
  const reload = () => setVersion((n) => n + 1);

  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading your loans" />;
  if (state.kind === "conflict" && state.code === "no_employee_record")
    return <EmptyState title="No loans for this account">{loanRefusal(state)}</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const d = state.data;
  const active = d.loans.filter((l) => l.status === "active");
  const outstanding = active.reduce((s, l) => s + paise(l.outstanding), 0n);
  const any = d.advance.available || d.loan.available;
  const kinds = offeredKinds(d);
  const defaultKind: LoanKind = d.advance.available || (!d.loan.available && d.advance.offered) ? "advance" : "loan";
  const askWords = kinds.length === 2 ? "Request advance or loan" : kinds[0] === "loan" ? "Request a loan" : "Request an advance";

  async function cancel(l: Loan) {
    const r = await cancelLoan(api, l.id);
    if (r.kind === "ok") {
      toasts.success({ title: `Request ${l.number} cancelled` });
      reload();
    } else if (r.kind === "signed_out") goToSignIn();
    else toasts.error({ title: "Couldn't cancel the request", description: loanRefusal(r) });
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Loans & gratuity"
        description="Salary advances and employee loans, with a gratuity estimate based on your service."
        actions={
          <button type="button" className={primaryClass} disabled={!any} onClick={() => setForm({ kind: defaultKind, months: DEFAULTS[defaultKind].months })}>
            <Plus aria-hidden="true" className="size-4" />
            {askWords}
          </button>
        }
        stats={
          <Kpis label="Loans at a glance" stats inHeader>
            <Kpi
              label="Advance you can take"
              value={d.advance.offered && d.netPay ? money(d.advance.limit) : "—"}
              detail={
                !d.advance.offered
                  ? "Not offered by your company"
                  : d.advance.reason === "no_pay"
                    ? "After your first paid payslip"
                    : d.advance.reason === "open"
                      ? "An advance is open"
                      : capital(advanceShare(d.rule))
              }
            />
            {d.loan.offered && (
              <Kpi
                label="Personal loan limit"
                value={money(d.loan.limit)}
                detail={`Eligible after ${years(d.rule.loanMinServiceYears)} of service${d.loan.reason === "service" ? "" : " · you qualify"}`}
              />
            )}
            <Kpi
              label="Outstanding"
              value={money(rupees(outstanding))}
              detail={active.length ? `${active.length} being recovered through payroll` : "No loans being recovered"}
            />
            <Kpi
              label="Gratuity earned"
              value={gratuity.kind === "ok" ? money(gratuity.data.accrued) : "—"}
              detail={gratuity.kind === "ok" ? `${serviceWords(gratuity.data.serviceYears, gratuity.data.serviceMonths)} of service` : "Gratuity could not be read"}
            />
          </Kpis>
        }
      />

      <div className="grid items-start gap-5 min-[1181px]:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Borrow mine={d} activeCount={active.length} onRequest={(kind) => setForm({ kind, months: DEFAULTS[kind].months })} />
          {kinds.length > 0 && <Planner api={api} mine={d} onRequest={(p) => setForm(p)} />}
          <History loans={d.loans} onCancel={cancel} />
          <GoodToKnow rule={d.rule} kinds={kinds} />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <GratuityPanel state={gratuity} />
          {gratuity.kind === "ok" && <GratuityEstimator api={api} gratuity={gratuity.data} />}
        </div>
      </div>

      {form && (
        <RequestForm
          api={api}
          mine={d}
          preset={form}
          onClose={() => setForm(null)}
          onDone={(l) => {
            setForm(null);
            toasts.success({ title: "Request submitted", description: `${KIND_WORDS[l.kind]} · ${money(l.principal)}. Payroll will review it.` });
            reload();
          }}
        />
      )}
    </div>
  );
}

// ---- Panels ----

function Borrow({ mine, activeCount, onRequest }: { mine: Mine; activeCount: number; onRequest: (k: LoanKind) => void }) {
  const r = mine.rule;
  const rate = r.annualRateBp / 100;
  const all: { kind: LoanKind; icon: ReactNode; tone: string; who: string; limit: string; sub: string; facts: [string, string][]; button: string }[] = [
    {
      kind: "advance",
      icon: <IndianRupee aria-hidden="true" className="size-[18px]" />,
      tone: "bg-ac-info-soft text-ac-info",
      who: "For short-term needs",
      limit: mine.netPay ? money(mine.advance.limit) : "—",
      sub: capital(advanceShare(r)),
      facts: [
        ["Interest", "Interest-free"],
        ["Recovery", `${r.advanceMonths.min} to ${r.advanceMonths.max} months`],
        ["Approval", "Payroll"],
      ],
      button: "Request advance",
    },
    {
      kind: "loan",
      icon: <House aria-hidden="true" className="size-[18px]" />,
      tone: "bg-ac-primary-soft text-ac-primary-soft-fg",
      who: "For larger expenses",
      limit: money(mine.loan.limit),
      sub: `After ${years(r.loanMinServiceYears)} of service`,
      facts: [
        ["Interest", `None up to ${money(r.interestFreeUpTo)} · ${rate}% a year above`],
        ["Recovery", `Up to ${r.loanMonths.max} months`],
        ["Approval", "Payroll"],
      ],
      button: "Request loan",
    },
  ];
  const cards = all.filter((c) => mine[c.kind].offered);
  return (
    <Panel
      id="loans-borrow-h"
      title="What you can borrow"
      sub={
        mine.netPay
          ? `Based on your net pay of ${money(mine.netPay)} and ${service(mine.serviceMonths)} of service`
          : `Your first paid payslip sets the advance limit · ${service(mine.serviceMonths)} of service`
      }
      side={<Chip tone={activeCount ? "neu" : "ok"}>{activeCount ? `${activeCount} being recovered` : "No active loans"}</Chip>}
    >
      {cards.length === 0 && (
        <p className="px-[18px] pt-4 pb-[18px] text-[13px] text-ac-muted">Your company does not offer loans or advances at the moment.</p>
      )}
      <div className={cn("grid gap-3.5 px-[18px] pt-4 pb-[18px] min-[761px]:grid-cols-2", cards.length === 0 && "hidden")}>
        {cards.map((c) => {
          const p = c.kind === "advance" ? mine.advance : mine.loan;
          const why = reasonWords(p, r);
          return (
            <div key={c.kind} className="flex flex-col gap-3.5 rounded-xl border border-ac-border p-4">
              <div className="flex items-start gap-3">
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-[10px]", c.tone)}>{c.icon}</span>
                <div className="grid min-w-0 flex-1">
                  <h3 className="text-[14px] font-semibold text-ac-fg">{KIND_WORDS[c.kind]}</h3>
                  <p className="text-[12px] text-ac-muted">{c.who}</p>
                </div>
                <Chip tone={why ? "warn" : "ok"}>{why ?? "Eligible"}</Chip>
              </div>
              <div className="rounded-[10px] bg-ac-surface-2 px-3.5 py-3">
                <p className="text-[11.5px] text-ac-muted">Up to</p>
                <p className="text-[24px] leading-tight font-bold text-ac-fg tabular-nums">{c.limit}</p>
                <p className="text-[12px] text-ac-fg-2">{c.sub}</p>
              </div>
              <dl className="grid gap-1.5 text-[12.5px]">
                {c.facts.map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <dt className="text-ac-muted">{k}</dt>
                    <dd className="text-right font-medium text-ac-fg">{v}</dd>
                  </div>
                ))}
              </dl>
              <button type="button" className={cn(buttonClass, "mt-auto h-9 w-full justify-center")} disabled={!p.available} onClick={() => onRequest(c.kind)}>
                <Plus aria-hidden="true" className="size-4" />
                {c.button}
              </button>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/** The quote for a plan, fetched after the controls settle: null while asking; a refusal keeps
 * its reason (Codex review, IMP-109), and `retry` asks again. */
function useQuote(api: ApiClient, kind: LoanKind, amount: number | null, months: number | null) {
  const [q, setQ] = useState<{ key: string; quote: Quote | null; fail?: Fail } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${kind}:${amount}:${months}:${attempt}`;
  useEffect(() => {
    if (!amount || !months) return;
    let live = true;
    const t = setTimeout(() => {
      void quoteLoan(api, kind, `${amount}.00`, months).then((r) => {
        if (!live) return;
        if (r.kind === "ok") setQ({ key, quote: r.data });
        else if (r.kind === "signed_out") goToSignIn();
        else setQ({ key, quote: null, fail: r });
      });
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [api, kind, amount, months, key]);
  const now = q && q.key === key ? q : null;
  return { quote: now?.quote ?? null, fail: now?.fail ?? null, retry: () => setAttempt((n) => n + 1) };
}

function maxFor(mine: Mine, kind: LoanKind) {
  const limit = wholeRupees(kind === "advance" ? mine.advance.limit : mine.loan.limit);
  return Math.max(STEP, Math.floor(limit / STEP) * STEP);
}

function Planner({ api, mine, onRequest }: { api: ApiClient; mine: Mine; onRequest: (p: Preset) => void }) {
  const kinds = offeredKinds(mine);
  const first = kinds[0] ?? "advance";
  const [kind, setKind] = useState<LoanKind>(first);
  const max = maxFor(mine, kind);
  const [amount, setAmount] = useState(Math.min(DEFAULTS[first].amount, maxFor(mine, first)));
  const [months, setMonths] = useState(DEFAULTS[first].months);
  const quoted = useQuote(api, kind, amount, months);
  const q = quoted.quote;
  const share = q?.sharePct ?? null;
  const over = share !== null && share > mine.rule.shareGuidelinePct;
  const product = kind === "advance" ? mine.advance : mine.loan;
  const amountId = useId();

  function choose(k: LoanKind) {
    setKind(k);
    setAmount(Math.min(DEFAULTS[k].amount, maxFor(mine, k)));
    setMonths(DEFAULTS[k].months);
  }

  return (
    <Panel id="loans-plan-h" title="Plan a loan" sub="See the monthly deduction and your take-home before you apply">
      <div className="grid min-[761px]:grid-cols-2">
        <div className="flex flex-col gap-5 border-ac-border px-5 py-[18px] max-[760px]:border-b min-[761px]:border-r">
          <div className="grid gap-2">
            <span className="text-[12.5px] font-medium text-ac-fg-2">Type</span>
            {kinds.length > 1 ? (
              <Segmented label="Loan type" value={kind} options={kinds.map((k) => [k, KIND_WORDS[k]] as [LoanKind, string])} onChange={choose} />
            ) : (
              <span className="text-[13px] font-semibold text-ac-fg">{KIND_WORDS[kind]}</span>
            )}
          </div>
          <div className="grid gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={amountId} className="text-[12.5px] font-medium text-ac-fg-2">
                Amount
              </label>
              <span className="text-[15px] font-bold text-ac-fg tabular-nums">{money(`${amount}.00`)}</span>
            </div>
            <input
              id={amountId}
              type="range"
              min={STEP}
              max={max}
              step={STEP}
              value={Math.min(amount, max)}
              onChange={(e) => setAmount(Number(e.target.value))}
              aria-valuetext={money(`${amount}.00`)}
              className="h-[18px] w-full cursor-pointer accent-ac-primary"
            />
            <div className="flex justify-between text-[11.5px] text-ac-muted tabular-nums">
              <span>{money(`${STEP}.00`)}</span>
              <span>{money(`${max}.00`)}</span>
            </div>
          </div>
          <div className="grid gap-2">
            <span className="text-[12.5px] font-medium text-ac-fg-2">Recover over</span>
            <RadioGroup aria-label="Tenure" className="grid grid-cols-4 gap-2">
              {chips(mine.rule, kind).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={months === m}
                  onClick={() => setMonths(m)}
                  className={cn(
                    "h-8 rounded-lg border border-ac-border-strong bg-ac-card px-1 text-[12.5px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    months === m && "border-ac-primary bg-ac-primary-soft font-semibold text-ac-primary-soft-fg",
                  )}
                >
                  {m === 1 ? "1 month" : `${m} months`}
                </button>
              ))}
            </RadioGroup>
          </div>
        </div>
        <div className="flex flex-col gap-2.5 bg-ac-surface-2 px-5 py-[18px]" aria-live="polite">
          <p className="text-[12.5px] font-medium text-ac-fg-2">Monthly deduction</p>
          {quoted.fail && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-[12.5px] text-ac-error">
              {loanRefusal(quoted.fail)}
              <button type="button" className={cn(buttonClass, "h-7 px-2 text-[12px]")} onClick={quoted.retry}>
                Try again
              </button>
            </p>
          )}
          <p className="text-ac-fg">
            <span className="text-[30px] leading-tight font-bold tabular-nums">{q ? money(q.instalment) : "—"}</span>
            <span className="text-[13px] text-ac-muted"> / month</span>
          </p>
          {share !== null && (
            <div className="grid gap-1.5">
              <div className="h-1.5 overflow-hidden rounded-full bg-ac-card shadow-[inset_0_0_0_1px_var(--color-ac-border)]">
                <div className={cn("h-full rounded-full transition-[width] duration-(--duration-slow) ease-(--ease-out) motion-reduce:transition-none", over ? "bg-ac-warning" : "bg-ac-primary")} style={{ width: `${Math.min(100, share)}%` }} />
              </div>
              <p className={cn("text-[12px]", over ? "text-ac-warning" : "text-ac-muted")}>
                {`${share}% of your monthly net pay${over ? ` · above the ${mine.rule.shareGuidelinePct}% guideline` : ""}`}
              </p>
            </div>
          )}
          <dl className="mt-1 grid gap-2 text-[12.5px]">
            {mine.netPay && q && <Row k="Take-home after deduction" v={money(rupees(paise(mine.netPay) - paise(q.instalment)))} />}
            {q && <Row k="Deducted" v={range(q)} />}
            {q && <Row k="Interest" v={paise(q.interest) ? money(q.interest) : <span className="text-ac-success">None</span>} />}
            {q && <Row k="Total repaid" v={money(q.totalRepayable)} />}
          </dl>
          <button type="button" className={cn(primaryClass, "mt-2 self-center")} disabled={!product.available} onClick={() => onRequest({ kind, amount, months })}>
            {kind === "advance" ? "Request this advance" : "Request this loan"}
          </button>
        </div>
      </div>
    </Panel>
  );
}

function History({
  loans,
  onCancel,
  title = "Loan history",
  sub = "Advances and loans recovered through payroll",
}: {
  loans: readonly Loan[];
  onCancel: (l: Loan) => void;
  title?: string;
  sub?: string;
}) {
  const [schedule, setSchedule] = useState<Loan | null>(null);
  const headId = useId();
  return (
    <section aria-labelledby={headId} className={cn(cardClass, "overflow-hidden shadow-xs")}>
      <div className="grid gap-0.5 px-[18px] pt-3.5 pb-3">
        <h2 id={headId} className="text-[15px] font-semibold text-ac-fg">
          {title}
        </h2>
        <p className="text-[12.5px] text-ac-muted">{sub}</p>
      </div>
      {loans.length === 0 ? (
        <div className="border-t border-ac-border px-4 py-8 text-center">
          <p className="text-[13px] font-semibold text-ac-fg">No advances or loans yet</p>
          <p className="mt-1 text-[12.5px] text-ac-muted">Requests you make appear here, with what payroll has recovered.</p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table aria-label="Loan history" className="w-full min-w-[640px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-y border-ac-border bg-ac-surface-2 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                  <th scope="col" className="px-4 py-2 font-semibold">
                    Loan
                  </th>
                  <th scope="col" className="w-[100px] px-3 py-2 text-right font-semibold">
                    Amount
                  </th>
                  <th scope="col" className="w-[90px] px-3 py-2 text-right font-semibold">
                    EMI
                  </th>
                  <th scope="col" className="px-3 py-2 font-semibold">
                    Recovered
                  </th>
                  <th scope="col" className="w-[120px] px-3 py-2 font-semibold">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {loans.map((l) => {
                  const pct = paise(l.totalRepayable) ? Number((paise(l.recovered) * 100n) / paise(l.totalRepayable)) : 0;
                  return (
                    <tr key={l.id} className="border-b border-ac-border last:border-b-0">
                      <th scope="row" className="px-4 py-2.5 font-normal">
                        <span className="flex items-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "grid size-8 shrink-0 place-items-center rounded-lg text-[11px] font-bold",
                              l.kind === "advance" ? "bg-ac-info-soft text-ac-info" : "bg-ac-primary-soft text-ac-primary-soft-fg",
                            )}
                          >
                            {l.kind === "advance" ? "SA" : "PL"}
                          </span>
                          <span className="grid">
                            <span className="font-semibold text-ac-fg">{KIND_WORDS[l.kind]}</span>
                            <span className="text-[12px] text-ac-muted">{l.number}</span>
                            {l.status === "rejected" && l.decisionReason && <span className="text-[12px] text-ac-muted">Reason: {l.decisionReason}</span>}
                          </span>
                        </span>
                      </th>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(l.principal)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money(l.instalment)}</td>
                      <td className="px-3 py-2.5">
                        {l.status === "active" || l.status === "closed" ? (
                          <span className="grid gap-1">
                            <span className="flex justify-between gap-3">
                              <span className="text-[13px] font-semibold text-ac-fg tabular-nums">{`${l.recoveries}/${l.months}`}</span>
                              <span className="text-[11.5px] text-ac-muted">{range(l)}</span>
                            </span>
                            <span className="h-1 overflow-hidden rounded-full bg-ac-surface-2">
                              <span className="block h-full rounded-full bg-ac-primary transition-[width] duration-(--duration-slow) ease-(--ease-out) motion-reduce:transition-none" style={{ width: `${pct}%` }} />
                            </span>
                            <span className="text-[11.5px] text-ac-muted">
                              {money(l.recovered)} recovered{l.status === "active" ? ` · ${money(l.outstanding)} left` : ""}
                              {l.settleReason && l.status === "active" ? " · settling next run" : ""}
                            </span>
                          </span>
                        ) : (
                          <span className="text-[12px] text-ac-muted">{l.status === "pending" ? "Not started" : "—"}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="flex flex-wrap items-center gap-2">
                          {loanPill(l.status)}
                          {l.schedule.length > 0 && l.status !== "rejected" && l.status !== "cancelled" && (
                            <button
                              type="button"
                              aria-label={`Repayment schedule of ${l.number}`}
                              className={cn(buttonClass, "h-7 px-2 text-[12px]")}
                              onClick={() => setSchedule(l)}
                            >
                              Schedule
                            </button>
                          )}
                          {l.status === "pending" && (
                            <button type="button" aria-label={`Cancel request ${l.number}`} className={cn(buttonClass, "h-7 px-2 text-[12px]")} onClick={() => onCancel(l)}>
                              Cancel request
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">{`Showing ${loans.length} of ${loans.length}`}</p>
        </>
      )}
      {schedule && <ScheduleDialog loan={schedule} onClose={() => setSchedule(null)} />}
    </section>
  );
}

/** A loan's schedule as CSV: one row a month, amounts in rupees with paise (Z-25a). */
export function scheduleCsv(l: Loan): string {
  const lines = ["Month,Due,Opening balance,Interest,Principal,Instalment,Closing balance"];
  for (const r of l.schedule) lines.push([r.month, r.period ?? "", r.opening, r.interest, r.principal, r.instalment, r.closing].join(","));
  return lines.join("\r\n") + "\r\n";
}

/** The repayment schedule (Z-25a; owner decision D-17 (4)): each instalment pays the month's interest
 * on the balance, then principal; settling early charges interest only up to the repayment date. */
function ScheduleDialog({ loan, onClose }: { loan: Loan; onClose: () => void }) {
  const th = "px-3 py-2 text-right font-semibold";
  const td = "px-3 py-2 text-right tabular-nums";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[720px]">
        <DialogTitle>Repayment schedule of {loan.number}</DialogTitle>
        <DialogDescription>
          {loan.annualRateBp > 0
            ? `Interest at ${loan.annualRateBp / 100}% a year on the reducing balance: each instalment pays the month's interest, then principal. Repaying early charges interest only up to the repayment date.`
            : "Interest-free: each instalment repays principal. The last instalment is what is left."}
        </DialogDescription>
        <ScrollRegion label="Repayment schedule table">
          <table aria-label="Repayment schedule" className="w-full min-w-[640px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-y border-ac-border bg-ac-surface-2 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                <th scope="col" className="px-3 py-2 font-semibold">
                  Month
                </th>
                <th scope="col" className={th}>
                  Opening balance
                </th>
                <th scope="col" className={th}>
                  Interest
                </th>
                <th scope="col" className={th}>
                  Principal
                </th>
                <th scope="col" className={th}>
                  Instalment
                </th>
                <th scope="col" className={th}>
                  Closing balance
                </th>
              </tr>
            </thead>
            <tbody>
              {loan.schedule.map((r) => (
                <tr key={r.month} className="border-b border-ac-border last:border-b-0">
                  <th scope="row" className="px-3 py-2 font-normal">
                    {r.period ? shortMonth(r.period) : `Month ${r.month}`}
                  </th>
                  <td className={td}>{money(r.opening)}</td>
                  <td className={td}>{money(r.interest)}</td>
                  <td className={td}>{money(r.principal)}</td>
                  <td className={td}>{money(r.instalment)}</td>
                  <td className={td}>{money(r.closing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
        <div className="flex justify-end">
          <button
            type="button"
            className={buttonClass}
            onClick={() => saveFile(`${loan.number}-schedule.csv`, new Blob([scheduleCsv(loan)], { type: "text/csv;charset=utf-8" }))}
          >
            Download (CSV)
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function GoodToKnow({ rule, kinds }: { rule: Rule; kinds: LoanKind[] }) {
  const both = kinds.length === 2;
  const items: [ReactNode, string, string][] = [
    [<Receipt key="i" aria-hidden="true" className="size-4" />, "Recovered from salary", "Instalments are deducted in each monthly payroll run, starting with the run of the month it is approved."],
    [
      <Layers key="i" aria-hidden="true" className="size-4" />,
      "One at a time",
      both
        ? "You can have one advance and one loan open at once. Close one before taking another."
        : `You can have one ${kinds[0] === "loan" ? "loan" : "advance"} open at once. Close it before taking another.`,
    ],
    [<CircleCheck key="i" aria-hidden="true" className="size-4" />, "Pay off early, no charge", "Ask payroll to settle the balance in one go from your next salary; interest not yet due is waived."],
    [
      <Info key="i" aria-hidden="true" className="size-4" />,
      "Tax on cheap loans",
      `Loans above ${money(rule.interestFreeUpTo)} at a concessional rate can be a taxable perquisite; payroll does not yet compute it.`,
    ],
  ].filter((_, i) => i < 3 || kinds.includes("loan")) as [ReactNode, string, string][];
  return (
    <Panel id="loans-faq-h" title="Good to know" sub={`Provisional loan policy, from ${rule.effectiveFrom.slice(0, 4)}`}>
      <ul className="grid min-[761px]:grid-cols-2">
        {items.map(([icon, title, text], i) => (
          <li key={title} className={cn("flex gap-3 border-ac-border px-[18px] py-3.5", i < 2 && "min-[761px]:border-b", i % 2 === 0 && "min-[761px]:border-r", i < 3 && "max-[760px]:border-b")}>
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-ac-surface-2 text-ac-fg-2">{icon}</span>
            <span className="grid gap-0.5">
              <span className="text-[13px] font-semibold text-ac-fg">{title}</span>
              <span className="text-[12px] text-ac-muted">{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// ---- The request ----

function RequestForm({ api, mine, preset, onClose, onDone }: { api: ApiClient; mine: Mine; preset: Preset; onClose: () => void; onDone: (l: Loan) => void }) {
  const [kind, setKind] = useState<LoanKind>(preset.kind);
  const [amount, setAmount] = useState(preset.amount ? String(preset.amount) : "");
  const [months, setMonths] = useState<number | null>(preset.months);
  const [purpose, setPurpose] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const amountId = useId();
  const purposeId = useId();
  const rule = mine.rule;
  const kinds = offeredKinds(mine);
  const n = /^\d+$/.test(amount.trim()) ? Number(amount.trim()) : null;
  const span = kind === "advance" ? rule.advanceMonths : rule.loanMonths;

  const errors: Record<string, string> = {};
  if (!amount.trim()) errors.amount = "Amount is required.";
  else if (!n) errors.amount = "Enter a whole number of rupees, more than zero.";
  else if (kind === "advance" && mine.netPay && paise(`${n}.00`) > paise(mine.advance.limit))
    errors.amount = `Advances are limited to ${advanceShare(rule)} (${money(mine.advance.limit)}).`;
  else if (kind === "loan" && paise(`${n}.00`) > paise(mine.loan.limit)) errors.amount = `Loans are limited to ${money(mine.loan.limit)}.`;
  if (months === null) errors.months = "Recover over is required.";
  else if (months > span.max || months < span.min)
    errors.months = kind === "advance" ? `Advances are recovered within ${span.max} months.` : `Loans are recovered over ${span.min} to ${span.max} months.`;
  if (!purpose.trim()) errors.purpose = "Purpose is required.";
  else if (purpose.trim().length < 3) errors.purpose = "Say what it is for, in at least 3 characters.";

  const q = useQuote(api, kind, errors.amount ? null : n, errors.months ? null : months).quote;
  const perquisite = kind === "loan" && n !== null && paise(`${n}.00`) > paise(rule.perquisiteThreshold);
  const note =
    (q
      ? `About ${money(q.instalment)} a month for ${q.months} months, starting from the ${monthName(q.startPeriod)} payroll run once approved.`
      : "Recovered in equal monthly instalments from salary, as per the loan policy.") +
    (perquisite ? " Loans above the exempt limit at a concessional rate can be a taxable perquisite: the interest you save may be added to your taxable salary." : "");

  async function submit() {
    setTried(true);
    setProblem(null);
    if (Object.keys(errors).length || n === null || months === null) return;
    setBusy(true);
    const r = await requestLoan(api, { kind, principal: `${n}.00`, months, purpose: purpose.trim() });
    setBusy(false);
    if (r.kind === "ok") onDone(r.data);
    else if (r.kind === "signed_out") goToSignIn();
    else setProblem(loanRefusal(r));
  }

  const err = (k: string) =>
    tried && errors[k] ? (
      <p role="alert" className="text-[12px] text-ac-error">
        {errors[k]}
      </p>
    ) : null;
  const req = <span className="text-ac-error"> *</span>;

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={kinds.length === 2 ? "Request an advance or loan" : `Request ${kind === "advance" ? "an advance" : "a loan"}`}
      description="Reviewed by payroll"
      submitLabel="Submit request"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      {kinds.length === 2 && (
        <div className="grid gap-1.5">
          <span className="text-[13px] font-semibold text-ac-fg">Type{req}</span>
          <Segmented
            label="Type"
            value={kind}
            options={kinds.map((k) => [k, KIND_WORDS[k]] as [LoanKind, string])}
            onChange={(k) => {
              setKind(k);
              setMonths(DEFAULTS[k].months);
            }}
          />
        </div>
      )}
      <div className="grid gap-1.5 sm:w-1/2">
        <label htmlFor={amountId} className="text-[13px] font-semibold text-ac-fg">
          Amount{req}
        </label>
        <span className="relative">
          <input
            id={amountId}
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={tried && errors.amount ? true : undefined}
            className={cn(inputClass, "pr-8 tabular-nums", tried && errors.amount && "border-ac-error")}
          />
          <span aria-hidden="true" className="absolute top-1/2 right-3 -translate-y-1/2 text-[13px] text-ac-muted">
            ₹
          </span>
        </span>
        {err("amount")}
      </div>
      <div className="grid gap-1.5">
        <span className="text-[13px] font-semibold text-ac-fg">Recover over{req}</span>
        <Segmented label="Recover over" value={months} options={chips(rule, kind).map((m) => [m, m === 1 ? "1 month" : `${m} months`] as [number, string])} onChange={setMonths} />
        {err("months")}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={purposeId} className="text-[13px] font-semibold text-ac-fg">
          Purpose{req}
        </label>
        <textarea
          id={purposeId}
          rows={3}
          maxLength={300}
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
          aria-invalid={tried && errors.purpose ? true : undefined}
          className={cn(inputClass, "h-auto py-2", tried && errors.purpose && "border-ac-error")}
        />
        {err("purpose")}
      </div>
      <p className="flex items-start gap-2 rounded-lg bg-ac-surface-2 px-3 py-2.5 text-[12.5px] text-ac-fg-2" aria-live="polite">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-muted" />
        {note}
      </p>
    </FormDialog>
  );
}


// ---- My payroll's Advance tab ----

const ADVANCE_WHY: Partial<Record<NonNullable<Schemas["LoanProduct"]["reason"]>, string>> = {
  open: "You have an advance open. You can ask for another once it is recovered or closed.",
  no_pay: "You can ask for an advance after your first paid payslip.",
  off: "Your company does not offer salary advances.",
};

/** My payroll's Advance tab (UX-D-014, UX-D-020; Payslips.dc.html L1572-1604; owner decision D-81 (3)):
 *  what the person may take (up to one month's last net pay, interest-free, over the company's
 *  months, 1 to 3 by default), the request (the Loans page's form, set to an advance) and their
 *  advances. Personal loans and gratuity stay on the Loans & gratuity page. */
export function MyAdvanceTab({ api }: { api: ApiClient }) {
  const [state, setState] = useState<Load>({ kind: "loading" });
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState<Preset | null>(null);
  useEffect(() => {
    let live = true;
    void myLoans(api).then((r) => {
      if (!live) return;
      if (r.kind === "signed_out") goToSignIn();
      else setState(r);
    });
    return () => {
      live = false;
    };
  }, [api, version]);
  const reload = () => setVersion((n) => n + 1);

  if (state.kind === "loading") return <LoadingRows rows={3} label="Loading your advances" />;
  if (state.kind === "conflict" && state.code === "no_employee_record")
    return <EmptyState title="No advances for this account">{loanRefusal(state)}</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const d = state.data;
  const r = d.rule.advanceMonths;
  const months = r.min === r.max ? `${r.min} month${r.min === 1 ? "" : "s"}` : `${r.min} to ${r.max} months`;
  const why = d.advance.available ? null : d.advance.offered ? (d.advance.reason && ADVANCE_WHY[d.advance.reason]) || reasonWords(d.advance, d.rule) : ADVANCE_WHY.off;
  const advances = d.loans.filter((l) => l.kind === "advance");

  async function cancel(l: Loan) {
    const res = await cancelLoan(api, l.id);
    if (res.kind === "ok") {
      toasts.success({ title: `Request ${l.number} cancelled` });
      reload();
    } else if (res.kind === "signed_out") goToSignIn();
    else toasts.error({ title: "Couldn't cancel the request", description: loanRefusal(res) });
  }

  return (
    // The history's table needs the full width: the request sits above it.
    <div className="grid min-w-0 gap-5">
      <section aria-labelledby="advance-h" className={cn(cardClass, "grid gap-3.5 px-5 py-[18px]")}>
        <div>
          <h2 id="advance-h" className="text-[15px] font-semibold text-ac-fg">
            Salary advance
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ac-muted">{`Up to ${d.rule.advanceNetPercent === 100 ? "one month's" : `${d.rule.advanceNetPercent}% of one month's`} last net pay, interest-free, recovered from your salary over ${months}. Payroll approves it; it is paid outside the payroll run.`}</p>
        </div>
        {d.advance.offered && (
          <div>
            <p className="text-[12px] text-ac-muted">You can ask for</p>
            <p className="text-[24px] font-bold tracking-[-.01em] text-ac-fg tabular-nums">{d.netPay ? money(d.advance.limit) : "—"}</p>
          </div>
        )}
        {why && (
          <p role="note" className="flex items-start gap-2 rounded-lg bg-ac-surface-2 px-3 py-2 text-[13px] text-ac-fg-2">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-muted" />
            {why}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={primaryClass} disabled={!d.advance.available} onClick={() => setForm({ kind: "advance", months: Math.min(Math.max(DEFAULTS.advance.months, r.min), r.max) })}>
            <Plus aria-hidden="true" className="size-4" />
            Request an advance
          </button>
          <Link href="/loans" className="text-[13px] font-medium text-ac-link underline-offset-2 hover:underline">
            All loans and gratuity
          </Link>
        </div>
      </section>
      <History loans={advances} onCancel={cancel} title="Your advances" sub="Recovered from your salary, a month at a time" />
      {form && (
        <RequestForm
          api={api}
          mine={d}
          preset={form}
          onClose={() => setForm(null)}
          onDone={(l) => {
            setForm(null);
            toasts.success({ title: "Request submitted", description: `${KIND_WORDS[l.kind]} · ${money(l.principal)}. Payroll will review it.` });
            reload();
          }}
        />
      )}
    </div>
  );
}
