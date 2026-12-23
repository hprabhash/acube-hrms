"use client";
// Settings · security (15-01-c1; ORG-003): the BR-SEC-001 security settings. Values are
// checked against the approved limits (BR-SEC-001, D6: a company may only be stricter; the
// database enforces the same limits), only changed values are sent, and the save
// carries the ETag so a change made meanwhile is refused. View-only without
// organization.settings.manage. Leaving with unsaved changes asks first.
import { useEffect, useId, useMemo, useState } from "react";
import { CircleAlert, CircleCheck, Lock } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, ErrorState, LoadingRows, buttonClass, cardClass, inputClass, primaryClass } from "@/components/app/kit";
import { fieldMessage, goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { getSettings, updateSettings, type Settings, type SettingsPatch } from "./org-client";
import { AreaLockNote, useAreaLock } from "@/features/policy-settings/area-lock";

type Key = keyof SettingsPatch;
type Spec = { key: Key; label: string; unit: string; min: number; max?: number; hint?: string };
type Group = { title: string; description: string; columns: string; fields: Spec[] };

const GROUPS: Group[] = [
  {
    title: "Passwords",
    description: "Applies when a password is next set",
    columns: "md:grid-cols-1",
    fields: [
      {
        key: "passwordMinLength",
        label: "Minimum length",
        unit: "characters",
        min: 12,
        max: 128,
        hint: "12 to 128. Passwords also need 3 of 4 character classes and can't be the email (fixed).",
      },
    ],
  },
  {
    title: "Sign-in lockout",
    description: "Counts failed attempts per email or employee ID",
    columns: "md:grid-cols-3",
    fields: [
      { key: "lockoutThreshold", label: "Failed attempts", unit: "attempts", min: 1, max: 5 },
      { key: "lockoutWindowMinutes", label: "Within", unit: "minutes", min: 15 },
      { key: "lockoutDurationMinutes", label: "Lock for", unit: "minutes", min: 15 },
    ],
  },
  {
    title: "Two-step verification",
    description: "Required for org admin, HR and payroll (fixed policy)",
    columns: "md:grid-cols-2",
    fields: [
      { key: "otpMaxAttempts", label: "Wrong codes allowed", unit: "codes", min: 1, max: 3 },
      { key: "otpLockMinutes", label: "Code lock for", unit: "minutes", min: 15 },
    ],
  },
  {
    title: "Sessions",
    description: "Applies to new sign-ins and sessions",
    columns: "md:grid-cols-2 xl:grid-cols-4",
    fields: [
      { key: "idleTimeoutPrivilegedMinutes", label: "Idle limit, privileged roles", unit: "minutes", min: 1, max: 30 },
      { key: "idleTimeoutMinutes", label: "Idle limit, other roles", unit: "minutes", min: 1, max: 480 },
      { key: "absoluteSessionHours", label: "Absolute limit", unit: "hours", min: 1, max: 12 },
      { key: "keepSignedInDays", label: "Keep me signed in", unit: "days", min: 0, max: 30, hint: "0 turns it off. Not offered to privileged roles." },
      { key: "trustedDeviceDays", label: "Trusted devices", unit: "days", min: 0, max: 30, hint: "0 turns it off. Not offered to privileged roles." },
    ],
  },
];
const SPECS = GROUPS.flatMap((g) => g.fields);

type Text = Record<Key, string>;
const asText = (s: Settings): Text => Object.fromEntries(SPECS.map((f) => [f.key, String(s[f.key])])) as Text;

function rangeText(f: Spec) {
  return f.max === undefined ? `Enter a whole number of ${f.min} or more.` : `Enter a number from ${f.min} to ${f.max}.`;
}

function check(f: Spec, v: string): string | undefined {
  if (!/^\d+$/.test(v.trim())) return rangeText(f);
  const n = Number(v);
  if (n < f.min || (f.max !== undefined && n > f.max)) return rangeText(f);
  return undefined;
}

type Notice = { tone: "ok" | "error"; title: string; body?: string } | null;

export function SecuritySettingsForm({ api, canManage: holds, timeZone }: { api: ApiClient; canManage: boolean; timeZone: string }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  // Z-52e (KL-121): an org admin's lock shows before a save and makes the form view-only.
  const lock = useAreaLock(api, "organization");
  const canManage = holds && !lock;
  const [saved, setSaved] = useState<{ settings: Settings; etag: string } | null>(null);
  const [text, setText] = useState<Text | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state.kind === "ok" && state.etag) {
      setSaved({ settings: state.data, etag: state.etag });
      setText(asText(state.data));
    }
  }, [state]);

  const changed = useMemo(() => {
    if (!saved || !text) return {} as SettingsPatch;
    const out: Record<string, number> = {};
    for (const f of SPECS) if (text[f.key].trim() !== String(saved.settings[f.key])) out[f.key] = Number(text[f.key]);
    return out as SettingsPatch;
  }, [saved, text]);
  const dirty = Object.keys(changed).length > 0;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (state.kind === "ok" && !state.etag) return <ErrorState message={failMessage({ kind: "error" })} onRetry={reload} />;
  if (state.kind === "loading" || (state.kind === "ok" && !text)) return <LoadingRows rows={4} label="Loading settings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  if (!saved || !text) return null;

  async function save() {
    if (!saved || !text) return;
    const found: Partial<Record<Key, string>> = {};
    for (const f of SPECS) {
      const e = check(f, text[f.key]);
      if (e) found[f.key] = e;
    }
    setErrors(found);
    const count = Object.keys(found).length;
    if (count) {
      setNotice({ tone: "error", title: `${count} ${count === 1 ? "field needs" : "fields need"} attention`, body: "Fix the highlighted fields, then save." });
      return;
    }
    setBusy(true);
    setNotice(null);
    const r = await updateSettings(api, saved.etag, changed);
    setBusy(false);
    if (r.kind === "ok") {
      setSaved({ settings: r.data, etag: r.etag ?? saved.etag });
      setText(asText(r.data));
      setNotice({ tone: "ok", title: "Settings saved", body: "They apply to new sign-ins and sessions." });
      return;
    }
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "stale") {
      setNotice({ tone: "error", title: "Someone else changed these settings", body: "Reload to see them, then make your changes again." });
      return;
    }
    if (r.kind === "invalid") {
      const next: Partial<Record<Key, string>> = {};
      for (const f of SPECS) if (r.fields[f.key]) next[f.key] = fieldMessage(r.fields[f.key], f.label);
      setErrors(next);
      const n = Object.keys(next).length;
      setNotice({ tone: "error", title: n ? `${n} ${n === 1 ? "field needs" : "fields need"} attention` : failMessage(r), body: n ? "Fix the highlighted fields, then save." : undefined });
      return;
    }
    setNotice({ tone: "error", title: failMessage(r) });
  }

  function discard() {
    if (!saved) return;
    setText(asText(saved.settings));
    setErrors({});
    setNotice(null);
  }

  const when = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone })
    .format(new Date(saved.settings.updatedAt))
    .replace(/\bSept\b/, "Sep");

  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (canManage && dirty && !busy) void save();
      }}
    >
      {canManage ? (
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={buttonClass} onClick={discard} disabled={!dirty || busy}>
            Discard
          </button>
          <button type="submit" className={primaryClass} disabled={!dirty || busy}>
            <Busy busy={busy} label="Saving…">
              Save changes
            </Busy>
          </button>
        </div>
      ) : lock ? (
        <AreaLockNote lock={lock} />
      ) : (
        <p className="flex items-start gap-3 rounded-lg bg-ac-primary-soft px-4 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-primary-soft-fg" />
          <span>
            <strong className="block font-semibold">View only</strong>
            You can see these settings but not change them.
          </span>
        </p>
      )}
      {notice &&
        (notice.tone === "ok" ? (
          <p role="status" className="flex items-start gap-3 rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
            <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-success" />
            <span>
              <strong className="block font-semibold">{notice.title}</strong>
              {notice.body}
            </span>
          </p>
        ) : (
          <p role="alert" className="flex items-start gap-3 rounded-lg bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
            <span>
              <strong className="block font-semibold">{notice.title}</strong>
              {notice.body}
            </span>
          </p>
        ))}
      {GROUPS.map((g) => (
        <fieldset key={g.title} className={cn(cardClass, "min-w-0")}>
          <legend className="sr-only">
            {g.title}. {g.description}
          </legend>
          <div aria-hidden="true" className="grid gap-0.5 border-b border-ac-border px-5 py-4">
            <span className="text-[15px] font-semibold text-ac-fg">{g.title}</span>
            <span className="text-[13px] text-ac-muted">{g.description}</span>
          </div>
          <div className={cn("grid gap-5 px-5 py-4", g.columns)}>
            {g.fields.map((f) => (
              <NumberField
                key={f.key}
                spec={f}
                value={text[f.key]}
                error={errors[f.key]}
                readOnly={!canManage}
                onChange={(v) => setText({ ...text, [f.key]: v })}
              />
            ))}
          </div>
        </fieldset>
      ))}
      <p className="text-[12px] text-ac-muted">Last changed {when} · changes are audited as organization.settings_updated</p>
    </form>
  );
}

function NumberField({ spec, value, error, readOnly, onChange }: { spec: Spec; value: string; error?: string; readOnly: boolean; onChange: (v: string) => void }) {
  const id = useId();
  const described = [spec.hint ? `${id}-h` : "", error ? `${id}-e` : "", `${id}-u`].filter(Boolean).join(" ");
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-ac-fg">
        {spec.label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={value}
          readOnly={readOnly}
          aria-invalid={error ? true : undefined}
          aria-describedby={described}
          onChange={(e) => onChange(e.target.value)}
          className={cn(inputClass, "w-24 read-only:bg-ac-hover")}
        />
        <span id={`${id}-u`} className="text-[13px] text-ac-muted">
          {spec.unit}
        </span>
      </div>
      {spec.hint && (
        <p id={`${id}-h`} className="text-[12px] text-ac-muted">
          {spec.hint}
        </p>
      )}
      {error && (
        <p id={`${id}-e`} className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </div>
  );
}
