"use client";
// Payroll runs (PAY-005; Payroll.dc.html): every month's run, newest first, and opening the
// next one. The API refuses a second run for a month and a run before settings exist.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import {
  cardClass,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  primaryClass,
  TextField,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { listRuns, openRun, runRefusal, type PayrollRun } from "./payroll-client";
import { money, monthName, nextPeriod } from "./payroll-logic";
import { RunStatus } from "./run";

const lastDay = (period: string) => {
  const [y, m] = period.split("-").map(Number);
  return `${period}-${String(new Date(Date.UTC(y!, m!, 0)).getUTCDate()).padStart(2, "0")}`;
};

export function PayrollRuns({ api, canManage, today }: { api: ApiClient; canManage: boolean; today: string }) {
  const [state, reload] = useLoad(() => listRuns(api), [api]);
  const [opening, setOpening] = useState(false);
  const runs = state.kind === "ok" ? state.data : [];

  const action = canManage && state.kind === "ok" && (
    <button type="button" className={primaryClass} onClick={() => setOpening(true)}>
      <Plus aria-hidden="true" className="size-4" />
      Open a run
    </button>
  );

  return (
    <div className="grid gap-4">
      {action && <div className="flex justify-end">{action}</div>}
      {state.kind === "loading" ? (
        <LoadingRows label="Loading payroll runs" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : runs.length === 0 ? (
        <EmptyState title="No payroll runs yet">
          {canManage ? "Open a run for the month to compute everyone's pay." : "Runs appear here once payroll opens one."}
        </EmptyState>
      ) : (
        <section className={cn(cardClass, "overflow-hidden")} aria-label="Payroll runs">
          <ScrollRegion label="Payroll runs table">
            <table className="w-full min-w-[760px] border-collapse text-[13px]">
              <thead className="border-b border-ac-border bg-ac-surface-2">
                <tr>
                  <th scope="col" className={thClass}>Month</th>
                  <th scope="col" className={thClass}>Status</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Employees</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Gross</th>
                  <th scope="col" className={cn(thClass, "text-right")}>Net pay</th>
                  <th scope="col" className={thClass}>Pay date</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-b border-ac-border last:border-0 hover:bg-ac-hover">
                    <td className={tdClass}>
                      <Link
                        href={`/payroll/runs/${r.id}`}
                        className="font-semibold text-ac-link outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                      >
                        {monthName(r.period)}
                      </Link>
                    </td>
                    <td className={tdClass}>
                      <RunStatus status={r.status} />
                    </td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{r.status === "draft" ? "—" : r.totals.employees}</td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{r.status === "draft" ? "—" : money(r.totals.gross)}</td>
                    <td className={cn(tdClass, "text-right tabular-nums")}>{r.status === "draft" ? "—" : money(r.totals.net)}</td>
                    <td className={tdClass}>{formatDate(r.payDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </section>
      )}
      {opening && (
        <OpenRun api={api} suggested={nextPeriod(runs.map((r) => r.period), today)} onClose={() => setOpening(false)} />
      )}
    </div>
  );
}

function OpenRun({ api, suggested, onClose }: { api: ApiClient; suggested: string; onClose: () => void }) {
  const router = useRouter();
  const [period, setPeriod] = useState(suggested);
  const [payDate, setPayDate] = useState(lastDay(suggested));
  const [errors, setErrors] = useState<{ period?: string; payDate?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) e.period = "Choose the month.";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payDate)) e.payDate = "Choose the pay date.";
    else if (payDate < `${period}-01`) e.payDate = "The pay date can't be before the month starts.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setProblem(null);
    const r = await openRun(api, { period, payDate });
    setBusy(false);
    if (r.kind === "ok") {
      router.push(`/payroll/runs/${(r.data as PayrollRun).id}`);
      return;
    }
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      setErrors({
        period: r.fields.period ? "Choose a month." : undefined,
        payDate: r.fields.payDate ? "The pay date must fall in the month or the month after." : undefined,
      });
      return;
    }
    setProblem((r.kind === "conflict" || r.kind === "forbidden" ? runRefusal(r.code) : "") || failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Open a payroll run"
      description="Everyone employed on some day of the month is included. You can add this month's changes before computing."
      submitLabel="Open run"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField
        label="Month"
        type="month"
        value={period}
        error={errors.period}
        onChange={(e) => {
          setPeriod(e.target.value);
          if (/^\d{4}-\d{2}$/.test(e.target.value)) setPayDate(lastDay(e.target.value));
        }}
        required
      />
      <TextField
        label="Pay date"
        type="date"
        value={payDate}
        error={errors.payDate}
        hint="The day salaries reach bank accounts."
        onChange={(e) => setPayDate(e.target.value)}
        required
      />
    </FormDialog>
  );
}
