"use client";
// On duty (UX-A-034; owner decision D-82, 2026-12-27; IMP-400) on My attendance: the employee's
// requests with their decision, Request on duty (whole days, or part of one day with its hours, the
// place and the reason) in the page's right drawer, and Withdraw for a pending request or an approved
// one that has not started. The leave approver decides it; an approved day counts as present.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Check, MapPin } from "lucide-react";
import { FormDrawer, Segmented, TextAreaField } from "@/components/app/form-drawer";
import { Busy, EmptyLine, ErrorState, LoadingRows, StatusPill, TextField, buttonClass, cardClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { cancelOnDuty, myOnDuty, onDutyLength, onDutyProblem, onDutyWhen, requestOnDuty, type OnDuty } from "./on-duty-client";

const STATUS: Record<OnDuty["status"], string> = { pending: "Pending", approved: "Approved", rejected: "Rejected", cancelled: "Withdrawn" };

export function OnDutySection({ api, today, onChanged }: { api: ApiClient; today: string; onChanged?: () => void }) {
  const [state, reload] = useLoad(() => myOnDuty(api), [api]);
  const [asking, setAsking] = useState(false);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);

  async function withdraw(o: OnDuty) {
    setWithdrawing(o.id);
    const r = await cancelOnDuty(api, o.id);
    setWithdrawing(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") toasts.success({ title: "On duty withdrawn", description: `Your on duty for ${onDutyWhen(o)} is withdrawn.` });
    else toasts.error({ title: "Couldn't withdraw on duty", description: r.kind === "conflict" ? "It was decided or has started." : failMessage(r) });
    reload();
    onChanged?.();
  }

  return (
    <section aria-labelledby="od-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="od-h" className="text-[15px] font-semibold text-ac-fg">
            On duty
          </h2>
          <p className="text-[12px] text-ac-muted">Working away from the office, like a client visit or travel? Ask your approver; approved days count as present.</p>
        </div>
        <button type="button" className={buttonClass} onClick={() => setAsking(true)}>
          <MapPin aria-hidden="true" className="size-4" />
          Request on duty
        </button>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading your on-duty requests" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={state.kind === "conflict" ? "Your account is not linked to an employee record." : failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <EmptyLine title="No on-duty requests yet">When you ask to be on duty, it appears here with its decision.</EmptyLine>
      ) : (
        <ScrollRegion label="My on-duty requests, scrollable">
          <table aria-label="My on-duty requests" role="table" className="ac-stack w-full sm:min-w-[620px] border-t border-ac-border text-[13px]">
            <thead role="rowgroup">
              <tr role="row" className="border-b border-ac-border">
                <th scope="col" role="columnheader" className={thClass}>
                  When
                </th>
                <th scope="col" role="columnheader" className={thClass}>
                  Where
                </th>
                <th scope="col" role="columnheader" className={thClass}>
                  Status
                </th>
                <th scope="col" role="columnheader" className={cn(thClass, "text-right")}>
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {state.data.data.map((o) => (
                <tr key={o.id} role="row" className="border-b border-ac-border last:border-0">
                  <td role="cell" className={tdClass}>
                    <div className="grid">
                      <span className="font-medium text-ac-fg">{onDutyWhen(o)}</span>
                      <span className="text-[12px] text-ac-muted">{onDutyLength(o)}</span>
                    </div>
                  </td>
                  <td role="cell" className={tdClass}>
                    <div className="grid">
                      <span className="text-ac-fg">{o.place}</span>
                      <span className="max-w-[260px] truncate text-[12px] text-ac-muted">{o.reason}</span>
                    </div>
                  </td>
                  <td role="cell" className={tdClass}>
                    <div className="grid justify-items-start gap-0.5">
                      <StatusPill status={o.status === "cancelled" ? "inactive" : o.status} label={STATUS[o.status]} />
                      {o.decisionComment && <span className="max-w-[220px] truncate text-[12px] text-ac-muted">{o.decisionComment}</span>}
                    </div>
                  </td>
                  <td role="cell" className={cn(tdClass, "text-right")}>
                    {(o.status === "pending" || (o.status === "approved" && o.startDate > today)) && (
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={withdrawing === o.id}
                        aria-label={`Withdraw on duty for ${onDutyWhen(o)}`}
                        onClick={() => void withdraw(o)}
                      >
                        <Busy busy={withdrawing === o.id} label="Withdrawing…">
                          Withdraw
                        </Busy>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {asking && (
        <OnDutyDrawer
          api={api}
          today={today}
          onClose={() => setAsking(false)}
          onDone={(o) => {
            setAsking(false);
            toasts.success({
              title: "On duty requested",
              description: `Your on duty for ${onDutyWhen(o)} at ${o.place} is waiting for approval.`,
              actions: [{ label: "Withdraw", onClick: () => void withdraw(o) }],
            });
            reload();
            onChanged?.();
          }}
        />
      )}
    </section>
  );
}

type Span = "days" | "part";
type Field = "startDate" | "endDate" | "fromTime" | "toTime" | "place" | "reason";

function OnDutyDrawer({ api, today, onClose, onDone }: { api: ApiClient; today: string; onClose: () => void; onDone: (o: OnDuty) => void }) {
  const [span, setSpan] = useState<Span>("days");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [from, setFrom] = useState("14:00");
  const [to, setTo] = useState("18:00");
  const [place, setPlace] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    const e: typeof errors = {};
    if (!start) e.startDate = "Choose the day.";
    if (span === "days") {
      if (!end || end < start) e.endDate = "The end is on or after the start.";
      else if (end.slice(0, 7) !== start.slice(0, 7)) e.endDate = "Keep a request in one month; ask again for the next.";
    } else if (!/^\d{2}:\d{2}$/.test(from) || !/^\d{2}:\d{2}$/.test(to) || to <= from) e.toTime = "The end time is after the start time.";
    if (place.trim().length < 2) e.place = "Say where, like the client's office or the city.";
    if (reason.trim().length < 3) e.reason = "Say what the work is, for your approver.";
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await requestOnDuty(
      api,
      span === "days"
        ? { startDate: start, endDate: end, place: place.trim(), reason: reason.trim() }
        : { startDate: start, endDate: start, fromTime: from, toTime: to, place: place.trim(), reason: reason.trim() },
    );
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    const p = onDutyProblem(r);
    if (p?.field) setErrors({ [p.field]: p.message });
    else setProblem(p?.message ?? failMessage(r));
  }

  return (
    <FormDrawer
      title="Request on duty"
      description="Goes to your approver. Approved days count as present; a part day counts its hours."
      submitLabel="Send request"
      submitIcon={<Check aria-hidden="true" className="size-4" />}
      busy={busy}
      problem={problem}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Segmented
        label="How long?"
        required
        value={span}
        options={[
          { value: "days", label: "Whole days" },
          { value: "part", label: "Part of a day" },
        ]}
        onChange={setSpan}
      />
      {span === "days" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="From" type="date" value={start} required error={errors.startDate} onChange={(e) => setStart(e.target.value)} />
          <TextField label="To" type="date" value={end} min={start} required error={errors.endDate} onChange={(e) => setEnd(e.target.value)} />
        </div>
      ) : (
        <>
          <TextField label="Day" type="date" value={start} required error={errors.startDate} onChange={(e) => setStart(e.target.value)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="From time" type="time" value={from} required onChange={(e) => setFrom(e.target.value)} />
            <TextField label="To time" type="time" value={to} required error={errors.toTime} onChange={(e) => setTo(e.target.value)} />
          </div>
        </>
      )}
      <TextField label="Place" value={place} required maxLength={120} placeholder="e.g. Client office, Guindy" error={errors.place} onChange={(e) => setPlace(e.target.value)} />
      <TextAreaField label="Reason" required value={reason} maxLength={500} placeholder="e.g. Go-live support at the client" error={errors.reason} onChange={setReason} />
    </FormDrawer>
  );
}
