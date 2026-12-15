"use client";
// My profile (01-02 own view; PORT-002, HR-009): the signed-in person's own record and bank
// accounts, masked. Read-only: self-service edits and account changes wait for the approval
// rules (BR-APR-001, HR-008), so the screen says to ask HR.
import { IdCard, Mail, UserRound } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, StatusPill, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { getMyProfile, listMyBankAccounts } from "./employees-client";
import { Avatar, EmployeeStatusPill, Fact, ScrollRegion, tdClass, thClass } from "./employees";

const ASK_HR = "To change anything here, ask HR. Changing your own details in the app arrives once the approval rules are decided.";

export function MyOverview({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => getMyProfile(api), [api]);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading your profile" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const x = state.data.employee;
  if (!x)
    return (
      <EmptyState title="No employee record">
        Your account ({state.data.user.email}) is not linked to an employee record. HR links it when they invite you from your record.
      </EmptyState>
    );
  const position = x.position;
  return (
    <section aria-labelledby="me-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-start gap-4 px-5 py-5">
        <Avatar name={x.displayName} size="lg" />
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="me-h" className="text-[20px] font-bold break-words text-ac-fg">
              {x.displayName}
            </h2>
            <EmployeeStatusPill status={x.status} />
          </div>
          {position ? (
            <>
              <p className="text-[14px] text-ac-fg">{position.designation.name}</p>
              <p className="text-[13px] text-ac-muted">{`${position.department.name} · ${position.branch.name}`}</p>
            </>
          ) : (
            <p className="text-[13px] text-ac-muted">No position in effect today</p>
          )}
        </div>
      </div>
      <ul aria-label="Key facts" className="grid gap-4 border-t border-ac-border px-5 py-4 sm:grid-cols-3">
        <Fact icon={Mail} label="Work email" value={x.workEmail ?? "—"} />
        <Fact icon={UserRound} label="Reports to" value={position?.reportingManager?.displayName ?? "—"} />
        <Fact icon={IdCard} label="Employee ID" value={x.employeeCode} />
      </ul>
      <p className="border-t border-ac-border px-5 py-3 text-[13px] text-ac-muted">{ASK_HR}</p>
    </section>
  );
}

export function MyBankAccounts({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => listMyBankAccounts(api), [api]);
  return (
    <section aria-labelledby="my-bank-h" className={cn(cardClass, "min-w-0")}>
      <div className="border-b border-ac-border px-5 py-4">
        <h2 id="my-bank-h" className="text-[15px] font-semibold text-ac-fg">
          Bank accounts
        </h2>
        <p className="text-[13px] text-ac-muted">Shown masked: only the last 4 digits. {ASK_HR} Statutory IDs are not shown here yet.</p>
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
          <EmptyState title="No bank account on record">HR adds your bank account to your record.</EmptyState>
        </div>
      ) : (
        <ScrollRegion label="My bank accounts, scrollable">
          <table aria-label="My bank accounts" className="w-full min-w-[520px] border-collapse text-[13px]">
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
                  <td className={cn(tdClass, "font-mono whitespace-nowrap text-ac-fg")}>
                    <span className="sr-only">Account ending </span>
                    <span aria-hidden="true">•••• </span>
                    {a.accountNumberLast4}
                  </td>
                  <td className={cn(tdClass, "break-words text-ac-fg")}>{a.accountHolderName}</td>
                  <td className={cn(tdClass, "font-mono text-ac-fg")}>{a.ifsc}</td>
                  <td className={tdClass}>
                    <span className="flex flex-wrap gap-1.5">
                      {a.isPrimary && <StatusPill status="active" label="Primary" />}
                      <StatusPill status={a.verifiedAt ? "approved" : "past"} label={a.verifiedAt ? "Verified" : "Not verified"} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </section>
  );
}
