import { StatusPill } from "@/components/app/kit";
import type { BankAccount } from "./employees-client";

/** A bank account's status cell, for HR's list and the employee's own (IMP-220): closed with its
 * reason, or primary and verified. */
export function BankStatus({ account: a }: { account: BankAccount }) {
  return (
    <>
      <span className="flex flex-wrap gap-1.5">
        {a.closedAt ? (
          <StatusPill status="past" label="Closed" />
        ) : (
          <>
            {a.isPrimary && <StatusPill status="active" label="Primary" />}
            <StatusPill status={a.verifiedAt ? "approved" : "past"} label={a.verifiedAt ? "Verified" : "Not verified"} />
          </>
        )}
      </span>
      {a.closedAt && a.closeReason && <span className="mt-1 block text-[12px] break-words text-ac-muted">{a.closeReason}</span>}
    </>
  );
}
