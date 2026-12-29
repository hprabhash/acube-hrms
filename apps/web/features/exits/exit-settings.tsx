"use client";
// Exit settings (BR-EXT-001; IMP-124 point 6, IMP-126 point 3): the notice owed by tier and the
// separation types a notice shortfall is recovered on. The design draws no settings page; this is
// a project addition, in the help desk settings' pattern, so a company can change the provisional
// defaults, shown with their source until it does. Exit managers with every branch save them with
// the version as If-Match; exits already submitted keep their notice (the API's rule).
import { useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, Save } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { useFirstErrorFocus } from "@/components/app/first-error-focus";
import {
  buttonClass,
  cardClass,
  ErrorState,
  inputClass,
  LoadingRows,
  PageHeader,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Problem } from "@/features/announcements/announcement-parts";
import {
  getExitSettings,
  saveExitSettings,
  type ExitSettings,
  type SeparationType,
} from "./exits-client";
import {
  letterText,
  settingsErrors,
  TYPE_WORDS,
  TYPES,
  type SettingsDraft,
} from "./exits-logic";
import { AreaLockNote, useAreaLock } from "@/features/policy-settings/area-lock";
import { Busy } from "@/components/app/busy";
import { plainSource } from "@/lib/plain-source";

const LETTER_HINT =
  "Placeholders: {name}, {code}, {designation}, {company}, {joined} and {lwd}. Separate paragraphs with a blank line. The letterhead, date, title and signature are added around the wording.";
const LETTERS = [
  { key: "relieving", label: "Relieving letter", saved: "relievingLetter", builtIn: "defaultRelievingLetter" },
  { key: "service", label: "Service certificate", saved: "serviceCertificate", builtIn: "defaultServiceCertificate" },
] as const;

const DESCRIPTION =
  "The notice an employee owes when they resign, by tier, and the separation types a notice shortfall is recovered on. Exits already submitted keep their notice.";

function refusal(f: Fail): string {
  if (f.kind === "stale")
    return "Someone else changed these settings. Refresh the page and try again.";
  if (f.kind === "forbidden")
    return "Only an exit manager with access to every branch can change these settings.";
  return failMessage(f);
}

export function ExitSettingsView({
  api,
  manages,
}: {
  api: ApiClient;
  manages: boolean;
}) {
  const [state, reload] = useLoad(() => getExitSettings(api), [api]);
  // Z-52e (KL-121): an org admin's lock shows before a save and makes the settings read-only.
  const lock = useAreaLock(api, "exits");
  const [saved, setSaved] = useState<{
    of: unknown;
    data: ExitSettings;
  } | null>(null);
  const s =
    saved && saved.of === state
      ? saved.data
      : state.kind === "ok"
        ? state.data
        : null;

  let body;
  if (!s) {
    body =
      state.kind === "loading" ? (
        <LoadingRows rows={3} label="Loading the settings" />
      ) : (
        <ErrorState
          message={`The settings could not be loaded. ${failMessage(state as Fail)}`}
          onRetry={reload}
        />
      );
  } else {
    body = (
      <>
        <p
          role="note"
          className="rounded-[10px] bg-ac-info-soft px-3.5 py-3 text-[13px] text-ac-fg-2"
        >
          <b className="font-semibold text-ac-fg">Source: </b>
          <span>{plainSource(s.source)}</span>
          {s.isDefault && (
            <span>
              {
                ". These are provisional defaults until your company confirms them."
              }
            </span>
          )}
        </p>
        <AreaLockNote lock={lock} />
        {manages && !lock ? (
          <SettingsForm
            api={api}
            settings={s}
            onSaved={(d) => setSaved({ of: state, data: d })}
          />
        ) : (
          <ReadOnly settings={s} locked={!!lock} />
        )}
      </>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* The back link sits in the header card's actions, as on Onboarding settings (UX-E-310). */}
      <PageHeader
        title="Exit settings"
        description={DESCRIPTION}
        actions={
          <Link href="/hr/exits" className={buttonClass}>
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back to exits
          </Link>
        }
      />
      {body}
    </div>
  );
}

function ReadOnly({ settings: s, locked }: { settings: ExitSettings; locked: boolean }) {
  const id = useId();
  const rows: [string, string][] = [
    ["On probation", `${s.noticeDaysProbation} days`],
    ["Confirmed", `${s.noticeDaysConfirmed} days`],
    [
      "Shortfall recovered on",
      s.noticeRecoveryTypes.map((t) => TYPE_WORDS[t]).join(", ") || "No type",
    ],
    ["Former-employee access", `${s.formerAccessMonths} months after the last working day`],
  ];
  return (
    <section
      aria-labelledby={id}
      className={cn(cardClass, "grid gap-2 px-5 py-4 shadow-xs")}
    >
      <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
        Notice
      </h2>
      <dl className="grid text-[13px]">
        {rows.map(([k, v]) => (
          <div
            key={k}
            className="grid grid-cols-[180px_minmax(0,1fr)] gap-3 border-t border-ac-border py-2 first:border-t-0"
          >
            <dt className="text-ac-muted">{k}</dt>
            <dd className="text-ac-fg">{v}</dd>
          </div>
        ))}
      </dl>
      {LETTERS.map((l) => (
        <div key={l.key} className="grid gap-1 border-t border-ac-border pt-2 text-[13px]">
          <h3 className="font-semibold text-ac-fg">{l.label}</h3>
          <p className="whitespace-pre-wrap text-ac-fg-2">{s[l.saved] ?? s[l.builtIn]}</p>
        </div>
      ))}
      {!locked && (
        <p className="text-[12px] text-ac-muted">
          Only exit managers with access to every branch can change them.
        </p>
      )}
    </section>
  );
}

function SettingsForm({
  api,
  settings,
  onSaved,
}: {
  api: ApiClient;
  settings: ExitSettings;
  onSaved: (d: ExitSettings) => void;
}) {
  const [v, setV] = useState<SettingsDraft>({
    probation: String(settings.noticeDaysProbation),
    confirmed: String(settings.noticeDaysConfirmed),
    relieving: settings.relievingLetter ?? settings.defaultRelievingLetter,
    service: settings.serviceCertificate ?? settings.defaultServiceCertificate,
    months: String(settings.formerAccessMonths),
  });
  const [types, setTypes] = useState<SeparationType[]>(
    [...settings.noticeRecoveryTypes],
  );
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<
    Partial<Record<keyof SettingsDraft, string>>
  >({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFirstErrorFocus(formRef);
  const base = useId();
  const errors = settingsErrors(v);
  const shown = { ...(tried ? errors : {}), ...server };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setTried(true);
    setServer({});
    setProblem(null);
    if (Object.keys(errors).length) return focusFirstError();
    setBusy(true);
    // Z-27e: a letter is sent only when changed; the built-in wording is sent as "".
    const letters: { relievingLetter?: string; serviceCertificate?: string } = {};
    for (const l of LETTERS) {
      const typed = letterText(v[l.key] ?? "");
      if (typed !== (settings[l.saved] ?? settings[l.builtIn]))
        letters[l.saved] = typed === settings[l.builtIn] ? "" : typed;
    }
    // Z-27f: the months of former-employee access, sent only when changed.
    const months = Number((v.months ?? "").trim());
    const r = await saveExitSettings(api, settings.version, {
      noticeDaysProbation: Number(v.probation.trim()),
      noticeDaysConfirmed: Number(v.confirmed.trim()),
      noticeRecoveryTypes: TYPES.filter((t) => types.includes(t)),
      ...letters,
      ...(months !== settings.formerAccessMonths ? { formerAccessMonths: months } : {}),
    });
    setBusy(false);
    if (r.kind === "ok") {
      // The outcome is a toast (D-68); a refusal stays inline beside the form.
      toasts.success({
        title: "Exit settings saved",
        description: "They apply to resignations from now on.",
      });
      return onSaved(r.data);
    }
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const placed: Partial<Record<keyof SettingsDraft, string>> = {};
      if (r.fields.noticeDaysProbation)
        placed.probation = "Enter whole days from 0 to 365.";
      if (r.fields.noticeDaysConfirmed)
        placed.confirmed = "Enter whole days from 0 to 365.";
      if (r.fields.relievingLetter)
        placed.relieving = "Check the wording: only the listed placeholders, up to 4,000 characters.";
      if (r.fields.serviceCertificate)
        placed.service = "Check the wording: only the listed placeholders, up to 4,000 characters.";
      if (r.fields.formerAccessMonths) placed.months = "Enter whole months from 1 to 24.";
      if (Object.keys(placed).length) {
        setServer(placed);
        return focusFirstError();
      }
    }
    setProblem(refusal(r));
  }

  const letter = (l: (typeof LETTERS)[number]) => {
    const id = `${base}-${l.key}`;
    const err = shown[l.key];
    return (
      <div key={l.key} className="grid content-start gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={id} className="text-[13px] font-semibold text-ac-fg">
            {l.label}
          </label>
          <button
            type="button"
            className="text-[12px] font-medium text-ac-link underline-offset-2 hover:underline"
            onClick={() => {
              setV((x) => ({ ...x, [l.key]: settings[l.builtIn] }));
              setServer({});
            }}
          >
            Use the built-in {l.label.toLowerCase()}
          </button>
        </div>
        <textarea
          id={id}
          rows={8}
          maxLength={4000}
          value={v[l.key] ?? ""}
          onChange={(e) => {
            setV((x) => ({ ...x, [l.key]: e.target.value }));
            setServer({});
          }}
          aria-invalid={err ? true : undefined}
          aria-describedby={[`${base}-lh`, err ? `${id}-e` : ""].filter(Boolean).join(" ")}
          className={cn(inputClass, "h-auto min-h-40 resize-y bg-ac-surface-2 py-2 leading-relaxed")}
        />
        {err && (
          <p id={`${id}-e`} role="alert" className="text-[12px] text-ac-error">
            {err}
          </p>
        )}
      </div>
    );
  };

  const input = (k: "probation" | "confirmed", label: string) => {
    const id = `${base}-${k}`;
    return (
      <div className="grid content-start gap-1.5">
        <label htmlFor={id} className="text-[13px] font-semibold text-ac-fg">
          {label}
        </label>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          max={365}
          step={1}
          value={v[k]}
          onChange={(e) => {
            setV((x) => ({ ...x, [k]: e.target.value }));
            setServer({});
          }}
          aria-invalid={shown[k] ? true : undefined}
          aria-describedby={[`${id}-h`, shown[k] ? `${id}-e` : ""]
            .filter(Boolean)
            .join(" ")}
          className={cn(inputClass, "h-[38px] bg-ac-surface-2 tabular-nums")}
        />
        <p id={`${id}-h`} className="text-[12px] text-ac-muted">
          days of notice
        </p>
        {shown[k] && (
          <p id={`${id}-e`} role="alert" className="text-[12px] text-ac-error">
            {shown[k]}
          </p>
        )}
      </div>
    );
  };

  return (
    <form ref={formRef} noValidate onSubmit={submit} className="grid gap-5">
      <section
        aria-labelledby={`${base}-n`}
        className={cn(cardClass, "grid gap-4 px-5 py-4 shadow-xs")}
      >
        <div>
          <h2 id={`${base}-n`} className="text-[15px] font-semibold text-ac-fg">
            Notice owed on resigning
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ac-muted">
            Calendar days from the day the resignation is submitted, by the
            employee&apos;s tier.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {input("probation", "On probation")}
          {input("confirmed", "Confirmed")}
        </div>
      </section>
      <section
        aria-labelledby={`${base}-r`}
        className={cn(cardClass, "grid gap-3 px-5 py-4 shadow-xs")}
      >
        <h2 id={`${base}-r`} className="text-[15px] font-semibold text-ac-fg">
          Notice shortfall
        </h2>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[12.5px] text-ac-muted">
            Recover a notice shortfall on
          </legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {TYPES.map((t) => (
              <label
                key={t}
                className="flex items-center gap-2 text-[13px] text-ac-fg"
              >
                <input
                  type="checkbox"
                  value={t}
                  checked={types.includes(t)}
                  onChange={(e) =>
                    setTypes((xs) =>
                      e.target.checked ? [...xs, t] : xs.filter((y) => y !== t),
                    )
                  }
                  className="size-4 accent-ac-primary"
                />
                {TYPE_WORDS[t]}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-[12px] text-ac-muted">
          Recovered from the final settlement only with the employee&apos;s
          consent; otherwise shown as owed.
        </p>
      </section>
      <section
        aria-labelledby={`${base}-l`}
        className={cn(cardClass, "grid gap-4 px-5 py-4 shadow-xs")}
      >
        <div>
          <h2 id={`${base}-l`} className="text-[15px] font-semibold text-ac-fg">
            Letters
          </h2>
          <p id={`${base}-lh`} className="mt-0.5 text-[12.5px] text-ac-muted">
            {LETTER_HINT}
          </p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">{LETTERS.map(letter)}</div>
      </section>
      <section
        aria-labelledby={`${base}-f`}
        className={cn(cardClass, "grid gap-3 px-5 py-4 shadow-xs")}
      >
        <div>
          <h2 id={`${base}-f`} className="text-[15px] font-semibold text-ac-fg">
            After the last working day
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ac-muted">
            HR may give a leaver read-only access to their payslips, tax declaration, letters and settlement statement. It closes by itself.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="grid content-start gap-1.5">
            <label htmlFor={`${base}-months`} className="text-[13px] font-semibold text-ac-fg">
              Former-employee access
            </label>
            <input
              id={`${base}-months`}
              type="number"
              inputMode="numeric"
              min={1}
              max={24}
              step={1}
              value={v.months ?? ""}
              onChange={(e) => {
                setV((x) => ({ ...x, months: e.target.value }));
                setServer({});
              }}
              aria-invalid={shown.months ? true : undefined}
              aria-describedby={[`${base}-months-h`, shown.months ? `${base}-months-e` : ""].filter(Boolean).join(" ")}
              className={cn(inputClass, "h-[38px] bg-ac-surface-2 tabular-nums")}
            />
            <p id={`${base}-months-h`} className="text-[12px] text-ac-muted">
              months after the last working day (12 by default)
            </p>
            {shown.months && (
              <p id={`${base}-months-e`} role="alert" className="text-[12px] text-ac-error">
                {shown.months}
              </p>
            )}
          </div>
        </div>
      </section>
      {problem && <Problem>{problem}</Problem>}
      <div className="flex justify-end">
        <button type="submit" className={primaryClass} disabled={busy}>
          <Busy busy={busy} label="Saving…" icon={Save}>
            Save settings
          </Busy>
        </button>
      </div>
    </form>
  );
}
