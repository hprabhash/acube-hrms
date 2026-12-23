"use client";
// Payroll › Statutory filings (IMP-179; IMP-178 API; owner decision 2026-12-16 item 25 and F5;
// PAY-009; Statutory.dc.html, "Statutory filings"): the EPF ECR, the ESI upload (IMP-191: the ESIC
// template's six columns), the ESI contribution and professional tax registers of each approved run, and a Form 130 Part B/C draft per employee and tax year. Every file
// is a provisional draft the API marks "Verify before filing"; the screen says so before anything is
// downloaded and shows each file's format source and what is not verified. The design's filing
// tracker (due dates, challans, "mark filed", the compliance calendar) is not built (KL-157).
// Exporting is for all-branch run managers; the API checks again and audits every file.
//
// Payroll › Settings › Statutory outputs: the ECR's NCP-day rounding (up by default, F5), the EPS age
// limit and new-member cutoff and the PT statement's period (IMP-191, provisional), and each format with its source, a payroll setting versioned and lockable by an org admin (IMP-152); an
// approved run's files keep the settings in force at its approval.
import { useMemo, useState } from "react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { CircleAlert, Download, FileText, Lock, TriangleAlert } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  LoadingRows,
  SelectField,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { lockLine } from "@/features/policy-settings/policy-settings-logic";
import { useDated } from "@/features/policy-settings/apply-from";
import { listRuns, yearToDatePeople, type PayrollRun } from "./payroll-client";
import { listBranches } from "@/features/organization/org-client";
import { money, monthName, runName, STATUS_WORDS, taxYearOf } from "./payroll-logic";
import { taxYearName } from "./report-logic";
import { downloadLink } from "@/features/files/documents-client";
import { isWebUrl } from "@/features/files/file-parts";
import {
  exportForm130Draft,
  exportMonthEcr,
  exportRunOutput,
  getStatutoryOutputSettings,
  FORM130_FIRST_YEAR,
  form130Years,
  outputRefusal,
  PT_FREQUENCY_WORDS,
  saveStatutoryOutputSettings,
  savedLine,
  type RunOutput,
  type ZeroDayCode,
  type ZeroDayReason,
  ZERO_DAY_CODES,
  OUTPUT_WORDS,
  type StatutoryFile,
  type StatutoryOutputSettings,
} from "./statutory-outputs-client";
import { statusLine } from "./statutory-rules-spec";

const refusal = (r: Fail) =>
  (r.kind === "conflict"
    ? outputRefusal(r.code)
    : r.kind === "invalid"
      ? outputRefusal(r.fields.taxYear ?? r.fields[""])
      : r.kind === "forbidden"
        ? "You need the statutory files export permission to make these files. Ask an administrator."
        : "") || failMessage(r);

const KIND_WORDS: Record<PayrollRun["kind"], string> = { regular: "Monthly", off_cycle: "Off-cycle", settlement: "Settlement" };

const RUN_OUTPUTS: [RunOutput, string][] = [
  ["ecr", "ECR"],
  ["arrear-ecr", "EPF arrear return"], // Z-28c2: monthly runs only, which pay arrears
  ["esi-upload", "ESI upload"],
  ["esi-register", "ESI contribution register"],
  ["pt-register", "PT register"],
  ["lwf-register", "LWF register"], // Z-28f (KL-157)
];

function VerifyNote() {
  return (
    <section
      role="note"
      aria-labelledby="verify-h"
      className="flex items-start gap-3 rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-4 py-3 text-[13px] text-ac-fg"
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-warning" />
      <div className="grid gap-1">
        <h2 id="verify-h" className="font-semibold">
          Verify before filing
        </h2>
        <p>
          Every file here is a provisional draft prepared from an approved payroll run: check every figure and the format
          with your CA before you file or upload it. The formats are taken from EPFO, ESIC and state sources where they
          could be read, and the parts not verified are listed with each file. This is not a compliance claim.
        </p>
      </div>
    </section>
  );
}

/** What the last file holds: the words, its warnings, its format and source. */
function LastFile({
  file,
  onDownload,
  busy,
  onReasons,
}: {
  file: StatutoryFile;
  onDownload: () => void;
  busy: boolean;
  onReasons?: (reasons: ZeroDayReason[]) => void;
}) {
  const needed = file.warnings.filter((w) => w.code === "esi_reason_needed");
  return (
    <section aria-labelledby="last-file-h" className={cn(cardClass, "grid gap-3 px-5 py-4")}>
      <h2 id="last-file-h" className="text-[15px] font-semibold text-ac-fg">
        Last file
      </h2>
      <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
        {savedLine(file)}
      </p>
      {/* D-08: a private export file of the person who made it. */}
      {file.fileId && (
        <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-ac-fg">
          <span>Only you can download it; it is deleted after 24 hours.</span>
          <button type="button" className="font-medium text-ac-accent underline-offset-2 hover:underline" onClick={onDownload}>
            Download again
          </button>
        </p>
      )}
      <p className="text-[12.5px] text-ac-fg">{file.notice}</p>
      {file.totals.epsGovtWages !== undefined && (
        <p className="text-[12.5px] text-ac-muted">
          Central Government&apos;s EPS base (1.16%): {money(file.totals.epsGovtWages)}. For reconciliation only; not charged to anyone.
        </p>
      )}
      {file.warnings.length > 0 && (
        <div className="grid gap-1">
          <h3 className="text-[13px] font-semibold text-ac-fg">
            To check before filing ({file.warnings.length})
          </h3>
          <ul className="grid list-disc gap-1 pl-5 text-[12.5px] text-ac-fg">
            {file.warnings.map((w, i) => (
              <li key={`${w.code}-${w.employeeCode}-${i}`}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}
      {onReasons && needed.length > 0 && (
        <ZeroDayReasons key={file.fileName + needed.map((w) => w.employeeCode).join()} people={needed.map((w) => w.employeeCode)} busy={busy} word={OUTPUT_WORDS[file.kind]} onSubmit={onReasons} />
      )}
      <FormatFacts format={file.format} />
    </section>
  );
}

/** Z-28d (KL-155): ESIC's reason code for each zero row the file left blank; the file is made again. */
function ZeroDayReasons({
  people,
  busy,
  word,
  onSubmit,
}: {
  people: string[];
  busy: boolean;
  word: string;
  onSubmit: (reasons: ZeroDayReason[]) => void;
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState(false);
  return (
    <fieldset className="grid gap-3 rounded-lg border border-ac-border px-4 py-3">
      <legend className="px-1 text-[13px] font-semibold text-ac-fg">Reasons for zero working days</legend>
      <p className="text-[12.5px] text-ac-muted">
        ESIC&apos;s codes from its contribution template (provisional). Leavers get theirs from the exit.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {people.map((code) => (
          <SelectField
            key={code}
            label={`Reason for ${code}`}
            value={chosen[code] ?? ""}
            onChange={(e) => setChosen((c) => ({ ...c, [code]: e.target.value }))}
            options={[{ value: "", label: "Choose a reason" }, ...ZERO_DAY_CODES.map(([value, label]) => ({ value, label: `${value} · ${label}` }))]}
          />
        ))}
      </div>
      {missing && <p role="alert" className="text-[12.5px] text-ac-error">Choose a reason for each person, or leave the file as it is.</p>}
      <div>
        <button
          type="button"
          className={buttonClass}
          disabled={busy}
          onClick={() => {
            if (people.some((p) => !chosen[p])) return setMissing(true);
            setMissing(false);
            onSubmit(people.map((p) => ({ employeeCode: p, code: chosen[p] as ZeroDayCode })));
          }}
        >
          Make the {word} again
        </button>
      </div>
    </fieldset>
  );
}

/** A format with its source and, since D-10, whether the company's payroll adviser confirmed it. */
export function FormatFacts({ format }: { format: StatutoryFile["format"] }) {
  return (
    <div className="grid gap-1 text-[12.5px] text-ac-muted">
      <p className="flex flex-wrap items-center gap-2 text-ac-fg">
        <span className="font-medium">{format.name}</span>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-medium text-ac-fg",
            format.confirmation ? "bg-ac-success-soft" : "bg-ac-warning-soft",
          )}
        >
          {statusLine(format)}
        </span>
      </p>
      <p>Source: {format.source}</p>
      {format.unverified.length > 0 && <p>Not verified: {format.unverified.join("; ")}.</p>}
    </div>
  );
}

export function StatutoryFilings({
  api,
  today,
  canExport,
  openUrl = (url) => window.location.assign(url),
}: {
  api: ApiClient;
  today: string;
  /** payroll.filings.export for all branches (D-08): without it the screen makes no file. */
  canExport: boolean;
  openUrl?: (url: string) => void;
}) {
  const [state, reload] = useLoad(() => listRuns(api), [api]);
  // Z-28b (D-28 (4)): a branch's own PT register; the choice shows only to those who may read the branches.
  const [branchList] = useLoad(() => listBranches(api), [api]);
  const ptBranches = branchList.kind === "ok" ? branchList.data.filter((b) => b.status === "active").sort((a, b) => a.name.localeCompare(b.name)) : [];
  const [ptBranch, setPtBranch] = useState("");
  const [ecrMonth, setEcrMonth] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<StatutoryFile | null>(null);
  // Z-28d: the run and file the last ESI file came from, to make it again with reasons for zero days.
  const [lastRun, setLastRun] = useState<{ run: PayrollRun; what: RunOutput; word: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // D-08: the file is a private export file of the caller's, opened through a 5-minute link.
  async function open(f: StatutoryFile) {
    if (!f.fileId) return; // nothing kept: the file would have no line
    const l = await downloadLink(api, f.fileId);
    if (l.kind === "signed_out") return goToSignIn();
    if (l.kind === "ok" && isWebUrl(l.data.url)) return openUrl(l.data.url);
    setProblem(l.kind === "not_found" ? "This file has been deleted. Make it again." : failMessage(l.kind === "ok" ? { kind: "error" } : l));
  }

  async function keep(r: Awaited<ReturnType<typeof exportRunOutput>>, what: string) {
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      setProblem(`Nothing was saved. ${refusal(r)} You can try ${what} again.`);
      return;
    }
    setLast(r.data);
    await open(r.data);
  }

  async function runOutput(run: PayrollRun, what: RunOutput, word: string, reasons?: ZeroDayReason[]) {
    setBusy(`${run.id}:${what}`);
    setProblem(null);
    const r = await exportRunOutput(api, run.id, what, what === "pt-register" ? ptBranch || undefined : undefined, reasons);
    setBusy(null);
    setLastRun({ run, what, word });
    await keep(r, word);
  }

  async function monthEcr(period: string) {
    setBusy("month-ecr");
    setProblem(null);
    const r = await exportMonthEcr(api, period);
    setBusy(null);
    await keep(r, "the month's ECR");
  }

  async function form130(year: number, employeeId: string) {
    setBusy("form130");
    setProblem(null);
    const r = await exportForm130Draft(api, year, employeeId);
    setBusy(null);
    await keep(r, "the draft");
  }

  return (
    <div className="grid min-w-0 gap-5">
      <VerifyNote />
      {problem && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}
      {last && (
        <LastFile
          file={last}
          onDownload={() => void open(last)}
          busy={busy !== null}
          onReasons={
            lastRun && (lastRun.what === "esi-upload" || lastRun.what === "esi-register")
              ? (reasons) => void runOutput(lastRun.run, lastRun.what, lastRun.word, reasons)
              : undefined
          }
        />
      )}
      {!canExport && (
        <p className="rounded-lg border border-ac-border bg-ac-surface px-4 py-3 text-[13px] text-ac-fg">
          Making these files needs the statutory files export permission. Ask an administrator.
        </p>
      )}
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading the approved payroll runs" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : (
        <>
          {canExport && ptBranches.length > 0 && (
            <SelectField
              label="PT register for"
              hint="A branch's register lists its people under its own PT registration, or the company's when it has none."
              className="max-w-sm"
              value={ptBranch}
              onChange={(e) => setPtBranch(e.target.value)}
              options={[{ value: "", label: "All branches, the company's registration" }, ...ptBranches.map((b) => ({ value: b.id, label: `${b.name} (${b.code})` }))]}
            />
          )}
          <ApprovedRuns runs={state.data} busy={busy} onExport={canExport ? runOutput : undefined} />
          {canExport && <MonthEcr runs={state.data} month={ecrMonth} onMonth={setEcrMonth} busy={busy} onExport={(p) => void monthEcr(p)} />}
        </>
      )}
      {canExport && <Form130Draft api={api} today={today} busy={busy === "form130"} disabled={busy !== null} onDraft={form130} />}
    </div>
  );
}

/** One ECR for a wage month across its approved runs (Z-28c1): EPFO's revamped ECR takes a member once a month. */
function MonthEcr({
  runs,
  month,
  onMonth,
  busy,
  onExport,
}: {
  runs: PayrollRun[];
  month: string;
  onMonth: (p: string) => void;
  busy: string | null;
  onExport: (period: string) => void;
}) {
  const periods = [...new Set(runs.filter((r) => r.status === "approved" || r.status === "disbursed").map((r) => r.period))].sort().reverse();
  if (!periods.length) return null;
  const chosen = periods.includes(month) ? month : (periods[0] ?? "");
  return (
    <section aria-labelledby="month-ecr-h" className={cn(cardClass, "grid gap-3 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id="month-ecr-h" className="text-[15px] font-semibold text-ac-fg">
          ECR for a month
        </h2>
        <p className="text-[13px] text-ac-fg-2">
          One file for every approved run of the month, the monthly run with its off-cycle and settlement runs, one line per member. EPFO takes a member once a month.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <SelectField label="Wage month" className="w-52" value={chosen} onChange={(e) => onMonth(e.target.value)} options={periods.map((p) => ({ value: p, label: monthName(p) }))} />
        <button
          type="button"
          className={buttonClass}
          disabled={busy !== null}
          aria-busy={busy === "month-ecr"}
          aria-label={`ECR for all runs of ${monthName(chosen)} (download)`}
          onClick={() => onExport(chosen)}
        >
          <Download aria-hidden="true" className="size-4" />
          {/* The visible words are part of the name (axe label-content-name-mismatch, WCAG 2.5.3). */}
          ECR for all runs
        </button>
      </div>
    </section>
  );
}

function ApprovedRuns({
  runs,
  busy,
  onExport,
}: {
  runs: PayrollRun[];
  busy: string | null;
  /** Without it (no export permission) the runs are listed without their files. */
  onExport?: (run: PayrollRun, what: RunOutput, word: string) => void;
}) {
  const approved = runs
    .filter((r) => r.status === "approved" || r.status === "disbursed")
    .sort((a, b) => b.period.localeCompare(a.period));
  if (approved.length === 0)
    return (
      <EmptyState title="No approved payroll runs yet">
        The ECR and the ESI and PT registers are made from a run once it is approved.
      </EmptyState>
    );
  return (
    <section className={cn(cardClass, "overflow-hidden")} aria-labelledby="runs-h">
      <div className="border-b border-ac-border px-5 py-4">
        <h2 id="runs-h" className="text-[15px] font-semibold text-ac-fg">
          Monthly returns
        </h2>
        <p className="text-[12.5px] text-ac-muted">
          One file for each approved run. The ECR for a month, below, combines a month&apos;s runs. The arrear return
          is for a company that files salary arrears apart, as its statutory output settings say.
        </p>
      </div>
      <ScrollRegion label="Approved payroll runs table">
        <table aria-label="Approved payroll runs" className="w-full min-w-[640px] border-collapse text-[13px]">
          <thead>
            <tr>
              <th scope="col" className={thClass}>
                Run
              </th>
              <th scope="col" className={thClass}>
                Kind
              </th>
              <th scope="col" className={thClass}>
                Status
              </th>
              {onExport && (
                <th scope="col" className={cn(thClass, "text-right")}>
                  Files
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {approved.map((r) => (
              <tr key={r.id}>
                <td className={cn(tdClass, "font-medium")}>{runName(r)}</td>
                <td className={tdClass}>{KIND_WORDS[r.kind]}</td>
                <td className={tdClass}>{STATUS_WORDS[r.status]}</td>
                {onExport && (
                  <td className={cn(tdClass, "text-right")}>
                    <div className="flex flex-wrap justify-end gap-2">
                      {RUN_OUTPUTS.filter(([what]) => what !== "arrear-ecr" || r.kind === "regular").map(([what, word]) => (
                        <button
                          key={what}
                          type="button"
                          className={buttonClass}
                          disabled={busy !== null}
                          aria-busy={busy === `${r.id}:${what}`}
                          aria-label={`${word} for ${runName(r)} (download)`}
                          onClick={() => onExport(r, what, word)}
                        >
                          <Download aria-hidden="true" className="size-4" />
                          {word}
                        </button>
                      ))}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  );
}

function Form130Draft({
  api,
  today,
  busy,
  disabled,
  onDraft,
}: {
  api: ApiClient;
  today: string;
  busy: boolean;
  disabled: boolean;
  onDraft: (year: number, employeeId: string) => void;
}) {
  // IMP-191 (F2): Form No. 130 is from tax year 2026-27; earlier years are not offered.
  const years = form130Years(taxYearOf(today.slice(0, 7)));
  const [year, setYear] = useState(years[0] ?? FORM130_FIRST_YEAR);
  const [people] = useLoad(() => yearToDatePeople(api, year), [api, year]);
  const [chosen, setChosen] = useState<string>("");
  const list = people.kind === "ok" ? people.data : [];
  const employeeId = list.some((p) => p.id === chosen) ? chosen : (list[0]?.id ?? "");
  return (
    <section aria-labelledby="form130-h" className={cn(cardClass, "grid gap-3 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id="form130-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
          <FileText aria-hidden="true" className="size-4" />
          Form 130 Part B/C draft
        </h2>
        <p className="text-[12.5px] text-ac-muted">
          The quarterly salary and tax deducted (Part B) and the computation of income and tax (Part C) from the
          employee&apos;s approved runs, marked DRAFT, for your CA to reconcile with Form No. 130 from the income-tax
          portal. It is not the certificate. Form 24Q is prepared in the CA&apos;s utility. Form No. 130 applies from tax year
          2026-27; under the old regime the professional tax deducted is taken off salary income.
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled && employeeId) onDraft(year, employeeId);
        }}
      >
        <SelectField
          label="Tax year"
          value={String(year)}
          onChange={(e) => setYear(Number(e.target.value))}
          options={years.map((y) => ({ value: String(y), label: taxYearName(y) }))}
        />
        {people.kind === "loading" ? (
          <LoadingRows rows={1} label="Loading the employees paid in the tax year" />
        ) : people.kind !== "ok" ? (
          <p className="text-[12.5px] text-ac-muted">{failMessage(people)}</p>
        ) : list.length === 0 ? (
          <p className="text-[12.5px] text-ac-muted">No approved pay in this tax year yet.</p>
        ) : (
          <SelectField
            label="Employee"
            value={employeeId}
            onChange={(e) => setChosen(e.target.value)}
            options={list.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))}
          />
        )}
        <button type="submit" className={primaryClass} disabled={disabled || !employeeId}>
          <Busy busy={busy} label="Drafting…">
            Draft Form 130
          </Busy>
        </button>
      </form>
    </section>
  );
}

type Values = {
  rounding: StatutoryOutputSettings["ecrNcpRounding"];
  age: string;
  cutoff: string;
  frequency: StatutoryOutputSettings["ptStatementFrequency"];
  threshold: string;
  ceiling: string;
  ceilingFrom: string;
  arrears?: StatutoryOutputSettings["ecrArrears"]; // Z-28c2
};

function valuesOf(s: StatutoryOutputSettings): Values {
  return {
    rounding: s.ecrNcpRounding,
    age: String(s.epsAgeLimit),
    cutoff: s.epsNewMemberCutoff,
    frequency: s.ptStatementFrequency,
    threshold: s.ptQuarterlyThreshold,
    ceiling: s.pfWageCeiling,
    ceilingFrom: s.pfWageCeilingFrom,
    arrears: s.ecrArrears,
  };
}

/** The form's own checks, as the API makes them (IMP-191). */
export function checkValues(v: Values): Partial<Record<keyof Values, string>> {
  const out: Partial<Record<keyof Values, string>> = {};
  const age = Number(v.age);
  if (!/^\d+$/.test(v.age.trim()) || age < 50 || age > 70) out.age = "Enter an age from 50 to 70.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.cutoff)) out.cutoff = "Enter a date.";
  const amount = Number(v.threshold);
  if (!/^\d+(\.\d{1,2})?$/.test(v.threshold.trim()) || amount > 1000000) out.threshold = "Enter an amount from ₹0 to ₹10,00,000.";
  // IMP-187: the PF wage ceiling, whole rupees, and the day it applies from (not before the Code, 21 Nov 2025).
  const ceiling = Number(v.ceiling);
  if (!/^\d+(\.0{1,2})?$/.test(v.ceiling.trim()) || ceiling < 1000 || ceiling > 500000) out.ceiling = "Enter whole rupees from ₹1,000 to ₹5,00,000.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.ceilingFrom) || v.ceilingFrom < "2025-11-21") out.ceilingFrom = "Enter a date on or after 21 Nov 2025.";
  return out;
}

export function StatutoryOutputSettingsForm({ api, canManage, today }: { api: ApiClient; canManage: boolean; today?: string }) {
  const [state, reload] = useLoad(() => getStatutoryOutputSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  // Z-52b (KL-121): a change may be dated ahead.
  const areaSetting = area.kind === "ok" ? area.data.data.find((a) => a.area === "statutory_outputs") : undefined;
  const dated = useDated(areaSetting, today, canManage && !areaSetting?.lock);
  const [fromError, setFromError] = useState<string | undefined>(undefined);
  const [draft, setDraft] = useState<Partial<Values> | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Values, string>>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (state.kind === "loading") return <LoadingRows rows={3} label="Loading the statutory output settings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const etag = state.etag ?? s.version;
  const setting = area.kind === "ok" ? area.data.data.find((a) => a.area === "statutory_outputs") : undefined;
  const locked = !!setting?.lock;
  const editable = canManage && !locked;
  const v: Values = { ...valuesOf(s), ...draft };
  const change = (k: keyof Values, value: string) => setDraft((d) => ({ ...d, [k]: value }));

  async function save() {
    setMessage(null);
    setProblem(null);
    const bad = checkValues(v);
    setErrors(bad);
    const fe = dated.error();
    setFromError(fe);
    if (Object.keys(bad).length > 0 || fe) return;
    setBusy(true);
    const r = await saveStatutoryOutputSettings(
      api,
      {
        ecrNcpRounding: v.rounding,
        epsAgeLimit: Number(v.age),
        epsNewMemberCutoff: v.cutoff,
        ptStatementFrequency: v.frequency,
        ptQuarterlyThreshold: Number(v.threshold).toFixed(2),
        // IMP-187: the ceiling and its date only when changed; omitted keeps them.
        ...(draft?.ceiling !== undefined || draft?.ceilingFrom !== undefined
          ? { pfWageCeiling: Number(v.ceiling).toFixed(2), pfWageCeilingFrom: v.ceilingFrom }
          : {}),
        // Z-28c2: where the ECR carries arrears, only when changed.
        ...(draft?.arrears !== undefined && v.arrears ? { ecrArrears: v.arrears } : {}),
      },
      etag,
      dated.from,
    );
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    const datedWords = dated.refusal(r);
    if (datedWords) return setProblem(datedWords);
    if (r.kind === "ok") {
      setDraft(null);
      setMessage(
        dated.savedWords("Statutory output settings") ??
          "Statutory output settings saved. They apply to runs approved from now on; files of runs already approved keep their settings.",
      );
      dated.reset();
      return reload();
    }
    if (r.kind === "invalid" && r.fields.pfWageCeilingFrom === "closed_period") {
      setErrors({ ceilingFrom: "Approved payroll months keep their ceiling. Choose a date after the last approved month." });
      return;
    }
    setProblem(r.kind === "conflict" && r.code === "setting_locked" ? "An org admin has locked these settings." : failMessage(r));
    if (r.kind === "stale" || r.kind === "conflict") {
      setDraft(null);
      reload();
    }
  }

  return (
    <section aria-labelledby="output-settings-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id="output-settings-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
          Statutory outputs
          <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">Provisional</span>
        </h2>
        <p className="text-[12px] text-ac-muted">Source: {s.source}.</p>
        <p className="text-[12px] text-ac-muted">
          How the ECR counts half days of loss of pay, when EPS stops, the PF wage ceiling, how the professional tax
          statement is dated, and the format each file follows. Files of an approved run keep the
          settings in force when it was approved. Verify every file before filing.
        </p>
      </div>
      {locked && setting?.lock && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy settings.
        </p>
      )}
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void save();
        }}
      >
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">ECR: non-contributing (NCP) days</legend>
          {(
            [
              ["up", "Round half days up", "1.5 days of loss of pay is 2 NCP days (the owner's default, F5)."],
              ["down", "Round half days down", "1.5 days of loss of pay is 1 NCP day."],
            ] as const
          ).map(([value, label, hint]) => (
            <label key={value} className="flex items-start gap-2 text-[13px] text-ac-fg">
              <input
                type="radio"
                name="ncp-rounding"
                className="mt-0.5 size-4 accent-ac-primary"
                value={value}
                checked={v.rounding === value}
                disabled={!editable || busy}
                onChange={() => change("rounding", value)}
              />
              <span>
                {label}
                <span className="block text-[12px] text-ac-muted">{hint}</span>
              </span>
            </label>
          ))}
          <p className="text-[12px] text-ac-muted">
            Days before joining and after leaving count as NCP days too. Amounts are never rounded beyond what the ECR&apos;s
            whole rupees need.
          </p>
        </fieldset>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">ECR: salary arrears</legend>
          {(
            [
              ["in_month", "In the month's ECR", "The PF on arrears is filed with the month that pays them (as before)."],
              [
                "separate",
                "In a separate arrear return",
                "The month's ECR leaves out the PF on arrears, and each monthly run gives an EPF arrear return: EPFO's Arrear file, uploaded with the date the arrears were paid.",
              ],
            ] as const
          ).map(([value, label, hint]) => (
            <label key={value} className="flex items-start gap-2 text-[13px] text-ac-fg">
              <input
                type="radio"
                name="ecr-arrears"
                className="mt-0.5 size-4 accent-ac-primary"
                value={value}
                checked={v.arrears === value}
                disabled={!editable || busy}
                onChange={() => change("arrears", value)}
              />
              <span>
                {label}
                <span className="block text-[12px] text-ac-muted">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">Pension scheme (EPS)</legend>
          <p className="text-[12px] text-ac-muted">
            From the wage month a member is this age on its first day, no EPS is paid and the whole employer share goes to
            EPF. Deferred pension is not offered. A member who first joined EPF on or after the date below with pay above the
            ceiling may be recorded as outside EPS on their profile.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="EPS stops at age"
              type="number"
              inputMode="numeric"
              min={50}
              max={70}
              value={v.age}
              disabled={!editable || busy}
              error={errors.age}
              onChange={(e) => change("age", e.target.value)}
            />
            <TextField
              label="New members outside EPS from"
              type="date"
              value={v.cutoff}
              disabled={!editable || busy}
              error={errors.cutoff}
              onChange={(e) => change("cutoff", e.target.value)}
            />
          </div>
        </fieldset>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">PF wage ceiling</legend>
          <p className="text-[12px] text-ac-muted">
            The EPF, EPS and EDLI wage ceiling from the date below: ₹25,000 from 17 Sep 2026 by S.O. 5109(E). Earlier months
            keep the ceiling in force then (₹15,000). A month in which the ceiling changes is split by calendar days, and the
            Central Government&apos;s 1.16% stays on ₹15,000, for reconciliation only. Months already approved keep their
            ceiling. Owner-approved; awaiting adviser confirmation.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="PF wage ceiling (₹ a month)"
              inputMode="numeric"
              value={v.ceiling}
              disabled={!editable || busy}
              error={errors.ceiling}
              onChange={(e) => change("ceiling", e.target.value)}
            />
            <TextField
              label="Applies from"
              type="date"
              value={v.ceilingFrom}
              disabled={!editable || busy}
              error={errors.ceilingFrom}
              onChange={(e) => change("ceilingFrom", e.target.value)}
            />
          </div>
        </fieldset>
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-[13px] font-semibold text-ac-fg">Professional tax statement</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label="Statement period"
              value={v.frequency}
              disabled={!editable || busy}
              onChange={(e) => change("frequency", e.target.value)}
              options={(Object.keys(PT_FREQUENCY_WORDS) as Values["frequency"][]).map((k) => ({ value: k, label: PT_FREQUENCY_WORDS[k] }))}
            />
            <TextField
              label="Quarterly at or below (₹ of tax a month)"
              inputMode="decimal"
              value={v.threshold}
              disabled={!editable || busy || v.frequency !== "by_amount"}
              error={errors.threshold}
              onChange={(e) => change("threshold", e.target.value)}
            />
          </div>
          <p className="text-[12px] text-ac-muted">
            A quarterly statement is due 20 days after the quarter ends, a monthly one 20 days after the month (Karnataka s.6A).
          </p>
        </fieldset>
        <div className="grid gap-2">
          <h3 id="formats-h" className="text-[13px] font-semibold text-ac-fg">
            Formats
          </h3>
          <ul aria-labelledby="formats-h" className="grid gap-3">
            {s.formats.map((f) => (
              <li key={f.key} className="rounded-lg border border-ac-border px-4 py-3">
                <FormatFacts format={f} />
              </li>
            ))}
          </ul>
        </div>
        {editable && dated.control({ disabled: busy, error: fromError })}
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…">
                Save
              </Busy>
            </button>
            {draft && (
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                onClick={() => {
                  setDraft(null);
                  setErrors({});
                }}
              >
                Undo changes
              </button>
            )}
          </div>
        )}
      </form>
    </section>
  );
}

export function StatutoryFilingsScreen({ csrfToken, today, canExport }: { csrfToken: string; today: string; canExport: boolean }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <StatutoryFilings api={api} today={today} canExport={canExport} />;
}

export function StatutoryOutputSettingsScreen({ csrfToken, canManage }: { csrfToken: string; canManage: boolean }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <StatutoryOutputSettingsForm api={api} canManage={canManage} />;
}
