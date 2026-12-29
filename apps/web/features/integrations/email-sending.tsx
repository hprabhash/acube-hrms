"use client";
// Admin › Integrations › Email sending (IMP-172; owner decision 2026-12-16 item 20, KL-28): the
// company's switch and sender for notification email over the operator's SMTP server, and a test
// email to yourself. Sending is off by default and turns on only once SMTP is set up and a test
// email was accepted; the API checks again. An org admin setting (area email): versioned, audited,
// lockable in Admin › Policy settings. The server and its credentials are never shown. Payslips are
// never emailed: the payslip email only says it is ready. The card and field layout follow the
// Integrations page (Integrations.dc.html); the switch follows the Google card's.
import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { CircleAlert, Lock, Send } from "lucide-react";
import {
  Busy,
  ErrorState,
  LoadingRows,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { Switch } from "@/components/ui/switch";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/features/security/format";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { lockLine } from "@/features/policy-settings/policy-settings-logic";
import {
  TEST_STATUS,
  draftOf,
  emailSendingErrors,
  getEmailSending,
  putOf,
  saveEmailSending,
  sendEmailTest,
  statusOf,
  type EmailSendingDraft,
} from "./email-sending-client";
import { plainSource } from "@/lib/plain-source";

const TONE = {
  ok: "bg-ac-success-soft text-ac-success",
  info: "bg-ac-info-soft text-ac-info",
  neutral: "bg-ac-hover text-ac-fg-2",
} as const;

const linkClass = "text-[13px] font-medium text-ac-link underline-offset-2 hover:underline";

export function EmailSendingPage({ api, timeZone }: { api: ApiClient; timeZone: string }) {
  const id = useId();
  const [state, reload] = useLoad(() => getEmailSending(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [draft, setDraft] = useState<EmailSendingDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading email sending" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const etag = state.etag ?? s.version;
  const setting = area.kind === "ok" ? area.data.data.find((a) => a.area === "email") : undefined;
  const locked = !!setting?.lock;
  const off = locked || busy;
  const d = draft ?? draftOf(s);
  const set = (p: Partial<EmailSendingDraft>) => setDraft({ ...d, ...p });
  const status = statusOf(s);
  const canTurnOn = s.sendingEnabled || (s.smtpConfigured && s.verified);

  async function save() {
    setProblem(null);
    const e = emailSendingErrors(d, s);
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setBusy(true);
    const r = await saveEmailSending(api, putOf(d), etag);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      setErrors({});
      // Outcomes are toasts (D-68); a refused save stays beside the form.
      toasts.success({
        title: "Email sending saved",
        description: r.data.sendingEnabled ? "Saved. Notification emails go out from now on." : "Saved. No notification email is sent while sending is off.",
      });
      return reload();
    }
    if (r.kind === "invalid") {
      const fe: Record<string, string> = {};
      for (const f of Object.keys(r.fields)) fe[f] = "Check this value.";
      setErrors(fe);
    }
    setProblem(
      r.kind === "conflict" && r.code === "setting_locked"
        ? "An org admin has locked these settings."
        : r.kind === "conflict" && r.code === "email_not_verified"
          ? "Send a test email and check it arrives before turning sending on."
          : r.kind === "conflict" && r.code === "email_not_configured"
            ? "Outgoing email is not set up by the operator yet."
            : failMessage(r),
    );
    if (r.kind === "stale" || (r.kind === "conflict" && r.code === "setting_locked")) {
      setDraft(null);
      reload();
    }
  }

  async function test() {
    setProblem(null);
    setBusy(true);
    const r = await sendEmailTest(api);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      toasts.success({
        title: "Test email queued",
        description: "Test email queued to your own sign-in email. Check your inbox, then refresh this page to see whether the server accepted it.",
      });
      return reload();
    }
    setProblem(
      r.kind === "conflict" && r.code === "email_not_configured"
        ? "Outgoing email is not set up by the operator yet."
        : failMessage(r),
    );
  }

  return (
    <div className="grid gap-4">
      <section aria-labelledby={`${id}-status`} className={cn(cardClass, "grid min-w-0 gap-3 px-5 py-4")}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={`${id}-status`} className="text-[15px] font-semibold text-ac-fg">
            Email sending
          </h2>
          <span className={cn("inline-flex h-[22px] items-center gap-1.5 rounded-full px-2 text-[11px] font-semibold whitespace-nowrap", TONE[status.tone])}>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {status.label}
          </span>
        </div>
        <p className="text-[13px] text-ac-fg-2">{status.text}</p>
        <p className="text-[12px] text-ac-muted">
          Payslips are never emailed: the payslip email only says it is ready, with no amount and no attachment. Which notifications send email is
          set in{" "}
          <Link href="/admin/settings/notifications" className={linkClass}>
            Notifications
          </Link>{" "}
          and{" "}
          <Link href="/admin/integrations/email-templates" className={linkClass}>
            Email templates
          </Link>
          .
        </p>
        <p className="text-[12px] text-ac-muted">Source: {plainSource(s.source)}.</p>
      </section>

      {locked && setting?.lock && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy settings.
        </p>
      )}
      {problem && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}

      {s.smtpConfigured && (
        <section aria-labelledby={`${id}-test`} className={cn(cardClass, "grid min-w-0 gap-3 px-5 py-4")}>
          <h2 id={`${id}-test`} className="text-[15px] font-semibold text-ac-fg">
            Test email
          </h2>
          <p className="text-[13px] text-ac-fg-2">
            Sends one email to your own sign-in email through the SMTP server. At most 5 an hour.
          </p>
          <p className="text-[13px] text-ac-fg">
            {s.lastTest
              ? `Last test: ${TEST_STATUS[s.lastTest.status]}, sent ${formatDateTime(s.lastTest.requestedAt, timeZone)}.`
              : "No test email yet for this server."}
          </p>
          <div>
            <button type="button" className={buttonClass} disabled={busy} onClick={() => void test()}>
              <Busy busy={busy} label="Sending…" icon={Send}>
                Send test email
              </Busy>
            </button>
          </div>
        </section>
      )}

      <section aria-labelledby={`${id}-sender`} className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
        <h2 id={`${id}-sender`} className="text-[15px] font-semibold text-ac-fg">
          Sending and sender
        </h2>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void save();
          }}
        >
          <div className="grid gap-1">
            <label htmlFor={`${id}-on`} className="flex items-center justify-between gap-3 rounded-lg border border-ac-border px-3 py-2 text-[13px] text-ac-fg">
              Send notification emails
              <Switch
                id={`${id}-on`}
                checked={d.sendingEnabled}
                disabled={off || (!d.sendingEnabled && !canTurnOn)}
                aria-describedby={`${id}-on-hint`}
                onCheckedChange={(v) => set({ sendingEnabled: v })}
              />
            </label>
            <p id={`${id}-on-hint`} className={cn("text-[12px]", errors.sendingEnabled ? "text-ac-error" : "text-ac-muted")}>
              {errors.sendingEnabled ??
                (canTurnOn
                  ? "Off stops every notification email, mandatory ones too. Invitations and password resets still go."
                  : "Available once SMTP is set up and a test email is accepted.")}
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField
              label="From name"
              hint={`Blank uses the company's name, ${s.companyName}.`}
              value={d.fromName}
              maxLength={80}
              disabled={off}
              error={errors.fromName}
              onChange={(e) => set({ fromName: e.target.value })}
            />
            <TextField
              label="From address"
              type="email"
              hint={
                s.smtpConfigured
                  ? `Blank uses ${s.deploymentFrom}. Must be at ${s.fromDomains.join(" or ")}.`
                  : "Blank uses the operator's sender."
              }
              value={d.fromAddress}
              maxLength={254}
              disabled={off}
              error={errors.fromAddress}
              onChange={(e) => set({ fromAddress: e.target.value })}
            />
            <TextField
              label="Reply-to address"
              type="email"
              hint="Where replies go. Blank for none."
              value={d.replyTo}
              maxLength={254}
              disabled={off}
              error={errors.replyTo}
              onChange={(e) => set({ replyTo: e.target.value })}
            />
          </div>
          {!locked && (
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={primaryClass} disabled={busy}>
                <Busy busy={busy} label="Saving…">
                  Save
                </Busy>
              </button>
              {draft && (
                <button
                  type="button"
                  className={buttonClass}
                  disabled={busy}
                  onClick={() => {
                    setDraft(null);
                    setErrors({});
                  }}
                >
                  Undo changes
                </button>
              )}
            </div>
          )}
        </form>
      </section>
    </div>
  );
}

export function EmailSendingScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <EmailSendingPage api={api} timeZone={timeZone} />;
}
