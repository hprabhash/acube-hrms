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
import { ChevronRight } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { cardClass, ErrorState, LoadingRows } from "@/components/app/kit";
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
  departmentTotals,
  lastMonth,
  leaveTotals,
  monthToDate,
  pendingByType,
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
      <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
            {title}
          </h2>
          {note && <p className="mt-0.5 text-[12px] text-ac-muted">{note}</p>}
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

const Bar = ({ pct }: { pct: number }) => (
  <span
    aria-hidden="true"
    className="block h-1.5 overflow-hidden rounded-full bg-ac-hover"
  >
    <span
      className="block h-full rounded-full bg-ac-primary"
      style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
    />
  </span>
);

export function PeopleOverview({
  api,
  today,
  timeZone = "UTC",
  can,
}: {
  api: ApiClient;
  today: string;
  /** The company's time zone, for the activity times. */
  timeZone?: string;
  can: OverviewAccess;
}) {
  const [branchId, setBranchId] = useState("");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchesFailed, setBranchesFailed] = useState(false);
  useEffect(() => {
    let current = true;
    void listBranches(api).then((r) => {
      if (!current) return;
      setBranchesFailed(r.kind !== "ok");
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

  return (
    <div className="grid gap-5">
      <div
        className={cn(cardClass, "flex flex-wrap items-end gap-3 px-4 py-3")}
      >
        <label className="grid gap-1 text-[13px] font-medium text-ac-fg">
          Branch
          <select
            className="h-9 min-w-[220px] rounded-lg border border-ac-border bg-ac-card px-3 text-[14px] text-ac-fg"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
          >
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <p className="pb-2 text-[12px] text-ac-muted">
          Figures follow the reports&apos; provisional counting rules and your
          report access.
        </p>
        {branchesFailed && (
          <p
            role="note"
            className="basis-full text-[13px] font-medium text-ac-fg"
          >
            The branch list could not be loaded, so the figures are for all
            branches. Reload the page to try again.
          </p>
        )}
      </div>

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
      />
      {can.audit && <RecentActivity api={api} timeZone={timeZone} />}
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

const activityTime = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(new Date(iso));

/**
 * Z-51i (KL-98; IMP-367; HRDashboard.dc.html "Recent employee activity"): the latest six events on
 * employee records from the audit log, for holders of audit.view (all branches; the audit log is
 * the company's). The full log, with its filters and details, is on /audit.
 */
function RecentActivity({ api, timeZone }: { api: ApiClient; timeZone: string }) {
  const [events, retry] = useLoad(() => listAuditEvents(api, { entityType: "employee", limit: 6 }), [api]);
  return (
    <Card
      title="Recent employee activity"
      note="Joiners, exits and record changes, newest first"
      action={<MoreLink href="/audit">Audit log</MoreLink>}
    >
      <Body state={events} retry={retry} what="activity">
        {(p) =>
          p.data.length === 0 ? (
            <p className="text-[13px] text-ac-muted">No changes to employee records yet.</p>
          ) : (
            <ul className="divide-y divide-ac-border">
              {p.data.map((e) => (
                <li key={e.id} className="grid gap-0.5 py-2.5">
                  <span className="text-[13px] font-medium break-words text-ac-fg">{activityWords(e.action)}</span>
                  <span className="text-[12px] text-ac-muted">
                    {`${e.actor.user?.displayName ?? (e.actor.type === "platform" ? "Platform support" : "System")} · `}
                    <time dateTime={e.occurredAt}>{activityTime(e.occurredAt, timeZone)}</time>
                  </span>
                </li>
              ))}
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
}: {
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
  return (
    <>
      <section
        aria-labelledby={kpiHeading}
        className={cn(
          cardClass,
          "grid grid-cols-2 divide-ac-border max-md:gap-y-4 md:grid-cols-4 md:divide-x",
        )}
      >
        <h2 id={kpiHeading} className="sr-only">
          Key figures
        </h2>
        <Kpi
          label="Headcount today"
          state={head}
          retry={retryHead}
          value={(h) => num(h.total)}
          detail={`People employed in ${where}`}
          delta={head.kind === "ok" && last.kind === "ok" ? countDelta(head.data.total, last.data.closing, today) : null}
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
          value={(m) =>
            m.year.attritionPercent ? `${m.year.attritionPercent}%` : "—"
          }
          detail="Leavers ÷ average headcount"
          delta={moves.kind === "ok" && last.kind === "ok" ? attritionDelta(moves.data.year.attritionPercent, last.data.rolling12.attritionPercent) : null}
        />
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        {can.attendance && (
          <Card
            title="Attendance today"
            note={`Web check-ins in ${where}`}
            action={<MoreLink href="/reports">Reports</MoreLink>}
          >
            <Body state={att} retry={retryAtt} what="attendance">
              {(a) => {
                if (head.kind !== "ok")
                  return <LoadingRows rows={1} label="Loading headcount" />;
                const present = (a?.rows ?? []).reduce(
                  (s, r) => s + r.people,
                  0,
                );
                const rate = attendanceRate(present, head.data.total);
                return (
                  <div className="grid gap-3">
                    <p className="flex items-baseline gap-3">
                      <span className="text-[32px] leading-10 font-bold text-ac-fg">
                        {rate == null ? "—" : `${rate}%`}
                      </span>
                      <span className="text-[13px] text-ac-muted">
                        {present} of {head.data.total} people checked in
                      </span>
                    </p>
                    <Bar pct={rate ?? 0} />
                    {((home.kind === "ok" && home.data != null) || (marks.kind === "ok" && marks.data != null)) && (
                      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
                        {home.kind === "ok" && home.data != null && (
                          <div className="flex gap-2">
                            <dt className="text-ac-muted">Working from home</dt>
                            <dd className="font-semibold text-ac-fg tabular-nums">{home.data}</dd>
                          </div>
                        )}
                        {marks.kind === "ok" && marks.data != null && (
                          <>
                            <div className="flex gap-2">
                              <dt className="text-ac-muted">Late arrivals</dt>
                              <dd className="font-semibold text-ac-fg tabular-nums">{marks.data.late}</dd>
                            </div>
                            <div className="flex gap-2">
                              <dt className="text-ac-muted">Outside office</dt>
                              <dd className="font-semibold text-ac-fg tabular-nums">{marks.data.outsideOffice}</dd>
                            </div>
                          </>
                        )}
                      </dl>
                    )}
                    <p className="text-[12px] text-ac-muted">
                      Leave, weekly offs and holidays are not subtracted.
                      {home.kind === "ok" && home.data != null && " Working from home is approved requests for today, across every branch."}
                      {marks.kind === "ok" &&
                        marks.data != null &&
                        ` Late and outside office are of the ${marks.data.checkedIn} people who checked in today, by their shift and grace.`}
                    </p>
                  </div>
                );
              }}
            </Body>
          </Card>
        )}
        <Card title="Department distribution" note={`People today in ${where}`}>
          <Body state={head} retry={retryHead} what="headcount">
            {(h) => {
              const depts = departmentTotals(h.rows);
              const max = Math.max(1, ...depts.map((d) => d.total));
              return depts.length === 0 ? (
                <p className="text-[13px] text-ac-muted">Nobody yet.</p>
              ) : (
                <ul className="grid gap-2.5">
                  {depts.map((d) => (
                    <li
                      key={d.name}
                      className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-3 text-[13px]"
                    >
                      <span className="truncate text-ac-fg">{d.name}</span>
                      <Bar pct={(d.total / max) * 100} />
                      <span className="w-8 text-right font-semibold text-ac-fg tabular-nums">
                        {d.total}
                      </span>
                    </li>
                  ))}
                </ul>
              );
            }}
          </Body>
        </Card>
      </div>

      {(can.leave || can.approvals || can.bankChanges) && (
        <div
          className={cn(
            "grid gap-5 lg:grid-cols-2",
            can.leave && (can.approvals || can.bankChanges) && "xl:grid-cols-3",
          )}
        >
          {can.leave && (
            <Card
              title="Leave this month"
              note="Requests starting this month"
              action={<MoreLink href="/hr/leave">Leave policy</MoreLink>}
            >
              <Body state={lv} retry={retryLv} what="leave">
                {(l) => {
                  const t = leaveTotals(l?.rows ?? []);
                  return (
                    <div className="grid gap-4">
                      <dl className="grid grid-cols-2 gap-3">
                        <div>
                          <dt className="text-[12px] text-ac-muted">
                            Days approved
                          </dt>
                          <dd className="text-[24px] leading-8 font-bold text-ac-fg">
                            {num(t.approvedDays)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[12px] text-ac-muted">
                            Requests waiting
                          </dt>
                          <dd className="text-[24px] leading-8 font-bold text-ac-warning">
                            {num(t.pending)}
                          </dd>
                        </div>
                      </dl>
                      <ul className="grid gap-1.5 text-[13px]">
                        {(l?.rows ?? []).map((r) => (
                          <li
                            key={r.leaveType.id}
                            className="flex justify-between gap-3"
                          >
                            <span className="text-ac-fg">
                              {r.leaveType.name}
                            </span>
                            <span className="text-ac-fg-2">
                              {num(r.approvedDays)} days · {r.people}{" "}
                              {r.people === 1 ? "person" : "people"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                }}
              </Body>
            </Card>
          )}
          {can.leave && (
            <Card
              title="On leave today"
              note="Approved leave; not narrowed by the branch filter"
            >
              <Body state={away} retry={retryAway} what="leave for today">
                {(a) => {
                  const rows = groupTeamLeave(a?.data ?? [], today).today;
                  // People, not requests: two requests by one person count once.
                  const people = new Set(rows.map((r) => r.employee.id)).size;
                  const shown = rows.slice(0, 8);
                  return (
                    <div className="grid gap-3">
                      <p className="flex items-baseline gap-2">
                        <span className="text-[24px] leading-8 font-bold text-ac-fg">
                          {people}
                        </span>
                        <span className="text-[13px] text-ac-muted">
                          {a?.nextCursor ? "or more " : ""}
                          {people === 1 ? "person" : "people"} on leave, for all
                          or part of the day
                        </span>
                      </p>
                      {shown.length > 0 && (
                        <ul className="grid gap-1.5 text-[13px]">
                          {shown.map((r) => (
                            <li
                              key={r.id}
                              className="flex flex-wrap justify-between gap-x-3"
                            >
                              <span className="break-words text-ac-fg">
                                {r.employee.displayName}
                              </span>
                              <span className="text-ac-fg-2">
                                {r.leaveType.name} · {dateRange(r)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {rows.length > shown.length && (
                        <p className="text-[12px] text-ac-muted">
                          and {rows.length - shown.length} more
                        </p>
                      )}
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
            >
              <Body state={box} retry={retryBox} what="approvals">
                {(b) => {
                  const kinds = pendingByType(b?.data ?? []);
                  const more = b?.nextCursor ? (
                    <p className="mt-2 text-[12px] text-ac-muted">
                      Counted from the first 50 items; open the inbox for the
                      rest.
                    </p>
                  ) : null;
                  return kinds.length === 0 && !more ? (
                    <p className="text-[13px] text-ac-muted">
                      Nothing waiting.
                    </p>
                  ) : (
                    <>
                      <ul className="divide-y divide-ac-border">
                        {kinds.map((k) => (
                          <li
                            key={k.label}
                            className="flex items-center justify-between gap-3 py-2.5 text-[14px]"
                          >
                            <span className="text-ac-fg">{k.label}</span>
                            <span className="rounded-full bg-ac-warning-soft px-2 text-[12px] font-semibold text-ac-warning">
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
            >
              <Body state={changes} retry={retryChanges} what="bank detail changes">
                {(list) => (
                  <div className="grid gap-1">
                    <p
                      className={cn(
                        "text-[24px] leading-8 font-bold",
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
        </div>
      )}

      <section className={cn(cardClass, "min-w-0")}>
        <div className="px-5 pt-4 pb-3">
          <h2 className="text-[15px] font-semibold text-ac-fg">
            Branch statistics
          </h2>
          <p className="mt-0.5 text-[12px] text-ac-muted">
            People today{can.attendance ? ", today's check-ins" : ""} and
            attrition over 12 months, by branch
          </p>
        </div>
        <Body state={head} retry={retryHead} what="headcount">
          {(h) => {
            const rows = branchStats(
              h.rows,
              att.kind === "ok" && att.data ? att.data.rows : [],
            );
            const present = rows.reduce((s, r) => s + r.present, 0);
            return (
              <BranchAttrition api={api} year={year} ids={rows.map((r) => r.id).filter((id) => id !== "-")}>
                {(rate) => (
              <ScrollRegion label="Branch statistics, scrolls sideways">
                <table
                  aria-label="Branch statistics"
                  className="w-full min-w-[420px] text-[13px]"
                >
                  <thead>
                    <tr className="border-y border-ac-border text-left text-[11px] font-semibold tracking-wide text-ac-muted uppercase">
                      <th scope="col" className="px-5 py-2.5">
                        Branch
                      </th>
                      <th scope="col" className="px-5 py-2.5 text-right">
                        People
                      </th>
                      {can.attendance && (
                        <th scope="col" className="px-5 py-2.5 text-right">
                          Checked in today
                        </th>
                      )}
                      <th scope="col" className="px-5 py-2.5 text-right">
                        Attrition (12 months)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className="border-b border-ac-border">
                        <th
                          scope="row"
                          className="px-5 py-2.5 text-left font-normal text-ac-fg"
                        >
                          {r.name}
                        </th>
                        <td className="px-5 py-2.5 text-right text-ac-fg tabular-nums">
                          {r.active}
                        </td>
                        {can.attendance && (
                          <td className="px-5 py-2.5 text-right text-ac-fg tabular-nums">
                            {attUnknown ? (
                              "—"
                            ) : (
                              <>
                                {r.present}{" "}
                                {r.active > 0 && (
                                  <span className="text-ac-muted">
                                    ({attendanceRate(r.present, r.active)}%)
                                  </span>
                                )}
                              </>
                            )}
                          </td>
                        )}
                        <td className="px-5 py-2.5 text-right text-ac-fg tabular-nums">
                          {rate(r.id)}
                        </td>
                      </tr>
                    ))}
                    <tr className="font-semibold">
                      <th
                        scope="row"
                        className="px-5 py-2.5 text-left text-ac-fg"
                      >
                        All branches
                      </th>
                      <td className="px-5 py-2.5 text-right text-ac-fg tabular-nums">
                        {h.total}
                      </td>
                      {can.attendance && (
                        <td className="px-5 py-2.5 text-right text-ac-fg tabular-nums">
                          {attUnknown ? "—" : present}
                        </td>
                      )}
                      <td className="px-5 py-2.5 text-right text-ac-fg tabular-nums">
                        {moves.kind === "ok" ? percentText(moves.data.year.attritionPercent) : "—"}
                      </td>
                    </tr>
                  </tbody>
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

function Kpi<T>({
  label,
  state,
  retry,
  value,
  detail,
  delta = null,
}: {
  label: string;
  state: Loaded<T>;
  retry: () => void;
  value: (d: T) => string;
  detail: string;
  /** Z-51j: the comparison with last month, when it can be read. */
  delta?: string | null;
}) {
  return (
    <div className="grid content-start gap-1 px-5 py-4">
      <p className="text-[12px] text-ac-muted">{label}</p>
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
        <p className="text-[26px] leading-9 font-bold text-ac-fg tabular-nums">
          {value(state.data)}
        </p>
      )}
      {delta && state.kind === "ok" && <p className="text-[12px] font-medium text-ac-fg-2">{delta}</p>}
      <p className="text-[12px] text-ac-muted">{detail}</p>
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
