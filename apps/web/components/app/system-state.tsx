// The system-page stage of the 2026-12-12 design (SystemPages.dc.html: .spstage, .spart,
// .spcode, .sp-kicker): a glow in the state's tone, an icon tile with the status code,
// a kicker, a title, plain words, the ways out and a foot line (ADM-003, IMP-085, IMP-127).
import { useId, type CSSProperties, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const TONES = {
  warn: { glow: "var(--ac-warning-soft)", ink: "text-ac-warning", badge: "bg-ac-warning" },
  info: { glow: "var(--ac-info-soft)", ink: "text-ac-info", badge: "bg-ac-info" },
  err: { glow: "var(--ac-error-soft)", ink: "text-ac-error", badge: "bg-ac-error" },
  // The design's neutral tone (offline, link expired): surface-2 glow, fg-2 ink.
  neu: { glow: "var(--ac-surface-2)", ink: "text-ac-fg-2", badge: "bg-ac-fg-2" },
} as const;

/** The stage's line art (SystemPages.dc.html L1295-1317): dots, a glow in the state's tone, rings
 * and the A-mark lines. Decorative: aria-hidden, data-bleed, still under reduced motion. */
function StageArt({ id }: { id: string }) {
  const fade = `${id}-fade`;
  const mask = `${id}-mask`;
  const dots = `${id}-dots`;
  const glow = `${id}-glow`;
  return (
    <svg
      aria-hidden="true"
      data-bleed=""
      focusable="false"
      className="acube-stage-art"
      viewBox="0 0 900 520"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
    >
      <defs>
        <radialGradient id={fade} cx="50%" cy="42%" r="55%">
          <stop offset="0" stopColor="white" />
          <stop offset=".6" stopColor="gray" />
          <stop offset="1" stopColor="black" />
        </radialGradient>
        <mask id={mask}>
          <rect width="900" height="520" fill={`url(#${fade})`} />
        </mask>
        <pattern id={dots} width="18" height="18" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.1" style={{ fill: "var(--ac-art-dot)" }} />
        </pattern>
        <radialGradient id={glow} cx="50%" cy="50%" r="50%">
          <stop offset="0" style={{ stopColor: "var(--sp-glow)", stopOpacity: 0.55 }} />
          <stop offset="1" style={{ stopColor: "var(--sp-glow)", stopOpacity: 0 }} />
        </radialGradient>
      </defs>
      <rect width="900" height="520" fill={`url(#${dots})`} mask={`url(#${mask})`} />
      <circle cx="450" cy="200" r="230" fill={`url(#${glow})`} />
      <g mask={`url(#${mask})`} style={{ stroke: "var(--ac-art-line)" }} strokeWidth="1">
        <circle cx="450" cy="200" r="92" />
        <circle className="spin" cx="450" cy="200" r="140" strokeDasharray="2 7" />
        <circle cx="450" cy="200" r="196" />
        <circle className="spin rev" cx="450" cy="200" r="262" strokeDasharray="1 10" />
        <circle className="spin slow" cx="450" cy="200" r="340" strokeDasharray="60 18 6 18" />
        <path d="M330 520 450 300 570 520" />
        <path d="M370 520 450 372 530 520" />
        <path d="M60 70h90M60 70v34M840 450h-90M840 450v-34" />
      </g>
      <g className="float">
        <circle cx="250" cy="120" r="3.5" style={{ fill: "var(--ac-primary)" }} opacity=".45" />
        <circle cx="250" cy="120" r="9" style={{ stroke: "var(--ac-primary)" }} opacity=".2" />
      </g>
      <g className="float2">
        <circle cx="680" cy="150" r="3" style={{ fill: "var(--ac-c3)" }} opacity=".55" />
        <circle cx="640" cy="330" r="2.6" style={{ fill: "var(--ac-c4)" }} opacity=".6" />
        <circle cx="210" cy="340" r="2.4" style={{ fill: "var(--ac-c2)" }} opacity=".5" />
      </g>
      <g className="float">
        <rect x="700" y="70" width="22" height="22" rx="6" style={{ stroke: "var(--ac-art-line)" }} transform="rotate(12 711 81)" />
      </g>
      <g className="float2">
        <rect x="170" y="230" width="16" height="16" rx="4" style={{ stroke: "var(--ac-art-line)" }} transform="rotate(-10 178 238)" />
      </g>
    </svg>
  );
}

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
  const artId = `sp${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  // UX-A-046 (SystemPages.dc.html L981, L998): the stage is 540px tall on desktop, on the glow over
  // a surface-to-card wash, with the line art behind; the icon tile wears a 10px ring in the tone.
  return (
    <section
      role={role}
      aria-labelledby={`system-${code}`}
      className="relative isolate grid min-h-[540px] place-items-center overflow-hidden rounded-[14px] border border-ac-border bg-ac-card px-6 py-14 text-center shadow-ac max-md:min-h-[360px] max-md:px-4 max-md:py-10"
      style={
        {
          "--sp-glow": t.glow,
          backgroundImage: `radial-gradient(560px 340px at 50% 36%, ${t.glow}, transparent 72%), linear-gradient(180deg, color-mix(in srgb, var(--ac-bg) 60%, var(--ac-card)), var(--ac-card))`,
        } as CSSProperties
      }
    >
      <StageArt id={artId} />
      <div className="relative flex max-w-[560px] flex-col items-center gap-3">
        <div className="relative mb-1.5 grid size-[92px] place-items-center rounded-[26px] border border-ac-border bg-ac-card shadow-[0_0_0_10px_color-mix(in_srgb,var(--sp-glow)_70%,transparent),0_22px_40px_-20px_rgba(16,36,62,.5)]">
          <Icon aria-hidden="true" className={cn("size-9", t.ink)} strokeWidth={1.6} />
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
        <Heading
          id={`system-${code}`}
          tabIndex={focusable ? -1 : undefined}
          className="text-[24px] leading-[30px] font-[650] tracking-[-.015em] text-balance text-ac-fg outline-none max-md:text-[20px] max-md:leading-7"
        >
          {title}
        </Heading>
        <div className="grid gap-3 text-[14px] text-ac-fg-2">{children}</div>
        {/* The export's 32px buttons with 8px corners. */}
        <div className="mt-2 flex flex-wrap justify-center gap-2.5 [&_:is(a,button)]:h-8 [&_:is(a,button)]:rounded-md">{actions}</div>
        {foot && <p className="mt-1 text-[12.5px] break-all text-ac-muted">{foot}</p>}
      </div>
    </section>
  );
}
