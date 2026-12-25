"use client";
// An employee's leave, on their profile (LVE-005): balances for a year and the adjustments HR
// made, each with its reason (audited). HR adjusts with leave.manage; nobody adjusts their own.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Plus } from "lucide-react";
import { EmptyState, ErrorState, FormDialog, LoadingRows, SelectField, TextField, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, formatDate, tdClass, thClass } from "@/features/employees/employees";
import { adjust, employeeBalances, listAdjustments, listTypes, type LeaveBalance } from "./leave-client";
import { BalanceCells } from "./my-leave";

export function EmployeeLeave({ api, employeeId, name, year, canManage }: { api: ApiClient; employeeId: string; name: string; year: number; canManage: boolean }) {
  const [shownYear, setYear] = useState(year);
  const [balances, reloadBalances] = useLoad(() => employeeBalances(api, employeeId, shownYear), [api, employeeId, shownYear]);
  const [adjustments, reloadAdjustments] = useLoad(() => listAdjustments(api, employeeId), [api, employeeId]);
  const [adding, setAdding] = useState(false);
  return (
    <div className="grid gap-6">
      <section aria-labelledby="ebal-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ac-border px-5 py-4">
          <h2 id="ebal-h" className="text-[15px] font-semibold text-ac-fg">
            Leave balances
          </h2>
          <div className="flex flex-wrap items-end gap-2">
            <SelectField
              label="Year"
              className="w-28"
              value={String(shownYear)}
              onChange={(e) => setYear(Number(e.target.value))}
              options={[year + 1, year, year - 1].map((y) => ({ value: String(y), label: String(y) }))}
            />
            {canManage && (
              <button type="button" className={primaryClass} onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" className="size-4" />
                Adjust balance
              </button>
            )}
          </div>
        </div>
        {balances.kind === "loading" ? (
          <LoadingRows rows={1} label="Loading balances" />
        ) : balances.kind !== "ok" ? (
          <ErrorState message={failMessage(balances)} onRetry={reloadBalances} />
        ) : (
          <BalanceCells balances={balances.data} label={`${name}'s balances for ${shownYear}`} />
        )}
      </section>
      <section aria-labelledby="adj-h" className={cn(cardClass, "min-w-0")}>
        <h2 id="adj-h" className="px-5 py-4 text-[15px] font-semibold text-ac-fg">
          Adjustments
        </h2>
        {adjustments.kind === "loading" ? (
          <LoadingRows rows={2} label="Loading adjustments" />
        ) : adjustments.kind !== "ok" ? (
          <ErrorState message={failMessage(adjustments)} onRetry={reloadAdjustments} />
        ) : adjustments.data.length === 0 ? (
          <div className="border-t border-ac-border">
            <EmptyState title="No adjustments">Balances follow the leave types' days a year and the requests taken.</EmptyState>
          </div>
        ) : (
          <ScrollRegion label="Adjustments, scrollable">
            <table aria-label="Adjustments" className="w-full min-w-[600px] border-t border-ac-border text-[13px]">
              <thead>
                <tr className="border-b border-ac-border">
                  <th scope="col" className={thClass}>
                    Leave
                  </th>
                  <th scope="col" className={thClass}>
                    Days
                  </th>
                  <th scope="col" className={thClass}>
                    Reason
                  </th>
                  <th scope="col" className={thClass}>
                    By
                  </th>
                </tr>
              </thead>
              <tbody>
                {adjustments.data.map((a) => (
                  <tr key={a.id} className="border-b border-ac-border last:border-0">
                    <td className={tdClass}>
                      {a.leaveType.name} · {a.year}
                    </td>
                    <td className={cn(tdClass, "font-medium tabular-nums")}>{Number(a.days) > 0 ? `+${a.days}` : a.days}</td>
                    <td className={cn(tdClass, "break-words")}>{a.reason}</td>
                    <td className={tdClass}>
                      <div className="grid">
                        <span>{a.createdBy.displayName}</span>
                        <span className="text-[12px] text-ac-muted">{formatDate(a.createdAt.slice(0, 10))}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </section>
      {adding && (
        <AdjustDialog
          api={api}
          employeeId={employeeId}
          name={name}
          year={shownYear}
          balances={balances.kind === "ok" ? balances.data : []}
          onClose={() => setAdding(false)}
          onDone={(text) => {
            setAdding(false);
            // The outcome is a toast (D-68). No Undo: an adjustment is audited with its reason; a
            // correction is another adjustment.
            toasts.success({ title: "Balance adjusted", description: text });
            reloadBalances();
            reloadAdjustments();
          }}
        />
      )}
    </div>
  );
}

function AdjustDialog({
  api,
  employeeId,
  name,
  year,
  balances,
  onClose,
  onDone,
}: {
  api: ApiClient;
  employeeId: string;
  name: string;
  year: number;
  balances: LeaveBalance[];
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const [types] = useLoad(() => listTypes(api), [api]);
  const [typeId, setTypeId] = useState("");
  const [days, setDays] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const options = types.kind === "ok" ? types.data.map((t) => ({ value: t.id, label: t.name })) : [];
  const chosen = typeId || options[0]?.value || "";
  const current = balances.find((b) => b.leaveType.id === chosen);

  async function submit() {
    setProblem(null);
    setErrors({});
    const e: Record<string, string> = {};
    if (!/^-?\d{1,3}(\.[05])?$/.test(days.trim()) || Number(days) === 0) e.days = "Enter whole or half days other than zero, such as 2 or -1.5.";
    if (!reason.trim()) e.reason = "Give a reason; it is kept with the adjustment.";
    if (Object.keys(e).length) return setErrors(e);
    setBusy(true);
    const r = await adjust(api, employeeId, { leaveTypeId: chosen, year, days: days.trim(), reason: reason.trim() });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(`${name}'s ${r.data.leaveType.name.toLowerCase()} for ${year} adjusted by ${days.trim()} days.`);
    if (r.kind === "forbidden") return setProblem("You can't adjust your own leave. Ask another HR administrator.");
    if (r.kind === "conflict") return setProblem("That would take the balance below zero.");
    if (r.kind === "invalid") return setErrors({ days: r.fields.days ? "Enter whole or half days, up to 365 either way." : "", reason: r.fields.reason ? "Give a reason of up to 500 characters." : "" });
    setProblem(failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Adjust balance"
      description={`Add or take away days for ${name} in ${year}. The change and its reason are recorded.`}
      submitLabel="Adjust"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <SelectField label="Leave type" value={chosen} onChange={(e) => setTypeId(e.target.value)} options={options} />
      <TextField
        label="Days"
        inputMode="decimal"
        value={days}
        hint={current?.available != null ? `Available now: ${current.available}. Use a minus sign to take days away.` : "Use a minus sign to take days away."}
        error={errors.days || undefined}
        onChange={(e) => setDays(e.target.value)}
      />
      <TextField label="Reason" value={reason} maxLength={500} required error={errors.reason || undefined} onChange={(e) => setReason(e.target.value)} />
    </FormDialog>
  );
}
