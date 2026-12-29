"use client";
// My profile · Security · Google account (IMP-149; AUTH-002, AUTH-003). Linked: the email it had
// when linked, and "Unlink" after re-authentication (never the last way to sign in). Not linked:
// "Link Google account" re-authenticates, then goes to Google. The server decides every action
// (rule 0.1); the Google subject is never shown.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Notice, PasswordField, useFocusAfter } from "@/features/auth/form-parts";
import { FAILED, limitedProblem } from "@/features/auth/password-reset-forms";
import { cn } from "@/lib/utils";
import { formatDate } from "./format";
import type { GoogleIdentity, StartLinkOutcome, UnlinkOutcome } from "./google-client";
import { Busy, buttonClass, dangerClass, LoadFailed, LoadingRows, Pill, primaryClass, Section, type Problem } from "./parts";
import type { Common, Reauth } from "./security-client";

export interface GoogleActions {
  getGoogle: () => Promise<{ kind: "ok"; identity: GoogleIdentity } | Common>;
  startLink: (reauth: Reauth) => Promise<StartLinkOutcome>;
  unlink: (reauth: Reauth) => Promise<UnlinkOutcome>;
}

type Load = { state: "loading" } | { state: "failed"; problem: Problem } | { state: "ok"; identity: GoogleIdentity };

const RETURNED: Record<"linked" | "error", { tone: "success" | "error"; title: string; detail?: string }> = {
  linked: { tone: "success", title: "Google account linked", detail: "You can now sign in with Google." },
  error: {
    tone: "error",
    title: "That Google account couldn't be linked",
    detail: "Try again with the Google account you use for work. Its email must be verified.",
  },
};

const ONLY_WAY: Problem = {
  title: "Google is your only way to sign in",
  detail: "Set a password first with “Forgot password” on the sign-in page, then unlink Google.",
};

export function GoogleSection({
  actions,
  timeZone,
  returned,
  onRedirect,
  onDone,
  onSignedOut,
}: {
  actions: GoogleActions;
  timeZone: string;
  /** The result of a return from Google, carried in the address once. */
  returned?: "linked" | "error";
  onRedirect: (url: string) => void;
  onDone: (done: "google-off") => void;
  onSignedOut: () => void;
}) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [form, setForm] = useState<null | "link" | "unlink">(null);
  const [method, setMethod] = useState<"password" | "totp">("password");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const focusAfter = useFocusAfter(busy);
  const methodName = useId();

  // Sends the request; the answer is kept when it arrives.
  const request = useCallback(
    () =>
      actions.getGoogle().then((out) => {
        if (out.kind === "ok") return setLoad({ state: "ok", identity: out.identity });
        if (out.kind === "signed_out") return onSignedOut();
        setLoad({ state: "failed", problem: out.kind === "limited" ? limitedProblem(out.minutes) : FAILED });
      }),
    [actions, onSignedOut],
  );
  const run = useCallback(() => {
    setLoad({ state: "loading" });
    return request();
  }, [request]);
  // A changed request shows loading again before it is sent; compared while rendering, not in the
  // effect that sends it.
  const [requested, setRequested] = useState(() => request);
  if (requested !== request) {
    setRequested(() => request);
    setLoad({ state: "loading" });
  }
  useEffect(() => {
    void request();
  }, [request]);

  const opened = useRef(form);
  useEffect(() => {
    if (form === opened.current) return;
    if (form) fieldRef.current?.focus();
    else openRef.current?.focus();
    opened.current = form;
  }, [form]);

  function open(next: null | "link" | "unlink") {
    setForm(next);
    setProblem(null);
    setFieldError(undefined);
    setPassword("");
    setCode("");
  }

  function shared(out: Common) {
    if (out.kind === "signed_out") return onSignedOut();
    setProblem(out.kind === "limited" ? limitedProblem(out.minutes) : FAILED);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !form) return;
    const value = method === "password" ? password : code.replace(/\s+/g, "");
    const missing =
      method === "password" ? (value ? undefined : "Enter your current password") : /^\d{6}$/.test(value) ? undefined : "Enter the 6-digit code from your app";
    setFieldError(missing);
    if (missing) return focusAfter(fieldRef);
    const reauth: Reauth = method === "password" ? { method: "password", currentPassword: password } : { method: "totp", otp: value };
    setBusy(true);
    setProblem(null);
    const out = form === "link" ? await actions.startLink(reauth) : await actions.unlink(reauth);
    if (out.kind === "redirect") return onRedirect(out.url); // stays busy until the page changes
    if (out.kind === "done") return onDone("google-off");
    setBusy(false);
    switch (out.kind) {
      case "wrong_credential":
        setFieldError(method === "password" ? "That password isn't right" : "That code didn't match");
        return focusAfter(fieldRef);
      case "last_method":
        return setProblem(ONLY_WAY);
      case "already_linked":
      case "not_linked":
      case "unavailable":
        open(null);
        return void run();
      default:
        return shared(out);
    }
  }

  const reauthForm = (submitLabel: string, busyLabel: string, danger: boolean, lede: string) => (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <p className="text-[13px] leading-5 text-ac-fg-2">{lede}</p>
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
                setPassword("");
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
        <Field
          ref={fieldRef}
          label="6-digit code"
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
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy} className={danger ? dangerClass : primaryClass}>
          <Busy busy={busy} label={busyLabel}>
            {submitLabel}
          </Busy>
        </Button>
        <Button type="button" variant="ghost" className="h-9 rounded-lg px-3 text-[13px]" disabled={busy} onClick={() => open(null)}>
          Cancel
        </Button>
      </div>
    </form>
  );

  const back = returned ? RETURNED[returned] : null;
  return (
    <Section title="Google account" description="Sign in with your Google work account instead of your password." card>
      {back && (
        <Notice tone={back.tone} title={back.title}>
          {back.detail}
        </Notice>
      )}
      {load.state === "loading" && <LoadingRows />}
      {load.state === "failed" && <LoadFailed what="Google account" problem={load.problem} retry={() => void run()} />}
      {load.state === "ok" && (
        <>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2 text-[13px]">
            <dt className="text-ac-muted">Status</dt>
            <dd>
              <Pill tone={load.identity.linked ? "ok" : "muted"}>
                {load.identity.linked ? "Linked" : load.identity.available ? "Not linked" : "Not available"}
              </Pill>
            </dd>
            {load.identity.linked && load.identity.emailAtLink && (
              <>
                <dt className="text-ac-muted">Account</dt>
                <dd className="min-w-0 font-medium break-all text-ac-fg">{load.identity.emailAtLink}</dd>
              </>
            )}
            {load.identity.linked && load.identity.linkedAt && (
              <>
                <dt className="text-ac-muted">Linked on</dt>
                <dd className="text-ac-fg">{formatDate(load.identity.linkedAt, timeZone)}</dd>
              </>
            )}
          </dl>
          {problem && (
            <Notice tone="error" title={problem.title}>
              {problem.detail}
            </Notice>
          )}
          {!form && !load.identity.linked && !load.identity.available && (
            <p className="text-[13px] leading-5 text-ac-muted">
              Google sign-in is not set up for your company. Your administrator or the operator turns it on.
            </p>
          )}
          {!form && !load.identity.linked && load.identity.available && (
            <Button ref={openRef} type="button" className={cn(primaryClass, "justify-self-start")} onClick={() => open("link")}>
              Link Google account
            </Button>
          )}
          {!form && load.identity.linked && load.identity.hasPassword && (
            <Button ref={openRef} type="button" variant="outline" className={cn(buttonClass, "justify-self-start")} onClick={() => open("unlink")}>
              Unlink
            </Button>
          )}
          {!form && load.identity.linked && !load.identity.hasPassword && (
            <p className="text-[13px] leading-5 text-ac-muted">
              Google is your only way to sign in, so it stays linked. Set a password with “Forgot password” on the
              sign-in page to unlink it.
            </p>
          )}
          {form === "link" &&
            reauthForm("Continue to Google", "Opening Google…", false, "Then choose your work Google account. Its email must be verified.")}
          {form === "unlink" &&
            reauthForm(
              "Unlink Google account",
              "Unlinking…",
              true,
              "You will sign in with your password. Your other sessions will be signed out.",
            )}
        </>
      )}
    </Section>
  );
}
