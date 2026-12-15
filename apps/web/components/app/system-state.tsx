// The system-page stage of the 2026-12-12 design (SystemPages.dc.html: .spstage, .spart,
// .spcode, .sp-kicker): a glow in the state's tone, an icon tile with the status code,
// a kicker, a title, plain words, the ways out and a foot line (ADM-003, IMP-085, IMP-127).
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const TONES = {
  warn: { glow: "var(--color-ac-warning-soft)", ink: "text-ac-warning", badge: "bg-ac-warning" },
  info: { glow: "var(--color-ac-info-soft)", ink: "text-ac-info", badge: "bg-ac-info" },
  err: { glow: "var(--color-ac-error-soft)", ink: "text-ac-error", badge: "bg-ac-error" },
  // The design's neutral tone (offline, link expired): surface-2 glow, fg-2 ink.
  neu: { glow: "var(--color-ac-surface-2)", ink: "text-ac-fg-2", badge: "bg-ac-fg-2" },
} as const;

export type SystemTone = keyof typeof TONES;

export function SystemState({
  tone,
  code,
  icon: Icon,
  kicker,
  title,
  level = 1,
  children,
  actions,
  foot,
  role,
  focusable = false,
}: {
  tone: SystemTone;
  code: string;
  icon: LucideIcon;
  kicker: string;
  title: string;
  level?: 1 | 2;
  children: ReactNode;
  actions: ReactNode;
  foot?: ReactNode;
  role?: "alert";
  /** The heading can take focus, for a stage that replaces the page (IMP-127). */
  focusable?: boolean;
}) {
  const t = TONES[tone];
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <section
      role={role}
      aria-labelledby={`system-${code}`}
      className="relative isolate grid min-h-[420px] place-items-center overflow-hidden rounded-[14px] border border-ac-border bg-ac-card px-6 py-14 text-center shadow-[0_1px_2px_rgba(16,36,62,.05),0_2px_6px_rgba(16,36,62,.04)] max-md:min-h-[360px] max-md:px-4 max-md:py-10"
      style={{ backgroundImage: `radial-gradient(560px 340px at 50% 36%, ${t.glow}, transparent 72%)` }}
    >
      <div className="flex max-w-[560px] flex-col items-center gap-3">
        <div className="relative mb-1.5 grid size-[92px] place-items-center rounded-[26px] border border-ac-border bg-ac-card shadow-[0_22px_40px_-20px_rgba(16,36,62,.5)]">
          <Icon aria-hidden="true" className={cn("size-9", t.ink)} strokeWidth={1.75} />
          <span
            className={cn(
              "absolute -right-4 -bottom-2.5 h-[26px] rounded-[13px] px-[9px] text-[12px] leading-[26px] font-bold text-ac-card shadow-[0_0_0_3px_var(--color-ac-card)]",
              t.badge,
            )}
          >
            {code}
          </span>
        </div>
        <p className={cn("text-[11.5px] font-bold tracking-[.14em] uppercase", t.ink)}>{kicker}</p>
        <Heading id={`system-${code}`} tabIndex={focusable ? -1 : undefined} className="outline-none text-[24px] leading-8 font-bold text-ac-fg max-md:text-[20px] max-md:leading-7">
          {title}
        </Heading>
        <div className="grid gap-3 text-[14px] text-ac-fg-2">{children}</div>
        <div className="mt-2 flex flex-wrap justify-center gap-2.5">{actions}</div>
        {foot && <p className="mt-1 text-[12.5px] break-all text-ac-muted">{foot}</p>}
      </div>
    </section>
  );
}
