"use client";
// IMP-134: the project sheet (Clients.dc.html "sheet"): a drawer with the project's overview,
// its approved hours by week and its team. Hours are approved and submitted timesheet hours from
// GET /project-hours (IMP-133); planned hours are not built (KL-87).
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { CircleAlert, TriangleAlert } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows, TabIcon, buttonClass, primaryClass, tabClass, tabStripClass } from "@/components/app/kit";
import type { TabIconName } from "@/components/app/tab-icons";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { addDays, assignmentState, assignmentSub, budget, hoursLabel, initials, mondayOf, percent, timeline } from "./directory-logic";
import { getProjectHours, formatDate, period, type Assignment, type Project } from "./projects-client";
import { BillablePill, ProjectStatusPill } from "./projects";

type Tab = "overview" | "hours" | "team";

export function ProjectSheet({
  api,
  project: p,
  team,
  today,
  onClose,
  actions,
}: {
  api: ApiClient;
  project: Project;
  /** The project's assignments, or null when the caller may not read them. */
  team: Assignment[] | null;
  today: string;
  onClose: () => void;
  actions?: ReactNode;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const tl = timeline(p.startDate, p.endDate ?? null, p.status, today);
  const b = budget(p.approvedHours, p.estimatedHours ?? null, p.warnAtPercent);
  const tabs: { id: Tab; label: string; icon: TabIconName }[] = [
    { id: "overview", label: "Overview", icon: "gauge" },
    { id: "hours", label: "Hours", icon: "clock" },
    ...(team ? [{ id: "team" as const, label: `Team ${team.filter((a) => assignmentState(a, today) !== "ended").length}`, icon: "users" as const }] : []),
  ];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[560px]")}>
        <div className="flex items-start gap-3 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-ac-primary-soft text-[13px] font-semibold text-ac-primary-soft-fg">
            {initials(p.name)}
          </span>
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="pr-0">{p.name}</DialogTitle>
              <ProjectStatusPill status={p.status} />
            </div>
            <DialogDescription>{[p.client.name, p.code, tl.sub].join(" · ")}</DialogDescription>
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2 border-b border-ac-border px-5 py-3">{actions}</div>}
        <div role="tablist" aria-label="Project sections" className={cn(tabStripClass, "mx-0 px-5")}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`sheet-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls="sheet-panel"
              onClick={() => setTab(t.id)}
              className={cn(tabClass(tab === t.id), "h-10")}
            >
              <TabIcon icon={t.icon} />
              {t.label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id="sheet-panel"
          aria-labelledby={`sheet-tab-${tab}`}
          tabIndex={0}
          className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
        >
          {tab === "overview" && <Overview p={p} b={b} today={today} />}
          {tab === "hours" && <Hours api={api} p={p} today={today} />}
          {tab === "team" && team && <Team team={team} today={today} />}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-ac-border px-5 py-3">
          <Link href={`/projects/${p.id}`} className={buttonClass}>
            Billing and rates
          </Link>
          <button type="button" className={primaryClass} onClick={onClose}>
            Close
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[140px_minmax(0,1fr)] gap-3 py-1.5">
      <dt className="text-ac-muted">{k}</dt>
      <dd className="break-words text-ac-fg">{v}</dd>
    </div>
  );
}

function Overview({ p, b, today }: { p: Project; b: ReturnType<typeof budget>; today: string }) {
  const est = p.estimatedHours ? Number(p.estimatedHours) : 0;
  const left = est - Number(p.approvedHours);
  const ending = p.endDate && p.endDate >= today ? `, with the project ending ${formatDate(p.endDate)}` : "";
  return (
    <>
      {b.tone === "warning" && (
        <Notice tone="warning" title="Budget nearly used">
          {`${b.pct}% of ${hoursLabel(est).replace(" h", "")} budgeted hours is used${ending}.`}
        </Notice>
      )}
      {b.tone === "over" && (
        <Notice tone="error" title="Over budget">
          {`${b.pct}% of ${hoursLabel(est).replace(" h", "")} budgeted hours is used${ending}.`}
        </Notice>
      )}
      <section aria-labelledby="sheet-details-h" className="grid gap-1">
        <h3 id="sheet-details-h" className="text-[13px] font-semibold text-ac-fg">
          Details
        </h3>
        <dl className="text-[13px]">
          <Kv k="Client" v={p.client.name} />
          <Kv k="Project code" v={<span className="font-mono">{p.code}</span>} />
          <Kv k="Jira project key" v={p.externalKey ? <span className="font-mono">{p.externalKey}</span> : "Not linked"} />
          <Kv k="Project manager" v={p.manager?.displayName ?? "No manager"} />
          <Kv k="Dates" v={period(p.startDate, p.endDate)} />
          <Kv k="Billing" v={<BillablePill billable={p.billable} />} />
          {p.description && <Kv k="Description" v={p.description} />}
        </dl>
      </section>
      <section aria-labelledby="sheet-budget-h" className="grid gap-1">
        <h3 id="sheet-budget-h" className="text-[13px] font-semibold text-ac-fg">
          Budget
        </h3>
        <dl className="text-[13px]">
          <Kv k="Budgeted" v={est ? hoursLabel(est) : "No budget set"} />
          <Kv k="Approved" v={hoursLabel(p.approvedHours)} />
          {est > 0 && <Kv k={left >= 0 ? "Remaining" : "Over by"} v={hoursLabel(Math.abs(left))} />}
          <Kv k="Warn at" v={`${p.warnAtPercent}%`} />
        </dl>
        {b.pct !== null && <Meter pct={b.pct} tone={b.tone} label={`${b.pct}% of the budget used`} />}
      </section>
    </>
  );
}

export function Meter({ pct, tone, label }: { pct: number; tone: "ok" | "warning" | "over" | null; label: string }) {
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)} className="h-1.5 w-full overflow-hidden rounded-full bg-ac-hover">
      <div
        className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) h-full rounded-full", tone === "over" ? "bg-ac-error" : tone === "warning" ? "bg-ac-warning" : "bg-ac-primary")}
        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
      />
    </div>
  );
}

function Notice({ tone, title, children }: { tone: "warning" | "error"; title: string; children: ReactNode }) {
  const Icon = tone === "error" ? CircleAlert : TriangleAlert;
  return (
    <div className={cn("flex gap-2.5 rounded-lg border px-3 py-2.5 text-[13px]", tone === "error" ? "border-ac-error/40 bg-ac-error-soft" : "border-ac-warning/40 bg-ac-warning-soft")}>
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", tone === "error" ? "text-ac-error" : "text-ac-warning")} />
      <span className="grid gap-0.5">
        <b className="font-semibold text-ac-fg">{title}</b>
        <span className="text-ac-fg-2">{children}</span>
      </span>
    </div>
  );
}

const WEEKS = 12;

function Hours({ api, p, today }: { api: ApiClient; p: Project; today: string }) {
  const thisWeek = mondayOf(today);
  const from = addDays(thisWeek, -7 * (WEEKS - 1));
  const [state, reload] = useLoad(() => getProjectHours(api, { grain: "week", from, to: today, projectId: p.id }), [api, p.id, from, today]);
  if (state.kind === "loading") return <LoadingRows rows={2} label="Loading hours" />;
  if (state.kind !== "ok") {
    if (state.kind === "signed_out") goToSignIn();
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  }
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const start = addDays(from, 7 * i);
    const row = state.data.data.find((d) => d.projectId === p.id && d.periodStart === start);
    return { start, approved: Number(row?.approvedHours ?? 0), pending: Number(row?.pendingHours ?? 0) };
  });
  const last = weeks[WEEKS - 2]!;
  const approved = weeks.reduce((s, w) => s + w.approved, 0);
  const pending = weeks.reduce((s, w) => s + w.pending, 0);
  const max = Math.max(1, ...weeks.map((w) => w.approved + w.pending));
  const top = weeks.reduce((a, w) => (w.approved > a.approved ? w : a), weeks[0]!);
  const summary = `Approved hours, last ${WEEKS} weeks: ${hoursLabel(approved)} in total${top.approved ? `, most in the week of ${formatDate(top.start)} (${hoursLabel(top.approved)})` : ""}.`;
  return (
    <>
      <dl className="grid grid-cols-3 gap-3">
        <Stat k="Last week" v={hoursLabel(last.approved + last.pending)} />
        <Stat k={`Approved, ${WEEKS} weeks`} v={hoursLabel(approved)} />
        <Stat k="Awaiting approval" v={hoursLabel(pending)} />
      </dl>
      <figure className="grid gap-2">
        <svg role="img" aria-label={summary} viewBox={`0 0 ${WEEKS * 24} 110`} className="h-[140px] w-full" preserveAspectRatio="none">
          {weeks.map((w, i) => {
            const ha = (w.approved / max) * 100;
            const hp = (w.pending / max) * 100;
            return (
              <g key={w.start}>
                <rect x={i * 24 + 4} y={105 - ha - hp} width={16} height={hp} rx={2} className="fill-ac-warning" />
                <rect x={i * 24 + 4} y={105 - ha} width={16} height={ha} rx={2} className="fill-ac-primary" />
              </g>
            );
          })}
          <line x1={0} x2={WEEKS * 24} y1={105.5} y2={105.5} className="stroke-ac-border" />
        </svg>
        <figcaption className="flex flex-wrap justify-between gap-2 text-[12px] text-ac-muted">
          <span>Week of {formatDate(from)}</span>
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span aria-hidden="true" className="size-2 rounded-sm bg-ac-primary" />
              Approved
            </span>
            <span className="flex items-center gap-1">
              <span aria-hidden="true" className="size-2 rounded-sm bg-ac-warning" />
              Submitted
            </span>
          </span>
          <span>This week</span>
        </figcaption>
      </figure>
      <table aria-label="Hours by week" className="sr-only">
        <thead>
          <tr>
            <th scope="col">Week of</th>
            <th scope="col">Approved</th>
            <th scope="col">Submitted</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.start}>
              <th scope="row">{formatDate(w.start)}</th>
              <td>{hoursLabel(w.approved)}</td>
              <td>{hoursLabel(w.pending)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[12px] text-ac-muted">Hours from submitted and approved timesheets. Drafts and rejected weeks are not counted.</p>
    </>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="grid gap-0.5 rounded-lg border border-ac-border px-3 py-2">
      <dt className="text-[12px] text-ac-muted">{k}</dt>
      <dd className="text-[15px] font-semibold text-ac-fg tabular-nums">{v}</dd>
    </div>
  );
}

const STATE_LABEL = { current: "Current", ending: "Ending soon", upcoming: "Upcoming", ended: "Ended" } as const;

function Team({ team, today }: { team: Assignment[]; today: string }) {
  if (!team.length) return <p className="text-[13px] text-ac-muted">Nobody is assigned yet. Assign people so they can log time to this project.</p>;
  const order = { current: 0, ending: 1, upcoming: 2, ended: 3 } as const;
  const sorted = [...team].sort((a, b) => order[assignmentState(a, today)] - order[assignmentState(b, today)]);
  return (
    <ul aria-label="Team" className="grid gap-2">
      {sorted.map((a) => {
        const s = assignmentState(a, today);
        return (
          <li key={a.id} className={cn("flex items-center gap-3 rounded-lg border border-ac-border px-3 py-2", s === "ended" && "opacity-70")}>
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-ac-hover text-[12px] font-semibold text-ac-fg-2">
              {initials(a.employee.displayName)}
            </span>
            <span className="grid min-w-0 flex-1">
              <span className="truncate text-[13px] font-medium text-ac-fg">{a.employee.displayName}</span>
              <span className="text-[12px] text-ac-muted">{`${a.roleOnProject ?? "No role"} · ${percent(a.allocationPercent)}`}</span>
            </span>
            <span className="grid justify-items-end text-[12px]">
              <span className={cn("font-medium", s === "ending" ? "text-ac-warning" : "text-ac-fg-2")}>{STATE_LABEL[s]}</span>
              <span className="text-ac-muted">{assignmentSub(a, today)}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
