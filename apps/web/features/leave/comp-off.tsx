"use client";
// Compensatory off (Z-30b; KL-91 part; owner decision D-20 (1)) on My leave: the credit left to use,
// each weekly off or holiday worked with its recorded time, credit and expiry, a request for another
// day (the approver approves it only if attendance shows the work), and withdrawing one still pending.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Busy, ErrorState, FormDialog, LoadingRows, StatusPill, TextField, buttonClass, cardClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { askCompOff, type CompOff, dayMonthYear, daysLabel, hoursText, myCompOff, shortDate, withdrawCompOff } from "./leave-client";

const STATUS: Record<CompOff["status"], string> = { pending: "Pending", approved: "Approved", rejected: "Rejected", cancelled: "Withdrawn" };

const FIELD_TEXT: Record<string, string> = {
  not_off_day: "Choose a weekly off or holiday you worked.",
  too_old: "This day is too long ago to ask for.",
  invalid: "Choose a day you have already worked, since you joined.",
};
const CONFLICT_TEXT: Record<string, string> = {
  already_requested: "You have already asked for this day.",
  comp_off_off: "Your company does not take compensatory off requests.",
  no_approver: "Nobody can approve your request yet; ask HR to set your reporting manager.",
  not_cancellable: "This request was already decided.",
};

export function CompOffSection({ api, today }: { api: ApiClient; today: string }) {
  const [state, reload] = useLoad(() => myCompOff(api), [api]);
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);

  async function withdraw(c: CompOff) {
    setMessage(null);
    setProblem(null);
    setWithdrawing(c.id);
    const r = await withdrawCompOff(api, c.id);
    setWithdrawing(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") setMessage(`Your request for ${shortDate(c.workDate)} is withdrawn.`);
    else setProblem((r.kind === "conflict" && r.code && CONFLICT_TEXT[r.code]) || failMessage(r));
    reload();
  }

  const d = state.kind === "ok" ? state.data : null;
  return (
    <section aria-labelledby="co-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="co-h" className="text-[15px] font-semibold text-ac-fg">
            Compensatory off
          </h2>
          {d && (
            <p className="text-[12px] text-ac-muted">
              {`A full day for ${hoursText(d.fullDayMinutes)} worked, half a day for ${hoursText(d.halfDayMinutes)}; unused credit expires ${d.expiryDays} days after it is credited.`}
            </p>
          )}
        </div>
        {d && (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-[13px] font-semibold text-ac-fg">{`${daysLabel(d.available)} to use`}</p>
            {d.enabled && (
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setMessage(null);
                  setProblem(null);
                  setAsking(true);
                }}
              >
                Ask for compensatory off
              </button>
            )}
          </div>
        )}
      </div>
      {message && (
        <p role="status" className="mx-5 mb-3 rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="mx-5 mb-3 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          {problem}
        </p>
      )}
      {state.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading compensatory off" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : (
        <>
          {!state.data.enabled && <p className="border-t border-ac-border px-5 py-3 text-[13px] text-ac-muted">Your company does not take compensatory off requests.</p>}
          {state.data.data.length === 0 ? (
            state.data.enabled && (
              <p className="border-t border-ac-border px-5 py-3 text-[13px] text-ac-muted">
                Worked a weekly off or a holiday? Ask for compensatory off once the day is over.
              </p>
            )
          ) : (
            <ScrollRegion label="Compensatory off requests">
              <table className="w-full text-[13px]">
                <caption className="sr-only">Compensatory off requests</caption>
                <thead>
                  <tr className="border-y border-ac-border bg-ac-surface-2">
                    <th scope="col" className={thClass}>
                      Day worked
                    </th>
                    <th scope="col" className={thClass}>
                      Time recorded
                    </th>
                    <th scope="col" className={thClass}>
                      Credit
                    </th>
                    <th scope="col" className={thClass}>
                      Status
                    </th>
                    <th scope="col" className={cn(thClass, "text-right")}>
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {state.data.data.map((c) => (
                    <tr key={c.id} className="border-b border-ac-border last:border-0">
                      <td className={tdClass}>
                        <div className="grid">
                          <span className="text-ac-fg">{shortDate(c.workDate)}</span>
                          <span className="max-w-[260px] truncate text-[12px] text-ac-muted">{c.reason}</span>
                        </div>
                      </td>
                      <td className={tdClass}>{c.workedMinutes == null ? "—" : c.workedMinutes === 0 ? "None yet" : hoursText(c.workedMinutes)}</td>
                      <td className={tdClass}>
                        {c.days ? (
                          <div className="grid">
                            <span className="text-ac-fg">{daysLabel(c.days)}</span>
                            {c.expiresOn && (
                              <span className={cn("text-[12px]", c.expiresOn < today ? "text-ac-warning" : "text-ac-muted")}>
                                {`${c.expiresOn < today ? "Expired" : "Expires"} ${dayMonthYear(c.expiresOn)}`}
                              </span>
                            )}
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className={tdClass}>
                        <div className="grid justify-items-start gap-0.5">
                          <StatusPill status={c.status === "cancelled" ? "inactive" : c.status} label={STATUS[c.status]} />
                          {c.decisionComment && <span className="max-w-[220px] truncate text-[12px] text-ac-muted">{c.decisionComment}</span>}
                        </div>
                      </td>
                      <td className={cn(tdClass, "text-right")}>
                        {c.status === "pending" && (
                          <button
                            type="button"
                            className={buttonClass}
                            disabled={withdrawing === c.id}
                            aria-label={`Withdraw the request for ${shortDate(c.workDate)}`}
                            onClick={() => void withdraw(c)}
                          >
                            <Busy busy={withdrawing === c.id} label="Withdrawing…">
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
        </>
      )}
      {asking && (
        <AskDialog
          api={api}
          today={today}
          onClose={() => setAsking(false)}
          onAsked={(c) => {
            setAsking(false);
            setMessage(`Your request for ${shortDate(c.workDate)} went to your approver.`);
            reload();
          }}
        />
      )}
    </section>
  );
}

function AskDialog({ api, today, onClose, onAsked }: { api: ApiClient; today: string; onClose: () => void; onAsked: (c: CompOff) => void }) {
  const [day, setDay] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit() {
    setProblem(null);
    setErrors({});
    const e: Record<string, string> = {};
    if (!day) e.workDate = "Choose the day you worked.";
    if (!reason.trim()) e.reason = "Say what you worked on.";
    if (Object.keys(e).length > 0) return setErrors(e);
    setBusy(true);
    const r = await askCompOff(api, { workDate: day, reason: reason.trim() });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onAsked(r.data);
    if (r.kind === "invalid") {
      const f: Record<string, string> = {};
      for (const [k, code] of Object.entries(r.fields)) f[k] = k === "workDate" ? (FIELD_TEXT[code] ?? "Check the day.") : "Check this field.";
      setErrors(f);
      return setProblem("Check the highlighted fields.");
    }
    setProblem((r.kind === "conflict" && r.code && CONFLICT_TEXT[r.code]) || failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Ask for compensatory off"
      description="For a weekly off or holiday you worked. Your approver approves it only if your attendance shows the work that day."
      submitLabel="Send to approver"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Day worked" type="date" value={day} max={today} required error={errors.workDate} onChange={(e) => setDay(e.target.value)} />
      <TextField label="What did you work on?" value={reason} maxLength={500} required error={errors.reason} onChange={(e) => setReason(e.target.value)} />
    </FormDialog>
  );
}
