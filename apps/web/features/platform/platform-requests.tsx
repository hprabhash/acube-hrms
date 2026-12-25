"use client";
// Companies › Second-admin requests (design 02-07; KL-116, IMP-389; v16 11.11, 11.12 G). Open
// requests from single-administrator companies: the request, the company and the times. The
// recipient's address and name are never sent here. Fulfil grants the company's default org admin
// role and emails the invitation through the outbox; the database re-checks every condition, and a
// refusal is one generic message.
import { useCallback, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, FormDialog, LoadingRows, StatusPill, buttonClass, cardClass, dangerClass, primaryClass } from "@/components/app/kit";
import { toasts } from "@/components/app/toast";
import { cn } from "@/lib/utils";
import {
  decideSuspensionRequest,
  fulfilSecondAdminRequest,
  listSecondAdminRequests,
  listSuspensionRequests,
  type SecondAdminRequestSummary,
  type SuspensionRequestSummary,
} from "./platform-client";
import { SignedOutState, dateTime, usePlatformLoad } from "./platform-parts";
import { Check } from "lucide-react";

const shortId = (id: string) => `req-${id.replace(/-/g, "").slice(0, 6)}`;

export function SecondAdminRequestsView({ api }: { api: ApiClient }) {
  const load = useCallback(() => listSecondAdminRequests(api), [api]);
  const { state, reload } = usePlatformLoad(load);
  const [open, setOpen] = useState<SecondAdminRequestSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function fulfil(r: SecondAdminRequestSummary) {
    setBusy(true);
    setProblem(null);
    const out = await fulfilSecondAdminRequest(api, r.id);
    setBusy(false);
    if (out.kind === "ok") {
      setOpen(null);
      // Outcomes are toasts (D-68), with no Undo: the invitation is already emailed.
      toasts.success({ title: "Request fulfilled", description: `The request for ${r.tenantName} was fulfilled. The invitation is on its way.` });
      reload();
      return;
    }
    setProblem(
      out.kind === "not_fulfillable"
        ? "This request can't be fulfilled. It may have expired, the company's administrators may have changed, or you may not be eligible to fulfil it."
        : out.kind === "signed_out"
          ? "Your session ended. Sign in again."
          : "Something went wrong. Try again.",
    );
  }

  return (
    <section aria-labelledby="sa-requests-h" className="grid min-w-0 gap-3">
      <h2 id="sa-requests-h" className="text-[16px] font-semibold text-ac-fg">
        Second-administrator requests
      </h2>
      {state.kind === "loading" ? (
        <LoadingRows label="Loading requests" />
      ) : state.kind === "signed_out" ? (
        <SignedOutState />
      ) : state.kind === "error" ? (
        <ErrorState message="The requests couldn't be loaded." onRetry={reload} />
      ) : state.data.length === 0 ? (
        <EmptyState title="No open requests." />
      ) : (
        <div className={cn(cardClass, "overflow-hidden")}>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <div role="region" aria-label="Second-administrator requests, scrollable" tabIndex={0} className="relative overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            <table aria-label="Second-administrator requests" className="w-full min-w-[640px] text-left text-[13px]">
              <thead className="border-b border-ac-border bg-ac-hover/40">
                <tr>
                  {["Request", "Company", "Requested", "Expires"].map((h) => (
                    <th key={h} scope="col" className="px-4 py-2.5 text-[12px] font-semibold tracking-wide text-ac-muted uppercase">
                      {h}
                    </th>
                  ))}
                  <th scope="col" className="px-4 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.data.map((r) => (
                  <tr key={r.id} className="border-b border-ac-border last:border-0">
                    <td className="px-4 py-2.5 font-mono text-[12px] whitespace-nowrap text-ac-fg-2">{shortId(r.id)}</td>
                    <td className="px-4 py-2.5 font-semibold break-words text-ac-fg">{r.tenantName}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-ac-fg-2">{dateTime(r.requestedAt)}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap text-ac-fg-2">{dateTime(r.expiresAt)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        className={cn(primaryClass, "h-7 px-2.5 text-[12px]")}
                        aria-label={`Fulfil the request for ${r.tenantName}`}
                        onClick={() => {
                          setProblem(null);
                          setOpen(r);
                        }}
                      >
                        <Check aria-hidden="true" className="size-4" />
                        Fulfil
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">
            Showing {state.data.length} open {state.data.length === 1 ? "request" : "requests"} · recipients are never shown
          </p>
        </div>
      )}
      {open && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setOpen(null)}
          title={`Fulfil the request for ${open.tenantName}?`}
          description="The company's single administrator asked for a second one. The default org admin role is granted and an invitation, valid for 72 hours, is emailed to the recipient. You won't see the address or the token."
          submitLabel="Fulfil request"
          busy={busy}
          problem={problem}
          onSubmit={() => void fulfil(open)}
        >
          {null}
        </FormDialog>
      )}
    </section>
  );
}

// Companies › Suspension requests (design 02-07; KL-116 part 2, IMP-391; v16 11.17). Every
// company's requests with the company, the reason code, the time and the status: never who filed a
// request or whom it concerns. An open one can be dismissed or acted on; acting re-checks the
// conditions and either suspends the company or dismisses the request as no longer eligible.
const REASON: Record<string, string> = { hostile_or_compromised_account: "Hostile or compromised account", other: "Other" };
const STATUS: Record<string, [string, string]> = {
  open: ["pending", "Open"],
  actioned: ["rejected", "Suspended"],
  dismissed: ["closed", "Dismissed"],
  cancelled: ["closed", "Cancelled"],
};

export function SuspensionRequestsView({ api }: { api: ApiClient }) {
  const load = useCallback(() => listSuspensionRequests(api), [api]);
  const { state, reload } = usePlatformLoad(load);
  const [deciding, setDeciding] = useState<{ r: SuspensionRequestSummary; to: "action" | "dismiss" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function decide(r: SuspensionRequestSummary, to: "action" | "dismiss") {
    setBusy(true);
    setProblem(null);
    const out = await decideSuspensionRequest(api, r.id, to);
    setBusy(false);
    if (out.kind === "ok" || out.kind === "no_longer_eligible" || out.kind === "already_decided") {
      setDeciding(null);
      // Outcomes are toasts (D-68), with no Undo: a suspension signs everyone out.
      toasts.success(
        out.kind === "no_longer_eligible"
          ? { title: "Request dismissed", description: "Request dismissed: no longer eligible. The conditions changed after it was filed. Nothing was suspended." }
          : out.kind === "already_decided"
            ? { title: "Already decided", description: "This request was already decided. Nothing was changed." }
            : to === "action"
              ? { title: "Company suspended", description: `${r.tenantName} is suspended. Everyone in the company is signed out.` }
              : { title: "Request dismissed", description: `The request for ${r.tenantName} was dismissed. Nothing was suspended.` },
      );
      reload();
      return;
    }
    setProblem(out.kind === "signed_out" ? "Your session ended. Sign in again." : out.kind === "not_found" ? "This request no longer exists." : "Something went wrong. Try again.");
  }

  return (
    <section aria-labelledby="susp-requests-h" className="grid min-w-0 gap-3">
      <h2 id="susp-requests-h" className="text-[16px] font-semibold text-ac-fg">
        Suspension requests
      </h2>
      {state.kind === "loading" ? (
        <LoadingRows label="Loading requests" />
      ) : state.kind === "signed_out" ? (
        <SignedOutState />
      ) : state.kind === "error" ? (
        <ErrorState message="The requests couldn't be loaded." onRetry={reload} />
      ) : state.data.length === 0 ? (
        <EmptyState title="No suspension requests." />
      ) : (
        <div className={cn(cardClass, "overflow-hidden")}>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <div role="region" aria-label="Suspension requests, scrollable" tabIndex={0} className="relative overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            <table aria-label="Suspension requests" className="w-full min-w-[720px] text-left text-[13px]">
              <thead className="border-b border-ac-border bg-ac-hover/40">
                <tr>
                  {["Company", "Reason", "Requested", "Status"].map((h) => (
                    <th key={h} scope="col" className="px-4 py-2.5 text-[12px] font-semibold tracking-wide text-ac-muted uppercase">
                      {h}
                    </th>
                  ))}
                  <th scope="col" className="px-4 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...state.data].reverse().map((r) => {
                  const [tone, label] = STATUS[r.status] ?? ["closed", r.status];
                  return (
                    <tr key={r.id} className="border-b border-ac-border last:border-0">
                      <td className="px-4 py-2.5 font-semibold break-words text-ac-fg">{r.tenantName}</td>
                      <td className="px-4 py-2.5 text-ac-fg-2">{REASON[r.reasonCode] ?? r.reasonCode}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-ac-fg-2">{dateTime(r.requestedAt)}</td>
                      <td className="px-4 py-2.5">
                        <StatusPill status={tone} label={label} />
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {r.status === "open" && (
                          <span className="inline-flex gap-2">
                            <button
                              type="button"
                              className={cn(buttonClass, "h-7 px-2.5 text-[12px]")}
                              aria-label={`Dismiss the request for ${r.tenantName}`}
                              onClick={() => {
                                setProblem(null);
                                setDeciding({ r, to: "dismiss" });
                              }}
                            >
                              Dismiss
                            </button>
                            <button
                              type="button"
                              className={cn(dangerClass, "h-7 px-2.5 text-[12px]")}
                              aria-label={`Suspend company ${r.tenantName}`}
                              onClick={() => {
                                setProblem(null);
                                setDeciding({ r, to: "action" });
                              }}
                            >
                              Suspend company
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">The platform never sees who filed a request or whom it concerns</p>
        </div>
      )}
      {deciding && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setDeciding(null)}
          title={deciding.to === "action" ? `Suspend ${deciding.r.tenantName}?` : `Dismiss the request for ${deciding.r.tenantName}?`}
          description={
            deciding.to === "action"
              ? "Everyone in the company is signed out and can't sign in. Pending recovery clearances are invalidated; recovery restrictions are kept. The conditions are checked again first."
              : "Nothing is suspended. Your decision is recorded."
          }
          submitLabel={deciding.to === "action" ? "Suspend company" : "Dismiss"}
          busy={busy}
          problem={problem}
          onSubmit={() => void decide(deciding.r, deciding.to)}
          tone={deciding.to === "action" ? "danger" : undefined}
        >
          {null}
        </FormDialog>
      )}
    </section>
  );
}
