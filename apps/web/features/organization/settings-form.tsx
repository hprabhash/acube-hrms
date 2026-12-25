"use client";
// Settings · security (15-01-c1; ORG-003): the BR-SEC-001 security settings. Values are
// checked against the approved limits (BR-SEC-001, D6: a company may only be stricter; the
// database enforces the same limits), only changed values are sent, and the save
// carries the ETag so a change made meanwhile is refused. View-only without
// organization.settings.manage. Leaving with unsaved changes asks first.
// UX-B-036 (Settings.dc.html L1168-1214): one section card with its count and "Undo changes", rows
// with the label on the left and the control on the right, an "Edited · undo" marker on each changed
// field, and the save bar at the bottom while something is unsaved. What is checked and what is sent
// are as before. UX-B-035: given `header`, the form draws the page header with the two stats it has
// read (how many settings, and when they last changed) and, for a reader of the audit log, the
// design's "Audit log" action (L2172).
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, CircleAlert, FileText, History, Lock, RotateCcw, Shield, SlidersVertical, type LucideIcon } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, ErrorState, LoadingRows, PageHeader, buttonClass, primaryClass } from "@/components/app/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { fieldMessage, goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { getSettings, updateSettings, type Settings, type SettingsPatch } from "./org-client";
import { AreaLockNote, useAreaLock } from "@/features/policy-settings/area-lock";

type Key = keyof SettingsPatch;
type Spec = { key: Key; label: string; unit: string; min: number; max?: number; hint?: string };
type Group = { title: string; description: string; fields: Spec[] };

const GROUPS: Group[] = [
  {
    title: "Passwords",
    description: "Applies when a password is next set",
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
    fields: [
      { key: "lockoutThreshold", label: "Failed attempts", unit: "attempts", min: 1, max: 5 },
      { key: "lockoutWindowMinutes", label: "Within", unit: "minutes", min: 15 },
      { key: "lockoutDurationMinutes", label: "Lock for", unit: "minutes", min: 15 },
    ],
  },
  {
    title: "Two-step verification",
    description: "Required for org admin, HR and payroll (fixed policy)",
    fields: [
      { key: "otpMaxAttempts", label: "Wrong codes allowed", unit: "codes", min: 1, max: 3 },
      { key: "otpLockMinutes", label: "Code lock for", unit: "minutes", min: 15 },
    ],
  },
  {
    title: "Sessions",
    description: "Applies to new sign-ins and sessions",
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

// Only refusals stay beside the form; a save is a toast (D-68).
type Notice = { tone: "error"; title: string; body?: string } | null;

export function SecuritySettingsForm({
  api,
  canManage: holds,
  timeZone,
  header,
  wrap,
}: {
  api: ApiClient;
  canManage: boolean;
  timeZone: string;
  /** The page header to draw above the form, with the stats (UX-B-035). Left out, the page draws its own. */
  header?: { title: string; description: string; /** The reader may open the audit log. */ auditLog?: boolean };
  /** Puts the form in the page's frame, under the header: the Settings section library. */
  wrap?: (content: ReactNode) => ReactNode;
}) {
  const titleId = useId();
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  // Z-52e (KL-121): an org admin's lock shows before a save and makes the form view-only.
  const lock = useAreaLock(api, "organization");
  const canManage = holds && !lock;
  const [saved, setSaved] = useState<{ settings: Settings; etag: string } | null>(null);
  const [text, setText] = useState<Text | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);

  // Each load that arrives seeds the saved values and the draft; compared while rendering, not in
  // an effect.
  const [seeded, setSeeded] = useState<typeof state | null>(null);
  if (seeded !== state) {
    setSeeded(state);
    if (state.kind === "ok" && state.etag) {
      setSaved({ settings: state.data, etag: state.etag });
      setText(asText(state.data));
    }
  }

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

  const changedAt = saved ? new Date(saved.settings.updatedAt) : null;
  const clock = (opts: Intl.DateTimeFormatOptions) => (changedAt ? new Intl.DateTimeFormat("en-IN", { ...opts, timeZone }).format(changedAt).replace(/\bSept\b/, "Sep") : null);
  const frame = (content: ReactNode) => (
    <>
      {header && (
        <PageHeader
          title={header.title}
          description={header.description}
          actions={
            header.auditLog ? (
              <Link href="/audit" className={buttonClass}>
                <FileText aria-hidden="true" className="size-4" />
                Audit log
              </Link>
            ) : undefined
          }
          stats={
            <ul aria-label="Settings at a glance" className="grid grid-cols-2 border-t border-ac-border max-sm:grid-cols-1">
              <Stat icon={SlidersVertical} tone="bg-ac-primary-soft text-ac-primary" label="Settings" value={String(SPECS.length)} sub={`In ${GROUPS.length} groups`} />
              <Stat
                icon={History}
                tone="bg-ac-surface-2 text-ac-fg-2"
                label="Last change"
                value={clock({ day: "numeric", month: "short", year: "numeric" })}
                sub={changedAt && `Security, ${clock({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`}
              />
            </ul>
          }
        />
      )}
      {wrap ? wrap(content) : content}
    </>
  );

  if (state.kind === "ok" && !state.etag) return frame(<ErrorState message={failMessage({ kind: "error" })} onRetry={reload} />);
  if (state.kind === "loading" || (state.kind === "ok" && !text)) return frame(<LoadingRows rows={4} label="Loading settings" />);
  if (state.kind !== "ok") return frame(<ErrorState message={failMessage(state)} onRetry={reload} />);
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
      toasts.success({ title: "Settings saved", description: "They apply to new sign-ins and sessions." });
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
  const edited = Object.keys(changed).length;
  const bad = Object.keys(errors).length > 0;

  return frame(
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (canManage && dirty && !busy) void save();
      }}
    >
      {canManage ? null : lock ? (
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
      {/* The section card (.st-card): its header, then the groups. */}
      <section aria-labelledby={titleId} className="min-w-0 overflow-hidden rounded-2xl border border-ac-border bg-ac-card shadow-(--ac-shadow)">
        <header className="flex flex-wrap items-center gap-3 border-b border-ac-border px-5 py-4">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-[11px] bg-ac-primary-soft text-ac-primary">
            <Shield className="size-[18px]" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-[16px] leading-[22px] font-semibold text-ac-fg">
              Security
            </h2>
            <p className="mt-px text-[12.5px] text-ac-muted">Passwords, sign-in lockout, two-step verification and sessions.</p>
          </div>
          <span className="text-[12px] whitespace-nowrap text-ac-muted num">
            {SPECS.length} settings{edited > 0 && ` · ${edited} edited`}
          </span>
          {canManage && (
            <button type="button" className={cn(buttonClass, "h-[30px] rounded-lg px-2.5 text-[12.5px] font-semibold")} onClick={discard} disabled={!dirty || busy}>
              <RotateCcw aria-hidden="true" className="size-3.5" />
              Undo changes
            </button>
          )}
        </header>
        <div className="grid gap-[18px] px-5 pt-4 pb-[22px]">
          {notice && (
            <p role="alert" className="flex items-start gap-3 rounded-lg bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              <span>
                <strong className="block font-semibold">{notice.title}</strong>
                {notice.body}
              </span>
            </p>
          )}
          {GROUPS.map((g) => (
            <fieldset key={g.title} className="min-w-0">
              <legend className="pb-2 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                {g.title}
                <span className="font-normal tracking-normal normal-case"> · {g.description}</span>
              </legend>
              <div className="overflow-hidden rounded-xl border border-ac-border">
                {g.fields.map((f) => (
                  <NumberField
                    key={f.key}
                    spec={f}
                    value={text[f.key]}
                    error={errors[f.key]}
                    readOnly={!canManage}
                    edited={canManage && f.key in changed}
                    onChange={(v) => setText({ ...text, [f.key]: v })}
                    onUndo={() => setText({ ...text, [f.key]: String(saved.settings[f.key]) })}
                  />
                ))}
              </div>
            </fieldset>
          ))}
          <p className="text-[12px] text-ac-muted">Last changed {when} · changes are audited as organization.settings_updated</p>
        </div>
      </section>
      {/* The save bar (.st-save): there only while something is unsaved, at the bottom of the screen. */}
      {canManage && dirty && (
        <div
          role="region"
          aria-label="Unsaved changes"
          className="sticky bottom-6 z-10 mx-auto flex w-fit max-w-full items-center gap-2.5 rounded-[14px] border border-ac-glass-border bg-ac-glass py-2 pr-2 pl-3.5 shadow-(--ac-toast-shadow) backdrop-blur-[18px] motion-menu animate-in fade-in-0 slide-in-from-bottom-2"
        >
          <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", bad ? "bg-ac-error" : "bg-ac-warning")} />
          <span className="mr-2 flex min-w-0 flex-col leading-tight">
            <strong className="text-[13px] font-semibold text-ac-fg">{bad ? "Fix the highlighted values" : `${edited} unsaved ${edited === 1 ? "change" : "changes"}`}</strong>
            <small className="text-[11.5px] whitespace-nowrap text-ac-muted">Security</small>
          </span>
          <button type="button" className={cn(buttonClass, "rounded-lg")} onClick={discard} disabled={busy}>
            Discard
          </button>
          <button type="submit" className={cn(primaryClass, "rounded-lg")} disabled={busy}>
            <Busy icon={Check} iconClassName="size-3.5" busy={busy} label="Saving…">
              Save changes
            </Busy>
          </button>
        </div>
      )}
    </form>,
  );
}

/** A header stat tile (.st-stat): a toned icon, the label, the value and a line under it. A value
 * still loading keeps its place. */
function Stat({ icon: Icon, tone, label, value, sub }: { icon: LucideIcon; tone: string; label: string; value: string | null; sub: string | null }) {
  return (
    <li className="flex items-start gap-3 border-ac-border px-5 py-3.5 not-first:border-l max-sm:not-first:border-t max-sm:not-first:border-l-0">
      <span aria-hidden="true" className={cn("grid size-[34px] shrink-0 place-items-center rounded-[10px]", tone)}>
        <Icon className="size-[17px]" strokeWidth={1.9} />
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] text-ac-muted">{label}</span>
        {value === null ? <Skeleton className="my-1 h-4 w-24 rounded" /> : <span className="block text-[17px] leading-[1.3] font-bold text-ac-fg num">{value}</span>}
        {sub === null ? <Skeleton className="h-3 w-16 rounded" /> : <span className="block text-[11.5px] text-ac-muted">{sub}</span>}
      </span>
    </li>
  );
}

/** A setting's row (.st-row): the label, its "Edited · undo" marker and hint on the left; the
 * control with its unit on the right. */
function NumberField({
  spec,
  value,
  error,
  readOnly,
  edited,
  onChange,
  onUndo,
}: {
  spec: Spec;
  value: string;
  error?: string;
  readOnly: boolean;
  edited: boolean;
  onChange: (v: string) => void;
  onUndo: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const described = [spec.hint ? `${id}-h` : "", error ? `${id}-e` : "", `${id}-u`].filter(Boolean).join(" ");
  return (
    <div
      data-row=""
      data-edited={edited || undefined}
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_minmax(220px,auto)] items-center gap-x-6 gap-y-2 border-t border-ac-border px-4 py-[13px] transition-colors duration-(--duration-fast) first:border-t-0 max-[760px]:grid-cols-1",
        edited && "bg-ac-warning-soft/55",
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <label id={`${id}-l`} htmlFor={id} className="text-[13px] font-semibold text-ac-fg">
            {spec.label}
          </label>
          {edited && (
            // Named as the design names it; the field it belongs to is its description.
            <button
              type="button"
              aria-describedby={`${id}-l`}
              title="Undo this change"
              className="inline-flex h-5 items-center gap-[5px] rounded-full bg-ac-warning-soft px-[7px] text-[11px] font-semibold text-ac-warning outline-none ac-hit focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
              onClick={() => {
                onUndo();
                // The marker goes with the change, so focus moves to the field it belonged to.
                input.current?.focus();
              }}
            >
              <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
              Edited · undo
            </button>
          )}
        </div>
        {spec.hint && (
          <p id={`${id}-h`} className="mt-0.5 text-[12px] text-ac-muted">
            {spec.hint}
          </p>
        )}
      </div>
      <div className="flex min-w-0 flex-col items-end max-[760px]:items-start">
        <div className="flex h-[34px] w-[220px] max-w-full items-center overflow-hidden rounded-lg border border-ac-input bg-ac-card transition-[border-color,box-shadow] duration-(--duration-fast) focus-within:border-ac-ring focus-within:ring-[3px] focus-within:ring-ac-ring/20 has-[input[aria-invalid=true]]:border-ac-error has-[input:read-only]:bg-ac-hover">
          <input
            ref={input}
            id={id}
            inputMode="numeric"
            autoComplete="off"
            value={value}
            readOnly={readOnly}
            aria-invalid={error ? true : undefined}
            aria-describedby={described}
            onChange={(e) => onChange(e.target.value)}
            className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-right text-[13px] text-ac-fg outline-none num"
          />
          <span id={`${id}-u`} className="grid h-full shrink-0 place-items-center border-l border-ac-border bg-ac-surface-2 px-2.5 text-[12px] text-ac-muted">
            {spec.unit}
          </span>
        </div>
        {error && (
          <p id={`${id}-e`} className="mt-1.5 text-[12px] text-ac-error">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
