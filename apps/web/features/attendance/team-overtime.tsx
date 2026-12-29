"use client";
// The manager's overtime approval (Z-32g2; owner decision D-22b (5)): a direct report's overtime
// for a month as the HR report counts it, what is payable (weeks starting while HR had marked them
// eligible, with consent) and the approval, at most the payable time. Payroll pays only approved
// overtime; an approval can change until the month's payroll is approved.
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, EmptyState, ErrorState, LoadingRows, buttonClass, cardClass, IconTip } from "@/components/app/kit";
import { toasts } from "@/components/app/toast";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Avatar } from "@/features/employees/employees";
import { RecordEditor } from "@/features/organization/record-editor";
import { approveOvertime, monthName, shiftMonth, teamOvertime, type OvertimeRow } from "./attendance-client";
import { hm } from "./flags-logic";

const small = "rounded-md border border-ac-border px-2.5 py-1 text-[12px] font-medium text-ac-fg hover:bg-ac-surface-2";

function summary(r: OvertimeRow): string {
  if (!r.eligible) return `${hm(r.minutes)} counted · not eligible for overtime pay`;
  const approved = r.approval ? `${hm(r.approval.minutes)} approved` : "not approved";
  return `${hm(r.minutes)} counted · ${hm(r.payableMinutes)} payable · ${approved}`;
}

export function TeamOvertime({ api, today }: { api: ApiClient; today: string }) {
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [state, reload] = useLoad(() => teamOvertime(api, month), [api, month]);
  const [approving, setApproving] = useState<OvertimeRow | null>(null);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);
  const name = monthName(month);

  // A refusal is an error toast: a banner above the list would push the row just used away (UX-F-047).
  async function withdraw(r: OvertimeRow) {
    setWithdrawing(r.employee.id);
    const res = await approveOvertime(api, r.employee.id, month, 0);
    setWithdrawing(null);
    if (res.kind === "ok") reload();
    else
      toasts.error({
        title: "Couldn't withdraw the approval",
        description: res.kind === "conflict" ? "This month's payroll is approved: the approval can no longer change." : failMessage(res),
      });
  }

  return (
    <section aria-labelledby="team-overtime-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex items-center justify-between gap-3 border-b border-ac-border px-5 py-3">
        <h2 id="team-overtime-h" className="text-[15px] font-semibold text-ac-fg">
          {`Overtime, ${name}`}
        </h2>
        <div className="flex gap-2">
          <IconTip tip="Previous overtime month">
            <button type="button" className={cn(buttonClass, "px-2")} aria-label="Previous overtime month" onClick={() => setMonth(shiftMonth(month, -1))}>
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
          <IconTip tip="Next overtime month">
            <button
              type="button"
              className={cn(buttonClass, "px-2")}
              aria-label="Next overtime month"
              disabled={month >= current}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </IconTip>
        </div>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={3} label="Loading team overtime" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <EmptyState title="No overtime">{`No overtime for your team in ${name}.`}</EmptyState>
      ) : (
        <ul aria-label={`Overtime, ${name}`} className="divide-y divide-ac-border">
          {state.data.data.map((r) => (
            <li key={r.employee.id} aria-label={r.employee.displayName} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <Avatar name={r.employee.displayName} />
              <div className="grid min-w-0 flex-1 basis-56">
                <span className="truncate text-[13px] font-medium text-ac-fg">{r.employee.displayName}</span>
                <span className="text-[12px] text-ac-muted">{summary(r)}</span>
              </div>
              {r.eligible && r.payableMinutes > 0 && (
                <div className="flex gap-2">
                  <button type="button" className={small} aria-label={r.approval ? `Change the approval for ${r.employee.displayName}` : `Approve overtime for ${r.employee.displayName}`} onClick={() => setApproving(r)}>
                    {r.approval ? "Change" : "Approve"}
                  </button>
                  {r.approval && (
                    <button type="button" className={small} aria-label={`Withdraw the approval for ${r.employee.displayName}`} disabled={withdrawing !== null} onClick={() => void withdraw(r)}>
                      <Busy busy={withdrawing === r.employee.id} label="Withdrawing…">
                        Withdraw
                      </Busy>
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-ac-border px-5 py-3 text-[12px] text-ac-muted">
        Overtime is counted for everyone, but paid only for people HR marks eligible, with their written consent, and only as you approve it here. You can change an
        approval until the month&apos;s payroll is approved.
      </p>
      <RecordEditor<OvertimeRow>
        open={approving !== null}
        onOpenChange={(o) => !o && setApproving(null)}
        title={`Approve overtime for ${approving?.employee.displayName ?? ""}`}
        submitLabel="Approve"
        fields={[
          {
            name: "hours",
            label: "Hours to approve",
            required: true,
            inputType: "number",
            hint: approving ? `Up to ${approving.payableMinutes / 60} hours payable in ${name}.` : undefined,
          },
        ]}
        initial={{ hours: approving ? String((approving.approval?.minutes ?? approving.payableMinutes) / 60) : "" }}
        editing={false}
        conflictField="hours"
        check={(v) => {
          const h = Number(v.hours);
          const most = (approving?.payableMinutes ?? 0) / 60;
          return { hours: Number.isFinite(h) && h > 0 && h <= most && (h * 2) % 1 === 0 ? undefined : `Approve at most ${most} hours, in half hours.` };
        }}
        conflictMessages={{
          period_closed: "This month's payroll is approved: the approval can no longer change.",
          not_eligible: "Nothing is payable: the employee was not eligible in these weeks.",
        }}
        invalidMessages={{ minutes: { over_payable: "Approve at most the payable overtime." } }}
        save={(v) => approveOvertime(api, approving?.employee.id ?? "", month, Math.round(Number(v.hours) * 60))}
        onSaved={() => {
          setApproving(null);
          reload();
        }}
      />
    </section>
  );
}
