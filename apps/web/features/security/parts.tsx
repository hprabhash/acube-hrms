"use client";
// Shared pieces of My profile · Security: cards, buttons, status pills and list states.
import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Notice } from "@/features/auth/form-parts";
import { cn } from "@/lib/utils";

export type Problem = { title: string; detail?: string };

/**
 * A card's error. Focus moves to it each time a new problem is set, so keyboard users land on
 * the message instead of reading on to find it (KL-66, CX-S2W78-R1 L3).
 */
export function ProblemNotice({ problem }: { problem: Problem | null }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (problem) ref.current?.focus();
  }, [problem]);
  if (!problem) return null;
  return (
    <Notice tone="error" title={problem.title} focusRef={ref}>
      {problem.detail}
    </Notice>
  );
}

// One button family for the app (UX-F-052): the security pages use the kit's classes.
import { buttonClass, cardClass, dangerClass, primaryClass } from "@/components/app/kit";
export { buttonClass, cardClass, dangerClass, primaryClass };

export { Busy } from "@/components/app/busy";

export function Section({
  title,
  description,
  card = false,
  headingRef,
  children,
}: {
  title: string;
  description?: ReactNode;
  card?: boolean;
  /** Where focus goes when the control that had it disappears (M3). */
  headingRef?: RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("grid content-start gap-3", card && cn(cardClass, "gap-4 p-5"))}>
      <div className="grid gap-0.5">
        <h2 id={id} ref={headingRef} tabIndex={-1} className="text-[15px] leading-6 font-semibold text-ac-fg outline-none">
          {title}
        </h2>
        {description && <p className="text-[13px] leading-5 text-ac-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export function Pill({ tone, children }: { tone: "ok" | "muted"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold whitespace-nowrap",
        tone === "ok" ? "bg-ac-success-soft text-ac-success" : "bg-ac-hover text-ac-fg-2",
      )}
    >
      {tone === "ok" && <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function LoadingRows() {
  return (
    <div aria-busy="true" className={cn(cardClass, "grid gap-3 p-4")}>
      <span className="sr-only">Loading…</span>
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  );
}

export function LoadFailed({ what, problem, retry }: { what: string; problem: Problem; retry: () => void }) {
  return (
    <div className="grid justify-items-start gap-3">
      <Notice tone="error" title={`Couldn't load your ${what}`}>
        {problem.detail}
      </Notice>
      <Button type="button" variant="outline" className={buttonClass} onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
