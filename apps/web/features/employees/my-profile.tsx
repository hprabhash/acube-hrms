"use client";
// My profile (01-02 own view; PORT-002, HR-008, HR-009): the signed-in person's own record and
// bank accounts, masked. They edit their own contact details at once, ask HR to change what HR
// holds, and send bank account and PAN changes for approval (IMP-143; profile-changes.tsx).
import { useState } from "react";
import { Building2, CircleAlert, Clock3, IdCard, Mail, UserRound } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  StatusPill,
  buttonClass,
  cardClass,
} from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  getMyProfile,
  listMyBankAccounts,
  type MyProfile,
} from "./employees-client";
import {
  Avatar,
  EmployeeStatusPill,
  Fact,
  ScrollRegion,
  tdClass,
  thClass,
} from "./employees";
import { myMonth } from "@/features/attendance/attendance-client";
import { listMyChangeRequests } from "./profile-changes-client";
import {
  BankChangeDrawer,
  ContactCard,
  HrOwnedCard,
  PanChangeDialog,
  PendingRequests,
  RequestHistory,
} from "./profile-changes";

function Notice({
  message,
  problem,
}: {
  message: string | null;
  problem: string | null;
}) {
  return (
    <>
      {message && (
        <p
          role="status"
          className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          {message}
        </p>
      )}
      {problem && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          <CircleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-ac-error"
          />
          {problem}
        </p>
      )}
    </>
  );
}

/** Today's shift (IMP-147), from the person's own attendance month; "—" when none or out of reach. */
function useTodayShift(api: ApiClient, today: string | undefined): string {
  const [month] = useLoad(async () => (today ? myMonth(api, today.slice(0, 7)) : { kind: "not_found" as const }), [api, today]);
  if (month.kind !== "ok") return "—";
  const s = month.data.data.find((d) => d.date === today)?.shift;
  return s ? `${s.name} · ${s.startTime}–${s.endTime}` : "No shift";
}

export function MyOverview({ api, today }: { api: ApiClient; today?: string }) {
  const [state, reload] = useLoad(() => getMyProfile(api), [api]);
  const shift = useTodayShift(api, today);
  // The profile a contact edit answered with, with its new version, until the page reloads.
  const [saved, setSaved] = useState<{ data: MyProfile; etag?: string } | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading your profile" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const current = saved ?? { data: state.data, etag: state.etag };
  const x = current.data.employee;
  if (!x)
    return (
      <EmptyState title="No employee record">
        Your account ({state.data.user.email}) is not linked to an employee
        record. HR links it when they invite you from your record.
      </EmptyState>
    );
  const position = x.position;
  return (
    <div className="grid min-w-0 gap-6">
      <section aria-labelledby="me-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start gap-4 px-5 py-5">
          <Avatar name={x.displayName} size="lg" />
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="me-h"
                className="text-[20px] font-bold break-words text-ac-fg"
              >
                {x.displayName}
              </h2>
              <EmployeeStatusPill status={x.status} />
            </div>
            {position ? (
              <>
                <p className="text-[14px] text-ac-fg">
                  {position.designation.name}
                </p>
                <p className="text-[13px] text-ac-muted">{`${position.department.name} · ${position.branch.name}`}</p>
              </>
            ) : (
              <p className="text-[13px] text-ac-muted">
                No position in effect today
              </p>
            )}
          </div>
        </div>
        <ul
          aria-label="Key facts"
          className="grid gap-4 border-t border-ac-border px-5 py-4 sm:grid-cols-3 lg:grid-cols-5"
        >
          <Fact icon={Mail} label="Work email" value={x.workEmail ?? "—"} />
          <Fact
            icon={UserRound}
            label="Reports to"
            value={position?.reportingManager?.displayName ?? "—"}
          />
          <Fact icon={IdCard} label="Employee ID" value={x.employeeCode} />
          <Fact icon={Building2} label="Work location" value={position?.branch.name ?? "—"} />
          {today && <Fact icon={Clock3} label="Shift" value={shift} />}
        </ul>
      </section>
      <Notice message={message} problem={null} />
      <ContactCard
        api={api}
        profile={current.data}
        etag={current.etag}
        onSaved={(data, etag) => {
          setSaved({ data, etag });
          setMessage("Contact details saved and recorded in the audit log.");
        }}
      />
      {(current.data.hrOwned ?? []).length > 0 && (
        <HrOwnedCard api={api} profile={current.data} onSent={setMessage} />
      )}
    </div>
  );
}

export function MyBankAccounts({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => listMyBankAccounts(api), [api]);
  const [requests, reloadRequests] = useLoad(
    () => listMyChangeRequests(api),
    [api],
  );
  const [open, setOpen] = useState<"bank" | "pan" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const pending =
    requests.kind === "ok"
      ? requests.data.filter((r) => r.status === "pending")
      : [];
  const bankPending = pending.some((r) => r.changeType === "bank_account");
  const panPending = pending.some((r) => r.changeType === "pan");
  const done = (text: string, ok = true) => {
    setOpen(null);
    setMessage(ok ? text : null);
    setProblem(ok ? null : text);
    reloadRequests();
    reload();
  };
  const start = (which: "bank" | "pan") => {
    setMessage(null);
    setProblem(null);
    setOpen(which);
  };
  return (
    <div className="grid min-w-0 gap-6">
      <Notice message={message} problem={problem} />
      {pending.length > 0 && (
        <PendingRequests api={api} requests={pending} onCancelled={done} />
      )}
      <section aria-labelledby="my-bank-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ac-border px-5 py-4">
          <div className="grid min-w-0 gap-0.5">
            <h2 id="my-bank-h" className="text-[15px] font-semibold text-ac-fg">
              Bank accounts
            </h2>
            <p className="text-[13px] text-ac-muted">
              Shown masked: only the last 4 digits. A new account is used once
              an approver checks it.
            </p>
          </div>
          <button
            type="button"
            className={buttonClass}
            disabled={bankPending}
            onClick={() => start("bank")}
          >
            Change bank account
          </button>
        </div>
        {state.kind === "loading" ? (
          <div className="p-5">
            <LoadingRows rows={2} label="Loading your bank accounts" />
          </div>
        ) : state.kind !== "ok" ? (
          <div className="p-5">
            <ErrorState message={failMessage(state)} onRetry={reload} />
          </div>
        ) : state.data.length === 0 ? (
          <div className="p-5">
            <EmptyState title="No bank account on record">
              Add one with Change bank account. It is used once an approver
              checks it.
            </EmptyState>
          </div>
        ) : (
          <ScrollRegion label="My bank accounts, scrollable">
            <table
              aria-label="My bank accounts"
              className="w-full min-w-[520px] border-collapse text-[13px]"
            >
              <thead className="bg-ac-surface-2">
                <tr>
                  {["Account", "Holder", "IFSC", "Status"].map((h) => (
                    <th key={h} scope="col" className={thClass}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ac-border">
                {state.data.map((a) => (
                  <tr key={a.id}>
                    <td
                      className={cn(
                        tdClass,
                        "font-mono whitespace-nowrap text-ac-fg",
                      )}
                    >
                      <span className="sr-only">Account ending </span>
                      <span aria-hidden="true">•••• </span>
                      {a.accountNumberLast4}
                    </td>
                    <td className={cn(tdClass, "break-words text-ac-fg")}>
                      {a.accountHolderName}
                    </td>
                    <td className={cn(tdClass, "font-mono text-ac-fg")}>
                      {a.ifsc}
                    </td>
                    <td className={tdClass}>
                      <span className="flex flex-wrap gap-1.5">
                        {a.isPrimary && (
                          <StatusPill status="active" label="Primary" />
                        )}
                        <StatusPill
                          status={a.verifiedAt ? "approved" : "past"}
                          label={a.verifiedAt ? "Verified" : "Not verified"}
                        />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </section>
      <section aria-labelledby="my-pan-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
          <div className="grid min-w-0 gap-0.5">
            <h2 id="my-pan-h" className="text-[15px] font-semibold text-ac-fg">
              PAN
            </h2>
            <p className="text-[13px] text-ac-muted">
              If the PAN on your record is wrong, request a correction. An
              approver checks it before it is saved.
            </p>
          </div>
          <button
            type="button"
            className={buttonClass}
            disabled={panPending}
            onClick={() => start("pan")}
          >
            Request a correction
          </button>
        </div>
      </section>
      <RequestHistory state={requests} retry={reloadRequests} />
      {open === "bank" && (
        <BankChangeDrawer
          api={api}
          onClose={() => setOpen(null)}
          onDone={done}
        />
      )}
      {open === "pan" && (
        <PanChangeDialog
          api={api}
          onClose={() => setOpen(null)}
          onDone={done}
        />
      )}
    </div>
  );
}
