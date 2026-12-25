"use client";
// The overtime report (Z-32g1; owner decision D-22b (5); research 2026-12-15 section 2, provisional
// defaults): each person's weeks with overtime in a month, and how each week was counted. Counted
// for everyone; paid only for people HR marks eligible, with consent and the manager's approval.
import { Fragment, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, buttonClass, cardClass, IconTip } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Avatar, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { monthName, overtimeMonth, shiftMonth, shortDay } from "./attendance-client";
import { hm } from "./flags-logic";

// Z-32g2 (D-22b (5)): whether the person's overtime is paid, and the manager's approval.
function pay(r: Schemas["OvertimeRow"]): string {
  if (!r.eligible) return "Not eligible for overtime pay";
  if (!r.approval) return `${hm(r.payableMinutes)} payable, not approved yet`;
  return `Approved ${hm(r.approval.minutes)} of ${hm(r.payableMinutes)} payable, by ${r.approval.approvedBy}`;
}

const COLUMNS = ["Worked", "Beyond the daily caps", "Beyond the week", "Overtime"] as const;

export function OvertimeReport({ api, today }: { api: ApiClient; today: string }) {
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [state, reload] = useLoad(() => overtimeMonth(api, month), [api, month]);
  const name = monthName(month);
  const limit = state.kind === "ok" ? hm(state.data.weeklyLimitMinutes) : "48 h";
  const num = cn(tdClass, "text-right tabular-nums");

  return (
    <section aria-labelledby="overtime-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex items-center justify-between gap-3 border-b border-ac-border px-5 py-3">
        <h2 id="overtime-h" className="text-[15px] font-semibold text-ac-fg">
          {`Overtime, ${name}`}
        </h2>
        <div className="flex gap-2">
          <IconTip tip="Previous month">
            <button type="button" className={cn(buttonClass, "px-2")} aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
          <IconTip tip="Next month">
            <button type="button" className={cn(buttonClass, "px-2")} aria-label="Next month" disabled={month >= current} onClick={() => setMonth(shiftMonth(month, 1))}>
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
        </div>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading overtime" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <EmptyState title="No overtime">{`None for ${name}.`}</EmptyState>
      ) : (
        <ScrollRegion label="Overtime, scrollable">
          <table aria-label={`Overtime, ${name}`} className="w-full min-w-[720px] text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Person or week
                </th>
                {COLUMNS.map((c) => (
                  <th key={c} scope="col" className={cn(thClass, "text-right")}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {state.data.data.map((r) => (
                <Fragment key={r.employee.id}>
                  <tr className="border-b border-ac-border bg-ac-surface-2">
                    <td className={tdClass} colSpan={4}>
                      <div className="flex items-center gap-3">
                        <Avatar name={r.employee.displayName} />
                        <div className="grid min-w-0">
                          <span className="truncate font-medium text-ac-fg">{r.employee.displayName}</span>
                          <span className="text-[12px] text-ac-muted">{`${r.employee.employeeCode} · ${pay(r)}`}</span>
                        </div>
                      </div>
                    </td>
                    <td className={cn(num, "font-semibold")}>{hm(r.minutes)}</td>
                  </tr>
                  {r.weeks.map((w) => (
                    <tr key={w.weekStart} className="border-b border-ac-border last:border-0">
                      <td className={cn(tdClass, "pl-14 text-ac-muted")}>{`Week of ${shortDay(w.weekStart)}`}</td>
                      <td className={num}>{hm(w.workedMinutes)}</td>
                      <td className={num}>{hm(w.dailyExcessMinutes)}</td>
                      <td className={num}>{hm(w.weeklyExcessMinutes)}</td>
                      <td className={num}>{hm(w.minutes)}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      <p className="border-t border-ac-border px-5 py-3 text-[12px] text-ac-muted">
        {`A week (Monday to Sunday, in the month of its Sunday) counts the time beyond each day's state daily cap or beyond ${limit} in the week, whichever is more, rounded to the half hour (under 15 minutes nothing). Counted for everyone; paid only for people HR marks eligible, with their consent and the manager's approval.`}
      </p>
    </section>
  );
}
