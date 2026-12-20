"use client";
// The employee's income-tax declaration (TAX-001, TAX-003; IMP-106; Payslips.dc.html tab
// "Declaration", L1373-1488): the regime cards with the year's estimated tax under each, the
// six-step Form 124 and a sticky footer. The API computes every figure (IMP-105); this screen
// only adds the amounts typed for display. Added to the design (TAX-001, TAX-003): the status
// line, "Submit to payroll" and the window. Not built: the PF contribution card (voluntary PF)
// and proofs (TAX-002).
import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Info, Lock } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import {
  buttonClass,
  cardClass,
  EmptyState,
  ErrorState,
  LoadingRows,
  primaryClass,
} from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate } from "@/features/employees/employees";
import {
  myDeclaration,
  myTaxEstimate,
  runRefusal,
  saveMyDeclaration,
  submitMyDeclaration,
  type TaxDeclaration,
  type TaxDeclarationValues,
  type TaxEstimate,
} from "./payroll-client";
import { money, paise, rupees } from "./payroll-logic";

type V = TaxDeclarationValues;
type C80 = keyof V["section80C"];

export const ITEMS_80C: { key: C80; label: string; hint?: string }[] = [
  { key: "fixedDeposit", label: "5-year fixed deposit in a scheduled bank" },
  {
    key: "tuition",
    label: "Children's tuition fees",
    hint: "Up to 2 children",
  },
  { key: "nsc", label: "National Savings Certificate (NSC)" },
  { key: "nss", label: "National Savings Scheme (NSS)" },
  { key: "postOffice", label: "Post Office savings scheme" },
  { key: "infraBonds", label: "Infrastructure bonds" },
  { key: "nscInterest", label: "Interest on NSC reinvested" },
  { key: "lifeInsurance", label: "Life insurance premium" },
  { key: "elss", label: "Mutual funds (ELSS)" },
  { key: "nhb", label: "NHB scheme" },
  { key: "homePrincipal", label: "Principal repayment on housing loan" },
  { key: "ppf", label: "Public Provident Fund (PPF)" },
  { key: "pension80ccc", label: "80CCC · Contribution to pension fund" },
];
type Other = Required<V["otherDeductions"]>;
type OtherAmount = "d80dSelf" | "d80dParents" | "d80dd" | "d80ddb" | "d80e" | "d80g" | "nps";
type OtherFlag = "d80dParentsSenior" | "d80ddSevere" | "d80ddbSenior";
const COUNTED = "Counted in the estimate and TDS, within the limit your payroll team configures";
/** The old-regime deductions besides 80C (Z-21): the Income-tax Act 2025's sections, shown by their
 *  familiar 1961 numbers. The limits are the payroll adviser's (Payroll › Settings › Statutory
 *  rules); a flag picks a higher limit. */
export const OTHER: {
  key: OtherAmount;
  code: string;
  label: string;
  hint: string;
  flag?: { key: OtherFlag; label: string };
}[] = [
  {
    key: "d80dSelf",
    code: "80D",
    label: "Health insurance for yourself, spouse and children",
    hint: COUNTED,
  },
  {
    key: "d80dParents",
    code: "80D",
    label: "Health insurance for your parents",
    hint: COUNTED,
    flag: { key: "d80dParentsSenior", label: "A parent covered is a senior citizen" },
  },
  {
    key: "d80dd",
    code: "80DD",
    label: "Medical treatment / insurance of a dependent with disability",
    hint: COUNTED,
    flag: { key: "d80ddSevere", label: "The disability is severe (80% or more)" },
  },
  {
    key: "d80ddb",
    code: "80DDB",
    label: "Medical treatment for specified diseases",
    hint: COUNTED,
    flag: { key: "d80ddbSenior", label: "The patient is a senior citizen" },
  },
  {
    key: "d80e",
    code: "80E",
    label: "Interest on education loan",
    hint: COUNTED,
  },
  {
    key: "d80g",
    code: "80G",
    label: "Donations",
    hint: COUNTED,
  },
  {
    key: "nps",
    code: "80CCD(1B)",
    label: "Your own NPS contribution",
    hint: COUNTED,
  },
];

/** withOther fills the deductions an older declaration lacks: nil amounts, no flags. */
export function withOther(v: V): V {
  const o = v.otherDeductions;
  const full: Other = {
    d80dd: o.d80dd,
    d80ddb: o.d80ddb,
    d80e: o.d80e,
    d80g: o.d80g,
    d80dSelf: o.d80dSelf ?? "0.00",
    d80dParents: o.d80dParents ?? "0.00",
    nps: o.nps ?? "0.00",
    d80dParentsSenior: o.d80dParentsSenior ?? false,
    d80ddSevere: o.d80ddSevere ?? false,
    d80ddbSenior: o.d80ddbSenior ?? false,
  };
  return { ...v, otherDeductions: full };
}
export const INCOME: {
  key: keyof V["otherIncome"];
  label: string;
  hint: string;
}[] = [
  {
    key: "savings",
    label: "Savings account interest",
    hint: "Added to your income; the 80TTA (80TTB at 60 and over) deduction is applied within its limit",
  },
  { key: "deposits", label: "Fixed deposit interest", hint: "Fully taxable" },
  {
    key: "rental",
    label: "Rental income from a let-out property",
    hint: "The taxable amount, after the deduction for a let-out property",
  },
  {
    key: "other",
    label: "Any other income",
    hint: "Freelance, dividends, family pension…",
  },
];
export const PREVIOUS: {
  key: "salary" | "pf" | "pt" | "tds";
  label: string;
  hint: string;
}[] = [
  {
    key: "salary",
    label: "Income after exemptions",
    hint: "Taxable salary paid by them",
  },
  { key: "pf", label: "Provident Fund", hint: "Your share only" },
  { key: "pt", label: "Professional Tax", hint: "Total deducted" },
  { key: "tds", label: "Tax deducted", hint: "TDS shown in Form 16 Part A" },
];
export const STEPS = [
  ["c80", "80C investments"],
  ["other", "Other deductions"],
  ["rent", "House rent"],
  ["loan", "Home loan"],
  ["income", "Other income"],
  ["previous", "Previous employer"],
] as const;
export type Step = (typeof STEPS)[number][0];

export const FIELD_WORDS: Record<string, string> = {
  previous_employer:
    "Tick that you had another employer this year to enter their figures.",
};

/** "50000.00" → "50000"; nil → "" (the design's empty input with placeholder 0). */
const toInput = (v: string) => (paise(v) === 0n ? "" : String(paise(v) / 100n));
/** Whole rupees typed → "50000.00"; anything else → "0.00". */
const fromInput = (s: string) =>
  /^\d{1,10}$/.test(s.trim()) ? `${BigInt(s.trim())}.00` : "0.00";
/** An earlier employer's PF counts towards 80C, as in the estimate (IMP-105). */
const previousPF = (v: V) => (v.previousEmployer.employed ? paise(v.previousEmployer.pf) : 0n);
export const sum = (xs: string[]) => xs.reduce((a, x) => a + paise(x), 0n);
export const taxYearName = (y: number) => `${y}–${String(y + 1).slice(2)}`;
const day = (ts: string | null | undefined) => formatDate(ts?.slice(0, 10));

export function MyDeclaration({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => myDeclaration(api), [api]);
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading your declaration" />;
  if (state.kind === "conflict" && state.code === "no_employee_record")
    return (
      <EmptyState title="No declaration for this account">
        {runRefusal("no_employee_record")}
      </EmptyState>
    );
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  return <DeclarationForm api={api} initial={state.data} />;
}

type Estimate =
  | { kind: "loading" }
  | { kind: "ok"; data: TaxEstimate }
  | { kind: "no_salary" }
  | { kind: "error" };

function DeclarationForm({
  api,
  initial,
}: {
  api: ApiClient;
  initial: TaxDeclaration;
}) {
  const [decl, setDecl] = useState(initial);
  const [draft, setDraft] = useState<V>(() => withOther(initial.values));
  const [step, setStep] = useState<Step>("c80");
  const [busy, setBusy] = useState<"" | "regime" | "save" | "submit">("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [estimate, setEstimate] = useState<Estimate>({ kind: "loading" });
  const year = decl.taxYear;
  const readOnly = !decl.editable;

  useEffect(() => {
    let live = true;
    void myTaxEstimate(api, year).then((r) => {
      if (!live) return;
      if (r.kind === "ok") setEstimate({ kind: "ok", data: r.data });
      else if (r.kind === "signed_out") goToSignIn();
      else
        setEstimate(
          r.kind === "conflict" && r.code === "no_salary"
            ? { kind: "no_salary" }
            : { kind: "error" },
        );
    });
    return () => {
      live = false;
    };
  }, [api, year, version]);

  const est = estimate.kind === "ok" ? estimate.data : undefined;
  const pf = est ? est.section80C.providentFund : "0.00";
  const limit = est ? est.section80C.limit : "150000.00";
  const declared80C = sum(Object.values(draft.section80C));
  const raw80C = declared80C + paise(pf) + previousPF(draft);
  const total =
    declared80C +
    sum(OTHER.map((it) => draft.otherDeductions[it.key] ?? "0.00")) +
    paise(draft.homeLoan.interest);

  const set = (f: (v: V) => V) => {
    setDraft(f);
    setMessage("");
    setError("");
  };

  async function put(values: V) {
    const r = await saveMyDeclaration(api, year, values);
    if (r.kind === "ok") {
      setDecl(r.data);
      setVersion((n) => n + 1);
      return r.data;
    }
    if (r.kind === "signed_out") goToSignIn();
    else if (r.kind === "invalid")
      setError(
        Object.values(r.fields).map(
          (c) =>
            FIELD_WORDS[c] ?? "Check the amounts: whole rupees, none negative.",
        )[0]!,
      );
    else if (r.kind === "conflict" && r.code === "window_closed")
      setError(
        `Declarations for Tax Year ${taxYearName(year)} are closed. Ask payroll to change yours.`,
      );
    else setError(failMessage(r));
    return undefined;
  }

  async function saveRegime() {
    setBusy("regime");
    const saved = await put({ ...decl.values, regime: draft.regime });
    setBusy("");
    if (saved)
      setMessage(
        `${draft.regime === "new" ? "New" : "Old"} regime saved. Submit your declaration for payroll to use it.`,
      );
  }

  async function save() {
    setBusy("save");
    const saved = await put(draft);
    setBusy("");
    if (saved)
      setMessage(
        "Declaration saved. Submit it when you're ready for payroll to use it.",
      );
  }

  async function submit() {
    setBusy("submit");
    const saved = await put(draft);
    if (saved) {
      const r = await submitMyDeclaration(api, year);
      if (r.kind === "ok") {
        setDecl(r.data);
        setMessage(
          "Submitted to payroll. Payroll uses it from the next run they compute; change it later and submit again.",
        );
      } else if (r.kind === "signed_out") goToSignIn();
      else
        setError(
          r.kind === "conflict" && r.code === "window_closed"
            ? `Declarations for Tax Year ${taxYearName(year)} are closed.`
            : failMessage(r),
        );
    }
    setBusy("");
  }

  const stepIndex = STEPS.findIndex(([k]) => k === step);
  const stepSub: Record<Step, string> = {
    c80: `${money(rupees(raw80C))} of ${money(limit)}`,
    other: "80DD, 80DDB, 80E, 80G",
    rent: paise(draft.rent.monthly)
      ? `${money(draft.rent.monthly)} a month`
      : "Not declared",
    loan: paise(draft.homeLoan.interest)
      ? `${money(draft.homeLoan.interest)} a year`
      : "Not declared",
    income: "Interest, rent, other",
    previous: draft.previousEmployer.employed ? "Added" : "Not applicable",
  };

  const status =
    decl.status === "submitted"
      ? `Submitted ${day(decl.submittedAt)}.`
      : decl.status === "draft"
        ? `Draft saved ${day(decl.updatedAt)}; not yet submitted to payroll.`
        : "Not started.";
  const today = new Date().toISOString().slice(0, 10);
  const closedText = decl.window
    ? today < decl.window.opensOn
      ? `Declarations for Tax Year ${taxYearName(year)} open on ${formatDate(decl.window.opensOn)}.`
      : `Declarations for Tax Year ${taxYearName(year)} closed on ${formatDate(decl.window.closesOn)}. Ask payroll to change yours.`
    : "";

  return (
    <div className="flex flex-col gap-5">
      {/* The design's .pgrid2 (one column below 760px); one column below 1100px until its PF card is built, so the regime card isn't squeezed (IMP-106). */}
      <div className="grid grid-cols-2 items-start gap-5 max-[1100px]:grid-cols-1">
        <RegimeCard
          estimate={estimate}
          regime={draft.regime}
          savedRegime={decl.values.regime}
          readOnly={readOnly}
          busy={busy === "regime"}
          onPick={(regime) => set((v) => ({ ...v, regime }))}
          onSave={saveRegime}
        />
      </div>
      {draft.regime === "new" && (
        <div
          role="note"
          className="flex gap-2.5 rounded-[10px] bg-ac-info-soft px-3.5 py-3 text-[13px] text-ac-fg-2"
        >
          <Info aria-hidden="true" className="size-4 shrink-0 text-ac-info" />
          <span>
            <strong className="font-semibold text-ac-fg">
              You&apos;re on the new regime.
            </strong>{" "}
            Deductions and the HRA exemption don&apos;t reduce your TDS. Other
            income and an earlier employer&apos;s figures still count. Fill in
            the deductions anyway to compare, or if you plan to switch to the
            old regime.
          </span>
        </div>
      )}

      <section
        className={cn(cardClass, "overflow-hidden shadow-sm")}
        aria-labelledby="decl-h"
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-5 py-3.5">
          <div className="min-w-0 flex-[1_1_240px]">
            <h2
              id="decl-h"
              className="text-[15px] leading-[22px] font-semibold text-ac-fg"
            >
              Investment declaration · Form 124 · Tax Year {taxYearName(year)}
            </h2>
            <p className="mt-0.5 text-[12px] leading-[18px] text-ac-muted">
              {status}
              {decl.window &&
                decl.editable &&
                ` Proofs are due by ${formatDate(decl.window.proofsDue)}.`}
            </p>
            {readOnly && closedText && (
              <p className="mt-1 text-[12px] leading-[18px] font-medium text-ac-warning">
                {closedText}
              </p>
            )}
          </div>
        </div>
        <div className="grid min-h-[420px] grid-cols-[250px_minmax(0,1fr)] max-[1100px]:grid-cols-1">
          <nav
            aria-label="Declaration sections"
            className="flex flex-col gap-0.5 border-r border-ac-border bg-ac-surface-2 p-3 max-[1100px]:flex-row max-[1100px]:overflow-x-auto max-[1100px]:border-r-0 max-[1100px]:border-b"
          >
            {STEPS.map(([k, label], i) => {
              const on = k === step;
              return (
                <button
                  key={k}
                  type="button"
                  aria-current={on ? "true" : undefined}
                  onClick={() => setStep(k)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-[9px] text-left text-ac-fg-2 outline-none hover:bg-ac-card focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 max-[1100px]:min-w-[180px]",
                    on &&
                      "bg-ac-card shadow-[0_0_0_1px_var(--color-ac-border),0_1px_3px_rgba(16,36,62,.08)]",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-6 shrink-0 place-items-center rounded-full border text-[11px] font-bold",
                      on
                        ? "border-ac-primary bg-ac-primary text-ac-primary-fg"
                        : "border-ac-border-strong bg-ac-card text-ac-muted",
                    )}
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block text-[13px] font-semibold text-ac-fg">
                      {label}
                    </b>
                    <small className="block truncate text-[11.5px] text-ac-muted">
                      {stepSub[k]}
                    </small>
                  </span>
                </button>
              );
            })}
          </nav>
          <div className="min-w-0">
            <fieldset
              disabled={readOnly}
              className="flex min-w-0 flex-col gap-[18px] px-6 pt-5 pb-6 max-sm:px-4"
            >
              <DeclarationSection
                step={step}
                draft={draft}
                set={set}
                estimate={est}
                taxYear={year}
                landlordPanAbove={decl.landlordPanAbove}
              />
            </fieldset>
          </div>
        </div>
        <div className="sticky bottom-3 flex flex-wrap items-center gap-3 border-t border-ac-border bg-ac-glass px-5 py-3 backdrop-blur-md">
          <div className="flex-[1_1_260px] text-[13px] text-ac-fg-2">
            <span>Deductions declared</span>{" "}
            <strong className="text-ac-fg tabular-nums">
              {money(rupees(total))}
            </strong>{" "}
            · Estimated tax{" "}
            <strong className="text-ac-fg tabular-nums">
              {est
                ? money(draft.regime === "new" ? est.new.tax : est.old.tax)
                : "—"}
            </strong>{" "}
            <span className="text-ac-muted">
              ({draft.regime === "new" ? "New regime" : "Old regime"})
            </span>
          </div>
          <button
            type="button"
            className={buttonClass}
            onClick={() => setStep(STEPS[stepIndex - 1]![0])}
            disabled={stepIndex === 0}
          >
            <ChevronLeft aria-hidden="true" className="size-3.5" />
            Previous
          </button>
          <button
            type="button"
            className={buttonClass}
            onClick={() => setStep(STEPS[stepIndex + 1]![0])}
            disabled={stepIndex === STEPS.length - 1}
          >
            Next
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </button>
          {!readOnly && (
            <>
              <button
                type="button"
                className={buttonClass}
                onClick={save}
                disabled={busy !== ""}
                aria-busy={busy === "save"}
              >
                Save declaration
              </button>
              <button
                type="button"
                className={primaryClass}
                onClick={submit}
                disabled={busy !== ""}
                aria-busy={busy === "submit"}
              >
                Submit to payroll
              </button>
            </>
          )}
          {(message || error) && (
            <p
              role={error ? "alert" : "status"}
              className={cn(
                "basis-full text-[13px]",
                error ? "text-ac-error" : "text-ac-success",
              )}
            >
              {error || message}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

/** One section of the declaration: the employee's step, or every section stacked in payroll's
 * 480px sheet (compact: one column, label and a 140px input, as the design's narrow layout). */
export function DeclarationSection({
  step,
  draft,
  set,
  estimate: est,
  taxYear: year,
  landlordPanAbove,
  compact = false,
}: {
  step: Step;
  draft: V;
  set: (f: (v: V) => V) => void;
  estimate: TaxEstimate | undefined;
  taxYear: number;
  /** The tax rule's yearly rent above which Form 124 asks for the landlord's PAN (Z-21e). */
  landlordPanAbove?: string | null;
  compact?: boolean;
}) {
  const pf = est ? est.section80C.providentFund : "0.00";
  const limit = est ? est.section80C.limit : "150000.00";
  const raw80C = sum(Object.values(draft.section80C)) + paise(pf) + previousPF(draft);
  const incomeTotal = sum(Object.values(draft.otherIncome));
  const two = compact ? "grid-cols-1" : "grid-cols-2 max-[700px]:grid-cols-1";
  return (
    <CompactContext value={compact}>
      {step === "c80" && (
        <>
          <Pane
            title="Section 80C investments"
            text={`Combined limit of ${money(limit)} a year. Provident Fund is counted automatically.`}
          >
            <Meter raw={raw80C} limit={paise(limit)} />
          </Pane>
          <div
            role="table"
            aria-label="Section 80C investments"
            className={cn(
              "grid overflow-hidden rounded-xl border border-ac-border",
              compact ? "grid-cols-1" : "grid-cols-2 max-[1100px]:grid-cols-1",
            )}
          >
            <Row n={1} label="Provident Fund" hint="Deducted from your salary">
              <span
                title="Deducted from salary"
                className="flex h-9 items-center justify-end gap-1.5 rounded-lg border border-dashed border-ac-border-strong bg-ac-surface-2 px-2.5 font-semibold text-ac-fg tabular-nums"
              >
                <Lock
                  aria-hidden="true"
                  className="mr-auto size-3 text-ac-muted"
                />
                {est ? money(pf) : "From payslips"}
              </span>
            </Row>
            {ITEMS_80C.map((it, i) => (
              <Row key={it.key} n={i + 2} label={it.label} hint={it.hint}>
                <Amount
                  label={`${it.label} amount`}
                  value={draft.section80C[it.key]}
                  onChange={(x) =>
                    set((v) => ({
                      ...v,
                      section80C: { ...v.section80C, [it.key]: x },
                    }))
                  }
                />
              </Row>
            ))}
          </div>
        </>
      )}
      {step === "other" && (
        <>
          <Pane
            title="Other deductions · Chapter VI-A"
            text="Health insurance, medical, education loan, donations and NPS. Enter the amount you expect to pay this tax year. These count only under the old regime."
          />
          <div
            role="table"
            aria-label="Other deductions under Chapter VI-A"
            className="grid overflow-hidden rounded-xl border border-ac-border"
          >
            {OTHER.map((it) => (
              <Row
                key={it.key}
                code={it.code}
                label={it.label}
                hint={it.hint}
                wide
              >
                <Amount
                  label={`${it.label} amount`}
                  value={draft.otherDeductions[it.key] ?? "0.00"}
                  onChange={(x) =>
                    set((v) => ({
                      ...v,
                      otherDeductions: { ...v.otherDeductions, [it.key]: x },
                    }))
                  }
                />
                {it.flag && (
                  <label className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-[1.35] text-ac-fg-2">
                    <input
                      type="checkbox"
                      checked={draft.otherDeductions[it.flag.key] ?? false}
                      onChange={(e) => {
                        const key = it.flag!.key;
                        const on = e.target.checked;
                        set((v) => ({
                          ...v,
                          otherDeductions: { ...v.otherDeductions, [key]: on },
                        }));
                      }}
                      className="mt-px size-4 shrink-0 accent-[var(--color-ac-primary)]"
                    />
                    {it.flag.label}
                  </label>
                )}
              </Row>
            ))}
          </div>
        </>
      )}
      {step === "rent" && (
        <>
          <Pane
            title="House rent (HRA)"
            text="Claim HRA exemption for the rent you pay. Only applies under the old regime."
          />
          <div
            className={cn(
              "grid items-start gap-6",
              compact
                ? "grid-cols-1"
                : "grid-cols-[minmax(0,1fr)_320px] max-[1100px]:grid-cols-1",
            )}
          >
            <div className="grid gap-[18px]">
              <Field
                label="Monthly rent paid"
                hint="Keep your rent receipts; your landlord's PAN may be needed when you submit proof."
              >
                <Amount
                  label="Monthly rent"
                  value={draft.rent.monthly}
                  onChange={(x) =>
                    set((v) => ({ ...v, rent: { ...v.rent, monthly: x } }))
                  }
                />
              </Field>
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-ac-fg-2">
                  City of residence
                </span>
                <RadioGroup
                  aria-label="City type"
                  className={cn("grid gap-2.5", two)}
                >
                  {(
                    [
                      [
                        true,
                        "Metro city",
                        "Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Pune, Ahmedabad · 50% of basic",
                      ],
                      [
                        false,
                        "Other city",
                        "Any other city · 40% of basic",
                      ],
                    ] as const
                  ).map(([metro, label, sub]) => (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={draft.rent.metro === metro}
                      onClick={() =>
                        set((v) => ({ ...v, rent: { ...v.rent, metro } }))
                      }
                      className={cn(
                        "flex items-start gap-2.5 rounded-[10px] border border-ac-border-strong bg-ac-card px-3 py-2.5 text-left text-ac-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                        draft.rent.metro === metro &&
                          "border-ac-primary shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-ac-primary)_14%,transparent)]",
                      )}
                    >
                      <Dot on={draft.rent.metro === metro} className="mt-0.5" />
                      <span>
                        <b className="block text-[13px] font-semibold">
                          {label}
                        </b>
                        <small className="mt-0.5 block text-[11.5px] leading-[1.35] text-ac-muted">
                          {sub}
                        </small>
                      </span>
                    </button>
                  ))}
                </RadioGroup>
              </div>
              <Field
                label="Landlord name"
                hint="Must match the name on your rent receipts"
              >
                <input
                  type="text"
                  value={draft.rent.landlordName ?? ""}
                  maxLength={120}
                  onChange={(e) => {
                    const name = e.target.value;
                    set((v) => ({
                      ...v,
                      rent: { ...v.rent, landlordName: name || null },
                    }));
                  }}
                  placeholder="As on the rental agreement"
                  className={textInput}
                />
              </Field>
              <Field label="Landlord's address" hint="As on the rental agreement">
                <input
                  type="text"
                  value={draft.rent.landlordAddress ?? ""}
                  aria-label="Landlord's address"
                  maxLength={300}
                  onChange={(e) => {
                    const address = e.target.value;
                    set((v) => ({
                      ...v,
                      rent: { ...v.rent, landlordAddress: address || null },
                    }));
                  }}
                  className={textInput}
                />
              </Field>
              <Field
                label="Relationship with the landlord"
                hint="Write None if you are not related"
              >
                <input
                  type="text"
                  value={draft.rent.landlordRelation ?? ""}
                  aria-label="Relationship with the landlord"
                  maxLength={60}
                  onChange={(e) => {
                    const relation = e.target.value;
                    set((v) => ({
                      ...v,
                      rent: { ...v.rent, landlordRelation: relation || null },
                    }));
                  }}
                  className={textInput}
                />
              </Field>
              <PartyPan
                label="Landlord's PAN"
                hint={landlordPanHint(draft.rent.monthly, landlordPanAbove)}
                value={draft.rent.landlordPan}
                masked={draft.rent.landlordPanMasked}
                onChange={(pan) =>
                  set((v) => ({ ...v, rent: { ...v.rent, landlordPan: pan } }))
                }
              />
            </div>
            {!compact && (
              <aside
                className="flex flex-col gap-[9px] rounded-xl border border-ac-border bg-ac-surface-2 p-4 text-[13px]"
                aria-label="HRA exemption"
              >
                <div className="text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                  HRA exemption · old regime
                </div>
                {(
                  [
                    ["HRA received", est?.hra.received],
                    ["Rent paid − 10% of basic", est?.hra.rentLessTenthOfBasic],
                    [
                      draft.rent.metro ? "50% of basic" : "40% of basic",
                      est?.hra.shareOfBasic,
                    ],
                  ] as const
                ).map(([k, v]) => (
                  <div
                    key={k}
                    className="flex justify-between gap-2 text-ac-fg-2"
                  >
                    <span>{k}</span>
                    <span className="tabular-nums">{v ? money(v) : "—"}</span>
                  </div>
                ))}
                <div className="flex justify-between gap-2 border-t border-ac-border pt-2.5 font-semibold">
                  <span>Exempt (lowest of the three)</span>
                  <span className="tabular-nums">
                    {est ? money(est.hra.exempt) : "—"}
                  </span>
                </div>
                <p className="text-[11.5px] text-ac-muted">
                  For the year, from your saved declaration.
                </p>
              </aside>
            )}
          </div>
        </>
      )}
      {step === "loan" && (
        <>
          <Pane
            title="Home loan"
            text="Interest on a housing loan for a home you live in. Principal repayment goes under 80C."
          />
          <div className={cn("grid items-start gap-x-5 gap-y-[18px]", two)}>
            <Field
              label="Interest on housing loan (yearly)"
              hint="Section 24(b), for a home you live in · the estimate applies payroll's yearly limit"
            >
              <Amount
                label="Housing loan interest"
                value={draft.homeLoan.interest}
                onChange={(x) =>
                  set((v) => ({
                    ...v,
                    homeLoan: { ...v.homeLoan, interest: x },
                  }))
                }
              />
            </Field>
            <Field label="Lender" hint="As shown on the interest certificate">
              <input
                type="text"
                value={draft.homeLoan.lender ?? ""}
                maxLength={120}
                onChange={(e) => {
                  const lender = e.target.value;
                  set((v) => ({
                    ...v,
                    homeLoan: { ...v.homeLoan, lender: lender || null },
                  }));
                }}
                placeholder="e.g. SBI Home Loans"
                className={textInput}
              />
            </Field>
            <Field label="Lender's address" hint="As shown on the interest certificate">
              <input
                type="text"
                value={draft.homeLoan.lenderAddress ?? ""}
                  aria-label="Lender's address"
                maxLength={300}
                onChange={(e) => {
                  const address = e.target.value;
                  set((v) => ({
                    ...v,
                    homeLoan: { ...v.homeLoan, lenderAddress: address || null },
                  }));
                }}
                className={textInput}
              />
            </Field>
            <PartyPan
              label="Lender's PAN"
              hint="Form 124 asks for the lender's PAN, as on the interest certificate."
              value={draft.homeLoan.lenderPan}
              masked={draft.homeLoan.lenderPanMasked}
              onChange={(pan) =>
                set((v) => ({ ...v, homeLoan: { ...v.homeLoan, lenderPan: pan } }))
              }
            />
          </div>
        </>
      )}
      {step === "income" && (
        <>
          <Pane
            title="Other income"
            text="Income outside your salary. Declaring it lets payroll deduct the right TDS, so you don't owe tax when you file."
          />
          <div className={cn("grid items-start gap-x-5 gap-y-[18px]", two)}>
            {INCOME.map((f) => (
              <Field key={f.key} label={f.label} hint={f.hint}>
                <Amount
                  label={f.label}
                  value={draft.otherIncome[f.key]}
                  onChange={(x) =>
                    set((v) => ({
                      ...v,
                      otherIncome: { ...v.otherIncome, [f.key]: x },
                    }))
                  }
                />
              </Field>
            ))}
          </div>
          <div className="flex items-center gap-2.5 rounded-[10px] border border-ac-border bg-ac-surface-2 px-3.5 py-3 text-[13px]">
            <span className="flex-1 text-ac-fg-2">
              Total other income for Tax Year {taxYearName(year)}
            </span>
            <strong className="tabular-nums">
              {money(rupees(incomeTotal))}
            </strong>
          </div>
        </>
      )}
      {step === "previous" && (
        <>
          <Pane
            title="Previous employer"
            text="If you changed jobs this tax year, add what your last employer paid and deducted."
          />
          <div className="flex items-center gap-3.5 rounded-xl border border-ac-border px-4 py-3.5">
            <span className="min-w-0 flex-1">
              <b id="pv-l" className="block text-[13px] font-semibold">
                I worked for another employer earlier in Tax Year{" "}
                {taxYearName(year)}
              </b>
              <small className="mt-0.5 block text-[12px] text-ac-muted">
                {draft.previousEmployer.employed
                  ? "Use the figures from Form 12B or your last payslip."
                  : "Not applicable."}
              </small>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={draft.previousEmployer.employed}
              aria-labelledby="pv-l"
              onClick={() =>
                set((v) => ({
                  ...v,
                  previousEmployer: v.previousEmployer.employed
                    ? {
                        employed: false,
                        salary: "0.00",
                        pf: "0.00",
                        pt: "0.00",
                        tds: "0.00",
                      }
                    : { ...v.previousEmployer, employed: true },
                }))
              }
              className={cn(
                "relative h-5 w-9 shrink-0 rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                draft.previousEmployer.employed
                  ? "bg-ac-primary"
                  : "bg-ac-border-strong",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-0.5 size-4 rounded-full bg-ac-card shadow transition-[left] duration-150 motion-reduce:transition-none",
                  draft.previousEmployer.employed ? "left-[18px]" : "left-0.5",
                )}
              />
            </button>
          </div>
          {draft.previousEmployer.employed && (
            <div className={cn("grid items-start gap-x-5 gap-y-[18px]", two)}>
              {PREVIOUS.map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint}>
                  <Amount
                    label={f.label}
                    value={draft.previousEmployer[f.key]}
                    onChange={(x) =>
                      set((v) => ({
                        ...v,
                        previousEmployer: { ...v.previousEmployer, [f.key]: x },
                      }))
                    }
                  />
                </Field>
              ))}
            </div>
          )}
        </>
      )}
    </CompactContext>
  );
}

function RegimeCard({
  estimate,
  regime,
  savedRegime,
  readOnly,
  busy,
  onPick,
  onSave,
}: {
  estimate: Estimate;
  regime: V["regime"];
  savedRegime: V["regime"];
  readOnly: boolean;
  busy: boolean;
  onPick: (r: V["regime"]) => void;
  onSave: () => void;
}) {
  const est = estimate.kind === "ok" ? estimate.data : undefined;
  const diff = est ? paise(est.old.tax) - paise(est.new.tax) : 0n;
  const note = !est
    ? estimate.kind === "no_salary"
      ? "No estimate yet: payroll hasn't recorded your salary."
      : estimate.kind === "error"
        ? "Couldn't work out the estimate. Try again later."
        : "Working out the estimate…"
    : diff === 0n
      ? "Both regimes come to the same tax."
      : `The ${diff > 0n ? "new" : "old"} regime saves you ${money(rupees(diff > 0n ? diff : -diff))} this year based on what you've declared.`;
  return (
    <section
      className={cn(
        cardClass,
        "flex flex-col gap-3.5 px-5 py-[18px] shadow-sm",
      )}
      aria-labelledby="regime-h"
    >
      <div className="flex items-baseline gap-2">
        <h2
          id="regime-h"
          className="flex-1 text-[15px] leading-[22px] font-semibold text-ac-fg"
        >
          Tax regime
        </h2>
        <span className="text-[12px] text-ac-muted">
          Estimated tax for the year
        </span>
      </div>
      <RadioGroup
        aria-label="Tax regime"
        className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1"
      >
        {(
          [
            [
              "old",
              "Old regime",
              est?.old.tax,
              "With HRA, 80C and other deductions",
            ],
            [
              "new",
              "New regime",
              est?.new.tax,
              "Lower slab rates, few deductions",
            ],
          ] as const
        ).map(([k, label, tax, sub]) => {
          const on = regime === k;
          const best = est !== undefined && est.lower === k;
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={readOnly}
              onClick={() => onPick(k)}
              className={cn(
                "block w-full rounded-xl border border-ac-border bg-ac-card px-3.5 py-3 text-left text-ac-fg transition-[border-color,box-shadow,background-color] duration-150 outline-none hover:border-ac-border-strong focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:cursor-not-allowed motion-reduce:transition-none",
                on &&
                  "border-ac-ring bg-[linear-gradient(180deg,var(--color-ac-primary-soft),var(--color-ac-card))] shadow-[0_0_0_3px_var(--color-ac-primary-soft)]",
              )}
            >
              <span className="flex items-center gap-2">
                <Dot on={on} />
                <span className="text-[13px] font-semibold">{label}</span>
                {best && (
                  <span className="ml-auto h-5 shrink-0 rounded-[10px] whitespace-nowrap bg-ac-success-soft px-[7px] text-[11px] leading-5 font-semibold text-ac-success">
                    Lower tax
                  </span>
                )}
              </span>
              <span className="mt-2.5 block text-[22px] font-bold tracking-[-.01em] tabular-nums">
                {tax ? money(tax) : "—"}
              </span>
              <span className="block text-[12px] text-ac-muted">{sub}</span>
            </button>
          );
        })}
      </RadioGroup>
      <div className="flex flex-wrap items-center gap-2.5">
        <p className="min-w-[200px] flex-1 text-[12px] text-ac-fg-2">{note}</p>
        {!readOnly && (
          <button
            type="button"
            className={primaryClass}
            onClick={onSave}
            disabled={busy || regime === savedRegime}
            aria-busy={busy}
          >
            Save regime
          </button>
        )}
      </div>
      <p className="text-[11.5px] leading-[1.4] text-ac-muted">
        Estimates use provisional rates and limits that payroll has not yet
        confirmed; they are a guide, not tax advice.
      </p>
    </section>
  );
}

const textInput =
  "h-9 w-full rounded-lg border border-ac-input bg-ac-card px-2.5 text-[13px] text-ac-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:cursor-not-allowed disabled:opacity-60";

function Dot({ on, className }: { on: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-4 shrink-0 rounded-full bg-ac-card transition-[border] duration-150 motion-reduce:transition-none",
        on
          ? "border-[5px] border-ac-primary"
          : "border-[1.5px] border-ac-border-strong",
        className,
      )}
    />
  );
}

function Pane({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start gap-x-6 gap-y-4">
      <div className="min-w-0 flex-[1_1_280px]">
        <h3 className="text-[15px] font-semibold text-ac-fg">{title}</h3>
        <p className="mt-[3px] text-[12.5px] leading-normal text-ac-muted">
          {text}
        </p>
      </div>
      {children}
    </header>
  );
}

function Meter({ raw, limit }: { raw: bigint; limit: bigint }) {
  const used = raw < limit ? raw : limit;
  const pct = limit === 0n ? 0 : Math.min(100, Number((raw * 100n) / limit));
  return (
    <div className="flex flex-[0_1_320px] flex-col gap-1.5">
      <div className="flex justify-between text-[12px] text-ac-fg-2">
        <span>Used</span>
        <span className="tabular-nums">
          <strong className="text-ac-fg">{money(rupees(used))}</strong> of{" "}
          {money(rupees(limit))}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded bg-ac-surface-2 shadow-[inset_0_0_0_1px_var(--color-ac-border)]"
        aria-hidden="true"
      >
        <span
          className={cn(
            "block h-full rounded transition-[width] duration-300 motion-reduce:transition-none",
            raw > limit ? "bg-ac-warning" : "bg-ac-c2",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      <small className="text-[11.5px] text-ac-muted">
        {raw >= limit
          ? "Limit reached. Extra amounts won't reduce tax."
          : `${money(rupees(limit - raw))} more can be claimed`}
      </small>
    </div>
  );
}

const CompactContext = createContext(false);

function Row({
  n,
  code,
  label,
  hint,
  wide,
  children,
}: {
  n?: number;
  code?: string;
  label: string;
  hint?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const compact = use(CompactContext);
  return (
    <div
      role="row"
      className={cn(
        "grid min-h-16 items-center gap-3 border-t border-ac-border px-4 py-2.5 text-[13px] first:border-t-0 max-[700px]:grid-cols-[minmax(0,1fr)_140px]",
        compact
          ? "grid-cols-[minmax(0,1fr)_140px]"
          : wide
            ? "grid-cols-[64px_minmax(0,1fr)_200px]"
            : "grid-cols-[22px_minmax(0,1fr)_156px] min-[1101px]:nth-[2]:border-t-0 min-[1101px]:odd:border-r",
      )}
    >
      {n !== undefined && (
        <span
          role="cell"
          className={cn(
            "text-center text-[12px] text-ac-muted tabular-nums max-[700px]:hidden",
            compact && "hidden",
          )}
        >
          {n}
        </span>
      )}
      {code && (
        <span
          role="cell"
          className={cn(
            "justify-self-start rounded-md bg-ac-primary-soft px-2 py-[3px] text-[11.5px] font-semibold whitespace-nowrap text-ac-primary-soft-fg max-[700px]:hidden",
            compact && "hidden",
          )}
        >
          {code}
        </span>
      )}
      <span role="cell" className="min-w-0">
        <b className="block leading-[1.35] font-medium text-ac-fg">{label}</b>
        {hint && (
          <small className="mt-0.5 block text-[12px] leading-[1.35] text-ac-muted">
            {hint}
          </small>
        )}
      </span>
      <span role="cell" className="min-w-0">
        {children}
      </span>
    </div>
  );
}

/** When Form 124 asks for the landlord's PAN (rule 205): above the tax rule's yearly rent. */
function landlordPanHint(monthly: string, above: string | null | undefined): string {
  if (!above) return "Form 124 asks for the landlord's PAN.";
  return paise(monthly) * 12n > paise(above)
    ? `Form 124 asks for the landlord's PAN: your rent is above ${money(above)} a year.`
    : `Form 124 asks for the landlord's PAN when the rent is above ${money(above)} a year.`;
}

/**
 * A landlord's or lender's PAN (Z-21e). The saved PAN is never sent back: it shows masked; typing
 * replaces it, Remove sends an empty string, and an untouched field (null) keeps it.
 */
function PartyPan({
  label,
  hint,
  value,
  masked,
  onChange,
}: {
  label: string;
  hint: string;
  value: string | null | undefined;
  masked: string | null | undefined;
  onChange: (pan: string | null) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Field label={label} hint={hint}>
        <input
          type="text"
          value={value ?? ""}
          aria-label={label}
          maxLength={10}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder={masked ?? "ABCPK1234F"}
          onChange={(e) => onChange(e.target.value.toUpperCase() || null)}
          className={cn(textInput, "font-mono uppercase")}
        />
      </Field>
      {masked && value == null && (
        <div className="flex flex-wrap items-center gap-x-2 text-[12px] text-ac-muted">
          <span>Saved: {masked}. Type a new PAN to replace it.</span>
          <button
            type="button"
            onClick={() => onChange("")}
            className="rounded-sm font-medium text-ac-link underline-offset-2 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
          >
            Remove the saved PAN
          </button>
        </div>
      )}
      {masked && value === "" && (
        <span className="text-[12px] text-ac-muted">
          The saved PAN is removed when you save.
        </span>
      )}
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[12.5px] font-medium text-ac-fg-2">{label}</span>
      {children}
      <small className="text-[12px] leading-[1.4] text-ac-muted">{hint}</small>
    </label>
  );
}

function Amount({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <span className="relative block">
      <span
        aria-hidden="true"
        className="absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-ac-muted"
      >
        ₹
      </span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        step={1}
        value={toInput(value)}
        onChange={(e) => onChange(fromInput(e.target.value))}
        aria-label={label}
        placeholder="0"
        className={cn(textInput, "pr-2.5 pl-[26px] text-right tabular-nums")}
      />
    </span>
  );
}
