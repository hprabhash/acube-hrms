"use client";
// Pieces shared by HR's announcements, the reader and the dashboard card (IMP-116;
// Announcements.dc.html): the post's icon tile (L1043), the "Pinned" chip and status badge
// (L1045, STT L1962), the card's ghost button (L1049), the status segment in the kit's segment
// pattern, and the confirmation message with an optional action (the design's toast with Undo,
// L1326-1350, L1972), shown in place like the other module screens' messages.
import { toasts } from "@/components/app/toast";
import { CalendarDays, GraduationCap, Megaphone, PartyPopper, Receipt, Star, TreePalm, TriangleAlert, type LucideIcon } from "lucide-react";
import { buttonClass } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { cn } from "@/lib/utils";
import type { Post, PostStatus } from "./announcements-client";

/** The design's pill: 22px high, 11px radius, 11px/600 (L1045). */
const pill = "inline-flex h-[22px] shrink-0 items-center gap-[5px] rounded-[11px] px-2 text-[11px] font-semibold whitespace-nowrap";

// STT (L1962): Published ok, Scheduled info, Draft neutral. Archived is a project addition, neutral.
const STATUS: Record<PostStatus, [string, string]> = {
  published: ["Published", "bg-ac-success-soft text-ac-success"],
  scheduled: ["Scheduled", "bg-ac-info-soft text-ac-info"],
  draft: ["Draft", "bg-ac-surface-2 text-ac-fg-2"],
  archived: ["Archived", "bg-ac-surface-2 text-ac-fg-2"],
};

export function StatusBadge({ status }: { status: PostStatus }) {
  const [label, tone] = STATUS[status];
  return (
    <span className={cn(pill, tone)}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

export function PinnedChip() {
  return <span className={cn(pill, "bg-ac-primary-soft text-ac-primary-soft-fg")}>Pinned</span>;
}

/** Unread, for the reader (project addition). */
export function UnreadChip() {
  return (
    <span className={cn(pill, "bg-ac-info-soft text-ac-info")}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      Unread
    </span>
  );
}

/** The 40px icon tile (L1043): surface-2 whatever the status. The API keeps no icon per post, so
 * every post has the design's megaphone for new posts (L1975). */
export type PostIconName = Post["icon"];

/** The post icons HR chooses from (UX-E-214, D-79; Announcements.dc.html POSTS), in the form's order. */
export const POST_ICONS: { id: PostIconName; label: string; icon: LucideIcon }[] = [
  { id: "megaphone", label: "General notice", icon: Megaphone },
  { id: "calendar", label: "Date or deadline", icon: CalendarDays },
  { id: "palm", label: "Holiday", icon: TreePalm },
  { id: "receipt", label: "Pay or tax", icon: Receipt },
  { id: "star", label: "Appraisal", icon: Star },
  { id: "alert", label: "Alert", icon: TriangleAlert },
  { id: "graduation", label: "Training", icon: GraduationCap },
  { id: "party", label: "Celebration", icon: PartyPopper },
];

export function PostIcon({ icon = "megaphone", size = "md" }: { icon?: PostIconName; size?: "sm" | "md" }) {
  const Icon = POST_ICONS.find((i) => i.id === icon)?.icon ?? Megaphone;
  return (
    <span
      aria-hidden="true"
      className={cn("grid shrink-0 place-items-center bg-ac-surface-2 text-ac-fg-2", size === "md" ? "size-10 rounded-xl" : "size-8 rounded-lg")}
    >
      <Icon className={size === "md" ? "size-[18px]" : "size-4"} strokeWidth={1.9} />
    </span>
  );
}

/** The card (`.npcard`, L828-829, L1042): 16px padding, 12px radius, border, shadow; a stronger
 * border on hover. */
export const postCardClass =
  "flex min-w-0 items-start gap-3.5 rounded-xl border border-ac-border bg-ac-card p-4 shadow-xs transition-[border-color,box-shadow] duration-150 hover:border-ac-border-strong hover:shadow-md motion-reduce:transition-none";

/** The card's ghost button (L1049): 28px, 10px padding, 12px/600, strong border. */
export const ghostSmall = cn(buttonClass, "h-7 border-ac-border-strong px-2.5 text-[12px] font-semibold");

// ---- The confirmation message ----

export type Flash = { title: string; detail?: string; action?: { label: string; run: () => void } } | null;

/** Shows a Flash as a success toast (D-68); its action becomes the toast's action. */
export function toastFlash(flash: Flash) {
  if (!flash) return;
  toasts.success({ title: flash.title, description: flash.detail, actions: flash.action ? [{ label: flash.action.label, onClick: flash.action.run }] : undefined });
}

export function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
      {children}
    </p>
  );
}

// ---- The drawers' choice control (Main.dc.html .seg L199-203; UX-E-208) ----

/** One joined control with dividers; the chosen option sits on the card with an inset ring. Used
 * by the help desk's and the announcements' drawers. */
export const segTrackClass =
  "flex w-fit max-w-full flex-wrap overflow-hidden rounded-[8px] border border-ac-border-strong bg-ac-surface-2 divide-x divide-ac-border";
export function segOptionClass(on: boolean) {
  return cn(
    "h-8 px-3 text-[12.5px] outline-none ac-hit transition-colors duration-(--duration-fast) focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset",
    on ? "bg-ac-card font-semibold text-ac-fg ring-1 ring-ac-primary ring-inset" : "text-ac-fg-2 hover:bg-ac-hover hover:text-ac-fg",
  );
}

// ---- A segment (the kit's pattern, as in the claims table) ----

export function Segment<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <RadioGroup aria-label={label} className="flex w-fit max-w-full flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5">
      {options.map(([v, words]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "inline-flex h-[26px] items-center rounded-[7px] px-2.5 text-[12px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
            value === v && "bg-ac-card font-semibold text-ac-fg shadow-xs",
          )}
        >
          {words}
        </button>
      ))}
    </RadioGroup>
  );
}
