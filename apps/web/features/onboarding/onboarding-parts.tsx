"use client";
// Pieces shared by HR's onboarding page and the joiner's own checklist (IMP-122;
// Onboarding.dc.html): the tone pills (RT L2114, `.ob-pill` L714, `.ob-cd` L733), the 5px bar
// (`.ob-bar` L712), the person avatar (`.ob-av` L732), the panel frame (`.ob-panel` L694-698), the
// checklist card with its welcome band and ring (L1171-1183, `.npchk` L830-835), "Your people"
// (L1185) and "Day one" (L1186). The joiner ticks their own items; HR's preview shows the same
// card without ticking.
import { useId, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { avatarColour, initials } from "@/components/shell/account-menu";
import { cn } from "@/lib/utils";
import type { AgendaEntry, Contact, Group, Item, Owner } from "./onboarding-client";
import { GROUP_WORDS, type Tone } from "./onboarding-logic";

export const SOFT: Record<Tone, string> = {
  error: "bg-ac-error-soft text-ac-error",
  warning: "bg-ac-warning-soft text-ac-warning",
  info: "bg-ac-info-soft text-ac-info",
  success: "bg-ac-success-soft text-ac-success",
  neutral: "bg-ac-surface-2 text-ac-fg-2",
  primary: "bg-ac-primary-soft text-ac-primary-soft-fg",
};
export const FILL: Record<Tone, string> = {
  error: "bg-ac-error",
  warning: "bg-ac-warning",
  info: "bg-ac-info",
  success: "bg-ac-success",
  neutral: "bg-ac-muted",
  primary: "bg-ac-primary",
};

/** `.ob-pill` (L714): 22px, 999px radius, 11.5px/600. */
export function TonePill({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex h-[22px] shrink-0 items-center rounded-full px-[9px] text-[11.5px] font-semibold whitespace-nowrap", SOFT[tone], className)}>{children}</span>;
}

/** The record sheet's status badge (Onboarding L1267, Exits L1503): 20px, a 6px radius, bordered
 * in its own tone. */
export function SheetBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center rounded-[6px] border border-current/25 px-[7px] text-[11px] leading-[18px] font-semibold whitespace-nowrap", SOFT[tone])}>
      {children}
    </span>
  );
}

/** A chip in the sheet's meta line (Onboarding L1269, Exits L1505): 18px, a 5px radius, bordered. */
export function SheetChip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-[18px] items-center rounded-[5px] border border-ac-border bg-ac-surface-2 px-1.5 text-[11px] leading-4 text-ac-fg-2 tabular-nums">
      {children}
    </span>
  );
}

/** Where a sheet sits in the list it was opened from, with its neighbours' names. */
export type SheetPosition = { index: number; total: number; prev?: string; next?: string };

/**
 * `.shnav` (Onboarding L1407-1410, CSS L250-255): Previous and Next as two cards carrying the
 * neighbours' names, "Start of list" and "End of list" at the ends. Alt+Up and Alt+Down still move
 * (the sheets' key handlers). A card's name is its own two lines, so what is read out is what is
 * seen (WCAG 2.5.3, found by the browser suite); the space between them is for that name.
 */
export function SheetNav({ position, onMove }: { position: SheetPosition; onMove: (by: -1 | 1) => void }) {
  const atStart = position.index <= 0;
  const atEnd = position.index >= position.total - 1;
  const card =
    "flex h-[46px] min-w-0 items-center gap-2 rounded-[10px] border border-ac-border bg-ac-card px-2.5 text-left text-ac-fg-2 outline-none transition-colors duration-(--duration-fast) hover:enabled:border-ac-border-strong hover:enabled:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:opacity-50";
  const prev = atStart ? "Start of list" : (position.prev ?? "");
  const next = atEnd ? "End of list" : (position.next ?? "");
  return (
    <nav aria-label="Browse records" className="grid flex-none grid-cols-2 gap-2 border-t border-ac-border bg-ac-surface-2 px-3 py-2.5">
      <button type="button" className={card} disabled={atStart} onClick={() => onMove(-1)}>
        <ChevronLeft aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
        <span className="min-w-0">
          <span className="block text-[11px] leading-[14px] text-ac-muted">Previous</span>{" "}
          <span className="block truncate text-[13px] leading-[18px] font-semibold text-ac-fg">{prev}</span>
        </span>
      </button>
      <button type="button" className={cn(card, "justify-end text-right")} disabled={atEnd} onClick={() => onMove(1)}>
        <span className="min-w-0">
          <span className="block text-[11px] leading-[14px] text-ac-muted">Next</span>{" "}
          <span className="block truncate text-[13px] leading-[18px] font-semibold text-ac-fg">{next}</span>
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />
      </button>
    </nav>
  );
}

/** `.ob-bar` (L712-713): a 5px bar filled to a share; decorative, the figure is written beside it. */
export function Bar({ percent, fill }: { percent: number; fill: string }) {
  return (
    <span aria-hidden="true" className="block h-[5px] overflow-hidden rounded-[3px] bg-ac-surface-2">
      <span className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) block h-full rounded-[3px]", fill)} style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
    </span>
  );
}

/** A person's initials on their colour (`.ob-av` L732, `.ob-mav` L740). */
export function PersonAvatar({ name, size = 34 }: { name: string; size?: 20 | 34 | 36 }) {
  return (
    <span
      aria-hidden="true"
      className={cn("grid shrink-0 place-items-center rounded-full font-semibold text-white", size === 20 ? "size-5 text-[9px]" : size === 34 ? "size-[34px] text-[12px]" : "size-9 text-[12px]")}
      style={{ background: avatarColour(name) }}
    >
      {initials(name)}
    </span>
  );
}

/** `.ob-panel` with its header `.ob-ph` (L694-698). */
export function Panel({ title, text, aside, children, className }: { title: string; text?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("min-w-0 overflow-hidden rounded-[14px] border border-ac-border bg-ac-card shadow-xs", className)}>
      <header className="flex items-center gap-2.5 border-b border-ac-border px-[18px] py-3.5">
        <div className="min-w-0 flex-1">
          <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
            {title}
          </h2>
          {text && <p className="mt-px text-[12.5px] text-ac-muted">{text}</p>}
        </div>
        {aside}
      </header>
      {children}
    </section>
  );
}

// ---- The checklist card (L1171-1183) ----

const GROUPS: Group[] = ["documents", "payroll", "day_one"];
const R = 30;
const CIRCLE = 2 * Math.PI * R;

/** The 72px ring (L1174): success stroke, the percentage in the middle. */
export function Ring({ percent }: { percent: number }) {
  return (
    <svg width="72" height="72" viewBox="0 0 72 72" role="img" aria-label={`${percent}% complete`} className="shrink-0">
      <circle cx="36" cy="36" r={R} className="fill-none stroke-ac-surface-2" strokeWidth="7" />
      <circle
        cx="36"
        cy="36"
        r={R}
        transform="rotate(-90 36 36)"
        className="fill-none stroke-ac-success transition-[stroke-dasharray] duration-(--duration-slow) ease-(--ease-out) motion-reduce:transition-none"
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={`${((CIRCLE * percent) / 100).toFixed(1)} ${CIRCLE.toFixed(1)}`}
      />
      <text x="50%" y="41" textAnchor="middle" className="fill-ac-fg text-[15px] font-bold">
        {percent}%
      </text>
    </svg>
  );
}

export function ChecklistCard({
  kicker,
  title,
  text,
  percent,
  items,
  owners,
  label,
  busy,
  onToggle,
}: {
  kicker: string;
  title: string;
  text: string;
  percent: number;
  items: readonly Item[];
  owners: Record<Owner, string>;
  /** The card's accessible name. */
  label: string;
  /** The key of the item being changed. */
  busy?: string | null;
  /** Ticks or unticks an item; without it the card is a preview (HR's "New joiner's view"). */
  onToggle?: (item: Item) => void;
}) {
  const id = useId();
  return (
    <section aria-label={label} className="min-w-0 overflow-hidden rounded-[10px] border border-ac-border bg-ac-card shadow-xs">
      <div className="flex items-center gap-4 border-b border-ac-border bg-[radial-gradient(400px_160px_at_100%_0%,var(--ac-primary-soft),transparent_70%)] px-5 py-[18px]">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] text-ac-muted">{kicker}</p>
          <h2 id={id} className="mt-0.5 text-[18px] leading-tight font-[650] break-words text-ac-fg">
            {title}
          </h2>
          <p className="mt-0.5 text-[12px] leading-[18px] text-ac-muted">{text}</p>
        </div>
        <Ring percent={percent} />
      </div>
      <div className="flex flex-col gap-4 px-5 py-4">
        {GROUPS.map((g) => {
          const list = items.filter((i) => i.group === g);
          if (!list.length) return null;
          return (
            <div key={g} className="flex flex-col gap-2">
              <h3 className="text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">{GROUP_WORDS[g]}</h3>
              {onToggle ? (
                list.map((it) => <Tick key={it.key} item={it} owner={owners[it.owner]} busy={busy === it.key} onToggle={() => onToggle(it)} />)
              ) : (
                <ul className="flex flex-col gap-2">
                  {list.map((it) => (
                    <li key={it.key}>
                      <ItemFace item={it} owner={owners[it.owner]} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const done = (it: Item) => it.state !== "pending";
const rowClass = (on: boolean) =>
  cn(
    "flex w-full items-center gap-3 rounded-[10px] border border-ac-border px-3.5 py-3 text-left text-[13px] text-ac-fg transition-[border-color,background-color] duration-(--duration-fast) motion-reduce:transition-none",
    on ? "bg-ac-surface-2" : "bg-ac-card",
  );

function Box({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-5 shrink-0 place-items-center rounded-md border-[1.5px] text-white transition-[background-color,border-color] duration-(--duration-fast) motion-reduce:transition-none",
        on ? "border-ac-success bg-ac-success" : "border-ac-border-strong",
      )}
    >
      {on && <Check className="size-3" strokeWidth={3} />}
    </span>
  );
}

function Texts({ item, owner, titleId, detailId }: { item: Item; owner: string; titleId?: string; detailId?: string }) {
  const on = done(item);
  return (
    <>
      <span className="min-w-0 flex-1">
        <span id={titleId} className={cn("block font-medium break-words", on && "text-ac-muted line-through")}>
          {item.title}
        </span>
        <span id={detailId} className="block text-[12px] break-words text-ac-muted">
          {item.detail}
          {item.state === "verified" && (
            <>
              <span aria-hidden="true">{item.detail ? " · " : ""}</span>
              <span className="font-semibold text-ac-success">Checked by HR</span>
            </>
          )}
        </span>
      </span>
      <span className="shrink-0 text-[12px] text-ac-muted">{owner}</span>
    </>
  );
}

/** One item the joiner may tick (`.npchk`, role checkbox, L1179). Items the API does not let them
 * change (IT's, HR's, verified ones) stay focusable but disabled, so they are still read out. */
function Tick({ item, owner, busy, onToggle }: { item: Item; owner: string; busy: boolean; onToggle: () => void }) {
  const t = useId();
  const d = useId();
  const on = done(item);
  const locked = !item.canMark;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-disabled={locked || busy ? true : undefined}
      aria-labelledby={t}
      aria-describedby={d}
      onClick={() => !locked && !busy && onToggle()}
      className={cn(rowClass(on), "outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50", locked ? "cursor-default" : "cursor-pointer hover:border-ac-border-strong")}
    >
      <Box on={on} />
      <Texts item={item} owner={owner} titleId={t} detailId={d} />
    </button>
  );
}

/** The same row, read-only (HR's preview). */
function ItemFace({ item, owner }: { item: Item; owner: string }) {
  const on = done(item);
  return (
    <div className={rowClass(on)}>
      <Box on={on} />
      <span className="sr-only">{on ? "Done: " : "Not done: "}</span>
      <Texts item={item} owner={owner} />
    </div>
  );
}

// ---- Your people (L1185) and Day one (L1186) ----

export function PeopleCard({ people }: { people: { manager: Contact | null; buddy: Contact | null; hrPartner: Contact | null } }) {
  const all: [Contact | null, string][] = [
    [people.manager, "Your manager"],
    [people.buddy, "Your buddy"],
    [people.hrPartner, "HR partner"],
  ];
  const rows = all.filter((r): r is [Contact, string] => r[0] !== null);
  return (
    <SideCard title="Your people">
      {rows.length ? (
        <ul className="flex flex-col">
          {rows.map(([p, role]) => (
            <li key={role} className="flex items-center gap-3 border-t border-ac-border py-3 text-[13px] first:border-t-0 first:pt-0">
              <PersonAvatar name={p.displayName} size={36} />
              <div className="min-w-0 flex-1">
                <div className="font-semibold break-words text-ac-fg">{p.displayName}</div>
                <div className="text-[12px] text-ac-muted">{p.designation ? `${role} · ${p.designation}` : role}</div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-ac-muted">HR will introduce your manager and buddy before you start.</p>
      )}
      {rows.length > 0 && !people.manager && !people.buddy && <p className="text-[12px] text-ac-muted">HR will introduce your manager and buddy before you start.</p>}
    </SideCard>
  );
}

export function DayOneCard({ day, agenda }: { day: string; agenda: readonly AgendaEntry[] | null }) {
  return (
    <SideCard title="Day one" note={day}>
      {agenda === null ? (
        <p className="text-[13px] text-ac-muted">The first-day plan could not be read.</p>
      ) : agenda.length ? (
        <ol className="flex flex-col gap-2.5">
          {agenda.map((a, i) => (
            <li key={i} className="grid grid-cols-[56px_1fr] gap-2.5 text-[13px]">
              <span className="text-ac-muted tabular-nums">{a.time}</span>
              <span className="min-w-0 break-words">
                <strong className="block font-semibold text-ac-fg">{a.title}</strong>
                {a.detail && <span className="block text-[12px] text-ac-muted">{a.detail}</span>}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-[13px] text-ac-muted">HR will share your first-day plan before you start.</p>
      )}
    </SideCard>
  );
}

function SideCard({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3.5 rounded-[10px] border border-ac-border bg-ac-card px-5 py-[18px] shadow-xs">
      <div className="flex items-baseline gap-2">
        <h2 id={id} className="flex-1 text-[15px] leading-[22px] font-semibold text-ac-fg">
          {title}
        </h2>
        {note && <span className="text-[12px] text-ac-muted">{note}</span>}
      </div>
      {children}
    </section>
  );
}

/** The joiner view's two columns (`.np21` L824, stacked at 1100px L842). */
export function JoinerLayout({ checklist, side }: { checklist: ReactNode; side: ReactNode }) {
  return (
    <div className="grid items-start gap-5 min-[1101px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      {checklist}
      <div className="flex min-w-0 flex-col gap-5">{side}</div>
    </div>
  );
}
