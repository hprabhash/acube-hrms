"use client";
// The dashboard (01-01; IMP-071): the landing page after sign-in. Each card reads an endpoint
// that its module already serves and shows its own loading, error and retry. Lists used by
// two cards load once and are shared (review CL-DASH-1 #2). Cards that need an employee record
// are left out for accounts without one, and none of their endpoints is called. Not shown yet
// (KL-97): the week's hours chart, the shift ring and timeline (no shifts), location, and the
// payroll, help desk and handbook links of the design.
import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";
import { CalendarDays, ChevronRight, Clock, FolderKanban } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import {
  cardClass,
  ErrorState,
  LoadingRows,
  primaryClass,
  StatusPill,
} from "@/components/app/kit";
import { goToSignIn, useLoad, type Loaded } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { listNotifications } from "@/features/activity/activity-client";
import {
  clock,
  getToday,
  punch,
} from "@/features/attendance/attendance-client";
import { getMyProfile } from "@/features/employees/employees-client";
import { myBalances, myRequests } from "@/features/leave/leave-client";
import { listMyHolidays } from "@/features/organization/org-client";
import { listMyAssignments } from "@/features/projects/projects-client";
import { mondayOf, myWeeks } from "@/features/timesheets/timesheets-client";
import {
  dayCount,
  daysUntil,
  leaveSummary,
  recentRequests,
  safePath,
  upcomingHolidays,
  type RecentItem,
} from "./dashboard-logic";

type Holiday = Schemas["Holiday"];
type LeaveBalance = Schemas["LeaveBalance"];
type Weeks =
  Awaited<ReturnType<typeof myWeeks>> extends Result<infer T> ? T : never;
type Upcoming = { list: Holiday[]; partial: boolean };

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** "15 Dec" for a YYYY-MM-DD date. */
const dayMonth = (d: string) =>
  `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const weekday = (d: string) => WEEKDAYS[new Date(`${d}T00:00:00Z`).getUTCDay()];
/** "Friday, 25 Dec". */
const dayDate = (d: string) => `${weekday(d)}, ${dayMonth(d)}`;
const longDate = (d: string) => `${dayDate(d)} ${d.slice(0, 4)}`;
/** The company's calendar date of an instant, as YYYY-MM-DD. */
const companyDate = (at: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(at));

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

function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center gap-1 rounded-md text-[13px] font-medium text-ac-link hover:underline"
    >
      {children}
      <ChevronRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
}

/** A card body for one load: rows while loading, a message and retry when it fails. */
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
        message={`Your ${what} could not be loaded. ${failMessage(state)}`}
        onRetry={retry}
      />
    );
  return <>{children(state.data)}</>;
}

const Muted = ({ children }: { children: ReactNode }) => (
  <p className="text-[13px] text-ac-muted">{children}</p>
);

export type DashboardProps = {
  api: ApiClient;
  today: string;
  timeZone: string;
  greeting: string;
  firstName: string;
  organization: string;
  hasEmployee: boolean;
};

export function Dashboard(p: DashboardProps) {
  return p.hasEmployee ? (
    <EmployeeDashboard {...p} />
  ) : (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
      <Hero {...p} role={p.organization}>
        <Muted>
          Your account has no employee record, so leave, attendance, timesheet
          and project cards are not shown. HR can link one.
        </Muted>
      </Hero>
      <Notifications api={p.api} timeZone={p.timeZone} />
    </div>
  );
}

function EmployeeDashboard(p: DashboardProps) {
  const { api, today, timeZone } = p;
  const year = Number(today.slice(0, 4));
  const [profile] = useLoad(() => getMyProfile(api), [api]);
  const [balances, retryBalances] = useLoad(
    () => myBalances(api, year),
    [api, year],
  );
  const [weeks, retryWeeks] = useLoad(() => myWeeks(api), [api]);
  const [holidays, retryHolidays] = useLoad(async (): Promise<
    Result<Upcoming>
  > => {
    const [a, b] = await Promise.all([
      listMyHolidays(api, year),
      listMyHolidays(api, year + 1),
    ]);
    if (a.kind !== "ok") return a;
    const list = upcomingHolidays(
      today,
      a.data,
      b.kind === "ok" ? b.data : [],
      3,
    );
    // Next year's list failing matters only when this year's has nothing left (CL-DASH-1 #7).
    if (b.kind !== "ok" && list.length === 0) return b;
    return { kind: "ok", data: { list, partial: b.kind !== "ok" } };
  }, [api, year, today]);
  const position =
    profile.kind === "ok" ? profile.data.employee?.position : null;
  const role = position
    ? `${position.designation.name} · ${position.department.name} · ${position.branch.name}`
    : p.organization;
  return (
    <div className="grid gap-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
        <div className="grid content-start gap-5">
          <Hero {...p} role={role}>
            <div className="grid gap-3 sm:grid-cols-2">
              <LeaveTile state={balances} retry={retryBalances} />
              <TimesheetTile state={weeks} retry={retryWeeks} today={today} />
            </div>
          </Hero>
          <NextHoliday state={holidays} retry={retryHolidays} today={today} />
        </div>
        <Today api={api} today={today} timeZone={timeZone} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Requests api={api} weeks={weeks} />
        <LeaveBalances state={balances} year={year} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <Projects api={api} today={today} />
        <UpcomingHolidays state={holidays} retry={retryHolidays} />
        <Notifications api={api} timeZone={timeZone} />
      </div>
    </div>
  );
}

function Hero({
  today,
  greeting,
  firstName,
  role,
  children,
}: DashboardProps & { role: string; children: ReactNode }) {
  return (
    <section
      aria-label="Welcome"
      className={cn(
        cardClass,
        "grid content-start gap-4 p-5 [background:var(--ac-hero)]",
      )}
    >
      <div className="grid gap-1">
        <p className="inline-flex w-fit items-center gap-1.5 rounded-full border border-ac-border bg-ac-card px-2.5 py-0.5 text-[12px] text-ac-fg-2">
          <CalendarDays aria-hidden="true" className="size-3.5" />
          {longDate(today)}
        </p>
        <h1 className="text-[22px] leading-8 font-bold text-ac-fg">
          {firstName ? `${greeting}, ${firstName}` : greeting}
        </h1>
        <p className="text-[13px] text-ac-muted">{role}</p>
      </div>
      {children}
    </section>
  );
}

function Tile({
  href,
  label,
  value,
  detail,
  icon,
}: {
  href: string;
  label: string;
  value: string;
  detail: string;
  icon: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="flex min-w-0 items-center gap-3 rounded-lg border border-ac-border bg-ac-card px-4 py-3 hover:bg-ac-hover"
    >
      <span
        aria-hidden="true"
        className="grid size-9 shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-ac-primary-soft-fg"
      >
        {icon}
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="text-[12px] text-ac-muted">{label}</span>
        <span className="text-[17px] leading-6 font-semibold text-ac-fg">
          {value}
        </span>
        <span className="truncate text-[12px] text-ac-muted">{detail}</span>
      </span>
      <ChevronRight
        aria-hidden="true"
        className="size-4 shrink-0 text-ac-muted"
      />
    </Link>
  );
}

function LeaveTile({
  state,
  retry,
}: {
  state: Loaded<LeaveBalance[]>;
  retry: () => void;
}) {
  if (state.kind === "loading")
    return <LoadingRows rows={1} label="Loading leave balance" />;
  if (state.kind !== "ok")
    return (
      <ErrorState
        message={`Your leave balance could not be loaded. ${failMessage(state)}`}
        onRetry={retry}
      />
    );
  const s = leaveSummary(state.data);
  return (
    <Tile
      href="/leave"
      label="Leave balance"
      value={dayCount(s.total)}
      detail={s.parts.join(" · ") || "No allowance set"}
      icon={<CalendarDays className="size-4" />}
    />
  );
}

function TimesheetTile({
  state,
  retry,
  today,
}: {
  state: Loaded<Weeks>;
  retry: () => void;
  today: string;
}) {
  if (state.kind === "loading")
    return <LoadingRows rows={1} label="Loading timesheet" />;
  if (state.kind !== "ok")
    return (
      <ErrorState
        message={`Your timesheet could not be loaded. ${failMessage(state)}`}
        onRetry={retry}
      />
    );
  const week = state.data.data.find((w) => w.weekStart === mondayOf(today));
  const detail = !week
    ? "Nothing logged yet"
    : week.status === "draft"
      ? "Draft · not submitted"
      : `Week ${week.status}`;
  return (
    <Tile
      href="/timesheets"
      label="Timesheet this week"
      value={`${week?.actualHours ?? 0} h`}
      detail={detail}
      icon={<Clock className="size-4" />}
    />
  );
}

function Today({
  api,
  today,
  timeZone,
}: {
  api: ApiClient;
  today: string;
  timeZone: string;
}) {
  const [loaded, retry] = useLoad(() => getToday(api), [api]);
  // The day as re-read after a punch; it replaces the first load until the next retry.
  const [fresh, setFresh] = useState<Loaded<Schemas["Today"]> | null>(null);
  const state = fresh ?? loaded;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One punch at a time, even for two clicks in the same tick; the button stays disabled
  // until the day is read again (CL-DASH-1 #5).
  const inFlight = useRef(false);
  async function go(direction: "in" | "out") {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const r = await punch(api, direction);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") setError(failMessage(r));
    const again = await getToday(api);
    if (again.kind === "signed_out") return goToSignIn();
    setFresh(again);
    inFlight.current = false;
    setBusy(false);
  }
  const reload = () => {
    setFresh(null);
    retry();
  };
  return (
    <Card
      title="Today"
      note={longDate(today)}
      action={<MoreLink href="/attendance">Attendance</MoreLink>}
    >
      <Body state={state} retry={reload} what="attendance">
        {(t) => {
          const last = t.punches.at(-1);
          const words =
            t.checkedIn && last
              ? `Checked in at ${clock(last.punchedAt, timeZone)}`
              : last
                ? `Checked out at ${clock(last.punchedAt, timeZone)}`
                : "Not checked in yet";
          return (
            <div className="grid gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill
                  status={t.checkedIn ? "active" : "inactive"}
                  label={t.checkedIn ? "Checked in" : "Not checked in"}
                />
                <p className="text-[14px] font-medium text-ac-fg">{words}</p>
              </div>
              {t.punches.length > 0 && (
                <ol
                  aria-label="Today's check-ins"
                  className="grid gap-1 text-[13px] text-ac-fg-2"
                >
                  {t.punches.map((x) => (
                    <li key={x.id}>
                      {x.direction === "in" ? "In" : "Out"} ·{" "}
                      {clock(x.punchedAt, timeZone)}
                    </li>
                  ))}
                </ol>
              )}
              {error && (
                <p role="alert" className="text-[13px] text-ac-error">
                  {error}
                </p>
              )}
              <button
                type="button"
                className={cn(primaryClass, "w-full")}
                disabled={busy}
                onClick={() => void go(t.checkedIn ? "out" : "in")}
              >
                {t.checkedIn ? "Check out" : "Check in"}
              </button>
            </div>
          );
        }}
      </Body>
    </Card>
  );
}

function NextHoliday({
  state,
  retry,
  today,
}: {
  state: Loaded<Upcoming>;
  retry: () => void;
  today: string;
}) {
  return (
    <Card
      title="Next holiday"
      action={<MoreLink href="/holidays">Holidays</MoreLink>}
    >
      <Body state={state} retry={retry} what="holidays">
        {({ list }) => {
          const [next, after] = list;
          if (!next)
            return <Muted>No more published holidays for your branch.</Muted>;
          const n = daysUntil(today, next.date);
          return (
            <div className="flex flex-wrap items-center gap-4">
              <DateTile date={next.date} />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold text-ac-fg">
                  {next.name}
                </p>
                <p className="text-[13px] text-ac-muted">
                  {dayDate(next.date)}
                </p>
                <p className="mt-1 w-fit rounded-full bg-ac-success-soft px-2 py-0.5 text-[12px] font-semibold text-ac-success">
                  {n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`}
                </p>
              </div>
              {after && (
                <p className="text-right text-[12px] text-ac-muted">
                  After that
                  <br />
                  <span className="text-[13px] font-medium text-ac-fg">
                    {after.name}, {dayMonth(after.date)}
                  </span>
                </p>
              )}
            </div>
          );
        }}
      </Body>
    </Card>
  );
}

function DateTile({ date }: { date: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid w-12 shrink-0 justify-items-center rounded-lg border border-ac-border bg-ac-card py-1"
    >
      <span className="text-[11px] font-semibold text-ac-muted uppercase">
        {MONTHS[Number(date.slice(5, 7)) - 1]}
      </span>
      <span className="text-[18px] leading-6 font-bold text-ac-fg">
        {Number(date.slice(8, 10))}
      </span>
    </span>
  );
}

function LeaveBalances({
  state,
  year,
}: {
  state: Loaded<LeaveBalance[]>;
  year: number;
}) {
  // Loading and failure are shown once, by the leave tile above, from the same load.
  if (state.kind !== "ok") return null;
  return (
    <Card
      title="Leave balance"
      note={`Available days for ${year}`}
      action={<MoreLink href="/leave">Apply</MoreLink>}
    >
      {state.data.length === 0 ? (
        <Muted>No leave types yet.</Muted>
      ) : (
        <ul className="grid gap-3">
          {state.data.map((b) => {
            const allowance =
              b.allowance == null
                ? null
                : Number(b.allowance) + Number(b.adjusted);
            const available = b.available == null ? null : Number(b.available);
            const pct =
              allowance && available != null
                ? Math.max(
                    0,
                    Math.min(100, Math.round((available / allowance) * 100)),
                  )
                : 0;
            return (
              <li key={b.leaveType.id} className="grid gap-1">
                <div className="flex justify-between gap-3 text-[13px]">
                  <span className="text-ac-fg">{b.leaveType.name}</span>
                  <span className="text-ac-fg-2">
                    {available == null
                      ? "No allowance"
                      : `${available} of ${allowance} days`}
                  </span>
                </div>
                {available != null && (
                  <span
                    aria-hidden="true"
                    className="h-1.5 overflow-hidden rounded-full bg-ac-hover"
                  >
                    <span
                      className="block h-full rounded-full bg-ac-primary"
                      style={{ width: `${pct}%` }}
                    />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Requests({ api, weeks }: { api: ApiClient; weeks: Loaded<Weeks> }) {
  const [leave, retry] = useLoad(() => myRequests(api), [api]);
  const state: Loaded<RecentItem[]> =
    leave.kind === "loading" || weeks.kind === "loading"
      ? { kind: "loading" }
      : leave.kind !== "ok"
        ? leave
        : weeks.kind !== "ok"
          ? weeks
          : {
              kind: "ok",
              data: recentRequests(
                leave.data.data.map((r) => ({
                  id: r.id,
                  kind: "leave",
                  title: `${r.leaveType.name} · ${dayMonth(r.startDate)}`,
                  detail: dayCount(Number(r.days)),
                  status: r.status,
                  at: r.createdAt,
                })),
                weeks.data.data.map((w) => ({
                  id: w.id,
                  kind: "timesheet",
                  title: `Timesheet · week of ${dayMonth(w.weekStart)}`,
                  detail: `${w.actualHours} h`,
                  status: w.status,
                  at: w.submittedAt ?? `${w.weekStart}T00:00:00Z`,
                })),
                5,
              ),
            };
  return (
    <Card
      title="Requests"
      note="Your leave and timesheets, newest first"
      action={<MoreLink href="/leave">Leave</MoreLink>}
    >
      <Body state={state} retry={retry} what="requests">
        {(items) =>
          items.length === 0 ? (
            <Muted>Nothing yet.</Muted>
          ) : (
            <ul className="divide-y divide-ac-border">
              {items.map((r) => (
                <li
                  key={`${r.kind}-${r.id}`}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] text-ac-fg">
                      {r.title}
                    </span>
                    <span className="block text-[12px] text-ac-muted">
                      {r.detail}
                    </span>
                  </span>
                  <StatusPill status={r.status} />
                </li>
              ))}
            </ul>
          )
        }
      </Body>
    </Card>
  );
}

function Projects({ api, today }: { api: ApiClient; today: string }) {
  const [state, retry] = useLoad(() => listMyAssignments(api), [api]);
  return (
    <Card
      title="Assigned projects"
      note="Projects you can log time against"
      action={<MoreLink href="/me/projects">All</MoreLink>}
    >
      <Body state={state} retry={retry} what="projects">
        {(page) => {
          const current = page.data
            .filter(
              (a) =>
                a.startDate <= today &&
                (a.endDate == null || a.endDate >= today),
            )
            .slice(0, 4);
          return current.length === 0 ? (
            <Muted>No current assignments.</Muted>
          ) : (
            <ul className="divide-y divide-ac-border">
              {current.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-2.5">
                  <span
                    aria-hidden="true"
                    className="grid size-8 shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-ac-primary-soft-fg"
                  >
                    <FolderKanban className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] text-ac-fg">
                      {a.project.name}
                    </span>
                    <span className="block truncate text-[12px] text-ac-muted">
                      {[
                        a.project.code,
                        a.roleOnProject,
                        a.billable ? "billable" : "non-billable",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-[12px] text-ac-muted">
                    {a.endDate ? `to ${dayMonth(a.endDate)}` : "Ongoing"}
                  </span>
                </li>
              ))}
            </ul>
          );
        }}
      </Body>
    </Card>
  );
}

function UpcomingHolidays({
  state,
  retry,
}: {
  state: Loaded<Upcoming>;
  retry: () => void;
}) {
  return (
    <Card
      title="Upcoming holidays"
      note="Your branch and the whole organisation"
      action={<MoreLink href="/holidays">All</MoreLink>}
    >
      <Body state={state} retry={retry} what="holidays">
        {({ list, partial }) =>
          list.length === 0 ? (
            <Muted>No more published holidays.</Muted>
          ) : (
            <>
              <ul className="grid gap-3">
                {list.map((h) => (
                  <li key={h.id} className="flex items-center gap-3">
                    <DateTile date={h.date} />
                    <span>
                      <span className="block text-[14px] text-ac-fg">
                        {h.name}
                      </span>
                      <span className="block text-[12px] text-ac-muted">
                        {dayDate(h.date)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              {partial && (
                <p className="mt-3 text-[12px] text-ac-muted">
                  Next year&apos;s list could not be loaded.
                </p>
              )}
            </>
          )
        }
      </Body>
    </Card>
  );
}

function Notifications({
  api,
  timeZone,
}: {
  api: ApiClient;
  timeZone: string;
}) {
  const [state, retry] = useLoad(() => listNotifications(api), [api]);
  return (
    <Card
      title="Recent notifications"
      action={<MoreLink href="/notifications">View all</MoreLink>}
    >
      <Body state={state} retry={retry} what="notifications">
        {(page) =>
          page.data.length === 0 ? (
            <Muted>You are all caught up.</Muted>
          ) : (
            <ul className="divide-y divide-ac-border">
              {page.data.slice(0, 4).map((n) => {
                const href = safePath(n.linkPath);
                return (
                  <li key={n.id} className="flex gap-2 py-2.5">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-1.5 size-1.5 shrink-0 rounded-full",
                        n.readAt ? "bg-ac-border" : "bg-ac-primary",
                      )}
                    />
                    <span className="min-w-0">
                      {href ? (
                        <Link
                          href={href}
                          className="text-[14px] text-ac-fg hover:underline"
                        >
                          {n.title}
                        </Link>
                      ) : (
                        <span className="text-[14px] text-ac-fg">
                          {n.title}
                        </span>
                      )}
                      <span className="block text-[12px] text-ac-muted">
                        {n.readAt ? "" : "Unread · "}
                        {dayMonth(companyDate(n.createdAt, timeZone))}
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
