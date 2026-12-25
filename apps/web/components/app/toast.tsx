"use client";
// Toasts (D-68): one async action maps to one toast that changes phase in place — loading, then a
// detailed success or error — with up to two actions such as Undo, Recall or Retry. Written here
// rather than on Sonner (candidate §14): Sonner injects its CSS as a runtime <style> element, which
// the nonce-based CSP refuses (features/security/headers.ts). The export's look (Timesheet.dc.html L1239-1266: top centre, 440px, a 34px
// tinted icon tile, a glow of the phase's tone, 14px radius, a 6s bar that pauses on hover or focus).
// The export's position wins over the candidate's bottom right: it is look, not security or access
// (IMP-074). Loading and success are polite status messages; an error is an alert and stays until
// dismissed. Errors that block a form stay inline beside it; toasts are for the outcome of an action.
import { Check, CircleAlert, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { FocusScope } from "radix-ui/internal";
import { cn } from "@/lib/utils";
import { primaryHover } from "@/components/app/kit";
import { useFilledAfterMount } from "@/components/app/live";

export type ToastAction = { label: string; onClick: () => void; primary?: boolean };
export type ToastContent = { title: string; description?: string; actions?: ToastAction[] };
type Phase = "loading" | "success" | "error";

const SUCCESS_MS = 6000;

const TONE: Record<Phase, { tile: string; glow: string; border: string }> = {
  loading: { tile: "bg-[linear-gradient(160deg,var(--ac-primary-soft),transparent_140%)] text-ac-primary-soft-fg shadow-[inset_0_0_0_1px_var(--ac-border)]", glow: "var(--ac-primary-soft)", border: "border-ac-border" },
  success: { tile: "bg-[linear-gradient(160deg,var(--ac-success-soft),transparent_140%)] text-ac-success shadow-[inset_0_0_0_1px_var(--ac-success-soft)]", glow: "var(--ac-success-soft)", border: "border-ac-border" },
  error: { tile: "bg-[linear-gradient(160deg,var(--ac-error-soft),transparent_140%)] text-ac-error shadow-[inset_0_0_0_1px_var(--ac-error-soft)]", glow: "var(--ac-error-soft)", border: "border-ac-error" },
};

function AcToast({ id, phase, content, rev }: { id: string; phase: Phase; content: ToastContent; rev: number }) {
  const titleId = useId();
  // The region is committed empty and filled after, and it is the same element through every phase:
  // new words inside a live region are what a screen reader announces (review finding, 2026-12-25).
  const filled = useFilledAfterMount();
  const tone = TONE[phase];
  const actions = phase === "loading" ? [] : (content.actions ?? []).slice(0, 2);
  return (
    <div
      data-ac-toast=""
      data-phase={phase}
      role={phase === "error" ? "alert" : "status"}
      aria-labelledby={titleId}
      style={{ backgroundImage: `radial-gradient(220px 120px at 0% 0%, ${tone.glow} 0%, transparent 70%), linear-gradient(180deg, var(--ac-popover) 0%, var(--ac-surface-2) 100%)` }}
      className={cn(
        "group/toast relative flex items-start gap-3 overflow-hidden w-full rounded-[14px] border py-3.5 pr-3 pl-3.5 text-[13px] text-ac-fg shadow-(--ac-toast-shadow) transition-[border-color] duration-(--duration-slow)",
        tone.border,
      )}
    >
      {filled && (
        <>
      <span aria-hidden="true" className={cn("grid size-[34px] flex-none place-items-center rounded-[10px] transition-colors duration-(--duration-slow)", tone.tile)}>
        {phase === "loading" ? (
          <span className="ac-dots [--busy-c:currentColor]" />
        ) : phase === "success" ? (
          <Check className="ac-toast-pop size-[17px]" strokeWidth={2.5} />
        ) : (
          <CircleAlert className="ac-toast-pop size-[17px]" strokeWidth={2.5} />
        )}
      </span>
      <div key={phase} className="ac-toast-fade min-w-0 flex-1 pt-0.5">
        <p id={titleId} className="text-[14px] font-semibold break-words">
          {content.title}
        </p>
        {content.description && <p className={cn("mt-0.5 break-words", phase === "loading" ? "text-ac-muted" : "text-ac-fg-2")}>{content.description}</p>}
        {actions.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {actions.map((a) => (
              <button
                key={a.label}
                type="button"
                onClick={() => {
                  dismiss(id);
                  a.onClick();
                }}
                className={cn(
                  "ac-hit inline-flex h-7 items-center rounded-[7px] border px-[11px] text-[12px] font-semibold transition-colors duration-(--duration-fast) outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  a.primary
                    ? phase === "error"
                      ? "border-transparent bg-ac-error text-ac-card hover:opacity-90"
                      : cn("border-transparent bg-ac-primary text-ac-primary-fg", primaryHover)
                    : "border-ac-border-strong bg-transparent text-ac-fg hover:bg-ac-hover",
                )}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => dismiss(id)}
        className="ac-hit grid size-7 flex-none place-items-center rounded-[7px] text-ac-fg-2 transition-colors duration-(--duration-fast) outline-none hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
      >
        <X aria-hidden="true" className="size-3.5" strokeWidth={1.75} />
      </button>
      {/* Keyed by the revision: an updated success starts its 6s, and its bar, again. */}
      {phase === "success" && <span key={rev} aria-hidden="true" className="ac-toast-bar absolute bottom-0 left-0 h-px w-full bg-ac-success" />}
        </>
      )}
    </div>
  );
}

// The store: at most three toasts, newest first; one id is one toast, so a new phase replaces it.
type Item = { id: string; phase: Phase; content: ToastContent; leaving: boolean; rev: number };
let items: Item[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const EXIT_MS = 150;
let rev = 0;

function show(phase: Phase, content: ToastContent, id?: string): string {
  const key = id ?? `ac-${Math.random().toString(36).slice(2)}`;
  const next: Item = { id: key, phase, content, leaving: false, rev: ++rev };
  const at = items.findIndex((t) => t.id === key);
  items = at >= 0 ? items.map((t, i) => (i === at ? next : t)) : [next, ...items].slice(0, 3);
  emit();
  return key;
}

function dismiss(id?: string) {
  const gone = (t: Item) => id === undefined || t.id === id;
  if (!items.some(gone)) return;
  items = items.map((t) => (gone(t) ? { ...t, leaving: true } : t));
  emit();
  setTimeout(() => {
    items = items.filter((t) => !(gone(t) && t.leaving));
    emit();
  }, EXIT_MS);
}

export const toasts = {
  /** Starts a toast for an action; pass its id to success or error to change it in place. */
  loading: (content: ToastContent, id?: string) => show("loading", content, id),
  success: (content: ToastContent, id?: string) => show("success", content, id),
  error: (content: ToastContent, id?: string) => show("error", content, id),
  dismiss: (id: string) => dismiss(id),
  dismissAll: () => {
    items = [];
    emit();
  },
};

export type ToastOutcome = ToastContent & { phase: "success" | "error" };

/**
 * Runs one async action under one toast: loading first, then the outcome `done` maps the result to.
 * A thrown error never shows its message (it can carry server details).
 */
export async function runToast<T>(work: () => Promise<T>, o: { loading: ToastContent; done: (result: T) => ToastOutcome | null }): Promise<T> {
  const id = toasts.loading(o.loading);
  try {
    const result = await work();
    const out = o.done(result);
    if (!out) toasts.dismiss(id);
    else show(out.phase, out, id);
    return result;
  } catch (e) {
    toasts.error({ title: "That didn't work", description: "Check your connection and try again." }, id);
    throw e;
  }
}

/** True for an event inside the toaster: dialogs and sheets ignore it as an outside click. */
export function isInToaster(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-ac-toaster]") !== null;
}

const inBrowser = () => () => {};

/**
 * Lets focus into the toaster while a modal is open. A dialog or sheet traps focus, and the toaster
 * is outside it, so Alt+T was pulled straight back and Retry, Undo and Dismiss worked with a mouse
 * only. Rendered inside the modal's content, this names the toaster a branch of its focus scope
 * (Radix's own mechanism for layers outside the content).
 */
export function ToasterFocusBranch() {
  const toaster = useSyncExternalStore(inBrowser, () => document.querySelector<HTMLElement>("[data-ac-toaster]"), () => null);
  FocusScope.useFocusScopeBranch(toaster);
  return null;
}

/** One toast in the region: a success closes itself after 6s, paused while hovered or focused. */
function Slot({ item }: { item: Item }) {
  const [paused, setPaused] = useState(false);
  const left = useRef(SUCCESS_MS);
  useEffect(() => {
    left.current = SUCCESS_MS;
  }, [item.rev]);
  useEffect(() => {
    if (item.phase !== "success" || item.leaving || paused) return;
    const started = Date.now();
    const timer = setTimeout(() => dismiss(item.id), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started;
    };
  }, [item.phase, item.leaving, item.rev, item.id, paused]);
  return (
    <li
      data-toast-slot=""
      data-paused={paused || undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setPaused(false)}
      className={cn("ac-toast-in list-none transition-[opacity,translate] duration-(--duration-fast)", item.leaving && "-translate-y-2 opacity-0")}
    >
      <AcToast id={item.id} phase={item.phase} content={item.content} rev={item.rev} />
    </li>
  );
}

const empty: Item[] = [];

/** Mounted once, in the root layout: top centre, 440px (below 464px it spans the screen less 12px
 * each side). Alt+T moves focus to the newest toast, as Sonner does. */
export function AppToaster() {
  const list = useSyncExternalStore(subscribe, () => items, () => empty);
  const ref = useRef<HTMLOListElement>(null);
  // Where focus was before it came into the toaster: it goes back there when the toast in use goes.
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.code === "KeyT") ref.current?.querySelector<HTMLElement>("button")?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    const from = returnTo.current;
    if (!from) return;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (!lost) return;
    returnTo.current = null;
    if (from.isConnected) from.focus();
  }, [list]);
  return (
    // Kept out of what an open modal hides (Radix skips data-radix-aria-hidden-exclude), so a toast
    // fired over a sheet is still announced; dialogs ignore clicks in it (isInToaster).
    <section
      data-ac-toaster=""
      data-radix-aria-hidden-exclude=""
      aria-label="Notifications (Alt+T)"
      onFocus={(e) => {
        const from = e.relatedTarget;
        if (from instanceof HTMLElement && !isInToaster(from)) returnTo.current = from;
      }}
      onBlur={(e) => {
        // Focus moved on by the person's own choice: nothing to give back.
        if (e.relatedTarget instanceof HTMLElement && !isInToaster(e.relatedTarget)) returnTo.current = null;
      }}
      className="pointer-events-none fixed top-[18px] left-1/2 z-[80] w-[440px] max-w-[calc(100vw-24px)] -translate-x-1/2 print:hidden">
      {/* Inline, as a modal sets pointer-events: none on the body inline. */}
      <ol ref={ref} style={{ pointerEvents: "auto" }} className="grid gap-2.5">
        {list.map((t) => (
          <Slot key={t.id} item={t} />
        ))}
      </ol>
    </section>
  );
}
