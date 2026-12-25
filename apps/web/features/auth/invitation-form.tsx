"use client";
// Accept invitation (16-03-c1): the company, email and expiry from the checked link, then the
// first password. Activating signs the person in. Any unusable link (invalid, expired, used,
// company suspended) gets one message with no detail (security-and-access.md §8). "Accept with
// Google" appears when the invitation offers it (IMP-149, KL-67): the server set the invitation
// cookie when the link was checked, and the Google email must be the invitation's.
import { useRef, useState, type FormEvent } from "react";
import { formatDateTime } from "@/features/security/format";
import type { AcceptOutcome, Invitation } from "./invitation-client";
import { UserPlus } from "lucide-react";
import { FormTile, GoogleLink, Notice, PasswordField, SubmitButton, useFocusAfter } from "./form-parts";
import { FAILED, limitedProblem, RULE_TEXT } from "./password-reset-forms";

/** The summary has no time zone; IST is the product default (IMP-058). */
const ZONE = "Asia/Kolkata";

export function DeadInvitation() {
  return (
    <Notice tone="error" title="This invitation link can't be used">
      It may have expired or already been used, or the company may be suspended. Ask your HR team to send a new
      invitation.
    </Notice>
  );
}

export function AcceptInvitationForm({
  token,
  invitation,
  accept,
  onDone,
}: {
  token: string | null;
  invitation: Invitation | null;
  accept: (token: string, newPassword: string) => Promise<AcceptOutcome>;
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [errors, setErrors] = useState<{ password?: string; again?: string }>({});
  const [problem, setProblem] = useState<{ title: string; detail?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dead, setDead] = useState(!token || !invitation);
  const passwordRef = useRef<HTMLInputElement>(null);
  const againRef = useRef<HTMLInputElement>(null);
  const focusAfter = useFocusAfter(busy);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !token) return;
    const next = {
      password: password ? undefined : "Enter a new password",
      again: password && again !== password ? "The passwords don't match" : undefined,
    };
    setErrors(next);
    if (next.password || next.again) return focusAfter(next.password ? passwordRef : againRef);
    setBusy(true);
    setProblem(null);
    const out = await accept(token, password);
    switch (out.kind) {
      case "done":
        // Stay busy: the page is about to change.
        return onDone();
      case "link_unusable":
        setBusy(false);
        return setDead(true);
      case "password_refused":
        setBusy(false);
        setErrors({ password: RULE_TEXT[out.code] });
        return focusAfter(passwordRef);
      case "limited":
        setBusy(false);
        return setProblem(limitedProblem(out.minutes));
      case "network":
        setBusy(false);
        return setProblem({
          title: "Activation isn't allowed from this network",
          detail: "Your company allows sign-in only from its own network. Connect to it, for example in the office or over its VPN, and try again. Your invitation still works.",
        });
      default:
        setBusy(false);
        return setProblem(FAILED);
    }
  }

  if (dead || !invitation) return <DeadInvitation />;

  return (
    <form noValidate onSubmit={submit} className="grid gap-[14px]">
      <div className="grid gap-1">
        <FormTile>
          <UserPlus size={19} strokeWidth={1.75} />
        </FormTile>
        <p className="text-[13px] font-medium text-ac-muted">Welcome to ACUBE</p>
        <h1 className="text-[22px] leading-7 font-[650] tracking-[-.015em] text-ac-fg">Join {invitation.organizationName}</h1>
        <p className="text-[14px] text-ac-muted">
          Invitation for <span className="font-medium text-ac-fg">{invitation.email}</span>
          {" · "}expires {formatDateTime(invitation.expiresAt, ZONE)}
        </p>
      </div>
      {problem && (
        <Notice tone="error" title={problem.title}>
          {problem.detail}
        </Notice>
      )}
      <PasswordField
        ref={passwordRef}
        label="New password"
        name="new-password"
        autoComplete="new-password"
        maxLength={128}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={errors.password}
        hint="At least 12 characters, with 3 of: lowercase, uppercase, number, symbol. Not your email."
        disabled={busy}
      />
      <PasswordField
        ref={againRef}
        label="Confirm password"
        name="confirm-password"
        autoComplete="new-password"
        maxLength={128}
        value={again}
        onChange={(e) => setAgain(e.target.value)}
        error={errors.again}
        disabled={busy}
      />
      <p className="text-[13px] text-ac-muted">The link works once. Activating signs you in.</p>
      <SubmitButton busy={busy} busyLabel="Activating…">
        Activate account
      </SubmitButton>
      {invitation.methods.includes("google") && (
        <div className="grid gap-2">
          <GoogleLink intent="accept_invitation">Accept with Google</GoogleLink>
          <p className="text-[12px] text-ac-muted">Use the Google account for {invitation.email}. Its email must be verified.</p>
        </div>
      )}
    </form>
  );
}
