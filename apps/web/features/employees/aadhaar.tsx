"use client";
// The Aadhaar last 4 digits (IMP-171 on the IMP-170 API; owner decision 2026-12-16 F6 and F7,
// BR-DATA-002). Shown as XXXX XXXX 1234 on the employee's profile (HR with employee records access)
// and on My profile › Bank & IDs. Before the digits are recorded the purpose notice is shown and
// consent is given: by the employee on their own profile, or recorded by HR. Only the last 4 digits
// are ever typed or sent; a full number is refused, never shortened. HR › Employees › Aadhaar notice
// holds the notice, a versioned setting an org admin can lock. Nothing here is a compliance claim.
import { useId, useMemo, useState } from "react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { CircleAlert, Lock } from "lucide-react";
import { Busy, ErrorState, FormDialog, LoadingRows, TextField, buttonClass, cardClass, inputClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listPolicySettings } from "@/features/policy-settings/policy-settings-client";
import { dayLabel, lockLine } from "@/features/policy-settings/policy-settings-logic";
import { formatDate } from "@/features/security/format";
import {
  getAadhaar,
  getAadhaarSettings,
  last4Error,
  noticeError,
  removeAadhaar,
  saveAadhaarSettings,
  setAadhaar,
  type AadhaarScope,
  type EmployeeAadhaar,
} from "./aadhaar-client";

const linkButton =
  "h-[22px] rounded-[4px] bg-ac-surface-2 px-2 text-[11px] font-semibold text-ac-link hover:bg-ac-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ac-focus";

function consentLine(a: EmployeeAadhaar, scope: AadhaarScope, timeZone: string): string {
  const c = a.consent;
  if (!c) return "";
  const when = formatDate(c.at, timeZone);
  const who =
    c.by === "employee"
      ? scope.kind === "me"
        ? "You gave consent"
        : "The employee gave consent"
      : `Consent recorded by HR${c.recordedBy ? ` (${c.recordedBy})` : ""}`;
  return `${who} on ${when}, to notice version ${c.noticeVersion}.`;
}

/** The Aadhaar card on a profile: the masked digits, the consent, and the actions the caller may take. */
export function AadhaarCard({ api, scope, timeZone }: { api: ApiClient; scope: AadhaarScope; timeZone: string }) {
  const key = scope.kind === "me" ? "me" : scope.employeeId;
  const [state, reload] = useLoad(() => getAadhaar(api, scope), [api, key]);
  const [dialog, setDialog] = useState<"set" | "remove" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const a = state.kind === "ok" ? state.data : null;
  return (
    <section aria-labelledby={`aadhaar-h-${key}`} className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ac-border px-5 py-4">
        <div>
          <h3 id={`aadhaar-h-${key}`} className="text-[15px] font-semibold text-ac-fg">
            Aadhaar
          </h3>
          <p className="text-[13px] text-ac-muted">Only the last 4 digits are kept, with consent. The full number is never stored.</p>
        </div>
        {a?.canChange && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              onClick={() => {
                setMessage(null);
                setDialog("set");
              }}
            >
              {a.status === "none" ? "Add last 4 digits" : "Change"}
            </button>
            {a.status === "on_file" && (
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setMessage(null);
                  setDialog("remove");
                }}
              >
                Remove
              </button>
            )}
          </div>
        )}
      </div>
      {message && (
        <p role="status" className="mx-5 mt-4 rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {state.kind === "loading" ? (
        <div className="p-5">
          <LoadingRows rows={1} label="Loading the Aadhaar digits" />
        </div>
      ) : !a ? (
        <div className="p-5">
          <ErrorState message={state.kind === "ok" ? "" : state.kind === "not_found" ? "No employee record is linked to this account." : failMessage(state)} onRetry={reload} />
        </div>
      ) : (
        <dl className="px-5 py-3">
          <dt className="text-[12px] text-ac-muted">Aadhaar number</dt>
          <dd className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] font-medium text-ac-fg">
            {a.status === "none" ? (
              <>
                <span>Not on file</span>
                <span className="basis-full text-[12px] font-normal text-ac-muted">
                  {scope.kind === "me" ? "Giving it is voluntary. Read the notice before you add it." : "Giving it is voluntary for the employee."}
                </span>
              </>
            ) : (
              <>
                <span className="font-mono" aria-label={`Aadhaar ending ${a.masked?.slice(-4) ?? ""}`}>
                  {a.masked}
                </span>
                <span className="basis-full text-[12px] font-normal text-ac-muted">{consentLine(a, scope, timeZone)}</span>
              </>
            )}
          </dd>
        </dl>
      )}
      {dialog === "set" && a && (
        <AadhaarDialog
          api={api}
          scope={scope}
          current={a}
          onClose={() => setDialog(null)}
          onNoticeChanged={reload}
          onDone={() => {
            setDialog(null);
            setMessage("Aadhaar last 4 digits saved with the consent.");
            reload();
          }}
        />
      )}
      {dialog === "remove" && (
        <RemoveDialog
          api={api}
          scope={scope}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            setMessage("Aadhaar digits and consent removed.");
            reload();
          }}
        />
      )}
    </section>
  );
}

function AadhaarDialog({
  api,
  scope,
  current,
  onClose,
  onDone,
  onNoticeChanged,
}: {
  api: ApiClient;
  scope: AadhaarScope;
  current: EmployeeAadhaar;
  onClose: () => void;
  onDone: () => void;
  onNoticeChanged: () => void;
}) {
  const [digits, setDigits] = useState("");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<{ digits?: string; consent?: string }>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const notice = current.notice;
  async function submit() {
    const e = {
      digits: last4Error(digits),
      consent: consent ? undefined : scope.kind === "me" ? "Tick to give your consent." : "Tick to record the employee's consent.",
    };
    setErrors(e);
    setProblem(null);
    if (e.digits || e.consent) return;
    setBusy(true);
    const r = await setAadhaar(api, scope, digits.trim(), notice.version);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone();
    if (r.kind === "invalid" && r.fields.last4) return setErrors({ digits: "Enter only the last 4 digits of the Aadhaar number." });
    if (r.kind === "conflict" && r.code === "notice_changed") {
      onNoticeChanged();
      return setProblem("The notice has changed. Close this, read the new notice and try again.");
    }
    setProblem(r.kind === "not_found" ? "This employee can't be found, or is outside your branches." : failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={current.status === "none" ? "Add Aadhaar last 4 digits" : "Change Aadhaar last 4 digits"}
      description={scope.kind === "me" ? "Read the notice, then give your consent." : `For ${scope.name}. Show the employee this notice and record their consent.`}
      submitLabel="Save with consent"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <div className="grid gap-1.5">
        <p id={`${id}-n`} className="text-[13px] font-semibold text-ac-fg">
          Notice (version {notice.version})
        </p>
        <div role="region" tabIndex={0} aria-labelledby={`${id}-n`} className="max-h-56 overflow-y-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ac-focus rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] whitespace-pre-line text-ac-fg">
          {notice.text}
        </div>
      </div>
      <TextField
        label="Last 4 digits"
        value={digits}
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        maxLength={20}
        onChange={(e) => setDigits(e.target.value)}
        error={errors.digits}
        hint="Only the last 4 digits. Never type the full number."
        className="sm:max-w-[200px]"
      />
      <label className="flex items-start gap-2 text-[14px] text-ac-fg">
        <input
          type="checkbox"
          className="mt-1"
          checked={consent}
          aria-invalid={errors.consent ? true : undefined}
          aria-describedby={errors.consent ? `${id}-c` : undefined}
          onChange={(e) => setConsent(e.target.checked)}
        />
        <span>
          {scope.kind === "me"
            ? "I have read the notice and consent to the company keeping these digits."
            : "The employee has read this notice and consents to the company keeping these digits."}
          {errors.consent && (
            <span id={`${id}-c`} className="block text-[12px] text-ac-error">
              {errors.consent}
            </span>
          )}
        </span>
      </label>
    </FormDialog>
  );
}

function RemoveDialog({ api, scope, onClose, onDone }: { api: ApiClient; scope: AadhaarScope; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function submit() {
    setBusy(true);
    setProblem(null);
    const r = await removeAadhaar(api, scope);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" || r.kind === "not_found") return onDone();
    setProblem(failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Remove Aadhaar digits"
      description={scope.kind === "me" ? "This withdraws your consent and removes the last 4 digits." : `This removes ${scope.name}'s last 4 digits and their consent.`}
      submitLabel="Remove"
      tone="danger"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <p className="text-[13px] text-ac-muted">{scope.kind === "me" ? "An Aadhaar card on file is deleted with them. You can add the digits again later, with your consent." : "An Aadhaar card on file is deleted with them. They can be added again later, with the employee's consent."}</p>
    </FormDialog>
  );
}

/** HR › Employees › Aadhaar notice: the purpose notice, its version and source, and the lock. */
export function AadhaarNoticeForm({ api, canManage }: { api: ApiClient; canManage: boolean }) {
  const [state, reload] = useLoad(() => getAadhaarSettings(api), [api]);
  const [area] = useLoad(() => listPolicySettings(api), [api]);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  if (state.kind === "loading") return <LoadingRows rows={3} label="Loading the Aadhaar notice" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const s = state.data;
  const etag = state.etag ?? s.version;
  const setting = area.kind === "ok" ? area.data.data.find((x) => x.area === "aadhaar") : undefined;
  const locked = !!setting?.lock;
  const editable = canManage && !locked;
  const text = draft ?? s.noticeText;

  async function save() {
    setMessage(null);
    setProblem(null);
    const e = noticeError(text);
    setError(e);
    if (e) return;
    setBusy(true);
    const r = await saveAadhaarSettings(api, text.trim(), etag);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      setDraft(null);
      setMessage(`Notice saved as version ${r.data.noticeVersion}. New consents follow it; consents already given keep their version.`);
      return reload();
    }
    if (r.kind === "invalid" && r.fields.noticeText) return setError("Write the notice in 40 to 4000 characters.");
    setProblem(r.kind === "conflict" && r.code === "setting_locked" ? "An org admin has locked the notice." : failMessage(r));
    if (r.kind === "stale" || r.kind === "conflict") {
      setDraft(null);
      reload();
    }
  }

  return (
    <section aria-labelledby="aadhaar-notice-h" className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="grid gap-1">
        <h2 id="aadhaar-notice-h" className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-ac-fg">
          Aadhaar notice
          <span className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">Provisional</span>
        </h2>
        <p className="text-[12px] text-ac-muted">Source: {s.source}.</p>
        <p className="text-[12px] text-ac-muted">
          Shown before anyone records the last 4 digits, and consented to by version. Version {s.noticeVersion} is in force
          {s.effectiveFrom ? ` from ${dayLabel(s.effectiveFrom)}` : " from the start"}. Your legal adviser should confirm the wording.
        </p>
      </div>
      {locked && setting?.lock && (
        <p role="note" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {lockLine(setting.lock)}. An org admin unlocks it in Admin › Policy settings.
        </p>
      )}
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {problem && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}
      <form
        noValidate
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && editable) void save();
        }}
      >
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-t`} className="text-[13px] text-ac-fg">
            Notice text
          </label>
          <textarea
            id={`${id}-t`}
            value={text}
            maxLength={4000}
            readOnly={!editable}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={[`${id}-h`, error ? `${id}-e` : ""].filter(Boolean).join(" ")}
            className={cn(inputClass, "h-auto min-h-48 resize-y py-2")}
          />
          <p id={`${id}-h`} className="text-[12px] text-ac-muted">
            Say why the company asks, whether giving it is voluntary, what is kept, for how long and who sees it.
          </p>
          {error && (
            <p id={`${id}-e`} className="text-[12px] text-ac-error">
              {error}
            </p>
          )}
        </div>
        {editable && (
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…">
                Save notice
              </Busy>
            </button>
            {draft !== null && (
              <button type="button" className={buttonClass} disabled={busy} onClick={() => setDraft(null)}>
                Undo changes
              </button>
            )}
          </div>
        )}
      </form>
    </section>
  );
}

export function AadhaarNoticeScreen({ csrfToken, canManage }: { csrfToken: string; canManage: boolean }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <AadhaarNoticeForm api={api} canManage={canManage} />;
}
