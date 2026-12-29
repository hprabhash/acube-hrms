"use client";

// The maternity benefits notice (Z-29b; KL-123; owner decision 2026-12-16 F3): the company's
// maternity benefits as its leave policy sets them, which every employee reads and a joiner reads
// during onboarding (Maternity Benefit Act 1961 s.11A, carried into the Code on Social Security
// 2020). The nursing breaks (s.66) and the creche (s.67) are the Code's; the values are provisional.
import type { ApiClient } from "@acube/api-client";
import { ChevronRight } from "lucide-react";
import { ErrorState, LoadingRows, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { money } from "@/features/payroll/payroll-logic";
import { maternityBenefits, type MaternityBenefitsNotice } from "./leave-client";

const weeks = (n: number) => `${n} week${n === 1 ? "" : "s"}`;

function rows(n: MaternityBenefitsNotice): [string, string][] {
  return [
    ["Maternity leave", `${weeks(n.maternityWeeks)} with fewer than two surviving children; ${weeks(n.maternityWeeksTwoOrMoreChildren)} with two or more.`],
    ["Adoption", `${weeks(n.maternityWeeksAdoption)} for adopting a child below three months, or for a commissioning mother.`],
    ["Who is eligible", `${n.maternityEligibilityDays} days worked in the 12 months before the expected delivery.`],
    ["Miscarriage", `${weeks(n.miscarriageWeeks)} of leave.`],
    ["Tubectomy", `${weeks(n.tubectomyWeeks)} of leave.`],
    ["Illness from pregnancy", `Up to ${n.pregnancyIllnessMonths} month${n.pregnancyIllnessMonths === 1 ? "" : "s"} more leave.`],
    [
      "Medical bonus",
      n.medicalBonusPaid
        ? `${money(n.medicalBonus)}, paid with the salary of the month your maternity leave starts.`
        : "Not paid: the company provides pre-natal and post-natal care free of charge.",
    ],
    ["Nursing breaks", "Two nursing breaks a day, besides your rest interval, until your child is 15 months old, after you return to work."],
    ["Creche", "Where the establishment has 50 or more employees, a creche, which you may visit four times a day. Ask HR about the company's arrangement."],
  ];
}

function BenefitRows({ notice }: { notice: MaternityBenefitsNotice }) {
  return (
    <dl className="grid border-t border-ac-border text-[13px] sm:grid-cols-[minmax(0,12rem)_1fr]">
      {rows(notice).map(([term, text]) => (
        <div key={term} className="contents">
          <dt className="px-5 pt-3 font-medium text-ac-fg sm:pb-3">{term}</dt>
          <dd className="px-5 pb-3 text-ac-fg-2 sm:pt-3">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** `folded`: the benefits open on request (My leave); otherwise they are listed at once. */
export function MaternityBenefits({ api, folded = false }: { api: ApiClient; folded?: boolean }) {
  const [state, reload] = useLoad(() => maternityBenefits(api), [api]);
  return (
    <section id="maternity-benefits" aria-labelledby="mat-h" className={cn(cardClass, "min-w-0")}>
      <div className="grid gap-0.5 px-5 py-4">
        <h2 id="mat-h" className="text-[15px] font-semibold text-ac-fg">
          Maternity benefits
        </h2>
        <p className="text-[12px] text-ac-muted">
          What the company gives, as its leave policy sets it. Apply for maternity leave here; ask HR about anything else. Provisional: the company&apos;s adviser confirms the
          values.
        </p>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={folded ? 1 : 3} label="Loading the maternity benefits" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : (
        folded ? (
          <details className="group border-t border-ac-border">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 px-5 py-3.5 text-[13px] font-medium text-ac-link outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
              <ChevronRight aria-hidden="true" className="size-4 transition-transform duration-(--duration-fast) group-open:rotate-90 motion-reduce:transition-none" />
              See the benefits
            </summary>
            <BenefitRows notice={state.data} />
          </details>
        ) : (
          <BenefitRows notice={state.data} />
        )
      )}
    </section>
  );
}
