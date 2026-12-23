"use client";
// The dashboard (01-01; IMP-071): the landing page after sign-in. Each card reads an endpoint
// that its module already serves and shows its own loading, error and retry. Lists used by
// two cards load once and are shared (review CL-DASH-1 #2). Cards that need an employee record
// are left out for accounts without one, and none of their endpoints is called. Not shown yet
// (KL-97): the week's hours chart, the shift ring and timeline (no shifts), location, and the
// payroll, help desk and handbook links of the design. The look follows the 2026-12-12 design
// export (Main.dc.html; IMP-076): the hero with its avatar, the holiday link, and the week's
// hours by day and by project.
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CalendarDays, ChevronRight, Clock, History, FolderKanban } from "lucide-react";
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
import { announceChange, listNotifications, markRead } from "@/features/notifications/notifications-client";
import { cardWhen, withinDays } from "@/features/notifications/notifications-logic";
import { myFeed } from "@/features/announcements/announcements-client";
import { PostIcon } from "@/features/announcements/announcement-parts";
import {
  clock,
  getToday,
  myMonth,
  punch,
} from "@/features/attendance/attendance-client";
import { getMyProfile } from "@/features/employees/employees-client";
import { myBalances, myRequests } from "@/features/leave/leave-client";
import { listMyHolidays } from "@/features/organization/org-client";
import { listMyAssignments } from "@/features/projects/projects-client";
import { initials } from "@/components/shell/account-menu";
import { addDays, mondayOf, myWeek, myWeeks, STATUS_WORDS } from "@/features/timesheets/timesheets-client";
import {
  dayCount,
  daysUntil,
  duration,
  hoursByProject,
  weekBars,
  workedMinutes,
  leaveSummary,
  recentRequests,
  safePath,
  shiftView,
  upcomingHolidays,
  type RecentItem,
  type ShiftView,
} from "./dashboard-logic";
import { RetentionReminder } from "./retention-reminder";
import "./dashboard.css";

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
const FULL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "Saturday, 12 December 2026", as the design's hero writes it. */
const fullDate = (d: string) => `${weekday(d)}, ${Number(d.slice(8, 10))} ${FULL_MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
/** "7 – 13 Dec", or "30 Nov – 6 Dec" across a month. */
const range = (a: string, b: string) =>
  a.slice(5, 7) === b.slice(5, 7) ? `${Number(a.slice(8, 10))} – ${dayMonth(b)}` : `${dayMonth(a)} – ${dayMonth(b)}`;
const hours1 = (h: number) => `${h.toFixed(1)} h`;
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
  /** For the hero's initials; the first name when absent. */
  fullName?: string;
  organization: string;
  hasEmployee: boolean;
  /** Holds organization.settings.manage for all branches: sees the retention reminder (Z-42, D-19). */
  canManageSettings?: boolean;
};

export function Dashboard(p: DashboardProps) {
  return p.hasEmployee ? (
    <EmployeeDashboard {...p} />
  ) : (
    <div className="ac-dash grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
      <div className="lg:col-span-2 empty:hidden">
        <RetentionReminder api={p.api} show={!!p.canManageSettings} />
      </div>
      <Hero {...p} role={p.organization}>
        <Muted>
          Your account has no employee record, so leave, attendance, timesheet
          and project cards are not shown. HR can link one.
        </Muted>
      </Hero>
      <Notifications api={p.api} timeZone={p.timeZone} today={p.today} />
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
    <div className="ac-dash grid gap-5">
      <RetentionReminder api={api} show={!!p.canManageSettings} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-5">
          <Hero {...p} role={role}>
            <div className="dhero-tiles">
              <LeaveTile state={balances} retry={retryBalances} />
              <TimesheetTile state={weeks} retry={retryWeeks} today={today} />
            </div>
          </Hero>
          <NextHoliday state={holidays} retry={retryHolidays} today={today} />
          <PinnedAnnouncements api={api} timeZone={timeZone} />
        </div>
        <Today api={api} today={today} timeZone={timeZone} branch={position?.branch.name ?? null} />
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <ThisWeek api={api} today={today} />
        <LeaveBalances state={balances} year={year} />
      </div>
      <Requests api={api} weeks={weeks} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Projects api={api} today={today} />
        <UpcomingHolidays state={holidays} retry={retryHolidays} />
        <Notifications api={api} timeZone={timeZone} today={today} />
      </div>
    </div>
  );
}

/** The design's hero art: three outlined cubes in the corner (Main.dc.html `.dhero-art`). */
function HeroArt() {
  return (
    <div className="dhero-art" aria-hidden="true" data-bleed>
      <svg width="360" height="300" viewBox="0 0 360 300" fill="none" stroke="var(--ac-c5)" strokeWidth="1" className="pointer-events-none absolute top-[-30px] right-[-40px] opacity-50">
        <path d="M220 20 300 66 220 112 140 66Z" />
        <path d="M140 66v92l80 46v-92M300 66v92l-80 46" />
        <path d="M290 120 340 149 290 178 240 149Z" />
        <path d="M240 149v58l50 29v-58M340 149v58l-50 29" />
        <path d="M120 170 160 193 120 216 80 193Z" />
        <path d="M80 193v46l40 23v-46M160 193v46l-40 23" />
      </svg>
    </div>
  );
}

function Hero({
  today,
  greeting,
  firstName,
  fullName,
  role,
  hasEmployee,
  children,
}: DashboardProps & { role: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="enter dhero">
      <HeroArt />
      <div className="relative flex items-center gap-4">
        <span aria-hidden="true" className="dhero-av">
          {initials(fullName || firstName || "?")}
          <span />
        </span>
        <div className="min-w-0">
          <span className="dhero-date">
            <CalendarDays aria-hidden="true" className="size-3" strokeWidth={1.75} />
            {fullDate(today)}
          </span>
          <h1 id={id} className="mt-1.5 text-[26px] leading-8 font-[650] tracking-[-0.02em] text-ac-fg">
            {firstName ? `${greeting}, ${firstName}` : greeting}
          </h1>
          {/* NFR-04a: the role becomes "designation · department · branch" once the profile
              loads, two lines on a phone; the space is held from the start so nothing moves. */}
          <p className={cn("mt-0.5 text-[13px] text-ac-fg-2", hasEmployee && "max-sm:min-h-[2lh]")}>{role}</p>
        </div>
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
  tone = "primary",
}: {
  href: string;
  label: string;
  value: string;
  detail: string;
  icon: ReactNode;
  tone?: "primary" | "warning";
}) {
  return (
    <Link href={href} className="dtile">
      <span
        aria-hidden="true"
        className={cn("dtile-ic", tone === "warning" ? "bg-ac-warning-soft text-ac-warning" : "bg-ac-primary-soft text-ac-primary-soft-fg")}
      >
        {icon}
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="text-[12px] text-ac-muted">{label}</span>
        <span className="truncate text-[15px] font-[650] text-ac-fg">{value}</span>
        <span className="truncate text-[11px] text-ac-muted">{detail}</span>
      </span>
      <span className="dtile-go" aria-hidden="true">
        <ChevronRight className="size-3.5" />
      </span>
    </Link>
  );
}

/** A hero tile's place while it loads: the tile's own box, icon and three lines in the tile's
 * text sizes (each a non-breaking space), so the tile replaces it without moving anything
 * (NFR-04a: on a phone the tiles stack, and a shorter bar shifted the page by CLS 0.13). */
function TileLoading({ label }: { label: string }) {
  const line = "rounded bg-ac-hover text-transparent";
  return (
    <div role="status" aria-label={label} className="dtile">
      <span aria-hidden="true" className="dtile-ic animate-pulse bg-ac-hover" />
      <span aria-hidden="true" className="grid min-w-0 flex-1 animate-pulse justify-items-start">
        <span data-tile-line className={cn(line, "w-20 text-[12px]")}>{"\u00a0"}</span>
        <span data-tile-line className={cn(line, "w-16 text-[15px] font-[650]")}>{"\u00a0"}</span>
        <span data-tile-line className={cn(line, "w-28 text-[11px]")}>{"\u00a0"}</span>
      </span>
    </div>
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
    return <TileLoading label="Loading leave balance" />;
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
    return <TileLoading label="Loading timesheet" />;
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
      tone="warning"
      icon={<Clock className="size-4" />}
    />
  );
}

/** Z-51g (KL-97): where the person works and, where the branch geofence is on, the latest punch's side. */
function locationText(branch: string, location?: "inside" | "outside"): string {
  if (location === "inside") return `${branch} · In geofence`;
  if (location === "outside") return `${branch} · Outside the office`;
  return branch;
}

function Today({
  api,
  today,
  timeZone,
  branch = null,
}: {
  api: ApiClient;
  today: string;
  timeZone: string;
  /** Z-51g (KL-97): the position's branch, for the Location fact; null while unknown. */
  branch?: string | null;
}) {
  const [loaded, retry] = useLoad(() => getToday(api), [api]);
  // Z-51c (IMP-348): the day's scheduled shift, for the ring and the timeline; none drawn without it.
  const [month] = useLoad(() => myMonth(api, today.slice(0, 7)), [api, today]);
  const dayShift = month.kind === "ok" ? (month.data.data.find((d) => d.date === today)?.shift ?? null) : null;
  // The day as re-read after a punch; it replaces the first load until the next retry.
  const [fresh, setFresh] = useState<Loaded<Schemas["Today"]> | null>(null);
  const state = fresh ?? loaded;
  const [busy, setBusy] = useState(false);
  // "Worked so far" advances each minute while checked in (CX-DASH-1).
  const checkedIn = state.kind === "ok" && state.data.checkedIn;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!checkedIn) return;
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, [checkedIn]);
  const [error, setError] = useState<string | null>(null);
  // One punch at a time, even for two clicks in the same tick; the button stays disabled
  // until the day is read again (CL-DASH-1 #5).
  const inFlight = useRef(false);
  async function go(direction: "in" | "out") {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    // Z-33a (D-22): with the position where the branch geofence is on.
    const r = await punch(api, direction, state.kind === "ok" && state.data.locationRequested);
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
                <span className={cn("dpill", t.checkedIn ? "bg-ac-success-soft text-ac-success" : "bg-ac-surface-2 text-ac-fg-2")}>
                  <span aria-hidden="true" className={cn("dpill-dot", t.checkedIn && "live")} />
                  {t.checkedIn ? "Checked in" : "Not checked in"}
                </span>
                <p className="text-[14px] font-medium text-ac-fg">{words}</p>
              </div>
              {dayShift && <ShiftRing view={shiftView(dayShift, t.punches, now, timeZone, t.checkedIn)} worked={duration(workedMinutes(t.punches, now))} />}
              {t.punches.length > 0 && (
                // The design's facts beside the ring (Main.dc.html `.datt-dl`), with the location
                // (Z-51g, IMP-365): the branch, and the latest punch's geofence result where it is on.
                <dl className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
                  {[
                    { k: "First check-in", v: clock(t.punches.find((x) => x.direction === "in")?.punchedAt ?? t.punches[0]!.punchedAt, timeZone) },
                    { k: t.checkedIn ? "Worked so far" : "Worked today", v: duration(workedMinutes(t.punches, now)) },
                    {
                      k: dayShift && t.checkedIn ? "Shift ends" : "Last check-out",
                      v: (() => {
                        if (dayShift && t.checkedIn) return shiftView(dayShift, t.punches, now, timeZone, true).ends;
                        const out = t.punches.filter((x) => x.direction === "out").at(-1);
                        return out ? clock(out.punchedAt, timeZone) : "Not yet";
                      })(),
                    },
                    ...(branch ? [{ k: "Location", v: locationText(branch, t.punches.at(-1)?.location) }] : []),
                  ].map((f) => (
                    <div key={f.k} className="min-w-0">
                      <dt className="text-[11px] text-ac-muted">{f.k}</dt>
                      <dd className="text-[13px] font-semibold break-words text-ac-fg tabular-nums">{f.v}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {error && (
                <p role="alert" className="text-[13px] text-ac-error">
                  {error}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  className={cn(primaryClass, "h-10 flex-1 rounded-[10px] text-[14px]")}
                  disabled={busy}
                  onClick={() => void go(t.checkedIn ? "out" : "in")}
                >
                  {t.checkedIn ? "Check out" : "Check in"}
                </button>
                <Link
                  href="/attendance"
                  aria-label="Attendance history"
                  className="grid size-10 shrink-0 place-items-center rounded-[10px] border border-ac-border-strong bg-ac-card text-ac-fg hover:bg-ac-hover"
                >
                  <History aria-hidden="true" className="size-4" strokeWidth={1.75} />
                </Link>
              </div>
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
  if (state.kind !== "ok" || state.data.list.length === 0)
    return (
      <Card title="Next holiday" action={<MoreLink href="/holidays">Holidays</MoreLink>} className="enter enter-2">
        <Body state={state} retry={retry} what="holidays">
          {() => <Muted>No more published holidays for your branch.</Muted>}
        </Body>
      </Card>
    );
  const [next, after] = state.data.list;
  const n = daysUntil(today, next!.date);
  const when = n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`;
  return (
    <Link href="/holidays" className="enter enter-2 dhol">
      <span className="dhol-date" aria-hidden="true">
        <span>{Number(next!.date.slice(8, 10))}</span>
        <span>{MONTHS[Number(next!.date.slice(5, 7)) - 1]!.toUpperCase()}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold tracking-[0.06em] text-ac-muted uppercase">Next holiday</span>
          <span className="dhol-chip">{when}</span>
        </span>
        <span className="mt-0.5 block text-[16px] font-[650] text-ac-fg">{next!.name}</span>
        <span className="block text-[12px] text-ac-muted">{dayDate(next!.date)}</span>
      </span>
      <span className="dhol-next">
        <span className="text-[11px] text-ac-muted">After that</span>
        {after ? (
          <>
            <span className="text-[13px] font-semibold text-ac-fg">{after.name}</span>
            <span className="text-[12px] text-ac-fg-2">{dayMonth(after.date)}</span>
          </>
        ) : (
          <>
            <span className="text-[13px] font-semibold text-ac-fg">{Number(next!.date.slice(0, 4)) + 1} list</span>
            <span className="text-[12px] text-ac-fg-2">Not published yet</span>
          </>
        )}
      </span>
      <span className="dtile-go" aria-hidden="true">
        <ChevronRight className="size-4" />
      </span>
    </Link>
  );
}

const BAR_COLOURS = ["var(--ac-c2)", "var(--ac-c4)", "var(--ac-c6)", "var(--ac-c3)", "var(--ac-c5)"];
const LONG_DAYS: Record<string, string> = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };

/** The design's "This week" card: actual hours per day, and last week by project. */
function ThisWeek({ api, today }: { api: ApiClient; today: string }) {
  const ws = mondayOf(today);
  const prev = addDays(ws, -7);
  const [cur, retry] = useLoad(() => myWeek(api, ws), [api, ws]);
  const [last, retryLast] = useLoad(() => myWeek(api, prev), [api, prev]);
  const id = useId();
  const bars = cur.kind === "ok" ? weekBars(cur.data.entries, ws, today) : [];
  const total = bars.reduce((s, b) => s + b.hours, 0);
  const said = bars
    .map((b) => `${LONG_DAYS[b.day]} ${b.future ? "not yet" : `${b.hours}${b.isToday ? " so far" : ""}`}`)
    .join(", ");
  return (
    <section aria-labelledby={id} className={cn(cardClass, "enter enter-3 flex min-w-0 flex-col")}>
      <div className="flex items-start gap-3 px-5 pt-[18px] pb-3.5">
        <div className="min-w-0 flex-1">
          <h2 id={id} className="text-[15px] leading-[22px] font-semibold text-ac-fg">
            This week · {range(ws, addDays(ws, 6))}
          </h2>
          <p className="mt-0.5 text-[12px] leading-[18px] text-ac-muted">
            Actual hours from your timesheet entries. No daily minimum is assumed.
          </p>
        </div>
        {cur.kind === "ok" && (
          <div className="text-right">
            <div className="text-[22px] leading-7 font-semibold text-ac-fg tabular-nums">{hours1(total)}</div>
            <div className="text-[12px] text-ac-muted">logged so far</div>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-7 px-5 pt-1 pb-5">
        <div className="min-w-0 flex-[1.2_1_300px]">
          <Body state={cur} retry={retry} what="timesheet week">
            {() => (
              <div role="img" aria-label={`Hours per day: ${said}`} className="grid h-[168px] grid-cols-7 items-end gap-2.5">
                {bars.map((b) => (
                  <div key={b.date} aria-hidden="true" className="flex h-full flex-col items-center justify-end gap-1.5">
                    <span className={cn("text-[12px] font-semibold tabular-nums", b.future ? "text-ac-faint" : b.hours === 0 ? "text-ac-muted" : "text-ac-fg")}>
                      {b.future ? "–" : b.hours.toFixed(1)}
                    </span>
                    <div
                      className={cn(
                        "w-full max-w-[34px] rounded-[3px_3px_1px_1px]",
                        b.future || b.hours === 0 ? "border border-dashed border-ac-border-strong" : "",
                      )}
                      style={{
                        height: `${b.hours > 0 ? Math.max(4, Math.round(b.share * 96)) : 4}px`,
                        background: b.hours > 0 ? (b.isToday ? "var(--ac-c4)" : "var(--ac-c2)") : "transparent",
                      }}
                    />
                    <span className={cn("text-[12px]", b.isToday ? "font-semibold text-ac-fg" : "text-ac-muted")}>{b.day}</span>
                  </div>
                ))}
              </div>
            )}
          </Body>
        </div>
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-3">
          <Body state={last} retry={retryLast} what="last week's timesheet">
            {(w) => {
              const rows = hoursByProject(w.entries);
              const sum = rows.reduce((s, r) => s + r.hours, 0);
              return (
                <>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[12px] font-semibold text-ac-fg-2">Last week by project</span>
                    <span className="text-[12px] text-ac-muted tabular-nums">
                      {hours1(sum)} · {STATUS_WORDS[w.status].toLowerCase()}
                    </span>
                  </div>
                  {rows.length === 0 ? (
                    <Muted>Nothing logged last week.</Muted>
                  ) : (
                    <>
                      <div aria-hidden="true" className="flex h-2.5 gap-0.5 overflow-hidden rounded-[2px]">
                        {rows.map((r, i) => (
                          <div key={r.id} style={{ flex: r.hours, background: BAR_COLOURS[i % BAR_COLOURS.length] }} />
                        ))}
                      </div>
                      <ul aria-label="Last week by project" className="flex flex-col gap-2 text-[13px]">
                        {rows.map((r, i) => (
                          <li key={r.id} className="flex items-center gap-2">
                            <span aria-hidden="true" className="size-2 shrink-0 rounded-[2px]" style={{ background: BAR_COLOURS[i % BAR_COLOURS.length] }} />
                            <span className="min-w-0 flex-1 truncate text-ac-fg">{r.label}</span>
                            <span className="font-semibold text-ac-fg tabular-nums">{hours1(r.hours)}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </>
              );
            }}
          </Body>
        </div>
      </div>
    </section>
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

/** HR's pinned announcements (IMP-116 point 9; "Pinned posts stay at the top of everyone's
 * dashboard", Announcements.dc.html L1973). No dashboard file draws this card, so it uses the
 * dashboard's card; each post opens on the reader. */
function PinnedAnnouncements({ api, timeZone }: { api: ApiClient; timeZone: string }) {
  const [state, retry] = useLoad(() => myFeed(api), [api]);
  return (
    <Card title="Pinned announcements" note="From HR, for you" action={<MoreLink href="/announcements">All</MoreLink>} className="enter enter-2">
      <Body state={state} retry={retry} what="announcements">
        {(feed) => {
          const pinned = feed.data.filter((p) => p.pinned).slice(0, 3);
          return pinned.length === 0 ? (
            <Muted>Nothing is pinned right now.</Muted>
          ) : (
            <ul className="divide-y divide-ac-border">
              {pinned.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  <PostIcon size="sm" />
                  <span className="min-w-0 flex-1">
                    <Link href={`/announcements#announcement-${p.id}`} className={cn("block text-[14px] break-words text-ac-fg hover:underline", !p.read && "font-semibold")}>
                      {p.title}
                    </Link>
                    <span className="block text-[12px] text-ac-muted">{`${dayMonth(companyDate(p.publishedAt, timeZone))}${p.read ? "" : " · Unread"}`}</span>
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

// "Recent notifications" (Main.dc.html L1204-1214, L1680-1684; IMP-136): the last 7 days in the
// company's time zone, each with a dot (primary while unread), its title (a link that also marks
// it read) and "Today, 10:05", "Yesterday" or "27 Nov".
function Notifications({
  api,
  timeZone,
  today,
}: {
  api: ApiClient;
  timeZone: string;
  today: string;
}) {
  const [state, retry] = useLoad(() => listNotifications(api, { limit: 10 }), [api]);
  return (
    <Card
      title="Recent notifications"
      note="Last 7 days"
      action={<MoreLink href="/notifications">View all</MoreLink>}
    >
      <Body state={state} retry={retry} what="notifications">
        {(page) => {
          const recent = page.data.filter((n) => withinDays(n.createdAt, today, timeZone, 7)).slice(0, 4);
          return recent.length === 0 ? (
            <Muted>You are all caught up.</Muted>
          ) : (
            <ul className="divide-y divide-ac-border">
              {recent.map((n) => {
                const href = safePath(n.linkPath);
                return (
                  <li key={n.id} className="flex gap-2.5 py-3">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-1.5 size-1.5 shrink-0 rounded-full",
                        n.readAt ? "bg-ac-border-strong" : "bg-ac-primary",
                      )}
                    />
                    <span className="min-w-0">
                      {href ? (
                        <Link
                          href={href}
                          onClick={() => {
                            if (!n.readAt) void markRead(api, n.id).then(announceChange);
                          }}
                          className="text-[13px] break-words text-ac-fg hover:underline"
                        >
                          {n.title}
                        </Link>
                      ) : (
                        <span className="text-[13px] break-words text-ac-fg">
                          {n.title}
                        </span>
                      )}
                      <span className="block text-[12px] text-ac-muted tabular-nums">
                        {n.readAt ? "" : "Unread · "}
                        {cardWhen(n.createdAt, today, timeZone)}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          );
        }}
      </Body>
    </Card>
  );
}

/** The ring of time worked against the day's shift and the day's timeline (Z-51c, IMP-348;
 * Main.dc.html `.datt`). Both are images with a text equivalent. */
function ShiftRing({ view, worked }: { view: ShiftView; worked: string }) {
  const c = 2 * Math.PI * 48;
  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-4">
        <div className="relative size-[112px] shrink-0">
          <svg width="112" height="112" viewBox="0 0 112 112" role="img" aria-label={`${worked} worked of a ${view.shiftWords} shift`}>
            <circle cx="56" cy="56" r="48" fill="none" strokeWidth="10" className="stroke-ac-surface-2" />
            <circle
              cx="56"
              cy="56"
              r="48"
              fill="none"
              strokeWidth="10"
              strokeLinecap="round"
              transform="rotate(-90 56 56)"
              className="stroke-ac-primary transition-[stroke-dasharray] duration-500 motion-reduce:transition-none"
              strokeDasharray={`${((c * view.percent) / 100).toFixed(1)} ${c.toFixed(1)}`}
            />
          </svg>
          <div aria-hidden="true" className="absolute inset-0 grid place-content-center text-center">
            <span className="text-[20px] font-bold tracking-tight text-ac-fg tabular-nums">{worked}</span>
            <span className="text-[11px] text-ac-muted">of {view.shiftWords} shift</span>
          </div>
        </div>
      </div>
      {view.line && (
        <div>
          <div role="img" aria-label={view.line.label} className="relative h-2.5 rounded-[5px] bg-ac-surface-2">
            <span
              className="absolute inset-y-0 rounded-[5px] bg-[repeating-linear-gradient(135deg,var(--ac-border)_0_2px,transparent_2px_6px)]"
              style={{ left: `${view.line.shift.left}%`, width: `${view.line.shift.width}%` }}
            />
            {view.line.work.map((w, i) => (
              <span key={i} className="absolute inset-y-0 rounded-[5px] bg-ac-primary" style={{ left: `${w.left}%`, width: `${w.width}%` }} />
            ))}
            {view.line.now != null && (
              <span className="absolute -top-1 -ml-px h-[18px] w-0.5 rounded-[1px] bg-ac-fg shadow-[0_0_0_3px_var(--ac-card)]" style={{ left: `${view.line.now}%` }} />
            )}
          </div>
          <div aria-hidden="true" className="relative mt-1.5 h-4 text-[11px] text-ac-muted tabular-nums">
            {view.line.ticks.map((t, i, all) => (
              <span
                key={t.label}
                className={cn("absolute top-0", i === 0 ? "" : i === all.length - 1 && t.at >= 95 ? "-translate-x-full" : "-translate-x-1/2")}
                style={{ left: `${t.at}%` }}
              >
                {t.label}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
