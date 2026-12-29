"use client";
// Password reset by emailed link (16-04-c1, X-33): request, the generic
// confirmation, a new password from the link, a dead link, and done. The request
// never says whether an account exists (BR-AUTH-004). The link carries the token
// in its fragment (#token=…), which browsers never send to a server.
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import type { PasswordRuleCode, ResetConfirmOutcome, ResetRequestOutcome } from "./auth-client";
import { Key, Lock, Mail } from "lucide-react";
import { primaryHover } from "@/components/app/kit";
import { Field, FormTile, linkClass, Notice, PasswordField, SubmitButton, useFocusAfter } from "./form-parts";

const TOKEN = /^#token=([A-Za-z0-9._~-]{16,512})$/;

/** The reset token in a URL fragment, or null when there is none or it is malformed. */
export function tokenFromHash(hash: string): string | null {
  return TOKEN.exec(hash)?.[1] ?? null;
}

export const FAILED = { title: "Something went wrong", detail: "Check your connection and try again." };
export const limitedProblem = (minutes: number) => ({
  title: "Too many attempts",
  detail: `Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
});

export function ForgotPasswordForm({ request }: { request: (identifier: string) => Promise<ResetRequestOutcome> }) {
  const [identifier, setIdentifier] = useState("");
  const [error, setError] = useState<string>();
  const [problem, setProblem] = useState<{ title: string; detail?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const focusAfter = useFocusAfter(busy);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const value = identifier.trim();
    setError(value ? undefined : "Enter your email or employee ID");
    if (!value) return focusAfter(fieldRef);
    setBusy(true);
    setProblem(null);
    const out = await request(value);
    setBusy(false);
    if (out.kind === "sent") return setSent(true);
    setProblem(out.kind === "limited" ? limitedProblem(out.minutes) : FAILED);
    focusAfter(fieldRef);
  }

  if (sent)
    return (
      <div className="grid gap-5">
        <Notice tone="info" title="Check your email">
          If an active account matches, we&apos;ve sent a link to its email address. The link works once.
        </Notice>
        <Link href="/sign-in" className={linkClass + " justify-self-start"}>
          Back to sign in
        </Link>
      </div>
    );

  return (
    <form noValidate onSubmit={submit} className="grid gap-[14px]">
      <div>
        <FormTile>
          <Key size={19} strokeWidth={1.75} />
        </FormTile>
        <h1 className="text-[22px] leading-7 font-[650] tracking-[-.015em] text-ac-fg">Forgot your password?</h1>
        <p className="mt-[3px] text-[13px] text-ac-muted">Enter your work email or employee ID and we&apos;ll send you a reset link.</p>
      </div>
      {problem && (
        <Notice tone="error" title={problem.title}>
          {problem.detail}
        </Notice>
      )}
      <Field
        ref={fieldRef}
        label="Email or employee ID"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={320}
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
        error={error}
        disabled={busy}
        icon={<Mail size={15} strokeWidth={1.75} />}
      />
      <SubmitButton busy={busy} busyLabel="Sending…">
        Send reset link
      </SubmitButton>
      <Link href="/sign-in" className={linkClass + " justify-self-start"}>
        Back to sign in
      </Link>
    </form>
  );
}

export const RULE_TEXT: Record<PasswordRuleCode, string> = {
  too_short: "Too short: your company asks for a longer password.",
  too_long: "Use at most 128 characters.",
  invalid: "Use 3 of: lowercase, uppercase, number, symbol.",
  not_allowed: "Don't use your email address as your password.",
};

function DeadLink() {
  return (
    <div className="grid gap-5">
      <Notice tone="error" title="This reset link can't be used">
        It may have expired or already been used. Request a new link.
      </Notice>
      <Link href="/forgot-password" className={linkClass + " justify-self-start"}>
        Request a new link
      </Link>
    </div>
  );
}

export function ResetPasswordForm({
  token,
  confirm,
}: {
  token: string | null;
  confirm: (token: string, newPassword: string) => Promise<ResetConfirmOutcome>;
}) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [errors, setErrors] = useState<{ password?: string; again?: string }>({});
  const [problem, setProblem] = useState<{ title: string; detail?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"form" | "dead" | "done">(token ? "form" : "dead");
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
    const out = await confirm(token, password);
    setBusy(false);
    switch (out.kind) {
      case "done":
        return setState("done");
      case "link_unusable":
        return setState("dead");
      case "password_refused":
        setErrors({ password: RULE_TEXT[out.code] });
        return focusAfter(passwordRef);
      case "limited":
        return setProblem(limitedProblem(out.minutes));
      default:
        return setProblem(FAILED);
    }
  }

  if (state === "dead") return <DeadLink />;
  if (state === "done")
    return (
      <div className="grid gap-5">
        <Notice tone="success" title="Password changed">
          Sign in with your new password.
        </Notice>
        <Link
          href="/sign-in"
          className={`inline-flex h-11 items-center justify-center rounded-lg bg-ac-primary text-[14px] font-semibold text-ac-primary-fg outline-none ${primaryHover} focus-visible:ring-[3px] focus-visible:ring-ac-ring/50`}
        >
          Sign in
        </Link>
      </div>
    );

  return (
    <form noValidate onSubmit={submit} className="grid gap-[14px]">
      <div>
        <FormTile>
          <Lock size={19} strokeWidth={1.75} />
        </FormTile>
        <h1 className="text-[22px] leading-7 font-[650] tracking-[-.015em] text-ac-fg">Choose a new password</h1>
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
      <p className="text-[13px] text-ac-muted">You&apos;ll be signed out on every device.</p>
      <SubmitButton busy={busy} busyLabel="Setting password…">
        Set password
      </SubmitButton>
    </form>
  );
}
