"use client";
// Parts the appraisal screens share (IMP-183): the stage strip of the design export's Appraisals
// header card, the rating chips, a long-text field, the rating with its comments, and one sentence
// for a refusal.
import { useId } from "react";
import { Calendar, Check, CircleAlert } from "lucide-react";
import { inputClass } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { failMessage, type Fail } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { CONFLICTS, STAGES, ratingLine, type Appraisal, type AppraisalStage, type StageCell } from "./appraisals-client";

/** One sentence for a refusal on these pages. */
export function refusal(r: Fail): string {
  return r.kind === "conflict" && r.code && CONFLICTS[r.code] ? CONFLICTS[r.code]! : failMessage(r);
}

/**
 * The stage strip of the header card (`.ap-st` L1129-1133, CSS L870-893): four columns (two below
 * 900px), each with a 4px track filled to its progress, a 28px numbered node, the stage and a line
 * under it, the due date with a calendar icon and a state pill (Done, "N days left", Not started).
 * Drawn along the header card's lower edge (PageHeader's `stats`).
 */
export function StageStrip({ cells }: { cells: StageCell[] }) {
  return (
    <ol aria-label="Appraisal stages" className="grid grid-cols-2 border-t border-ac-border min-[901px]:grid-cols-4">
      {cells.map((s, i) => {
        const done = s.state === "done";
        const now = s.state === "now";
        return (
          <li
            key={s.value}
            aria-current={now ? "step" : undefined}
            className={cn(
              "relative flex min-w-0 flex-col gap-2.5 border-ac-border px-[18px] pb-4 [&:nth-child(n+2)]:border-l max-[900px]:[&:nth-child(3)]:border-l-0 max-[900px]:[&:nth-child(n+3)]:border-t",
              now && "bg-linear-to-b from-ac-primary/[.07] to-transparent to-70%",
            )}
          >
            <span aria-hidden="true" className="-mx-[18px] mb-1.5 block h-1 bg-ac-surface-2">
              <i className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full", done ? "bg-ac-success" : now ? "bg-ac-primary" : "bg-ac-border-strong")} style={{ width: `${s.progress}%` }} />
            </span>
            <span className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-full border-2 text-[12px] font-bold",
                  done
                    ? "border-ac-success bg-ac-success text-white"
                    : now
                      ? "border-ac-primary bg-ac-primary text-ac-primary-fg shadow-[0_0_0_4px_color-mix(in_srgb,var(--ac-primary)_18%,transparent)]"
                      : "border-ac-border-strong bg-ac-card text-ac-muted",
                )}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-semibold text-ac-fg">{s.label}</span>
                <span className="mt-px block text-[12px] text-ac-muted">{s.sub}</span>
              </span>
            </span>
            <span className="flex flex-wrap items-center justify-between gap-2 pl-[38px]">
              <span className="inline-flex items-center gap-[5px] text-[12px] text-ac-fg-2">
                <Calendar aria-hidden="true" className="size-3.5 text-ac-muted" strokeWidth={1.75} />
                {s.due ? `By ${dayLabel(s.due)}` : "No due date"}
              </span>
              <span
                className={cn(
                  "inline-flex h-5 items-center rounded-full px-2 text-[11px] font-semibold whitespace-nowrap",
                  done ? "bg-ac-success-soft text-ac-success" : now ? "bg-ac-primary-soft text-ac-primary-soft-fg" : "bg-ac-surface-2 text-ac-muted",
                )}
              >
                {s.words}
              </span>
            </span>
            {done && <span className="sr-only">(done)</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** One appraisal's stages as a compact row of steps, for a dialog where the header's strip is not. */
export function StageSteps({ stage, selfReview = true }: { stage: AppraisalStage; selfReview?: boolean }) {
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

/**
 * The overall rating as chips (`.rate` CSS L840-843, the rate drawer's "Overall rating" choice
 * L2770): one 30px chip per point of the cycle's scale, a radio group with the label as its name.
 */
export function RatingChips({
  labels,
  value,
  onChange,
  error,
  disabled,
  label = "Overall rating",
  empty = "Choose a rating",
  hint,
}: {
  labels: readonly string[];
  value: string;
  onChange: (v: string) => void;
  error?: string;
  disabled?: boolean;
  /** The group's name and what it says before a choice; the self score (D-80 (14)) is "No score". */
  label?: string;
  empty?: string;
  hint?: string;
}) {
  const id = useId();
  const picked = value ? labels[Number(value) - 1] : undefined;
  return (
    <div className="grid gap-1.5">
      <span id={`${id}-l`} className="text-[13px] text-ac-fg">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <RadioGroup
          aria-labelledby={`${id}-l`}
          aria-describedby={error ? `${id}-e` : undefined}
          aria-invalid={error ? true : undefined}
          className="inline-flex gap-1"
        >
          {labels.map((l, i) => {
            const v = String(i + 1);
            const on = value === v;
            return (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={ratingLine(i + 1, l)}
                title={l}
                disabled={disabled}
                onClick={() => onChange(v)}
                className={cn(
                  "grid size-[30px] place-items-center rounded-[7px] border text-[13px] font-semibold tabular-nums outline-none ac-hit transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-60",
                  on ? "border-ac-primary bg-ac-primary text-ac-primary-fg" : "border-ac-border-strong bg-ac-card text-ac-fg-2 hover:border-ac-primary hover:text-ac-fg",
                )}
              >
                {v}
              </button>
            );
          })}
        </RadioGroup>
        <span className="text-[12px] text-ac-fg-2">{picked ?? empty}</span>
      </div>
      {hint && <p className="text-[12px] text-ac-muted">{hint}</p>}
      {error && (
        <p id={`${id}-e`} className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </div>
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
          <>
            <p className="break-words whitespace-pre-wrap text-ac-fg">{a.selfReview}</p>
            {/* D-80 (14): the employee's own score, given with the review; never the rating. */}
            {a.selfScore && <p className="text-[12px] text-ac-fg-2">{`Self score: ${ratingLine(a.selfScore, a.cycle.ratingLabels[a.selfScore - 1] ?? "")}`}</p>}
          </>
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
