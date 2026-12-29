"use client";
// Onboarding › Settings (Z-52d; KL-121; IMP-373): what every new joiner gets, as the onboarding policy
// area. It holds the checklist template (group, title, detail, who ticks it, and whether HR verifies it),
// the day-one agenda, the readiness thresholds (at risk, behind, attention, IT due, the calendar's
// weeks) and the status on joining. One save replaces all of it (If-Match); joiners already added
// keep their copy (BR-ONB-001 provisional defaults until the owner confirms them). Read by onboarding
// readers; changed by all-branch holders of onboarding.manage. An org admin's lock shows before a
// save. The API checks again.
import { useState, type FormEvent } from "react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { CircleAlert, Plus, Save, Trash2 } from "lucide-react";
import { Busy, ErrorState, LoadingRows, SelectField, TextField, buttonClass, cardClass, primaryClass, IconTip } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { AreaLockNote, useAreaLock } from "@/features/policy-settings/area-lock";
import { getSettings, saveSettings, type OnboardingSettings } from "./onboarding-client";
import { GROUP_WORDS, OWNER_FOR_HR } from "./onboarding-logic";
import { plainSource } from "@/lib/plain-source";

type TemplateItem = Schemas["OnboardingTemplateItem"];
type AgendaEntry = Schemas["OnboardingAgendaEntry"];
type ThresholdKey = keyof Schemas["OnboardingThresholds"];

export type SettingsDraft = {
  /** A new item's key is "" until the save makes one from its title. */
  template: TemplateItem[];
  agenda: AgendaEntry[];
  thresholds: Record<ThresholdKey, string>;
  joinedStatus: Schemas["OnboardingJoinedStatus"];
};

const THRESHOLDS: { key: ThresholdKey; label: string; hint: string; min: number; max: number }[] = [
  { key: "atRiskDays", label: "At risk within (days to joining)", hint: "1 to 90. With less done than the at-risk share.", min: 1, max: 90 },
  { key: "atRiskPercent", label: "At risk below (% done)", hint: "1 to 100.", min: 1, max: 100 },
  { key: "behindDays", label: "Behind within (days to joining)", hint: "1 to 180, at least the at-risk days.", min: 1, max: 180 },
  { key: "behindPercent", label: "Behind below (% done)", hint: "1 to 100.", min: 1, max: 100 },
  { key: "attentionDays", label: "Needs attention within (days to joining)", hint: "1 to 90. Joiners with their own items still pending.", min: 1, max: 90 },
  { key: "itDueDays", label: "IT items due (days before joining)", hint: "0 to 90. IT items still pending this close need attention.", min: 0, max: 90 },
  { key: "calendarWeeks", label: "Joining calendar (weeks shown)", hint: "1 to 26.", min: 1, max: 26 },
];
const GROUPS = Object.entries(GROUP_WORDS).map(([value, label]) => ({ value, label }));
const OWNERS = Object.entries(OWNER_FOR_HR).map(([value, label]) => ({ value, label }));
const STATUS = [
  { value: "probation", label: "On probation" },
  { value: "active", label: "Active (confirmed)" },
];
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** A distinct key (^[a-z][a-z0-9_]{0,39}$) made from an item's title. */
export function itemKey(title: string, taken: readonly string[]): string {
  let base = title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!base) base = "item";
  else if (!/^[a-z]/.test(base)) base = `item_${base}`;
  base = base.slice(0, 40).replace(/_+$/, "");
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const k = base.slice(0, 40 - suffix.length).replace(/_+$/, "") + suffix;
    if (!taken.includes(k)) return k;
  }
}

/** Field errors by key ("behindDays", "template.1.title", "agenda.0.time"), as the API's rules. */
export function onboardingSettingsErrors(d: SettingsDraft): Record<string, string> {
  const e: Record<string, string> = {};
  for (const t of THRESHOLDS) {
    const v = d.thresholds[t.key].trim();
    const n = Number(v);
    const ok = /^\d+$/.test(v) && n >= t.min && n <= t.max && (t.key !== "behindDays" || n >= Number(d.thresholds.atRiskDays));
    if (!ok) e[t.key] = t.key === "behindDays" ? "Enter a whole number from 1 to 180, at least the at-risk days." : `Enter a whole number from ${t.min} to ${t.max}.`;
  }
  if (d.template.length === 0) e.template = "Keep at least one checklist item.";
  if (d.template.length > 100) e.template = "Keep at most 100 checklist items.";
  d.template.forEach((t, i) => {
    const title = t.title.trim();
    if (!title || title.length > 120) e[`template.${i}.title`] = "Give the item a title (up to 120 characters).";
    if (t.detail.trim().length > 300) e[`template.${i}.detail`] = "Keep the detail to 300 characters.";
  });
  if (d.agenda.length > 12) e.agenda = "Keep at most 12 agenda entries.";
  d.agenda.forEach((a, i) => {
    if (!TIME.test(a.time.trim())) e[`agenda.${i}.time`] = "Enter a 24-hour time, like 09:30.";
    const title = a.title.trim();
    if (!title || title.length > 80) e[`agenda.${i}.title`] = "Say what happens (up to 80 characters).";
    if (a.detail.trim().length > 160) e[`agenda.${i}.detail`] = "Keep the detail to 160 characters.";
  });
  return e;
}

const fromSettings = (s: OnboardingSettings): SettingsDraft => ({
  template: s.template.map((t) => ({ ...t })),
  agenda: s.agenda.map((a) => ({ ...a })),
  thresholds: Object.fromEntries(THRESHOLDS.map((t) => [t.key, String(s.thresholds[t.key])])) as Record<ThresholdKey, string>,
  joinedStatus: s.joinedStatus,
});

function toBody(d: SettingsDraft): Schemas["OnboardingSettingsInput"] {
  const taken = d.template.map((t) => t.key).filter(Boolean);
  const template = d.template.map((t) => {
    const key = t.key || itemKey(t.title, taken);
    if (!t.key) taken.push(key);
    return { key, group: t.group, title: t.title.trim(), detail: t.detail.trim(), owner: t.owner, needsVerification: t.needsVerification };
  });
  return {
    template,
    agenda: d.agenda.map((a) => ({ time: a.time.trim(), title: a.title.trim(), detail: a.detail.trim() })),
    thresholds: Object.fromEntries(THRESHOLDS.map((t) => [t.key, Number(d.thresholds[t.key].trim())])) as Schemas["OnboardingThresholds"],
    joinedStatus: d.joinedStatus,
  };
}

export function OnboardingSettingsView({ api, manages }: { api: ApiClient; manages: boolean }) {
  const [state, reload] = useLoad(() => getSettings(api), [api]);
  const lock = useAreaLock(api, "onboarding");
  let body;
  if (state.kind === "loading") body = <LoadingRows rows={4} label="Loading the onboarding settings" />;
  else if (state.kind !== "ok") body = <ErrorState message={failMessage(state)} onRetry={reload} />;
  else {
    const s = state.data;
    body = (
      <>
        <p role="note" className="rounded-[10px] bg-ac-info-soft px-3.5 py-3 text-[13px] text-ac-fg-2">
          <b className="font-semibold text-ac-fg">Source: </b>
          <span>{plainSource(s.source)}</span>
          {s.isDefault && <span>{". These are provisional defaults until your company confirms them."}</span>}
        </p>
        <AreaLockNote lock={lock} />
        {manages && !lock ? (
          <SettingsForm
            key={s.version}
            api={api}
            settings={s}
            etag={state.etag ?? s.version}
            onSaved={() => {
              // The outcome is a toast (D-68).
              toasts.success({
                title: "Onboarding settings saved",
                description: "Onboarding settings saved. They apply to joiners added from now on; joiners already added keep their copy.",
              });
              reload();
            }}
            onStale={reload}
          />
        ) : (
          <ReadOnly settings={s} locked={!!lock} />
        )}
      </>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {body}
    </div>
  );
}

function Card({ id, title, intro, children, action }: { id: string; title: string; intro: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section aria-labelledby={`${id}-h`} className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2 id={`${id}-h`} className="text-[15px] font-semibold text-ac-fg">
            {title}
          </h2>
          <p className="text-[12px] text-ac-muted">{intro}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

const INTRO = {
  rules: "What a joiner becomes on joining, and when the pipeline flags them.",
  list: "Every new joiner gets a copy of these items. The joiner's items may be ticked by HR for them; IT's only by IT.",
  agenda: "Shown to the joiner on their welcome page and in the preview. Up to 12 entries.",
};

function SettingsForm({ api, settings, etag, onSaved, onStale }: { api: ApiClient; settings: OnboardingSettings; etag: string; onSaved: () => void; onStale: () => void }) {
  const [d, setD] = useState<SettingsDraft>(() => fromSettings(settings));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const setItem = (i: number, p: Partial<TemplateItem>) => setD({ ...d, template: d.template.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const setEntry = (i: number, p: Partial<AgendaEntry>) => setD({ ...d, agenda: d.agenda.map((a, j) => (j === i ? { ...a, ...p } : a)) });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setProblem(null);
    const found = onboardingSettingsErrors(d);
    setErrors(found);
    if (Object.keys(found).length > 0) return setProblem("Check the highlighted values.");
    setBusy(true);
    const r = await saveSettings(api, toBody(d), etag);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved();
    if (r.kind === "invalid") {
      const where = Object.keys(r.fields).map((k) => k.replace(/^\//, "").split("/")[0]);
      return setProblem(
        where.includes("thresholds")
          ? "The thresholds were refused: the at-risk days must be no more than the behind days."
          : where.includes("template")
            ? "The checklist was refused: each item needs a title and a distinct key."
            : failMessage(r),
      );
    }
    setProblem(r.kind === "conflict" && r.code === "setting_locked" ? "An org admin has locked these settings." : failMessage(r));
    if (r.kind === "stale" || r.kind === "conflict") onStale();
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-5">
      <Card id="rules" title="Status and readiness" intro={INTRO.rules}>
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Status on joining"
            options={STATUS}
            value={d.joinedStatus}
            disabled={busy}
            onChange={(e) => setD({ ...d, joinedStatus: e.target.value as SettingsDraft["joinedStatus"] })}
          />
          {THRESHOLDS.map((t) => (
            <TextField
              key={t.key}
              label={t.label}
              hint={t.hint}
              inputMode="numeric"
              value={d.thresholds[t.key]}
              disabled={busy}
              error={errors[t.key]}
              onChange={(e) => setD({ ...d, thresholds: { ...d.thresholds, [t.key]: e.target.value } })}
            />
          ))}
        </div>
      </Card>
      <Card
        id="list"
        title="Checklist template"
        intro={INTRO.list}
        action={
          d.template.length < 100 && (
            <button
              type="button"
              className={cn(buttonClass, "h-8")}
              disabled={busy}
              onClick={() => setD({ ...d, template: [...d.template, { key: "", group: "documents", title: "", detail: "", owner: "joiner", needsVerification: false }] })}
            >
              <Plus aria-hidden="true" className="size-4" />
              Add an item
            </button>
          )
        }
      >
        {errors.template && <p className="text-[12px] text-ac-error">{errors.template}</p>}
        <ol className="grid gap-3">
          {d.template.map((t, i) => (
            <li key={t.key || `new-${i}`}>
              <fieldset className="grid gap-3 rounded-lg border border-ac-border p-3 sm:grid-cols-2">
                <legend className="px-1 text-[12px] font-semibold text-ac-muted">Item {i + 1}</legend>
                <TextField label="Title" value={t.title} disabled={busy} error={errors[`template.${i}.title`]} onChange={(e) => setItem(i, { title: e.target.value })} />
                <TextField label="Detail" value={t.detail} disabled={busy} error={errors[`template.${i}.detail`]} onChange={(e) => setItem(i, { detail: e.target.value })} />
                <SelectField label="Group" options={GROUPS} value={t.group} disabled={busy} onChange={(e) => setItem(i, { group: e.target.value as TemplateItem["group"] })} />
                <SelectField label="Who ticks it" options={OWNERS} value={t.owner} disabled={busy} onChange={(e) => setItem(i, { owner: e.target.value as TemplateItem["owner"] })} />
                <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
                  <label className="flex items-center gap-2 text-[13px] text-ac-fg">
                    <input type="checkbox" className="size-4 accent-ac-primary" checked={t.needsVerification} disabled={busy} onChange={(e) => setItem(i, { needsVerification: e.target.checked })} />
                    HR verifies it
                  </label>
                  <button
                    type="button"
                    className={cn(buttonClass, "h-8")}
                    aria-label={`Remove ${t.title.trim() || `item ${i + 1}`}`}
                    disabled={busy}
                    onClick={() => setD({ ...d, template: d.template.filter((_, j) => j !== i) })}
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                    Remove
                  </button>
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
      </Card>
      <Card
        id="agenda"
        title="Day-one agenda"
        intro={INTRO.agenda}
        action={
          d.agenda.length < 12 && (
            <button type="button" className={cn(buttonClass, "h-8")} disabled={busy} onClick={() => setD({ ...d, agenda: [...d.agenda, { time: "", title: "", detail: "" }] })}>
              <Plus aria-hidden="true" className="size-4" />
              Add an entry
            </button>
          )
        }
      >
        {d.agenda.length === 0 && <p className="text-[13px] text-ac-muted">No agenda yet.</p>}
        <ol className="grid gap-3">
          {d.agenda.map((a, i) => (
            <li key={i}>
              <fieldset className="grid gap-3 rounded-lg border border-ac-border p-3 sm:grid-cols-[120px_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start">
                <legend className="px-1 text-[12px] font-semibold text-ac-muted">Entry {i + 1}</legend>
                <TextField label="Time" placeholder="09:30" inputMode="numeric" value={a.time} disabled={busy} error={errors[`agenda.${i}.time`]} onChange={(e) => setEntry(i, { time: e.target.value })} />
                <TextField label="What" value={a.title} disabled={busy} error={errors[`agenda.${i}.title`]} onChange={(e) => setEntry(i, { title: e.target.value })} />
                <TextField label="Where or detail" value={a.detail} disabled={busy} error={errors[`agenda.${i}.detail`]} onChange={(e) => setEntry(i, { detail: e.target.value })} />
                <IconTip tip={`Remove entry ${i + 1}`}>
                  <button
                    type="button"
                    className={cn(buttonClass, "h-8 sm:mt-6")}
                    aria-label={`Remove entry ${i + 1}`}
                    disabled={busy}
                    onClick={() => setD({ ...d, agenda: d.agenda.filter((_, j) => j !== i) })}
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                  </button>
                </IconTip>
              </fieldset>
            </li>
          ))}
        </ol>
      </Card>
      {problem && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
          {problem}
        </p>
      )}
      <div className="flex justify-end">
        <button type="submit" className={primaryClass} disabled={busy}>
          <Busy busy={busy} label="Saving…" icon={Save}>
            Save onboarding settings
          </Busy>
        </button>
      </div>
    </form>
  );
}

function ReadOnly({ settings: s, locked }: { settings: OnboardingSettings; locked: boolean }) {
  return (
    <>
      <Card id="rules" title="Status and readiness" intro={INTRO.rules}>
        <dl className="grid text-[13px]">
          {[["Status on joining", STATUS.find((x) => x.value === s.joinedStatus)?.label ?? s.joinedStatus] as const, ...THRESHOLDS.map((t) => [t.label, String(s.thresholds[t.key])] as const)].map(([k, v]) => (
            <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-t border-ac-border py-2 first:border-t-0">
              <dt className="text-ac-muted">{k}</dt>
              <dd className="font-medium text-ac-fg tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card id="list" title="Checklist template" intro={INTRO.list}>
        <ol className="grid divide-y divide-ac-border text-[13px]">
          {s.template.map((t) => (
            <li key={t.key} className="grid gap-0.5 py-2">
              <span className="font-medium break-words text-ac-fg">{t.title}</span>
              <span className="text-[12px] text-ac-muted">
                {[GROUP_WORDS[t.group], `ticked by ${OWNER_FOR_HR[t.owner]}`, t.needsVerification ? "HR verifies" : null].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ol>
      </Card>
      <Card id="agenda" title="Day-one agenda" intro={INTRO.agenda}>
        {s.agenda.length === 0 ? (
          <p className="text-[13px] text-ac-muted">No agenda yet.</p>
        ) : (
          <ol className="grid divide-y divide-ac-border text-[13px]">
            {s.agenda.map((a, i) => (
              <li key={i} className="grid grid-cols-[56px_minmax(0,1fr)] gap-3 py-2">
                <span className="font-mono text-ac-muted">{a.time}</span>
                <span className="grid">
                  <span className="font-medium break-words text-ac-fg">{a.title}</span>
                  {a.detail && <span className="text-[12px] break-words text-ac-muted">{a.detail}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Card>
      {!locked && <p className="text-[12px] text-ac-muted">Only onboarding managers with access to every branch can change them.</p>}
    </>
  );
}
