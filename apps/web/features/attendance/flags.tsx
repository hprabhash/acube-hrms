"use client";
// Flags for HR (IMP-157; owner decision 2026-12-16 items 2 and 3; BR-ATT-001 provisional defaults):
// the half-day and "Absent?" days of the people HR's attendance grant covers, and HR's decision on
// each with a reason. Never automatic: only a confirmation makes a day loss of pay, which payroll
// reads like unpaid leave. A flag in an approved payroll month is frozen. The server decides every
// refusal; the words here say why.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Busy, EmptyState, ErrorState, FormDialog, LoadingRows, buttonClass, cardClass, inputClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Avatar, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { decideFlag, listFlags, shortDay, type AttendanceFlag, type AttendanceFlagStatus } from "./attendance-client";
import { flagProblem, flagWords } from "./flags-logic";

const FILTERS: { id: AttendanceFlagStatus | ""; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "confirmed_lop", label: "Loss of pay" },
  { id: "dismissed", label: "Dismissed" },
  { id: "", label: "All" },
];

const STATUS_WORDS: Record<AttendanceFlagStatus, string> = { open: "Open", confirmed_lop: "Loss of pay, confirmed", dismissed: "Dismissed" };

const who = (f: AttendanceFlag) => `${f.employee.displayName}, ${shortDay(f.workDate)}`;

export function AttendanceFlags({ api }: { api: ApiClient }) {
  const [status, setStatus] = useState<AttendanceFlagStatus | "">("open");
  const [state, reload] = useLoad(() => listFlags(api, status ? { status } : {}), [api, status]);
  const [more, setMore] = useState<{ status: string; data: AttendanceFlag[]; next: string | null; busy: boolean } | null>(null);
  const [deciding, setDeciding] = useState<AttendanceFlag | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const extra = more?.status === status ? more : null;
  const rows = state.kind === "ok" ? [...state.data.data, ...(extra?.data ?? [])] : [];
  const next = extra ? extra.next : state.kind === "ok" ? (state.data.page.nextCursor ?? null) : null;
  const closed = state.kind === "ok" ? state.data.closedThrough : null;

  async function showMore() {
    if (!next) return;
    setMore({ status, data: extra?.data ?? [], next, busy: true });
    const r = await listFlags(api, { ...(status ? { status } : {}), cursor: next });
    if (r.kind === "signed_out") return goToSignIn();
    setMore(
      r.kind === "ok"
        ? { status, data: [...(extra?.data ?? []), ...r.data.data], next: r.data.page.nextCursor ?? null, busy: false }
        : { status, data: extra?.data ?? [], next, busy: false },
    );
  }

  function refresh() {
    setMore(null);
    reload();
  }

  return (
    <section aria-labelledby="flags-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-end justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="flags-h" className="text-[15px] font-semibold text-ac-fg">
            Flags for HR
          </h2>
          <p className="text-[12px] text-ac-muted">
            Past working days with less than the half-day hours worked, or with no check-in and no leave. Nothing is deducted until HR confirms a flag as loss of pay.
          </p>
          {closed && (
            <p className="text-[12px] text-ac-muted">
              Payroll is approved up to {shortDay(closed)}: decisions up to then are final, and flags left open can still be decided; a confirmed day is charged in the
              next monthly run.
            </p>
          )}
        </div>
        <div role="group" aria-label="Show" className="flex flex-wrap gap-1 rounded-lg border border-ac-border p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={status === f.id}
              onClick={() => {
                setMessage(null);
                setStatus(f.id);
              }}
              className={cn("rounded-md px-2.5 py-1 text-[12px] font-medium", status === f.id ? "bg-ac-primary-soft text-ac-fg" : "text-ac-muted hover:text-ac-fg")}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {message && (
        <p role="status" className="mx-5 mb-3 rounded-lg bg-ac-success-soft px-4 py-2 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading flags" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No flags">{status === "open" ? "No day is waiting for HR." : "No flags have this status in the last two months."}</EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Flags for HR, scrollable">
          <table aria-label="Flags for HR" className="w-full min-w-[760px] border-t border-ac-border text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Employee
                </th>
                <th scope="col" className={thClass}>
                  Day
                </th>
                <th scope="col" className={thClass}>
                  Flag
                </th>
                <th scope="col" className={thClass}>
                  Status
                </th>
                <th scope="col" className={thClass}>
                  <span className="sr-only">Decision</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.id} className="border-b border-ac-border last:border-0">
                  <td className={tdClass}>
                    <div className="flex items-center gap-3">
                      <Avatar name={f.employee.displayName} />
                      <div className="grid min-w-0">
                        <a href={`/hr/employees/${f.employee.id}`} className="font-medium text-ac-link hover:underline">
                          {f.employee.displayName}
                        </a>
                        <span className="text-[12px] text-ac-muted">{f.employee.employeeCode}</span>
                      </div>
                    </div>
                  </td>
                  <td className={tdClass}>{shortDay(f.workDate)}</td>
                  <td className={tdClass}>{flagWords(f)}</td>
                  <td className={tdClass}>
                    <div className="grid justify-items-start gap-0.5">
                      <span
                        className={cn(
                          "rounded px-1.5 text-[12px] font-semibold",
                          f.status === "confirmed_lop" ? "bg-ac-error-soft text-ac-error" : f.status === "open" ? "bg-ac-warning-soft text-ac-warning" : "bg-ac-surface-2 text-ac-fg",
                        )}
                      >
                        {STATUS_WORDS[f.status]}
                      </span>
                      {f.decidedBy && <span className="text-[12px] text-ac-muted">by {f.decidedBy}</span>}
                      {f.reason && <span className="max-w-[220px] truncate text-[12px] text-ac-muted">{f.reason}</span>}
                      {/* Z-32f (D-22b (4)): an open flag of an approved month is decided late and charged in the next run. */}
                      {f.frozen && (
                        <span className="text-[12px] text-ac-muted">{f.status === "open" ? "Payroll approved · the next monthly run charges it" : "Payroll approved"}</span>
                      )}
                    </div>
                  </td>
                  <td className={cn(tdClass, "text-right")}>
                    {(!f.frozen || f.status === "open") && (
                      <button
                        type="button"
                        className={cn(buttonClass, "h-8 px-3 text-[12px]")}
                        aria-label={`${f.status === "open" ? "Decide" : "Change decision"} on ${who(f)}`}
                        onClick={() => {
                          setMessage(null);
                          setDeciding(f);
                        }}
                      >
                        {f.status === "open" ? "Decide" : "Change decision"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {state.kind === "ok" && next && (
        <div className="flex justify-center border-t border-ac-border px-5 py-3">
          <button type="button" className={buttonClass} disabled={extra?.busy} onClick={() => void showMore()}>
            <Busy busy={!!extra?.busy} label="Loading…">
              Show more
            </Busy>
          </button>
        </div>
      )}
      {deciding && (
        <DecideDialog
          api={api}
          flag={deciding}
          onClose={() => setDeciding(null)}
          onOutdated={refresh}
          onDone={(f) => {
            setDeciding(null);
            setMessage(`${who(f)}: ${f.status === "confirmed_lop" ? "confirmed as loss of pay" : "dismissed"}.`);
            refresh();
          }}
        />
      )}
    </section>
  );
}

function DecideDialog({
  api,
  flag,
  onClose,
  onOutdated,
  onDone,
}: {
  api: ApiClient;
  flag: AttendanceFlag;
  onClose: () => void;
  onOutdated: () => void;
  onDone: (f: AttendanceFlag) => void;
}) {
  const [decision, setDecision] = useState<"confirm_lop" | "dismiss" | null>(null);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ decision?: string; reason?: string }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    const n = [...reason.trim()].length;
    const e = { decision: decision ? undefined : "Choose a decision.", reason: n < 3 || n > 500 ? "Give a reason of 3 to 500 characters." : undefined };
    setErrors(e);
    setProblem(null);
    if (!decision || e.reason) return;
    setBusy(true);
    const r = await decideFlag(api, flag.id, { decision, reason: reason.trim() });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "conflict" && r.code === "flag_outdated") onOutdated();
    setProblem(flagProblem(r) ?? failMessage(r));
  }

  const option = (value: "confirm_lop" | "dismiss", label: string, sub: string) => (
    <div className={cn("flex items-start gap-3 rounded-lg border p-3", decision === value ? "border-ac-primary" : "border-ac-border")}>
      <input
        id={`flag-${value}`}
        type="radio"
        name="flag-decision"
        checked={decision === value}
        onChange={() => setDecision(value)}
        aria-describedby={`flag-${value}-d`}
        className="mt-1"
      />
      <span className="grid">
        <label htmlFor={`flag-${value}`} className="text-[14px] font-medium text-ac-fg">
          {label}
        </label>
        <span id={`flag-${value}-d`} className="text-[12px] text-ac-muted">
          {sub}
        </span>
      </span>
    </div>
  );

  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title="Decide on the flag" submitLabel="Save decision" busy={busy} problem={problem} onSubmit={submit}>
      <p className="text-[13px] text-ac-fg">
        {who(flag)} · {flagWords(flag)}
      </p>
      {flag.frozen && (
        <p className="text-[12px] text-ac-muted">This month&apos;s payroll is approved: a confirmed day is charged in the next monthly run, and the decision is final.</p>
      )}
      <fieldset className="grid gap-2" aria-describedby={errors.decision ? "flag-decision-e" : undefined}>
        <legend className="mb-1.5 text-[13px] text-ac-fg">Decision</legend>
        {option(
          "confirm_lop",
          "Confirm as loss of pay",
          `${flag.kind !== "half_day" ? "A full day" : "Half a day"} of loss of pay, ${flag.frozen ? "charged in the next monthly run" : "in the month's payroll"}`,
        )}
        {option("dismiss", "Dismiss", "No loss of pay; the day stays as recorded")}
        {errors.decision && (
          <p id="flag-decision-e" className="text-[12px] text-ac-error">
            {errors.decision}
          </p>
        )}
      </fieldset>
      <div className="grid gap-1.5">
        <label htmlFor="flag-reason" className="text-[13px] text-ac-fg">
          Reason
        </label>
        <textarea
          id="flag-reason"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={errors.reason ? true : undefined}
          aria-describedby={["flag-reason-c", errors.reason ? "flag-reason-e" : ""].filter(Boolean).join(" ")}
          className={cn(inputClass, "h-auto min-h-24 resize-y py-2")}
        />
        <div className="flex justify-between gap-2 text-[12px]">
          <span id="flag-reason-e" className="text-ac-error">
            {errors.reason}
          </span>
          <span id="flag-reason-c" className="text-ac-muted">
            {reason.length} / 500
          </span>
        </div>
      </div>
    </FormDialog>
  );
}
