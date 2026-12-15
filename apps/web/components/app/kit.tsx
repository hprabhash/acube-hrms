"use client";
// The shared pieces of module pages (component spec; candidate r1 tokens): page header,
// tab links, cards, buttons, status pill, loading, empty and error states, a select field
// and a form dialog. Every module page builds from these, so they behave the same.
import { useId, type ComponentProps, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { CircleAlert, Inbox, Loader2, Lock } from "lucide-react";
import { SystemState } from "@/components/app/system-state";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export const cardClass = "rounded-xl border border-ac-border bg-ac-card";
export const buttonClass =
  "inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-ac-border bg-ac-card px-3 text-[13px] font-medium whitespace-nowrap text-ac-fg outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:pointer-events-none disabled:opacity-60";
// Hover for primary buttons (KL-107): the dark hover token gives white text under 4.5:1, so in dark
// mode the button keeps its resting colour and lifts with a shadow instead.
export const primaryHover = "hover:bg-ac-primary-hover dark:hover:bg-ac-primary dark:hover:shadow-md";

export const primaryClass =
  `inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-ac-primary px-3 text-[13px] font-semibold whitespace-nowrap text-ac-primary-fg outline-none ${primaryHover} focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:pointer-events-none disabled:opacity-60`;
export const dangerClass =
  "inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 text-[13px] font-semibold whitespace-nowrap text-ac-error outline-none hover:bg-ac-error-soft/80 focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:pointer-events-none disabled:opacity-60";
export const inputClass =
  "h-10 w-full rounded-lg border border-ac-input bg-ac-card px-3 text-[14px] text-ac-fg outline-none focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/30 aria-invalid:border-ac-error disabled:opacity-60";

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="grid min-w-0 gap-1">
        <h1 className="text-[24px] leading-8 font-bold break-words text-ac-fg">{title}</h1>
        {description && <p className="max-w-[720px] text-[13px] leading-5 text-ac-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function TabLinks({ label, tabs, current }: { label: string; tabs: { id: string; label: string; href: string; count?: number }[]; current: string }) {
  return (
    <nav aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto border-b border-ac-border px-1">
      {tabs.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === current ? "page" : undefined}
          className={cn(
            "-mb-px flex shrink-0 items-center gap-2 border-b-2 px-2 py-3 text-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
            t.id === current ? "border-ac-primary font-semibold text-ac-fg" : "border-transparent text-ac-muted hover:text-ac-fg",
          )}
        >
          {t.label}
          {t.count !== undefined && <span className="text-[12px] text-ac-muted">{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

export function StatusPill({ status, label: text }: { status: string; /** Words shown instead of the status. */ label?: string }) {
  const label = text ?? status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ");
  const tone =
    status === "active" || status === "published" || status === "approved"
      ? "bg-ac-success-soft text-ac-success"
      : status === "draft" || status === "pending"
        ? "bg-ac-warning-soft text-ac-warning"
        : status === "rejected"
          ? "bg-ac-error-soft text-ac-error"
          : "bg-ac-hover text-ac-fg-2";
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold whitespace-nowrap", tone)}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

export function LoadingRows({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-14 rounded-lg bg-ac-hover" />
      ))}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={cn(cardClass, "grid justify-items-center gap-2 px-6 py-10 text-center")}>
      <Inbox aria-hidden="true" className="size-8 text-ac-muted" />
      <p className="text-[15px] font-semibold text-ac-fg">{title}</p>
      {children && <p className="max-w-[420px] text-[13px] text-ac-muted">{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className={cn(cardClass, "flex flex-wrap items-center justify-between gap-3 border-ac-error/40 px-4 py-3")}>
      <p className="flex items-center gap-2 text-[13px] text-ac-fg">
        <CircleAlert aria-hidden="true" className="size-4 shrink-0 text-ac-error" />
        {message}
      </p>
      {onRetry && (
        <button type="button" className={buttonClass} onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Busy({ busy, label, children }: { busy: boolean; label: string; children: ReactNode }) {
  return (
    <>
      {busy && <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />}
      {busy ? label : children}
    </>
  );
}

type FieldBase = { label: string; error?: string; hint?: ReactNode };

export function TextField({ label, error, hint, className, ...input }: FieldBase & Omit<ComponentProps<"input">, "id">) {
  const id = useId();
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id} className="text-[13px] text-ac-fg">
        {label}
      </Label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined}
        className={inputClass}
        {...input}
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

export function SelectField({
  label,
  error,
  hint,
  options,
  className,
  ...select
}: FieldBase & { options: { value: string; label: string }[] } & Omit<ComponentProps<"select">, "id">) {
  const id = useId();
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id} className="text-[13px] text-ac-fg">
        {label}
      </Label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined}
        className={inputClass}
        {...select}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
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

/** A dialog holding one form: title, fields, a message for refusals, and save/cancel. */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  busy,
  problem,
  onSubmit,
  children,
  tone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  submitLabel: string;
  busy: boolean;
  problem?: string | null;
  onSubmit: () => void;
  children: ReactNode;
  /** "danger" for an action that removes access or data. */
  tone?: "danger";
}) {
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!busy) onSubmit();
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent aria-describedby={description ? undefined : undefined}>
        <DialogTitle>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        <form noValidate onSubmit={submit} className="grid gap-4">
          {problem && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              {problem}
            </p>
          )}
          {children}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" className={buttonClass} disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </button>
            <button type="submit" className={tone === "danger" ? dangerClass : primaryClass} disabled={busy}>
              <Busy busy={busy} label="Saving…">
                {submitLabel}
              </Busy>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The 403 state of SystemPages.dc.html, inside a page whose header is already shown. */
export function NoAccess({ what }: { what: string }) {
  return (
    <SystemState
      role="alert"
      tone="warn"
      code="403"
      icon={Lock}
      kicker="No access"
      title={`You don't have access to ${what}`}
      level={2}
      actions={
        <Link href="/" className={primaryClass}>
          Go to your dashboard
        </Link>
      }
    >
      <p>If you need it for your work, ask your organisation administrator for access.</p>
    </SystemState>
  );
}

/** The standard page frame: header bar, then a centred column. */
export function PageMain({ children }: { children: ReactNode }) {
  return <main className="mx-auto grid w-full max-w-[1280px] content-start gap-6 p-6 max-md:p-4">{children}</main>;
}
