"use client";
// Users & roles › Security requests (04-04; IMP-199, IMP-217, IMP-218, KL-75; v16 11.7, 11.12, 11.13).
// Role grants, role changes and account actions (re-enabling a protected account) that need a
// second approval, in one list. The server says what this viewer may do (mayDecide, mayCancel, viewerRole) and
// decides again on every action; the screen offers only what it was told and is never optimistic.
import { useEffect, useRef, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Busy, EmptyState, ErrorState, FormDialog, LoadingRows, StatusPill, buttonClass, cardClass, inputClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { formatDateTime } from "@/features/security/format";
import {
  approveActionRequest,
  approveChangeRequest,
  approveGrantRequest,
  cancelActionRequest,
  cancelChangeRequest,
  cancelGrantRequest,
  listActionRequests,
  listChangeRequests,
  listGrantRequests,
  rejectActionRequest,
  rejectChangeRequest,
  rejectGrantRequest,
  type ActionRequest,
  type ChangeRequest,
  type GrantRequest,
} from "./access-client";
import { refusalMessage } from "./access-logic";
import { Check } from "lucide-react";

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
    case "account_changed":
      // Z-08 (D-07 (8)): the person's sign-in changed after the request.
      return `${r.target.displayName}'s sign-in details (status, email, authenticator or Google sign-in) changed after this request. ${again}`;
    default:
      return `This request no longer applies. ${again}`;
  }
}

/** What an account action does, in words (v16 11.13). */
export const ACTION: Record<ActionRequest["action"], string> = {
  reactivate: "Re-enable sign-in",
  change_email: "Change the sign-in email",
  reset_authenticator: "Reset two-step verification",
  unlink_google: "Unlink Google sign-in",
  clear_protection: "Clear recovery protection",
  contain_disable: "Disable sign-in (containment)",
  contain_revoke_sessions: "Sign out everywhere (containment)",
  contain_revoke_devices: "Forget trusted devices (containment)",
};

/** The account recoveries (D-03): each signs the person out and emails them. */
const RECOVERY: ReadonlySet<ActionRequest["action"]> = new Set(["change_email", "reset_authenticator", "unlink_google"]);

/** Why an account action lost its binding, in words (v16 11.16). */
export function actionInvalidationText(r: Pick<ActionRequest, "invalidationCause" | "target">): string {
  const again = "Ask for a new request if it's still needed.";
  if (r.invalidationCause === "digest_changed") return `${r.target.displayName}'s roles or sign-in changed after this request. ${again}`;
  if (r.invalidationCause === "recovery") return `Account recovery for ${r.target.displayName} started after this request. ${again}`;
  return `This request no longer applies. ${again}`;
}

/** One request of either kind, as the list, the sheet and the reject dialog show it. */
type Item = {
  key: string;
  /** The row's first line: "Grant HR", "Re-enable sign-in". */
  what: string;
  title: string;
  reviewLabel: string;
  scope: string;
  /** The "For" column: the person, or everyone holding the role. */
  forText: string;
  requestedBy: { displayName: string };
  requestedAt: string;
  status: GrantRequest["status"];
  decidedBy: { displayName: string } | null;
  decidedAt: string | null;
  decisionReason: string | null;
  mayDecide: boolean;
  mayCancel: boolean;
  viewerRole: GrantRequest["viewerRole"] | ChangeRequest["viewerRole"];
  facts: [string, string | string[]][];
  invalidation: string;
  binding: { title: string; body: string };
  stale: string;
  approved: string;
  cancelled: string;
  rejectWhat: string;
  rejected: string;
  approve: (api: ApiClient) => Promise<Result<undefined>>;
  cancel: (api: ApiClient) => Promise<Result<undefined>>;
  reject: (api: ApiClient, reason: string) => Promise<Result<undefined>>;
};

function grantItem(r: GrantRequest): Item {
  return {
    ...r,
    key: `g-${r.id}`,
    what: `Grant ${r.role.name}`,
    title: `Grant ${r.role.name} to ${r.target.displayName}`,
    reviewLabel: `Review Grant ${r.role.name} to ${r.target.displayName}`,
    scope: requestScope(r),
    forText: r.target.displayName,
    facts: [
      ["Person", `${r.target.displayName} · ${r.target.email}`],
      ["Role", `${r.role.name} · version ${r.roleVersion}`],
      ["Branches", r.allBranches ? "All branches" : r.branches.map((b) => b.name).join(", ")],
      ["Why approval", r.triggers.map((t) => WHY[t]).join("; ")],
    ],
    invalidation: invalidationText(r),
    binding: { title: `Approval binds role version ${r.roleVersion}`, body: "If the role changes before you approve, the request becomes invalid." },
    stale: "The role changed since this list loaded. Refresh and review the request again.",
    approved: `Approved. ${r.target.displayName} now has ${r.role.name}.`,
    cancelled: `Request cancelled. ${r.target.displayName} does not get ${r.role.name}.`,
    rejectWhat: `${r.target.displayName} does not get ${r.role.name}.`,
    rejected: `Rejected. ${r.requestedBy.displayName} and ${r.target.displayName} are told the reason.`,
    approve: (api) => approveGrantRequest(api, r.id, r.roleVersion),
    cancel: (api) => cancelGrantRequest(api, r.id),
    reject: (api, reason) => rejectGrantRequest(api, r.id, reason),
  };
}

function actionItem(r: ActionRequest): Item {
  const what = ACTION[r.action];
  const name = r.target.displayName;
  return {
    ...r,
    key: `a-${r.id}`,
    what,
    title: `${what} for ${name}`,
    reviewLabel: `Review ${what} for ${name}`,
    scope: "Account action · second approval",
    forText: name,
    facts: [
      ["Person", `${name} · ${r.target.email}`],
      ["Action", what],
      // Z-05 (D-03): the address an email recovery asks for, and what every recovery does.
      ...(r.newEmail ? [["New sign-in email", r.newEmail] as [string, string]] : []),
      ...(RECOVERY.has(r.action) ? [["Effect", `${name} is signed out everywhere and emailed. The requester can't act on this account again until ${name} signs in and confirms.`] as [string, string]] : []),
    ],
    invalidation: actionInvalidationText(r),
    binding: { title: `Approval is bound to ${name}'s access as it was when asked`, body: "If their roles or sign-in change before you approve, the request becomes invalid." },
    stale: `${name}'s access changed since this list loaded. Refresh and review the request again.`,
    approved: r.action === "reactivate" ? `Approved. ${name} can sign in again.` : `Approved. ${what} for ${name} is done.`,
    cancelled: `Request cancelled. Nothing changes for ${name}.`,
    rejectWhat: `${what} for ${name} does not happen.`,
    rejected: `Rejected. ${r.requestedBy.displayName} is told the reason.`,
    approve: (api) => approveActionRequest(api, r.id, r.targetState),
    cancel: (api) => cancelActionRequest(api, r.id),
    reject: (api, reason) => rejectActionRequest(api, r.id, reason),
  };
}

/** Why a role change lost its binding, in words (v16 11.12). */
export function changeInvalidationText(r: Pick<ChangeRequest, "invalidationCause" | "role">): string {
  const again = "Ask for a new request if it's still needed.";
  if (r.invalidationCause === "version_changed") return `${r.role.name} changed after this request. ${again}`;
  if (r.invalidationCause === "other_request_approved") return `Another change to ${r.role.name} was approved first. ${again}`;
  if (r.invalidationCause === "requester_not_entitled") return `The person who asked may no longer change roles. ${again}`;
  return `This request no longer applies. ${again}`;
}

const pairText = (p: { code: string; kind: string }) => `${p.kind === "use" ? "Use of" : "May assign"} ${p.code}`;

function changeItem(r: ChangeRequest): Item {
  const role = r.role.name;
  const facts: [string, string | string[]][] = [["Role", `${role} · version ${r.baseVersion}`]];
  if (r.added.length) facts.push(["Adds", r.added.map(pairText)]);
  if (r.removed.length) facts.push(["Removes", r.removed.map(pairText)]);
  facts.push(["Why approval", r.triggers.map((t) => WHY[t]).join("; ")]);
  // Z-08 (D-07 (3)): the change's reach, counted when the list is read.
  facts.push(["People with this role now", r.holdersNow === 1 ? "1 person" : `${r.holdersNow} people`]);
  return {
    ...r,
    key: `c-${r.id}`,
    what: `Change ${role}`,
    title: `Change ${role}`,
    reviewLabel: `Review Change ${role}`,
    scope: `${r.added.length} added · ${r.removed.length} removed · version ${r.baseVersion}`,
    forText: `Everyone with ${role}`,
    facts,
    invalidation: changeInvalidationText(r),
    binding: { title: `Approval binds role version ${r.baseVersion}`, body: "If the role changes before you approve, the request becomes invalid." },
    stale: `${role} changed since this list loaded. Refresh and review the request again.`,
    approved: `Approved. ${role} has the new permissions.`,
    cancelled: `Request cancelled. ${role} stays as it is.`,
    rejectWhat: `${role} stays as it is.`,
    rejected: `Rejected. ${r.requestedBy.displayName} is told the reason.`,
    approve: (api) => approveChangeRequest(api, r.id, r.baseVersion),
    cancel: (api) => cancelChangeRequest(api, r.id),
    reject: (api, reason) => rejectChangeRequest(api, r.id, reason),
  };
}

function decisionProblem(f: Fail, item: Item): string {
  if (f.kind === "forbidden") return refusalMessage(f.code);
  if (f.kind === "conflict") {
    if (f.code === "already_decided") return "This request was already decided. Refresh to see the outcome. Nothing was changed.";
    if (f.code === "no_change") return "Nothing is left to change for this person. Nothing was changed.";
    // Z-08 (D-07 (9)): a containment waits while a security check is in progress.
    if (f.code === "clearance_pending") return "A security check is in progress for this account. Approve again once it ends. Nothing was changed.";
    return "This request no longer applies. Refresh to see why.";
  }
  if (f.kind === "stale") return item.stale;
  if (f.kind === "not_found") return "This request no longer exists, or you can't act on it. Refresh the page.";
  return failMessage(f);
}

/** Both lists, newest first; a failure of either is the list's failure. */
async function loadItems(api: ApiClient, filter: Filter, grants: boolean, actions: boolean, changes: boolean): Promise<Result<Item[]>> {
  const [g, a, c] = await Promise.all([
    grants ? listGrantRequests(api, filter) : Promise.resolve({ kind: "ok", data: [] } as Result<GrantRequest[]>),
    actions ? listActionRequests(api, filter) : Promise.resolve({ kind: "ok", data: [] } as Result<ActionRequest[]>),
    changes ? listChangeRequests(api, filter) : Promise.resolve({ kind: "ok", data: [] } as Result<ChangeRequest[]>),
  ]);
  if (g.kind !== "ok") return g;
  if (a.kind !== "ok") return a;
  if (c.kind !== "ok") return c;
  const items = [...g.data.map(grantItem), ...a.data.map(actionItem), ...c.data.map(changeItem)];
  return { kind: "ok", data: items.sort((x, y) => y.requestedAt.localeCompare(x.requestedAt)) };
}

export function SecurityRequestsPanel({
  api,
  timeZone,
  initialStatus = "pending",
  grants = true,
  actions = false,
  changes = false,
}: {
  api: ApiClient;
  timeZone: string;
  initialStatus?: Filter;
  /** The viewer holds access.roles.assign: role-grant requests are listed. */
  grants?: boolean;
  /** The viewer holds users.manage: account-action requests are listed. */
  actions?: boolean;
  /** The viewer holds access.roles.assign: role-change requests are listed too. */
  changes?: boolean;
}) {
  const [filter, setFilter] = useState<Filter>(initialStatus);
  const [list, reload] = useLoad(() => loadItems(api, filter, grants, actions, changes), [api, filter, grants, actions, changes]);
  const [open, setOpen] = useState<Item | null>(null);
  const items = list.kind === "ok" ? list.data : [];

  return (
    <section aria-labelledby="security-requests-h" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-0.5">
          <h2 id="security-requests-h" className="text-[16px] font-semibold text-ac-fg">
            Security requests
          </h2>
          <p className="text-[13px] text-ac-muted">Role grants and account actions that need a second approval.</p>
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
                  <tr key={r.key} className="border-b border-ac-border last:border-0">
                    <td className="px-4 py-3 align-middle">
                      <p className="font-medium text-ac-fg">{r.what}</p>
                      <p className="text-[12px] text-ac-muted">{r.scope}</p>
                    </td>
                    <td className="px-4 py-3 align-middle break-words text-ac-fg">{r.forText}</td>
                    <td className="px-4 py-3 align-middle break-words text-ac-fg-2">{r.requestedBy.displayName}</td>
                    <td className="px-4 py-3 align-middle whitespace-nowrap text-ac-fg-2">{formatDateTime(r.requestedAt, timeZone)}</td>
                    <td className="px-4 py-3 align-middle">
                      <StatusPill status={r.status} label={STATUS[r.status]} />
                    </td>
                    <td className="px-4 py-3 text-right align-middle">
                      <button type="button" className={buttonClass} onClick={() => setOpen(r)} aria-label={r.reviewLabel}>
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
          onDone={(title, m) => {
            setOpen(null);
            // The decision's outcome is a toast (D-68), with no Undo: a decision can't be taken back.
            toasts.success({ title, description: m });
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
  request: Item;
  timeZone: string;
  onClose: () => void;
  onDone: (title: string, message: string) => void;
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
    const res = kind === "approve" ? await r.approve(api) : await r.cancel(api);
    setBusy(null);
    if (res.kind === "signed_out") return goToSignIn();
    if (res.kind === "ok") return kind === "approve" ? onDone("Request approved", r.approved) : onDone("Request cancelled", r.cancelled);
    setProblem(decisionProblem(res, r));
  }

  const pending = r.status === "pending";
  return (
    <>
      <Dialog open={!rejecting} onOpenChange={(o) => !o && !busy && onClose()}>
        <DialogContent className={cn(drawerClass, "sm:max-w-[560px]")}>
          <div className="grid gap-1 border-b border-ac-border px-5 py-4">
            <DialogTitle className="text-[16px] font-semibold text-ac-fg">{r.title}</DialogTitle>
            <DialogDescription className="text-[13px] text-ac-muted">
              Requested by {r.requestedBy.displayName} · {formatDateTime(r.requestedAt, timeZone)}
            </DialogDescription>
          </div>
          <div className="grid flex-1 content-start gap-4 overflow-y-auto px-5 py-4">
            <dl className="grid gap-3">
              {r.facts.map(([label, value]) => (
                <Fact key={label} label={label}>
                  {Array.isArray(value) ? (
                    <ul className="grid gap-0.5">
                      {value.map((v) => (
                        <li key={v} className="font-mono text-[12px] break-all">
                          {v}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    value
                  )}
                </Fact>
              ))}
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
                {r.invalidation}
              </Callout>
            )}
            {pending && r.mayDecide && <Callout title={r.binding.title}>{r.binding.body}</Callout>}
            {pending && !r.mayDecide && r.viewerRole === "requester" && (
              <Callout title="Waiting for another administrator">You requested this, so you can&apos;t approve it. You can cancel it.</Callout>
            )}
            {pending && !r.mayDecide && r.viewerRole === "holder" && (
              <Callout title="No actions">You hold this role, so other administrators decide changes to it.</Callout>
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
                    <Busy icon={Check} busy={busy === "approve"} label="Approving…">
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
          onDone={() => onDone("Request rejected", r.rejected)}
        />
      )}
    </>
  );
}

function RejectDialog({ api, request: r, onClose, onDone }: { api: ApiClient; request: Item; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    if (!reason.trim()) return setError("Enter a reason.");
    setError(undefined);
    setBusy(true);
    setProblem(null);
    const res = await r.reject(api, reason.trim());
    setBusy(false);
    if (res.kind === "signed_out") return goToSignIn();
    if (res.kind === "ok") return onDone();
    setProblem(decisionProblem(res, r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Reject this request?"
      description={`${r.rejectWhat} The reason is recorded in the audit log.`}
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
