"use client";
// Shared pieces of the signed-out screens (16-01, 16-04-c1): a labelled field
// with its error, a password field with a show/hide control (interaction spec
// §18), a status message and the submit button.
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { CircleAlert, CircleCheck, Eye, EyeOff, Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type FieldProps = Omit<ComponentProps<typeof Input>, "id"> & {
  label: string;
  error?: string;
  hint?: ReactNode;
  aside?: ReactNode;
  trailing?: ReactNode;
};

export function Field({ label, error, hint, aside, trailing, className, ...input }: FieldProps) {
  const id = useId();
  const described = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ");
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className="text-ac-fg">
          {label}
        </Label>
        {aside}
      </div>
      <div className="relative">
        <Input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
          className={cn(
            "h-10 rounded-lg border-ac-input bg-ac-card dark:bg-ac-card text-[14px] text-ac-fg focus-visible:border-ac-ring focus-visible:ring-ac-ring/30 aria-invalid:border-ac-error",
            trailing ? "pr-11" : "",
            className,
          )}
          {...input}
        />
        {trailing}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-[12px] leading-[18px] text-ac-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-[12px] leading-[18px] text-ac-error">
          {error}
        </p>
      )}
    </div>
  );
}

export function PasswordField(props: Omit<FieldProps, "type" | "trailing">) {
  const [shown, setShown] = useState(false);
  return (
    <Field
      {...props}
      type={shown ? "text" : "password"}
      trailing={
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? "Hide password" : "Show password"}
          aria-pressed={shown}
          disabled={props.disabled}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-50"
        >
          {shown ? (
            <EyeOff aria-hidden="true" size={16} strokeWidth={1.75} />
          ) : (
            <Eye aria-hidden="true" size={16} strokeWidth={1.75} />
          )}
        </button>
      }
    />
  );
}

const TONES = {
  error: { box: "bg-ac-error-soft", icon: CircleAlert, iconClass: "text-ac-error" },
  success: { box: "bg-ac-success-soft", icon: CircleCheck, iconClass: "text-ac-success" },
  info: { box: "bg-ac-success-soft", icon: Mail, iconClass: "text-ac-success" },
} as const;

/** A message about the whole form. Errors are announced at once (role=alert). */
export function Notice({
  tone,
  title,
  live = true,
  children,
}: {
  tone: keyof typeof TONES;
  title: string;
  /** false inside a live region the page already keeps. */
  live?: boolean;
  children?: ReactNode;
}) {
  const t = TONES[tone];
  const Icon = t.icon;
  return (
    <div
      role={live ? (tone === "error" ? "alert" : "status") : undefined}
      className={cn("flex gap-3 rounded-lg p-3 text-[13px] leading-5", t.box)}
    >
      <Icon aria-hidden="true" size={16} strokeWidth={1.75} className={cn("mt-0.5 shrink-0", t.iconClass)} />
      <div className="grid gap-0.5">
        <p className="font-semibold text-ac-fg">{title}</p>
        {children && <p className="text-ac-fg-2">{children}</p>}
      </div>
    </div>
  );
}

export function SubmitButton({ busy, busyLabel, children }: { busy: boolean; busyLabel: string; children: ReactNode }) {
  return (
    <Button
      type="submit"
      disabled={busy}
      className="h-11 w-full rounded-lg bg-ac-primary text-[14px] font-semibold text-ac-primary-fg hover:bg-ac-primary-hover"
    >
      {busy && <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
      {busy ? busyLabel : children}
    </Button>
  );
}

/**
 * Focus to move once the form is enabled again. Inputs are disabled while a
 * request runs, and focusing a disabled input does nothing, so the move waits
 * until `busy` is false (CX-S2W6-R1 #2, #3).
 */
export function useFocusAfter(busy: boolean) {
  const target = useRef<RefObject<HTMLInputElement | null> | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (busy || !target.current) return;
    target.current.current?.focus();
    target.current = null;
  }, [busy, tick]);
  return (ref: RefObject<HTMLInputElement | null>) => {
    target.current = ref;
    setTick((t) => t + 1);
  };
}

export const linkClass =
  "rounded-sm text-[13px] font-medium text-ac-link underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50";
