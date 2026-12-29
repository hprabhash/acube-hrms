"use client";
// IMP-132: the project manager dashboard (PMDashboard.dc.html; PRJ-005, X-22): a week of the
// projects the caller covers, from GET /pm/dashboard (IMP-131). The header with the approvals
// link and the KPIs; weekly utilisation and the flags; the approval trend and hours against
// budget; and the caller's own timesheet approvals. Read-only: decisions happen on Approvals.
// The hours, bands and waits are the company's settings, provisional defaults until saved, and
// their source is shown (X-32).
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, CircleCheck, Clock, Info, PanelsTopLeft, TriangleAlert, Users, Wallet, X } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, buttonClass, primaryClass, IconTip } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { cn } from "@/lib/utils";
import { ScrollRegion } from "@/features/employees/employees";
import { HkKpi, KpiStrip } from "@/features/helpdesk/helpdesk-parts";
import { initials } from "./directory-logic";
import {
  barWidth,
  flagText,
  fullDate,
  hoursText,
  isoWeekOf,
  longDate,
  monthName,
  monthShort,
  queueRow,
  reviewLabel,
  shiftWeek,
  subtitle,
  trendBars,
  weekRange,
  type PmDashboardData,
} from "./pm-logic";
import { getPmDashboard } from "./projects-client";
import { RequestPerson } from "./staffing";
import { plainSource } from "@/lib/plain-source";

const APPROVALS = "/team/approvals";
const SPLIT = ["bg-ac-c2", "bg-ac-c4", "bg-ac-c6", "bg-ac-c1", "bg-ac-c3", "bg-ac-c5"];

export function PmDashboard({ api, today, initialWeek }: { api: ApiClient; today: string; initialWeek?: string }) {
  const [week, setWeek] = useState<string | undefined>(initialWeek);
  const [state, reload] = useLoad(() => getPmDashboard(api, week), [api, week]);
  useEffect(() => {
    if (state.kind === "signed_out") goToSignIn();
  }, [state.kind]);

  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading the dashboard" />;
  if (state.kind === "signed_out") return null;
  if (state.kind !== "ok") return <ErrorState message="The dashboard could not be loaded. Try again in a moment." onRetry={reload} />;

  const d = state.data;
  const shown = week ?? d.week.isoWeek;
  const thisWeek = isoWeekOf(today);
  const oldest = shiftWeek(thisWeek, -52);
  return (
    <div className="grid gap-5">
      <Header
        d={d}
        today={today}
        nav={
          <>
            {/* D-61 (d): "Request a person", for the projects the caller manages. */}
            <RequestPerson api={api} today={today} projects={d.projects.filter((p) => p.managedByMe).map((p) => ({ id: p.id, code: p.code, name: p.name }))} />
            <IconTip tip="Previous week">
              <button type="button" aria-label="Previous week" className={cn(buttonClass, "w-9 px-0")} disabled={shown <= oldest} onClick={() => setWeek(shiftWeek(shown, -1))}>
                <ChevronLeft aria-hidden="true" className="size-4" />
              </button>
            </IconTip>
            <IconTip tip="Next week">
              <button type="button" aria-label="Next week" className={cn(buttonClass, "w-9 px-0")} disabled={shown >= thisWeek} onClick={() => setWeek(shiftWeek(shown, 1))}>
                <ChevronRight aria-hidden="true" className="size-4" />
              </button>
            </IconTip>
          </>
        }
      />
      <div className="flex flex-wrap items-stretch gap-5">
        <Utilisation d={d} />
        <Attention d={d} />
      </div>
      <div className="flex flex-wrap items-stretch gap-5">
        <Trend d={d} />
        <Budget d={d} />
      </div>
      <Queue d={d} />
    </div>
  );
}

function Header({ d, today, nav }: { d: PmDashboardData; today: string; nav: ReactNode }) {
  const k = d.kpis;
  return (
    <section aria-labelledby="pm-title" className="overflow-hidden rounded-[14px] border border-ac-border bg-ac-card shadow-xs">
      <div className="flex flex-wrap items-end gap-4 px-5 py-[18px]">
        <div className="grid min-w-0 flex-[1_1_360px] gap-0.5">
          <p className="text-[12px] font-medium text-ac-muted">{fullDate(today)}</p>
          <h1 id="pm-title" className="text-[24px] leading-8 font-semibold tracking-[-.01em] break-words text-ac-fg">
            Team timesheets
          </h1>
          <p className="mt-1 text-[13px] text-ac-muted">{subtitle(k.teamSize, d.projects)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {nav}
          <Link href={APPROVALS} className={cn(primaryClass, "h-8 rounded-lg px-3.5")}>
            <CircleCheck aria-hidden="true" className="size-4" />
            {reviewLabel(k.pendingApprovals)}
          </Link>
        </div>
      </div>
      <KpiStrip label={`Figures for ${weekRange(d.week.start, d.week.end)}`}>
        <HkKpi icon={Users} tone="primary" label="Assigned employees" value={k.teamSize} sub={`On ${k.projectCount} ${k.projectCount === 1 ? "project" : "projects"}`} />
        <HkKpi icon={Clock} tone="warning" label="Timesheets pending" value={k.pendingApprovals} sub="Waiting for you" subTone={k.pendingApprovals > 0 ? "warning" : undefined} />
        {/* UX-A-040: the export's table icon, and its fifth KPI, "Rejected · <month>" with the X in
            the error tone: the timesheet weeks the caller rejected in the company's current month
            (myActions, whatever week is shown). A dashboard that does not count them keeps the
            budget warning in its place. */}
        <HkKpi icon={PanelsTopLeft} tone="info" label="Submitted hours" value={`${hoursText(k.loggedHours)} h`} sub={`In ${k.submittedCount} ${k.submittedCount === 1 ? "timesheet" : "timesheets"}`} />
        <HkKpi icon={CircleCheck} tone="success" label={`Approved · ${monthShort(d.month.start)}`} value={`${hoursText(d.month.approvedHours)} h`} sub={`${hoursText(d.month.billableHours)} h on billable work`} />
        {d.myActions ? (
          <HkKpi icon={X} tone="error" label={`Rejected · ${monthShort(d.myActions.monthStart)}`} value={d.myActions.rejectedWeeks} sub="Returned for fixes" />
        ) : (
          <HkKpi icon={Wallet} tone="error" label="At budget warning" value={k.projectsAtWarn} sub={`Of ${k.projectCount} open ${k.projectCount === 1 ? "project" : "projects"}`} />
        )}
      </KpiStrip>
    </section>
  );
}

function Card({ id, title, sub, right, className, children }: { id: string; title: string; sub: string; right?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={cn("min-w-0 rounded-[10px] border border-ac-border bg-ac-card shadow-xs", className)}>
      <div className="flex items-start gap-3 px-5 pt-[18px] pb-3">
        <div className="min-w-0 flex-1">
          <h2 id={id} className="text-[15px] leading-[22px] font-semibold text-ac-fg">
            {title}
          </h2>
          <p className="mt-0.5 text-[12px] leading-[18px] text-ac-muted">{sub}</p>
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

const Empty = ({ children }: { children: string }) => <p className="px-5 pb-5 text-[13px] text-ac-muted">{children}</p>;

function Utilisation({ d }: { d: PmDashboardData }) {
  const s = d.settings;
  const team = d.kpis.teamUtilisationPercent;
  return (
    <Card
      id="pm-util"
      className="flex-[1.5_1_520px]"
      title={`Weekly team utilisation · ${weekRange(d.week.start, d.week.end)}`}
      sub={`Logged hours ÷ available hours (${hoursText(s.weeklyHours)} h a week minus approved leave). The line marks 100%.`}
      right={
        <div className="text-right">
          <p className="text-[22px] leading-7 font-semibold text-ac-fg tabular-nums">{team === null ? "—" : `${team}%`}</p>
          <p className="text-[12px] text-ac-muted">team, submitted only</p>
        </div>
      }
    >
      {d.people.length === 0 ? (
        <Empty>{`No one was assigned to your projects in ${weekRange(d.week.start, d.week.end)}.`}</Empty>
      ) : (
        <ul className="grid gap-3 px-5 pt-1 pb-[18px]">
          {d.people.map((p) => {
            const pct = p.utilisationPercent;
            const over = pct !== null && pct > s.overUtilisationPercent;
            return (
              <li key={p.employee.id} className="grid grid-cols-[minmax(0,180px)_minmax(40px,1fr)_auto] items-center gap-3.5">
                <span className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true" className="grid size-[26px] shrink-0 place-items-center rounded-full bg-ac-primary text-[10px] font-semibold text-ac-primary-fg">
                    {initials(p.employee.displayName)}
                  </span>
                  <span className="truncate text-[13px] text-ac-fg">{p.employee.displayName}</span>
                </span>
                <span aria-hidden="true" className="relative h-2.5 rounded-[3px] bg-ac-surface-2">
                  <span className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) absolute inset-y-0 left-0 rounded-[3px]", over ? "bg-ac-warning" : "bg-ac-c2")} style={{ width: `${barWidth(pct)}%` }} />
                  <span className="absolute -inset-y-1 left-[83.3%] w-px bg-ac-fg-2 opacity-50" />
                </span>
                <span className="text-right text-[12px] whitespace-nowrap text-ac-muted tabular-nums">
                  {p.loggedHours === null ? (
                    <span className="text-ac-warning">
                      — · not submitted<span className="max-sm:hidden"> · {hoursText(p.availableHours)} h available</span>
                    </span>
                  ) : (
                    <>
                      <strong className="font-semibold text-ac-fg">{pct === null ? "—" : `${pct}%`}</strong>
                      {` · ${hoursText(p.loggedHours)} / ${hoursText(p.availableHours)} h`}
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="border-t border-ac-border px-5 py-3 text-[12px] text-ac-muted">
        {`Hours, bands and waits: ${plainSource(s.source)}. A leave day counts ${hoursText(s.leaveDayHours)} h; under ${s.underUtilisationPercent}% or over ${s.overUtilisationPercent}% is flagged.`}
      </p>
    </Card>
  );
}

function Attention({ d }: { d: PmDashboardData }) {
  const week = weekRange(d.week.start, d.week.end);
  return (
    <Card id="pm-flags" className="flex-[1_1_320px]" title="Needs your attention" sub={`From ${week}: timesheets, budgets and approvals`}>
      {d.flags.length === 0 ? (
        <Empty>{`Nothing needs your attention for ${week}.`}</Empty>
      ) : (
        <ul>
          {d.flags.map((f, i) => {
            const p = f.projectId ? d.projects.find((x) => x.id === f.projectId) : undefined;
            const left = p?.estimatedHours != null ? String(Number(p.estimatedHours) - Number(p.approvedHours)) : null;
            const request = f.requestId ? d.queue.find((q) => q.requestId === f.requestId)?.kind : undefined;
            const w = flagText(f, d.settings, week, p ? { endDate: p.endDate, left } : undefined, request);
            const Icon = w.tone === "warning" ? TriangleAlert : Info;
            return (
              <li key={`${f.kind}-${f.employeeId ?? f.projectId ?? f.requestId ?? i}`} className="flex gap-3 border-t border-ac-border px-5 py-3">
                <span
                  aria-hidden="true"
                  className={cn("grid size-7 shrink-0 place-items-center rounded-md", w.tone === "warning" ? "bg-ac-warning-soft text-ac-warning" : "bg-ac-info-soft text-ac-info")}
                >
                  <Icon className="size-3.5" strokeWidth={2} />
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-ac-fg">{w.title}</p>
                  <p className="text-[12px] text-ac-muted">{w.sub}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Trend({ d }: { d: PmDashboardData }) {
  const bars = trendBars(d.trend);
  const label = `Submitted and approved hours per week: ${bars
    .map((b) => `${b.week} ${hoursText(b.submitted)} submitted, ${hoursText(b.approved)} approved${b.pending > 0 ? `, ${hoursText(b.pending)} pending` : ""}`)
    .join("; ")}`;
  return (
    <Card
      id="pm-trend"
      className="flex-[1.5_1_520px]"
      title="Approval trend · last 6 weeks"
      sub="Hours submitted and approved on your projects, by week"
      right={
        <div className="flex gap-3.5 text-[12px] text-ac-muted">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-ac-c4" />
            Submitted
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-ac-c2" />
            Approved
          </span>
        </div>
      }
    >
      <div role="img" aria-label={label} className="grid h-[190px] grid-cols-6 items-end gap-[18px] px-5 pb-[18px] max-sm:gap-2">
        {bars.map((b) => (
          <div key={b.week} className="flex h-full flex-col justify-end gap-1.5">
            <span className="text-center text-[11px] text-ac-muted tabular-nums">{b.gap}</span>
            <div className="flex h-[130px] items-end gap-1">
              <div className="flex-1 rounded-t-[3px] bg-ac-c4" style={{ height: b.sPx }} />
              <div className="flex-1 rounded-t-[3px] bg-ac-c2" style={{ height: b.aPx }} />
            </div>
            <span className="text-center text-[12px] whitespace-nowrap text-ac-muted tabular-nums">{b.week}</span>
          </div>
        ))}
      </div>
      <table aria-label="Hours by week" className="sr-only">
        <thead>
          <tr>
            <th scope="col">Week of</th>
            <th scope="col">Submitted</th>
            <th scope="col">Approved</th>
            <th scope="col">Pending</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((b) => (
            <tr key={b.week}>
              <th scope="row">{b.week}</th>
              <td>{`${hoursText(b.submitted)} h`}</td>
              <td>{`${hoursText(b.approved)} h`}</td>
              <td>{`${hoursText(b.pending)} h`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="border-t border-ac-border px-5 py-3 text-[12px] text-ac-muted">
        Numbers above the bars are hours still waiting for approval. Drafts and rejected weeks are not counted.
      </p>
    </Card>
  );
}

function Budget({ d }: { d: PmDashboardData }) {
  const total = Number(d.month.approvedHours);
  return (
    <Card id="pm-budget" className="flex-[1_1_320px]" title="Hours against budget" sub="Approved hours to date vs budgeted hours on the project">
      {d.projects.length === 0 ? (
        <Empty>No open projects to show.</Empty>
      ) : (
        <div className="grid gap-[18px] px-5 pt-1 pb-5">
          {d.projects.map((p) => (
            <div key={p.id} className="grid gap-2">
              <div className="flex justify-between gap-2 text-[13px]">
                <span className="min-w-0 font-medium break-words text-ac-fg">{`${p.client.name} · ${p.name}`}</span>
                {p.usedPercent !== null && <span className={cn("font-semibold tabular-nums", p.atWarn ? "text-ac-warning" : "text-ac-fg")}>{`${p.usedPercent}%`}</span>}
              </div>
              {p.estimatedHours !== null && (
                <div aria-hidden="true" className="h-2 overflow-hidden rounded bg-ac-surface-2">
                  <div className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) h-full rounded", p.atWarn ? "bg-ac-warning" : "bg-ac-c2")} style={{ width: `${Math.min(100, p.usedPercent ?? 0)}%` }} />
                </div>
              )}
              <div className="flex flex-wrap justify-between gap-x-2 text-[12px] text-ac-muted tabular-nums">
                <span>
                  {p.estimatedHours === null
                    ? `${hoursText(p.approvedHours)} h approved · No budget set`
                    : `${hoursText(p.approvedHours)} h of ${hoursText(p.estimatedHours)} h`}
                </span>
                <span>{p.endDate ? `Ends ${longDate(p.endDate)}` : "No end date"}</span>
              </div>
            </div>
          ))}
          <div className="border-t border-ac-border pt-3.5">
            <p className="mb-2 text-[12px] font-semibold text-ac-fg-2">{`Approved in ${monthName(d.month.start)} · ${hoursText(total)} h`}</p>
            {total > 0 && (
              <div aria-hidden="true" className="flex h-2.5 gap-0.5 overflow-hidden rounded-[2px]">
                {d.projects
                  .filter((p) => Number(p.monthApprovedHours) > 0)
                  .map((p, i) => (
                    <div key={p.id} className={SPLIT[i % SPLIT.length]} style={{ flex: Number(p.monthApprovedHours) }} />
                  ))}
              </div>
            )}
            <div className="mt-2 flex flex-wrap gap-3 text-[12px] text-ac-muted tabular-nums">
              {d.projects
                .filter((p) => Number(p.monthApprovedHours) > 0)
                .map((p) => (
                  <span key={p.id}>{`${p.name} ${hoursText(p.monthApprovedHours)} h`}</span>
                ))}
              <span>{`${hoursText(d.month.billableHours)} h billable`}</span>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

function Queue({ d }: { d: PmDashboardData }) {
  return (
    <Card
      id="pm-queue"
      title="Waiting for your approval"
      sub="Oldest first"
      right={
        <Link href={APPROVALS} className="inline-flex items-center gap-1 text-[13px] font-medium whitespace-nowrap text-ac-link hover:underline">
          Open approvals
          <ChevronRight aria-hidden="true" className="size-3.5" />
        </Link>
      }
    >
      {d.queue.length === 0 ? (
        <Empty>Nothing is waiting for your approval.</Empty>
      ) : (
        <ScrollRegion label="Approval queue">
          <table aria-label="Waiting for your approval" className="w-full min-w-[680px] text-[13px]">
            <thead>
              <tr className="border-t border-ac-border text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                <th scope="col" className="px-5 py-2 text-left font-semibold">
                  Employee
                </th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">
                  Type
                </th>
                <th scope="col" className="px-3 py-2 text-left font-semibold">
                  Period
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Amount
                </th>
                <th scope="col" className="px-5 py-2 text-right font-semibold">
                  Waiting
                </th>
              </tr>
            </thead>
            <tbody>
              {d.queue.map((q) => {
                const row = queueRow(q);
                return (
                <tr key={q.requestId} className="border-t border-ac-border">
                  <th scope="row" className="px-5 py-2.5 text-left font-medium text-ac-fg">
                    {q.requestedBy}
                  </th>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex h-[22px] items-center rounded px-2 text-[12px] font-medium text-ac-fg-2 bg-ac-surface-2">{row.type}</span>
                  </td>
                  <td className="px-3 py-2.5 text-ac-fg-2 tabular-nums">{row.period}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{row.amount}</td>
                  <td className={cn("px-5 py-2.5 text-right tabular-nums", q.waitingDays > d.settings.approvalWaitDays ? "text-ac-warning" : "text-ac-fg-2")}>
                    {`${q.waitingDays} ${q.waitingDays === 1 ? "day" : "days"}`}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </Card>
  );
}

