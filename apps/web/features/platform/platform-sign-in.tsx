"use client";
// Platform sign-in (16-05-c1; IMP-130): email and password, then two-step verification, or the
// first authenticator set-up with the operator's one-time enrolment code (E10, r5 Part C). No
// Google sign-in, no "keep me signed in", no trusted browsers. Refusals are generic.
import { QrCode } from "@/components/app/qr-code";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound, Lock, Mail, ShieldCheck, ShieldPlus } from "lucide-react";
import { Field, FormTile, linkClass, Notice, PasswordField, SubmitButton, useFocusAfter } from "@/features/auth/form-parts";
import type { CodeResult, EnrolmentResult, PlatformSession, SignInResult, TwoStepMethod } from "./platform-client";

export interface PlatformSignInActions {
  signIn(input: { email: string; password: string }): Promise<SignInResult>;
  verifyTwoStep(input: { method: TwoStepMethod; code: string }): Promise<CodeResult<{ session: PlatformSession }>>;
  startEnrolment(code: string): Promise<EnrolmentResult>;
  confirmEnrolment(otp: string): Promise<CodeResult<{ codes: string[] }>>;
  signOut(): Promise<boolean>;
}

type Problem = { title: string; detail?: string } | null;
type Step = { kind: "credentials"; ended?: boolean } | { kind: "two_step" } | { kind: "enrol" } | { kind: "codes"; codes: string[] };

const minutes = (n: number) => `Try again in ${n} ${n === 1 ? "minute" : "minutes"}.`;

function problemFor(o: { kind: string; minutes?: number }, wrong: Problem): Problem {
  switch (o.kind) {
    case "wrong":
    case "invalid":
    case "invalid_code":
      return wrong;
    case "locked":
      return { title: "Verification is locked", detail: minutes(o.minutes ?? 15) };
    case "limited":
      return { title: "Too many attempts", detail: minutes(o.minutes ?? 1) };
    default:
      return { title: "Something went wrong", detail: "Check your connection and try again." };
  }
}

function Heading({ icon, title, lede, id }: { icon: React.ReactNode; title: string; lede: string; id?: string }) {
  return (
    <div>
      <FormTile>{icon}</FormTile>
      <h1 className="text-[22px] leading-7 font-bold text-ac-fg">{title}</h1>
      <p id={id} className="mt-[3px] text-[13px] text-ac-muted">
        {lede}
      </p>
    </div>
  );
}

export function PlatformSignIn({ actions, onDone, resume }: { actions: PlatformSignInActions; onDone: () => void; resume?: PlatformSession }) {
  const [step, setStep] = useState<Step>(() => (resume ? (resume.twoStepEnrolled ? { kind: "two_step" } : { kind: "enrol" }) : { kind: "credentials" }));
  const [outFailed, setOutFailed] = useState(false);
  const ended = () => setStep({ kind: "credentials", ended: true });
  // The step changes only once the API has ended the session: otherwise the session would stay
  // open behind a form that looks signed out.
  async function signOut() {
    const ok = await actions.signOut();
    setOutFailed(!ok);
    if (ok) setStep({ kind: "credentials" });
  }
  const outNotice = outFailed && (
    <Notice tone="error" title="Sign-out didn't complete">
      This session is still open. Check your connection and try again.
    </Notice>
  );
  switch (step.kind) {
    case "credentials":
      return (
        <Credentials
          actions={actions}
          ended={step.ended}
          onSignedIn={(s) => (s.twoStepVerified ? onDone() : setStep(s.twoStepEnrolled ? { kind: "two_step" } : { kind: "enrol" }))}
        />
      );
    case "two_step":
      return (
        <div className="grid gap-[14px]">
          {outNotice}
          <TwoStep actions={actions} onDone={onDone} onEnded={ended} onSignOut={signOut} />
        </div>
      );
    case "enrol":
      return (
        <div className="grid gap-[14px]">
          {outNotice}
          <Enrol actions={actions} onCodes={(codes) => setStep({ kind: "codes", codes })} onEnded={ended} onSignOut={signOut} />
        </div>
      );
    case "codes":
      return <Codes codes={step.codes} onDone={onDone} />;
  }
}

function Credentials({ actions, ended, onSignedIn }: { actions: PlatformSignInActions; ended?: boolean; onSignedIn: (s: PlatformSession) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [problem, setProblem] = useState<Problem>(ended ? { title: "Your session ended", detail: "Platform sessions end after 30 minutes without activity, and always after 12 hours. Sign in again." } : null);
  const [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const focusAfter = useFocusAfter(busy);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const next = { email: email.trim() ? undefined : "Enter your email", password: password ? undefined : "Enter your password" };
    setErrors(next);
    if (next.email || next.password) return focusAfter(next.email ? emailRef : passwordRef);
    setBusy(true);
    setProblem(null);
    const out = await actions.signIn({ email: email.trim(), password });
    if (out.kind === "ok") return onSignedIn(out.session);
    setBusy(false);
    setPassword("");
    setProblem(problemFor(out, { title: "Email or password is incorrect" }));
    focusAfter(passwordRef);
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-[14px]" aria-describedby="platform-sign-in-lede">
      <Heading
        id="platform-sign-in-lede"
        icon={<ShieldCheck size={19} strokeWidth={1.75} />}
        title="Platform sign-in"
        lede="For ACUBE platform administrators only. Company users sign in on their own page."
      />
      {problem && (
        <Notice tone="error" title={problem.title}>
          {problem.detail}
        </Notice>
      )}
      <Field
        ref={emailRef}
        label="Email"
        name="username"
        type="email"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={320}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={errors.email}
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
      />
      <SubmitButton busy={busy} busyLabel="Signing in…">
        Sign in
      </SubmitButton>
    </form>
  );
}

function CodeField({
  totp,
  value,
  onChange,
  error,
  busy,
  inputRef,
}: {
  totp: boolean;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  busy: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  return (
    <Field
      ref={inputRef}
      key={totp ? "otp" : "recovery"}
      label={totp ? "Authenticator code" : "Recovery code"}
      name={totp ? "otp" : "recovery-code"}
      autoComplete="one-time-code"
      inputMode={totp ? "numeric" : "text"}
      autoCapitalize="none"
      spellCheck={false}
      maxLength={totp ? 6 : 32}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={error}
      disabled={busy}
      className={totp ? "font-mono tracking-[0.3em]" : "font-mono"}
    />
  );
}

function SignOutLink({ onSignOut, busy }: { onSignOut: () => void; busy: boolean }) {
  return (
    <button type="button" onClick={onSignOut} className={linkClass} disabled={busy}>
      Sign out
    </button>
  );
}

function TwoStep({ actions, onDone, onEnded, onSignOut }: { actions: PlatformSignInActions; onDone: () => void; onEnded: () => void; onSignOut: () => void }) {
  const [method, setMethod] = useState<TwoStepMethod>("totp");
  const [code, setCode] = useState("");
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
    const v = code.trim();
    const bad = totp ? !/^[0-9]{6}$/.test(v) : v.length < 8 || v.length > 32;
    setError(bad ? (totp ? "Enter the 6-digit code" : "Enter one of your recovery codes") : undefined);
    if (bad) return focusAfter(codeRef);
    setBusy(true);
    setProblem(null);
    const out = await actions.verifyTwoStep({ method, code: v });
    if (out.kind === "ok") return onDone();
    if (out.kind === "signed_out") return onEnded();
    setBusy(false);
    setCode("");
    setProblem(problemFor(out, { title: "That code didn't work", detail: "Check the code and try again. After 3 wrong codes, verification locks for 15 minutes." }));
    focusAfter(codeRef);
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-[14px]">
      <Heading
        icon={<KeyRound size={19} strokeWidth={1.75} />}
        title="Two-step verification"
        lede={totp ? "Enter the 6-digit code from your authenticator app." : "Enter one of the recovery codes you saved. Each code works once."}
      />
      {problem && (
        <Notice tone="error" title={problem.title}>
          {problem.detail}
        </Notice>
      )}
      <CodeField totp={totp} value={code} onChange={setCode} error={error} busy={busy} inputRef={codeRef} />
      <SubmitButton busy={busy} busyLabel="Verifying…">
        Verify
      </SubmitButton>
      <p className="text-[12px] text-ac-muted">Until you verify, this session can only sign out.</p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SignOutLink onSignOut={onSignOut} busy={busy} />
        <button
          type="button"
          className={linkClass}
          disabled={busy}
          onClick={() => {
            setMethod(totp ? "recovery_code" : "totp");
            setCode("");
            setError(undefined);
            setProblem(null);
          }}
        >
          {totp ? "Use a recovery code instead" : "Use your authenticator app"}
        </button>
      </div>
    </form>
  );
}

/** The key in groups of four, as authenticator apps show it. */
const grouped = (key: string) => key.replace(/(.{4})(?=.)/g, "$1 ");

function Enrol({
  actions,
  onCodes,
  onEnded,
  onSignOut,
}: {
  actions: PlatformSignInActions;
  onCodes: (codes: string[]) => void;
  onEnded: () => void;
  onSignOut: () => void;
}) {
  const [key, setKey] = useState<{ secret: string; uri: string } | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const [problem, setProblem] = useState<Problem>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const focusAfter = useFocusAfter(busy);
  useEffect(() => ref.current?.focus(), [key]);

  async function start(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const v = value.trim();
    setError(v ? undefined : "Enter the enrolment code");
    if (!v) return focusAfter(ref);
    setBusy(true);
    setProblem(null);
    const out = await actions.startEnrolment(v);
    setBusy(false);
    if (out.kind === "ok") {
      setValue("");
      return setKey({ secret: out.secret, uri: out.uri });
    }
    if (out.kind === "signed_out") return onEnded();
    if (out.kind === "already") return setProblem({ title: "Your authenticator is already set up", detail: "Sign out and sign in again to verify with it." });
    setProblem(
      problemFor(out, {
        title: "That enrolment code didn't work",
        detail: "Check it with the operator who created your account. After 3 wrong codes, set-up locks for 15 minutes.",
      }),
    );
    focusAfter(ref);
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const v = value.trim();
    const bad = !/^[0-9]{6}$/.test(v);
    setError(bad ? "Enter the 6-digit code" : undefined);
    if (bad) return focusAfter(ref);
    setBusy(true);
    setProblem(null);
    const out = await actions.confirmEnrolment(v);
    if (out.kind === "ok") return onCodes(out.codes);
    if (out.kind === "signed_out") return onEnded();
    setBusy(false);
    setValue("");
    setProblem(problemFor(out, { title: "That code didn't work", detail: "Use the code your app shows now. After 3 wrong codes, set-up locks for 15 minutes." }));
    focusAfter(ref);
  }

  return (
    <form noValidate onSubmit={key ? confirm : start} className="grid gap-[14px]">
      <Heading icon={<ShieldPlus size={19} strokeWidth={1.75} />} title="Set up your authenticator" lede="Required before you can use the platform." />
      {problem && (
        <Notice tone="error" title={problem.title}>
          {problem.detail}
        </Notice>
      )}
      {!key ? (
        <Field
          ref={ref}
          label="Enrolment code"
          name="enrolment-code"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={64}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          error={error}
          hint="From the operator who created your account. Needed only for the first set-up."
          disabled={busy}
          className="font-mono"
        />
      ) : (
        <>
          <div className="grid gap-2 rounded-lg border border-ac-border bg-ac-surface-2 p-3 text-[13px] text-ac-fg">
            <p>Scan this QR code with your authenticator app (Google Authenticator, Microsoft Authenticator or another), then type the code it shows.</p>
            <QrCode text={key.uri} label="QR code to scan with your authenticator app" className="size-44 rounded-lg border border-ac-border" />
            <p className="text-[12px] text-ac-muted">Or enter this setup key</p>
            <code className="font-mono text-[15px] font-semibold tracking-wide break-all">{grouped(key.secret)}</code>
            <a href={key.uri} className={linkClass}>
              Open in an authenticator app on this device
            </a>
          </div>
          <CodeField totp value={value} onChange={setValue} error={error} busy={busy} inputRef={ref} />
        </>
      )}
      <SubmitButton busy={busy} busyLabel={key ? "Confirming…" : "Checking…"}>
        {key ? "Confirm and continue" : "Continue"}
      </SubmitButton>
      <p className="text-[12px] text-ac-muted">Until you finish, this session can only sign out.</p>
      <div>
        <SignOutLink onSignOut={onSignOut} busy={busy} />
      </div>
    </form>
  );
}

function Codes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="grid gap-[14px]">
      <div>
        <FormTile>
          <ShieldCheck size={19} strokeWidth={1.75} />
        </FormTile>
        <h1 ref={ref} tabIndex={-1} className="text-[22px] leading-7 font-bold text-ac-fg outline-none">
          Save your recovery codes
        </h1>
        <p className="mt-[3px] text-[13px] text-ac-muted">Your authenticator is set up. Save these codes now: each works once, and they are not shown again.</p>
      </div>
      <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-2 rounded-lg border border-ac-border bg-ac-surface-2 p-3 font-mono text-[14px] text-ac-fg">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <button type="button" onClick={onDone} className="inline-flex h-10 items-center justify-center rounded-lg bg-ac-primary px-4 text-[14px] font-semibold text-ac-primary-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
        Continue to the platform
      </button>
    </div>
  );
}
