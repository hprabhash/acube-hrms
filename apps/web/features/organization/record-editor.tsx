"use client";
// One add/edit dialog for organization records (branches, departments, designations):
// fields are described, values are kept as text, and the API's refusals land on the field
// they name or in the dialog's message.
import { fullLoad } from "@/lib/full-load";
import { useState } from "react";
import { FormDialog, SelectField, TextField } from "@/components/app/kit";
import { fieldMessage } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { ApplyFrom, applyFromError, datedRefusal } from "@/features/policy-settings/apply-from";

export type FieldSpec = {
  name: string;
  label: string;
  /** "checks": tick boxes; the value is the ticked options' values joined by commas. */
  kind?: "text" | "select" | "checks";
  options?: { value: string; label: string }[];
  required?: boolean;
  maxLength?: number;
  hint?: string;
  /** Upper-case as typed (codes). */
  upper?: boolean;
  /** Shown when adding only (codes cannot change). */
  createOnly?: boolean;
  /** The input's type, such as "date". */
  inputType?: string;
};

export type Values = Record<string, string>;

const CONFLICTS: Record<string, string> = {
  duplicate_code: "Another branch already uses this code.",
  duplicate_name: "This name is already in use.",
  duplicate: "This conflicts with an existing record.",
  date_taken: "This date already has a holiday.",
};

export function RecordEditor<T>({
  open,
  onOpenChange,
  title,
  submitLabel,
  fields,
  initial,
  editing,
  conflictField,
  save,
  onSaved,
  conflictMessages = {},
  codeTaken,
  check,
  invalidMessages = {},
  dated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  submitLabel: string;
  fields: FieldSpec[];
  initial: Values;
  editing: boolean;
  /** The field a 409 belongs to (the unique one). */
  conflictField: string;
  /** from: Z-52a/b (KL-121), the later day chosen ("" for now), when `dated` is given. */
  save: (values: Values, from: string) => Promise<Result<T>>;
  /** from: the later day chosen for a dated change ("" for now). */
  onSaved: (saved: T, from: string) => void;
  /** Messages for conflicts that belong to the whole record, by code. */
  conflictMessages?: Record<string, string>;
  /** The message for a duplicate code, when the record is not a branch. */
  codeTaken?: string;
  /** Checks before the API, by field (IMP-145: a grade's level). */
  check?: (values: Values) => Record<string, string | undefined>;
  /** Messages for the API's field codes, by field then code (IMP-145: a taken grade code). */
  invalidMessages?: Record<string, Record<string, string>>;
  /** Z-52a/b (KL-121): offer a later day for a policy settings change: the company's today and the
   * area's closed period. */
  dated?: { today: string; closedThrough: string | null | undefined };
}) {
  const [values, setValues] = useState<Values>(initial);
  const [from, setFrom] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The initial values are read when the dialog opens: `open` is compared while rendering, so the
  // dialog never shows the values it was closed with.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setValues(initial);
      setFrom("");
      setErrors({});
      setProblem(null);
    }
  }

  const shown = fields.filter((f) => !(editing && f.createOnly));

  async function submit() {
    const missing: Record<string, string | undefined> = {};
    for (const f of shown) {
      if (f.required && !values[f.name]?.trim()) missing[f.name] = `Enter ${f.label.toLowerCase()}.`;
    }
    Object.assign(missing, Object.fromEntries(Object.entries(check?.(values) ?? {}).filter(([k, m]) => m && !missing[k])));
    const fromError = dated ? applyFromError(from, dated.today, dated.closedThrough) : undefined;
    if (fromError) missing.applyFrom = fromError;
    setErrors(missing);
    setProblem(null);
    if (Object.values(missing).some(Boolean)) return;
    setBusy(true);
    const r = await save(values, dated ? from : "");
    setBusy(false);
    const datedWords = dated && from ? datedRefusal(r) : null;
    if (datedWords) {
      setProblem(datedWords);
      return;
    }
    if (r.kind === "ok") {
      onSaved(r.data, dated ? from : "");
      onOpenChange(false);
      return;
    }
    if (r.kind === "signed_out") {
      fullLoad("/sign-in");
      return;
    }
    if (r.kind === "conflict") {
      const known = r.code === "duplicate_code" && codeTaken ? codeTaken : CONFLICTS[r.code ?? ""];
      if (known || r.code === undefined) setErrors({ [conflictField]: known ?? CONFLICTS.duplicate });
      else setProblem(conflictMessages[r.code] ?? CONFLICTS.duplicate!);
      return;
    }
    if (r.kind === "invalid") {
      const next: Record<string, string | undefined> = {};
      let placed = false;
      for (const f of shown) {
        const code = r.fields[f.name];
        if (code) {
          next[f.name] = invalidMessages[f.name]?.[code] ?? fieldMessage(code, f.label);
          placed = true;
        }
      }
      setErrors(next);
      if (!placed) setProblem(failMessage(r));
      return;
    }
    setProblem(failMessage(r));
  }

  return (
    <FormDialog open={open} onOpenChange={onOpenChange} title={title} submitLabel={submitLabel} busy={busy} problem={problem} onSubmit={submit}>
      {shown.map((f) =>
        f.kind === "checks" ? (
          <Checks key={f.name} field={f} value={values[f.name] ?? ""} error={errors[f.name]} onChange={(v) => setValues({ ...values, [f.name]: v })} />
        ) : f.kind === "select" ? (
          <SelectField
            key={f.name}
            label={f.label}
            hint={f.hint}
            error={errors[f.name]}
            options={f.options ?? []}
            value={values[f.name] ?? ""}
            onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}
          />
        ) : (
          <TextField
            key={f.name}
            label={f.label}
            hint={f.hint}
            error={errors[f.name]}
            maxLength={f.maxLength}
            required={f.required}
            type={f.inputType ?? "text"}
            autoComplete="off"
            value={values[f.name] ?? ""}
            onChange={(e) => setValues({ ...values, [f.name]: f.upper ? e.target.value.toUpperCase() : e.target.value })}
          />
        ),
      )}
      {dated && (
        <ApplyFrom value={from} onChange={setFrom} today={dated.today} closedThrough={dated.closedThrough} error={errors.applyFrom} disabled={busy} />
      )}
    </FormDialog>
  );
}

function Checks({ field, value, error, onChange }: { field: FieldSpec; value: string; error?: string; onChange: (v: string) => void }) {
  const ticked = new Set(value.split(",").filter(Boolean));
  const toggle = (v: string) => {
    const next = new Set(ticked);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    onChange((field.options ?? []).map((o) => o.value).filter((o) => next.has(o)).join(","));
  };
  return (
    <fieldset className="grid gap-1.5">
      <legend className="mb-1.5 text-[13px] text-ac-fg">{field.label}</legend>
      {(field.options ?? []).map((o) => (
        <label key={o.value} className="flex min-h-6 items-center gap-2 text-[13px] text-ac-fg">
          <input type="checkbox" className="size-4 accent-ac-primary" checked={ticked.has(o.value)} onChange={() => toggle(o.value)} />
          {o.label}
        </label>
      ))}
      {field.hint && <p className="text-[12px] text-ac-muted">{field.hint}</p>}
      {error && <p className="text-[12px] text-ac-error">{error}</p>}
    </fieldset>
  );
}

/** Text for an optional field: empty becomes null when editing, absent when adding. */
export function optional(v: string | undefined, editing: boolean): string | null | undefined {
  const t = v?.trim() ?? "";
  if (t) return t;
  return editing ? null : undefined;
}
