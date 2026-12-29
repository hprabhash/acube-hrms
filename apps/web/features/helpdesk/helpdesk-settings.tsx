"use client";
// Help desk settings (BR-HELP-001; IMP-117 point 5, IMP-118): the SLA target per priority, the
// reopen window and the due-soon threshold. The design draws no settings page; this is a project
// addition so a company can change the provisional defaults, shown with their source until it
// does. Settings managers save them with the version as If-Match; the queues' handlers read them.
// They apply to every ticket, past ones included, when it is read (the API's rule).
import { useId, useRef, useState, type FormEvent } from "react";
import type { ApiClient } from "@acube/api-client";
import { useFirstErrorFocus } from "@/components/app/first-error-focus";
import { cardClass, ErrorState, inputClass, LoadingRows, PageHeader, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Problem } from "@/features/announcements/announcement-parts";
import { toasts } from "@/components/app/toast";
import { getHelpdeskSettings, saveHelpdeskSettings, type HelpdeskSettings } from "./helpdesk-client";
import { targetWords } from "./helpdesk-logic";
import { AreaLockNote, useAreaLock } from "@/features/policy-settings/area-lock";
import { Busy } from "@/components/app/busy";
import { plainSource } from "@/lib/plain-source";

type Key = "urgent" | "high" | "normal" | "low" | "reopenDays" | "dueSoonPercent";
type Values = Record<Key, string>;

const FIELDS: { key: Key; label: string; unit: string; min: number; max: number; message: string }[] = [
  { key: "urgent", label: "Urgent", unit: "hours", min: 1, max: 720, message: "Enter whole hours from 1 to 720." },
  { key: "high", label: "High", unit: "hours", min: 1, max: 720, message: "Enter whole hours from 1 to 720." },
  { key: "normal", label: "Normal", unit: "hours", min: 1, max: 720, message: "Enter whole hours from 1 to 720." },
  { key: "low", label: "Low", unit: "hours", min: 1, max: 720, message: "Enter whole hours from 1 to 720." },
  { key: "reopenDays", label: "Reopen window", unit: "days after resolving", min: 1, max: 90, message: "Enter whole days from 1 to 90." },
  { key: "dueSoonPercent", label: "Due soon at", unit: "% of the target used", min: 1, max: 100, message: "Enter a whole percentage from 1 to 100." },
];
const POINTER: Record<string, Key> = { "targets/urgent": "urgent", "targets/high": "high", "targets/normal": "normal", "targets/low": "low", reopenDays: "reopenDays", dueSoonPercent: "dueSoonPercent" };

const valuesOf = (s: HelpdeskSettings): Values => ({
  urgent: String(s.targets.urgent),
  high: String(s.targets.high),
  normal: String(s.targets.normal),
  low: String(s.targets.low),
  reopenDays: String(s.reopenDays),
  dueSoonPercent: String(s.dueSoonPercent),
});

export function settingsErrors(v: Values): Partial<Record<Key, string>> {
  const e: Partial<Record<Key, string>> = {};
  for (const f of FIELDS) {
    const raw = v[f.key].trim();
    const n = Number(raw);
    if (!/^\d+$/.test(raw) || n < f.min || n > f.max) e[f.key] = f.message;
  }
  return e;
}

function refusal(f: Fail): string {
  if (f.kind === "stale") return "Someone else changed these settings. Refresh the page and try again.";
  if (f.kind === "forbidden") return "Only a settings manager with access to every branch can change these settings.";
  return failMessage(f);
}

export function HelpdeskSettingsView({ api, manages }: { api: ApiClient; manages: boolean }) {
  const [state, reload] = useLoad(() => getHelpdeskSettings(api), [api]);
  // Z-52e (KL-121): an org admin's lock shows before a save and makes the settings read-only.
  const lock = useAreaLock(api, "helpdesk");
  const [saved, setSaved] = useState<{ of: unknown; data: HelpdeskSettings } | null>(null);
  const s = saved && saved.of === state ? saved.data : state.kind === "ok" ? state.data : null;

  let body;
  if (!s) {
    body =
      state.kind === "loading" ? <LoadingRows rows={3} label="Loading the settings" /> : <ErrorState message={`The settings could not be loaded. ${failMessage(state as Fail)}`} onRetry={reload} />;
  } else {
    body = (
      <>
        <p role="note" className="rounded-[10px] bg-ac-info-soft px-3.5 py-3 text-[13px] text-ac-fg-2">
          <b className="font-semibold text-ac-fg">Source: </b>
          <span>{plainSource(s.source)}</span>
          {s.isDefault && <span>{". These are provisional defaults until your company confirms them."}</span>}
        </p>
        <AreaLockNote lock={lock} />
        {manages && !lock ? (
          <SettingsForm api={api} settings={s} onSaved={(d) => setSaved({ of: state, data: d })} />
        ) : (
          <ReadOnly settings={s} locked={!!lock} />
        )}
      </>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader title="Help desk settings" description="How long each priority may take, how long a resolved ticket can be reopened, and when a ticket counts as close to its SLA. They apply to every ticket when it is read." />
      {body}
    </div>
  );
}

function ReadOnly({ settings: s, locked }: { settings: HelpdeskSettings; locked: boolean }) {
  const id = useId();
  const rows: [string, string][] = [
    ["Urgent", targetWords(s.targets.urgent)],
    ["High", targetWords(s.targets.high)],
    ["Normal", targetWords(s.targets.normal)],
    ["Low", targetWords(s.targets.low)],
    ["Reopen window", `${s.reopenDays} ${s.reopenDays === 1 ? "day" : "days"} after resolving`],
    ["Due soon at", `${s.dueSoonPercent}% of the target used`],
  ];
  return (
    <section aria-labelledby={id} className={cn(cardClass, "grid gap-2 px-5 py-4 shadow-xs")}>
      <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
        SLA targets
      </h2>
      <dl className="grid text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[140px_minmax(0,1fr)] gap-3 border-t border-ac-border py-2 first:border-t-0">
            <dt className="text-ac-muted">{k}</dt>
            <dd className="text-ac-fg">{v}</dd>
          </div>
        ))}
      </dl>
      {!locked && <p className="text-[12px] text-ac-muted">Only settings managers can change them.</p>}
    </section>
  );
}

function SettingsForm({ api, settings, onSaved }: { api: ApiClient; settings: HelpdeskSettings; onSaved: (d: HelpdeskSettings) => void }) {
  const [v, setV] = useState<Values>(() => valuesOf(settings));
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<Partial<Record<Key, string>>>({});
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
    const n = (k: Key) => Number(v[k].trim());
    const r = await saveHelpdeskSettings(api, settings.version, {
      targets: { urgent: n("urgent"), high: n("high"), normal: n("normal"), low: n("low") },
      reopenDays: n("reopenDays"),
      dueSoonPercent: n("dueSoonPercent"),
    });
    setBusy(false);
    if (r.kind === "ok") {
      // The outcome is a toast (D-68); a refusal stays inline beside the form.
      toasts.success({ title: "Help desk settings saved", description: "They apply to every ticket from now on." });
      return onSaved(r.data);
    }
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const placed: Partial<Record<Key, string>> = {};
      for (const p of Object.keys(r.fields)) {
        const k = POINTER[p];
        if (k) placed[k] = FIELDS.find((f) => f.key === k)!.message;
      }
      if (Object.keys(placed).length) {
        setServer(placed);
        return focusFirstError();
      }
    }
    setProblem(refusal(r));
  }

  const input = (f: (typeof FIELDS)[number]) => {
    const id = `${base}-${f.key}`;
    return (
      <div key={f.key} className="grid content-start gap-1.5">
        <label htmlFor={id} className="text-[13px] font-semibold text-ac-fg">
          {f.label}
        </label>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={f.min}
          max={f.max}
          step={1}
          value={v[f.key]}
          onChange={(e) => {
            setV((x) => ({ ...x, [f.key]: e.target.value }));
            setServer({});
          }}
          aria-invalid={shown[f.key] ? true : undefined}
          aria-describedby={[`${id}-h`, shown[f.key] ? `${id}-e` : ""].filter(Boolean).join(" ")}
          className={cn(inputClass, "h-[38px] bg-ac-surface-2 tabular-nums")}
        />
        <p id={`${id}-h`} className="text-[12px] text-ac-muted">
          {f.unit}
        </p>
        {shown[f.key] && (
          <p id={`${id}-e`} role="alert" className="text-[12px] text-ac-error">
            {shown[f.key]}
          </p>
        )}
      </div>
    );
  };

  return (
    <form ref={formRef} noValidate onSubmit={submit} className="grid gap-5">
      {problem && <Problem>{problem}</Problem>}
      <section aria-labelledby={`${base}-t`} className={cn(cardClass, "grid gap-4 px-5 py-4 shadow-xs")}>
        <div>
          <h2 id={`${base}-t`} className="text-[15px] font-semibold text-ac-fg">
            SLA targets
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ac-muted">Calendar hours from raising a ticket to resolving it, by priority. Waiting on the requester is not paused.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{FIELDS.slice(0, 4).map(input)}</div>
      </section>
      <section aria-labelledby={`${base}-r`} className={cn(cardClass, "grid gap-4 px-5 py-4 shadow-xs")}>
        <h2 id={`${base}-r`} className="text-[15px] font-semibold text-ac-fg">
          Reopening and due soon
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{FIELDS.slice(4).map(input)}</div>
      </section>
      <div className="flex justify-end">
        <button type="submit" className={primaryClass} disabled={busy}>
          <Busy busy={busy} label="Saving…">
            Save settings
          </Busy>
        </button>
      </div>
    </form>
  );
}
