// The page art of the 2026-12-12 design export (Main.dc.html L1020, `.ac-art`; UX-A-005): a glow,
// a dot grid and the A-mark lines in the top-right corner of every in-app page, under the top bar
// and behind the page (globals.css `.acube-art`). Decorative: aria-hidden, marked data-bleed for
// the layout checks (e2e/layout.ts), and still when the person prefers reduced motion.
import { useId } from "react";

export function PageArt() {
  const id = `ac-art${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const glow = `${id}-glow`;
  const fade = `${id}-fade`;
  const mask = `${id}-mask`;
  const dots = `${id}-dots`;
  return (
    <div aria-hidden="true" data-bleed="" className="relative h-0 shrink-0">
      <div className="acube-art">
        <svg width="100%" height="100%" viewBox="0 0 640 320" preserveAspectRatio="xMaxYMin slice" fill="none" focusable="false">
          <defs>
            <radialGradient id={glow} cx="78%" cy="8%" r="70%">
              <stop offset="0" style={{ stopColor: "var(--ac-art-glow)", stopOpacity: 0.95 }} />
              <stop offset="1" style={{ stopColor: "var(--ac-art-glow)", stopOpacity: 0 }} />
            </radialGradient>
            <radialGradient id={fade} cx="80%" cy="20%" r="75%">
              <stop offset="0" stopColor="white" />
              <stop offset="1" stopColor="black" />
            </radialGradient>
            <mask id={mask}>
              <rect width="640" height="320" fill={`url(#${fade})`} />
            </mask>
            <pattern id={dots} width="16" height="16" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1.1" style={{ fill: "var(--ac-art-dot)" }} />
            </pattern>
          </defs>
          <rect width="640" height="320" fill={`url(#${glow})`} />
          <rect width="640" height="320" fill={`url(#${dots})`} mask={`url(#${mask})`} />
          <g mask={`url(#${mask})`} style={{ stroke: "var(--ac-art-line)" }} strokeWidth="1">
            <circle cx="520" cy="96" r="70" />
            <circle cx="520" cy="96" r="128" strokeDasharray="2 6" />
            <circle cx="520" cy="96" r="196" />
            <circle cx="520" cy="96" r="268" strokeDasharray="1 9" />
            <path d="M430 300 520 74 610 300" />
            <path d="M456 300 520 140 584 300" />
            <path d="M482 300 520 206 558 300" />
            <path d="M300 60h140M300 60v40M560 250h80M250 220c60-30 110-40 170-30" />
          </g>
          <g className="float">
            <circle cx="392" cy="78" r="3.5" style={{ fill: "var(--ac-primary)" }} opacity=".55" />
            <circle cx="392" cy="78" r="9" style={{ stroke: "var(--ac-primary)" }} opacity=".25" />
          </g>
          <g className="float2">
            <circle cx="616" cy="186" r="3" style={{ fill: "var(--ac-c3)" }} opacity=".6" />
            <circle cx="458" cy="214" r="2.5" style={{ fill: "var(--ac-c4)" }} opacity=".7" />
          </g>
          {/* The drift on a group, so the CSS transform does not replace the square's 12° turn. */}
          <g className="float">
            <rect x="574" y="22" width="22" height="22" rx="6" style={{ stroke: "var(--ac-art-line)" }} transform="rotate(12 585 33)" />
          </g>
        </svg>
      </div>
    </div>
  );
}
