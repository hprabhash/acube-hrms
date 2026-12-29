"use client";
// The profile's Overview (Profile.dc.html L1116-1131; UX-B-019): the stats strip (.hk-stats) and the
// two-column grid (.pv-grid) of panels: About, "<Month> at work", Skills & certifications, Profile
// strength (D-80 (1): the company's items, each done or not), Leave balance, Team and Coming up. HR's record and My profile both draw it, each from the reads its
// viewer may already make; a panel whose read the viewer has no right to is not drawn.
//
// The Grade stat is the designation's grade, with the designation beneath (the design's "Since"
// date is not drawn: a grade has no start date of its own). The About paragraph is the person's own
// (00274), written on My profile. Coming up lists the published holidays (My profile only: the
// holiday calendars are a settings read) and the person's approved leave from today, where the
// viewer may read it. Proofs due and appraisal dates are not listed: no read gives a person's.
import type { ReactNode } from "react";
import Link from "next/link";
import { Award, Briefcase, Building2, CalendarDays, Check, Clock3, Gift, MapPin, Star, Users, type LucideIcon } from "lucide-react";
import { ErrorState, buttonClass } from "@/components/app/kit";
import { Skeleton } from "@/components/ui/skeleton";
import type { Loaded } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import type { AttendanceMonth } from "@/features/attendance/attendance-client";
import { monthName, shortDay } from "@/features/attendance/attendance-client";
import type { LeaveBalance, LeaveRequest } from "@/features/leave/leave-client";
import type { Holiday } from "@/features/organization/org-client";
import { dayCount, leaveSummary } from "@/features/dashboard/dashboard-logic";
import { STRENGTH_LABELS, type EmployeePage, type ProfileStatus, type ProfileStrengthItem } from "./employees-client";
import { STATUS_LABEL, proficiencyLabel, type SkillsView } from "./skills-client";
import { anniversary, avgWeekHours, comingUp, dayAndMonth, monthSummary, teamOf, tenure, tenureWords, type ComingItem } from "./profile-logic";

/** One read of the Overview: its state and its retry. Left undefined when the viewer may not make it. */
export type Read<T> = { state: Loaded<T>; retry: () => void };
export type OverviewReads = {
  month?: Read<AttendanceMonth>;
  balances?: Read<LeaveBalance[]>;
  skills?: Read<SkillsView>;
  team?: Read<EmployeePage>;
  holidays?: Read<Holiday[]>;
  /** The person's approved leave from today, for Coming up. */
  leave?: Read<LeaveRequest[]>;
  /** D-80 (1): Profile strength, from the profile's status. */
  status?: Read<ProfileStatus>;
};

export type OverviewPerson = {
  id: string;
  joiningDate?: string | null;
  exitDate?: string | null;
  department?: string;
  branch?: string;
  manager?: { id: string; displayName: string } | null;
  designation?: string;
  grade?: { code: string; name: string } | null;
  /** The person's own paragraph (00274). */
  about?: string | null;
  /** Only where the viewer already sees them (HR's record). */
  employment?: string;
  birthDate?: string | null;
};

/** Today's shift from the month's days: "General · 09:00–18:00", "No shift", or null when the month has no such day. */
export function shiftToday(month: AttendanceMonth, today: string): string | null {
  const day = month.data.find((d) => d.date === today);
  if (!day) return null;
  return day.shift ? `${day.shift.name} · ${day.shift.startTime}–${day.shift.endTime}` : "No shift";
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? "")
    .join("")
    .toUpperCase();

/** A panel's header action (.ob-act): 28px, outlined. */
export const panelActionClass = cn(buttonClass, "h-7 shrink-0 rounded-[7px] px-2.5 text-[12px] font-semibold");

function Panel({ id, title, note, action, children }: { id: string; title: string; note?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 overflow-hidden rounded-[14px] border border-ac-border bg-ac-card shadow-(--ac-shadow)">
      <header className="flex items-center gap-2.5 border-b border-ac-border px-[18px] py-3.5">
        <div className="min-w-0 flex-1">
          <h3 id={id} className="text-[15px] font-semibold text-ac-fg">
            {title}
          </h3>
          {note && <p className="mt-px text-[12.5px] text-ac-muted">{note}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/** A panel's content once its read answers: rows while it loads, the refusal with a retry if it fails. */
function Body<T>({ read, what, children }: { read: Read<T>; what: string; children: (data: T) => ReactNode }) {
  const { state, retry } = read;
  if (state.kind === "loading")
    return (
      <div role="status" aria-label={`Loading ${what}`} className="grid gap-2.5 px-[18px] py-4">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    );
  if (state.kind !== "ok")
    return (
      <div className="px-[18px] py-4">
        <ErrorState message={`The ${what} could not be loaded. ${failMessage(state)}`} onRetry={retry} />
      </div>
    );
  return <>{children(state.data)}</>;
}

const Quiet = ({ children }: { children: ReactNode }) => <p className="px-[18px] py-4 text-[13px] text-ac-muted">{children}</p>;

// The term and its value are the group's only children (a valid dl); the 32px tile sits in the
// term, placed in the group's left padding.
function IconFact({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: ReactNode }) {
  return (
    <div className="relative flex min-h-8 min-w-0 flex-col justify-center pl-[42px]">
      <dt className="text-[11.5px] text-ac-muted">
        <span aria-hidden="true" className="absolute top-1/2 left-0 grid size-8 -translate-y-1/2 place-items-center rounded-[9px] bg-ac-surface-2 text-ac-fg-2">
          <Icon className="size-[15px]" strokeWidth={1.75} />
        </span>
        {label}
      </dt>
      <dd className="text-[13px] font-medium [overflow-wrap:anywhere] text-ac-fg">{value}</dd>
    </div>
  );
}

// ---- The stats strip ----

type Stat = { label: string; value: ReactNode; sub: string; icon: LucideIcon; tone: string };

function Stats({ stats }: { stats: Stat[] }) {
  if (stats.length === 0) return null;
  return (
    <section aria-label="At a glance" className="min-w-0 overflow-hidden rounded-[10px] border border-ac-border bg-ac-card shadow-(--ac-shadow)">
      {/* Two to a row on a phone, without the icons (IMP-423). Each cell is ruled left and above; the negative margins tuck the outer rules under the card's edge. */}
      <dl className="-mt-px -ml-px grid grid-cols-2 min-[480px]:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
        {stats.map((s) => (
          <div key={s.label} className="relative min-w-0 border-t border-l border-ac-border px-4 py-3.5 min-[480px]:pr-5 min-[480px]:pl-[66px]">
            <dt className="text-[12px] text-ac-muted">
              <span aria-hidden="true" className={cn("absolute top-3.5 left-5 hidden size-[34px] min-[480px]:grid place-items-center rounded-[10px]", s.tone)}>
                <s.icon className="size-4" strokeWidth={1.75} />
              </span>
              {s.label}
            </dt>
            <dd className="grid">
              <span className="num text-[19px] leading-[1.3] font-bold tracking-[-.01em] text-ac-fg">{s.value}</span>
              <span className="truncate text-[11.5px] text-ac-muted">{s.sub}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The number of people in the department who have not left, when the directory says how many there are. */
function teamCount(page: EmployeePage): number | null {
  // The directory's totals are read only where the answer carries them: the type here does not
  // depend on them, so the panel works with an API that gives none.
  const counted: { total?: number; statusCounts?: { exited: number } } = page;
  if (typeof counted.total === "number" && counted.statusCounts) return counted.total - counted.statusCounts.exited;
  // Without the totals, the list is the whole department only when it has no further page.
  return page.page.nextCursor ? null : page.data.filter((r) => r.status !== "exited").length;
}

// ---- The month panel ----

// Token pairs that keep the day number readable in both themes.
const DAY_TONE = {
  worked: "bg-ac-c2 text-ac-card",
  wfh: "bg-ac-c4 text-ac-fg dark:text-ac-primary-fg",
  leave: "bg-ac-warning text-ac-card",
  holiday: "bg-ac-holiday text-ac-card",
  off: "bg-ac-surface-2 text-ac-muted",
  none: "border border-dashed border-ac-border-strong text-ac-muted",
  ahead: "text-ac-muted",
} as const;

function dayLook(d: AttendanceMonth["data"][number]): { tone: string; words: string } {
  switch (d.kind) {
    case "worked":
      return d.workFromHome ? { tone: DAY_TONE.wfh, words: "Worked from home" } : { tone: DAY_TONE.worked, words: "Worked" };
    case "leave":
      return { tone: DAY_TONE.leave, words: d.leave ?? "Leave" };
    case "holiday":
      return { tone: DAY_TONE.holiday, words: d.holiday ?? "Holiday" };
    case "weekly_off":
      return { tone: DAY_TONE.off, words: "Weekly off" };
    case "no_record":
      return { tone: DAY_TONE.none, words: "No record" };
    default:
      return { tone: DAY_TONE.ahead, words: "To come" };
  }
}

function MonthPanel({ read, today, action }: { read: Read<AttendanceMonth>; today: string; action?: ReactNode }) {
  const month = monthName(today.slice(0, 7)).split(" ")[0]!;
  return (
    <Panel id="ov-month-h" title={`${month} at work`} note="Attendance this month" action={action}>
      <Body read={read} what="month's attendance">
        {(m) => {
          const s = monthSummary(m.data);
          const cells: [string, string, string][] = [
            ["Worked", dayCount(s.worked), "bg-ac-c2"],
            ["From home", dayCount(s.workFromHome), "bg-ac-c4"],
            ["Leave", dayCount(s.leave), "bg-ac-warning"],
            ["Holiday", dayCount(s.holiday), "bg-ac-holiday"],
            ["Avg week", avgWeekHours(m.data, today, m.month), ""],
          ];
          return (
            <>
              <dl className="-ml-px grid grid-cols-3 border-b border-ac-border min-[821px]:grid-cols-5">
                {cells.map(([label, value, dot]) => (
                  <div key={label} className="min-w-0 border-l border-ac-border px-[18px] py-3">
                    <dt className="flex items-center gap-1.5 text-[11.5px] text-ac-muted">
                      {dot && <span aria-hidden="true" className={cn("size-2 rounded-[3px]", dot)} />}
                      {label}
                    </dt>
                    <dd className="num mt-0.5 text-[16px] font-bold text-ac-fg">{value}</dd>
                  </div>
                ))}
              </dl>
              <div role="img" aria-label={`${month} attendance, day by day`} className="grid grid-cols-[repeat(16,minmax(0,1fr))] gap-[3px] px-[18px] pt-3.5 pb-4 min-[821px]:grid-cols-[repeat(31,minmax(0,1fr))]">
                {m.data.map((d) => {
                  const look = dayLook(d);
                  const n = Number(d.date.slice(8, 10));
                  return (
                    <span
                      key={d.date}
                      data-today={d.date === today ? "" : undefined}
                      title={`${n} ${month.slice(0, 3)} · ${d.date === today ? "Today · " : ""}${look.words}`}
                      className={cn("grid h-[30px] place-items-center rounded-[5px] text-[9.5px] font-semibold", look.tone, d.date === today && "ring-2 ring-ac-ring ring-inset")}
                    >
                      {n}
                    </span>
                  );
                })}
              </div>
            </>
          );
        }}
      </Body>
    </Panel>
  );
}

// ---- Skills, leave, team, coming up ----

const CERT_TONE: Record<string, string> = {
  valid: "bg-ac-success-soft text-ac-success",
  expiring: "bg-ac-warning-soft text-ac-warning",
  expired: "bg-ac-error-soft text-ac-error",
};

function SkillsPanel({ read, action }: { read: Read<SkillsView>; action?: ReactNode }) {
  const ok = read.state.kind === "ok" ? read.state.data : null;
  const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
  return (
    <Panel id="ov-skills-h" title="Skills & certifications" note={ok ? `${count(ok.skills.length, "skill")} · ${count(ok.certifications.length, "certification")}` : undefined} action={action}>
      <Body read={read} what="skills">
        {(v) =>
          v.skills.length === 0 && v.certifications.length === 0 ? (
            <Quiet>No skills or certifications recorded yet.</Quiet>
          ) : (
            <div className="grid gap-3.5 px-[18px] pt-3.5 pb-4">
              {v.skills.length > 0 && (
                <ul aria-label="Skills" className="flex flex-wrap gap-1.5">
                  {v.skills.slice(0, 8).map((k) => (
                    <li key={k.id} className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-ac-border bg-ac-surface-2 px-2.5 py-1 text-[12.5px] font-medium text-ac-fg">
                      <span className="[overflow-wrap:anywhere]">{k.name}</span>
                      <span className="text-[11px] font-normal text-ac-muted">{proficiencyLabel(k.proficiency)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {v.certifications.length > 0 && (
                <ul aria-label="Certifications" className="grid gap-2.5">
                  {v.certifications.slice(0, 2).map((c) => (
                    <li key={c.id} className="flex min-w-0 items-center gap-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold [overflow-wrap:anywhere] text-ac-fg">{c.name}</span>
                        <span className="block text-[12px] [overflow-wrap:anywhere] text-ac-muted">{`${c.issuer} · ${c.expiresOn ? `expires ${shortDay(c.expiresOn)}` : "no expiry"}`}</span>
                      </span>
                      <span className={cn("flex-none rounded-full px-2 text-[11px] leading-5 font-semibold", CERT_TONE[c.status] ?? "bg-ac-surface-2 text-ac-fg-2")}>{STATUS_LABEL[c.status] ?? c.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        }
      </Body>
    </Panel>
  );
}

function LeavePanel({ read, year, action }: { read: Read<LeaveBalance[]>; year: number; action?: ReactNode }) {
  return (
    <Panel id="ov-leave-h" title="Leave balance" note={`Days left in ${year}, January to December`} action={action}>
      <Body read={read} what="leave balance">
        {(rows) =>
          rows.length === 0 ? (
            <Quiet>No leave types yet.</Quiet>
          ) : (
            <ul className="grid gap-[11px] px-[18px] pt-3.5 pb-4">
              {rows.map((b) => {
                // As the dashboard draws it: the allowance with its adjustments, and what is left of it.
                const allowance = b.allowance == null ? null : Number(b.allowance) + Number(b.adjusted);
                const available = b.available == null ? null : Number(b.available);
                const pct = allowance && available != null ? Math.max(0, Math.min(100, Math.round((available / allowance) * 100))) : 0;
                return (
                  <li key={b.leaveType.id} className="grid grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-2.5 text-[12.5px]">
                    <span className="[overflow-wrap:anywhere] text-ac-fg-2">{b.leaveType.name}</span>
                    {/* One colour for every type: the export's fourth, a grey, read as switched off (IMP-423). */}
                    {available == null ? (
                      <span aria-hidden="true" />
                    ) : (
                      <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-[3px] bg-ac-surface-2">
                        <span className="block h-full rounded-[3px] bg-ac-c2" style={{ width: `${pct}%` }} />
                      </span>
                    )}
                    <span className="num text-right font-semibold text-ac-fg">{available == null ? "No allowance" : `${available} / ${allowance}`}</span>
                  </li>
                );
              })}
            </ul>
          )
        }
      </Body>
    </Panel>
  );
}

function TeamPanel({ read, person, link }: { read: Read<EmployeePage>; person: OverviewPerson; link?: (count: number | null) => ReactNode }) {
  return (
    <Panel id="ov-team-h" title="Team" note={person.department}>
      <Body read={read} what="team">
        {(page) => {
          const team = teamOf(page.data, person.id, person.manager).slice(0, 5);
          const foot = link?.(teamCount(page));
          return (
            <>
              {team.length === 0 ? (
                <Quiet>No one else is in this department yet.</Quiet>
              ) : (
                <ul className="py-1.5">
                  {team.map((m) => (
                    <li key={m.id} className="flex min-w-0 items-center gap-2.5 px-[18px] py-2">
                      <span aria-hidden="true" className="grid size-8 flex-none place-items-center rounded-full bg-ac-primary-soft text-[11px] font-semibold text-ac-primary-soft-fg">
                        {initials(m.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold [overflow-wrap:anywhere] text-ac-fg">{m.name}</span>
                        {m.title && <span className="block text-[12px] [overflow-wrap:anywhere] text-ac-muted">{m.title}</span>}
                      </span>
                      {m.manager && <span className="flex-none rounded-[10px] bg-ac-primary-soft px-2 text-[11px] leading-5 font-semibold text-ac-primary-soft-fg">Manager</span>}
                    </li>
                  ))}
                </ul>
              )}
              {foot && <p className="border-t border-ac-border px-[18px] pt-2.5 pb-3.5 text-[12.5px] font-medium">{foot}</p>}
            </>
          );
        }}
      </Body>
    </Panel>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const COMING_WORDS: Record<ComingItem["kind"], string> = { holiday: "Holiday", optional: "Optional holiday", tentative: "Holiday", leave: "Approved leave" };

/** Both reads as one: loading while either loads, the first failure with its own retry. */
function both(holidays: Read<Holiday[]> | undefined, leave: Read<LeaveRequest[]> | undefined): Read<[Holiday[], LeaveRequest[]]> {
  const h = holidays?.state ?? { kind: "ok" as const, data: [] };
  const l = leave?.state ?? { kind: "ok" as const, data: [] };
  if (h.kind !== "ok" && h.kind !== "loading") return { state: h, retry: holidays!.retry };
  if (l.kind !== "ok" && l.kind !== "loading") return { state: l, retry: leave!.retry };
  if (h.kind === "loading" || l.kind === "loading") return { state: { kind: "loading" }, retry: () => {} };
  return { state: { kind: "ok", data: [h.data, l.data] }, retry: () => {} };
}

function ComingUpPanel({ holidays: read, leave, today }: { holidays?: Read<Holiday[]>; leave?: Read<LeaveRequest[]>; today: string }) {
  // Without access to holidays the panel is the person's leave alone (IMP-429).
  const holidays = read?.state.kind === "forbidden" ? undefined : read;
  return (
    <Panel id="ov-up-h" title="Coming up">
      <Body read={both(holidays, leave)} what="coming dates">
        {([hs, ls]) => {
          const list = comingUp(today, hs, ls, 4);
          return list.length === 0 ? (
            <Quiet>{holidays ? "No more published holidays or approved leave." : "No approved leave coming up."}</Quiet>
          ) : (
            <ol className="grid gap-3 px-[18px] pt-3 pb-4 min-[821px]:grid-cols-2">
              {list.map((x) => (
                <li key={x.key} className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "w-11 flex-none rounded-[9px] py-[5px] text-center leading-[1.05]",
                      x.kind === "leave" ? "bg-ac-warning-soft text-ac-warning" : "bg-ac-holiday-soft text-ac-holiday",
                    )}
                  >
                    <span className="num block text-[16px] font-bold">{Number(x.date.slice(8, 10))}</span>
                    <span className="block text-[10px] font-semibold tracking-[.08em] uppercase">{MONTHS[Number(x.date.slice(5, 7)) - 1]}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold [overflow-wrap:anywhere] text-ac-fg">{x.title}</span>
                    <span className="block text-[12px] text-ac-muted">
                      {`${COMING_WORDS[x.kind]} · ${shortDay(x.date)}${x.endDate !== x.date ? ` – ${shortDay(x.endDate)}` : ""}${x.kind === "tentative" ? " · date not confirmed" : ""}`}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          );
        }}
      </Body>
    </Panel>
  );
}

const STRENGTH_R = 41.5;
const STRENGTH_C = 2 * Math.PI * STRENGTH_R;

/** Profile strength (L1125, .pv-str): a 92px ring and the company's items; on the person's own page, what is missing first
 * (a link where the viewer can fill it in, IMP-423), then what is done. */
function StrengthPanel({ read, links }: { read: Read<ProfileStatus>; links?: Record<ProfileStrengthItem, string> }) {
  // Without links the reader is HR, who needs the count, not the advice (IMP-428).
  const left = read.state.kind === "ok" ? read.state.data.strength.total - read.state.data.strength.done : null;
  const missing = left === null || read.state.kind !== "ok" ? "The details on this person's record" : left === 0 ? "Every detail is on record" : `${left} of ${read.state.data.strength.total} details missing`;
  return (
    <Panel id="ov-strength-h" title="Profile strength" note={links ? "Complete it so HR can verify faster" : missing}>
      <Body read={read} what="profile strength">
        {(s) => {
          const pct = Math.round((100 * s.strength.done) / Math.max(1, s.strength.total));
          return (
            <div className="flex items-center gap-[18px] px-[18px] py-4">
              <svg width="92" height="92" viewBox="0 0 92 92" role="img" aria-label={`Profile strength: ${pct}%`} className="flex-none">
                <circle cx="46" cy="46" r={STRENGTH_R} className="fill-none stroke-ac-surface-2" strokeWidth="9" />
                <circle
                  cx="46"
                  cy="46"
                  r={STRENGTH_R}
                  transform="rotate(-90 46 46)"
                  className="fill-none stroke-ac-c2 transition-[stroke-dasharray] duration-(--duration-slow) ease-(--ease-out) motion-reduce:transition-none"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={`${((STRENGTH_C * pct) / 100).toFixed(1)} ${STRENGTH_C.toFixed(1)}`}
                />
                <text x="50%" y="48" textAnchor="middle" className="fill-ac-fg text-[17px] font-bold">
                  {pct}%
                </text>
                <text x="50%" y="62" textAnchor="middle" className="fill-ac-muted text-[10px]">
                  complete
                </text>
              </svg>
              <ul className="grid flex-1 gap-2 text-[12.5px]">
                {(links ? [...s.strength.items].sort((a, b) => Number(a.done) - Number(b.done)) : s.strength.items).map((i) => (
                  <li key={i.key} className={cn("flex items-center gap-2", i.done ? "text-ac-fg-2" : "text-ac-fg")}>
                    <span
                      aria-hidden="true"
                      className={cn("grid size-[18px] flex-none place-items-center rounded-full", i.done ? "bg-ac-success-soft text-ac-success" : "border-[1.5px] border-dashed border-ac-border-strong")}
                    >
                      {i.done && <Check className="size-[11px]" strokeWidth={3} />}
                    </span>
                    {links && !i.done ? (
                      <Link href={links[i.key]} className="font-medium text-ac-link hover:underline">
                        {STRENGTH_LABELS[i.key]}
                        <span className="sr-only">: missing</span>
                      </Link>
                    ) : (
                      <>
                        {STRENGTH_LABELS[i.key]}
                        <span className="sr-only">{i.done ? ": done" : ": missing"}</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          );
        }}
      </Body>
    </Panel>
  );
}

// ---- The Overview ----

export function ProfileOverview({
  person,
  today,
  year,
  reads,
  strengthLinks,
  aboutText,
  monthAction,
  skillsAction,
  leaveAction,
  teamLink,
  children,
}: {
  person: OverviewPerson;
  /** The company's business date. */
  today: string;
  year: number;
  reads: OverviewReads;
  /** Where each missing Profile strength item is filled in, when the viewer is the person. */
  strengthLinks?: Record<ProfileStrengthItem, string>;
  /** Drawn in place of the About paragraph (My profile's editor). */
  aboutText?: ReactNode;
  monthAction?: ReactNode;
  skillsAction?: ReactNode;
  leaveAction?: ReactNode;
  /** The Team panel's footer, given the department's headcount when the directory says it. */
  teamLink?: (count: number | null) => ReactNode;
  /** Further cards under the first column. */
  children?: ReactNode;
}) {
  // Tenure runs to the exit date once the person has left.
  const until = person.exitDate && person.exitDate < today ? person.exitDate : today;
  const months = tenure(person.joiningDate, until);
  const stats: Stat[] = [];
  if (months != null && person.joiningDate)
    stats.push({ label: "Tenure", value: tenureWords(months), sub: `Since ${shortDay(person.joiningDate)}`, icon: Clock3, tone: "bg-ac-primary-soft text-ac-primary-soft-fg" });
  if (person.grade)
    stats.push({ label: "Grade", value: `${person.grade.code} · ${person.grade.name}`, sub: person.designation ?? "", icon: Award, tone: "bg-ac-success-soft text-ac-success" });
  if (reads.balances) {
    const s = reads.balances.state;
    const sum = s.kind === "ok" ? leaveSummary(s.data) : null;
    stats.push({
      label: "Leave left",
      value: s.kind === "loading" ? <span className="ac-shimmer my-1 block h-4 w-16 rounded-md" /> : sum && sum.parts.length > 0 ? dayCount(sum.total) : "—",
      sub: s.kind === "loading" ? "Loading" : s.kind !== "ok" ? "Could not be loaded" : sum && sum.parts.length > 0 ? `Available in ${year}` : "No allowance set",
      icon: CalendarDays,
      tone: "bg-ac-warning-soft text-ac-warning",
    });
  }
  if (reads.team?.state.kind === "ok") {
    const n = teamCount(reads.team.state.data);
    if (n != null) stats.push({ label: "Team", value: `${n} ${n === 1 ? "person" : "people"}`, sub: person.department ?? "", icon: Users, tone: "bg-ac-info-soft text-ac-info" });
  }

  const month = reads.month?.state.kind === "ok" ? reads.month.state.data : null;
  const shift = month ? shiftToday(month, today) : null;
  const next = anniversary(person.joiningDate, today);
  const about: [LucideIcon, string, ReactNode][] = [];
  if (person.department) about.push([Building2, "Department", person.department]);
  if (person.branch) about.push([MapPin, "Location", person.branch]);
  if (shift) about.push([Clock3, "Shift", shift]);
  if (person.employment) about.push([Briefcase, "Employment", person.employment]);
  if (person.birthDate) about.push([Gift, "Birthday", dayAndMonth(person.birthDate)]);
  if (next) about.push([Star, "Work anniversary", next.years > 0 ? `${next.day} · ${next.years} ${next.years === 1 ? "year" : "years"} in ${next.year}` : next.day]);

  const side = Boolean(reads.status || reads.balances || reads.team);
  return (
    <div className="grid min-w-0 gap-5">
      <Stats stats={stats} />
      <div className={cn("grid min-w-0 items-start gap-5", side && "min-[1181px]:grid-cols-[minmax(0,1fr)_360px]")}>
        <div className="grid min-w-0 content-start gap-5">
          <Panel id="ov-about-h" title="About" note="Role, location and key dates">
            {aboutText ?? (person.about ? <p className="border-b border-ac-border px-[18px] pt-4 pb-3.5 text-[13.5px] leading-[1.55] whitespace-pre-line [overflow-wrap:anywhere] text-ac-fg">{person.about}</p> : null)}
            {about.length === 0 ? (
              <Quiet>No position in effect today.</Quiet>
            ) : (
              <dl className="grid gap-x-[18px] gap-y-3.5 px-[18px] pt-4 pb-[18px] min-[821px]:grid-cols-3">
                {about.map(([icon, label, value]) => (
                  <IconFact key={label} icon={icon} label={label} value={value} />
                ))}
              </dl>
            )}
          </Panel>
          {reads.month && <MonthPanel read={reads.month} today={today} action={monthAction} />}
          {reads.skills && <SkillsPanel read={reads.skills} action={skillsAction} />}
          {/* In the first column (IMP-423): the second ran far below it. */}
          {(reads.holidays || reads.leave) && <ComingUpPanel holidays={reads.holidays} leave={reads.leave} today={today} />}
          {children}
        </div>
        {side && (
          <div className="grid min-w-0 content-start gap-5">
            {reads.status && <StrengthPanel read={reads.status} links={strengthLinks} />}
            {reads.balances && <LeavePanel read={reads.balances} year={year} action={leaveAction} />}
            {reads.team && <TeamPanel read={reads.team} person={person} link={teamLink} />}
          </div>
        )}
      </div>
    </div>
  );
}
