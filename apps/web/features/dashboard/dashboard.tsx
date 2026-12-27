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
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Calendar, ChevronRight, ClipboardList, Clock, LogIn, LogOut } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import {
  Busy,
  buttonClass,
  cardClass,
  ErrorState,
  IconTip,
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
      <div className="flex items-start justify-between gap-3 px-5 pt-[18px] pb-3.5">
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

// UX-A-025: list cards' rows run the card's full width (Main.dc.html L1160-1212: `padding:12px
// 20px; border-top:1px solid var(--border)`), out of the padded body and to its bottom edge.
const fullBleed = "-mx-5 -mb-4";
const rowClass = "flex gap-3 border-t border-ac-border px-5 py-3";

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

// NFR-04a: the rows below the hero hold lists as long as their data, so no placeholder can be as
// tall as what replaces it, and each card growing as its load arrived moved every card below it.
// Each of their loads reports when it has settled (loaded or failed); the rows are laid out
// hidden under one placeholder until all have, then shown together in their final places. A load
// that never settles does not hide them for more than SETTLE_MS.
const SETTLE_MS = 3000;
const Settle = createContext<((key: string, done: boolean) => void) | null>(null);

function useSettled(key: string, ...states: Loaded<unknown>[]) {
  const report = useContext(Settle);
  const done = states.every((s) => s.kind !== "loading");
  useEffect(() => {
    report?.(key, done);
  }, [report, key, done]);
}

// "today": the hero's Today card, which grows when its shift arrives, moved the rows when they
// were already shown (NFR-04a); they wait for it too.
const HEAD_LOADS = ["today"];
const LOWER_ROW_LOADS = ["today", "retention", "shared", "this-week", "requests", "projects", "notifications", "pinned"];

function SettledRetention({ api, show }: { api: ApiClient; show: boolean }) {
  const report = useContext(Settle);
  const settled = useCallback(() => report?.("retention", true), [report]);
  return <RetentionReminder api={api} show={show} onSettled={settled} />;
}

/** The rows below the hero, shown once every load in `keys` has settled. `head` (the hero row) is
 * shown at once, but inside the same group, so its loads can hold the rows too. While a load of
 * `headKeys` is out, even the rows' placeholder is kept out of sight: the head grows above it as
 * it is drawn, and a visible placeholder moving down is a layout shift (NFR-04a). */
function SettledRows({ keys, headKeys = [], head, children }: { keys: string[]; headKeys?: string[]; head?: ReactNode; children: ReactNode }) {
  // The loads still out; once none is, the rows stay shown (a retry later does not hide them).
  const pending = useRef<Set<string> | null>(null);
  const [ready, setReady] = useState(false);
  const [headDrawn, setHeadDrawn] = useState(headKeys.length === 0);
  const report = useCallback(
    (key: string, done: boolean) => {
      pending.current ??= new Set(keys);
      if (done) pending.current.delete(key);
      else pending.current.add(key);
      if (headKeys.every((k) => !pending.current?.has(k))) setHeadDrawn(true);
      if (pending.current.size === 0) setReady(true);
    },
    [keys, headKeys],
  );
  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => setReady(true), SETTLE_MS);
    return () => clearTimeout(t);
  }, [ready]);
  return (
    <Settle.Provider value={report}>
      {head}
      {/* The wrapper too is out of sight until the rows are ready: a visible box moving is a shift. */}
      <div className={cn("relative min-w-0", !ready && "invisible")}>
        <div data-testid="dash-rows" aria-busy={!ready} className={cn("grid gap-5 [&>*]:min-w-0", !ready && "invisible")}>
          {children}
        </div>
        {!ready && (
          <div className={cn("absolute inset-x-0 top-0", headDrawn ? "visible" : "invisible")}>
            <LoadingRows rows={3} label="Loading your dashboard" />
          </div>
        )}
      </div>
    </Settle.Provider>
  );
}

/** Reports the loads the employee dashboard reads for its lower rows itself (leave, weeks, holidays). */
function SettledBy({ id, states }: { id: string; states: Loaded<unknown>[] }) {
  useSettled(id, ...states);
  return null;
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
      <SettledRows
        keys={LOWER_ROW_LOADS}
        headKeys={HEAD_LOADS}
        head={
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-5">
          <Hero {...p} role={role}>
            <div className="dhero-tiles">
              <LeaveTile state={balances} retry={retryBalances} />
              <TimesheetTile state={weeks} retry={retryWeeks} today={today} />
            </div>
          </Hero>
          <NextHoliday state={holidays} retry={retryHolidays} today={today} />
        </div>
        <Today api={api} today={today} timeZone={timeZone} branch={position?.branch.name ?? null} branchKnown={profile.kind !== "loading"} />
      </div>
        }
      >
      {/* UX-A-022: the export's rows (Main.dc.html L1113-1170): This week, Leave balance and
          "Timesheets & requests" side by side at 1.5 / 1 / 1.1, then projects, holidays and
          notifications at 1.2 / 1 / 1.2; each wraps under the others when there is no room. */}
      {/* Z-42's reminder heads the rows below the hero, shown with them: above the hero, it
          appeared once its answer came back and moved the whole dashboard down. */}
      <SettledRetention api={api} show={!!p.canManageSettings} />
      <SettledBy id="shared" states={[balances, weeks, holidays]} />
      <div className="flex flex-wrap items-stretch gap-5">
        <ThisWeek api={api} today={today} className="flex-[1.5_1_460px]" />
        <LeaveBalances state={balances} year={year} className="flex-[1_1_300px]" />
        <Requests api={api} weeks={weeks} className="flex-[1.1_1_300px]" />
      </div>
      <div className="flex flex-wrap items-stretch gap-5">
        <Projects api={api} today={today} className="flex-[1.2_1_320px]" />
        <UpcomingHolidays state={holidays} retry={retryHolidays} className="flex-[1_1_260px]" />
        <Notifications api={api} timeZone={timeZone} today={today} className="flex-[1.2_1_320px]" />
      </div>
      {/* An addition to the export (IMP-116 point 9): HR's pinned posts, in a row of their own
          after the export's rows, so the export's composition above is unchanged (UX-A-022). */}
      <PinnedAnnouncements api={api} timeZone={timeZone} />
      </SettledRows>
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
            <Calendar aria-hidden="true" className="size-3" strokeWidth={1.75} />
            {fullDate(today)}
          </span>
          <h1 id={id} className="mt-1.5 text-[26px] leading-8 font-[650] tracking-[-0.02em] text-ac-fg">
            {firstName ? `${greeting}, ${firstName}` : greeting}
          </h1>
          {/* NFR-04a: the role becomes "designation · department · branch" once the profile
              loads. Below the desktop layout (a phone or a tablet) it is held to two lines from
              the start and cut after the second (a long designation, department and branch ran to
              six beside the avatar on a phone, three on a tablet), so nothing moves; on a desktop
              it takes its lines beside the Today card. */}
          <p className={cn("mt-0.5 text-[13px] text-ac-fg-2", hasEmployee && "max-lg:min-h-[2lh]", "max-lg:line-clamp-2")}>{role}</p>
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
  const line = "ac-shimmer rounded text-transparent";
  return (
    <div role="status" aria-label={label} className="dtile">
      <span aria-hidden="true" className="dtile-ic ac-shimmer" />
      <span aria-hidden="true" className="grid min-w-0 flex-1 justify-items-start">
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
      icon={<Calendar className="size-4" />}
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
      icon={<ClipboardList className="size-4" />}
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
  branchKnown = true,
}: {
  api: ApiClient;
  today: string;
  timeZone: string;
  /** Z-51g (KL-97): the position's branch, for the Location fact; null while unknown. */
  branch?: string | null;
  /** False while the branch is still being read: the card waits for it (NFR-04a). */
  branchKnown?: boolean;
}) {
  const [loaded, retry] = useLoad(() => getToday(api), [api]);
  // Z-51c (IMP-348): the day's scheduled shift, for the ring and the timeline; none drawn without it.
  const [month] = useLoad(() => myMonth(api, today.slice(0, 7)), [api, today]);
  const dayShift = month.kind === "ok" ? (month.data.data.find((d) => d.date === today)?.shift ?? null) : null;
  // The day as re-read after a punch; it replaces the first load until the next retry.
  const [fresh, setFresh] = useState<Loaded<Schemas["Today"]> | null>(null);
  // NFR-04a: the card is drawn once the shift and the branch are known too (or their reads failed),
  // so the ring, the timeline and the Location fact arrive with it instead of pushing it taller after.
  const state: Loaded<Schemas["Today"]> =
    fresh ?? (loaded.kind === "ok" && (month.kind === "loading" || !branchKnown) ? { kind: "loading" } : loaded);
  useSettled("today", state);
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
  const headId = useId();
  // UX-A-018: the export's `.datt` card (Main.dc.html L1078-1110): "Today" with the status pill
  // at the right, the ring beside one column of facts, the timeline, then the actions.
  return (
    <section aria-labelledby={headId} className="enter datt">
      {state.kind === "ok" ? (
        (() => {
          const t = state.data;
          const last = t.punches.at(-1);
          const words =
            t.checkedIn && last
              ? `Checked in at ${clock(last.punchedAt, timeZone)}`
              : last
                ? `Checked out at ${clock(last.punchedAt, timeZone)}`
                : "Not checked in yet";
          const view = dayShift ? shiftView(dayShift, t.punches, now, timeZone, t.checkedIn) : null;
          const worked = duration(workedMinutes(t.punches, now));
          return (
            <>
              <div className="flex items-center gap-2.5">
                <h2 id={headId} className="flex-1 text-[15px] font-semibold text-ac-fg">
                  Today
                </h2>
                <span className={cn("dpill", t.checkedIn ? "bg-ac-success-soft text-ac-success" : "bg-ac-surface-2 text-ac-fg-2")}>
                  <span aria-hidden="true" className={cn("dpill-dot", t.checkedIn && "live")} />
                  {words}
                </span>
              </div>
              {(view || t.punches.length > 0) && (
                <div className="datt-row">
                  {view && <ShiftRing view={view} worked={worked} />}
                  {t.punches.length > 0 && (
                    // The design's facts beside the ring (Main.dc.html `.datt-dl`), with the location
                    // (Z-51g, IMP-365): the branch, and the latest punch's geofence result where it is on.
                    <dl className="datt-dl">
                      {[
                        { k: "First check-in", v: clock(t.punches.find((x) => x.direction === "in")?.punchedAt ?? t.punches[0]!.punchedAt, timeZone) },
                        { k: t.checkedIn ? "Worked so far" : "Worked today", v: worked },
                        {
                          k: dayShift && t.checkedIn ? "Shift ends" : "Last check-out",
                          v: (() => {
                            if (view && t.checkedIn) return view.ends;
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
                </div>
              )}
              {view?.line && <DayLine line={view.line} />}
              {error && (
                <p role="alert" className="text-[13px] text-ac-error">
                  {error}
                </p>
              )}
              <div className="flex gap-2">
                {/* UX-A-019: the export's 40px action with its leading icon (log-out while checked
                    in, log-in otherwise) and the busy dots while the punch is saved. */}
                <button
                  type="button"
                  className={cn(
                    t.checkedIn ? buttonClass : primaryClass,
                    "relative h-10 flex-1 rounded-[10px] text-[14px] font-semibold",
                    t.checkedIn && "border-ac-border-strong",
                  )}
                  disabled={busy}
                  onClick={() => void go(t.checkedIn ? "out" : "in")}
                >
                  <Busy busy={busy} icon={t.checkedIn ? LogOut : LogIn} iconStroke={2} label={t.checkedIn ? "Checking out" : "Checking in"}>
                    {t.checkedIn ? "Check out" : "Check in"}
                  </Busy>
                </button>
                {/* UX-A-020: the export's clock, with its tooltip. */}
                <IconTip tip="Attendance history">
                  <Link
                    href="/attendance"
                    aria-label="Attendance history"
                    className="ac-hit grid size-10 shrink-0 place-items-center rounded-[10px] border border-ac-border-strong bg-ac-card text-ac-fg outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                  >
                    <Clock aria-hidden="true" className="size-4" strokeWidth={1.75} />
                  </Link>
                </IconTip>
              </div>
            </>
          );
        })()
      ) : (
        <>
          <h2 id={headId} className="text-[15px] font-semibold text-ac-fg">
            Today
          </h2>
          <Body state={state} retry={reload} what="attendance">
            {() => null}
          </Body>
        </>
      )}
    </section>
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
  // NFR-04a: while it loads, one line in the message's own size, so the card is as tall as the
  // one that replaces it (a holiday or the message); the kit's two rows were 100 px taller.
  if (state.kind === "loading")
    return (
      <Card title="Next holiday" action={<MoreLink href="/holidays">Holidays</MoreLink>} className="enter enter-2">
        <div role="status" aria-label="Loading next holiday">
          <p aria-hidden="true" className="text-[13px]">
            <span data-line className="ac-shimmer inline-block w-3/5 rounded text-transparent">{"\u00a0"}</span>
          </p>
        </div>
      </Card>
    );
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
function ThisWeek({ api, today, className }: { api: ApiClient; today: string; className?: string }) {
  const ws = mondayOf(today);
  const prev = addDays(ws, -7);
  const [cur, retry] = useLoad(() => myWeek(api, ws), [api, ws]);
  const [last, retryLast] = useLoad(() => myWeek(api, prev), [api, prev]);
  useSettled("this-week", cur, last);
  const id = useId();
  const bars = cur.kind === "ok" ? weekBars(cur.data.entries, ws, today) : [];
  const total = bars.reduce((s, b) => s + b.hours, 0);
  const said = bars
    .map((b) => `${LONG_DAYS[b.day]} ${b.future ? "not yet" : `${b.hours}${b.isToday ? " so far" : ""}`}`)
    .join(", ");
  return (
    <section aria-labelledby={id} className={cn(cardClass, "enter enter-3 flex min-w-0 flex-col", className)}>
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
    // UX-A-027: the export's 44px tile (Main.dc.html L1193-1197): the month on a band at the top.
    <span
      aria-hidden="true"
      className="w-11 shrink-0 overflow-hidden rounded-[4px] border border-ac-border text-center"
    >
      <span className="block bg-ac-surface-2 py-0.5 text-[10px] font-semibold tracking-[.06em] text-ac-muted uppercase">
        {MONTHS[Number(date.slice(5, 7)) - 1]}
      </span>
      <span className="block py-0.5 text-[16px] font-semibold text-ac-fg tabular-nums">
        {Number(date.slice(8, 10))}
      </span>
    </span>
  );
}

function LeaveBalances({
  state,
  year,
  className,
}: {
  state: Loaded<LeaveBalance[]>;
  year: number;
  className?: string;
}) {
  // Loading and failure are shown once, by the leave tile above, from the same load.
  if (state.kind !== "ok") return null;
  return (
    <Card
      title="Leave balance"
      note={`Available days for ${year} · leave year Jan–Dec`}
      // UX-A-024: the export's outlined 32px button; it opens the apply dialog on Leave.
      action={
        <Link href="/leave?apply=1" className={cn(buttonClass, "shrink-0 border-ac-border-strong")}>
          Apply
        </Link>
      }
      className={className}
    >
      {state.data.length === 0 ? (
        <Muted>No leave types yet.</Muted>
      ) : (
        <ul className="grid gap-3.5">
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
              <li key={b.leaveType.id} className="grid gap-1.5">
                <div className="flex justify-between gap-3 text-[13px]">
                  <span className="text-ac-fg">{b.leaveType.name}</span>
                  <span className="text-ac-muted tabular-nums">
                    {available == null ? (
                      "No allowance"
                    ) : (
                      <>
                        <strong className="font-semibold text-ac-fg">{available}</strong>
                        {` of ${allowance} days`}
                      </>
                    )}
                  </span>
                </div>
                {available != null && (
                  // UX-A-024: a 6px bar on the surface-2 track with the --c2 fill, radius 3.
                  <span
                    aria-hidden="true"
                    className="h-1.5 overflow-hidden rounded-[3px] bg-ac-surface-2"
                  >
                    <span
                      className="block h-full rounded-[3px] bg-(--ac-c2) transition-[width] duration-(--duration-slow) ease-(--ease-out)"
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

function Requests({ api, weeks, className }: { api: ApiClient; weeks: Loaded<Weeks>; className?: string }) {
  const [leave, retry] = useLoad(() => myRequests(api), [api]);
  useSettled("requests", leave);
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
      title="Timesheets & requests"
      note="Your submissions and where they are"
      action={<MoreLink href="/timesheets">Timesheet</MoreLink>}
      className={className}
    >
      <Body state={state} retry={retry} what="requests">
        {(items) =>
          items.length === 0 ? (
            <Muted>Nothing yet.</Muted>
          ) : (
            <ul className={fullBleed}>
              {items.map((r) => (
                <li
                  key={`${r.kind}-${r.id}`}
                  className={cn(rowClass, "items-start justify-between")}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium text-ac-fg">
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

function Projects({ api, today, className }: { api: ApiClient; today: string; className?: string }) {
  const [state, retry] = useLoad(() => listMyAssignments(api), [api]);
  useSettled("projects", state);
  return (
    <Card
      title="Assigned projects"
      note="Projects you can log time against"
      action={<MoreLink href="/me/projects">All</MoreLink>}
      className={className}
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
            <ul className={fullBleed}>
              {current.map((a) => (
                <li key={a.id} className={cn(rowClass, "items-center")}>
                  {/* UX-A-026: the project's code in a 4px-radius soft tile (Main.dc.html L1178). */}
                  <span
                    aria-hidden="true"
                    className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-[4px] bg-ac-primary-soft text-[11px] font-bold text-ac-primary-soft-fg uppercase"
                  >
                    {a.project.code.slice(0, 3)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-ac-fg">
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
  className,
}: {
  state: Loaded<Upcoming>;
  retry: () => void;
  className?: string;
}) {
  return (
    <Card
      title="Upcoming holidays"
      note="Your branch and the whole organisation"
      action={<MoreLink href="/holidays">All</MoreLink>}
      className={className}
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
                      <span className="block text-[13px] font-medium text-ac-fg">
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
  useSettled("pinned", state);
  return (
    <Card title="Pinned announcements" note="From HR, for you" action={<MoreLink href="/announcements">All</MoreLink>} className="enter enter-2">
      <Body state={state} retry={retry} what="announcements">
        {(feed) => {
          const pinned = feed.data.filter((p) => p.pinned).slice(0, 3);
          return pinned.length === 0 ? (
            <Muted>Nothing is pinned right now.</Muted>
          ) : (
            <ul className={fullBleed}>
              {pinned.map((p) => (
                <li key={p.id} className={cn(rowClass, "items-center")}>
                  <PostIcon icon={p.icon} size="sm" />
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
  className,
}: {
  api: ApiClient;
  timeZone: string;
  today: string;
  className?: string;
}) {
  const [state, retry] = useLoad(() => listNotifications(api, { limit: 10 }), [api]);
  useSettled("notifications", state);
  return (
    <Card
      title="Recent notifications"
      note="Last 7 days"
      action={<MoreLink href="/notifications">View all</MoreLink>}
      className={className}
    >
      <Body state={state} retry={retry} what="notifications">
        {(page) => {
          const recent = page.data.filter((n) => withinDays(n.createdAt, today, timeZone, 7)).slice(0, 4);
          return recent.length === 0 ? (
            <Muted>You are all caught up.</Muted>
          ) : (
            <ul className={fullBleed}>
              {recent.map((n) => {
                const href = safePath(n.linkPath);
                return (
                  <li key={n.id} className={cn(rowClass, "gap-2.5")}>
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

/** The ring of time worked against the day's shift (Z-51c, IMP-348; Main.dc.html `.datt`): an
 * image with a text equivalent. */
function ShiftRing({ view, worked }: { view: ShiftView; worked: string }) {
  const c = 2 * Math.PI * 48;
  return (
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
  );
}

/** The day's timeline under the ring (Main.dc.html `.dline`): an image with a text equivalent. */
function DayLine({ line }: { line: NonNullable<ShiftView["line"]> }) {
  return (
    <div>
      <div role="img" aria-label={line.label} className="relative h-2.5 rounded-[5px] bg-ac-surface-2">
        <span
          className="absolute inset-y-0 rounded-[5px] bg-[repeating-linear-gradient(135deg,var(--ac-border)_0_2px,transparent_2px_6px)]"
          style={{ left: `${line.shift.left}%`, width: `${line.shift.width}%` }}
        />
        {line.work.map((w, i) => (
          <span key={i} className="absolute inset-y-0 rounded-[5px] bg-ac-primary" style={{ left: `${w.left}%`, width: `${w.width}%` }} />
        ))}
        {line.now != null && (
          <span className="absolute -top-1 -ml-px h-[18px] w-0.5 rounded-[1px] bg-ac-fg shadow-[0_0_0_3px_var(--ac-card)]" style={{ left: `${line.now}%` }} />
        )}
      </div>
      <div aria-hidden="true" className="relative mt-1.5 h-4 text-[11px] text-ac-muted tabular-nums">
        {line.ticks.map((t, i, all) => (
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
  );
}
