"use client";
// People overview (03-01; IMP-072): the HR dashboard, built only from the report endpoints
// (IMP-070), the branch list, the viewer's own approvals inbox and today's approved leave
// from the leave list. The report figures follow the reports' provisional counting rules and
// the viewer's report scope; "On leave today" follows the viewer's leave access and is not
// narrowed by the branch filter. Cards the viewer may not read are left out and not requested. Working from home
// today (Z-51e, IMP-350) counts approved work-from-home requests covering today, one per person, with leave
// access. Late arrivals and outside-office check-ins today (Z-92d, D-46) are counts from
// GET /attendance/today, of the people who checked in, narrowed by the branch filter. Not shown
// (KL-98): open positions, on duty, leave escalations.
import Link from "next/link";
import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronRight, TriangleAlert } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { cardClass, ErrorState, LoadingRows, PageHeader } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { avatarColour, initials } from "@/components/shell/account-menu";
import { ScrollRegion } from "@/features/employees/employees";
import { useLoad, type Loaded } from "@/components/app/use-load";
import { call, failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import {
  allPages,
  dateRange,
  inbox,
  listRequests,
  listWorkFromHome,
  type ApprovalRequest,
  type LeaveRequest,
  type Page,
} from "@/features/leave/leave-client";
import { groupTeamLeave } from "@/features/leave/team-leave-logic";
import { listAuditEvents } from "@/features/activity/activity-client";
import { listChangeRequests, type ChangeRequest } from "@/features/employees/profile-changes-client";
import type { Result } from "@/lib/api-result";
import { listBranches, type Branch } from "@/features/organization/org-client";
import {
  attendance,
  headcount,
  leave,
  movement,
  num,
  type AttendanceReport,
  type LeaveReport,
} from "./reports-client";
import {
  attendanceRate,
  attritionDelta,
  branchStats,
  countDelta,
  deltaTone,
  departmentTotals,
  lastMonth,
  leaveShares,
  leaveTotals,
  onLeaveByBranch,
  monthToDate,
  pendingDetail,
  yearToDate12,
} from "./overview-logic";

type AttendanceToday = Schemas["AttendanceToday"];

export type OverviewAccess = {
  leave: boolean;
  attendance: boolean;
  approvals: boolean;
  /** employees.bank.view or .manage: the bank detail changes waiting in the viewer's branches (IMP-143). */
  bankChanges?: boolean;
  /** audit.view: the recent employee activity from the audit log (Z-51i, IMP-367). */
  audit?: boolean;
};

function Card({
  title,
  note,
  action,
  children,
  className,
}: {
  title: string;
  note?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(cardClass, "flex min-w-0 flex-col", className)}
    >
      <div className="flex items-start justify-between gap-3 px-5 pt-[18px] pb-3">
        <div className="min-w-0">
          <h2 id={id} className="text-[15px] leading-[22px] font-semibold text-ac-fg">
            {title}
          </h2>
          {note && <p className="mt-0.5 text-[12px] leading-[18px] text-ac-muted">{note}</p>}
        </div>
        {action}
      </div>
      <div className="min-w-0 flex-1 px-5 pb-4">{children}</div>
    </section>
  );
}

function Body<T>({
  state,
  retry,
  what,
  children,
}: {
  state: Loaded<T>;
  retry: () => void;
  what: string;
  children: (data: T) => ReactNode;
}) {
  if (state.kind === "loading")
    return <LoadingRows rows={2} label={`Loading ${what}`} />;
  if (state.kind !== "ok")
    return (
      <ErrorState
        message={`The ${what} could not be loaded. ${failMessage(state)}`}
        onRetry={retry}
      />
    );
  return <>{children(state.data)}</>;
}

const MoreLink = ({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) => (
  <Link
    href={href}
    className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-ac-link hover:underline"
  >
    {children}
    <ChevronRight aria-hidden="true" className="size-3.5" />
  </Link>
);

/** A bar on the surface-2 track with the --c2 fill (HRDashboard.dc.html department list and branch
 * table; UX-A-038, UX-A-039). */
const Bar = ({ pct, className = "h-2 rounded-[2px]" }: { pct: number; className?: string }) => (
  <span aria-hidden="true" className={cn("block overflow-hidden bg-ac-surface-2", className)}>
    <span className="block h-full bg-(--ac-c2) transition-[width] duration-(--duration-slow) ease-(--ease-out)" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
  </span>
);

/** The legend colours of the leave type bar (HRDashboard.dc.html: --c1, --c2, --c4, --c6, then the rest). */
const TYPE_COLOURS = ["var(--ac-c1)", "var(--ac-c2)", "var(--ac-c4)", "var(--ac-c6)", "var(--ac-c3)", "var(--ac-c5)"];

/** The branch filter (UX-A-032; HRDashboard.dc.html L1010-1014): a segmented radio group in the
 * header; a select past five branches, where the segments would no longer fit. */
function BranchFilter({ branches, value, onChange }: { branches: Branch[]; value: string; onChange: (id: string) => void }) {
  const options = [{ id: "", name: "All branches" }, ...branches];
  if (branches.length > 5)
    return (
      <label className="grid gap-1 text-[12px] font-medium text-ac-muted">
        Branch
        <select
          className="h-8 min-w-[200px] rounded-[8px] border border-ac-border bg-ac-card px-2.5 text-[13px] text-ac-fg"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {options.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <RadioGroup aria-label="Branch" className="flex min-w-0 flex-wrap gap-0.5 rounded-[8px] border border-ac-border bg-ac-card p-[3px]">
      {options.map((b) => {
        const on = b.id === value;
        return (
          <button
            key={b.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(b.id)}
            className={cn(
              // A name longer than the row wraps inside its button instead of running off a phone.
              "ac-hit min-h-7 max-w-full rounded-[6px] px-3 py-1 text-left text-[12px] outline-none transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              on ? "bg-ac-primary font-semibold text-ac-primary-fg" : "font-medium text-ac-fg-2 hover:bg-ac-hover hover:text-ac-fg",
            )}
          >
            {b.name}
          </button>
        );
      })}
    </RadioGroup>
  );
}

export function PeopleOverview({
  api,
  today,
  timeZone = "UTC",
  can,
  asOf,
}: {
  api: ApiClient;
  today: string;
  /** The company's time zone, for the activity times. */
  timeZone?: string;
  can: OverviewAccess;
  /** "Saturday, 12 December 2026, 10:30": when the page was opened, in the company's time zone. */
  asOf?: string;
}) {
  const [branchId, setBranchId] = useState("");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesFailed, setBranchesFailed] = useState(false);
  useEffect(() => {
    let current = true;
    void listBranches(api).then((r) => {
      if (!current) return;
      // Someone who may not see the company structure gets no choice of branch, and no advice to reload (IMP-428).
      setBranchesFailed(r.kind !== "ok" && r.kind !== "forbidden");
      if (r.kind === "ok") setBranches(r.data);
    });
    return () => {
      current = false;
    };
  }, [api]);
  const [box, retryBox] = useLoad<Page<ApprovalRequest> | null>(
    async (): Promise<Result<Page<ApprovalRequest> | null>> =>
      can.approvals ? inbox(api) : { kind: "ok" as const, data: null },
    [api, can.approvals],
  );
  const [changes, retryChanges] = useLoad<ChangeRequest[] | null>(
    async (): Promise<Result<ChangeRequest[] | null>> =>
      can.bankChanges ? listChangeRequests(api, "pending") : { kind: "ok" as const, data: null },
    [api, can.bankChanges],
  );
  // Approved leave covering today, within the viewer's leave access. The leave list has no
  // branch filter, so this card is not narrowed by the branch chosen above, and says so.
  const [away, retryAway] = useLoad<Page<LeaveRequest> | null>(
    async (): Promise<Result<Page<LeaveRequest> | null>> =>
      can.leave
        ? allPages((cursor) =>
            listRequests(api, {
              status: "approved",
              from: today,
              to: today,
              ...(cursor ? { cursor } : {}),
            }),
          )
        : { kind: "ok" as const, data: null },
    [api, today, can.leave],
  );
  const branchName = branches.find((b) => b.id === branchId)?.name;
  const where = branchName ?? "all branches";

  const across = branches.length > 0 ? branches.map((b) => b.name).join(", ") : "all branches";
  return (
    <div className="grid gap-5">
      {/* UX-A-032: the header with the "as of" eyebrow, the short subtitle and the branch filter at
          its right. */}
      <PageHeader
        eyebrow={asOf ? `As of ${asOf}` : undefined}
        title="People overview"
        description={`Headcount, attendance and leave across ${across}.`}
        actions={branches.length > 0 && <BranchFilter branches={branches} value={branchId} onChange={setBranchId} />}
      />
      <OverviewCards
        key={branchId}
        api={api}
        today={today}
        can={can}
        branchId={branchId}
        where={where}
        box={box}
        retryBox={retryBox}
        away={away}
        retryAway={retryAway}
        changes={changes}
        retryChanges={retryChanges}
        activity={can.audit ? <RecentActivity api={api} timeZone={timeZone} className="flex-[1.2_1_340px]" /> : null}
        caption={
          <div className="-mt-2 grid gap-1 px-1">
            <p className="text-[12px] text-ac-muted">
              Figures follow the reports&apos; provisional counting rules and your report access.
            </p>
            {branchesFailed && (
              <p role="note" className="text-[13px] font-medium text-ac-fg">
                The branch list could not be loaded, so the figures are for all branches. Reload the page to try again.
              </p>
            )}
          </div>
        }
      />
    </div>
  );
}

/** Z-51i (KL-98): a few clearer names; any other employee action reads from its code. */
const ACTIVITY_WORDS: Record<string, string> = {
  "employee.created": "Employee record created",
  "employee.imported": "Employee imported",
  "employee.updated": "Employee record updated",
  "employee.contact_updated": "Contact details changed",
};

/** An employee audit action in words: "employee.bank_change_approved" reads "Bank change approved". */
export function activityWords(action: string): string {
  const known = ACTIVITY_WORDS[action];
  if (known) return known;
  const rest = action.split(".").slice(1).join(" ").replace(/_/g, " ");
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : action;
}

/** UX-A-037: the timeline's tag for an employee audit action: a new record, an exit, or a change. */
export function activityTag(action: string): "New" | "Exit" | "Change" {
  if (action === "employee.created" || action === "employee.imported") return "New";
  if (/exit|resign|separat/.test(action)) return "Exit";
  return "Change";
}
const TAG_TONES = { New: "bg-ac-success-soft text-ac-success", Exit: "bg-ac-warning-soft text-ac-warning", Change: "bg-ac-primary-soft text-ac-primary-soft-fg" } as const;

const activityTime = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(new Date(iso));

/**
 * Z-51i (KL-98; IMP-367; HRDashboard.dc.html "Recent employee activity"): the latest six events on
 * employee records from the audit log, for holders of audit.view (all branches; the audit log is
 * the company's). The full log, with its filters and details, is on /audit.
 */
function RecentActivity({ api, timeZone, className }: { api: ApiClient; timeZone: string; className?: string }) {
  const [events, retry] = useLoad(() => listAuditEvents(api, { entityType: "employee", limit: 6 }), [api]);
  return (
    <Card
      title="Recent employee activity"
      note="Joiners, exits and record changes, newest first"
      action={<MoreLink href="/audit">Audit log</MoreLink>}
      className={className}
    >
      <Body state={events} retry={retry} what="activity">
        {(p) =>
          p.data.length === 0 ? (
            <p className="text-[13px] text-ac-muted">No changes to employee records yet.</p>
          ) : (
            // UX-A-037: the export's timeline (HRDashboard.dc.html L1098-1112): a 30px avatar with a
            // connector, the event, then its tag and when. The avatar and bold name are the employee's
            // the event is about when the API names them (D-77: a reader who may view their record),
            // else the actor's; the actor stays in the meta line.
            <ul className="pt-0.5">
              {p.data.map((e, i, all) => {
                const who = e.actor.user?.displayName ?? (e.actor.type === "platform" ? "Platform support" : "System");
                const tag = activityTag(e.action);
                const face = e.subject?.displayName ?? who;
                return (
                  <li key={e.id} className="flex gap-3">
                    <span className="flex flex-none flex-col items-center">
                      <span
                        aria-hidden="true"
                        className="grid size-[30px] place-items-center rounded-full text-[11px] font-semibold text-white"
                        style={{ background: avatarColour(face) }}
                      >
                        {initials(face)}
                      </span>
                      {i < all.length - 1 && <span aria-hidden="true" className="my-1 min-h-2.5 w-px flex-1 bg-ac-border" />}
                    </span>
                    <span className="min-w-0 pt-1 pb-3.5">
                      <span className="block text-[13px] font-medium break-words text-ac-fg">
                        {e.subject && (
                          <>
                            <Link href={`/hr/employees/${e.subject.id}`} className="font-semibold text-ac-fg hover:underline">
                              {e.subject.displayName}
                            </Link>{" "}
                          </>
                        )}
                        {activityWords(e.action)}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-ac-muted">
                        <span className={cn("h-[18px] rounded-[4px] px-1.5 text-[11px] leading-[18px] font-semibold", TAG_TONES[tag])}>{tag}</span>
                        <span>
                          {`${who} · `}
                          <time dateTime={e.occurredAt}>{activityTime(e.occurredAt, timeZone)}</time>
                        </span>
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Body>
    </Card>
  );
}

// Remounted for each branch (key), so no card shows one branch's figures under another's name.
function OverviewCards({
  api,
  today,
  can,
  branchId,
  where,
  box,
  retryBox,
  away,
  retryAway,
  changes,
  retryChanges,
  activity,
  caption,
}: {
  activity: ReactNode;
  caption: ReactNode;
  api: ApiClient;
  today: string;
  can: OverviewAccess;
  branchId: string;
  where: string;
  box: Loaded<Page<ApprovalRequest> | null>;
  retryBox: () => void;
  away: Loaded<Page<LeaveRequest> | null>;
  retryAway: () => void;
  changes: Loaded<ChangeRequest[] | null>;
  retryChanges: () => void;
}) {
  const scope = branchId ? { branchId } : {};
  const month = monthToDate(today);
  const year = yearToDate12(today);
  const deps = [api, today, branchId, can.attendance, can.leave];
  const [head, retryHead] = useLoad(() => headcount(api, today, scope), deps);
  const [moves, retryMoves] = useLoad(async () => {
    const [m, y] = await Promise.all([
      movement(api, { ...month, ...scope }),
      movement(api, { ...year, ...scope }),
    ]);
    if (m.kind !== "ok") return m;
    if (y.kind !== "ok") return y;
    return { kind: "ok" as const, data: { month: m.data, year: y.data } };
  }, deps);
  // Z-51j (KL-98; IMP-368): last month's movement, for the comparisons under two KPIs. Its
  // closing headcount and its 12 months to the month's end; a failure only drops the comparisons.
  const [last] = useLoad(() => movement(api, { ...lastMonth(today), ...scope }), deps);
  // UX-A-033: the active count at the end of last month, for the Active cell's comparison.
  const [lastHead] = useLoad(() => headcount(api, lastMonth(today).to, scope), deps);
  const [att, retryAtt] = useLoad<AttendanceReport | null>(
    async (): Promise<Result<AttendanceReport | null>> =>
      can.attendance
        ? attendance(api, { from: today, to: today, ...scope })
        : { kind: "ok" as const, data: null },
    deps,
  );
  const [lv, retryLv] = useLoad<LeaveReport | null>(
    async (): Promise<Result<LeaveReport | null>> =>
      can.leave
        ? leave(api, { ...month, ...scope })
        : { kind: "ok" as const, data: null },
    deps,
  );
  // Z-51e (IMP-350): who works from home today, with leave access; not narrowed by the branch filter.
  const [home] = useLoad<number | null>(async (): Promise<Result<number | null>> => {
    if (!can.leave || !can.attendance) return { kind: "ok" as const, data: null };
    const r = await allPages((cursor) => listWorkFromHome(api, { status: "approved", from: today, to: today, ...(cursor ? { cursor } : {}) }));
    if (r.kind !== "ok") return r;
    const people = new Set(r.data.data.filter((x) => x.request.startDate <= today && x.request.endDate >= today).map((x) => x.employee.id));
    return { kind: "ok" as const, data: people.size };
  }, deps);
  // Z-92d (D-46): today's late arrivals and outside-office check-ins, narrowed by the branch filter.
  const [marks] = useLoad<AttendanceToday | null>(
    async (): Promise<Result<AttendanceToday | null>> =>
      can.attendance
        ? call<AttendanceToday>(() => api.GET("/attendance/today", { params: { query: scope } }))
        : { kind: "ok" as const, data: null },
    deps,
  );
  const kpiHeading = useId();
  const attUnknown = att.kind !== "ok";
  // UX-A-038: who is on leave today by branch, counted from the leave card's own read. The column
  // is there while that read loads (a dash), and is left out when people are on leave and the
  // list gives no branch for any of them.
  const awayToday = away.kind === "ok" && away.data ? onLeaveToday(away.data, today) : null;
  const onLeave = awayToday ? { ...awayToday, ...onLeaveByBranch(awayToday.rows) } : null;
  const showLeave = can.leave && (onLeave?.known ?? true);
  const monthName = FULL_MONTHS[Number(today.slice(5, 7)) - 1];
  return (
    <>
      {/* UX-A-033: the export's KPI band (HRDashboard.dc.html L1017-1025): auto-fit cells of at
          least 170px, each with a right rule; "Active" leaves out notice period and long leave
          (D-78 (8)). */}
      <section aria-labelledby={kpiHeading} className={cn(cardClass, "overflow-hidden")}>
        <h2 id={kpiHeading} className="sr-only">
          Key figures
        </h2>
        <div className="-mr-px grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
          <Kpi
            label="Total employees"
            state={head}
            retry={retryHead}
            value={(h) => num(h.total)}
            detail={`People employed in ${where}`}
            delta={head.kind === "ok" && last.kind === "ok" ? countDelta(head.data.total, last.data.closing, today) : null}
          />
          <Kpi
            label="Active"
            state={head}
            retry={retryHead}
            value={(h) => num(h.active)}
            detail="Working, excluding notice period and long leave"
            delta={head.kind === "ok" && lastHead.kind === "ok" ? countDelta(head.data.active, lastHead.data.active, today) : null}
          />
          <Kpi
            label="Joiners this month"
            state={moves}
            retry={retryMoves}
            value={(m) => num(m.month.joiners)}
            detail="Joining date this month"
          />
          <Kpi
            label="Leavers this month"
            state={moves}
            retry={retryMoves}
            value={(m) => num(m.month.leavers)}
            detail="Last working day this month"
          />
          <Kpi
            label="Attrition, 12 months"
            state={moves}
            retry={retryMoves}
            value={(m) => (m.year.attritionPercent ? `${m.year.attritionPercent}%` : "—")}
            detail="Leavers ÷ average headcount"
            delta={moves.kind === "ok" && last.kind === "ok" ? attritionDelta(moves.data.year.attritionPercent, last.data.rolling12.attritionPercent) : null}
            lowerIsBetter
          />
        </div>
      </section>
      {caption}

      <div className="flex flex-wrap items-stretch gap-5">
        {can.attendance && (
          <Card
            title="Attendance today"
            note={`Web check-ins in ${where}`}
            action={<MoreLink href="/hr/attendance">Daily attendance</MoreLink>}
            className="flex-[1.5_1_520px]"
          >
            <Body state={att} retry={retryAtt} what="attendance">
              {(a) => {
                if (head.kind !== "ok")
                  return <LoadingRows rows={1} label="Loading headcount" />;
                const present = (a?.rows ?? []).reduce((s, r) => s + r.people, 0);
                const absent = Math.max(0, head.data.total - present);
                const rate = attendanceRate(present, head.data.total);
                // UX-A-034 (D-77, D-82): the design's parts when today's counts split the day without overlap
                // (in the office, working from home, on duty, on full-day leave); else checked in and not.
                const split = marks.kind === "ok" && marks.data?.inOffice != null && marks.data.workFromHome != null && marks.data.onLeave != null ? marks.data : null;
                const duty = split?.onDuty ?? 0;
                const parts = split
                  ? [
                      { label: "In office", n: split.inOffice!, c: "var(--ac-c2)" },
                      { label: "Working from home", n: split.workFromHome!, c: "var(--ac-c4)" },
                      { label: "On duty / travel", n: duty, c: "var(--ac-c3)" },
                      { label: "On leave", n: split.onLeave!, c: "var(--ac-c5)" },
                      { label: "Not checked in", n: Math.max(0, head.data.total - split.inOffice! - split.workFromHome! - duty - split.onLeave!), c: "var(--ac-surface-2)" },
                    ]
                  : [
                      { label: "Checked in", n: present, c: "var(--ac-c2)" },
                      { label: "Not checked in", n: absent, c: "var(--ac-surface-2)" },
                    ];
                return (
                  <div className="grid gap-4 pt-1">
                    <p className="flex flex-wrap items-baseline gap-x-2.5">
                      <span className="text-[34px] leading-10 font-semibold tracking-[-.02em] text-ac-fg tabular-nums">
                        {rate == null ? "—" : `${rate}%`}
                      </span>
                      <span className="text-[13px] text-ac-muted">
                        {present} of {head.data.total} people checked in
                      </span>
                    </p>
                    <div
                      role="img"
                      aria-label={parts.map((p) => `${p.n} ${p.label.toLowerCase()}`).join(", ")}
                      className="flex h-3.5 gap-0.5 overflow-hidden rounded-[3px]"
                    >
                      {parts.map((p) =>
                        p.n > 0 ? <div key={p.label} style={{ flex: p.n, background: p.c }} className="border border-ac-border first:border-0" /> : null,
                      )}
                    </div>
                    <div aria-hidden="true" className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-3">
                      {parts.map((p) => (
                        <div key={p.label} className="grid gap-0.5 rounded-[8px] border border-ac-border px-3 py-2.5">
                          <span className="flex items-center gap-1.5 text-[12px] text-ac-muted">
                            <span className="size-2 rounded-[2px] border border-ac-border" style={{ background: p.c }} />
                            {p.label}
                          </span>
                          <span className="text-[18px] font-semibold text-ac-fg tabular-nums">{p.n}</span>
                        </div>
                      ))}
                    </div>
                    {((home.kind === "ok" && home.data != null) || (marks.kind === "ok" && marks.data != null)) && (
                      <dl className="flex flex-wrap gap-x-5 gap-y-2 border-t border-ac-border pt-3 text-[13px]">
                        {!split && home.kind === "ok" && home.data != null && (
                          <div className="flex gap-1.5">
                            <dt className="text-ac-fg-2">Working from home</dt>
                            <dd className="font-semibold text-ac-fg tabular-nums">{home.data}</dd>
                          </div>
                        )}
                        {marks.kind === "ok" && marks.data != null && (
                          <>
                            <div className="flex gap-1.5">
                              <dt className="text-ac-fg-2">Late arrivals</dt>
                              <dd className="font-semibold text-ac-warning tabular-nums">{marks.data.late}</dd>
                            </div>
                            {marks.data.earlyDepartures != null && (
                              <div className="flex gap-1.5">
                                <dt className="text-ac-fg-2">Early departures</dt>
                                <dd className="font-semibold text-ac-fg tabular-nums">{marks.data.earlyDepartures}</dd>
                              </div>
                            )}
                            <div className="flex gap-1.5">
                              <dt className="text-ac-fg-2">Outside office</dt>
                              <dd className="font-semibold text-ac-fg tabular-nums">{marks.data.outsideOffice}</dd>
                            </div>
                          </>
                        )}
                      </dl>
                    )}
                    <p className="text-[12px] text-ac-muted">
                      {split
                        ? "Working from home, on duty and leave are approved requests for today; a half day of leave is not counted. Weekly offs and holidays are not subtracted."
                        : "Leave, weekly offs and holidays are not subtracted."}
                      {!split && home.kind === "ok" && home.data != null && " Working from home is approved requests for today, across every branch."}
                      {marks.kind === "ok" &&
                        marks.data != null &&
                        ` Late, early departures and outside office are of the ${marks.data.checkedIn} people who checked in today, by their shift and grace.`}
                    </p>
                  </div>
                );
              }}
            </Body>
          </Card>
        )}
        <Card title="Department distribution" note={`People today in ${where}`} className="flex-[1_1_340px]">
          <Body state={head} retry={retryHead} what="headcount">
            {(h) => {
              const depts = departmentTotals(h.rows);
              const max = Math.max(1, ...depts.map((d) => d.total));
              return depts.length === 0 ? (
                <p className="text-[13px] text-ac-muted">Nobody yet.</p>
              ) : (
                // UX-A-039: the export's grid (150px, the bar, 34px) and its 8px bar.
                <ul className="grid gap-2.5 pt-0.5">
                  {depts.map((d) => (
                    <li
                      key={d.name}
                      className="grid grid-cols-[minmax(0,150px)_minmax(0,1fr)_34px] items-center gap-3 text-[13px]"
                    >
                      <span className="truncate text-ac-fg">{d.name}</span>
                      <Bar pct={(d.total / max) * 100} />
                      <span className="text-right font-semibold text-ac-fg tabular-nums">{d.total}</span>
                    </li>
                  ))}
                </ul>
              );
            }}
          </Body>
        </Card>
      </div>

      {(can.leave || can.approvals || can.bankChanges || activity) && (
        <div className="flex flex-wrap items-stretch gap-5">
          {can.leave && (
            <Card
              title={`Leave overview · ${monthName}`}
              note="Approved and pending leave starting this month"
              action={<MoreLink href="/hr/leave">Leave policy</MoreLink>}
              className="flex-[1_1_320px]"
            >
              <Body state={lv} retry={retryLv} what="leave">
                {(l) => {
                  const t = leaveTotals(l?.rows ?? []);
                  const shares = leaveShares(l?.rows ?? []);
                  return (
                    // UX-A-035: one card (HRDashboard.dc.html L1067-1083): three figures, the
                    // approved days by type as a bar with its legend, and who is on leave today.
                    <div className="grid gap-3.5 pt-1">
                      <dl className="flex flex-wrap gap-x-7 gap-y-3">
                        <div className="flex flex-col-reverse">
                          <dt className="text-[12px] text-ac-muted">days approved</dt>
                          <dd className="text-[22px] leading-7 font-semibold text-ac-fg tabular-nums">{num(t.approvedDays)}</dd>
                        </div>
                        <div className="flex flex-col-reverse">
                          <dt className="text-[12px] text-ac-muted">requests pending</dt>
                          <dd className="text-[22px] leading-7 font-semibold text-ac-warning tabular-nums">{num(t.pending)}</dd>
                        </div>
                        <OnLeaveFigure away={away} today={today} />
                      </dl>
                      {shares.length > 0 && (
                        <>
                          <div
                            role="img"
                            aria-label={`Approved days by type: ${shares.map((x) => `${x.name} ${x.pct}%`).join(", ")}`}
                            className="flex h-2.5 gap-0.5 overflow-hidden rounded-[2px]"
                          >
                            {shares.map((x, i) => (
                              <div key={x.id} style={{ flex: x.days, background: TYPE_COLOURS[i % TYPE_COLOURS.length] }} />
                            ))}
                          </div>
                          <ul aria-hidden="true" className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] text-ac-fg-2">
                            {shares.map((x, i) => (
                              <li key={x.id} className="flex min-w-0 items-center gap-1.5">
                                <span className="size-2 shrink-0 rounded-[2px]" style={{ background: TYPE_COLOURS[i % TYPE_COLOURS.length] }} />
                                <span className="truncate">{`${x.name} ${x.pct}%`}</span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                      <CrowdWarning crowding={l?.crowding} />
                      <OnLeaveNames away={away} retry={retryAway} today={today} />
                    </div>
                  );
                }}
              </Body>
            </Card>
          )}
          {can.approvals && (
            <Card
              title="Waiting for you"
              note="Your approvals inbox"
              action={<MoreLink href="/approvals">Open</MoreLink>}
              className="flex-[1_1_300px]"
            >
              <Body state={box} retry={retryBox} what="approvals">
                {(b) => {
                  const kinds = pendingDetail(b?.data ?? []);
                  const more = b?.nextCursor ? (
                    <p className="mt-2 text-[12px] text-ac-muted">
                      Counted from the first 50 items; open the inbox for the rest.
                    </p>
                  ) : null;
                  return kinds.length === 0 && !more ? (
                    <p className="text-[13px] text-ac-muted">Nothing waiting.</p>
                  ) : (
                    <>
                      {/* UX-A-036: full-bleed rows with a sub line, and a 22px count pill, in the
                          warning tone when any item of the kind is overdue. */}
                      <ul className="-mx-5">
                        {kinds.map((k) => (
                          <li key={k.label} className="flex items-center gap-3 border-t border-ac-border px-5 py-[11px]">
                            <span className="min-w-0 flex-1">
                              <span className="block text-[13px] font-medium text-ac-fg">{k.label}</span>
                              <span className="block text-[12px] text-ac-muted">
                                {k.overdue > 0 ? `${k.overdue} overdue · oldest ${shortDate(k.oldest)}` : `Oldest ${shortDate(k.oldest)}`}
                              </span>
                            </span>
                            <span
                              className={cn(
                                "grid h-[22px] min-w-7 place-items-center rounded-[11px] px-2 text-[12px] font-semibold tabular-nums",
                                k.overdue > 0 ? "bg-ac-warning-soft text-ac-warning" : "bg-ac-surface-2 text-ac-fg-2",
                              )}
                            >
                              {k.count}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {more}
                    </>
                  );
                }}
              </Body>
            </Card>
          )}
          {can.bankChanges && (
            <Card
              title="Bank detail changes"
              note="Bank account and PAN changes waiting in your branches"
              action={<MoreLink href="/approvals">Open approvals</MoreLink>}
              className="flex-[1_1_260px]"
            >
              <Body state={changes} retry={retryChanges} what="bank detail changes">
                {(list) => (
                  <div className="grid gap-1">
                    <p
                      className={cn(
                        "text-[22px] leading-7 font-semibold",
                        (list?.length ?? 0) > 0 ? "text-ac-warning" : "text-ac-fg",
                      )}
                    >
                      {num(list?.length ?? 0)}
                    </p>
                    <p className="text-[13px] text-ac-muted">
                      Each needs an approver&apos;s check before payroll uses it.
                    </p>
                  </div>
                )}
              </Body>
            </Card>
          )}
          {activity}
        </div>
      )}

      <section className={cn(cardClass, "min-w-0 overflow-hidden")}>
        <div className="px-5 pt-[18px] pb-3">
          <h2 className="text-[15px] leading-[22px] font-semibold text-ac-fg">Branch statistics</h2>
          <p className="mt-0.5 text-[12px] leading-[18px] text-ac-muted">
            People today{can.attendance ? ", today's check-ins" : ""}
            {showLeave ? ", approved leave today within your leave access" : ""} and attrition over 12 months, by branch.
          </p>
        </div>
        <Body state={head} retry={retryHead} what="headcount">
          {(h) => {
            const rows = branchStats(h.rows, att.kind === "ok" && att.data ? att.data.rows : []);
            const present = rows.reduce((s, r) => s + r.present, 0);
            // UX-A-038: the export's table: 8px 12px 11px uppercase header cells, a 72px bar beside
            // each branch's check-ins, and the totals in a shaded footer.
            const th = "border-y border-ac-border px-3 py-2 text-[11px] font-semibold tracking-[.06em] whitespace-nowrap text-ac-muted uppercase";
            const td = "border-b border-ac-border px-3 py-[11px] text-right whitespace-nowrap text-ac-fg tabular-nums";
            // On leave today (UX-A-038): a dash while the leave list loads or if it fails; a "+"
            // when the list has more pages than were read, as on the leave card.
            const leaveCell = (n: number | null) => (onLeave && n != null ? `${n}${onLeave.more ? "+" : ""}` : "—");
            return (
              <BranchAttrition api={api} year={year} ids={rows.map((r) => r.id).filter((id) => id !== "-")}>
                {(rate) => (
                  <ScrollRegion label="Branch statistics, scrolls sideways">
                    <table aria-label="Branch statistics" className={cn("w-full border-collapse text-[13px]", showLeave ? "min-w-[640px]" : "min-w-[520px]")}>
                      <thead>
                        <tr>
                          <th scope="col" className={cn(th, "pl-5 text-left")}>Branch</th>
                          <th scope="col" className={cn(th, "text-right")}>People</th>
                          {can.attendance && <th scope="col" className={cn(th, "text-right")}>Checked in today</th>}
                          {showLeave && <th scope="col" className={cn(th, "text-right")}>On leave today</th>}
                          <th scope="col" className={cn(th, "pr-5 text-right")}>Attrition (12 months)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => {
                          const pct = attendanceRate(r.present, r.active);
                          return (
                            <tr key={r.id}>
                              <th scope="row" className="border-b border-ac-border py-[11px] pr-3 pl-5 text-left font-medium whitespace-nowrap text-ac-fg">
                                {r.name}
                              </th>
                              <td className={td}>{r.active}</td>
                              {can.attendance && (
                                <td className={td}>
                                  {attUnknown ? (
                                    "—"
                                  ) : (
                                    <span className="flex items-center justify-end gap-2.5">
                                      <Bar pct={pct ?? 0} className="h-1.5 w-[72px] rounded-[3px]" />
                                      <span>
                                        {r.present}{" "}
                                        {r.active > 0 && <span className="text-ac-muted">({pct}%)</span>}
                                      </span>
                                    </span>
                                  )}
                                </td>
                              )}
                              {/* A person with no branch today is in no branch's figure, so the row
                                  of people without a branch has none. */}
                              {showLeave && <td className={td}>{leaveCell(r.id === "-" ? null : (onLeave?.by.get(r.id) ?? 0))}</td>}
                              <td className={cn(td, "pr-5")}>{rate(r.id)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="bg-ac-surface-2 font-semibold">
                          <th scope="row" className="border-b border-ac-border py-[11px] pr-3 pl-5 text-left whitespace-nowrap text-ac-fg">
                            All branches
                          </th>
                          <td className={td}>{h.total}</td>
                          {can.attendance && (
                            <td className={td}>
                              {attUnknown ? (
                                "—"
                              ) : (
                                <>
                                  {present}{" "}
                                  {h.total > 0 && <span className="font-normal text-ac-muted">({attendanceRate(present, h.total)}%)</span>}
                                </>
                              )}
                            </td>
                          )}
                          {/* Every branch: everyone on leave today, as on the leave card; one branch: its own. */}
                          {showLeave && <td className={td}>{leaveCell(onLeave ? (branchId ? (onLeave.by.get(branchId) ?? 0) : onLeave.people) : null)}</td>}
                          <td className={cn(td, "pr-5")}>
                            {moves.kind === "ok" ? percentText(moves.data.year.attritionPercent) : "—"}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </ScrollRegion>
                )}
              </BranchAttrition>
            );
          }}
        </Body>
      </section>
    </>
  );
}

const FULL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "9 Dec" for an instant's UTC date (the inbox's submission time). */
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekdayDate = (iso: string) => `${WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]} ${shortDate(iso)}`;

/** UX-A-035 (HRDashboard.dc.html L1081; D-78 (2)): the design's warning callout, one line for each
 *  branch whose busiest day this month reaches the leave settings' share. */
function CrowdWarning({ crowding }: { crowding?: LeaveReport["crowding"] }) {
  const id = useId();
  if (!crowding || crowding.branches.length === 0) return null;
  return (
    <div role="note" aria-labelledby={id} className="flex gap-2.5 rounded-lg bg-ac-warning-soft p-3 text-[12px] text-ac-warning">
      <TriangleAlert aria-hidden="true" className="mt-px size-[15px] shrink-0" strokeWidth={1.75} />
      <div className="grid min-w-0 gap-1 text-ac-fg-2">
        <strong id={id} className="font-semibold text-ac-fg">
          Thin cover
        </strong>
        <ul className="grid gap-0.5">
          {crowding.branches.map((b) => (
            <li key={b.branch.id}>{`${b.branch.name}, ${weekdayDate(b.date)}: ${b.onLeave} of ${b.headcount} ${b.headcount === 1 ? "person" : "people"} on approved leave (${Math.round((b.onLeave * 100) / b.headcount)}%).`}</li>
          ))}
        </ul>
        <p className="text-ac-muted">{`You are warned at ${crowding.thresholdPercent}% of a branch, set in leave policy.`}</p>
      </div>
    </div>
  );
}

const shortDate = (iso: string) => `${Number(iso.slice(8, 10))} ${SHORT_MONTHS[Number(iso.slice(5, 7)) - 1]}`;

/** People, not requests, on approved leave today: two requests by one person count once. */
function onLeaveToday(away: Page<LeaveRequest> | null, today: string) {
  const rows = groupTeamLeave(away?.data ?? [], today).today;
  return { rows, people: new Set(rows.map((r) => r.employee.id)).size, more: !!away?.nextCursor };
}

/** The leave card's third figure (UX-A-035); a dash while today's leave loads or if it fails. */
function OnLeaveFigure({ away, today }: { away: Loaded<Page<LeaveRequest> | null>; today: string }) {
  const t = away.kind === "ok" ? onLeaveToday(away.data, today) : null;
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-[12px] text-ac-muted">{t?.people === 1 ? "person on leave today" : "people on leave today"}</dt>
      <dd className="text-[22px] leading-7 font-semibold text-ac-fg tabular-nums">{t ? `${t.people}${t.more ? "+" : ""}` : "—"}</dd>
    </div>
  );
}

/** Who is on approved leave today, as a disclosure under the leave figures (UX-A-035). The leave
 * list has no branch filter, so this is not narrowed by the branch chosen above, and says so. */
function OnLeaveNames({ away, retry, today }: { away: Loaded<Page<LeaveRequest> | null>; retry: () => void; today: string }) {
  const id = useId();
  if (away.kind === "loading") return <LoadingRows rows={1} label="Loading leave for today" />;
  if (away.kind !== "ok")
    return <ErrorState message={`The leave for today could not be loaded. ${failMessage(away)}`} onRetry={retry} />;
  const { rows } = onLeaveToday(away.data, today);
  const shown = rows.slice(0, 8);
  return (
    <details role="group" aria-labelledby={id} className="group rounded-[8px] border border-ac-border px-3 py-2 text-[13px]">
      <summary id={id} className="cursor-pointer font-medium text-ac-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
        Who is on leave today
      </summary>
      <div className="mt-2 grid gap-1.5">
        <p className="text-[12px] text-ac-muted">Approved leave, for all or part of the day; not narrowed by the branch filter.</p>
        {shown.length === 0 ? (
          <p className="text-ac-muted">Nobody.</p>
        ) : (
          <ul className="grid gap-1.5">
            {shown.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-x-3">
                <span className="break-words text-ac-fg">{r.employee.displayName}</span>
                <span className="text-ac-fg-2">
                  {r.leaveType.name} · {dateRange(r)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {rows.length > shown.length && <p className="text-[12px] text-ac-muted">and {rows.length - shown.length} more</p>}
      </div>
    </details>
  );
}

function Kpi<T>({
  label,
  state,
  retry,
  value,
  detail,
  delta = null,
  lowerIsBetter = false,
}: {
  label: string;
  state: Loaded<T>;
  retry: () => void;
  value: (d: T) => string;
  detail: string;
  /** Z-51j: the comparison with last month, when it can be read. */
  delta?: string | null;
  /** UX-A-033: a fall is the good direction (attrition). */
  lowerIsBetter?: boolean;
}) {
  const tone = delta ? deltaTone(delta, lowerIsBetter) : "muted";
  return (
    <div className="grid content-start gap-0.5 border-r border-ac-border px-5 py-4">
      <p className="text-[12px] font-medium text-ac-muted">{label}</p>
      {state.kind === "loading" ? (
        <LoadingRows rows={1} label={`Loading ${label.toLowerCase()}`} />
      ) : state.kind !== "ok" ? (
        <button
          type="button"
          className="w-fit text-left text-[13px] text-ac-error underline"
          onClick={retry}
          aria-label={`Could not load ${label.toLowerCase()}. Try again`}
        >
          Could not load. Try again
        </button>
      ) : (
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[24px] leading-8 font-semibold tracking-[-.01em] text-ac-fg tabular-nums">{value(state.data)}</span>
          {delta && (
            <span
              className={cn(
                "text-[12px] font-medium tabular-nums",
                tone === "success" ? "text-ac-success" : tone === "warning" ? "text-ac-warning" : "text-ac-muted",
              )}
            >
              {delta}
            </span>
          )}
        </p>
      )}
      <p className="text-[11px] leading-4 text-ac-muted">{detail}</p>
    </div>
  );
}

/** A rate from the reports ("10.80") as "10.80%", or a dash when there is none. */
const percentText = (p: string | null | undefined) => (p ? `${p}%` : "—");

/**
 * Z-51h (KL-98; IMP-366): each branch's attrition over the 12 months to today, from the movement
 * report narrowed to the branch (the KPI's figure, D-24 (2)). One request per branch shown; a
 * branch whose figure cannot be read shows a dash, as does one with no average headcount.
 */
function BranchAttrition({
  api,
  year,
  ids,
  children,
}: {
  api: ApiClient;
  year: { from: string; to: string };
  ids: string[];
  children: (rate: (branchId: string) => string) => ReactNode;
}) {
  const key = ids.join(",");
  const [rates] = useLoad(async () => {
    const all = await Promise.all(
      key.split(",").filter(Boolean).map(async (id) => [id, await movement(api, { ...year, branchId: id })] as const),
    );
    const out = new Map<string, string | null>();
    for (const [id, r] of all) if (r.kind === "ok") out.set(id, r.data.attritionPercent ?? null);
    return { kind: "ok" as const, data: out };
  }, [api, year.from, year.to, key]);
  return <>{children((id) => (rates.kind === "ok" ? percentText(rates.data.get(id)) : "—"))}</>;
}
