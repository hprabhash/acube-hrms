"use client";
// The team attendance view (Z-32c; owner decisions D-01, D-22b (8); KL-128 part): a manager's
// current direct reports, each one's month in counts, read as their own month reads it. Marks are
// recorded only; flags are questions for HR, never loss of pay until HR confirms one.
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, buttonClass, cardClass, IconTip } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Avatar, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { monthName, shiftMonth, teamMonth } from "./attendance-client";
import { hm } from "./flags-logic";

const COLUMNS = ["Worked days", "Leave", "Work from home", "Late", "Left early", "Missed check-out", "Flags", "Hours"] as const;

export function TeamAttendance({ api, today }: { api: ApiClient; today: string }) {
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [state, reload] = useLoad(() => teamMonth(api, month), [api, month]);
  const name = monthName(month);
  const count = (n: number) => (n === 0 ? <span className="text-ac-muted">0</span> : n);

  return (
    <section aria-labelledby="team-attendance-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex items-center justify-between gap-3 border-b border-ac-border px-5 py-3">
        <h2 id="team-attendance-h" className="text-[15px] font-semibold text-ac-fg">
          {name}
        </h2>
        <div className="flex gap-2">
          <IconTip tip="Previous month">
            <button type="button" className={cn(buttonClass, "px-2")} aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
          <IconTip tip="Next month">
            <button
              type="button"
              className={cn(buttonClass, "px-2")}
              aria-label="Next month"
              disabled={month >= current}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
        </div>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading team attendance" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <EmptyState title="Nobody to show">{`None of your direct reports for ${name}.`}</EmptyState>
      ) : (
        <ScrollRegion label="Team attendance, scrollable">
          <table aria-label={`Team attendance, ${name}`} className="w-full min-w-[860px] text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Person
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
                <tr key={r.employee.id} className="border-b border-ac-border last:border-0">
                  <td className={tdClass}>
                    <div className="flex items-center gap-3">
                      <Avatar name={r.employee.displayName} />
                      <div className="grid min-w-0">
                        <a href={`/team/members/${r.employee.id}`} className="truncate font-medium text-ac-link hover:underline">
                          {r.employee.displayName}
                        </a>
                        <span className="text-[12px] text-ac-muted">{r.employee.employeeCode}</span>
                      </div>
                    </div>
                  </td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.workedDays)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.leaveDays)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.workFromHomeDays)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.lateDays)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.earlyLeaveDays)}</td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{count(r.missedCheckOuts)}</td>
                  <td className={cn(tdClass, "text-right")}>
                    {r.openFlags > 0 ? (
                      <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[12px] font-medium text-ac-fg">{`${r.openFlags} for HR`}</span>
                    ) : (
                      <span className="text-ac-muted">None</span>
                    )}
                  </td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{hm(r.workedMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      <p className="border-t border-ac-border px-5 py-3 text-[12px] text-ac-muted">
        Marks are recorded only, never leave or pay. Flags are questions for HR; nothing is deducted until HR confirms one.
      </p>
    </section>
  );
}
