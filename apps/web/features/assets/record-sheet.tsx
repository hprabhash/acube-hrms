"use client";
// A record's side sheet (the export's sheetVals: MyAssets.dc.html L2524-2539, Leave.dc.html L2276;
// UX-E-116, UX-E-120, UX-E-122, UX-C-037): the head with an icon tile, the title, a status badge and
// a meta line; the record's actions; a tab strip (40px tabs in a sheet, with a count chip) and the
// chosen tab's sections: an alert, the steps, and key and value lists. It is the same right-hand
// dialog as the help desk's ticket sheet, so Escape and the close button shut it and focus goes
// back to the button that opened it. The screen owns the data: a section shows only what it is given.
import { useId, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, Pause, X, type LucideIcon } from "lucide-react";
import { TabCount, TabIcon, tabClass, tabStripClass } from "@/components/app/kit";
import type { TabIconName } from "@/components/app/tab-icons";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { drawerClass } from "@/features/payroll/reimbursement-parts";

// ---- Steps (stepsSec: done tick, now pause, todo dashed, fail cross) ----

export type SheetStepState = "done" | "current" | "todo" | "fail";
export type SheetStep = { label: string; sub?: string; when?: string; state: SheetStepState };

const STEP_DOT: Record<SheetStepState, string> = {
  done: "bg-ac-success-soft text-ac-success",
  current: "bg-ac-warning-soft text-ac-warning",
  todo: "border border-dashed border-ac-border-strong",
  fail: "bg-ac-error-soft text-ac-error",
};
const STEP_WORD: Record<SheetStepState, string> = { done: "done", current: "in progress", todo: "to do", fail: "refused" };

export function SheetSteps({ steps, label = "Progress" }: { steps: SheetStep[]; label?: string }) {
  return (
    <ol aria-label={label} className="grid gap-1">
      {steps.map((s, i) => (
        <li key={`${i}-${s.label}`} className={cn("flex items-center gap-3 rounded-lg px-2.5 py-2", s.state === "current" && "bg-ac-surface-2")}>
          <span aria-hidden="true" className={cn("grid size-6 shrink-0 place-items-center rounded-full", STEP_DOT[s.state])}>
            {s.state === "done" ? (
              <Check className="size-3.5" strokeWidth={2.5} />
            ) : s.state === "current" ? (
              <Pause className="size-3" strokeWidth={2.5} />
            ) : s.state === "fail" ? (
              <X className="size-3.5" strokeWidth={2.5} />
            ) : null}
          </span>
          <span className="grid min-w-0 flex-1">
            <span className={cn("text-[13px] font-semibold break-words", s.state === "todo" ? "text-ac-muted" : "text-ac-fg")}>
              {s.label}
              <span className="sr-only">{`, ${STEP_WORD[s.state]}`}</span>
            </span>
            {s.sub && <span className="text-[12px] break-words text-ac-muted">{s.sub}</span>}
          </span>
          {s.when && <span className="shrink-0 text-[12px] whitespace-nowrap text-ac-muted tabular-nums">{s.when}</span>}
        </li>
      ))}
    </ol>
  );
}

// ---- Key and value lists (kvSec) ----

export function SheetSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-1">
      <h3 id={id} className="text-[13px] font-semibold text-ac-fg">
        {title}
      </h3>
      <dl className="text-[13px]">{children}</dl>
    </section>
  );
}

export function SheetKv({ k, v, mono = false }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-3 py-1.5">
      <dt className="text-ac-muted">{k}</dt>
      <dd className={cn("break-words whitespace-pre-wrap text-ac-fg", mono && "font-mono text-[12px]")}>{v}</dd>
    </div>
  );
}

// ---- An alert at the top of a tab (alertSec) ----

const ALERT: Record<"error" | "success" | "warning", string> = {
  error: "border-ac-error/40 bg-ac-error-soft",
  success: "border-ac-success/40 bg-ac-success-soft",
  warning: "border-ac-warning/40 bg-ac-warning-soft",
};

export function SheetAlert({ tone, title, children }: { tone: "error" | "success" | "warning"; title: string; children?: ReactNode }) {
  return (
    <div role="note" className={cn("grid gap-0.5 rounded-lg border px-3 py-2.5 text-[13px]", ALERT[tone])}>
      <b className="font-semibold text-ac-fg">{title}</b>
      {children && <span className="break-words text-ac-fg-2">{children}</span>}
    </div>
  );
}

// ---- The sheet ----

/** The sheet's buttons (30px, 14px icons, weight 600), as the ticket sheet's. */
export const sheetButton = "h-[30px] font-semibold [&_svg]:size-3.5";

export type SheetTab = { id: string; label: string; icon: TabIconName; count?: number; content: ReactNode };

export function RecordSheet({
  label,
  icon: Icon,
  title,
  badge,
  meta,
  actions,
  tabs,
  problem,
  onClose,
}: {
  /** What the tabs belong to, for the tab strip's name ("Request"). */
  label: string;
  icon: LucideIcon;
  title: string;
  badge?: ReactNode;
  /** The line under the title: type, dates, a code. */
  meta: ReactNode;
  /** The record's buttons; nothing is drawn without any. */
  actions?: ReactNode;
  tabs: SheetTab[];
  /** A refused action, said above the tab's content. */
  problem?: string | null;
  onClose: () => void;
}) {
  const base = useId();
  const [picked, setPicked] = useState(tabs[0]?.id ?? "");
  const tab = tabs.find((t) => t.id === picked) ?? tabs[0];
  function tabKeys(e: KeyboardEvent) {
    const i = tabs.findIndex((t) => t.id === tab?.id);
    const n = tabs.length;
    const to = e.key === "ArrowRight" ? tabs[(i + 1) % n] : e.key === "ArrowLeft" ? tabs[(i - 1 + n) % n] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[n - 1] : undefined;
    if (!to) return;
    e.preventDefault();
    setPicked(to.id);
    document.getElementById(`${base}-tab-${to.id}`)?.focus();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[480px]")}>
        <div className="flex items-start gap-3 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-ac-border bg-ac-surface-2 text-ac-fg-2">
            <Icon className="size-[18px]" />
          </span>
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="pr-0 break-words">{title}</DialogTitle>
              {badge}
            </div>
            <DialogDescription asChild>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">{meta}</div>
            </DialogDescription>
          </div>
        </div>
        {actions && (
          <div role="group" aria-label="Actions" className="flex flex-wrap gap-2 border-b border-ac-border px-5 py-3">
            {actions}
          </div>
        )}
        <div role="tablist" aria-label={label} onKeyDown={tabKeys} className={cn(tabStripClass, "mx-0 px-3")}>
          {tabs.map((t) => (
            <button
              key={t.id}
              id={`${base}-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={tab?.id === t.id}
              aria-controls={`${base}-pane`}
              tabIndex={tab?.id === t.id ? 0 : -1}
              onClick={() => setPicked(t.id)}
              className={cn(tabClass(tab?.id === t.id), "h-10")}
            >
              <TabIcon icon={t.icon} />
              {t.label}
              {t.count !== undefined && <TabCount n={t.count} />}
            </button>
          ))}
        </div>
        <div
          id={`${base}-pane`}
          role="tabpanel"
          aria-labelledby={tab ? `${base}-tab-${tab.id}` : undefined}
          tabIndex={0}
          className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
        >
          {problem && (
            <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
              {problem}
            </p>
          )}
          {tab?.content}
        </div>
      </DialogContent>
    </Dialog>
  );
}
