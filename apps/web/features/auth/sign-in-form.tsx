"use client";
// Sign in (16-01) and the two-step step that may follow (16-02, 2-step part).
// Refusals are generic and never say whether an account exists (BR-AUTH-004).
// Google appears only when the server offers it (IMP-149); a failed Google sign-in returns here
// with one generic message, and a Google sign-in that needs two-step continues at that step.
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound, Lock, LogIn, Mail } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { SignInOutcome, TwoStepMethod, TwoStepOutcome } from "./auth-client";
import { Field, FormTile, GoogleLink, linkClass, Notice, PasswordField, SubmitButton, useFocusAfter } from "./form-parts";

export interface SignInActions {
  signIn(input: { identifier: string; password: string; keepSignedIn: boolean }): Promise<SignInOutcome>;
  verifyTwoStep(input: { method: TwoStepMethod; code: string; trustDevice: boolean }): Promise<TwoStepOutcome>;
}

type Problem = { title: string; detail?: string } | null;

function problemFor(o: { kind: string; minutes?: number }, invalid: string): Problem {
  switch (o.kind) {
    case "invalid":
      return { title: invalid };
    case "limited":
      return {
        title: "Too many attempts",
        detail: `Try again in ${o.minutes} ${o.minutes === 1 ? "minute" : "minutes"}.`,
      };
    case "network":
      return NETWORK_REFUSED;
    default:
      return { title: "Something went wrong", detail: "Check your connection and try again." };
  }
}

// D-52 (IMP-393): the company's IP allow-list refused the address after the credentials verified.
const NETWORK_REFUSED: Problem = {
  title: "Sign-in isn't allowed from this network",
  detail: "Your company allows sign-in only from its own network. Connect to it, for example in the office or over its VPN, and try again.",
};

const GOOGLE_FAILED: Problem = {
  title: "Couldn't sign you in with Google",
  detail:
    "Only Google accounts managed by your company can be used. Sign in with your password, or ask your HR team to check Google sign-in for your account.",
};

export function SignInForm({
  actions,
  onSignedIn,
  google = false,
  problem,
  twoStepFirst = false,
}: {
  actions: SignInActions;
  onSignedIn: () => void;
  /** The server offers Google sign-in. */
  google?: boolean;
  /** A failure carried back in the address, such as a Google sign-in that did not work. */
  problem?: "google" | "network";
  /** Google signed in and two-step comes next. */
  twoStepFirst?: boolean;
}) {
  const [step, setStep] = useState<{ kind: "credentials" } | { kind: "two_step"; methods: TwoStepMethod[]; expiresAt?: string }>(
    twoStepFirst ? { kind: "two_step", methods: ["totp", "recovery_code"] } : { kind: "credentials" },
  );
  return step.kind === "credentials" ? (
    <Credentials
      actions={actions}
      google={google}
      initialProblem={problem === "google" ? GOOGLE_FAILED : problem === "network" ? NETWORK_REFUSED : null}
      onSignedIn={onSignedIn}
      onTwoStep={(methods, expiresAt) => setStep({ kind: "two_step", methods, expiresAt })}
    />
  ) : (
    <TwoStep actions={actions} methods={step.methods} expiresAt={step.expiresAt} onSignedIn={onSignedIn} onBack={() => setStep({ kind: "credentials" })} />
  );
}

function Credentials({
  actions,
  google,
  initialProblem,
  onSignedIn,
  onTwoStep,
}: {
  actions: SignInActions;
  google: boolean;
  initialProblem: Problem;
  onSignedIn: () => void;
  onTwoStep: (methods: TwoStepMethod[], expiresAt?: string) => void;
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [keep, setKeep] = useState(false);
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});
  const [problem, setProblem] = useState<Problem>(initialProblem);
  const [busy, setBusy] = useState(false);
  const identifierRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const focusAfter = useFocusAfter(busy);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next = {
      identifier: identifier.trim() ? undefined : "Enter your email or employee ID",
      password: password ? undefined : "Enter your password",
    };
    setErrors(next);
    if (next.identifier || next.password) return focusAfter(next.identifier ? identifierRef : passwordRef);
    setBusy(true);
    setProblem(null);
    const out = await actions.signIn({ identifier: identifier.trim(), password, keepSignedIn: keep });
    if (out.kind === "signed_in") return onSignedIn();
    if (out.kind === "two_step") return onTwoStep(out.methods, out.expiresAt);
    setBusy(false);
    setPassword("");
    setProblem(problemFor(out, "That email, employee ID or password isn't right"));
    focusAfter(passwordRef);
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-[14px]" aria-describedby="sign-in-lede">
      <div>
        <FormTile>
          <LogIn size={19} strokeWidth={1.75} />
        </FormTile>
        <h1 className="text-[22px] leading-7 font-[650] tracking-[-.015em] text-ac-fg">Sign in</h1>
        <p id="sign-in-lede" className="mt-[3px] text-[13px] text-ac-muted">
          Use your ACUBE work account.
        </p>
      </div>
      {problem && (
        <Notice tone="error" title={problem.title}>
          {problem.detail}
        </Notice>
      )}
      <Field
        ref={identifierRef}
        label="Email or employee ID"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={320}
        value={identifier}
        onChange={(e) => setIdentifier(e.target.value)}
        error={errors.identifier}
        disabled={busy}
        icon={<Mail size={15} strokeWidth={1.75} />}
      />
      <PasswordField
        ref={passwordRef}
        label="Password"
        name="password"
        autoComplete="current-password"
        maxLength={128}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={errors.password}
        disabled={busy}
        icon={<Lock size={15} strokeWidth={1.75} />}
        capsWarning
        animatedEye
        aside={
          <Link href="/forgot-password" className={linkClass}>
            Forgot password?
          </Link>
        }
      />
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="keep-signed-in" className="font-normal text-ac-fg">
          Keep me signed in
        </Label>
        <Switch id="keep-signed-in" checked={keep} onCheckedChange={setKeep} disabled={busy} />
      </div>
      <SubmitButton busy={busy} busyLabel="Signing in…">
        Sign in
      </SubmitButton>
      {google && <GoogleLink intent="sign_in">Continue with Google</GoogleLink>}
    </form>
  );
}

function TwoStep({
  actions,
  methods,
  expiresAt,
  onSignedIn,
  onBack,
}: {
  actions: SignInActions;
  methods: TwoStepMethod[];
  /** When the sign-in's two-step challenge expires, as the sign-in answer gave it. */
  expiresAt?: string;
  onSignedIn: () => void;
  onBack: () => void;
}) {
  const [method, setMethod] = useState<TwoStepMethod>(methods.includes("totp") ? "totp" : "recovery_code");
  const [code, setCode] = useState("");
  const [trust, setTrust] = useState(false);
  const [error, setError] = useState<string>();
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const focusAfter = useFocusAfter(busy);
  useEffect(() => codeRef.current?.focus(), [method]);

  const totp = method === "totp";
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const value = code.trim();
    const bad = totp ? !/^[0-9]{6}$/.test(value) : value.length < 8 || value.length > 32;
    setError(bad ? (totp ? "Enter the 6-digit code" : "Enter one of your recovery codes") : undefined);
    if (bad) return focusAfter(codeRef);
    setBusy(true);
    setProblem(null);
    const out = await actions.verifyTwoStep({ method, code: value, trustDevice: trust });
    if (out.kind === "signed_in") return onSignedIn();
    setBusy(false);
    setCode("");
    // The API answers an expired challenge with the same 401 as a wrong code (KL-60); the sign-in
    // answer said when the challenge expires, so past that time the screen says so instead.
    const expired = out.kind === "invalid" && expiresAt !== undefined && Date.now() >= Date.parse(expiresAt);
    setProblem(
      expired
        ? { title: "This sign-in has expired", detail: "Go back and sign in again." }
        : problemFor(out, "That code isn't right"),
    );
    focusAfter(codeRef);
  }

  function switchTo(next: TwoStepMethod) {
    setMethod(next);
    setCode("");
    setError(undefined);
    setProblem(null);
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-[14px]">
      <div>
        <FormTile>
          <KeyRound size={19} strokeWidth={1.75} />
        </FormTile>
        <h1 className="text-[22px] leading-7 font-[650] tracking-[-.015em] text-ac-fg">Two-step verification</h1>
        <p className="mt-[3px] text-[13px] text-ac-muted">
          {totp ? "Enter the 6-digit code from your authenticator app." : "Enter one of the recovery codes you saved. Each code works once."}
        </p>
      </div>
      {problem && (
        <Notice tone="error" title={problem.title}>
          {problem.detail}
        </Notice>
      )}
      <Field
        ref={codeRef}
        key={method}
        label={totp ? "Authenticator code" : "Recovery code"}
        name={totp ? "otp" : "recovery-code"}
        autoComplete="one-time-code"
        inputMode={totp ? "numeric" : "text"}
        autoCapitalize="none"
        spellCheck={false}
        maxLength={totp ? 6 : 32}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        error={error}
        disabled={busy}
        className={totp ? "font-mono tracking-[0.3em]" : "font-mono"}
      />
      <div className="flex items-start gap-3">
        <Checkbox id="trust-browser" checked={trust} onCheckedChange={(v) => setTrust(v === true)} disabled={busy} className="mt-0.5" />
        <Label htmlFor="trust-browser" className="grid gap-1 leading-5 font-normal text-ac-fg">
          Trust this browser
          <span className="text-[12px] text-ac-muted">Skip this step here for a while. Don&apos;t use on a shared computer.</span>
        </Label>
      </div>
      <SubmitButton busy={busy} busyLabel="Verifying…">
        Verify
      </SubmitButton>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className={linkClass} disabled={busy}>
          Back to sign in
        </button>
        {methods.includes("totp") && methods.includes("recovery_code") && (
          <button
            type="button"
            onClick={() => switchTo(totp ? "recovery_code" : "totp")}
            className={linkClass}
            disabled={busy}
          >
            {totp ? "Use a recovery code" : "Use your authenticator app"}
          </button>
        )}
      </div>
    </form>
  );
}
