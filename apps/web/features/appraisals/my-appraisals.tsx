"use client";
// Appraisals, the employee's own (IMP-183; owner decision 2026-12-16 item 23; PERF-001;
// Appraisals.dc.html's stage strip and self-review card, without its goals and competencies, which
// the owner dropped). The current cycle's appraisal with its stage, the self-review form while it
// waits for one, and the rating with the appraiser's comments once HR has signed it off; earlier
// cycles below. The API shows the rating only after the sign-off.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Send } from "lucide-react";
import { Busy, EmptyState, ErrorState, LoadingRows, StatusPill, buttonClass, cardClass, primaryClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { formatDate, formatDateTime } from "@/features/security/format";
import { longTextError, myAppraisals, saveSelfReviewDraft, stagePill, submitSelfReview, type Appraisal } from "./appraisals-client";
import { AppraisalContent, Problem, StageStrip, TextArea, refusal } from "./appraisal-parts";

/** The words under the rating while the employee may not see it yet. */
function hiddenRating(a: Appraisal): string {
  // Z-39c (KL-168): HR may still sign off a rated appraisal after the cycle closes.
  if (a.cycle.status === "closed" && a.stage !== "hr_review") return "This cycle closed before your appraisal was rated.";
  return "Your rating is shown once HR has signed your appraisal off.";
}

function SelfReviewForm({ api, a, timeZone, onSaved }: { api: ApiClient; a: Appraisal; timeZone: string; onSaved: (a: Appraisal) => void }) {
  const [text, setText] = useState(a.selfReviewDraft?.selfReview ?? "");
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
    const r = await submitSelfReview(api, a.id, text.trim());
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data);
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
      {problem && <Problem>{problem}</Problem>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={primaryClass} disabled={busy || drafting}>
          <Send aria-hidden="true" className="size-4" />
          <Busy busy={busy} label="Submitting…">
            Submit self-review
          </Busy>
        </button>
        <button type="button" className={buttonClass} disabled={busy || drafting} onClick={() => void saveDraft()}>
          <Busy busy={drafting} label="Saving…">
            Save draft
          </Busy>
        </button>
        {savedAt && (
          <span role="status" className="text-[12px] text-ac-muted">
            Draft saved {formatDateTime(savedAt, timeZone)}
          </span>
        )}
      </div>
    </form>
  );
}

function AppraisalCard({ api, a, timeZone, onChanged }: { api: ApiClient; a: Appraisal; timeZone: string; onChanged: () => void }) {
  const pill = stagePill(a.stage);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <section aria-labelledby={`appraisal-${a.id}`} className={cn(cardClass, "grid min-w-0 gap-4 px-5 py-4")}>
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
      <StageStrip stage={a.stage} selfReview={a.cycle.selfReviewEnabled} />
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      {a.canSelfReview ? (
        <SelfReviewForm
          api={api}
          a={a}
          timeZone={timeZone}
          onSaved={() => {
            setMessage("Your self-review is submitted. Your appraiser is told.");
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

export function MyAppraisals({ api, timeZone }: { api: ApiClient; timeZone: string }) {
  const [state, reload] = useLoad(() => myAppraisals(api), [api]);
  if (state.kind === "loading") return <LoadingRows rows={2} label="Loading your appraisals" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const list = state.data.data;
  if (list.length === 0)
    return <EmptyState title="No appraisal yet">When HR opens this year's appraisal cycle, your appraisal appears here.</EmptyState>;
  return (
    <div className="grid gap-4">
      {list.map((a) => (
        <AppraisalCard key={a.id} api={api} a={a} timeZone={timeZone} onChanged={reload} />
      ))}
    </div>
  );
}
