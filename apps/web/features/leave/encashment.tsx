"use client";
// Leave encashment on request (Z-92c; owner decision D-43; KL-122; provisional until a CA
// confirms). In the leave year's last month (December) an employee asks to encash earned days of a
// paid leave type that does not lapse, up to what the company allows (Leave policy; by default the
// days above the carry-forward cap), and may cancel a pending ask. HR covering the employee
// approves, which takes the days off the balance for payroll to pay with the next monthly run, or
// rejects. The API enforces every rule; these screens explain them.
import { useState } from "react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { Check, Send, X } from "lucide-react";
import { Busy, ErrorState, FormDialog, LoadingRows, SelectField, StatusPill, TextField, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { call, failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";

export type LeaveEncashment = Schemas["LeaveEncashmentRequest"];
type MyLeaveEncashments = Schemas["MyLeaveEncashments"];
type LeaveEncashmentList = Schemas["LeaveEncashmentList"];

const myEncashments = (api: ApiClient) => call<MyLeaveEncashments>(() => api.GET("/me/leave/encashments"));
const askEncashment = (api: ApiClient, body: Schemas["LeaveEncashmentCreate"]) =>
  call<LeaveEncashment>(() => api.POST("/me/leave/encashments", { params: { header: { "Idempotency-Key": crypto.randomUUID() } }, body }));
const cancelEncashment = (api: ApiClient, id: string) =>
  call<LeaveEncashment>(() => api.POST("/me/leave/encashments/{requestId}/cancel", { params: { path: { requestId: id } } }));
const listEncashments = (api: ApiClient) => call<LeaveEncashmentList>(() => api.GET("/leave/encashments"));
const decideEncashment = (api: ApiClient, id: string, body: Schemas["LeaveEncashmentDecision"]) =>
  call<LeaveEncashment>(() => api.POST("/leave/encashments/{requestId}/decision", { params: { path: { requestId: id } }, body }));

/** Words for each refusal the encashment endpoints define. */
export function encashProblem(f: Fail): string {
  const code = f.kind === "invalid" ? Object.values(f.fields)[0] : f.kind === "conflict" ? f.code : undefined;
  switch (code) {
    case "over_limit":
      return f.kind === "invalid"
        ? "That is more than you may ask to encash of this leave type."
        : "The balance or the company's limit no longer covers these days.";
    case "not_encashable":
      return "Only paid leave that does not lapse at the year end can be encashed.";
    case "window_closed":
      return "Leave can be encashed on request only in December, the leave year's last month.";
    case "pending_request":
      return "A request for this leave type is already waiting for HR.";
    case "not_cancellable":
      return "This request can no longer be cancelled: HR has decided it.";
    case "not_pending":
      return "This request has already been decided or cancelled.";
    case "year_closed":
      return "The leave year is closed, so these days can no longer be encashed on request.";
    case "invalid":
      return "Enter whole or half days, more than 0.";
    default:
      return failMessage(f);
  }
}

const daysWord = (d: string) => (d === "1" ? "1 day" : `${d} days`);

/** The employee's card on the Leave page: shown in December, or when they have asked this year. */
export function MyEncashment({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => myEncashments(api), [api]);
  const [leaveType, setLeaveType] = useState("");
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState<string | null>(null);
  // Outcomes are toasts (D-68); a refused ask stays inline beside the form. A request just made can
  // be cancelled from its toast (the same cancel as the row's button, while it is pending).
  const [problem, setProblem] = useState<string | null>(null);

  // No card while loading, or for someone without an employee record (the Leave page says why).
  if (state.kind === "loading" || state.kind === "not_found" || state.kind === "conflict" || state.kind === "forbidden") return null;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  if (!s.open && s.data.length === 0) return null;
  const askable = s.options.filter((o) => o.mayAsk !== "0");
  const chosen = askable.find((o) => o.leaveType.id === leaveType) ?? askable[0];

  async function ask() {
    if (!chosen) return;
    setProblem(null);
    setBusy(true);
    const r = await askEncashment(api, { leaveTypeId: chosen.leaveType.id, days: days.trim() });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return setProblem(encashProblem(r));
    setDays("");
    const asked = r.data;
    toasts.success({
      title: "Encashment requested",
      description: `You asked to encash ${daysWord(asked.days)} of ${asked.leaveType.name}. HR will decide.`,
      actions: [{ label: "Cancel request", onClick: () => void cancel(asked) }],
    });
    reload();
  }

  async function cancel(x: LeaveEncashment) {
    setProblem(null);
    setCancelling(x.id);
    const r = await cancelEncashment(api, x.id);
    setCancelling(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") toasts.error({ title: "Couldn't cancel the request", description: encashProblem(r) });
    else toasts.success({ title: "Request cancelled", description: "Your request is cancelled." });
    reload();
  }

  return (
    <section aria-labelledby="enc-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id="enc-h" className="text-[15px] font-semibold text-ac-fg">
          Encash leave
        </h2>
        <p className="text-[13px] text-ac-muted">
          In December you may ask to encash earned days of {s.year}, up to what the company allows. HR approves it, and payroll pays it with your next
          monthly salary; the days then leave your balance. These rules are provisional.
        </p>
      </div>
      {s.open && s.options.length > 0 && (
        <ScrollRegion label="Leave you may encash">
          <table className="w-full text-[13px]">
            <caption className="sr-only">Leave you may encash</caption>
            <thead>
              <tr>
                <th className={thClass}>Leave type</th>
                <th className={thClass}>Available</th>
                <th className={thClass}>Company limit</th>
                <th className={thClass}>You may still ask</th>
              </tr>
            </thead>
            <tbody>
              {s.options.map((o) => (
                <tr key={o.leaveType.id}>
                  <td className={tdClass}>{o.leaveType.name}</td>
                  <td className={cn(tdClass, "tabular-nums")}>{o.available}</td>
                  <td className={cn(tdClass, "tabular-nums")}>{o.limit}</td>
                  <td className={cn(tdClass, "tabular-nums")}>{o.mayAsk}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {s.open && chosen && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void ask();
          }}
        >
          {askable.length > 1 && (
            <SelectField
              label="Leave type"
              value={chosen.leaveType.id}
              onChange={(e) => setLeaveType(e.target.value)}
              options={askable.map((o) => ({ value: o.leaveType.id, label: o.leaveType.name }))}
            />
          )}
          <TextField
            label="Days to encash"
            inputMode="decimal"
            value={days}
            onChange={(e) => setDays(e.target.value)}
            hint={`Whole or half days, up to ${chosen.mayAsk} of ${chosen.leaveType.name}.`}
            required
          />
          <button type="submit" className={primaryClass} disabled={busy || days.trim() === ""}>
            <Busy busy={busy} label="Asking…" icon={Send}>
              Ask to encash
            </Busy>
          </button>
          {/* The refusal sits beside the button just pressed (UX-F-047). */}
          {problem && (
            <p role="alert" className="basis-full text-[13px] text-ac-error">
              {problem}
            </p>
          )}
        </form>
      )}
      {s.data.length > 0 && (
        <ul className="grid gap-2" aria-label="Your encashment requests">
          {s.data.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
              <span>
                {daysWord(x.days)} of {x.leaveType.name} <StatusPill status={x.status} />
                {x.decisionComment && <span className="text-ac-muted"> · {x.decisionComment}</span>}
              </span>
              {x.status === "pending" && (
                <button
                  type="button"
                  className={buttonClass}
                  disabled={cancelling === x.id}
                  aria-label={`Cancel the request for ${daysWord(x.days)} of ${x.leaveType.name}`}
                  onClick={() => void cancel(x)}
                >
                  <Busy busy={cancelling === x.id} label="Cancelling…">
                    Cancel
                  </Busy>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** HR's list of the year's requests, with Approve and Reject for those they may decide. */
export function EncashmentRequests({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => listEncashments(api), [api]);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<LeaveEncashment | null>(null);
  const [comment, setComment] = useState("");
  const [dialogProblem, setDialogProblem] = useState<string | null>(null);

  async function decide(x: LeaveEncashment, decision: "approve" | "reject") {
    setBusy(x.id);
    const body: Schemas["LeaveEncashmentDecision"] = decision === "reject" && comment.trim() ? { decision, comment: comment.trim() } : { decision };
    const r = await decideEncashment(api, x.id, body);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      if (decision === "reject") return setDialogProblem(encashProblem(r));
      toasts.error({ title: "Couldn't approve the request", description: encashProblem(r) });
      return reload();
    }
    setRejecting(null);
    setComment("");
    // The outcome is a toast (D-68); no Undo: a decision reaches the employee and payroll.
    toasts.success(
      decision === "approve"
        ? { title: "Encashment approved", description: "Approved. Payroll pays it with the next monthly run." }
        : { title: "Encashment rejected", description: "Rejected. The days stay in the balance." },
    );
    reload();
  }

  const label = (x: LeaveEncashment) => `${daysWord(x.days)} of ${x.leaveType.name} for ${x.employee.displayName}`;
  return (
    <section aria-labelledby="encr-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id="encr-h" className="text-[15px] font-semibold text-ac-fg">
          Encashment requests
        </h2>
        <p className="text-[13px] text-ac-muted">
          Employees ask in December to encash earned leave, up to the limit on the Policy tab. Approving takes the days off their balance; payroll pays them
          with the next monthly run at the leave policy&apos;s encashment rate. Provisional until the CA confirms.
        </p>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={3} label="Loading encashment requests" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : state.data.data.length === 0 ? (
        <p className="text-[13px] text-ac-muted">No requests in {state.data.year}.</p>
      ) : (
        <ScrollRegion label="Leave encashment requests">
          <table className="w-full text-[13px]">
            <caption className="sr-only">Leave encashment requests</caption>
            <thead>
              <tr>
                <th className={thClass}>Employee</th>
                <th className={thClass}>Leave type</th>
                <th className={thClass}>Days</th>
                <th className={thClass}>Status</th>
                <th className={thClass}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {state.data.data.map((x) => (
                <tr key={x.id}>
                  <td className={tdClass}>
                    {x.employee.displayName} <span className="text-ac-muted">{x.employee.employeeCode}</span>
                  </td>
                  <td className={tdClass}>{x.leaveType.name}</td>
                  <td className={cn(tdClass, "tabular-nums")}>{x.days}</td>
                  <td className={tdClass}>
                    <StatusPill status={x.status} />
                  </td>
                  <td className={tdClass}>
                    {x.status === "pending" && x.canDecide && (
                      <span className="flex gap-2">
                        <button
                          type="button"
                          className={primaryClass}
                          disabled={busy === x.id}
                          aria-label={`Approve ${label(x)}`}
                          onClick={() => void decide(x, "approve")}
                        >
                          <Busy busy={busy === x.id} label="Approving…" icon={Check}>
                            Approve
                          </Busy>
                        </button>
                        <button
                          type="button"
                          className={buttonClass}
                          disabled={busy === x.id}
                          aria-label={`Reject ${label(x)}`}
                          onClick={() => {
                            setDialogProblem(null);
                            setComment("");
                            setRejecting(x);
                          }}
                        >
                          <X aria-hidden="true" className="size-4" />
                          Reject
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      <FormDialog
        open={rejecting != null}
        onOpenChange={(o) => !o && setRejecting(null)}
        title="Reject the request"
        description={rejecting ? `${label(rejecting)}. The days stay in the balance.` : undefined}
        submitLabel="Reject"
        busy={busy != null}
        problem={dialogProblem}
        onSubmit={() => rejecting && void decide(rejecting, "reject")}
        tone="danger"
      >
        <TextField label="Reason (optional)" value={comment} maxLength={2000} onChange={(e) => setComment(e.target.value)} />
      </FormDialog>
    </section>
  );
}
