"use client";
// Voluntary PF (UX-D-021; Payslips.dc.html L1345 and L1388-1401; owner decision D-78 (4), provisional):
//  - VpfCard, on My payroll's Salary tab: the percentage in force and a request for another (0 to 100%
//    of basic plus DA), which payroll approves; the next salary deducts it; once a tax year.
//  - PfContributionCard, on the Declaration tab: the PF option payroll records (Z-21c), read-only. The
//    design lets the employee pick it; here payroll records it (D-10), so the card says to ask payroll.
//  - PayrollVpfSection, on payroll's Loans & advances: requests to approve or reject with a reason, never
//    one's own; and the latest decisions.
// Deviations: the design's interest-tax note names a threshold, which is not stated here (no statutory
// figure without its source); "Save" is "Ask payroll", as payroll approves it.
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { buttonClass, cardClass, ErrorState, FormDialog, LoadingRows, primaryClass, TextField } from "@/components/app/kit";
import { Busy } from "@/components/app/busy";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDate } from "@/features/employees/employees";
import { money, monthName, paise, rupees, shortMonth } from "./payroll-logic";
import { approveVpf, cancelVpf, myVpf, payrollVpf, rejectVpf, requestVpf, type MyVpf, type PayrollVpfRow } from "./vpf-client";

const panel = cn(cardClass, "flex min-w-0 flex-col gap-3.5 px-5 py-[18px]");
const panelHead = "flex-1 text-[15px] leading-[22px] font-semibold text-ac-fg";
const note = "text-[12px] text-ac-muted";

/** The design's choices (0 to 20%), with the decision's higher ones up to 100%, and whatever is in force. */
const CHOICES = [0, 2, 4, 6, 8, 10, 15, 20, 25, 50, 75, 100];

/** pct percent of a month's basic plus DA, to the rupee, half up (the run's rule, payrun.VPFOf). */
export function vpfAmount(wagesMonthly: string, pct: number): string {
  const p = (paise(wagesMonthly) * BigInt(pct) + 5000n) / 10000n;
  return rupees(p * 100n);
}

function refusal(f: Fail): string {
  if (f.kind === "conflict") {
    switch (f.code) {
      case "vpf_pending":
        return "You already have a request waiting for payroll.";
      case "changed_this_year":
        return "Voluntary PF changes once a tax year.";
      case "not_pf_member":
        return "Voluntary PF goes with your PF, and no PF has been deducted from your salary yet.";
      case "not_pending":
        return "This request has already been decided.";
    }
  }
  if (f.kind === "invalid" && f.fields.percent) return "That is the percentage you already have.";
  if (f.kind === "invalid" && f.fields.reason) return "Give a reason, in 3 to 300 characters.";
  if (f.kind === "forbidden") return "You can't decide your own request, or you don't have permission to decide these.";
  return failMessage(f);
}

// ---- The employee ----

export function VpfCard({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => myVpf(api), [api]);
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  if (state.kind === "loading") return <LoadingRows rows={2} label="Loading your voluntary PF" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const d: MyVpf = state.data;
  const chosen = pick ?? d.percent;
  const choices = CHOICES.includes(d.percent) ? CHOICES : [...CHOICES, d.percent].sort((a, b) => a - b);
  const last = d.history[0];
  const locked = d.changedThisYear && !d.pending;

  async function ask() {
    setBusy(true);
    const r = await requestVpf(api, chosen);
    setBusy(false);
    if (r.kind === "ok") {
      toasts.success({ title: "Request sent to payroll", description: `${chosen}% of basic. Payroll approves it; the next salary deducts it.` });
      setPick(null);
      reload();
    } else if (r.kind === "signed_out") goToSignIn();
    else toasts.error({ title: "Couldn't send the request", description: refusal(r) });
  }
  async function cancel(id: string) {
    setBusy(true);
    const r = await cancelVpf(api, id);
    setBusy(false);
    if (r.kind === "ok") {
      toasts.success({ title: "Request cancelled" });
      reload();
    } else if (r.kind === "signed_out") goToSignIn();
    else toasts.error({ title: "Couldn't cancel the request", description: refusal(r) });
  }

  return (
    <section aria-labelledby="vpf-h" className={panel}>
      <div className="flex items-baseline gap-2">
        <h2 id="vpf-h" className={panelHead}>
          Voluntary PF (VPF)
        </h2>
        <span className="text-[12px] text-ac-muted">{d.percent > 0 ? `${d.percent}% extra` : "Off"}</span>
      </div>
      <p className="text-[13px] text-ac-fg-2">
        Put more than the 12% into your PF. It earns the same EPF interest and counts under the old regime&apos;s investment deductions. Your company doesn&apos;t match VPF.
      </p>
      {!d.pfMember ? (
        <p className={note}>Voluntary PF goes with your PF. You can ask for it once PF is deducted from your salary.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-[13px] text-ac-fg-2">
              Extra contribution
              <select
                value={String(chosen)}
                disabled={locked || Boolean(d.pending) || busy}
                onChange={(e) => setPick(Number(e.target.value))}
                className="h-[34px] rounded-[6px] border border-ac-input bg-ac-card px-2 text-[13px] text-ac-fg disabled:opacity-60"
              >
                {choices.map((c) => (
                  <option key={c} value={c}>{`${c}% of basic`}</option>
                ))}
              </select>
            </label>
            <span className="min-w-[9rem] flex-1 text-[13px] font-semibold tabular-nums">
              {chosen > 0 && d.wagesMonthly ? `${money(vpfAmount(d.wagesMonthly, chosen))} more a month` : chosen > 0 ? "" : "Not contributing"}
            </span>
            {d.pending ? (
              <button type="button" className={cn(buttonClass, "h-8")} disabled={busy} onClick={() => void cancel(d.pending!.id)}>
                <Busy busy={busy} label="Cancelling…">
                  Cancel request
                </Busy>
              </button>
            ) : (
              <button type="button" className={cn(primaryClass, "h-8")} disabled={locked || busy || chosen === d.percent} onClick={() => void ask()}>
                <Busy busy={busy} label="Sending…">
                  Ask payroll
                </Busy>
              </button>
            )}
          </div>
          <p className={note} role="status">
            {d.pending
              ? `${d.pending.percent}% of basic is waiting for payroll's approval.`
              : locked
                ? `You changed it this tax year. You can change it again from April ${d.taxYear + 1}.`
                : last?.status === "rejected"
                  ? `Payroll did not approve ${last.percent}%: ${last.decisionReason ?? ""}`
                  : d.since && d.percent > 0
                    ? `Deducted from ${monthName(d.since)}. Payroll approves a change; the next salary deducts it, once a tax year.`
                    : "Payroll approves it; the next salary deducts it. You can change it once a tax year."}
          </p>
        </>
      )}
    </section>
  );
}

const PF_OPTIONS: { value: MyVpf["pfOption"]; label: string; sub: string }[] = [
  { value: "none", label: "Capped at the wage ceiling", sub: "12% of basic up to the PF wage ceiling" },
  { value: "employee", label: "12% of your full basic", sub: "You alone contribute on wages above the ceiling" },
  { value: "joint", label: "12% of your full basic, matched", sub: "You and the company both contribute on your full wages" },
];

export function PfContributionCard({ api }: { api: ApiClient }) {
  const [state] = useLoad(() => myVpf(api), [api]);
  if (state.kind === "loading") return <LoadingRows rows={2} label="Loading your PF contribution" />;
  // Read-only and beside the declaration: a failed read leaves the declaration's own messages alone.
  if (state.kind !== "ok") return null;
  const on = state.data.pfOption;
  return (
    <section aria-labelledby="pfc-h" className={panel}>
      <div className="flex items-baseline gap-2">
        <h2 id="pfc-h" className={panelHead}>
          PF contribution
        </h2>
        <span className="text-[12px] text-ac-muted">Employee share, every month</span>
      </div>
      <ul className="grid gap-2.5 min-[480px]:grid-cols-2 min-[1100px]:grid-cols-1 min-[1300px]:grid-cols-2">
        {PF_OPTIONS.filter((o) => o.value !== "joint" || on === "joint").map((o) => (
          <li
            key={o.value}
            aria-current={o.value === on ? true : undefined}
            className={cn("grid gap-0.5 rounded-lg border px-3.5 py-3", o.value === on ? "border-ac-primary bg-ac-primary-soft" : "border-ac-border")}
          >
            <span className="flex items-center gap-2 text-[13px] font-semibold text-ac-fg">
              <span aria-hidden="true" className={cn("grid size-3.5 place-items-center rounded-full border", o.value === on ? "border-ac-primary" : "border-ac-border-strong")}>
                {o.value === on && <span className="size-1.5 rounded-full bg-ac-primary" />}
              </span>
              {o.label}
            </span>
            <span className="text-[12px] text-ac-muted">{o.sub}</span>
          </li>
        ))}
      </ul>
      <p className={note}>Payroll records this option. To change it, ask payroll.</p>
    </section>
  );
}

// ---- Payroll ----

export function PayrollVpfSection({ api, canManage, selfId }: { api: ApiClient; canManage: boolean; selfId: string | null }) {
  const [rows, setRows] = useState<PayrollVpfRow[] | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<PayrollVpfRow | null>(null);
  useEffect(() => {
    let live = true;
    void payrollVpf(api).then((r) => {
      if (!live) return;
      if (r.kind === "signed_out") goToSignIn();
      else setRows(r.kind === "ok" ? [...r.data.data] : []);
    });
    return () => {
      live = false;
    };
  }, [api, version]);
  const reload = () => setVersion((n) => n + 1);
  // Secondary to the page: nothing while loading, and nothing when nobody has asked.
  if (!rows || rows.length === 0) return null;
  const pending = rows.filter((r) => r.election.status === "pending").length;

  async function approve(r: PayrollVpfRow) {
    setBusy(r.election.id);
    const res = await approveVpf(api, r.election.id);
    setBusy(null);
    if (res.kind === "ok") {
      const start = res.data.election.startPeriod;
      toasts.success({ title: "Voluntary PF approved", description: `${r.employee.name} · ${r.election.percent}% of basic${start ? `, from the ${monthName(start)} run` : ""}.` });
      reload();
    } else if (res.kind === "signed_out") goToSignIn();
    else toasts.error({ title: "Couldn't approve the request", description: refusal(res) });
  }

  return (
    <section aria-labelledby="vpf-requests-h" className={cn(cardClass, "overflow-hidden")}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 pt-3.5 pb-3">
        <h2 id="vpf-requests-h" className="text-[15px] font-semibold text-ac-fg">
          Voluntary PF requests
        </h2>
        <p className="text-[12.5px] text-ac-muted">{pending > 0 ? `${pending} waiting · ` : ""}A percentage of basic, deducted from the next salary once approved; once a tax year</p>
      </div>
      <ul className="border-t border-ac-border">
        {rows.map((r) => {
          const own = r.employee.id === selfId;
          const waiting = r.election.status === "pending";
          return (
            <li key={r.election.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-ac-border px-4 py-2.5 text-[13px] last:border-b-0">
              <div className="min-w-[min(12rem,100%)] flex-1">
                <p className="font-medium text-ac-fg">{r.employee.name}</p>
                <p className="text-[12px] text-ac-muted">{`${r.employee.code} · asked ${formatDate(r.election.requestedAt.slice(0, 10))}`}</p>
              </div>
              <span className="tabular-nums text-ac-fg-2">{waiting ? `${r.current}% → ${r.election.percent}% of basic` : `${r.election.percent}% of basic`}</span>
              <span className="ml-auto inline-flex items-center gap-2">
                {!waiting ? (
                  <span className="text-[12px] text-ac-muted">
                    {r.election.status === "approved" && r.election.startPeriod ? `Approved from ${shortMonth(r.election.startPeriod)}` : "Not approved"}
                  </span>
                ) : own ? (
                  <span className="text-[12px] text-ac-muted">Your request</span>
                ) : canManage ? (
                  <>
                    <button type="button" aria-label={`Reject voluntary PF for ${r.employee.name}`} className={cn(buttonClass, "h-8")} disabled={busy !== null} onClick={() => setRejecting(r)}>
                      Reject
                    </button>
                    <button type="button" aria-label={`Approve voluntary PF for ${r.employee.name}`} className={cn(primaryClass, "h-8")} disabled={busy !== null} onClick={() => void approve(r)}>
                      <Busy busy={busy === r.election.id} label="Approving…">
                        Approve
                      </Busy>
                    </button>
                  </>
                ) : (
                  <span className="text-[12px] text-ac-muted">Waiting for payroll</span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {rejecting && (
        <RejectDialog
          row={rejecting}
          onClose={() => setRejecting(null)}
          send={(reason) => rejectVpf(api, rejecting.election.id, reason)}
          onDone={() => {
            toasts.success({ title: "Request rejected", description: `${rejecting.employee.name} · ${rejecting.election.percent}% of basic` });
            setRejecting(null);
            reload();
          }}
        />
      )}
    </section>
  );
}

function RejectDialog({
  row,
  onClose,
  send,
  onDone,
}: {
  row: PayrollVpfRow;
  onClose: () => void;
  send: (reason: string) => ReturnType<typeof rejectVpf>;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const bad = reason.trim().length < 3 || reason.trim().length > 300;
  async function submit() {
    setTried(true);
    setProblem(null);
    if (bad) return;
    setBusy(true);
    const r = await send(reason.trim());
    setBusy(false);
    if (r.kind === "ok") onDone();
    else if (r.kind === "signed_out") goToSignIn();
    else setProblem(refusal(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Reject this request?"
      description={`${row.employee.name} asked for voluntary PF of ${row.election.percent}% of basic. They see your reason.`}
      submitLabel="Reject request"
      tone="danger"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} error={tried && bad ? "Give a reason, in 3 to 300 characters." : undefined} />
    </FormDialog>
  );
}
