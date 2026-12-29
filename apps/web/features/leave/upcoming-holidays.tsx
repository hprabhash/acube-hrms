"use client";
// Upcoming holidays (Leave.dc.html L1326-1333; UX-C-036), in the aside of My leave: the next holiday
// as a date tile with how far off it is, then the two after it, and a link to the holiday calendar.
// The holidays are the caller's branch's (GET /me/holidays), this year's and next year's; an optional
// holiday counts once it is chosen and approved (Z-35b), as on the dashboard.
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { upcomingHolidays } from "@/features/dashboard/dashboard-logic";
import { listMyHolidays } from "@/features/organization/org-client";

type Holiday = Awaited<ReturnType<typeof listMyHolidays>> extends Result<(infer H)[]> ? H : never;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const at = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** "today", "tomorrow" or "in 12 days". */
export function holidayIn(date: string, today: string): string {
  const n = Math.round((at(date).getTime() - at(today).getTime()) / 86_400_000);
  return n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;
}

export function UpcomingHolidays({ api, today }: { api: ApiClient; today: string }) {
  const year = Number(today.slice(0, 4));
  const [state, reload] = useLoad(async (): Promise<Result<Holiday[]>> => {
    const [a, b] = await Promise.all([listMyHolidays(api, year), listMyHolidays(api, year + 1)]);
    if (a.kind !== "ok") return a;
    return { kind: "ok", data: upcomingHolidays(today, a.data, b.kind === "ok" ? b.data : [], 3) };
  }, [api, year, today]);
  const [next, ...rest] = state.kind === "ok" ? state.data : [];
  // Without access to holidays there is no card, rather than a refusal of something nobody asked (IMP-429).
  if (state.kind === "forbidden") return null;
  return (
    <section aria-labelledby="hol-h" className={cn(cardClass, "grid gap-3 px-5 py-[18px]")}>
      <div className="flex items-start gap-3">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 id="hol-h" className="text-[15px] font-semibold text-ac-fg">
            Upcoming holidays
          </h2>
          <p className="text-[12px] text-ac-muted">Your branch&apos;s holiday calendar</p>
        </div>
        <Link href="/holidays" className="text-[13px] font-medium text-ac-link hover:underline">
          Calendar
        </Link>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading holidays" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : !next ? (
        <p className="text-[13px] text-ac-muted">No more holidays are published for this year or the next.</p>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="grid h-[60px] w-14 shrink-0 place-content-center rounded-lg bg-ac-primary text-center text-ac-primary-fg">
              <b className="num text-[20px] leading-6 font-bold">{at(next.date).getUTCDate()}</b>
              <small className="text-[11px] font-semibold uppercase">{MONTHS[at(next.date).getUTCMonth()]}</small>
            </span>
            <span className="grid min-w-0 flex-1">
              <span className="text-[11px] font-semibold tracking-[.04em] text-ac-muted uppercase">Next holiday · {holidayIn(next.date, today)}</span>
              <b className="text-[15px] break-words font-semibold text-ac-fg">{next.name}</b>
              <span className="text-[12px] text-ac-muted">
                {WEEKDAYS[at(next.date).getUTCDay()]}, {at(next.date).getUTCDate()} {MONTHS[at(next.date).getUTCMonth()]}
              </span>
            </span>
          </div>
          {rest.length > 0 && (
            <ul aria-label="After that" className="grid gap-2 border-t border-ac-border pt-3">
              {rest.map((h) => (
                <li key={h.id} className="flex items-center gap-3">
                  <span aria-hidden="true" className="grid size-9 shrink-0 place-content-center rounded-md bg-ac-surface-2 text-center">
                    <b className="num text-[13px] leading-4 font-semibold text-ac-fg">{at(h.date).getUTCDate()}</b>
                    <small className="text-[10px] text-ac-muted uppercase">{MONTHS[at(h.date).getUTCMonth()]}</small>
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <strong className="text-[13px] break-words font-semibold text-ac-fg">{h.name}</strong>
                    <small className="text-[12px] text-ac-muted">
                      {WEEKDAYS[at(h.date).getUTCDay()]}, {at(h.date).getUTCDate()} {MONTHS[at(h.date).getUTCMonth()]} · {holidayIn(h.date, today)}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
