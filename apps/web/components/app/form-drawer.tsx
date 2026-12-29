"use client";
// The kit's form drawer (UX-C-047, UX-B-015, UX-E-108): a form in the export's right drawer (drawerVals: a form of more than four fields opens as a right
// drawer, 520px; Attendance and Leave scripts; UX-C-029, UX-C-038): the title and a sub-line, a
// scrolling body, and a footer with Cancel and the save button with its icon. It follows the
// timesheet's entry drawer (UX-C-012). Promoted from features/leave to the kit;
// use it for any form of more than four fields.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { CircleAlert, TriangleAlert, X } from "lucide-react";
import { Busy } from "@/components/app/busy";
import { buttonClass, primaryClass, requiredMark } from "@/components/app/kit";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

export function FormDrawer({
  title,
  description,
  submitLabel,
  submitIcon,
  busy,
  problem,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  description: string;
  submitLabel: string;
  submitIcon?: ReactNode;
  busy: boolean;
  problem?: string | null;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  // One submission at a time (UX-F-042), as FormDialog does.
  const inFlight = useRef(false);
  useEffect(() => {
    inFlight.current = false;
  });
  return (
    <Sheet open onOpenChange={(o) => !o && !busy && onClose()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        // A stray click outside does not throw a long form away: Cancel, Close and Escape close it.
        onInteractOutside={(e) => e.preventDefault()}
        className="inset-y-3 right-3 h-[calc(100%-24px)] w-[520px] max-w-[calc(100%-24px)] gap-0 overflow-hidden rounded-[16px] border border-ac-border bg-ac-popover text-ac-fg shadow-(--ac-shadow-pop) sm:max-w-[520px]"
      >
        <div className="flex flex-none items-center gap-3 border-b border-ac-border px-5 py-4">
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-[16px] font-semibold text-ac-fg">{title}</SheetTitle>
            <SheetDescription className="mt-0.5 text-[12px] text-ac-muted">{description}</SheetDescription>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={onClose}
            className="ac-hit grid size-8 place-items-center rounded-xs text-ac-fg-2 outline-none transition-colors duration-(--duration-fast) hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-60"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (busy || inFlight.current) return;
            inFlight.current = true;
            onSubmit();
            setTimeout(() => {
              inFlight.current = false;
            }, 0);
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto p-5">
            {children}
          </div>
          {/* The problem joins the actions row (UX-F-047), as in FormDialog: no field moves, and it
              is on screen beside the button just pressed, however far the body is scrolled. */}
          <div className="flex flex-none flex-wrap items-center justify-end gap-2 border-t border-ac-glass-border bg-ac-popover px-5 py-3.5">
            {problem && (
              <p role="alert" className="mr-auto flex min-w-0 flex-[1_1_220px] items-start gap-2 text-[13px] text-ac-error">
                <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 break-words">{problem}</span>
              </p>
            )}
            <button type="button" className={buttonClass} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            {/* aria-disabled, not disabled, while busy: the button keeps focus (UX-F-040). */}
            <button type="submit" className={primaryClass} aria-disabled={busy || undefined}>
              <Busy busy={busy} label={`${submitLabel}: in progress`}>
                {submitIcon}
                {submitLabel}
              </Busy>
            </button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}

export { requiredMark };

/** A required textarea with its label, a red asterisk, a hint and an error line (UX-C-029, UX-C-038). */
export function TextAreaField({
  label,
  value,
  onChange,
  error,
  hint,
  required,
  maxLength,
  placeholder,
  rows = 3,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  rows?: number;
}) {
  const id = useId();
  const described = [hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="grid gap-1.5">
      {/* The required asterisk is drawn by CSS, so it is not part of the label's text or name. */}
      <label htmlFor={id} className={cn("text-[13px] font-semibold text-ac-fg", required && requiredMark)}>
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        required={required}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={described}
        onChange={(e) => onChange(e.target.value)}
        className="w-full resize-y rounded-lg border border-ac-input bg-ac-card px-3 py-2 text-[14px] text-ac-fg outline-none placeholder:text-ac-muted focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/30 aria-invalid:border-ac-error"
      />
      {hint && (
        <p id={`${id}-h`} className="text-[12px] text-ac-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-e`} className="flex items-center gap-1.5 text-[12px] text-ac-error">
          <TriangleAlert aria-hidden="true" className="size-[13px] shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

/** The export's segmented choice (.seg) as a radio group of native radios (arrow keys work). */
export function Segmented<V extends string>({
  label,
  value,
  options,
  onChange,
  error,
  required,
}: {
  label: string;
  value: V | "";
  options: { value: V; label: string }[];
  onChange: (v: V) => void;
  error?: string;
  required?: boolean;
}) {
  const name = useId();
  return (
    <fieldset aria-describedby={error ? `${name}-e` : undefined} className="min-w-0">
      <legend className={cn("mb-1.5 block text-[13px] font-semibold text-ac-fg", required && requiredMark)}>{label}</legend>
      <div role="radiogroup" aria-label={label} aria-required={required || undefined} className="flex flex-wrap overflow-hidden rounded-md border border-ac-border-strong bg-ac-surface-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "relative flex h-8 min-w-0 flex-[1_1_auto] cursor-pointer items-center justify-center border-r border-ac-border px-2.5 text-[12px] font-medium whitespace-nowrap text-ac-muted transition-colors duration-(--duration-fast) last:border-r-0 hover:text-ac-fg has-focus-visible:ring-[3px] has-focus-visible:ring-ac-ring/50 max-md:h-11",
              value === o.value && "bg-ac-card font-semibold text-ac-fg shadow-[inset_0_0_0_1px_var(--ac-ring)]",
            )}
          >
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            {o.label}
          </label>
        ))}
      </div>
      {error && (
        <p id={`${name}-e`} className="mt-1.5 flex items-center gap-1.5 text-[12px] text-ac-error">
          <TriangleAlert aria-hidden="true" className="size-[13px] shrink-0" />
          {error}
        </p>
      )}
    </fieldset>
  );
}
