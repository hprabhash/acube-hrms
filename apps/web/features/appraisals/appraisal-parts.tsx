"use client";
// Parts the appraisal screens share (IMP-183): the stage strip of the design export's Appraisals
// screen, a long-text field, the rating with its comments, and one sentence for a refusal.
import { useId } from "react";
import { Check, CircleAlert } from "lucide-react";
import { inputClass } from "@/components/app/kit";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { CONFLICTS, STAGES, ratingLine, type Appraisal, type AppraisalStage } from "./appraisals-client";

/** One sentence for a refusal on these pages. */
export function refusal(r: Fail): string {
  return r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : failMessage(r);
}

/** The four stages in order; the current one is marked, the ones before it are done. */
export function StageStrip({ stage, selfReview = true }: { stage: AppraisalStage; selfReview?: boolean }) {
  const stages = selfReview ? STAGES : STAGES.filter((s) => s.value !== "self_review");
  const at = stages.findIndex((s) => s.value === stage);
  return (
    <ol aria-label="Appraisal stages" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {stages.map((s, i) => {
        const done = i < at || stage === "signed_off";
        const current = i === at && stage !== "signed_off";
        return (
          <li
            key={s.value}
            aria-current={current ? "step" : undefined}
            className={cn(
              "flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-[13px]",
              current ? "border-ac-primary bg-ac-primary-soft font-semibold text-ac-primary-soft-fg" : "border-ac-border text-ac-fg-2",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold",
                done ? "bg-ac-success-soft text-ac-success" : current ? "bg-ac-primary text-ac-primary-fg" : "bg-ac-hover text-ac-fg-2",
              )}
            >
              {done ? <Check className="size-3" /> : i + 1}
            </span>
            <span className="truncate">{s.label}</span>
            {done && <span className="sr-only">(done)</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function TextArea({
  label,
  value,
  onChange,
  error,
  disabled,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  disabled?: boolean;
  hint?: string;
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
        maxLength={4200}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hint ? `${id}-h` : "", error ? `${id}-e` : ""].filter(Boolean).join(" ") || undefined}
        className={cn(inputClass, "h-auto min-h-28 resize-y py-2")}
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

/** A problem sentence in an alert box. */
export function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
      {children}
    </p>
  );
}

/** The self-review and the rating with its comments, as the caller may see them. */
export function AppraisalContent({ a, ratingHidden }: { a: Appraisal; ratingHidden: string }) {
  return (
    <div className="grid gap-3 text-[13px]">
      <section className="grid gap-1">
        <h3 className="text-[12px] font-semibold tracking-wide text-ac-muted uppercase">Self-review</h3>
        {a.selfReview ? (
          <p className="break-words whitespace-pre-wrap text-ac-fg">{a.selfReview}</p>
        ) : (
          <p className="text-ac-fg-2">
            {!a.cycle.selfReviewEnabled ? "This cycle asks for no self-review." : a.stage === "self_review" && a.cycle.status === "open" ? "Not written yet." : "No self-review was written."}
          </p>
        )}
      </section>
      <section className="grid gap-1">
        <h3 className="text-[12px] font-semibold tracking-wide text-ac-muted uppercase">Rating</h3>
        {a.rating ? (
          <>
            <p className="text-[15px] font-semibold text-ac-fg">{ratingLine(a.rating.rating, a.rating.label)}</p>
            <p className="break-words whitespace-pre-wrap text-ac-fg">{a.rating.comments}</p>
            {a.rating.ratedBy && <p className="text-[12px] text-ac-muted">Rated by {a.rating.ratedBy}</p>}
          </>
        ) : (
          <p className="text-ac-fg-2">{ratingHidden}</p>
        )}
      </section>
    </div>
  );
}
