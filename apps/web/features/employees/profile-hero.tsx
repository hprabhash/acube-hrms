"use client";
// The profile hero (Profile.dc.html L1076-1113, `.phero`; UX-B-016, UX-B-020, UX-B-022), compact since
// IMP-424 (owner, 2026-12-29: "too big in height"): everything about the person sits on the band. A
// 64px photo, the name as the page's h1 with its pill, the role, the actions, then the key facts in
// one row; the section tabs follow under it. HR's record and My profile both draw it.
//
// The band's art uses tokens only. The words are white on it, so the light band stops at --ac-c2
// (white on it is 5.9:1); the export's brighter end, --ac-c3, is only a glow in the top corner. Dark:
// the export's charcoal is the nearest surface tokens (--ac-bg, --ac-card, --ac-elev).
//
// Recorded difference, where the candidate's accessibility decisions win (IMP-074): the export's
// glass buttons are white at 12% under white text. Here the light glass is the ink token at 45%, so
// the text keeps its contrast; the dark band keeps the export's white glass.
//
// The "Online" dot (L1092) and the "Verified by HR" mark (L1097) are drawn from the profile's
// status (D-80 (2), (3)): online when active in the last 5 minutes, for those who may read the
// person; the mark with who made it and when.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { BadgeCheck, Copy } from "lucide-react";
import { IconTip, buttonClass, headerTabsClass } from "@/components/app/kit";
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
  "bg-[radial-gradient(420px_200px_at_92%_-30%,color-mix(in_srgb,var(--ac-c3)_55%,transparent),transparent_70%),linear-gradient(115deg,var(--ac-logo-ink)_0%,var(--ac-c1)_50%,var(--ac-c2)_100%)] dark:bg-[radial-gradient(420px_200px_at_92%_-30%,color-mix(in_srgb,var(--ac-primary)_45%,transparent),transparent_70%),linear-gradient(115deg,var(--ac-bg)_0%,var(--ac-card)_55%,var(--ac-elev)_100%)]";
// The export's dot pattern (18px grid, white at 22%) and its two drifting orbs, on the kit's art
// drift (ac-art-float; stilled under reduced motion).
const bandDots = "bg-[radial-gradient(circle_at_2px_2px,color-mix(in_srgb,var(--ac-primary-fg)_22%,transparent)_1px,transparent_1.5px)] bg-size-[18px_18px]";
const orb = "pointer-events-none absolute rounded-full motion-safe:animate-[ac-art-float_9s_ease-in-out_infinite]";

/** The facts in one row under the name; they wrap when the card is narrow. */
const factRow = "relative mt-3 flex flex-wrap gap-x-7 gap-y-1 border-t border-ac-primary-fg/15 pt-2.5 text-[12.5px]";

export type HeroFact = {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  /** Initials drawn in a round tile instead of the icon (the export's "Reports to"). */
  person?: string;
  /** The icon and the value say it (an address, a number): the label is read out, not drawn. */
  plain?: boolean;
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
  const lines = [title, sub, note].filter(Boolean);
  const wait = "block animate-pulse rounded bg-ac-primary-fg/20 motion-reduce:animate-none";
  return (
    <section aria-labelledby={headingId} className="min-w-0 overflow-hidden rounded-[14px] border border-ac-border bg-ac-card shadow-(--ac-shadow)">
      <div data-hero-band="" className={cn("relative overflow-hidden px-5 pt-4 pb-3 text-ac-primary-fg", bandArt)}>
        {/* The dots fade in to the right of the words, never behind them. */}
        <span aria-hidden="true" className={cn("pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_right,transparent_62%,#000)] max-lg:hidden", bandDots)} />
        <span
          aria-hidden="true"
          data-bleed=""
          className={cn(orb, "-top-[90px] right-[12%] size-[220px] bg-[radial-gradient(circle,color-mix(in_srgb,var(--ac-primary-fg)_14%,transparent),transparent_65%)]")}
        />
        <div className="relative flex flex-wrap items-center gap-x-4 gap-y-3">
          {/* As large as the photo, so the Online dot sits on it (IMP-423). */}
          <div className="relative size-16 flex-none">
            <span
              aria-hidden="true"
              className="grid size-16 place-items-center rounded-full bg-[linear-gradient(150deg,var(--ac-c3),var(--ac-c1))] text-[21px] font-semibold tracking-[-.02em] text-ac-primary-fg ring-2 ring-ac-primary-fg/80 dark:bg-[linear-gradient(150deg,var(--ac-c3),var(--ac-c4))]"
            >
              {initials(name)}
            </span>
            {online && <span role="img" aria-label="Online" className="absolute right-0 bottom-0 size-4 rounded-full bg-ac-success ring-2 ring-ac-primary-fg" />}
          </div>
          <div className="min-w-0 flex-1 basis-[200px]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h1 id={headingId} className="text-[21px] leading-7 font-[650] tracking-[-.015em] break-words text-ac-primary-fg">
                {name}
              </h1>
              {verified && (
                <span role="img" aria-label={`Verified by HR (${verified.by}, ${dayName(verified.at)})`} title="Verified by HR" className="grid text-ac-primary-fg">
                  <BadgeCheck aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
                </span>
              )}
              {pill}
            </div>
            {(lines.length > 0 || busy) && (
              <div className="mt-0.5 flex flex-wrap gap-x-2 text-[13px] leading-5 text-ac-primary-fg/90 max-sm:grid">
                {/* While loading, the role's place: beside the company, or its two lines on a phone. */}
                {busy && (
                  <span aria-hidden="true" className="flex h-5 items-center max-sm:h-10">
                    <span className={cn(wait, "h-3 w-52")} />
                  </span>
                )}
                {lines.map((line, i) => (
                  <p key={i} className={cn("min-w-0 break-words", i === 0 && title ? "font-medium text-ac-primary-fg" : "", i < lines.length - 1 && "sm:after:ml-2 sm:after:content-['·']")}>
                    {line}
                  </p>
                ))}
              </div>
            )}
            {notice && <p className="mt-0.5 text-[12.5px] leading-[18px] break-words text-ac-primary-fg/90">{notice}</p>}
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
        {busy && (
          <div role="status" aria-label={busy} className={factRow}>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} aria-hidden="true" className="flex h-[26px] items-center">
                <span className={cn(wait, "h-3 w-36")} />
              </span>
            ))}
          </div>
        )}
        {facts && facts.length > 0 && (
          // The values bring their own links and buttons; on the band they are white too.
          <ul
            aria-label="Key facts"
            className={cn(
              factRow,
              "[&_a]:text-inherit [&_a]:underline [&_a]:underline-offset-2 [&_a]:focus-visible:ring-ac-primary-fg/70 [&_button]:text-ac-primary-fg/90 [&_button:focus-visible]:ring-ac-primary-fg/70 [&_button:hover]:bg-ac-primary-fg/15 [&_button:hover]:text-ac-primary-fg",
            )}
          >
            {facts.map((f) => (
              <li key={f.label} className="flex min-h-[26px] max-w-full min-w-0 items-center gap-2">
                {f.person ? (
                  <span aria-hidden="true" className="grid size-[22px] flex-none place-items-center rounded-full bg-ac-primary-fg/20 text-[9.5px] font-semibold">
                    {initials(f.person)}
                  </span>
                ) : (
                  <f.icon aria-hidden="true" className="size-[15px] flex-none text-ac-primary-fg/90" strokeWidth={1.75} />
                )}
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className={f.plain ? "sr-only" : "mr-1.5 text-ac-primary-fg/90"}>{f.label}</span>
                  <span className="font-medium">{f.value}</span>
                </span>
                {f.after}
              </li>
            ))}
          </ul>
        )}
      </div>
      {tabs && <div className={cn("px-3", headerTabsClass)}>{tabs}</div>}
    </section>
  );
}
