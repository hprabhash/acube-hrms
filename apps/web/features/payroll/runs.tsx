"use client";
// Payroll runs (PAY-005; Payroll.dc.html): every month's run and its off-cycle runs (IMP-092),
// newest first, and opening the next one.
import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { buttonClass, cardClass, EmptyState, ErrorState, LoadingRows, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { listRuns } from "./payroll-client";
import { money, nextPeriod, runName } from "./payroll-logic";
import { OpenRunDialog } from "./open-run";
import { OffCycleTag, RunStatus } from "./run";

export function PayrollRuns({ api, canManage, today }: { api: ApiClient; canManage: boolean; today: string }) {
  const [state, reload] = useLoad(() => listRuns(api), [api]);
  const [opening, setOpening] = useState<"regular" | "off_cycle" | null>(null);
  const runs = state.kind === "ok" ? state.data : [];

  const action = canManage && state.kind === "ok" && (
    <>
      <button type="button" className={buttonClass} onClick={() => setOpening("off_cycle")}>
        Off-cycle run
      </button>
      <button type="button" className={primaryClass} onClick={() => setOpening("regular")}>
        <Plus aria-hidden="true" className="size-4" />
        Open a run
      </button>
    </>
  );

  return (
    <div className="grid gap-4">
      {action && <div className="flex flex-wrap justify-end gap-2">{action}</div>}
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
                        {runName(r)}
                      </Link>
                      {r.kind === "off_cycle" && <OffCycleTag />}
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
        <OpenRunDialog
          api={api}
          offCycle={opening === "off_cycle"}
          suggested={opening === "off_cycle" ? today.slice(0, 7) : nextPeriod(runs.filter((r) => r.kind !== "off_cycle").map((r) => r.period), today)}
          onClose={() => setOpening(null)}
        />
      )}
    </div>
  );
}
