"use client";
// The full-and-final statement, shared by the exit sheet's Full & final tab and payroll's
// settlement page (IMP-126b; Exits.dc.html kvSec "Settlement" L2367, FFT L2337): the API's lines
// with their labels, in its order, signed ("−₹" for deductions and recoveries), then "Net payable";
// what is still owed; the notes (info lines, not counted, each with how it was worked out); the due
// dates with overdue badges; the gratuity review and the monthly run that already paid the month.
// Additions to the design (recorded, IMP-074): the API's lines replace the design's six fixed
// ones, paise are shown when not zero, and the notes, receivable and due dates are drawn.
import { useId, useState } from "react";
import { CircleHelp, Download, Info, TriangleAlert } from "lucide-react";
import { Busy, buttonClass, IconTip } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import type { Fail, Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { saveFile } from "@/lib/save-file";
import { SOFT } from "@/features/helpdesk/helpdesk-parts";
import type { Schemas } from "@acube/api-client";
import { isZero, money } from "./payroll-logic";
import type { Settlement } from "./payroll-client";
import { lineMeaning } from "./settlement-explain";
import { dueRows, ffStatus, lineAmount, statementRows } from "./settlement-logic";
import { plainSource } from "@/lib/plain-source";

const chip = "inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full px-2 text-[12px] font-semibold whitespace-nowrap";

/** The design's F&F status chip: Not started, Calculating, Awaiting approval, Approved, Paid. */
export function FfChip({ status, runStatus }: { status: Schemas["ExitStatus"] | null; runStatus?: Schemas["PayrollRunStatus"] }) {
  const [label, tone] = ffStatus(status, runStatus);
  return (
    <span className={cn(chip, SOFT[tone])}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

export function OverdueBadge() {
  return <span className={cn("ml-2 inline-flex h-5 items-center rounded px-1.5 text-[11px] font-semibold", SOFT.error)}>Overdue</span>;
}

function Row({ k, v, sub, strong, about }: { k: string; v: React.ReactNode; sub?: string; strong?: boolean; about?: string }) {
  const panel = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("flex items-start justify-between gap-4 py-1.5", strong && "border-t border-ac-border pt-2.5")}>
      <dt className={cn("grid min-w-0 gap-0.5", strong ? "font-semibold text-ac-fg" : "text-ac-fg-2")}>
        <span className="flex flex-wrap items-center gap-1.5 break-words">
          {k}
          {/* Z-27g (D-14 (6)): what the head is, on request. */}
          {about && (
            <IconTip tip={`What is ${k}?`}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panel}
                aria-label={`What is ${k}?`}
                onClick={() => setOpen((o) => !o)}
                className="grid size-5 place-items-center rounded-full text-ac-muted outline-none hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
              >
                <CircleHelp aria-hidden="true" className="size-3.5" />
              </button>
            </IconTip>
          )}
        </span>
        {about && (
          <span id={panel} hidden={!open} className="rounded-md bg-ac-surface-2 px-2 py-1 text-[12px] break-words text-ac-fg-2">
            {about}
          </span>
        )}
        {sub && <span className="text-[12px] break-words text-ac-muted">{sub}</span>}
      </dt>
      <dd className={cn("shrink-0 text-right whitespace-nowrap tabular-nums", strong ? "font-semibold text-ac-fg" : "text-ac-fg")}>{v}</dd>
    </div>
  );
}

function Section({ title, level, children, aside }: { title: string; level: 2 | 3; children: React.ReactNode; aside?: React.ReactNode }) {
  const id = useId();
  const H = level === 2 ? "h2" : "h3";
  return (
    <section aria-labelledby={id} className="grid gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <H id={id} className={cn("font-semibold text-ac-fg", level === 2 ? "text-[15px]" : "text-[13px]")}>
          {title}
        </H>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** The statement: Settlement, Notes and Due dates, with the alerts the API raises. */
export function SettlementStatement({
  s,
  level = 3,
  runStatus,
}: {
  s: Settlement;
  /** The headings' level: 3 inside the exit sheet, 2 on payroll's page. */
  level?: 2 | 3;
  runStatus?: Schemas["PayrollRunStatus"];
}) {
  const { counted, notes } = statementRows(s);
  return (
    <div className="grid gap-4 text-[13px]">
      {s.gratuityReview && (
        <div role="note" className={cn("flex items-start gap-2 rounded-lg border border-ac-warning/40 px-3 py-2", SOFT.warning)}>
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p className="grid gap-0.5 text-ac-fg">
            <span className="font-semibold">Gratuity needs a review</span>
            {s.gratuityReviewReason && <span className="text-[12.5px] text-ac-fg-2">{s.gratuityReviewReason}</span>}
          </p>
        </div>
      )}
      {s.monthPaidByRun && (
        <p className="flex items-start gap-2 rounded-lg bg-ac-surface-2 px-3 py-2 text-[12.5px] text-ac-fg-2">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-info" />
          The monthly run already paid the final month, so this settlement pays only what it did not.
        </p>
      )}
      <Section title="Settlement" level={level} aside={<FfChip status={s.status} runStatus={runStatus} />}>
        <dl>
          {counted.map((l) => (
            <Row key={l.position} k={l.label} sub={plainSource(l.basis)} about={lineMeaning(l)} v={lineAmount(l)} />
          ))}
          <Row k="Net payable" v={money(s.net)} strong />
          {!isZero(s.receivable) && <Row k={`Still owed by ${s.employee.displayName}`} v={money(s.receivable)} />}
        </dl>
      </Section>
      {notes.length > 0 && (
        <Section title="Notes" level={level}>
          <dl>
            {notes.map((l) => (
              <Row key={l.position} k={l.label} sub={plainSource(l.basis)} about={lineMeaning(l)} v={lineAmount(l)} />
            ))}
          </dl>
        </Section>
      )}
      <Section title="Due dates" level={level}>
        <dl>
          {dueRows(s).map((r) => (
            <Row
              key={r.label}
              k={r.label}
              v={
                <>
                  {r.date}
                  {r.overdue && <OverdueBadge />}
                </>
              }
            />
          ))}
        </dl>
      </Section>
    </div>
  );
}

/** Fetches a PDF with the session and saves it under `name`; a refusal is said in place. */
export function PdfButton({
  label,
  name,
  get,
  refuse,
  disabled,
  describedBy,
  className,
}: {
  label: string;
  name: string;
  get: () => Promise<Result<Blob>>;
  refuse: (f: Fail) => string;
  disabled?: boolean;
  describedBy?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setProblem(null);
    const r = await get();
    setBusy(false);
    if (r.kind === "ok") return saveFile(name, r.data);
    if (r.kind === "signed_out") return goToSignIn();
    setProblem(`Couldn't download the PDF. ${refuse(r)}`);
  }
  return (
    <div className="grid gap-1.5">
      <button
        type="button"
        className={cn(buttonClass, className)}
        disabled={disabled || busy}
        aria-describedby={describedBy}
        onClick={() => void go()}
      >
        <Busy busy={busy} label="Downloading the PDF" icon={Download}>
          {label}
        </Busy>
      </button>
      {problem && (
        <p role="alert" className="text-[12.5px] text-ac-error">
          {problem}
        </p>
      )}
    </div>
  );
}
