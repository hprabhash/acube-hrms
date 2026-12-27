"use client";
// Appraisals, the appraiser's (IMP-183; Appraisals.dc.html's "Your team's reviews" table, without its
// goals and calibration, which the owner dropped). The appraisals the caller rates: each report's
// stage, their self-review, and the rating dialog on the cycle's scale with comments, changeable until
// HR signs off. Ratings have no effect on pay.
// The export's layout (UX-E-403, 408 to 410, 413): the header card "Team appraisals" with the stage
// strip of the open cycle; the table's toolbar with "Search team", the To review / All segment
// (To review first when anyone waits) and a self-review filter; the columns Employee (avatar),
// Self-review, Your rating and Status with the design's header row; the overall rating as chips.
// Sort (L1178; UX-E-408) orders the list by cycle (the API's order: the newest first), employee,
// the caller's rating (not rated last) or status; the foot pages it 25 at a time, since the list
// holds every cycle the caller appraised in.
// Not drawn: "Remind pending" (the API reminds from HR's cycle page only) and "Recommend for
// promotion" (outside the owner's simple appraisal).
import { useMemo, useState, type ReactNode } from "react";
import type { ApiClient } from "@acube/api-client";
import { Mail, Search, Star } from "lucide-react";
import { Busy, EmptyState, ErrorState, FormDialog, LoadingRows, PageHeader, StatusPill, buttonClass, cardClass, inputClass } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { SortMenu, type SortValue } from "@/components/app/sort-menu";
import { TableFoot, pageOf } from "@/features/assets/table-parts";
import { Avatar } from "@/features/helpdesk/helpdesk-parts";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { dayLabel } from "@/features/policy-settings/policy-settings-logic";
import { countStages, longTextError, rateAppraisal, ratingLine, remindTeamSelfReviews, stageCells, teamAppraisals, type Appraisal } from "./appraisals-client";
import { AppraisalContent, RatingChips, StageStrip, TextArea, refusal } from "./appraisal-parts";

const DESCRIPTION = "Rate the people you appraise on the cycle's scale, with comments. HR signs each one off; ratings have no effect on pay.";
const TONE = {
  ok: "bg-ac-success-soft text-ac-success",
  warn: "bg-ac-warning-soft text-ac-warning",
  neu: "bg-ac-surface-2 text-ac-fg-2",
} as const;
type BadgeTone = keyof typeof TONE;

function Badge({ tone, children }: { tone: BadgeTone; children: ReactNode }) {
  return <span className={cn("inline-flex h-[22px] items-center rounded px-2 text-[12px] font-medium whitespace-nowrap", TONE[tone])}>{children}</span>;
}

type SelfState = "submitted" | "not_submitted" | "not_written" | "not_asked";
const SELF_WORDS: Record<SelfState, [string, BadgeTone]> = {
  submitted: ["Submitted", "ok"],
  not_submitted: ["Not submitted", "warn"],
  not_written: ["Not written", "neu"],
  not_asked: ["Not asked", "neu"],
};
/** The self-review's state as the appraiser sees it (a draft is the employee's alone). */
function selfState(a: Appraisal): SelfState {
  if (!a.cycle.selfReviewEnabled) return "not_asked";
  if (a.selfReview || a.selfSubmittedAt) return "submitted";
  return a.stage === "self_review" ? "not_submitted" : "not_written";
}
/** The appraisal's state for the appraiser (script L2744). */
function statusWords(a: Appraisal): [string, BadgeTone] {
  if (a.stage === "signed_off") return ["Signed off", "ok"];
  if (a.rating) return ["Rated", "ok"];
  if (a.canRate) return ["Needs your rating", "warn"];
  return ["Waiting", "neu"];
}
const toReview = (a: Appraisal) => a.canRate && !a.rating;

const SORTS = [
  { value: "cycle", label: "Cycle" },
  { value: "employee", label: "Employee" },
  { value: "rating", label: "Your rating" },
  { value: "status", label: "Status" },
];
// Status in the order the appraiser works through it.
const STATUS_RANK: Record<string, number> = { "Needs your rating": 0, Waiting: 1, Rated: 2, "Signed off": 3 };
/** The list in the chosen order. Ties keep the API's order (open cycles first, then by name), and an
 * appraisal with no rating stays after the rated ones in either direction. */
function sortTeam(list: readonly Appraisal[], sort: SortValue): Appraisal[] {
  const dir = sort.dir === "asc" ? 1 : -1;
  const cmp = (a: Appraisal, b: Appraisal): number => {
    if (sort.by === "employee") return dir * a.employee.name.localeCompare(b.employee.name);
    if (sort.by === "rating") {
      if (!a.rating || !b.rating) return a.rating ? -1 : b.rating ? 1 : 0;
      return dir * (a.rating.rating - b.rating.rating);
    }
    if (sort.by === "status") return dir * ((STATUS_RANK[statusWords(a)[0]] ?? 0) - (STATUS_RANK[statusWords(b)[0]] ?? 0));
    return dir * (a.cycle.year - b.cycle.year);
  };
  return [...list].sort(cmp);
}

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
        {a.selfScore && <span className="text-[12px] text-ac-fg-2">{`Their score: ${ratingLine(a.selfScore, a.cycle.ratingLabels[a.selfScore - 1] ?? "")}`}</span>}
      </div>
      <RatingChips labels={a.cycle.ratingLabels} value={rating} error={errors.rating} disabled={busy} onChange={setRating} />
      <TextArea label="Comments" value={comments} error={errors.comments} disabled={busy} onChange={setComments} hint="Shown to the employee after HR signs off." />
    </FormDialog>
  );
}

export function TeamAppraisals({ api, today = "", tabs }: { api: ApiClient; today?: string; /** The page's tab strip. */ tabs?: ReactNode }) {
  const [state, reload] = useLoad(() => teamAppraisals(api), [api]);
  const [rating, setRating] = useState<Appraisal | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [seg, setSeg] = useState<"todo" | "all" | null>(null);
  const [self, setSelf] = useState<SelfState | "">("");
  const [sort, setSort] = useState<SortValue>({ by: "cycle", dir: "desc" });
  const [page, setPage] = useState(0);
  const list = useMemo(() => (state.kind === "ok" ? state.data.data : []), [state]);
  const open = list.find((a) => a.cycle.status === "open")?.cycle ?? list[0]?.cycle;
  // UX-E-413 (L2737; D-80 (7)): "Remind pending" tells those whose self-review waits in an open cycle, once a day each.
  const [reminding, setReminding] = useState(false);
  const pending = [...new Set(list.filter((a) => a.cycle.status === "open" && a.stage === "self_review").map((a) => a.employee.employeeId))];
  async function remindPending() {
    setReminding(true);
    const r = await remindTeamSelfReviews(api, pending);
    setReminding(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return void toasts.error({ title: "Couldn't send the reminders", description: refusal(r) });
    // No Undo: a reminder is a notification already sent (D-68).
    const n = r.data.reminded;
    if (n === 0) return void toasts.success({ title: "Already reminded today", description: "They were reminded today already. One reminder a day." });
    toasts.success({
      title: "Reminders sent",
      description: `${n} ${n === 1 ? "person was" : "people were"} reminded in the app and by email.${r.data.alreadyToday > 0 ? ` ${r.data.alreadyToday} had been reminded today already.` : ""}`,
    });
  }
  const header = (
    <PageHeader
      title="Team appraisals"
      description={DESCRIPTION}
      actions={
        pending.length > 0 && (
          <button type="button" className={buttonClass} disabled={reminding} onClick={() => void remindPending()}>
            <Busy busy={reminding} label="Reminding…" icon={Mail}>
              Remind pending ({pending.length})
            </Busy>
          </button>
        )
      }
      stats={open && <StageStrip cells={stageCells({ cycle: open, today, counts: countStages(list.filter((a) => a.cycle.id === open.id)) })} />}
      tabs={tabs}
    />
  );
  let body: ReactNode;
  if (state.kind === "loading") body = <LoadingRows rows={3} label="Loading your team's appraisals" />;
  else if (state.kind !== "ok") body = <ErrorState message={failMessage(state)} onRetry={reload} />;
  else if (list.length === 0) body = <EmptyState title="No appraisals to rate">When an appraisal cycle is open, the people you appraise appear here.</EmptyState>;
  else {
    const waiting = list.filter(toReview).length;
    // To review first while anyone waits for the caller's rating (L1170-1196), else everyone.
    const segment = seg ?? (waiting > 0 ? "todo" : "all");
    const needle = q.trim().toLowerCase();
    const matching = sortTeam(
      list.filter(
        (a) =>
          (segment === "all" || toReview(a)) &&
          (!self || selfState(a) === self) &&
          (!needle || `${a.employee.name} ${a.employee.employeeCode} ${a.employee.department ?? ""}`.toLowerCase().includes(needle)),
      ),
      sort,
    );
    const paged = pageOf(matching, page);
    const shown = paged.rows;
    const seen = list.find((a) => a.id === viewing) ?? null;
    const th = "px-3 py-2.5 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase";
    body = (
      <section aria-labelledby="team-reviews-h" className={cn(cardClass, "grid min-w-0 overflow-hidden")}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-3.5">
          <h2 id="team-reviews-h" className="text-[15px] font-semibold text-ac-fg">
            Your team&apos;s reviews
          </h2>
          <p role="status" className="text-[13px] text-ac-fg-2">
            {waiting === 0 ? "Nothing waiting for your rating" : `${waiting} waiting for your rating`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <span className="relative max-[720px]:w-full">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ac-muted" />
            <input
              type="search"
              aria-label="Search team"
              placeholder="Search team"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(0);
              }}
              className={cn(inputClass, "h-8 w-[250px] max-w-full pl-8 text-[13px] max-[720px]:w-full")}
            />
          </span>
          <label className="sr-only" htmlFor="team-self-filter">
            Self-review
          </label>
          <select id="team-self-filter" value={self} onChange={(e) => {
              setSelf(e.target.value as SelfState | "");
              setPage(0);
            }}
            className={cn(inputClass, "h-8 w-auto max-w-full text-[13px]")}
          >
            <option value="">Any self-review</option>
            {(Object.keys(SELF_WORDS) as SelfState[]).map((k) => (
              <option key={k} value={k}>
                {`Self-review: ${SELF_WORDS[k][0]} (${list.filter((a) => selfState(a) === k).length})`}
              </option>
            ))}
          </select>
          <SortMenu
            options={SORTS}
            value={sort}
            onChange={(v) => {
              setSort(v);
              setPage(0);
            }}
          />
          <RadioGroup aria-label="Show" className="ml-auto flex gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5 max-[720px]:ml-0">
            {(
              [
                ["todo", "To review", waiting],
                ["all", "All", list.length],
              ] as const
            ).map(([k, words, n]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={segment === k}
                onClick={() => {
                  setSeg(k);
                  setPage(0);
                }}
                className={cn(
                  "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] text-ac-fg-2 outline-none ac-hit hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  segment === k && "bg-ac-card font-semibold text-ac-fg shadow-xs",
                )}
              >
                {words}
                <span className="text-[11px] text-ac-muted tabular-nums">{n}</span>
              </button>
            ))}
          </RadioGroup>
        </div>
        <div role="region" aria-label="Team appraisals table" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead>
              <tr className="border-y border-ac-border bg-ac-surface-2">
                <th scope="col" className={cn(th, "pl-4")}>
                  Employee
                </th>
                <th scope="col" className={th}>
                  Self-review
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  Self score
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  Your rating
                </th>
                <th scope="col" className={th}>
                  Status
                </th>
                <th scope="col" className={cn(th, "pr-4")}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[13px] text-ac-muted">
                    {segment === "todo" && !needle && !self ? "Nobody is waiting for your rating." : "Nothing matches."}
                  </td>
                </tr>
              )}
              {shown.map((a) => {
                const [selfWord, selfTone] = SELF_WORDS[selfState(a)];
                const [word, tone] = statusWords(a);
                return (
                  <tr key={a.id} className="border-b border-ac-border last:border-0">
                    <td className="py-2.5 pr-3 pl-4">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={a.employee.name} />
                        <span className="grid min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-ac-fg">{a.employee.name}</span>
                            {a.onProbation && <StatusPill status="pending" label="Probation" />}
                          </span>
                          <span className="truncate text-[12px] text-ac-muted">
                            {[a.employee.employeeCode, a.employee.department, `${a.cycle.year}${a.cycle.status === "open" ? ` · ratings due ${dayLabel(a.cycle.managerReviewDue)}` : " · closed"}`].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={selfTone}>{selfWord}</Badge>
                    </td>
                    {/* D-80 (14): the employee's own score; never the rating. */}
                    <td className="px-3 py-2.5 text-right text-ac-fg-2 tabular-nums">{a.selfScore ? ratingLine(a.selfScore, a.cycle.ratingLabels[a.selfScore - 1] ?? "") : "—"}</td>
                    <td className="px-3 py-2.5 text-right text-ac-fg-2 tabular-nums">{a.rating ? ratingLine(a.rating.rating, a.rating.label) : "—"}</td>
                    <td className="px-3 py-2.5">
                      <Badge tone={tone}>{word}</Badge>
                    </td>
                    <td className="py-2.5 pr-4 pl-3 text-right whitespace-nowrap">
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
        {matching.length > 0 && <TableFoot shown={shown.length} total={matching.length} at={paged.at} pages={paged.pages} onPage={setPage} />}
        {seen && (
          <section aria-label={`${seen.employee.name}'s appraisal`} className="m-4 rounded-lg border border-ac-border px-4 py-3">
            {!seen.cycle.selfReviewEnabled || seen.selfReview || seen.stage !== "self_review" ? null : (
              <p className="mb-2 text-[12px] text-ac-muted">
                {seen.canRate ? "The self-review is past due: you may rate without it." : `The self-review is due ${seen.cycle.selfReviewDue ? dayLabel(seen.cycle.selfReviewDue) : "soon"}.`}
              </p>
            )}
            <AppraisalContent a={seen} ratingHidden="Not rated yet." />
          </section>
        )}
      </section>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {header}
      {body}
      {rating && (
        <RateDialog
          api={api}
          a={rating}
          onOpenChange={(o) => !o && setRating(null)}
          onSaved={(a) => {
            setRating(null);
            toasts.success({ title: "Rating saved", description: `Your rating of ${a.employee.name} is saved. HR signs it off next.` });
            reload();
          }}
        />
      )}
    </div>
  );
}
