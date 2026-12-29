"use client";
// My profile · Security (01-11-c1; security-and-access.md §14): my signed-in
// sessions, trusted browsers, password change and two-step verification. The
// server decides every action (rule 0.1); nothing here is optimistic (rule 0.5),
// and no key or recovery code is kept after it has been shown (rule 0.7).
import { QrCode } from "@/components/app/qr-code";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Copy, KeyRound, Monitor, ShieldCheck, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, linkClass, Notice, PasswordField, useFocusAfter } from "@/features/auth/form-parts";
import { FAILED, limitedProblem, RULE_TEXT } from "@/features/auth/password-reset-forms";
import { cn } from "@/lib/utils";
import { deviceLabel, formatDate, formatDateTime } from "./format";
import { GoogleSection, type GoogleActions } from "./google-section";
import { Busy, buttonClass, cardClass, dangerClass, LoadFailed, LoadingRows, Pill, primaryClass, ProblemNotice, Section, type Problem } from "./parts";
import type {
  changeMyPassword,
  Common,
  confirmTotp,
  forgetTrustedDevice,
  listMySessions,
  listMyTrustedDevices,
  regenerateRecoveryCodes,
  removeTotp,
  revokeMySession,
  revokeMyOtherSessions,
  SessionSummary,
  startTotp,
  TrustedDevice,
} from "./security-client";

type Bound<F> = F extends (api: never, ...rest: infer A) => infer R ? (...args: A) => R : never;

/** The security-client calls, bound to an API client (security-page-client.tsx). */
export interface SecurityActions {
  listSessions: Bound<typeof listMySessions>;
  revokeSession: Bound<typeof revokeMySession>;
  revokeOtherSessions: Bound<typeof revokeMyOtherSessions>;
  listDevices: Bound<typeof listMyTrustedDevices>;
  forgetDevice: Bound<typeof forgetTrustedDevice>;
  changePassword: Bound<typeof changeMyPassword>;
  startTotp: Bound<typeof startTotp>;
  confirmTotp: Bound<typeof confirmTotp>;
  regenerateCodes: Bound<typeof regenerateRecoveryCodes>;
  removeTotp: Bound<typeof removeTotp>;
  getGoogle: GoogleActions["getGoogle"];
  startLink: GoogleActions["startLink"];
  unlink: GoogleActions["unlink"];
}

/** What finished, for the page to reload with: each changes the session. */
export type SecurityDone = "password" | "two-step-on" | "two-step-off" | "google-off";


const NEEDS_TWO_STEP: Problem = {
  title: "Sign in again with your authenticator",
  detail: "This needs a recent sign-in with two-step verification. Sign out, sign in with your code, then try again.",
};

const SIGN_IN_AGAIN: Problem = {
  title: "Sign in again with Google",
  detail: "To confirm it's you, sign out and sign in with Google again, then turn on two-step verification within 10 minutes.",
};

/** The problem for a shared outcome; signed_out is handled by the caller. */
function commonProblem(out: Common): Problem {
  return out.kind === "limited" ? limitedProblem(out.minutes) : FAILED;
}

type Load<T> = { state: "loading" } | { state: "failed"; problem: Problem } | { state: "ok"; items: T[] };

/** Loads a list once and on retry; a gone session hands over to sign-in. */
function useList<T>(load: () => Promise<{ kind: "ok" } & Record<string, unknown> | Common>, key: string, onSignedOut: () => void) {
  const [list, setList] = useState<Load<T>>({ state: "loading" });
  // Sends the request; the answer is kept when it arrives.
  const request = useCallback(
    () =>
      load().then((out) => {
        if (out.kind === "ok") return setList({ state: "ok", items: out[key] as T[] });
        if (out.kind === "signed_out") return onSignedOut();
        setList({ state: "failed", problem: commonProblem(out as Common) });
      }),
    [load, key, onSignedOut],
  );
  const run = useCallback(() => {
    setList({ state: "loading" });
    return request();
  }, [request]);
  // A changed request shows loading again before it is sent; compared while rendering, not in the
  // effect that sends it.
  const [requested, setRequested] = useState(() => request);
  if (requested !== request) {
    setRequested(() => request);
    setList({ state: "loading" });
  }
  useEffect(() => {
    void request();
  }, [request]);
  return [list, setList, run] as const;
}

function SessionsSection({
  actions,
  timeZone,
  announce,
  onSignedOut,
}: {
  actions: SecurityActions;
  timeZone: string;
  announce: (message: string) => void;
  onSignedOut: () => void;
}) {
  const [list, setList, reload] = useList<SessionSummary>(actions.listSessions, "sessions", onSignedOut);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  async function revoke(s: SessionSummary) {
    if (busy) return;
    setBusy(s.id);
    setProblem(null);
    const out = await actions.revokeSession(s.id);
    setBusy(null);
    if (out.kind === "signed_out") return onSignedOut();
    if (out.kind === "done" || out.kind === "gone") {
      setList((l) => (l.state === "ok" ? { state: "ok", items: l.items.filter((x) => x.id !== s.id) } : l));
      headingRef.current?.focus(); // the row and its button are gone
      return announce(`Signed out of ${deviceLabel(s.userAgent)}.`);
    }
    setProblem(commonProblem(out));
  }

  async function revokeOthers() {
    if (busy) return;
    setBusy("others");
    setProblem(null);
    const out = await actions.revokeOtherSessions();
    setBusy(null);
    if (out.kind === "signed_out") return onSignedOut();
    if (out.kind === "done") {
      setList((l) => (l.state === "ok" ? { state: "ok", items: l.items.filter((x) => x.current) } : l));
      headingRef.current?.focus(); // the button is gone
      return announce(`Signed out of ${out.revoked} other ${out.revoked === 1 ? "session" : "sessions"}.`);
    }
    setProblem(commonProblem(out));
  }

  const others = list.state === "ok" && list.items.some((x) => !x.current);
  return (
    <Section title="Signed-in sessions" description="Signing out a session ends it at once." headingRef={headingRef}>
      <ProblemNotice problem={problem} />
      {list.state === "loading" && <LoadingRows />}
      {list.state === "failed" && <LoadFailed what="sessions" problem={list.problem} retry={() => void reload()} />}
      {list.state === "ok" && (
        <ul className={cn(cardClass, "divide-y divide-ac-border")}>
          {list.items.map((s) => {
            const label = deviceLabel(s.userAgent);
            const Icon = /iPhone|Android/.test(label) ? Smartphone : Monitor;
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <span
                  aria-hidden="true"
                  className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ac-primary-soft text-ac-primary"
                >
                  <Icon size={16} strokeWidth={1.75} />
                </span>
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <p className="text-[14px] leading-5 font-semibold break-words text-ac-fg">{label}</p>
                  {/* An ordinary session needs no line: the next one says when it signed in (IMP-425). */}
                  {(s.current || s.keepSignedIn) && <p className="text-[12px] leading-[18px] text-ac-muted">{s.current ? "This browser" : "Kept signed in"}</p>}
                  <p className="text-[12px] leading-[18px] text-ac-fg-2">
                    <span className="whitespace-nowrap">Signed in {formatDateTime(s.createdAt, timeZone)}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="whitespace-nowrap">
                      Last active {s.current ? "now" : formatDateTime(s.lastSeenAt, timeZone)}
                    </span>
                  </p>
                </div>
                {s.current ? (
                  <Pill tone="ok">Current</Pill>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className={buttonClass}
                    disabled={busy !== null}
                    aria-label={`Sign out ${label}, signed in ${formatDateTime(s.createdAt, timeZone)}`}
                    onClick={() => void revoke(s)}
                  >
                    <Busy busy={busy === s.id} label="Signing out…">
                      Sign out
                    </Busy>
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {others && (
        <div>
          <Button type="button" variant="outline" className={buttonClass} disabled={busy !== null} onClick={() => void revokeOthers()}>
            <Busy busy={busy === "others"} label="Signing out…">
              Sign out all other sessions
            </Busy>
          </Button>
        </div>
      )}
    </Section>
  );
}

function DevicesSection({
  actions,
  timeZone,
  announce,
  onSignedOut,
}: {
  actions: SecurityActions;
  timeZone: string;
  announce: (message: string) => void;
  onSignedOut: () => void;
}) {
  const [list, setList, reload] = useList<TrustedDevice>(actions.listDevices, "devices", onSignedOut);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A browser trusted before user agents were kept (KL-63) is named by its date alone.
  const forgetName = (d: TrustedDevice) =>
    d.userAgent
      ? `${deviceLabel(d.userAgent)}, trusted on ${formatDate(d.createdAt, timeZone)}`
      : `the browser trusted on ${formatDate(d.createdAt, timeZone)}`;

  async function forget(d: TrustedDevice) {
    if (busy) return;
    setBusy(d.id);
    setProblem(null);
    const out = await actions.forgetDevice(d.id);
    setBusy(null);
    if (out.kind === "signed_out") return onSignedOut();
    if (out.kind === "done" || out.kind === "gone") {
      setList((l) => (l.state === "ok" ? { state: "ok", items: l.items.filter((x) => x.id !== d.id) } : l));
      headingRef.current?.focus();
      return announce(`Forgot ${forgetName(d)}. It will ask for two-step verification again.`);
    }
    setProblem(commonProblem(out));
  }

  return (
    <Section
      title="Trusted browsers"
      description="These browsers skip two-step verification until they expire."
      headingRef={headingRef}
    >
      <ProblemNotice problem={problem} />
      {list.state === "loading" && <LoadingRows />}
      {list.state === "failed" && <LoadFailed what="trusted browsers" problem={list.problem} retry={() => void reload()} />}
      {list.state === "ok" &&
        (list.items.length === 0 ? (
          <p className={cn(cardClass, "p-4 text-[13px] leading-5 text-ac-muted")}>
            No trusted browsers. When you choose “Trust this browser” at a two-step sign-in, it appears here.
          </p>
        ) : (
          <ul className={cn(cardClass, "divide-y divide-ac-border")}>
            {list.items.map((d, i) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <span
                  aria-hidden="true"
                  className="flex size-9 shrink-0 items-center justify-center rounded-full bg-ac-primary-soft text-ac-primary"
                >
                  <ShieldCheck size={16} strokeWidth={1.75} />
                </span>
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <p className="text-[14px] leading-5 font-semibold break-words text-ac-fg">
                    {d.userAgent ? deviceLabel(d.userAgent) : `Trusted browser ${i + 1}`}
                  </p>
                  <p className="text-[12px] leading-[18px] text-ac-fg-2">
                    <span className="whitespace-nowrap">Trusted on {formatDate(d.createdAt, timeZone)}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="whitespace-nowrap">Expires {formatDate(d.expiresAt, timeZone)}</span>
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className={buttonClass}
                  disabled={busy !== null}
                  aria-label={`Forget ${forgetName(d)}`}
                  onClick={() => void forget(d)}
                >
                  <Busy busy={busy === d.id} label="Forgetting…">
                    Forget
                  </Busy>
                </Button>
              </li>
            ))}
          </ul>
        ))}
    </Section>
  );
}

const PASSWORD_HINT = "At least 12 characters, with 3 of: lowercase, uppercase, number, symbol. Not your email.";

function PasswordSection({
  actions,
  onDone,
  onSignedOut,
}: {
  actions: SecurityActions;
  onDone: (done: SecurityDone) => void;
  onSignedOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [errors, setErrors] = useState<{ current?: string; next?: string; again?: string }>({});
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const currentRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLInputElement>(null);
  const againRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useFocusAfter(busy);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) currentRef.current?.focus();
    else if (wasOpen.current) openRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  function close() {
    setOpen(false);
    setCurrent("");
    setNext("");
    setAgain("");
    setErrors({});
    setProblem(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const found = {
      current: current ? undefined : "Enter your current password",
      next: next ? undefined : "Enter a new password",
      again: next && again !== next ? "The passwords don't match" : undefined,
    };
    setErrors(found);
    if (found.current || found.next || found.again)
      return focusAfter(found.current ? currentRef : found.next ? nextRef : againRef);
    setBusy(true);
    setProblem(null);
    const out = await actions.changePassword({ currentPassword: current, newPassword: next });
    // Stay busy on success: the page reloads with the new session, and a second
    // submit would carry the old one (CX-S2W78-R1 L1).
    if (out.kind === "done") return onDone("password");
    setBusy(false);
    switch (out.kind) {
      case "wrong_current":
        setErrors({ current: "That password isn't right" });
        return focusAfter(currentRef);
      case "password_refused":
        setErrors({ next: RULE_TEXT[out.code] });
        return focusAfter(nextRef);
      case "signed_out":
        return onSignedOut();
      default:
        return setProblem(commonProblem(out));
    }
  }

  return (
    <Section title="Password" description="Changing it signs out your other sessions and forgets trusted browsers." card>
      {!open ? (
        <Button
          ref={openRef}
          type="button"
          variant="outline"
          className={cn(buttonClass, "justify-self-start")}
          onClick={() => setOpen(true)}
        >
          <KeyRound aria-hidden="true" />
          Change password
        </Button>
      ) : (
        <form noValidate onSubmit={submit} className="grid gap-4">
          <ProblemNotice problem={problem} />
          <PasswordField
            ref={currentRef}
            label="Current password"
            name="current-password"
            autoComplete="current-password"
            maxLength={128}
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            error={errors.current}
            disabled={busy}
          />
          <PasswordField
            ref={nextRef}
            label="New password"
            name="new-password"
            autoComplete="new-password"
            maxLength={128}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            error={errors.next}
            hint={PASSWORD_HINT}
            disabled={busy}
          />
          <PasswordField
            ref={againRef}
            label="Confirm new password"
            name="confirm-password"
            autoComplete="new-password"
            maxLength={128}
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            error={errors.again}
            disabled={busy}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} className={primaryClass}>
              <Busy busy={busy} label="Saving…">
                Save password
              </Busy>
            </Button>
            <Button type="button" variant="ghost" className="h-9 rounded-lg px-3 text-[13px]" disabled={busy} onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Section>
  );
}

/** Groups a base32 key in fours, as authenticator apps show it. */
const groupKey = (key: string) => key.match(/.{1,4}/g)?.join(" ") ?? key;

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      className={buttonClass}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
    >
      <Copy aria-hidden="true" />
      {label}
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </Button>
  );
}

function RecoveryCodes({ codes, onSaved }: { codes: string[]; onSaved: () => void }) {
  const doneRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => doneRef.current?.focus(), []);
  return (
    <div className="grid gap-3">
      <h3 ref={doneRef} tabIndex={-1} className="text-[14px] font-semibold text-ac-fg outline-none">
        Save your recovery codes
      </h3>
      <p className="text-[13px] leading-5 text-ac-fg-2">
        Each code signs you in once if you lose your phone. They are shown only now: store them somewhere safe.
      </p>
      <ul className="grid grid-cols-1 gap-1.5 rounded-lg bg-ac-hover p-3 font-mono text-[13px] text-ac-fg sm:grid-cols-2">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={codes.join("\n")} label="Copy codes" />
        <Button type="button" className={primaryClass} onClick={onSaved}>
          I&apos;ve saved my codes
        </Button>
      </div>
    </div>
  );
}

type TwoStepView =
  | { step: "idle" }
  | { step: "confirm" }
  | { step: "enrol"; secret: string; uri: string }
  | { step: "codes"; codes: string[]; after: SecurityDone | null }
  | { step: "regenerate" }
  | { step: "remove" };

function TwoStepSection({
  actions,
  enabled,
  setup = false,
  onDone,
  onSignedOut,
}: {
  actions: SecurityActions;
  enabled: boolean;
  /** Z-13 (KL-68): the required set-up after accepting an invitation; starts at once. */
  setup?: boolean;
  onDone: (done: SecurityDone) => void;
  onSignedOut: () => void;
}) {
  const [view, setView] = useState<TwoStepView>({ step: "idle" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [method, setMethod] = useState<"password" | "totp">("password");
  const [fieldError, setFieldError] = useState<string>();
  const fieldRef = useRef<HTMLInputElement>(null);
  const idleRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useFocusAfter(busy);
  const methodName = useId();
  const lastStep = useRef(view.step);

  // Focus follows the view: into a form when it opens, back to the actions when it closes.
  useEffect(() => {
    if (view.step === lastStep.current) return;
    if (view.step === "enrol" || view.step === "remove" || view.step === "confirm") fieldRef.current?.focus();
    else if (view.step === "regenerate") confirmRef.current?.focus();
    else if (view.step === "idle") idleRef.current?.focus();
    lastStep.current = view.step;
  }, [view.step]);

  function show(next: TwoStepView) {
    setView(next);
    setProblem(null);
    setFieldError(undefined);
    setCode("");
    setPassword("");
  }

  function fail(out: Common) {
    if (out.kind === "signed_out") return onSignedOut();
    setProblem(commonProblem(out));
  }

  async function turnOn() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const out = await actions.startTotp();
    setBusy(false);
    if (out.kind === "started") return show({ step: "enrol", secret: out.secret, uri: out.otpauthUri });
    if (out.kind === "already_on") return onDone("two-step-on");
    if (out.kind === "needs_password" || out.kind === "wrong_password") return show({ step: "confirm" });
    if (out.kind === "sign_in_again") return setProblem(SIGN_IN_AGAIN);
    fail(out);
  }

  // Z-13: the set-up starts at once, once.
  const started = useRef(false);
  useEffect(() => {
    if (!setup || started.current) return;
    started.current = true;
    void turnOn();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, [setup]);

  // D-04: the current password, typed again, before a new authenticator is set up.
  async function confirmIdentity(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!password) {
      setFieldError("Enter your current password");
      return focusAfter(fieldRef);
    }
    setBusy(true);
    setProblem(null);
    setFieldError(undefined);
    const out = await actions.startTotp(password);
    setBusy(false);
    if (out.kind === "started") return show({ step: "enrol", secret: out.secret, uri: out.otpauthUri });
    if (out.kind === "already_on") return onDone("two-step-on");
    if (out.kind === "needs_password" || out.kind === "wrong_password") {
      setFieldError("That password isn't right");
      return focusAfter(fieldRef);
    }
    if (out.kind === "sign_in_again") {
      show({ step: "idle" });
      return setProblem(SIGN_IN_AGAIN);
    }
    fail(out);
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code.replace(/\s+/g, ""))) {
      setFieldError("Enter the 6-digit code from your app");
      return focusAfter(fieldRef);
    }
    setBusy(true);
    setProblem(null);
    const out = await actions.confirmTotp(code);
    setBusy(false);
    if (out.kind === "enabled") return show({ step: "codes", codes: out.codes, after: "two-step-on" });
    if (out.kind === "wrong_code") {
      setFieldError("That code didn't match. Check your phone's clock and use the newest code.");
      return focusAfter(fieldRef);
    }
    fail(out);
  }

  async function regenerate() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const out = await actions.regenerateCodes();
    setBusy(false);
    if (out.kind === "codes") return show({ step: "codes", codes: out.codes, after: null });
    if (out.kind === "needs_two_step") return setProblem(NEEDS_TWO_STEP);
    fail(out);
  }

  async function remove(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const value = method === "password" ? password : code.replace(/\s+/g, "");
    const missing =
      method === "password" ? (value ? undefined : "Enter your current password") : /^\d{6}$/.test(value) ? undefined : "Enter the 6-digit code from your app";
    setFieldError(missing);
    if (missing) return focusAfter(fieldRef);
    setBusy(true);
    setProblem(null);
    const out = await actions.removeTotp(
      method === "password" ? { method: "password", currentPassword: password } : { method: "totp", otp: value },
    );
    if (out.kind === "done") return onDone("two-step-off"); // stays busy until the reload
    setBusy(false);
    if (out.kind === "needs_two_step") return setProblem(NEEDS_TWO_STEP);
    if (out.kind === "wrong_credential") {
      setFieldError(method === "password" ? "That password isn't right" : "That code didn't match");
      return focusAfter(fieldRef);
    }
    fail(out);
  }

  const codeField = (label: string) => (
    <Field
      ref={fieldRef}
      label={label}
      name="otp"
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={7}
      value={code}
      onChange={(e) => setCode(e.target.value)}
      error={fieldError}
      disabled={busy}
      className="font-mono tracking-[0.2em]"
    />
  );

  const cancel = (
    <Button
      type="button"
      variant="ghost"
      className="h-9 rounded-lg px-3 text-[13px]"
      disabled={busy}
      onClick={() => show({ step: "idle" })}
    >
      Cancel
    </Button>
  );

  return (
    <Section
      title={setup ? "Set up two-step verification" : "Two-step verification"}
      description={setup ? "Your role needs it before you can use administrator, HR or payroll features." : "An authenticator app adds a code to your sign-in."}
      card
    >
      {!setup && (
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2 text-[13px]">
          <dt className="text-ac-muted">Status</dt>
          <dd>
            <Pill tone={enabled ? "ok" : "muted"}>{enabled ? "On" : "Off"}</Pill>
          </dd>
        </dl>
      )}
      <ProblemNotice problem={problem} />

      {view.step === "idle" && !enabled && (
        <Button
          ref={idleRef}
          type="button"
          className={cn(primaryClass, "justify-self-start")}
          disabled={busy}
          onClick={() => void turnOn()}
        >
          <Busy busy={busy} label="Starting…">
            {setup ? "Set up two-step verification" : "Turn on two-step verification"}
          </Busy>
        </Button>
      )}

      {view.step === "idle" && enabled && (
        <div className="flex flex-wrap gap-2">
          <Button
            ref={idleRef}
            type="button"
            variant="outline"
            className={buttonClass}
            onClick={() => show({ step: "regenerate" })}
          >
            Generate new recovery codes
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-9 rounded-lg px-3 text-[13px] text-ac-error hover:text-ac-error"
            onClick={() => show({ step: "remove" })}
          >
            Remove authenticator
          </Button>
        </div>
      )}

      {view.step === "confirm" && (
        <form noValidate onSubmit={confirmIdentity} className="grid gap-4">
          <p className="text-[13px] leading-5 text-ac-fg-2">
            To confirm it&apos;s you, enter your current password.
          </p>
          <Field
            ref={fieldRef}
            label="Current password"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldError}
            disabled={busy}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} className={primaryClass}>
              <Busy busy={busy} label="Checking…">
                Continue
              </Busy>
            </Button>
            {cancel}
          </div>
        </form>
      )}

      {view.step === "enrol" && (
        <form noValidate onSubmit={verify} className="grid gap-4">
          <ol className="grid list-decimal gap-3 pl-5 text-[13px] leading-5 text-ac-fg-2">
            <li>
              Scan this QR code with an authenticator app (for example Google Authenticator or Microsoft Authenticator):
              <QrCode text={view.uri} label="QR code to scan with your authenticator app" className="mt-2 block size-44 rounded-lg border border-ac-border" />
              <span className="mt-3 block text-[12px] text-ac-muted">Or enter this key</span>
              <span className="mt-1 block rounded-lg bg-ac-hover p-3 font-mono text-[14px] tracking-wide break-all text-ac-fg">
                {groupKey(view.secret)}
              </span>
              <span className="mt-2 flex flex-wrap items-center gap-3">
                <CopyButton text={view.secret} label="Copy key" />
                <a href={view.uri} className={linkClass}>
                  Open in an authenticator app
                </a>
              </span>
            </li>
            <li>Enter the 6-digit code the app shows.</li>
          </ol>
          {codeField("6-digit code")}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} className={primaryClass}>
              <Busy busy={busy} label="Verifying…">
                {setup ? "Verify and continue" : "Verify and turn on"}
              </Busy>
            </Button>
            {cancel}
          </div>
        </form>
      )}

      {view.step === "codes" && (
        <RecoveryCodes
          codes={view.codes}
          onSaved={() => (view.after ? onDone(view.after) : show({ step: "idle" }))}
        />
      )}

      {view.step === "regenerate" && (
        <div className="grid gap-3">
          <p className="text-[13px] leading-5 text-ac-fg-2">
            Your current recovery codes will stop working. Save the new ones when they appear.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button ref={confirmRef} type="button" className={primaryClass} disabled={busy} onClick={() => void regenerate()}>
              <Busy busy={busy} label="Generating…">
                Generate new codes
              </Busy>
            </Button>
            {cancel}
          </div>
        </div>
      )}

      {view.step === "remove" && (
        <form noValidate onSubmit={remove} className="grid gap-4">
          <p className="text-[13px] leading-5 text-ac-fg-2">
            Sign-in will no longer ask for a code, and your recovery codes stop working.
          </p>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[13px] font-medium text-ac-fg">Confirm it&apos;s you with</legend>
            {(
              [
                ["password", "Password"],
                ["totp", "Authenticator code"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2 text-[13px] text-ac-fg">
                <input
                  type="radio"
                  name={methodName}
                  value={value}
                  checked={method === value}
                  disabled={busy}
                  onChange={() => {
                    setMethod(value);
                    setFieldError(undefined);
                    setPassword(""); // nothing typed for one method lingers behind the other (L2)
                    setCode("");
                  }}
                  className="size-4 accent-ac-primary"
                />
                {label}
              </label>
            ))}
          </fieldset>
          {method === "password" ? (
            <PasswordField
              ref={fieldRef}
              label="Current password"
              name="current-password"
              autoComplete="current-password"
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={fieldError}
              disabled={busy}
            />
          ) : (
            codeField("6-digit code")
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy} className={dangerClass}>
              <Busy busy={busy} label="Removing…">
                Remove two-step verification
              </Busy>
            </Button>
            {cancel}
          </div>
        </form>
      )}
    </Section>
  );
}

/** The two-step set-up a privileged person must finish (Z-13; KL-68; 16-03-c1 states 2 and 3). */
export function TwoStepSetup({
  actions,
  onDone,
  onSignedOut,
}: {
  actions: SecurityActions;
  onDone: (done: SecurityDone) => void;
  onSignedOut: () => void;
}) {
  return <TwoStepSection actions={actions} enabled={false} setup onDone={onDone} onSignedOut={onSignedOut} />;
}

export function SecuritySettings({
  actions,
  timeZone,
  twoStepEnabled,
  notice,
  googleReturned,
  onRedirect,
  onDone,
  onSignedOut,
}: {
  actions: SecurityActions;
  timeZone: string;
  twoStepEnabled: boolean;
  /** The result of a return from Google (IMP-149). */
  googleReturned?: "linked" | "error";
  onRedirect: (url: string) => void;
  /** A message carried over a reload, such as "Password changed". */
  notice?: string;
  onDone: (done: SecurityDone) => void;
  onSignedOut: () => void;
}) {
  // One live region, present from the first render, so each message (and the
  // one carried over a reload) is announced when its text arrives (M4).
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the live region must be on the page empty before the carried-over message is put in it, or a screen reader does not announce it; the text therefore arrives after the first paint, not with it.
    if (notice) setAnnouncement(notice);
  }, [notice]);
  return (
    <div className="grid gap-6">
      <div role="status" aria-live="polite" className={announcement ? undefined : "sr-only"}>
        {announcement && <Notice tone="success" title={announcement} live={false} />}
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
        <div className="grid gap-6">
          <SessionsSection actions={actions} timeZone={timeZone} announce={setAnnouncement} onSignedOut={onSignedOut} />
          <DevicesSection actions={actions} timeZone={timeZone} announce={setAnnouncement} onSignedOut={onSignedOut} />
        </div>
        <div className="grid gap-6">
          <PasswordSection actions={actions} onDone={onDone} onSignedOut={onSignedOut} />
          <TwoStepSection actions={actions} enabled={twoStepEnabled} onDone={onDone} onSignedOut={onSignedOut} />
          <GoogleSection
            actions={actions}
            timeZone={timeZone}
            returned={googleReturned}
            onRedirect={onRedirect}
            onDone={onDone}
            onSignedOut={onSignedOut}
          />
        </div>
      </div>
    </div>
  );
}
