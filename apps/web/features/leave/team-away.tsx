"use client";
// Who's away this week (LVE-006, IMP-384; Leave.dc.html "Who's away this week · Your team"), on My
// leave for every employee: a Monday-to-Friday strip with a dot for each person away, and the list
// with a Leave or WFH pill and the dates. The team (the manager, colleagues under the same manager
// and one's own reports) and what shows (approved requests, one's own pending ones; never a leave
// type or reason) are the server's (GET /me/team-away). On a Saturday or Sunday it shows the week ahead.
import { useId } from "react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { ErrorState, LoadingRows, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { call, failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { teamWeek } from "./team-leave-logic";

type TeamAway = Schemas["TeamAway"];
type Entry = Schemas["TeamAwayEntry"];

const getTeamAway = (api: ApiClient, from: string, to: string) => call<TeamAway>(() => api.GET("/me/team-away", { params: { query: { from, to } } }));

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const at = (iso: string) => new Date(`${iso}T00:00:00Z`);
const dayMonth = (iso: string) => `${at(iso).getUTCDate()} ${MONTHS[at(iso).getUTCMonth()]}`;
const weekday = (iso: string) => DAYS[at(iso).getUTCDay()]!;
const plusDays = (iso: string, n: number) => new Date(at(iso).getTime() + n * 86_400_000).toISOString().slice(0, 10);

/** The dates as the design words them: "Today, Tue 1 Dec", "Wed 2 – Thu 3 Dec", "… · waiting for approval". */
export function awayWhen(e: Pick<Entry, "startDate" | "endDate" | "status">, today: string): string {
  let when: string;
  if (e.startDate === e.endDate) {
    when = `${e.startDate === today ? "Today, " : ""}${weekday(e.startDate)} ${dayMonth(e.startDate)}`;
  } else {
    const sameMonth = e.startDate.slice(0, 7) === e.endDate.slice(0, 7);
    const from = sameMonth ? `${weekday(e.startDate)} ${at(e.startDate).getUTCDate()}` : `${weekday(e.startDate)} ${dayMonth(e.startDate)}`;
    when = `${from} – ${weekday(e.endDate)} ${dayMonth(e.endDate)}`;
  }
  return e.status === "pending" ? `${when} · waiting for approval` : when;
}

const PILL: Record<string, { label: string; className: string }> = {
  leave: { label: "Leave", className: "bg-ac-warning-soft text-ac-fg" },
  wfh: { label: "WFH", className: "bg-ac-info-soft text-ac-fg" },
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

export function TeamAwayCard({ api, today }: { api: ApiClient; today: string }) {
  const id = useId();
  const { next, days } = teamWeek(today);
  const from = days[0]!;
  const to = plusDays(from, 6);
  const [state, reload] = useLoad(() => getTeamAway(api, from, to), [api, from, to]);
  const title = next ? "Who's away next week" : "Who's away this week";
  const entries = state.kind === "ok" ? state.data.entries : [];
  const awayOn = (day: string) => new Set(entries.filter((e) => e.status === "approved" && e.startDate <= day && e.endDate >= day).map((e) => e.employeeId)).size;

  return (
    <section aria-labelledby={id} className={cn(cardClass, "min-w-0")}>
      <div className="px-5 pt-4 pb-3">
        <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
          {title}
        </h2>
        <p className="mt-0.5 text-[12px] text-ac-muted">{`Your team · ${dayMonth(from)} – ${dayMonth(to)}`}</p>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading who's away" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : (
        <>
          <ul aria-label="Days" className="grid grid-cols-5 gap-2 px-5 pb-3">
            {days.map((d) => {
              const n = awayOn(d);
              return (
                <li
                  key={d}
                  aria-label={`${weekday(d)} ${dayMonth(d)}: ${n === 0 ? "nobody away" : `${n} away`}`}
                  className={cn("grid justify-items-center gap-1 rounded-lg border border-ac-border px-1 py-2", d === today && "border-ac-primary")}
                >
                  <span aria-hidden="true" className="text-[11px] text-ac-muted">
                    {weekday(d)}
                  </span>
                  <span aria-hidden="true" className="text-[14px] font-semibold text-ac-fg tabular-nums">
                    {at(d).getUTCDate()}
                  </span>
                  <span aria-hidden="true" className="flex h-1.5 gap-0.5">
                    {Array.from({ length: Math.min(n, 4) }, (_, i) => (
                      <i key={i} className="size-1.5 rounded-full bg-ac-warning" />
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
          {entries.length === 0 ? (
            <p className="border-t border-ac-border px-5 py-4 text-[13px] text-ac-muted">{`Nobody on your team is away ${next ? "next" : "this"} week.`}</p>
          ) : (
            <ul aria-label="Away" className="divide-y divide-ac-border border-t border-ac-border">
              {entries.map((e, i) => {
                const pill = PILL[e.kind] ?? PILL.leave!;
                return (
                  <li key={`${e.employeeId}-${e.kind}-${e.startDate}-${i}`} className="flex items-center gap-3 px-5 py-3">
                    <span aria-hidden="true" className="grid size-[30px] shrink-0 place-items-center rounded-full bg-ac-surface-2 text-[10.5px] font-semibold text-ac-fg">
                      {initials(e.name)}
                    </span>
                    <span className="grid min-w-0 flex-1">
                      <strong className="text-[13px] font-semibold break-words text-ac-fg">{e.name}</strong>
                      <small className="text-[12px] text-ac-muted">{awayWhen(e, today)}</small>
                    </span>
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", pill.className)}>{pill.label}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
