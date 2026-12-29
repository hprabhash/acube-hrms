// The kit's class names (R4): plain strings in a plain module, so server pages and client code read
// the same values. components/app/kit.tsx re-exports them; a server component that builds a class
// from them (cn(buttonClass, ...)) imports them from here, because the kit is a client module and
// its exports reach the server only as references (UX-D-037).
// Cards carry the design's resting shadow (Main.dc.html --shadow; R4, UX-B-007, UX-C-049).
export const cardClass = "rounded-[10px] border border-ac-border bg-ac-card shadow-(--ac-shadow)";
// Buttons (R4; UX-B-006, UX-C-048): 32px, the design's 4px radius (DesignSystem/Main .btn; the
// candidate's 32px default size agrees), colour and lift transitions on the motion scale, a press
// scale, and a 44px hit area on touch screens below 900px (candidate accessibility.md, ac-hit).
export const buttonClass =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-xs border border-ac-border-strong bg-ac-card px-3 text-[13px] font-medium whitespace-nowrap text-ac-fg outline-none ac-hit transition-[background-color,border-color,color,box-shadow,translate,scale] duration-(--duration-fast) active:scale-[.97] ac-lift motion-safe:hover:-translate-y-px hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:pointer-events-none disabled:opacity-60";
// Hover for primary buttons (KL-107): the dark hover token gives white text under 4.5:1, so in dark
// mode the button keeps its resting colour and lifts with a shadow instead.
export const primaryHover = "hover:bg-ac-primary-hover dark:hover:bg-ac-primary dark:hover:shadow-md";

export const primaryClass =
  `inline-flex h-8 items-center justify-center gap-1.5 rounded-xs bg-ac-primary px-3.5 text-[13px] font-semibold whitespace-nowrap text-ac-primary-fg [--busy-c:var(--ac-primary-fg)] outline-none ac-hit transition-[background-color,border-color,color,box-shadow,translate,scale] duration-(--duration-fast) active:scale-[.97] ac-lift motion-safe:hover:-translate-y-px motion-safe:hover:shadow-[0_8px_18px_-8px_rgba(55,102,162,.6)] ${primaryHover} focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:pointer-events-none disabled:opacity-60`;
export const dangerClass =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-xs border border-ac-error/40 bg-ac-error-soft px-3 text-[13px] font-semibold whitespace-nowrap text-ac-error [--busy-c:var(--ac-error)] outline-none ac-hit transition-[background-color,border-color,color,box-shadow,translate,scale] duration-(--duration-fast) active:scale-[.97] ac-lift motion-safe:hover:-translate-y-px hover:bg-ac-error-soft/80 focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 disabled:pointer-events-none disabled:opacity-60";
export const inputClass =
  "h-10 w-full rounded-lg border border-ac-input bg-ac-card px-3 text-[14px] text-ac-fg outline-none focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/30 aria-invalid:border-ac-error disabled:opacity-60";
