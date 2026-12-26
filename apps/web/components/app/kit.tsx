"use client";
// The shared pieces of module pages (component spec; candidate r1 tokens): page header,
// tab links, cards, buttons, status pill, loading, empty and error states, a select field
// and a form dialog. Every module page builds from these, so they behave the same.
import { useEffect, useId, useRef, type ComponentProps, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { CircleAlert, Inbox, Lock } from "lucide-react";
import { Busy } from "@/components/app/busy";
import { TAB_ICONS, type TabIconName } from "@/components/app/tab-icons";
import { SystemState } from "@/components/app/system-state";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

// Cards carry the design's resting shadow (Main.dc.html --shadow; R4, UX-B-007, UX-C-049).
export const cardClass = "rounded-[10px] border border-ac-border bg-ac-card shadow-(--ac-shadow)";
// Buttons (R4; UX-B-006, UX-C-048): 32px, the design's 4px radius (DesignSystem/Main .btn; the
// candidate's 32px default size agrees), colour and lift transitions on the motion scale, a press
// scale, and a 44px hit area on touch screens below 900px (candidate accessibility.md, ac-hit).
export const buttonClass =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-xs border border-ac-border-strong bg-ac-card px-3 text-[13px] font-medium whitespace-nowrap text-ac-fg outline-none ac-hit transition-[background-color,border-color,color,box-shadow,translate,scale] duration-(--duration-fast) active:scale-[.97] motion-safe:hover:-translate-y-px hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:pointer-events-none disabled:opacity-60";
// Hover for primary buttons (KL-107): the dark hover token gives white text under 4.5:1, so in dark
// mode the button keeps its resting colour and lifts with a shadow instead.
export const primaryHover = "hover:bg-ac-primary-hover dark:hover:bg-ac-primary dark:hover:shadow-md";

export const primaryClass =
  `inline-flex h-8 items-center justify-center gap-1.5 rounded-xs bg-ac-primary px-3.5 text-[13px] font-semibold whitespace-nowrap text-ac-primary-fg [--busy-c:var(--ac-primary-fg)] outline-none ac-hit transition-[background-color,border-color,color,box-shadow,translate,scale] duration-(--duration-fast) active:scale-[.97] motion-safe:hover:-translate-y-px motion-safe:hover:shadow-[0_8px_18px_-8px_rgba(55,102,162,.6)] ${primaryHover} focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:pointer-events-none disabled:opacity-60`;
export const dangerClass =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-xs border border-ac-error/40 bg-ac-error-soft px-3 text-[13px] font-semibold whitespace-nowrap text-ac-error [--busy-c:var(--ac-error)] outline-none ac-hit transition-[background-color,border-color,color,box-shadow,translate,scale] duration-(--duration-fast) active:scale-[.97] motion-safe:hover:-translate-y-px hover:bg-ac-error-soft/80 focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:pointer-events-none disabled:opacity-60";
export const inputClass =
  "h-10 w-full rounded-lg border border-ac-input bg-ac-card px-3 text-[14px] text-ac-fg outline-none focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/30 aria-invalid:border-ac-error disabled:opacity-60";

// The page header card (R4; candidate §27 "Page header card", Main.dc.html .ig-hcard): one card with
// the title (24px/600, -.01em), a one-line description and the page actions on the right, and
// optionally the page's stats strip and its tabs along the bottom edge.
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  stats,
  tabs,
}: {
  /** A short line above the title (12px/500, muted), such as "As of 25 Dec, 10:30" (UX-A-032). */
  eyebrow?: ReactNode;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** A stats strip (§28) under the title. */
  stats?: ReactNode;
  /** The page's tab strip (TabLinks or SectionTabs), drawn along the card's bottom edge. */
  tabs?: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-[14px] border border-ac-border bg-ac-card shadow-(--ac-shadow)">
      <div className="flex flex-wrap items-end justify-between gap-4 px-5 py-[18px]">
        <div className="grid min-w-0 flex-[1_1_360px] gap-1">
          {eyebrow && <p className="mb-0.5 text-[12px] font-medium text-ac-muted">{eyebrow}</p>}
          <h1 className="text-[24px] leading-8 font-semibold tracking-[-.01em] break-words text-ac-fg">{title}</h1>
          {description && <p className="max-w-[720px] text-[13px] leading-5 text-ac-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {stats}
      {/* The strip scrolls inside the card. Without the containment its whole unscrolled width counts as
          the card's narrowest width, and the grids above grow past the screen (1,548px on the approvals
          inbox, found by the browser suite's sideways-scroll check). */}
      {tabs && <div className={cn("border-t border-ac-border px-3 [&>nav]:mx-0 [&>nav]:border-b-0 [&>[role=tablist]]:border-b-0", headerTabsClass)}>{tabs}</div>}
    </div>
  );
}

// Tabs (Main.dc.html .ac-tabs / .ac-tab, refinement R2): 46px tabs with a 15px icon at stroke 1.8, an
// optional count chip, and an inset rounded underline that slides in. Every tab strip uses these
// classes, the link tabs below and the in-page button tabs alike, so they look and move the same.
/** A header card's tab row: as wide as the card, never the other way round. */
export const headerTabsClass = "min-w-0 contain-inline-size";
export const tabStripClass = "-mx-1 flex gap-0.5 overflow-x-auto overflow-y-hidden border-b border-ac-border px-1 [scrollbar-width:none]";
export function tabClass(on: boolean, loading = false) {
  return cn(
    // Loading (.ac-tab.is-loading, UX-B-002): the underline turns into a sweep while the tab's data loads.
    loading && "ac-tab-loading",
    "relative inline-flex h-[46px] flex-none items-center gap-2 px-3 text-[13px] whitespace-nowrap outline-none transition-colors duration-(--duration-fast)",
    "focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 [&_svg]:transition-transform [&_svg]:duration-200 hover:[&_svg]:-translate-y-px",
    "after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ac-primary after:transition-transform after:duration-(--duration-slow) after:ease-(--ease-out)",
    on ? "font-semibold text-ac-fg after:scale-x-100" : "font-medium text-ac-muted after:scale-x-0 hover:text-ac-fg",
  );
}
/** The count chip of a tab (.ac-tab-n). */
export function TabCount({ n }: { n: number }) {
  return <span className="rounded-[9px] bg-ac-surface-2 px-1.5 text-[11px] leading-[18px] font-semibold text-ac-fg-2 num">{n}</span>;
}
/** A tab's icon at the design's size and stroke. */
export function TabIcon({ icon }: { icon?: TabIconName }) {
  const Icon = icon ? TAB_ICONS[icon] : undefined;
  return Icon ? <Icon aria-hidden="true" className="size-[15px] shrink-0" strokeWidth={1.8} /> : null;
}

export type TabLink = { id: string; label: string; href: string; count?: number; icon: TabIconName };

export function TabLinks({
  label,
  tabs,
  current,
  sticky = false,
}: {
  label: string;
  tabs: TabLink[];
  current: string;
  /** A page-level strip that stays under the top bar while the page scrolls (Main.dc.html .ac-tabs, UX-B-050). */
  sticky?: boolean;
}) {
  return (
    <nav aria-label={label} className={cn(tabStripClass, sticky && "sticky top-[72px] z-[5] bg-ac-bg max-md:top-[68px]")}>
      {tabs.map((t) => (
        <Link key={t.id} href={t.href} aria-current={t.id === current ? "page" : undefined} className={tabClass(t.id === current)}>
          <TabIcon icon={t.icon} />
          {t.label}
          {t.count !== undefined && <TabCount n={t.count} />}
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
    <span className={cn("inline-flex h-[22px] items-center gap-1.5 rounded-[4px] px-2 text-[12px] font-medium whitespace-nowrap", tone)}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

// Loading placeholder for a list or table (R6; UX-F-043): rows of the height a list row has
// (56px: two lines of text with padding), each shaped like one, a lead block and two text
// lines, so the content that replaces it lands where the placeholder was.
export function LoadingRows({ rows = 3, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden="true" className="flex h-14 items-center gap-3 rounded-lg border border-ac-border bg-ac-card px-3">
          <Skeleton className="size-8 shrink-0 rounded-lg" />
          <div className="grid min-w-0 flex-1 gap-1.5">
            <Skeleton className="h-3 w-2/5 rounded" />
            <Skeleton className="h-2.5 w-3/5 rounded" />
          </div>
          <Skeleton className="hidden h-3 w-16 rounded sm:block" />
        </div>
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

/**
 * A filtered list that matches nothing (UX-B-049; Employees.dc.html L1184): centred where the rows
 * would be, inside the list's own card, with no icon and no card of its own. A status, so a search
 * that empties the list is announced. EmptyState stays for a list that has nothing yet.
 */
export function NoMatch({ title, children, className }: { title: string; children?: ReactNode; className?: string }) {
  return (
    <div role="status" className={cn("px-4 py-10 text-center", className)}>
      <p className="text-[13px] font-semibold text-ac-fg">{title}</p>
      {children && <p className="mt-1 text-[12px] text-ac-muted">{children}</p>}
    </div>
  );
}

/** NoMatch as the only row of a table body, so the header stays as the design draws it. */
export function NoMatchRow({ colSpan, title, children }: { colSpan: number; title: string; children?: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="p-0">
        <NoMatch title={title}>{children}</NoMatch>
      </td>
    </tr>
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

export { Busy };

/** A tooltip for an icon-only control (candidate §1: an icon-only button always has an aria-label
 * and a tooltip), styled as the design's (Main.dc.html [data-tip]) after the candidate's 400 ms. */
export function IconTip({ tip, children }: { tip: string; children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={400}>
      <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {tip}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** The design's red " *" after a required field's label (UX-C-050), drawn by CSS so it is not part
 * of the label's text or the field's accessible name. */
export const requiredMark = "after:ml-1 after:text-ac-error after:content-['*']";

type FieldBase = { label: string; error?: string; hint?: ReactNode };

export function TextField({ label, error, hint, className, ...input }: FieldBase & Omit<ComponentProps<"input">, "id">) {
  const id = useId();
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id} className={cn("text-[13px] font-semibold text-ac-fg", input.required && requiredMark)}>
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
      <Label htmlFor={id} className={cn("text-[13px] font-semibold text-ac-fg", select.required && requiredMark)}>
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
  // One submission at a time (UX-F-042): a ref, not only the busy prop, so Enter and a click in
  // the same tick cannot both submit before the parent re-renders.
  // The guard holds only until the parent re-renders: from then on `busy` holds a submission that
  // went busy, and one that did not (a validation error, nothing to send) leaves the next submit
  // free. A submit that changes nothing at all is released after the current task.
  const inFlight = useRef(false);
  useEffect(() => {
    inFlight.current = false;
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || inFlight.current) return;
    inFlight.current = true;
    onSubmit();
    setTimeout(() => {
      inFlight.current = false;
    }, 0);
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent aria-describedby={description ? undefined : undefined}>
        <DialogTitle>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        <form noValidate onSubmit={submit} className="grid gap-4">
          {children}
          {/* The problem joins the actions row (UX-F-047): the fields above never move. */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {problem && (
              <p role="alert" className="flex min-w-0 basis-full items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg sm:basis-0 sm:grow">
                <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
                {problem}
              </p>
            )}
            <button type="button" className={buttonClass} disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </button>
            {/* aria-disabled, not disabled, while busy: the button keeps focus (UX-F-040). */}
            <button type="submit" className={tone === "danger" ? dangerClass : primaryClass} aria-disabled={busy || undefined}>
              <Busy busy={busy} label={`${submitLabel}: in progress`}>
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
        <>
          <Link href="/" className={primaryClass}>
            Go to your dashboard
          </Link>
          {/* UX-A-045: the design's "Request access" opens the help desk, which every signed-in
              user can reach; NoAccess renders only inside the app. No "logged for security" foot:
              a refused page view is not audited. */}
          <Link href="/helpdesk" className={buttonClass}>
            Request access
          </Link>
        </>
      }
    >
      <p>If you need it for your work, ask your organisation administrator for access.</p>
    </SystemState>
  );
}

/** The standard page frame: header bar, then a centred column. */
/** The page container (UX-A-006; Main.dc.html .ac-page): 1280px, 24px top, 28px sides, 56px bottom,
 * 20px between blocks; 16px on phones. Each block of a page is as wide as the page: without
 * `min-w-0` a block is at least as wide as its longest unbroken content (a select's longest option,
 * a one-line name), and the page grows past a phone's screen (found by the browser suite). */
export function PageMain({ children, wide = false }: { children: ReactNode; /** Full width, for wide tables (UX-B-008). */ wide?: boolean }) {
  return <main className={cn("ac-page mx-auto grid w-full content-start [&>*]:min-w-0", !wide && "max-w-[1280px]", "gap-5 px-7 pt-6 pb-14 max-md:px-4 max-md:pt-4 max-md:pb-10")}>{children}</main>;
}
