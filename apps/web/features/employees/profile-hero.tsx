"use client";
// The profile hero (Profile.dc.html L1076-1113, `.phero`; UX-B-016, UX-B-020, UX-B-022): one card
// per person with the band and its actions, the 96px avatar overlapping the band, the name as the
// page's h1, the key facts with their 32px icon tiles, and the section tabs along the bottom edge.
// HR's record and My profile both draw it.
//
// The band's art uses tokens only. Light: the export's own stops, which are the logo ink and the
// chart blues (#10243E, #23436E, #3766A2, #5292E8) with its blue glow (--ac-c4). Dark: the
// export's charcoal (#0B0B0B, #151515, #1B1B1B) is the nearest surface tokens (--ac-bg, --ac-card,
// --ac-elev) with its blue glow (--ac-primary). The export's warm glow in the light band
// (rgba(236,170,96,.35)) has no token (tokens.css is the approved candidate's, pinned by its test)
// and is left out.
//
// Recorded differences, where the candidate's accessibility decisions win (IMP-074):
// - The export's glass buttons are white at 12% under white text, which falls under 4.5:1 on the
//   light band's bright end. Here the light glass is the ink token at 45%, so the text keeps its
//   contrast; the dark band keeps the export's white glass.
//
// The "Online" dot (L1092) and the "Verified by HR" mark (L1097) are drawn from the profile's
// status (D-80 (2), (3)): online when active in the last 5 minutes, for those who may read the
// person; the mark with who made it and when.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { BadgeCheck, Copy } from "lucide-react";
import { IconTip, buttonClass, headerTabsClass } from "@/components/app/kit";
import { Skeleton } from "@/components/ui/skeleton";
import { toasts } from "@/components/app/toast";
import { cn } from "@/lib/utils";

/** "20 Dec 2026" from a timestamp, in India time. */
const dayName = (at: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(at));

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? "")
    .join("")
    .toUpperCase();

// A band button's focus ring is white: the kit's blue ring would not show on the band.
const onBand = "rounded-[9px] focus-visible:ring-ac-primary-fg/70";
/** A secondary action on the band (.hbtn): glass under white text. */
export const heroButtonClass = cn(
  buttonClass,
  onBand,
  "border-ac-primary-fg/25 bg-[color-mix(in_srgb,var(--ac-logo-ink)_45%,transparent)] text-ac-primary-fg [--busy-c:var(--ac-primary-fg)] backdrop-blur-[10px] hover:bg-[color-mix(in_srgb,var(--ac-logo-ink)_60%,transparent)] dark:bg-ac-primary-fg/12 dark:hover:bg-ac-primary-fg/22",
);
/** The primary action on the band (.hbtn.btn-primary): the card's colour on the band, inverted in dark. */
export const heroPrimaryClass = cn(
  buttonClass,
  onBand,
  "border-ac-card bg-ac-card font-semibold text-ac-fg [--busy-c:var(--ac-fg)] hover:bg-ac-surface-2 dark:border-ac-fg dark:bg-ac-fg dark:text-ac-bg dark:[--busy-c:var(--ac-bg)] dark:hover:bg-ac-fg-2",
);

const bandArt =
  "bg-[radial-gradient(520px_260px_at_85%_-20%,color-mix(in_srgb,var(--ac-c4)_75%,transparent),transparent_70%),linear-gradient(115deg,var(--ac-logo-ink)_0%,var(--ac-c1)_38%,var(--ac-c2)_72%,var(--ac-c3)_100%)] dark:bg-[radial-gradient(520px_260px_at_85%_-20%,color-mix(in_srgb,var(--ac-primary)_45%,transparent),transparent_70%),radial-gradient(420px_220px_at_10%_130%,color-mix(in_srgb,var(--ac-primary-fg)_6%,transparent),transparent_70%),linear-gradient(115deg,var(--ac-bg)_0%,var(--ac-card)_55%,var(--ac-elev)_100%)]";
// The export's dot pattern (18px grid, white at 22%) and its two drifting orbs, on the kit's art
// drift (ac-art-float; stilled under reduced motion).
const bandDots = "bg-[radial-gradient(circle_at_2px_2px,color-mix(in_srgb,var(--ac-primary-fg)_22%,transparent)_1px,transparent_1.5px)] bg-size-[18px_18px]";
const orb = "pointer-events-none absolute rounded-full motion-safe:animate-[ac-art-float_9s_ease-in-out_infinite]";

export type HeroFact = {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  /** Initials drawn in a round tile instead of the icon (the export's "Reports to"). */
  person?: string;
  /** A control after the value, such as Copy. */
  after?: ReactNode;
};

/** Copies a value and says so; the button is icon-only, so it carries its name and a tooltip. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toasts.success({ title: `Copied ${value}` });
    } catch {
      toasts.error({ title: "Couldn't copy", description: "Select the text and copy it yourself." });
    }
  }
  return (
    <IconTip tip="Copy">
      <button
        type="button"
        aria-label={label}
        onClick={() => void copy()}
        className="-ml-1 grid size-[26px] flex-none place-items-center rounded-sm text-ac-muted outline-none ac-hit hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
      >
        <Copy aria-hidden="true" className="size-[13px]" />
      </button>
    </IconTip>
  );
}

export function ProfileHero({
  headingId,
  name,
  pill,
  title,
  sub,
  note,
  actions,
  facts,
  busy,
  tabs,
  online,
  verified,
  notice,
}: {
  headingId: string;
  /** The page's h1. */
  name: string;
  /** The status pill beside the name. */
  pill?: ReactNode;
  /** The designation line (14px). */
  title?: ReactNode;
  /** The department and branch line (13px, muted). */
  sub?: ReactNode;
  /** A further muted line, such as the sign-in state. */
  note?: ReactNode;
  /** The band's actions, built with heroButtonClass and heroPrimaryClass. */
  actions?: ReactNode;
  facts?: HeroFact[];
  /** Set while the person's record is being read: names the wait, and holds the place of the
   * lines and the facts so the card does not jump when they arrive. */
  busy?: string;
  /** The tab strip, drawn along the card's bottom edge. */
  tabs?: ReactNode;
  /** D-80 (2): active in the last 5 minutes: the avatar's success dot (L1092). */
  online?: boolean;
  /** D-80 (3): "Verified by HR" beside the name (L1097), with who and when. */
  verified?: { by: string; at: string } | null;
  /** A further line under the note, such as what cleared the last verification. */
  notice?: ReactNode;
}) {
  return (
    <section aria-labelledby={headingId} className="min-w-0 overflow-hidden rounded-[14px] border border-ac-border bg-ac-card shadow-(--ac-shadow)">
      {/* 92px with one row of actions (12 + 32 + 48); the 48px below them is where the avatar
          overlaps, so a second row on a phone makes the band taller instead of covering it. */}
      <div className={cn("relative min-h-[92px] overflow-hidden px-4 pt-3 pb-12 min-[821px]:pl-[142px]", bandArt)}>
        <span aria-hidden="true" className={cn("pointer-events-none absolute inset-0", bandDots)} />
        <span
          aria-hidden="true"
          data-bleed=""
          className={cn(orb, "-top-[60px] right-[12%] size-[260px] bg-[radial-gradient(circle,color-mix(in_srgb,var(--ac-primary-fg)_22%,transparent),transparent_65%)]")}
        />
        <span
          aria-hidden="true"
          data-bleed=""
          className={cn(
            orb,
            "-right-10 -bottom-[90px] size-[220px] bg-[radial-gradient(circle,color-mix(in_srgb,var(--ac-c4)_35%,transparent),transparent_65%)] [animation-direction:reverse] [animation-duration:12s]",
          )}
        />
        {actions && <div className="relative flex flex-wrap justify-end gap-2">{actions}</div>}
      </div>
      <div className="grid gap-x-[22px] gap-y-1 px-6 pb-4 min-[821px]:grid-cols-[96px_minmax(0,1fr)]">
        {/* As large as the photo, so the Online dot sits on it whatever the column's size (IMP-423). */}
        <div className="relative z-[1] -mt-12 size-24">
          <span
            aria-hidden="true"
            className="grid size-24 place-items-center rounded-full bg-[linear-gradient(150deg,var(--ac-c3),var(--ac-c1))] text-[30px] font-semibold tracking-[-.02em] text-ac-primary-fg shadow-(--ac-shadow-pop) ring-[5px] ring-ac-card dark:bg-[linear-gradient(150deg,var(--ac-c3),var(--ac-c4))]"
          >
            {initials(name)}
          </span>
          {online && <span role="img" aria-label="Online" className="absolute right-1 bottom-1 size-[22px] rounded-full bg-ac-success ring-4 ring-ac-card" />}
        </div>
        <div className="min-w-0 pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 id={headingId} className="text-[24px] leading-[30px] font-[650] tracking-[-.015em] break-words text-ac-fg">
              {name}
            </h1>
            {verified && (
              <span role="img" aria-label={`Verified by HR (${verified.by}, ${dayName(verified.at)})`} title="Verified by HR" className="grid text-ac-link">
                <BadgeCheck aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
              </span>
            )}
            {pill}
          </div>
          {busy && (
            <div aria-hidden="true" className="mt-0.5 grid gap-0.5">
              <span className="flex h-[21px] items-center">
                <Skeleton className="h-3.5 w-40 rounded" />
              </span>
              <span className="flex h-[19.5px] items-center">
                <Skeleton className="h-3 w-56 max-w-full rounded" />
              </span>
            </div>
          )}
          {title && <p className="mt-0.5 text-[14px] break-words text-ac-fg-2">{title}</p>}
          {sub && <p className="mt-0.5 text-[13px] break-words text-ac-muted">{sub}</p>}
          {note && <p className="mt-0.5 text-[13px] break-words text-ac-muted">{note}</p>}
          {notice && <p className="mt-0.5 text-[13px] break-words text-ac-muted">{notice}</p>}
        </div>
      </div>
      {busy && (
        <div role="status" aria-label={busy} className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-x-5 gap-y-3.5 border-t border-ac-border px-6 pt-3.5 pb-4">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} aria-hidden="true" className="flex min-w-0 items-center gap-2.5">
              <Skeleton className="size-8 flex-none rounded-[9px]" />
              <span className="grid min-w-0 flex-1 gap-1.5">
                <Skeleton className="h-2.5 w-16 rounded" />
                <Skeleton className="h-3 w-32 max-w-full rounded" />
              </span>
            </span>
          ))}
        </div>
      )}
      {facts && facts.length > 0 && (
        <ul aria-label="Key facts" className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-x-5 gap-y-3.5 border-t border-ac-border px-6 pt-3.5 pb-4">
          {facts.map((f) => (
            <li key={f.label} className="flex min-w-0 items-center gap-2.5">
              {f.person ? (
                <span aria-hidden="true" className="grid size-8 flex-none place-items-center rounded-full bg-ac-primary-soft text-[11px] font-semibold text-ac-primary-soft-fg">
                  {initials(f.person)}
                </span>
              ) : (
                <span aria-hidden="true" className="grid size-8 flex-none place-items-center rounded-[9px] bg-ac-surface-2 text-ac-fg-2">
                  <f.icon className="size-[15px]" strokeWidth={1.75} />
                </span>
              )}
              <span className="grid min-w-0 leading-[1.35]">
                <span className="text-[11px] text-ac-muted">{f.label}</span>
                <span className="text-[13px] font-medium [overflow-wrap:anywhere] text-ac-fg">{f.value}</span>
              </span>
              {f.after}
            </li>
          ))}
        </ul>
      )}
      {tabs && <div className={cn("border-t border-ac-border px-3", headerTabsClass)}>{tabs}</div>}
    </section>
  );
}
