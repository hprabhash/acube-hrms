"use client";
// Payroll › Settings › Statutory rules (Z-20; owner decision D-10, 2026-12-20; BR-PAY-001, BR-TAX-001,
// BR-GRT-001; PayrollSettings.dc.html, the "Statutory component" tabs: a card per component with its
// state, its values and an edit action). Every statutory value the payroll uses, with its date, source
// and reliability tag. The defaults are the researched values the owner approved; the payroll settings
// holder adds a version from a date after the last closed month, so closed runs keep their rules; a
// payroll adviser (payroll.statutory.confirm) confirms and locks each version, after which only an
// adviser changes it. The File formats tab lists the statutory files the product writes; the adviser
// confirms each for the company (KL-153). Nothing here claims compliance. The API checks every step again.
import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { Info, Lock } from "lucide-react";
import {
  ErrorState,
  FormDialog,
  LoadingRows,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts, type ToastContent } from "@/components/app/toast";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  addStatutoryRuleVersion,
  confirmStatutoryFormat,
  confirmStatutoryRule,
  listStatutoryRules,
  ruleRefusal,
  type StatutoryFormat,
} from "./statutory-rules-client";
import { FormatFacts } from "./statutory-outputs";
import {
  CLASS_WORDS,
  MONTH_WORDS,
  SPECS,
  dayText,
  familyKind,
  familyState,
  familyTitle,
  isLocked,
  ruleBody,
  ruleRows,
  stateRows,
  statusLine,
  tagWords,
  validateRule,
  versionInForce,
  type Field,
  type Kind,
  type RuleSource,
  type RuleVersion,
} from "./statutory-rules-spec";
import { plainSource } from "@/lib/plain-source";

type Family = { family: string; locked: boolean; versions: RuleVersion[] };

type Tab = Kind | "formats";

const TABS: [Tab, string][] = [
  ["pf", "EPF"],
  ["esi", "ESI"],
  ["pt", "Professional tax"],
  ["lwf", "Labour welfare fund"],
  ["gratuity", "Gratuity"],
  ["bonus", "Bonus"],
  ["tax", "Income tax"],
  ["no_pan", "Tax without a PAN"],
  // UX-D-038 (D-80 (10)): the filing tracker's and compliance calendar's due dates.
  ["filing_due", "Due dates"],
  ["formats", "File formats"],
];

const TAG_OPTIONS = (["P", "S", "K", "C"] as const).map((t) => ({ value: t, label: tagWords(t) }));

const refusal = (r: Fail) => (r.kind === "conflict" || r.kind === "forbidden" ? ruleRefusal(r.code) : "") || failMessage(r);

/** The day after a date, as "YYYY-MM-DD". */
function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// ---- The rule editor: one input per value of the family's fields ----

type Obj = Record<string, unknown>;

function setAt(obj: Obj, path: (string | number)[], value: unknown): Obj {
  const [head, ...rest] = path;
  const copy: Obj | unknown[] = Array.isArray(obj) ? [...obj] : { ...obj };
  const target = copy as Record<string | number, unknown>;
  if (rest.length === 0) {
    if (value === undefined) delete target[head!];
    else target[head!] = value;
  } else target[head!] = setAt((target[head!] ?? {}) as Obj, rest, value);
  return copy as Obj;
}

const suffix = (kind: "rupees" | "percent") => (kind === "rupees" ? " (₹)" : " (%)");

function RuleFields({
  fields,
  value,
  path,
  errors,
  onChange,
  disabled,
}: {
  fields: Field[];
  value: Obj;
  path: string[];
  errors: Record<string, string>;
  onChange: (path: (string | number)[], v: unknown) => void;
  disabled: boolean;
}) {
  return (
    <>
      {fields.map((f) => {
        const here = [...path, f.key];
        const key = here.join(".");
        const v = value[f.key];
        switch (f.kind) {
          case "rupees":
          case "percent":
            return (
              <TextField
                key={key}
                label={`${f.label}${suffix(f.kind)}`}
                hint={f.hint}
                inputMode="decimal"
                value={String(v ?? "")}
                error={errors[key]}
                disabled={disabled}
                onChange={(e) => {
                  const t = e.target.value.trim();
                  onChange(here, t === "" && f.optional ? undefined : t);
                }}
              />
            );
          case "pattern":
            return (
              <TextField
                key={key}
                label={f.label}
                hint={f.hint}
                spellCheck={false}
                value={String(v ?? "")}
                error={errors[key]}
                disabled={disabled}
                onChange={(e) => onChange(here, e.target.value.trim())}
              />
            );
          case "int":
            return (
              <TextField
                key={key}
                label={f.label}
                hint={f.hint}
                inputMode="numeric"
                value={String(v ?? "")}
                error={errors[key]}
                disabled={disabled}
                onChange={(e) => {
                  const t = e.target.value.trim();
                  onChange(here, t === "" && f.optional ? undefined : /^\d{1,4}$/.test(t) ? Number(t) : t);
                }}
              />
            );
          case "bool":
            return (
              <label key={key} className="flex items-start gap-2 text-[13px] text-ac-fg">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-ac-primary"
                  checked={!!v}
                  disabled={disabled}
                  onChange={(e) => onChange(here, e.target.checked)}
                />
                <span>{f.label}</span>
              </label>
            );
          case "choice":
            return (
              <SelectField
                key={key}
                label={f.label}
                value={String(v ?? "")}
                error={errors[key]}
                disabled={disabled}
                options={f.options.map(([value, label]) => ({ value, label }))}
                onChange={(e) => onChange(here, e.target.value)}
              />
            );
          case "months":
          case "classes": {
            const chosen = (v ?? []) as (number | string)[];
            const options: [number | string, string][] =
              f.kind === "months" ? MONTH_WORDS.map((m, i) => [i + 1, m]) : Object.entries(CLASS_WORDS);
            return (
              <fieldset key={key} className="grid gap-2" aria-describedby={errors[key] ? `${key}-e` : undefined}>
                <legend className="mb-1 text-[13px] text-ac-fg">{f.label}</legend>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
                  {options.map(([o, label]) => (
                    <label key={String(o)} className="flex items-center gap-2 text-[13px] text-ac-fg">
                      <input
                        type="checkbox"
                        className="size-4 accent-ac-primary"
                        checked={chosen.includes(o)}
                        disabled={disabled}
                        onChange={(e) => {
                          const next = e.target.checked ? [...chosen, o] : chosen.filter((c) => c !== o);
                          onChange(here, f.kind === "months" ? (next as number[]).sort((a, b) => a - b) : next);
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </div>
                {errors[key] && (
                  <p id={`${key}-e`} className="text-[12px] text-ac-error">
                    {errors[key]}
                  </p>
                )}
              </fieldset>
            );
          }
          case "bands":
            return <BandsField key={key} field={f} value={v as Obj[] | undefined} path={here} errors={errors} onChange={onChange} disabled={disabled} />;
          case "monthDays":
            return (
              <fieldset key={key} className="grid gap-2">
                <legend className="mb-1 text-[13px] text-ac-fg">{f.label}</legend>
                {f.hint && <p className="text-[12px] text-ac-muted">{f.hint}</p>}
                <div className="grid gap-3 sm:grid-cols-2">
                  {f.labels.map((label, i) => (
                    <TextField
                      key={label}
                      label={`${label} (MM-DD)`}
                      inputMode="numeric"
                      value={String(((v ?? []) as string[])[i] ?? "")}
                      error={errors[`${key}.${i}`]}
                      disabled={disabled}
                      onChange={(e) => {
                        const next = [...((v ?? []) as string[])];
                        next[i] = e.target.value.trim();
                        onChange(here, next);
                      }}
                    />
                  ))}
                </div>
              </fieldset>
            );
          case "stateDays":
            return <StateDaysField key={key} field={f} value={v} path={here} errors={errors} onChange={onChange} disabled={disabled} />;
          case "group":
            return (
              <fieldset key={key} className="grid gap-3 rounded-lg border border-ac-border px-4 py-3">
                <legend className="px-1 text-[13px] font-semibold text-ac-fg">{f.label}</legend>
                <RuleFields fields={f.fields} value={(v ?? {}) as Obj} path={here} errors={errors} onChange={onChange} disabled={disabled} />
              </fieldset>
            );
        }
      })}
    </>
  );
}

/** UX-D-038: days per state code (LWF, professional tax), as rows the person adds and removes. */
function StateDaysField({
  field: f,
  value,
  path,
  errors,
  onChange,
  disabled,
}: {
  field: Extract<Field, { kind: "stateDays" }>;
  value: unknown;
  path: string[];
  errors: Record<string, string>;
  onChange: (path: (string | number)[], v: unknown) => void;
  disabled: boolean;
}) {
  const key = path.join(".");
  const rows = stateRows(value).map(([code, days]) => ({ code, days }));
  const set = (next: { code: string; days: unknown }[]) => onChange(path, next);
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-[13px] text-ac-fg">{f.label}</legend>
      {rows.length === 0 && <p className="text-[12px] text-ac-muted">{f.none}</p>}
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-2">
          <TextField
            label={`State code ${i + 1}`}
            value={r.code}
            spellCheck={false}
            error={errors[`${key}.${i}.code`]}
            disabled={disabled}
            onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, code: e.target.value.trim().toUpperCase() } : x)))}
          />
          <TextField
            label={`Days ${i + 1}`}
            inputMode="numeric"
            value={String(r.days ?? "")}
            error={errors[`${key}.${i}.days`]}
            disabled={disabled}
            onChange={(e) => {
              const t = e.target.value.trim();
              set(rows.map((x, j) => (j === i ? { ...x, days: /^\d{1,3}$/.test(t) ? Number(t) : t } : x)));
            }}
          />
          <button
            type="button"
            className={cn(buttonClass, "mt-6")}
            disabled={disabled}
            onClick={() => set(rows.filter((_, j) => j !== i))}
          >
            Remove<span className="sr-only"> state {i + 1}</span>
          </button>
        </div>
      ))}
      <button type="button" className={cn(buttonClass, "w-fit")} disabled={disabled} onClick={() => set([...rows, { code: "", days: "" }])}>
        Add a state
      </button>
    </fieldset>
  );
}

function BandsField({
  field: f,
  value,
  path,
  errors,
  onChange,
  disabled,
}: {
  field: Extract<Field, { kind: "bands" }>;
  value: Obj[] | undefined;
  path: string[];
  errors: Record<string, string>;
  onChange: (path: (string | number)[], v: unknown) => void;
  disabled: boolean;
}) {
  const rows = value ?? [];
  const key = path.join(".");
  const amountKey = f.amount === "percent" ? "percent" : "tax";
  const amountLabel = f.amount === "percent" ? "Rate (%)" : "Tax (₹)";
  const set = (next: Obj[]) => onChange(path, next.length === 0 && f.optional ? undefined : next);
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-[13px] text-ac-fg">{f.label}</legend>
      {rows.length === 0 && <p className="text-[12px] text-ac-muted">{f.optional ? "None: the general bands apply." : "No bands yet."}</p>}
      {rows.map((b, i) => (
        <div key={i} className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] items-end gap-2">
          {(
            [
              ["above", `${f.label} ${i + 1}: above (₹)`],
              [amountKey, `${f.label} ${i + 1}: ${amountLabel.toLowerCase()}`],
              ...(f.february ? [["february", `${f.label} ${i + 1}: February tax (₹), if different`]] : []),
            ] as [string, string][]
          ).map(([k, label]) => (
            <TextField
              key={k}
              label={label}
              inputMode="decimal"
              value={String(b[k] ?? "")}
              error={errors[`${key}.${i}.${k}`]}
              disabled={disabled}
              onChange={(e) => {
                const t = e.target.value.trim();
                set(rows.map((r, j) => (j === i ? (k === "february" && t === "" ? setAt(r, [k], undefined) : { ...r, [k]: t }) : r)));
              }}
            />
          ))}
          <button type="button" className={buttonClass} disabled={disabled} onClick={() => set(rows.filter((_, j) => j !== i))}>
            Remove {f.label.toLowerCase()} {i + 1}
          </button>
        </div>
      ))}
      {errors[key] && <p className="text-[12px] text-ac-error">{errors[key]}</p>}
      <div>
        <button type="button" className={buttonClass} disabled={disabled} onClick={() => set([...rows, { above: "", [amountKey]: "" }])}>
          Add to {f.label.toLowerCase()}
        </button>
      </div>
    </fieldset>
  );
}

// ---- Adding a version ----

function NewVersionDialog({
  api,
  family,
  start,
  from,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  family: string;
  start: RuleVersion;
  from: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [rule, setRule] = useState<Obj>(start.rule);
  const [effectiveFrom, setFrom] = useState(from);
  const [ref, setRef] = useState("");
  const [tag, setTag] = useState<RuleSource["tag"]>("S");
  const [alternative, setAlternative] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    setProblem(null);
    const bad: Record<string, string> = validateRule(family, rule);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) bad.from = "Enter the first day it applies.";
    if (!ref.trim()) bad.ref = "Say where the value comes from.";
    if (tag === "C" && !alternative.trim()) bad.alternative = "Give the other reading.";
    if (!reason.trim()) bad.reason = "Say why the value changes.";
    setErrors(bad);
    if (Object.keys(bad).length > 0) return;
    setBusy(true);
    const r = await addStatutoryRuleVersion(api, family, {
      effectiveFrom,
      rule: ruleBody(family, rule) as never,
      source: { ref: ref.trim(), tag, alternative: tag === "C" ? alternative.trim() : null },
      reason: reason.trim(),
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved();
    setProblem(refusal(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`New version: ${familyTitle(family)}`}
      description="The values start from the version in force. Closed payroll months keep the rules they used."
      submitLabel="Save version"
      busy={busy}
      problem={problem}
      onSubmit={() => void save()}
    >
      <div className="grid max-h-[60vh] gap-4 overflow-y-auto pr-1">
        <TextField label="From" type="date" value={effectiveFrom} error={errors.from} disabled={busy} onChange={(e) => setFrom(e.target.value)} />
        <RuleFields
          fields={SPECS[familyKind(family)].fields}
          value={rule}
          path={[]}
          errors={errors}
          disabled={busy}
          onChange={(path, v) => setRule((r) => setAt(r, path, v))}
        />
        <TextField label="Source" hint="The notification, section or page read." value={ref} error={errors.ref} disabled={busy} onChange={(e) => setRef(e.target.value)} />
        <SelectField
          label="Reliability"
          options={TAG_OPTIONS}
          value={tag}
          disabled={busy}
          onChange={(e) => setTag(e.target.value as RuleSource["tag"])}
        />
        {tag === "C" && (
          <TextField
            label="The other reading"
            value={alternative}
            error={errors.alternative}
            disabled={busy}
            onChange={(e) => setAlternative(e.target.value)}
          />
        )}
        <TextField label="Why it changes" value={reason} error={errors.reason} disabled={busy} onChange={(e) => setReason(e.target.value)} />
      </div>
    </FormDialog>
  );
}

function ConfirmDialog({
  api,
  family,
  version,
  onClose,
  onDone,
}: {
  api: ApiClient;
  family: string;
  version: RuleVersion;
  onClose: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function confirm() {
    setBusy(true);
    setProblem(null);
    const r = await confirmStatutoryRule(api, family, version.effectiveFrom, version.ruleSha);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone();
    setProblem(refusal(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Confirm and lock: ${familyTitle(family)}`}
      description={`You confirm the values from ${dayText(version.effectiveFrom)} as shown, for this company. After this, only a payroll adviser can change it.`}
      submitLabel="Confirm and lock"
      busy={busy}
      problem={problem}
      onSubmit={() => void confirm()}
    >
      <dl className="grid gap-1 text-[13px]">
        {ruleRows(family, version.rule).map(([k, v]) => (
          <div key={k} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
            <dt className="text-ac-muted">{k}</dt>
            <dd className="text-ac-fg">{v}</dd>
          </div>
        ))}
      </dl>
    </FormDialog>
  );
}

// ---- The file formats (KL-153) ----

function FormatConfirmDialog({ api, format, onClose, onDone }: { api: ApiClient; format: StatutoryFormat; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function confirm() {
    setBusy(true);
    setProblem(null);
    const r = await confirmStatutoryFormat(api, format.key);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone();
    setProblem(refusal(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Confirm the format: ${format.name}`}
      description="You confirm that this file matches what the company files, for this company. Each file is still marked Verify before filing; a changed layout comes as a new format to confirm."
      submitLabel="Confirm the format"
      busy={busy}
      problem={problem}
      onSubmit={() => void confirm()}
    >
      <FormatFacts format={format} />
    </FormDialog>
  );
}

function FormatsCard({
  api,
  formats,
  canConfirm,
  onChanged,
}: {
  api: ApiClient;
  formats: readonly StatutoryFormat[];
  canConfirm: boolean;
  onChanged: (message?: ToastContent) => void;
}) {
  const [open, setOpen] = useState<StatutoryFormat | null>(null);
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn(cardClass, "grid min-w-0")}>
      <div className="border-b border-ac-border px-5 py-4">
        <h2 id={headingId} className="text-[15px] font-semibold text-ac-fg">
          Statutory file formats
        </h2>
        <p className="text-[12px] text-ac-muted">
          The files Payroll › Statutory filings writes, each with its source and what could not be verified. A payroll adviser confirms each
          one for this company.
        </p>
      </div>
      <ul className="grid">
        {formats.map((f) => (
          <li key={f.key} className="flex flex-wrap items-start gap-3 border-b border-ac-border px-5 py-3 last:border-b-0">
            <div className="min-w-60 flex-1">
              <FormatFacts format={f} />
            </div>
            {canConfirm && !f.confirmation && (
              <button type="button" className={buttonClass} aria-label={`Confirm ${f.name}`} onClick={() => setOpen(f)}>
                Confirm
              </button>
            )}
          </li>
        ))}
      </ul>
      {open && (
        <FormatConfirmDialog
          api={api}
          format={open}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            onChanged({ title: "Format confirmed", description: `Format confirmed: ${open.name}.` });
          }}
        />
      )}
    </section>
  );
}

// ---- The screen ----

function FamilyCard({
  api,
  f,
  today,
  closedThrough,
  canEdit,
  canConfirm,
  onChanged,
  states,
  onState,
}: {
  api: ApiClient;
  f: Family;
  today: string;
  closedThrough: string | null;
  canEdit: boolean;
  canConfirm: boolean;
  onChanged: (message?: ToastContent) => void;
  states: Family[];
  onState: (family: string) => void;
}) {
  const inForce = versionInForce(f.versions, today) ?? f.versions[0];
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = f.versions.find((v) => v.effectiveFrom === chosen) ?? inForce;
  const [dialog, setDialog] = useState<"add" | "confirm" | null>(null);
  const headingId = useId();
  const locked = isLocked(f.versions);
  const mayAdd = canEdit && (!locked || canConfirm);
  const kind = familyKind(f.family);
  if (!shown) return null;
  const from = closedThrough ? nextDay(closedThrough) : today;
  return (
    <section aria-labelledby={headingId} className={cn(cardClass, "grid min-w-0")}>
      <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-5 py-4">
        <div className="min-w-60 flex-1">
          <h2 id={headingId} className="text-[15px] font-semibold text-ac-fg">
            {familyTitle(f.family)}
          </h2>
          <p className="text-[12px] text-ac-muted">{SPECS[kind].description}</p>
        </div>
        <StatusPill status={shown.confirmation ? "approved" : "pending"} label={statusLine(shown)} />
        {canConfirm && !shown.confirmation && (
          <button type="button" className={buttonClass} onClick={() => setDialog("confirm")}>
            Confirm and lock
          </button>
        )}
        {mayAdd && (
          <button type="button" className={primaryClass} onClick={() => setDialog("add")}>
            Add a version
          </button>
        )}
      </div>
      {states.length > 1 && (
        <div className="border-b border-ac-border px-5 py-3">
          <SelectField
            label="State"
            className="max-w-xs"
            options={states.map((s) => ({ value: s.family, label: familyState(s.family) ?? s.family }))}
            value={f.family}
            onChange={(e) => onState(e.target.value)}
          />
        </div>
      )}
      {locked && !canConfirm && (
        <p role="note" className="flex items-start gap-2 border-b border-ac-border bg-ac-surface-2 px-5 py-3 text-[13px] text-ac-fg">
          <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />A payroll adviser has confirmed this rule. Only a payroll adviser may change it.
        </p>
      )}
      <section aria-label={shown === inForce ? `In force from ${dayText(shown.effectiveFrom)}` : `From ${dayText(shown.effectiveFrom)}`} className="grid">
        <p className="px-5 pt-3 text-[13px] font-semibold text-ac-fg">
          {shown === inForce ? "In force" : shown.effectiveFrom > today ? "Not yet in force" : "Earlier version"} from {dayText(shown.effectiveFrom)}
        </p>
        <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
          {ruleRows(f.family, shown.rule).map(([k, v]) => (
            <div key={k} className="border-b border-ac-border px-5 py-3">
              <dt className="text-[12px] text-ac-muted">{k}</dt>
              <dd className="mt-0.5 text-[13px] font-semibold text-ac-fg">{v}</dd>
            </div>
          ))}
          <div className="col-span-full border-b border-ac-border px-5 py-3">
            <dt className="text-[12px] text-ac-muted">Source</dt>
            <dd className="mt-0.5 text-[13px] text-ac-fg">{plainSource(shown.source.ref)}</dd>
          </div>
          <div className="border-b border-ac-border px-5 py-3">
            <dt className="text-[12px] text-ac-muted">Reliability</dt>
            <dd className="mt-0.5 text-[13px] text-ac-fg">{tagWords(shown.source.tag)}</dd>
          </div>
          {shown.source.alternative && (
            <div className="col-span-full border-b border-ac-border px-5 py-3">
              <dt className="text-[12px] text-ac-muted">The other reading</dt>
              <dd className="mt-0.5 text-[13px] text-ac-fg">{shown.source.alternative}</dd>
            </div>
          )}
          <div className="border-b border-ac-border px-5 py-3">
            <dt className="text-[12px] text-ac-muted">Origin</dt>
            <dd className="mt-0.5 text-[13px] text-ac-fg">{shown.origin === "default" ? "Owner-approved default" : "Added by the company"}</dd>
          </div>
        </dl>
      </section>
      <ScrollRegion label={`Versions of ${familyTitle(f.family)}`}>
        <table className="w-full min-w-[36rem] border-collapse">
          <caption className="sr-only">Versions of {familyTitle(f.family)}, oldest first</caption>
          <thead>
            <tr>
              <th scope="col" className={thClass}>
                From
              </th>
              <th scope="col" className={thClass}>
                Origin
              </th>
              <th scope="col" className={thClass}>
                Status
              </th>
              <th scope="col" className={thClass}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {f.versions.map((v) => (
              <tr key={v.effectiveFrom}>
                <td className={tdClass}>{dayText(v.effectiveFrom)}</td>
                <td className={tdClass}>{v.origin === "default" ? "Default" : "Company"}</td>
                <td className={tdClass}>{v.confirmation ? `Confirmed on ${dayText(v.confirmation.confirmedAt)}` : "Awaiting confirmation"}</td>
                <td className={tdClass}>
                  {v !== shown && (
                    <button type="button" className={buttonClass} onClick={() => setChosen(v.effectiveFrom)}>
                      Show the version from {dayText(v.effectiveFrom)}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      {dialog === "add" && (
        <NewVersionDialog
          api={api}
          family={f.family}
          start={inForce ?? shown}
          from={from}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            onChanged({ title: "Version saved", description: "Version saved. It applies from its date; closed payroll months keep the rules they used." });
          }}
        />
      )}
      {dialog === "confirm" && (
        <ConfirmDialog
          api={api}
          family={f.family}
          version={shown}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            onChanged();
          }}
        />
      )}
    </section>
  );
}

export function StatutoryRules({ api, today }: { api: ApiClient; today: string }) {
  const [state, reload] = useLoad(() => listStatutoryRules(api), [api]);
  const [tab, setTab] = useState<Tab>("pf");
  const [stateOf, setStateOf] = useState<Partial<Record<Tab, string>>>({});
  const panelId = useId();
  const tabId = useId();
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the statutory rules" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const all = state.data.data as unknown as Family[];
  const tabs = TABS.filter(([k]) => k === "formats" || all.some((f) => familyKind(f.family) === k));
  const current = tabs.some(([k]) => k === tab) ? tab : (tabs[0]?.[0] ?? "pf");
  const ofKind = all.filter((f) => familyKind(f.family) === current);
  const family = ofKind.find((f) => f.family === stateOf[current]) ?? ofKind[0];

  function onKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = tabs[(i + step + tabs.length) % tabs.length]![0];
    setTab(next);
    document.getElementById(`${tabId}-${next}`)?.focus();
  }

  return (
    <div className="grid min-w-0 gap-4">
      <p role="note" aria-label="About these rules" className="flex items-start gap-2 rounded-lg border border-ac-border bg-ac-surface-2 px-4 py-3 text-[13px] text-ac-fg">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          The researched values the owner approved, each with its date, source and how reliable the source is. A payroll adviser confirms
          and locks each one; until then they are owner-approved, awaiting the adviser, and nothing here claims compliance. A new version
          starts after the last closed payroll month{state.data.closedThrough ? ` (${dayText(state.data.closedThrough)})` : ""}.
        </span>
      </p>
      <div role="tablist" aria-label="Statutory component" className="flex flex-wrap gap-1 self-start rounded-lg border border-ac-border bg-ac-surface-2 p-0.5">
        {tabs.map(([k, label], i) => (
          <button
            key={k}
            id={`${tabId}-${k}`}
            type="button"
            role="tab"
            aria-selected={k === current}
            aria-controls={k === current ? panelId : undefined}
            tabIndex={k === current ? 0 : -1}
            className={cn(
              "h-8 rounded-md px-3 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              k === current ? "bg-ac-card font-semibold text-ac-fg shadow-sm" : "text-ac-muted hover:text-ac-fg",
            )}
            onClick={() => setTab(k)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={`${tabId}-${current}`} className="min-w-0">
        {current === "formats" ? (
          <FormatsCard
            api={api}
            formats={state.data.formats}
            canConfirm={state.data.canConfirm}
            onChanged={(m) => {
              if (m) toasts.success(m);
              reload();
            }}
          />
        ) : (
          family && (
          <FamilyCard
            key={family.family}
            api={api}
            f={family}
            today={today}
            closedThrough={state.data.closedThrough ?? null}
            canEdit={state.data.canEdit}
            canConfirm={state.data.canConfirm}
            states={ofKind}
            onState={(fam) => setStateOf((s) => ({ ...s, [current]: fam }))}
            onChanged={(m) => {
              if (m) toasts.success(m);
              reload();
            }}
          />
          )
        )}
      </div>
    </div>
  );
}

export function StatutoryRulesScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <StatutoryRules api={api} today={today} />;
}

