"use client";
// My projects: the Details sheet (UX-C-042; MyProjects.dc.html L2299-2307): one of the person's own
// assignments, with Overview and Your time. Everything shown comes from what the page has already
// read: the assignment, and the person's hours on the project from GET /me/project-hours. The
// project manager and the last eight weeks show when that read sends them; the design's Team, Tech
// and Outcome rows and its "Request reference" action have no data or operation, so they are left out.
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { Clock, Info } from "lucide-react";
import { StatusPill, TabIcon, primaryClass, tabClass, tabStripClass } from "@/components/app/kit";
import type { TabIconName } from "@/components/app/tab-icons";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { drawerClass } from "@/features/payroll/reimbursement-parts";
import { cn } from "@/lib/utils";
import { formatDate, period, type Assignment } from "./projects-client";

/** A row of GET /me/project-hours, as the page uses it. */
export type HoursRow = {
  project: { id: string };
  client: { id: string; name: string };
  totalHours: number;
  monthHours: number;
  /** Since the financial year began (D-77). */
  yearHours?: number;
  /** Left out when the project has no manager. */
  managerName?: string;
  /** The last eight weeks, oldest first. */
  weeks?: readonly { weekStart: string; hours: number }[];
};

/** Hours as "41.5 h" or "3,402 h". */
export const hoursText = (h: number) => `${h.toLocaleString("en-IN", { maximumFractionDigits: 2 })} h`;

const weekDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** "30 Nov" for a week's Monday. */
export const weekLabel = (iso: string) => weekDay.format(new Date(`${iso}T00:00:00Z`));
/** The weeks' figures in words, for a chart's name: "week of 23 Nov 9 h, week of 30 Nov 10 h". */
export const weeksInWords = (weeks: readonly { weekStart: string; hours: number }[]) => weeks.map((w) => `week of ${weekLabel(w.weekStart)} ${hoursText(w.hours)}`).join(", ");

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

type Tab = "overview" | "time";
const TABS: { id: Tab; label: string; icon: TabIconName }[] = [
  { id: "overview", label: "Overview", icon: "gauge" },
  { id: "time", label: "Your time", icon: "clock" },
];

export function MyProjectSheet({
  assignment: a,
  hours,
  status,
  onClose,
  onClosed,
}: {
  assignment: Assignment;
  /** The person's hours on the project; undefined when they have logged none, null when the hours could not be read. */
  hours: HoursRow | undefined | null;
  /** Current, Upcoming or Past, as the table shows it. */
  status: { status: string; label: string; when: "current" | "upcoming" | "past" };
  onClose: () => void;
  /** Runs once the sheet has closed: the page gives focus back to the button that opened it. */
  onClosed: () => void;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const total = hours === null ? null : (hours?.totalHours ?? 0);
  function onKey(e: KeyboardEvent) {
    const at = TABS.findIndex((t) => t.id === tab);
    const to = e.key === "ArrowRight" ? (at + 1) % TABS.length : e.key === "ArrowLeft" ? (at - 1 + TABS.length) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    const next = TABS[to]!.id;
    setTab(next);
    refs.current[next]?.focus();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        // The sheet has no Radix trigger, so the page says where focus goes back to.
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          onClosed();
        }}
        className={cn(drawerClass, "sm:max-w-[480px]")}
      >
        <div className="flex items-start gap-3 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-ac-primary-soft text-[13px] font-semibold text-ac-primary-soft-fg">
            {initials(a.project.name)}
          </span>
          <div className="grid min-w-0 flex-1 gap-1">
            <p className="font-mono text-[12px] text-ac-muted">{a.project.code}</p>
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="pr-0">{a.project.name}</DialogTitle>
              <StatusPill status={status.status} label={status.label} />
            </div>
            <DialogDescription>
              {a.project.client.name} · {period(a.startDate, a.endDate)}
            </DialogDescription>
            {total !== null && <span className="w-fit rounded-full bg-ac-surface-2 px-2 text-[12px] leading-[22px] font-medium text-ac-fg-2 num">{hoursText(total)} logged</span>}
          </div>
        </div>
        {status.when === "current" && (
          <div className="flex flex-wrap gap-2 border-b border-ac-border px-5 py-3">
            <Link href="/timesheets" className={primaryClass}>
              <Clock aria-hidden="true" className="size-4" />
              Log time
            </Link>
          </div>
        )}
        <div role="tablist" aria-label="Project details" onKeyDown={onKey} className={cn(tabStripClass, "mx-0 px-5")}>
          {TABS.map((t) => (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`my-project-tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls="my-project-panel"
              tabIndex={tab === t.id ? 0 : -1}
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
          id="my-project-panel"
          aria-labelledby={`my-project-tab-${tab}`}
          tabIndex={0}
          className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
        >
          {tab === "overview" ? (
            <>
              <Section title="Project">
                <Kv k="Client" v={a.project.client.name} />
                <Kv k="Project code" v={<span className="font-mono">{a.project.code}</span>} />
                {hours?.managerName && <Kv k="Project manager" v={hours.managerName} />}
              </Section>
              <Section title="Your involvement">
                <Kv k="Role" v={a.roleOnProject ?? "—"} />
                <Kv k="Period" v={period(a.startDate, a.endDate)} />
                <Kv k="Allocation" v={`${Number(a.allocationPercent)}%`} />
                <Kv k="Billing" v={a.billable ? "Billable" : "Not billable"} />
                <Kv k="Hours logged" v={total === null ? "—" : hoursText(total)} />
              </Section>
            </>
          ) : (
            <>
              {status.when === "past" && a.endDate && <Note>Your assignment ended on {formatDate(a.endDate)}.</Note>}
              {status.when === "upcoming" && <Note>Your assignment starts on {formatDate(a.startDate)}.</Note>}
              {hours === null ? (
                <Note>Your hours could not be read.</Note>
              ) : (
                <>
                  <Section title="Hours logged">
                    <Kv k="This month" v={hoursText(hours?.monthHours ?? 0)} />
                    <Kv k="All time" v={hoursText(hours?.totalHours ?? 0)} />
                  </Section>
                  {status.when === "current" && hours?.weeks && hours.weeks.length > 0 && <Weeks weeks={hours.weeks} />}
                  <p className="text-[12px] text-ac-muted">From your timesheets, rejected weeks left out.</p>
                </>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-1">
      <h3 className="text-[13px] font-semibold text-ac-fg">{title}</h3>
      <dl className="text-[13px]">{children}</dl>
    </section>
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

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-ac-surface-2 px-3 py-2.5 text-[13px] text-ac-fg-2">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-muted" />
      <span>{children}</span>
    </p>
  );
}

/** "Weekly hours" (L2306): the last eight weeks as bars, the latest in full colour. */
function Weeks({ weeks }: { weeks: readonly { weekStart: string; hours: number }[] }) {
  const most = Math.max(1, ...weeks.map((w) => w.hours));
  return (
    <section className="grid gap-2">
      <h3 className="text-[13px] font-semibold text-ac-fg">Weekly hours</h3>
      <div role="img" aria-label={`Your hours in the last ${weeks.length} weeks: ${weeksInWords(weeks)}`} className="grid gap-1.5">
        <div className="flex h-24 items-end gap-1.5">
          {weeks.map((w, i) => (
            <span key={w.weekStart} className="flex h-full flex-1 flex-col justify-end gap-1">
              <span className="text-center text-[11px] text-ac-fg-2 num">{w.hours > 0 ? w.hours.toLocaleString("en-IN", { maximumFractionDigits: 1 }) : ""}</span>
              <span data-bar="" className={cn("ac-grow-y block min-h-0.5 rounded-t-[3px]", i === weeks.length - 1 ? "bg-ac-c2" : "bg-ac-c2/35")} style={{ height: `${Math.round((w.hours / most) * 100)}%` }} />
            </span>
          ))}
        </div>
        <div className="flex gap-1.5">
          {weeks.map((w) => (
            <span key={w.weekStart} className="flex-1 text-center text-[10.5px] text-ac-muted num">
              {weekLabel(w.weekStart)}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
