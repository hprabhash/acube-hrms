"use client";
// Appraisals, the employee's own (IMP-183; owner decision 2026-12-16 item 23; PERF-001;
// Appraisals.dc.html's stage strip and self-review card, without its goals and competencies, which
// the owner dropped). The current cycle's appraisal with its stage, the self-review form while it
// waits for one, and the rating with the appraiser's comments once HR has signed it off; earlier
// cycles below. The API shows the rating only after the sign-off.
// The export's layout (UX-E-402, 403, 411 to 413): the header card titled with the cycle's year,
// "Previous reviews" (FileText) and the stage strip with due dates; the appraisal on the left and
// "Your ratings over time" and "Eligibility" (the D-31 facts) on the right; the self-review's
// footer bar with Save draft before Submit.
import { useMemo, useState, type ReactNode } from "react";
import type { ApiClient } from "@acube/api-client";
import { Check, FileText, Send } from "lucide-react";
import { Busy, EmptyState, ErrorState, LoadingRows, PageHeader, StatusPill, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { formatDate, formatDateTime } from "@/features/security/format";
import { todayIn } from "@/features/notifications/notifications-logic";
import { longTextError, myAppraisals, ratingLine, saveSelfReviewDraft, stageCells, stagePill, submitSelfReview, type Appraisal } from "./appraisals-client";
import { AppraisalContent, Problem, RatingChips, StageStrip, TextArea, refusal } from "./appraisal-parts";

const DESCRIPTION = "Your yearly appraisal: your self-review, your manager's rating with comments, and HR's sign-off. No effect on pay.";

/** The words under the rating while the employee may not see it yet. */
function hiddenRating(a: Appraisal): string {
  // Z-39c (KL-168): HR may still sign off a rated appraisal after the cycle closes.
  if (a.cycle.status === "closed" && a.stage !== "hr_review") return "This cycle closed before your appraisal was rated.";
  return "Your rating is shown once HR has signed your appraisal off.";
}

function SelfReviewForm({ api, a, timeZone, onSaved }: { api: ApiClient; a: Appraisal; timeZone: string; onSaved: (a: Appraisal) => void }) {
  const [text, setText] = useState(a.selfReviewDraft?.selfReview ?? "");
  // D-80 (14): an optional score on the cycle's scale, sent with the review.
  const [score, setScore] = useState("");
  const [savedAt, setSavedAt] = useState<string | null>(a.selfReviewDraft?.savedAt ?? null);
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);

  // Z-39c (KL-166): a draft only the employee reads, kept until they submit.
  async function saveDraft() {
    const e = longTextError(text, "self-review");
    setError(e);
    setProblem(null);
    if (e) return;
    setDrafting(true);
    const r = await saveSelfReviewDraft(api, a.id, text.trim());
    setDrafting(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return setSavedAt(r.data.savedAt);
    if (r.kind === "invalid") return setError("Write your self-review in 1 to 4,000 characters.");
    setProblem(refusal(r));
  }

  async function submit() {
    const e = longTextError(text, "self-review");
    setError(e);
    setProblem(null);
    if (e) return;
    setBusy(true);
    const r = await submitSelfReview(api, a.id, text.trim(), score ? Number(score) : undefined);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "invalid" && r.fields.selfScore) return setProblem("Choose a score on the cycle's scale.");
    if (r.kind === "invalid") return setError("Write your self-review in 1 to 4,000 characters.");
    setProblem(refusal(r));
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <TextArea
        label="Your self-review"
        value={text}
        disabled={busy || drafting}
        error={error}
        onChange={setText}
        hint={`What went well this year, and what you would do differently. Save a draft as often as you like; only you can read it. You submit it once${a.cycle.selfReviewDue ? `; due ${dayLabel(a.cycle.selfReviewDue)}` : ""}.`}
      />
      <RatingChips
        labels={a.cycle.ratingLabels}
        value={score}
        disabled={busy || drafting}
        onChange={setScore}
        label="Your score (optional)"
        empty="No score"
        hint="On the cycle's scale. Your appraiser sees it beside your self-review. It does not change your rating."
      />
      {problem && <Problem>{problem}</Problem>}
      {/* The footer bar (L1157-1160): the note, then Save draft and Submit on the right. */}
      <div className="-mx-5 -mb-4 flex flex-wrap items-center justify-end gap-2 border-t border-ac-border bg-ac-surface-2 px-5 py-3.5">
        <span className="min-w-0 flex-1 basis-[200px] self-center text-[12px] text-ac-muted">
          {savedAt ? (
            <span role="status">Draft saved {formatDateTime(savedAt, timeZone)}</span>
          ) : (
            "Only you can read a draft."
          )}
        </span>
        <button type="button" className={cn(buttonClass, "border-ac-border-strong")} disabled={busy || drafting} onClick={() => void saveDraft()}>
          <Busy busy={drafting} label="Saving…">
            Save draft
          </Busy>
        </button>
        <button type="submit" className={primaryClass} disabled={busy || drafting}>
          <Send aria-hidden="true" className="size-4" />
          <Busy busy={busy} label="Submitting…">
            Submit self-review
          </Busy>
        </button>
      </div>
    </form>
  );
}

function AppraisalCard({ api, a, timeZone, onChanged }: { api: ApiClient; a: Appraisal; timeZone: string; onChanged: () => void }) {
  const pill = stagePill(a.stage);
  return (
    <section aria-labelledby={`appraisal-${a.id}`} className={cn(cardClass, "grid min-w-0 gap-4 overflow-hidden px-5 py-4")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <h2 id={`appraisal-${a.id}`} className="text-[16px] font-semibold text-ac-fg">
            Appraisal {a.cycle.year}
          </h2>
          <p className="text-[12px] text-ac-muted">
            {dayLabel(a.cycle.periodStart)} to {dayLabel(a.cycle.periodEnd)}
            {a.appraiser ? ` · Appraiser ${a.appraiser.name}` : " · HR will name your appraiser"}
          </p>
        </div>
        <StatusPill status={pill.status} label={pill.label} />
      </div>
      {a.canSelfReview ? (
        <SelfReviewForm
          api={api}
          a={a}
          timeZone={timeZone}
          onSaved={() => {
            toasts.success({ title: "Self-review submitted", description: "Your self-review is submitted. Your appraiser is told." });
            onChanged();
          }}
        />
      ) : (
        <AppraisalContent a={a} ratingHidden={hiddenRating(a)} />
      )}
      {a.signedOffAt && (
        <p className="text-[12px] text-ac-muted">
          Signed off {formatDate(a.signedOffAt, timeZone)}
          {a.signedOffBy ? ` by ${a.signedOffBy}` : ""}. Appraisals have no effect on pay.
        </p>
      )}
    </section>
  );
}

/** A side card (`np21` right column, L1164-1165). */
function SideCard({ title, children }: { title: string; children: ReactNode }) {
  const id = title.toLowerCase().replace(/\W+/g, "-");
  return (
    <section aria-labelledby={`side-${id}`} className={cn(cardClass, "flex min-w-0 flex-col gap-3.5 px-5 py-[18px]")}>
      <h2 id={`side-${id}`} className="text-[15px] leading-[22px] font-semibold text-ac-fg">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** "Your ratings over time" (L1164): one bar per signed-off cycle, its height the rating on the scale. */
function RatingsOverTime({ list }: { list: readonly Appraisal[] }) {
  const rated = list.filter((a) => a.stage === "signed_off" && a.rating).reverse();
  if (rated.length === 0) return <p className="text-[13px] text-ac-muted">Your ratings appear here once HR signs your appraisals off.</p>;
  return (
    <div role="img" aria-label={`Final ratings: ${rated.map((a) => `${ratingLine(a.rating!.rating, a.rating!.label)} in ${a.cycle.year}`).join(", ")}`} className="flex h-[120px] gap-1.5">
      {rated.map((a) => (
        <div key={a.id} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1.5">
          <div className="flex w-full flex-1 items-end justify-center">
            <span className="block w-7 rounded-t-[4px] bg-ac-c2" style={{ height: `${Math.round((a.rating!.rating / a.cycle.ratingLabels.length) * 100)}%` }} />
          </div>
          <span className="text-[12px] font-semibold text-ac-fg tabular-nums">{a.rating!.rating}</span>
          <span className="text-[11px] text-ac-muted tabular-nums">{a.cycle.year}</span>
        </div>
      ))}
    </div>
  );
}

/** "Eligibility" (L1165): the D-31 facts that put this person in the cycle. */
function Eligibility({ a }: { a: Appraisal }) {
  const facts = [
    `You are in the ${a.cycle.year} cycle.`,
    a.cycle.minServiceDays > 0 ? `At least ${a.cycle.minServiceDays} days' service by ${dayLabel(a.cycle.periodEnd)}.` : null,
    a.onProbation ? "On probation: you are appraised as usual, marked probation." : null,
    a.appraiser ? `${a.appraiser.name} rates your appraisal.` : "HR will name your appraiser.",
  ].filter((f): f is string => !!f);
  return (
    <ul className="flex flex-col gap-2.5 text-[13px]">
      {facts.map((f) => (
        <li key={f} className="flex items-start gap-2">
          <Check aria-hidden="true" className="mt-px size-3.5 shrink-0 text-ac-success" strokeWidth={2.25} />
          <span className="min-w-0 text-ac-fg-2">{f}</span>
        </li>
      ))}
    </ul>
  );
}

export function MyAppraisals({ api, timeZone, tabs }: { api: ApiClient; timeZone: string; /** The page's tab strip, along the header card's edge. */ tabs?: ReactNode }) {
  const [state, reload] = useLoad(() => myAppraisals(api), [api]);
  const today = useMemo(() => todayIn(timeZone), [timeZone]);
  const list = state.kind === "ok" ? state.data.data : [];
  const current = list[0];
  const earlier = list.slice(1);
  const header = (
    <PageHeader
      title={current ? `Appraisal · ${current.cycle.year}` : "Appraisals"}
      description={DESCRIPTION}
      actions={
        earlier.length > 0 && (
          <a href="#previous-reviews" className={buttonClass}>
            <FileText aria-hidden="true" className="size-4" />
            Previous reviews
          </a>
        )
      }
      stats={current && <StageStrip cells={stageCells({ cycle: current.cycle, today, stage: current.stage })} />}
      tabs={tabs}
    />
  );
  let body: ReactNode;
  if (state.kind === "loading") body = <LoadingRows rows={2} label="Loading your appraisals" />;
  else if (state.kind !== "ok") body = <ErrorState message={failMessage(state)} onRetry={reload} />;
  else if (!current) body = <EmptyState title="No appraisal yet">When HR opens this year&apos;s appraisal cycle, your appraisal appears here.</EmptyState>;
  else
    body = (
      <>
        <div className="grid items-start gap-5 min-[1101px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <AppraisalCard api={api} a={current} timeZone={timeZone} onChanged={reload} />
          <div className="flex min-w-0 flex-col gap-5">
            <SideCard title="Your ratings over time">
              <RatingsOverTime list={list} />
            </SideCard>
            <SideCard title="Eligibility">
              <Eligibility a={current} />
            </SideCard>
          </div>
        </div>
        {earlier.length > 0 && (
          <section id="previous-reviews" aria-labelledby="previous-reviews-h" className="grid scroll-mt-24 gap-4">
            <h2 id="previous-reviews-h" className="text-[15px] font-semibold text-ac-fg">
              Previous reviews
            </h2>
            {earlier.map((a) => (
              <AppraisalCard key={a.id} api={api} a={a} timeZone={timeZone} onChanged={reload} />
            ))}
          </section>
        )}
      </>
    );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {header}
      {body}
    </div>
  );
}
