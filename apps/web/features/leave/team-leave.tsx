"use client";
// Team leave (IMP-073): the design's "team leave calendar" as two lists. A manager sees which of
// their direct reports are away today and who has leave coming up in the next 60 days, from
// GET /leave/requests?team=true (row-level security limits it to direct reports), and who works
// from home in the same window from GET /leave/work-from-home?team=true (KL-124). A month grid,
// the HR view of every team and leave across a whole department are not built (KL-99).
import { useId, type ReactNode } from "react";
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { allPages, dateRange, daysLabel, listRequests, listWorkFromHome, type LeaveRequest, type WorkFromHomeEntry } from "./leave-client";
import { RequestStatus, TypeIcon } from "./my-leave";
import { groupTeamLeave, teamWindow } from "./team-leave-logic";

function Group({ title, note, rows }: { title: string; note: string; rows: LeaveRequest[] }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn(cardClass, "min-w-0")}>
      <div className="px-5 pt-4 pb-3">
        <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
          {title} <span className="font-normal text-ac-muted">({rows.length})</span>
        </h2>
        <p className="mt-0.5 text-[12px] text-ac-muted">{note}</p>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 pb-4 text-[13px] text-ac-muted">Nobody.</p>
      ) : (
        <ul className="divide-y divide-ac-border border-t border-ac-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <TypeIcon code={r.leaveType.code} paid={r.leaveType.paid} />
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="text-[14px] font-medium break-words text-ac-fg">{r.employee.displayName}</span>
                <span className="text-[12px] text-ac-muted">
                  {r.leaveType.name} · {dateRange(r)} · {daysLabel(r.days)}
                </span>
              </div>
              <RequestStatus status={r.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function HomeGroup({ rows }: { rows: WorkFromHomeEntry[] }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn(cardClass, "min-w-0 lg:col-span-2")}>
      <div className="px-5 pt-4 pb-3">
        <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
          Working from home <span className="font-normal text-ac-muted">({rows.length})</span>
        </h2>
        <p className="mt-0.5 text-[12px] text-ac-muted">Approved, or waiting for a decision; today and the next 60 days</p>
      </div>
      {rows.length === 0 ? (
        <p className="px-5 pb-4 text-[13px] text-ac-muted">Nobody.</p>
      ) : (
        <ul className="divide-y divide-ac-border border-t border-ac-border">
          {rows.map(({ employee, request: r }) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="text-[14px] font-medium break-words text-ac-fg">{employee.displayName}</span>
                <span className="text-[12px] text-ac-muted">
                  Work from home · {dateRange({ ...r, startHalf: "full", endHalf: "full" })} · {daysLabel(String(r.days))}
                </span>
              </div>
              <RequestStatus status={r.status} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TeamLeave({ api, today }: { api: ApiClient; today: string }) {
  const range = teamWindow(today);
  const [state, retry] = useLoad(() => allPages((cursor) => listRequests(api, { team: true, ...range, ...(cursor ? { cursor } : {}) })), [api, today]);
  const [home, retryHome] = useLoad(() => allPages((cursor) => listWorkFromHome(api, { team: true, ...range, ...(cursor ? { cursor } : {}) })), [api, today]);
  // Try again reloads whichever list failed.
  const again = () => {
    if (state.kind !== "ok") retry();
    if (home.kind !== "ok") retryHome();
  };
  let body: ReactNode;
  if (state.kind === "loading" || home.kind === "loading") body = <LoadingRows rows={4} label="Loading your team's leave" />;
  else if (state.kind !== "ok") body = <ErrorState message={`Your team's leave could not be loaded. ${failMessage(state)}`} onRetry={again} />;
  else if (home.kind !== "ok") body = <ErrorState message={`Your team's work from home could not be loaded. ${failMessage(home)}`} onRetry={again} />;
  else {
    const g = groupTeamLeave(state.data.data, today);
    // The same window and status rule as leave: approved or pending, not yet over, soonest first.
    const h = groupTeamLeave(
      home.data.data.map((x) => ({ ...x, id: x.request.id, startDate: x.request.startDate, endDate: x.request.endDate, status: x.request.status })),
      today,
    );
    const working = [...h.today, ...h.upcoming];
    body =
      g.today.length + g.upcoming.length + working.length === 0 ? (
        <EmptyState title="No leave in your team">None of your direct reports has approved or pending leave or work from home in the next 60 days.</EmptyState>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {(state.data.nextCursor || home.data.nextCursor) && (
            <p role="note" className="text-[13px] font-medium text-ac-fg lg:col-span-2">
              Showing the first {state.data.data.length} requests; the list is incomplete.
            </p>
          )}
          <Group title="Away today" note="Approved leave covering today" rows={g.today} />
          <Group title="Coming up" note="Approved, or waiting for a decision, including requests already under way; next 60 days" rows={g.upcoming} />
          <HomeGroup rows={working} />
        </div>
      );
  }
  return <div className="grid gap-5">{body}</div>;
}
