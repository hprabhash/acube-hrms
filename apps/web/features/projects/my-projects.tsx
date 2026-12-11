"use client";
// My projects (12-03; PRJ-004): the signed-in person's current and past assignments, with
// their role, allocation and dates. Hours logged arrive with timesheets (BR-TIM-001), so the
// screen shows none yet and says so. No permission is needed: everyone sees their own.
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, StatusPill, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { formatDate, listMyAssignments, period, type Assignment } from "./projects-client";
import { Allocation } from "./project-detail";
import { BillablePill } from "./projects";

type When = "current" | "upcoming" | "past";

export function when(a: Assignment, today: string): When {
  if (a.startDate > today) return "upcoming";
  if (a.endDate && a.endDate < today) return "past";
  return "current";
}

const WHEN_LABEL: Record<When, { status: string; label: string }> = {
  current: { status: "active", label: "Current" },
  upcoming: { status: "pending", label: "Upcoming" },
  past: { status: "past", label: "Past" },
};

export function MyProjects({ api, today }: { api: ApiClient; today: string }) {
  const [state, reload] = useLoad(() => listMyAssignments(api), [api]);
  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading your projects" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const all = state.data.data;
  const current = all.filter((a) => when(a, today) === "current");
  const total = current.reduce((n, a) => n + Number(a.allocationPercent), 0);
  const projects = new Set(all.map((a) => a.project.id)).size;
  return (
    <div className="grid gap-6">
      <ul aria-label="Summary" className={cn(cardClass, "grid divide-ac-border sm:grid-cols-3 sm:divide-x max-sm:divide-y")}>
        <Stat label="Working on now" value={String(current.length)} note={current.length === 1 ? "project" : "projects"} />
        <Stat label="Allocated now" value={`${Math.round(total * 100) / 100}%`} note={total > 100 ? "More than 100%: talk to your manager" : "of your time"} />
        <Stat label="Projects so far" value={String(projects)} note="Hours logged arrive with timesheets" />
      </ul>
      {all.length === 0 ? (
        <EmptyState title="No projects yet">When a project manager assigns you to a project, it appears here.</EmptyState>
      ) : (
        <>
          {current.length > 0 && (
            <section aria-labelledby="now-h" className="grid gap-3">
              <h2 id="now-h" className="text-[15px] font-semibold text-ac-fg">
                Working on now
              </h2>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
                {current.map((a) => (
                  <li key={a.id} className={cn(cardClass, "grid content-start gap-3 p-4")}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="grid min-w-0">
                        <h3 className="text-[15px] font-semibold break-words text-ac-fg">{a.project.name}</h3>
                        <p className="font-mono text-[12px] text-ac-muted">{a.project.code}</p>
                      </div>
                      <BillablePill billable={a.billable} />
                    </div>
                    <div className="flex items-center justify-between gap-3 text-[13px]">
                      <span className="text-ac-muted">Your allocation</span>
                      <Allocation percent={a.allocationPercent} />
                    </div>
                    <dl className="grid grid-cols-2 gap-3 border-t border-ac-border pt-3 text-[13px]">
                      <div className="grid gap-0.5">
                        <dt className="text-[12px] text-ac-muted">Role</dt>
                        <dd className="font-medium break-words text-ac-fg">{a.roleOnProject ?? "—"}</dd>
                      </div>
                      <div className="grid gap-0.5">
                        <dt className="text-[12px] text-ac-muted">Since</dt>
                        <dd className="font-medium text-ac-fg">{formatDate(a.startDate)}</dd>
                      </div>
                    </dl>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section aria-labelledby="all-h" className={cn(cardClass, "min-w-0")}>
            <h2 id="all-h" className="border-b border-ac-border px-5 py-4 text-[15px] font-semibold text-ac-fg">
              All projects
            </h2>
            <ScrollRegion label="All my projects, scrollable">
              <table aria-label="All my projects" className="w-full min-w-[640px] border-collapse text-[13px]">
                <thead className="bg-ac-surface-2">
                  <tr>
                    {["Project", "Your role", "Period", "Allocation", "Status"].map((h) => (
                      <th key={h} scope="col" className={thClass}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-ac-border">
                  {all.map((a) => {
                    const w = WHEN_LABEL[when(a, today)];
                    return (
                      <tr key={a.id}>
                        <td className={tdClass}>
                          <span className="block font-semibold break-words text-ac-fg">{a.project.name}</span>
                          <span className="font-mono text-[12px] text-ac-muted">{a.project.code}</span>
                        </td>
                        <td className={cn(tdClass, "break-words text-ac-fg")}>{a.roleOnProject ?? "—"}</td>
                        <td className={cn(tdClass, "whitespace-nowrap text-ac-fg")}>{period(a.startDate, a.endDate)}</td>
                        <td className={cn(tdClass, "text-ac-fg")}>{Number(a.allocationPercent)}%</td>
                        <td className={tdClass}>
                          <StatusPill status={w.status} label={w.label} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollRegion>
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <li className="grid gap-0.5 px-5 py-4">
      <span className="text-[12px] text-ac-muted">{label}</span>
      <span className="text-[22px] leading-7 font-bold text-ac-fg">{value}</span>
      <span className="text-[12px] text-ac-muted">{note}</span>
    </li>
  );
}
