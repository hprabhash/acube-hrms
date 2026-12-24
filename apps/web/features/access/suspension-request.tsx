"use client";
// A person's access page › Company suspension (design 04-07; KL-116 part 2, IMP-391; v16 11.17).
// The exceptional containment route: an administrator restricted for the person (an open account
// recovery), when no other administrator can approve containment, asks the platform team to
// suspend the company. Two reasons and nothing else are collected. The person is never told, and
// the server shows a request only to their restricted set or the filer: for anyone else, or on a
// refusal, this card shows nothing.
import { useState, type ReactNode } from "react";
import type { ApiClient } from "@acube/api-client";
import { FormDialog, StatusPill, buttonClass, dangerClass } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/features/security/format";
import { cancelSuspension, getSuspension, requestSuspension, type SuspensionReason } from "./access-client";
import { ConfirmDialog } from "./users-roles";

const REASONS: [SuspensionReason, string][] = [
  ["hostile_or_compromised_account", "Hostile or compromised account"],
  ["other", "Other"],
];
const reasonLabel = (r: string) => REASONS.find(([k]) => k === r)?.[1] ?? r;

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 rounded-lg bg-ac-info-soft px-4 py-3 text-[13px] text-ac-fg">
      <p className="font-semibold">{title}</p>
      <p className="text-ac-fg-2">{children}</p>
    </div>
  );
}

export function SuspensionRequestCard({ api, userId, name, timeZone }: { api: ApiClient; userId: string; name: string; timeZone: string }) {
  const [state, reload] = useLoad(() => getSuspension(api, userId), [api, userId]);
  const [filed, setFiled] = useState<typeof state | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState<SuspensionReason>("hostile_or_compromised_account");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const shown = filed ?? state;
  if (shown.kind !== "ok") return null;
  const { available, otherOpen, request: r } = shown.data;
  if (!available && !otherOpen && !r) return null;

  async function send() {
    setBusy(true);
    setProblem(null);
    const out = await requestSuspension(api, userId, reason);
    setBusy(false);
    if (out.kind === "ok") {
      setFiled(out);
      setAsking(false);
      return;
    }
    setProblem(
      out.kind === "conflict"
        ? "A company suspension can't be requested now: another administrator can approve containment, a request is already open, or you aren't restricted for this person."
        : failMessage(out),
    );
  }

  const open = r?.status === "open" ? r : null;
  return (
    <section aria-labelledby={`susp-${userId}`} className="grid gap-3 border-t border-ac-border px-5 py-4">
      <h3 id={`susp-${userId}`} className="text-[15px] font-semibold text-ac-fg">
        {open ? "Suspension request" : "Company suspension"}
      </h3>
      {open ? (
        <>
          <p className="-mt-2 text-[13px] text-ac-muted">Filed {formatDateTime(open.requestedAt, timeZone)}</p>
          <dl className="grid grid-cols-[minmax(0,10rem)_1fr] gap-x-4 gap-y-2 text-[13px]">
            <dt className="text-ac-muted">Status</dt>
            <dd>
              <StatusPill status="pending" label="Open" />
            </dd>
            <dt className="text-ac-muted">Reason</dt>
            <dd className="text-ac-fg">{reasonLabel(open.reasonCode)}</dd>
            <dt className="text-ac-muted">Concerns</dt>
            <dd className="break-words text-ac-fg">{name}</dd>
          </dl>
          <div>
            <button type="button" className={buttonClass} onClick={() => setCancelling(true)}>
              Cancel request
            </button>
          </div>
          <p className="text-[12px] text-ac-muted">
            You, or another all-branch administrator restricted for {name}, can cancel it. {name} never can.
          </p>
        </>
      ) : (
        <>
          {r?.status === "cancelled" && <Notice title="Request cancelled">The request was cancelled. Nothing was suspended.</Notice>}
          {r?.status === "dismissed" && <Notice title="The platform team decided this request">Outcome: dismissed. Nothing was suspended.</Notice>}
          {r?.status === "actioned" && <Notice title="The platform team decided this request">Outcome: the company was suspended.</Notice>}
          {r?.status === "no_longer_eligible" && (
            <Notice title="Request dismissed: no longer eligible">The conditions changed after it was filed. Nothing was suspended.</Notice>
          )}
          {otherOpen && !available && <Notice title="A request is already open">Only one suspension request can be open for the company.</Notice>}
          {available && (
            <>
              <p className="text-[13px] text-ac-fg-2">
                No other administrator can approve containment for {name}. As a last resort you can ask the platform team to suspend the company.
              </p>
              <div>
                <button type="button" className={dangerClass} onClick={() => setAsking(true)}>
                  Request a company suspension
                </button>
              </div>
            </>
          )}
        </>
      )}
      {asking && (
        <FormDialog
          open
          onOpenChange={(o) => !o && setAsking(false)}
          title="Request a company suspension?"
          description={`Use this only when no other administrator can approve containment for ${name}. The platform team decides. ${name} is not told and can't see this request.`}
          submitLabel="Send request"
          busy={busy}
          problem={problem}
          onSubmit={() => void send()}
          tone="danger"
        >
          <div className="grid gap-1.5">
            <span id={`susp-reason-${userId}`} className="text-[13px] text-ac-fg">
              Reason
            </span>
            <RadioGroup aria-labelledby={`susp-reason-${userId}`} className="grid gap-2">
              {REASONS.map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={reason === k}
                  onClick={() => setReason(k)}
                  className={cn(
                    "flex h-11 items-center gap-3 rounded-lg border px-3 text-left text-[13px] font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                    reason === k ? "border-ac-primary bg-ac-primary-soft text-ac-fg" : "border-ac-border bg-ac-card text-ac-fg",
                  )}
                >
                  <span aria-hidden className={cn("size-4 rounded-full border-2", reason === k ? "border-ac-primary bg-ac-primary" : "border-ac-border")} />
                  {label}
                </button>
              ))}
            </RadioGroup>
            <p className="text-[12px] text-ac-muted">No other details are collected.</p>
          </div>
        </FormDialog>
      )}
      {cancelling && open && (
        <ConfirmDialog
          title="Cancel the suspension request?"
          description="The platform team won't act on it. You can file a new one while the conditions still apply."
          submitLabel="Cancel the request"
          run={() => cancelSuspension(api, open.id)}
          onClose={() => setCancelling(false)}
          onDone={() => {
            setCancelling(false);
            setFiled(null);
            reload();
          }}
        />
      )}
    </section>
  );
}
