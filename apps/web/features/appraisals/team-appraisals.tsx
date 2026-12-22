"use client";
// Appraisals, the appraiser's (IMP-183; Appraisals.dc.html's "Your team's reviews" table, without its
// goals and calibration, which the owner dropped). The appraisals the caller rates: each report's
// stage, their self-review, and the rating dialog on the cycle's scale with comments, changeable until
// HR signs off. Ratings have no effect on pay.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Star } from "lucide-react";
import { EmptyState, ErrorState, FormDialog, LoadingRows, SelectField, StatusPill, buttonClass, cardClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { longTextError, rateAppraisal, ratingLine, ratingOptions, stagePill, teamAppraisals, type Appraisal } from "./appraisals-client";
import { AppraisalContent, TextArea, refusal } from "./appraisal-parts";

function RateDialog({ api, a, onOpenChange, onSaved }: { api: ApiClient; a: Appraisal; onOpenChange: (o: boolean) => void; onSaved: (a: Appraisal) => void }) {
  const [rating, setRating] = useState(a.rating ? String(a.rating.rating) : "");
  const [comments, setComments] = useState(a.rating?.comments ?? "");
  const [errors, setErrors] = useState<{ rating?: string; comments?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e = { rating: rating ? undefined : "Choose a rating.", comments: longTextError(comments, "comments") };
    setErrors(e);
    setProblem(null);
    if (e.rating || e.comments) return;
    setBusy(true);
    const r = await rateAppraisal(api, a.id, Number(rating), comments.trim());
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(r.data);
    if (r.kind === "invalid")
      return setErrors({ rating: r.fields.rating ? "Choose a rating on the cycle's scale." : undefined, comments: r.fields.comments ? "Write comments of 1 to 4,000 characters." : undefined });
    setProblem(refusal(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={`${a.rating ? "Change the rating" : "Rate"}: ${a.employee.name}`}
      description={`Appraisal ${a.cycle.year}. HR signs it off next; ${a.employee.name.split(" ")[0]} sees the rating and your comments after that. No effect on pay.`}
      submitLabel={a.rating ? "Save rating" : "Submit rating"}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-1 rounded-lg border border-ac-border px-3 py-2 text-[13px]">
        <span className="text-[12px] font-semibold tracking-wide text-ac-muted uppercase">Self-review</span>
        <span className="max-h-40 overflow-y-auto break-words whitespace-pre-wrap text-ac-fg">{a.selfReview ?? "No self-review was written."}</span>
      </div>
      <SelectField
        label="Rating"
        value={rating}
        error={errors.rating}
        disabled={busy}
        options={[{ value: "", label: "Choose a rating" }, ...ratingOptions(a.cycle.ratingLabels)]}
        onChange={(e) => setRating(e.target.value)}
      />
      <TextArea label="Comments" value={comments} error={errors.comments} disabled={busy} onChange={setComments} hint="Shown to the employee after HR signs off." />
    </FormDialog>
  );
}

export function TeamAppraisals({ api }: { api: ApiClient }) {
  const [state, reload] = useLoad(() => teamAppraisals(api), [api]);
  const [rating, setRating] = useState<Appraisal | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (state.kind === "loading") return <LoadingRows rows={3} label="Loading your team's appraisals" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const list = state.data.data;
  if (list.length === 0) return <EmptyState title="No appraisals to rate">When an appraisal cycle is open, the people you appraise appear here.</EmptyState>;
  const waiting = list.filter((a) => a.canRate && !a.rating).length;
  const shown = list.find((a) => a.id === viewing) ?? null;
  return (
    <section aria-labelledby="team-reviews-h" className={cn(cardClass, "grid min-w-0 gap-3 px-5 py-4")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="team-reviews-h" className="text-[15px] font-semibold text-ac-fg">
          Your team&apos;s reviews
        </h2>
        <p role="status" className="text-[13px] text-ac-fg-2">
          {waiting === 0 ? "Nothing waiting for your rating" : `${waiting} waiting for your rating`}
        </p>
      </div>
      {message && (
        <p role="status" className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg">
          {message}
        </p>
      )}
      <div role="region" aria-label="Team appraisals table" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
        <table className="w-full min-w-[640px] text-left text-[13px]">
          <thead className="text-[12px] text-ac-muted">
            <tr className="border-b border-ac-border">
              <th scope="col" className="py-2 pr-3 font-medium">Employee</th>
              <th scope="col" className="py-2 pr-3 font-medium">Cycle</th>
              <th scope="col" className="py-2 pr-3 font-medium">Stage</th>
              <th scope="col" className="py-2 pr-3 font-medium">Your rating</th>
              <th scope="col" className="py-2 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.map((a) => {
              const pill = stagePill(a.stage);
              return (
                <tr key={a.id} className="border-b border-ac-border last:border-0">
                  <td className="py-2 pr-3">
                    <span className="font-medium text-ac-fg">{a.employee.name}</span> <span className="text-ac-muted">{a.employee.employeeCode}</span>
                    {a.onProbation && (
                      <>
                        {" "}
                        <StatusPill status="pending" label="Probation" />
                      </>
                    )}
                    {a.employee.department && <span className="block text-[12px] text-ac-muted">{a.employee.department}</span>}
                  </td>
                  <td className="py-2 pr-3 text-ac-fg-2">
                    {a.cycle.year}
                    {a.cycle.status === "open" ? ` · ratings due ${dayLabel(a.cycle.managerReviewDue)}` : " · closed"}
                  </td>
                  <td className="py-2 pr-3">
                    <StatusPill status={pill.status} label={pill.label} />
                  </td>
                  <td className="py-2 pr-3 text-ac-fg-2">{a.rating ? ratingLine(a.rating.rating, a.rating.label) : "—"}</td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <span className="inline-flex gap-2">
                      <button
                        type="button"
                        className={buttonClass}
                        aria-label={`View ${a.employee.name}`}
                        aria-pressed={viewing === a.id}
                        onClick={() => setViewing(viewing === a.id ? null : a.id)}
                      >
                        {viewing === a.id ? "Hide" : "View"}
                      </button>
                      {a.canRate && (
                        <button type="button" className={buttonClass} aria-label={`${a.rating ? "Change rating" : "Rate"} ${a.employee.name}`} onClick={() => setRating(a)}>
                          <Star aria-hidden="true" className="size-4" />
                          {a.rating ? "Change rating" : "Rate"}
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {shown && (
        <section aria-label={`${shown.employee.name}'s appraisal`} className="rounded-lg border border-ac-border px-4 py-3">
          {!shown.cycle.selfReviewEnabled || shown.selfReview || shown.stage !== "self_review" ? null : (
            <p className="mb-2 text-[12px] text-ac-muted">
              {shown.canRate ? "The self-review is past due: you may rate without it." : `The self-review is due ${shown.cycle.selfReviewDue ? dayLabel(shown.cycle.selfReviewDue) : "soon"}.`}
            </p>
          )}
          <AppraisalContent a={shown} ratingHidden="Not rated yet." />
        </section>
      )}
      {rating && (
        <RateDialog
          api={api}
          a={rating}
          onOpenChange={(o) => !o && setRating(null)}
          onSaved={(a) => {
            setRating(null);
            setMessage(`Your rating of ${a.employee.name} is saved. HR signs it off next.`);
            reload();
          }}
        />
      )}
    </section>
  );
}
