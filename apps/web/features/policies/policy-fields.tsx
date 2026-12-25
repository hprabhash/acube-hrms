"use client";
// The policies forms' shared fields (IMP-177, Z-38b): a text area, a checkbox with a hint, and the
// audience picker (the chosen branches, departments or roles), for HR's dialogs and drawers.
import { useId } from "react";
import type { ApiClient } from "@acube/api-client";
import { inputClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { AUDIENCE_KINDS, audienceOptions, type PolicyAudienceKind } from "./policies-client";

export function TextArea({
  label,
  value,
  onChange,
  error,
  disabled,
  hint,
  maxLength = 600,
  rows,
  className,
  mono,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  disabled?: boolean;
  hint?: string;
  maxLength?: number;
  rows?: number;
  className?: string;
  mono?: boolean;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] text-ac-fg">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        maxLength={maxLength}
        rows={rows}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined}
        className={cn(inputClass, "h-auto min-h-20 resize-y py-2", mono && "font-mono text-[13px] leading-5", className)}
      />
      {hint && (
        <p id={`${id}-h`} className="text-[12px] text-ac-muted">
          {hint}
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

export function Check({ label, checked, onChange, disabled, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-[13px] text-ac-fg">
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-ac-primary" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="grid gap-0.5">
        {label}
        {hint && <span className="text-[12px] text-ac-muted">{hint}</span>}
      </span>
    </label>
  );
}

/** Z-38b: the chosen branches, departments or roles, as a group of checkboxes. */
export function AudiencePicker({
  api,
  kind,
  ids,
  error,
  disabled,
  onChange,
}: {
  api: ApiClient;
  kind: Exclude<PolicyAudienceKind, "everyone">;
  ids: string[];
  error?: string;
  disabled?: boolean;
  onChange: (ids: string[]) => void;
}) {
  const [state] = useLoad(() => audienceOptions(api), [api]);
  const id = useId();
  const label = AUDIENCE_KINDS.find((k) => k.value === kind)!.label;
  // The field's shape while its choices load (UX-F-044).
  if (state.kind === "loading")
    return (
      <div role="status" aria-label={`Loading the ${label.toLowerCase()}`} className="grid gap-1.5">
        <span aria-hidden="true" className="ac-shimmer h-3 w-32 rounded" />
        <span aria-hidden="true" className="ac-shimmer h-10 w-full rounded-lg" />
      </div>
    );
  if (state.kind !== "ok") return <p className="text-[13px] text-ac-error">{failMessage(state as Fail)}</p>;
  const options = state.data[kind];
  return (
    <fieldset aria-describedby={error ? `${id}-e` : undefined} className="grid gap-1.5">
      <legend className="mb-1 text-[13px] text-ac-fg">{label}</legend>
      {options.length === 0 && <p className="text-[13px] text-ac-fg-2">There are none yet.</p>}
      <div className="grid max-h-48 gap-1.5 overflow-y-auto">
        {options.map((o) => (
          <Check
            key={o.id}
            label={o.name}
            checked={ids.includes(o.id)}
            disabled={disabled}
            onChange={(on) => onChange(on ? [...ids, o.id] : ids.filter((x) => x !== o.id))}
          />
        ))}
      </div>
      {error && (
        <p id={`${id}-e`} className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}

