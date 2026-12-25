"use client";
// Shared pieces of the signed-out screens (16-01, 16-04-c1): a labelled field
// with its error, a password field with a show/hide control (interaction spec
// §18), a status message and the submit button. Inside the signed-out frame
// (`.ac-so`, signed-out.css) the same markup takes the 2026-12-12 design's look;
// the leading icon and the Caps Lock note are opt-in, so in-app use is unchanged.
import { useEffect, useId, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ChevronRight, CircleAlert, CircleCheck, Eye, EyeOff, Mail, TriangleAlert } from "lucide-react";
import { primaryHover, IconTip } from "@/components/app/kit";
import { Busy } from "@/components/app/busy";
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
  /** A decorative icon at the start of the input (signed-out frame). */
  icon?: ReactNode;
  /** Shown under the input while it applies, in a polite live region (Caps Lock). Pass null to keep the region with nothing in it; leave undefined for no region. */
  note?: ReactNode | null;
};

export function Field({ label, error, hint, aside, trailing, icon, note, className, ...input }: FieldProps) {
  const id = useId();
  const described = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ");
  return (
    <div className="grid gap-2" data-field="">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className="text-ac-fg">
          {label}
        </Label>
        {aside}
      </div>
      <div className="relative" data-field-control="">
        {icon && (
          <span aria-hidden="true" data-field-icon="" className="pointer-events-none absolute top-1/2 left-[11px] -translate-y-1/2 text-ac-muted">
            {icon}
          </span>
        )}
        <Input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
          className={cn(
            "h-10 rounded-lg border-ac-input bg-ac-card dark:bg-ac-card text-[14px] text-ac-fg focus-visible:border-ac-ring focus-visible:ring-ac-ring/30 aria-invalid:border-ac-error",
            icon ? "pl-[35px]" : "",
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
        <p id={`${id}-error`} data-field-error="" className="text-[12px] leading-[18px] text-ac-error">
          {error}
        </p>
      )}
      {note !== undefined && (
      <div role="status" className="empty:hidden">
        {note && (
          <p data-field-note="" className="flex items-center gap-1.5 text-[12px] leading-[18px] text-ac-fg-2">
            <TriangleAlert aria-hidden="true" size={13} strokeWidth={1.75} className="text-ac-warning" />
            {note}
          </p>
        )}
      </div>
      )}
    </div>
  );
}

/** The design's 40px icon tile above a signed-out form's title (decorative). */
export function FormTile({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className="so-tile">
      {children}
    </span>
  );
}

/** True when the key event says Caps Lock is on (all major browsers report it). */
export function capsLockOn(e: KeyboardEvent<HTMLInputElement>) {
  return typeof e.getModifierState === "function" && e.getModifierState("CapsLock");
}

type PasswordFieldProps = Omit<FieldProps, "type" | "trailing" | "note"> & {
  /** Warn while Caps Lock is on (sign-in only: other forms show the rules instead). */
  capsWarning?: boolean;
  /** The design's animated eye (signed-out frame) instead of the Eye and EyeOff icons. */
  animatedEye?: boolean;
};

export function PasswordField({ capsWarning, animatedEye, onKeyUp, onKeyDown, onBlur, ...props }: PasswordFieldProps) {
  const [shown, setShown] = useState(false);
  const [caps, setCaps] = useState(false);
  const track = (e: KeyboardEvent<HTMLInputElement>) => capsWarning && setCaps(capsLockOn(e));
  return (
    <Field
      {...props}
      type={shown ? "text" : "password"}
      onKeyDown={(e) => {
        track(e);
        onKeyDown?.(e);
      }}
      onKeyUp={(e) => {
        track(e);
        onKeyUp?.(e);
      }}
      onBlur={(e) => {
        setCaps(false);
        onBlur?.(e);
      }}
      note={capsWarning ? (caps ? "Caps Lock is on" : null) : undefined}
      trailing={
        <IconTip tip={shown ? "Hide password" : "Show password"}>
          <button
            type="button"
            onClick={() => setShown((s) => !s)}
            aria-label={shown ? "Hide password" : "Show password"}
            aria-pressed={shown}
            disabled={props.disabled}
            data-eye=""
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-ac-muted outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-50"
          >
            {animatedEye ? (
              <AnimatedEye />
            ) : shown ? (
              <EyeOff aria-hidden="true" size={16} strokeWidth={1.75} />
            ) : (
              <Eye aria-hidden="true" size={16} strokeWidth={1.75} />
            )}
          </button>
        </IconTip>
      }
    />
  );
}

/** The design's eye: the lid narrows, the pupil shrinks and a slash draws while the password is hidden (aria-pressed=false). */
function AnimatedEye() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path className="lid" d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle className="pupil" cx="12" cy="12" r="3" />
      <path className="slash" d="M4 4l16 16" />
    </svg>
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
  focusRef,
  children,
}: {
  tone: keyof typeof TONES;
  title: string;
  /** false inside a live region the page already keeps. */
  live?: boolean;
  /** Lets the caller move focus to the notice (it is then focusable by script only). */
  focusRef?: RefObject<HTMLDivElement | null>;
  children?: ReactNode;
}) {
  const t = TONES[tone];
  const Icon = t.icon;
  return (
    <div
      ref={focusRef}
      tabIndex={focusRef ? -1 : undefined}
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
      data-submit=""
      className={`h-11 w-full rounded-lg bg-ac-primary text-[14px] font-semibold text-ac-primary-fg [--busy-c:var(--ac-primary-fg)] ${primaryHover}`}
    >
      <Busy busy={busy} label={busyLabel}>
        {children}
        <ChevronRight aria-hidden="true" data-submit-chevron="" className="hidden" />
      </Busy>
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

/**
 * "Continue with Google" and similar (IMP-149): a full-page link to the API's Google start, so
 * the state cookie is set on the same navigation. "or" above it separates it from the form.
 */
export function GoogleLink({ intent, children }: { intent: "sign_in" | "accept_invitation"; children: ReactNode }) {
  return (
    <div className="grid gap-[14px]">
      <div className="flex items-center gap-3 text-[12px] text-ac-muted" aria-hidden="true">
        <span className="h-px flex-1 bg-ac-border" />
        or
        <span className="h-px flex-1 bg-ac-border" />
      </div>
      <a
        href={`/api/v1/auth/oidc/google/authorize?intent=${intent}`}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-ac-border bg-ac-card text-[14px] font-semibold text-ac-fg transition-colors hover:bg-ac-hover focus-visible:ring-2 focus-visible:ring-ac-primary focus-visible:ring-offset-2 focus-visible:outline-none motion-reduce:transition-none"
      >
        <span aria-hidden="true" className="grid size-5 place-items-center rounded-full border border-ac-border text-[11px] font-bold">
          G
        </span>
        {children}
      </a>
    </div>
  );
}