"use client";
// Users & roles › Second administrator (design 04-06; KL-116, IMP-389; v16 11.11). A company's only
// administrator asks the platform team for a second one; the platform team sends the invitation
// without seeing the address or the token. The screen shows the server's answer: whether a request
// may be filed now, and where the latest one stands. Every rule is the database's.
import { useState, type ReactNode } from "react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, TextField, cardClass, buttonClass, primaryClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/features/security/format";
import { cancelSecondAdmin, getSecondAdmin, requestSecondAdmin, type SecondAdminRequest } from "./access-client";
import { ConfirmDialog } from "./users-roles";
import { Busy } from "@/components/app/busy";

function Notice({ title, children, tone = "info" }: { title: string; children: ReactNode; tone?: "info" | "warning" | "success" }) {
  return (
    <div
      className={cn(
        "grid gap-1 rounded-lg px-4 py-3 text-[13px] text-ac-fg",
        tone === "warning" ? "bg-ac-warning-soft" : tone === "success" ? "bg-ac-success-soft" : "bg-ac-info-soft",
      )}
    >
      <p className="font-semibold">{title}</p>
      <p className="text-ac-fg-2">{children}</p>
    </div>
  );
}

function Step({ done, title, detail }: { done: boolean; title: string; detail?: string }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className={cn("mt-0.5 size-4 shrink-0 rounded-full border-2", done ? "border-ac-primary bg-ac-primary" : "border-ac-border bg-ac-card")}
      />
      <div>
        <p className="text-[13px] font-semibold text-ac-fg">
          {title}
          <span className="sr-only">{done ? " (done)" : " (not yet)"}</span>
        </p>
        {detail && <p className="text-[12px] text-ac-muted">{detail}</p>}
      </div>
    </li>
  );
}

function Ended({ r }: { r: SecondAdminRequest }) {
  const name = r.recipientName;
  switch (r.status) {
    case "expired":
      return <Notice title="Request expired">The platform team didn&apos;t fulfil it in time. You can send a new request.</Notice>;
    case "cancelled":
      return <Notice title="Request cancelled">The request was cancelled. You can send a new request.</Notice>;
    case "invitation_expired":
      return (
        <Notice title="Invitation expired">
          {name} didn&apos;t accept within 72 hours. Their pending account can&apos;t sign in. You can send a new request, and the same email can be used again.
        </Notice>
      );
    case "checks_failed":
      return (
        <Notice title={`${name}'s account is active, but not as administrator yet`} tone="warning">
          Something changed after the request, so the administrator role became an ordinary request that needs approval.
        </Notice>
      );
    case "completed":
      return (
        <Notice title={`${name} is now an organization administrator`} tone="success">
          The request is complete.
        </Notice>
      );
    default:
      return null;
  }
}

export function SecondAdminPanel({ api, timeZone }: { api: ApiClient; timeZone: string }) {
  const [state, reload] = useLoad(() => getSecondAdmin(api), [api]);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<{ email?: string; name?: string }>({});
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [filed, setFiled] = useState<typeof state | null>(null);
  const shown = filed ?? state;
  const at = (iso: string) => formatDateTime(iso, timeZone);

  async function send() {
    const e = { email: /^\S+@\S+$/.test(email.trim()) ? undefined : "Give the person's email address.", name: name.trim() ? undefined : "Give the person's name." };
    setErrors(e);
    setProblem("");
    if (e.email || e.name) return;
    setBusy(true);
    const r = await requestSecondAdmin(api, { email: email.trim(), displayName: name.trim() });
    setBusy(false);
    if (r.kind === "ok") {
      setFiled(r);
      return;
    }
    if (r.kind === "invalid") setErrors({ email: r.fields["/email"], name: r.fields["/displayName"] });
    setProblem(
      r.kind === "conflict"
        ? "A second administrator can't be requested now: the company has another active administrator, a request is already open, or the company is suspended."
        : r.kind === "invalid"
          ? "Check the email address and name."
          : failMessage(r),
    );
  }

  if (shown.kind === "loading") return <LoadingRows label="Loading the second-administrator request" />;
  if (shown.kind !== "ok") return <ErrorState message={failMessage(shown)} onRetry={reload} />;
  const { available, request: r } = shown.data;
  const live = r && (r.status === "open" || r.status === "fulfilled") ? r : null;
  const ended = r && !live ? r : null;

  return (
    <section aria-labelledby="second-admin-h" className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <div className="grid gap-4">
        {ended && <Ended r={ended} />}
        {available ? (
          <div className={cn(cardClass, "grid gap-4 p-5")}>
            <div>
              <h2 id="second-admin-h" className="text-[16px] font-semibold text-ac-fg">
                Add a second administrator
              </h2>
              <p className="text-[13px] text-ac-muted">You&apos;re the only active organization administrator.</p>
            </div>
            <Notice title="Why this exists">
              Approvals and recoveries need a second administrator. The platform team checks the request and sends the invitation; they never see the address or the token.
            </Notice>
            <form
              noValidate
              className="grid gap-3"
              onSubmit={(ev) => {
                ev.preventDefault();
                void send();
              }}
            >
              <TextField label="Email address" type="email" autoComplete="off" value={email} onChange={(ev) => setEmail(ev.target.value)} error={errors.email} maxLength={320} />
              <TextField label="Display name" value={name} onChange={(ev) => setName(ev.target.value)} error={errors.name} maxLength={200} />
              <p className="text-[12px] text-ac-muted">
                The request expires after 7 days if the platform team hasn&apos;t fulfilled it. Once fulfilled, the invitation is valid for 72 hours and can&apos;t be extended or re-sent.
              </p>
              {problem && (
                <p role="alert" className="rounded-lg bg-ac-error-soft px-3 py-2 text-[13px] text-ac-error">
                  {problem}
                </p>
              )}
              <div>
                <button type="submit" className={primaryClass} disabled={busy}>
                  <Busy busy={busy} label="Sending…">
                    Send request
                  </Busy>
                </button>
              </div>
            </form>
          </div>
        ) : (
          !live &&
          r?.status !== "completed" && (
            <>
              <h2 id="second-admin-h" className="sr-only">
                Second administrator
              </h2>
              <Notice title="Only for a single-administrator company">
                There&apos;s already another active organization administrator, or a request is open. Requests can&apos;t be filed while the company is suspended.
              </Notice>
            </>
          )
        )}
        {!available && r?.status === "completed" && (
          <h2 id="second-admin-h" className="sr-only">
            Second administrator
          </h2>
        )}
      </div>
      {live && (
        <div className={cn(cardClass, "grid gap-4 p-5")}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id={available ? undefined : "second-admin-h"} className="text-[16px] font-semibold text-ac-fg">
                Request status
              </h2>
              <p className="text-[13px] text-ac-muted">Request opened {at(live.requestedAt)}</p>
            </div>
            <button type="button" className={buttonClass} onClick={() => setCancelling(true)}>
              Cancel request
            </button>
          </div>
          <ol className="grid gap-3">
            <Step done title="Requested" detail={`By ${live.requestedByName ?? "an administrator"} · ${at(live.requestedAt)}`} />
            <Step
              done={live.status === "fulfilled"}
              title="Fulfilled by the platform team"
              detail={live.fulfilledAt ? `Invitation sent · ${at(live.fulfilledAt)}` : `The request expires ${at(live.expiresAt)}`}
            />
            <Step
              done={false}
              title={`Waiting for ${live.recipientName} to accept`}
              detail={live.invitationExpiresAt ? `Invitation expires ${at(live.invitationExpiresAt)}` : undefined}
            />
            <Step done={false} title={`${live.recipientName} becomes an organization administrator`} detail="Checked again when they accept" />
          </ol>
        </div>
      )}
      {cancelling && (
        <ConfirmDialog
          title="Cancel the request?"
          description={
            live?.status === "fulfilled"
              ? "The invitation is revoked and the prepared administrator role withdrawn. You can send a new request."
              : "The platform team won't see it any more. You can send a new request."
          }
          submitLabel="Cancel the request"
          run={() => cancelSecondAdmin(api)}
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
