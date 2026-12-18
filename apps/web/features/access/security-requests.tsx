"use client";
// Users & roles › Security requests (04-04; IMP-199, KL-75; v16 11.7). Role grants that need a
// second approval. The server says what this viewer may do (mayDecide, mayCancel, viewerRole) and
// decides again on every action; the screen offers only what it was told and is never optimistic.
import { useEffect, useRef, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Busy, EmptyState, ErrorState, FormDialog, LoadingRows, StatusPill, buttonClass, cardClass, inputClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { formatDateTime } from "@/features/security/format";
import { approveGrantRequest, cancelGrantRequest, listGrantRequests, rejectGrantRequest, type GrantRequest } from "./access-client";
import { refusalMessage } from "./access-logic";

type Filter = "pending" | "all";

const STATUS: Record<GrantRequest["status"], string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
  invalidated: "Invalidated",
};

const WHY: Record<GrantRequest["triggers"][number], string> = {
  A: "Makes an organisation administrator",
  B: "Gives may assign for a sensitive permission",
  C: "Gives use of a sensitive permission",
};

/** "All branches · version 4 · sensitive" (04-04). */
export function requestScope(r: Pick<GrantRequest, "allBranches" | "branches" | "roleVersion" | "triggers">): string {
  const where = r.allBranches ? "All branches" : r.branches.map((b) => b.name).join(", ");
  const kind = r.triggers.includes("A") ? " · administrator" : r.triggers.some((t) => t === "B" || t === "C") ? " · sensitive" : "";
  return `${where} · version ${r.roleVersion}${kind}`;
}

/** Why a request lost its binding, in words (v16 11.7, r5 D.8). */
export function invalidationText(r: Pick<GrantRequest, "invalidationCause" | "role" | "roleVersion" | "roleVersionNow" | "target">): string {
  const again = "Ask for a new request if it's still needed.";
  switch (r.invalidationCause) {
    case "role_changed":
      return `${r.role.name} changed from version ${r.roleVersion} to version ${r.roleVersionNow} after this request. ${again}`;
    case "requester_not_entitled":
      return `The person who asked may no longer grant this role. ${again}`;
    case "target_removed":
      return `${r.target.displayName}'s account is no longer active or invited. ${again}`;
    case "branch_removed":
      return `A branch in this request no longer exists. ${again}`;
    case "recovery":
      return `Account recovery for ${r.target.displayName} started after this request. ${again}`;
    case "acceptance_check_failed":
      return `The checks when ${r.target.displayName} accepted the invitation did not pass. ${again}`;
    default:
      return `This request no longer applies. ${again}`;
  }
}

function decisionProblem(f: Fail): string {
  if (f.kind === "forbidden") return refusalMessage(f.code);
  if (f.kind === "conflict") {
    if (f.code === "already_decided") return "This request was already decided. Refresh to see the outcome. Nothing was changed.";
    if (f.code === "no_change") return "The person already holds this role. Nothing was changed.";
    return "This request no longer applies. Refresh to see why.";
  }
  if (f.kind === "stale") return "The role changed since this list loaded. Refresh and review the request again.";
  if (f.kind === "not_found") return "This request no longer exists, or you can't act on it. Refresh the page.";
  return failMessage(f);
}

export function SecurityRequestsPanel({ api, timeZone, initialStatus = "pending" }: { api: ApiClient; timeZone: string; initialStatus?: Filter }) {
  const [filter, setFilter] = useState<Filter>(initialStatus);
  const [list, reload] = useLoad(() => listGrantRequests(api, filter), [api, filter]);
  const [open, setOpen] = useState<GrantRequest | null>(null);
  const [message, setMessage] = useState("");

  const items = list.kind === "ok" ? list.data : [];

  return (
    <section aria-labelledby="security-requests-h" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-0.5">
          <h2 id="security-requests-h" className="text-[16px] font-semibold text-ac-fg">
            Security requests
          </h2>
          <p className="text-[13px] text-ac-muted">Role grants that need a second approval. Grant · role change · account action requests come here as they are built.</p>
        </div>
        <fieldset className="flex gap-1 rounded-lg border border-ac-border p-1">
          <legend className="sr-only">Show</legend>
          {(["pending", "all"] as const).map((f) => (
            <label
              key={f}
              className={cn(
                "cursor-pointer rounded-md px-3 py-1.5 text-[13px] font-medium has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ac-ring/50",
                filter === f ? "bg-ac-primary-soft text-ac-primary-soft-fg" : "text-ac-fg-2 hover:bg-ac-hover",
              )}
            >
              <input type="radio" name="request-filter" value={f} checked={filter === f} onChange={() => setFilter(f)} className="sr-only" />
              {f === "pending" ? "Pending" : "All"}
            </label>
          ))}
        </fieldset>
      </div>
      <p role="status" className={cn("text-[13px] text-ac-fg", message && "rounded-lg bg-ac-success-soft px-4 py-3")}>
        {message}
      </p>
      {list.kind === "loading" ? (
        <LoadingRows label="Loading security requests" />
      ) : list.kind !== "ok" ? (
        <ErrorState message={failMessage(list)} onRetry={reload} />
      ) : items.length === 0 ? (
        <EmptyState title={filter === "pending" ? "No pending security requests" : "No security requests yet"}>
          A grant of a sensitive or administrator role waits here for a second administrator.
        </EmptyState>
      ) : (
        <div className={cn(cardClass, "overflow-hidden")}>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <div role="region" aria-label="Security requests, scrollable" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            <table aria-label="Security requests" className="w-full min-w-[720px] text-[14px]">
              <thead className="border-b border-ac-border bg-ac-hover/40">
                <tr>
                  {["Request", "For", "Requested by", "Requested", "Status"].map((h) => (
                    <th key={h} scope="col" className="px-4 py-2.5 text-left text-[12px] font-semibold tracking-wide text-ac-muted uppercase">
                      {h}
                    </th>
                  ))}
                  <th scope="col" className="px-4 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} className="border-b border-ac-border last:border-0">
                    <td className="px-4 py-3 align-middle">
                      <p className="font-medium text-ac-fg">Grant {r.role.name}</p>
                      <p className="text-[12px] text-ac-muted">{requestScope(r)}</p>
                    </td>
                    <td className="px-4 py-3 align-middle break-words text-ac-fg">{r.target.displayName}</td>
                    <td className="px-4 py-3 align-middle break-words text-ac-fg-2">{r.requestedBy.displayName}</td>
                    <td className="px-4 py-3 align-middle whitespace-nowrap text-ac-fg-2">{formatDateTime(r.requestedAt, timeZone)}</td>
                    <td className="px-4 py-3 align-middle">
                      <StatusPill status={r.status} label={STATUS[r.status]} />
                    </td>
                    <td className="px-4 py-3 text-right align-middle">
                      <button type="button" className={buttonClass} onClick={() => setOpen(r)} aria-label={`Review Grant ${r.role.name} to ${r.target.displayName}`}>
                        Review
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {open && (
        <RequestSheet
          api={api}
          request={open}
          timeZone={timeZone}
          onClose={() => setOpen(null)}
          onDone={(m) => {
            setOpen(null);
            setMessage(m);
            reload();
          }}
        />
      )}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[150px_1fr] sm:gap-3">
      <dt className="text-[12px] font-medium text-ac-muted">{label}</dt>
      <dd className="text-[14px] break-words text-ac-fg">{children}</dd>
    </div>
  );
}

function Callout({ title, children, tone = "info" }: { title: string; children?: React.ReactNode; tone?: "info" | "warning" }) {
  return (
    <div className={cn("grid gap-0.5 rounded-lg px-4 py-3 text-[13px]", tone === "warning" ? "bg-ac-warning-soft" : "bg-ac-info-soft")}>
      <p className="font-semibold text-ac-fg">{title}</p>
      {children && <p className="text-ac-fg-2">{children}</p>}
    </div>
  );
}

function RequestSheet({
  api,
  request: r,
  timeZone,
  onClose,
  onDone,
}: {
  api: ApiClient;
  request: GrantRequest;
  timeZone: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [busy, setBusy] = useState<"approve" | "cancel" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const alertRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => {
    if (problem) alertRef.current?.focus();
  }, [problem]);

  async function act(kind: "approve" | "cancel") {
    setBusy(kind);
    setProblem(null);
    const res = kind === "approve" ? await approveGrantRequest(api, r.id, r.roleVersion) : await cancelGrantRequest(api, r.id);
    setBusy(null);
    if (res.kind === "signed_out") return goToSignIn();
    if (res.kind === "ok")
      return onDone(kind === "approve" ? `Approved. ${r.target.displayName} now has ${r.role.name}.` : `Request cancelled. ${r.target.displayName} does not get ${r.role.name}.`);
    setProblem(decisionProblem(res));
  }

  const pending = r.status === "pending";
  return (
    <>
      <Dialog open={!rejecting} onOpenChange={(o) => !o && !busy && onClose()}>
        <DialogContent className={cn(drawerClass, "sm:max-w-[560px]")}>
          <div className="grid gap-1 border-b border-ac-border px-5 py-4">
            <DialogTitle className="text-[16px] font-semibold text-ac-fg">
              Grant {r.role.name} to {r.target.displayName}
            </DialogTitle>
            <DialogDescription className="text-[13px] text-ac-muted">
              Requested by {r.requestedBy.displayName} · {formatDateTime(r.requestedAt, timeZone)}
            </DialogDescription>
          </div>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-5 py-4">
            <dl className="grid gap-3">
              <Fact label="Person">
                {r.target.displayName} · {r.target.email}
              </Fact>
              <Fact label="Role">
                {r.role.name} · version {r.roleVersion}
              </Fact>
              <Fact label="Branches">{r.allBranches ? "All branches" : r.branches.map((b) => b.name).join(", ")}</Fact>
              <Fact label="Why approval">{r.triggers.map((t) => WHY[t]).join("; ")}</Fact>
              <Fact label="Status">
                <StatusPill status={r.status} label={STATUS[r.status]} />
              </Fact>
              {r.decidedBy && (
                <Fact label="Decided by">
                  {r.decidedBy.displayName}
                  {r.decidedAt ? ` · ${formatDateTime(r.decidedAt, timeZone)}` : ""}
                </Fact>
              )}
              {r.decisionReason && <Fact label="Reason">{r.decisionReason}</Fact>}
            </dl>
            {r.status === "invalidated" && (
              <Callout title="Request invalidated" tone="warning">
                {invalidationText(r)}
              </Callout>
            )}
            {pending && r.mayDecide && <Callout title={`Approval binds role version ${r.roleVersion}`}>If the role changes before you approve, the request becomes invalid.</Callout>}
            {pending && !r.mayDecide && r.viewerRole === "requester" && (
              <Callout title="Waiting for another administrator">You requested this, so you can&apos;t approve it. You can cancel it.</Callout>
            )}
            {pending && !r.mayDecide && r.viewerRole === "target" && (
              <Callout title="No actions">Requests about your own access are decided by other administrators.</Callout>
            )}
            {pending && !r.mayDecide && r.viewerRole === "other" && (
              <Callout title="You can't approve security requests">
                Only organisation administrators with all-branch access, signed in with two-step verification, can approve, and not while an account recovery restricts them.
              </Callout>
            )}
            {problem && (
              <p ref={alertRef} tabIndex={-1} role="alert" className="rounded-lg bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg outline-none">
                {problem}
              </p>
            )}
          </div>
          {pending && (r.mayDecide || r.mayCancel) && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-ac-border px-5 py-3">
              {r.mayCancel && (
                <button type="button" className={buttonClass} disabled={!!busy} onClick={() => void act("cancel")}>
                  <Busy busy={busy === "cancel"} label="Cancelling…">
                    Cancel request
                  </Busy>
                </button>
              )}
              {r.mayDecide && (
                <>
                  <button type="button" className={buttonClass} disabled={!!busy} onClick={() => setRejecting(true)}>
                    Reject
                  </button>
                  <button type="button" className={primaryClass} disabled={!!busy} onClick={() => void act("approve")}>
                    <Busy busy={busy === "approve"} label="Approving…">
                      Approve
                    </Busy>
                  </button>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
      {rejecting && (
        <RejectDialog
          api={api}
          request={r}
          onClose={() => setRejecting(false)}
          onDone={() => onDone(`Rejected. ${r.requestedBy.displayName} and ${r.target.displayName} are told the reason.`)}
        />
      )}
    </>
  );
}

function RejectDialog({ api, request: r, onClose, onDone }: { api: ApiClient; request: GrantRequest; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    if (!reason.trim()) return setError("Enter a reason.");
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const res = await rejectGrantRequest(api, r.id, reason.trim());
    setBusy(false);
    if (res.kind === "signed_out") return goToSignIn();
    if (res.kind === "ok") return onDone();
    setProblem(decisionProblem(res));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Reject this request?"
      description={`${r.target.displayName} does not get ${r.role.name}. The reason is recorded in the audit log.`}
      submitLabel="Reject request"
      busy={busy}
      problem={problem}
      onSubmit={submit}
      tone="danger"
    >
      <div className="grid gap-1.5">
        <Label htmlFor="reject-reason" className="text-[13px] text-ac-fg">
          Reason (required)
        </Label>
        <textarea
          id="reject-reason"
          value={reason}
          maxLength={500}
          onChange={(e) => setReason(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={["reject-reason-c", error ? "reject-reason-e" : ""].filter(Boolean).join(" ")}
          className={cn(inputClass, "h-auto max-h-[200px] min-h-24 resize-y py-2")}
        />
        <div className="flex justify-between gap-2 text-[12px]">
          <span id="reject-reason-e" className="text-ac-error">
            {error}
          </span>
          <span id="reject-reason-c" className="text-ac-muted">
            {reason.length} / 500
          </span>
        </div>
      </div>
    </FormDialog>
  );
}
