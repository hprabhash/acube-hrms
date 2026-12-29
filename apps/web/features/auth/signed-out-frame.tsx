"use client";
// The signed-out frame of the owner's 2026-12-12 design export (Login, ResetPassword and
// Activate in docs/reference/design-2026-12-12-project; styles in app/(auth)/signed-out.css):
// a drifting page background with line art, the header, the photo panel, the glass stack
// holding the form and the footer. What changes with the route is the header's outlined
// link, the photo panel's words and, on sign-in only, the join card.
//
// Not ported, by decision (IMP-074): the holiday cards, the Holidays link and dialog, and the
// branch chip, because nothing before sign-in may depend on a company (X-25); the
// "Single sign-on" tab, because no single sign-on is offered (X-12, AUTH-015); and the fixed
// "12 hours" session note, because each company sets its own timeout. Since Z-92f (D-48) the
// footer's Legal links open company-neutral pages that send people to sign in to read their
// company's own Privacy and Acceptable use texts.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore, type ReactNode } from "react";
import { useTheme } from "next-themes";
import { IconTip } from "@/components/app/kit";
import {
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Clock,
  ClipboardList,
  IndianRupee,
  Lock,
  LogIn,
  Moon,
  ShieldCheck,
  Sun,
  UserPlus,
} from "lucide-react";

/** The support address of the design (vendor-level, the same for every company). */
export const SUPPORT_EMAIL = "it.support@acubetechnologies.in";

type Route = "sign-in" | "recovery" | "joining";

function routeOf(path: string | null): Route {
  if (path?.startsWith("/forgot-password") || path?.startsWith("/reset-password")) return "recovery";
  if (path?.startsWith("/invitation") || path?.startsWith("/activate")) return "joining";
  return "sign-in";
}

const ic = { size: 14, strokeWidth: 1.75, "aria-hidden": true } as const;

const ART: Record<
  Route,
  { label: string; chips: [ReactNode, ReactNode | null]; eyebrow: string; title: string; lede?: string; tags: { icon: ReactNode; text: string }[] }
> = {
  "sign-in": {
    label: "About the employee portal",
    chips: [
      <>
        <ShieldCheck {...ic} />
        ISO 27001:2022 certified
      </>,
      null,
    ],
    eyebrow: "ACUBE Employee Portal",
    title: "Your time, pay and work, in one place.",
    tags: [
      { icon: <Clock {...ic} />, text: "Attendance" },
      { icon: <ClipboardList {...ic} />, text: "Timesheets" },
      { icon: <IndianRupee {...ic} />, text: "Payslips & Form 16" },
    ],
  },
  recovery: {
    label: "About account recovery",
    chips: [
      <>
        <ShieldCheck {...ic} />
        Secure account recovery
      </>,
      <>
        <Clock {...ic} />
        Links expire in 1 hour
      </>,
    ],
    eyebrow: "Account recovery",
    title: "Locked out? We'll get you back in.",
    lede: "We'll email a one-time reset link to your work address. It works once and expires after an hour.",
    tags: [
      { icon: <CircleCheck {...ic} />, text: "One-time link" },
      { icon: <CircleCheck {...ic} />, text: "No password sent by email" },
      { icon: <CircleCheck {...ic} />, text: "Logged for security" },
    ],
  },
  joining: {
    label: "About joining",
    chips: [
      <>
        <ShieldCheck {...ic} />
        ISO 27001:2022 certified
      </>,
      null,
    ],
    eyebrow: "Welcome aboard",
    title: "Let's get you ready for day one.",
    lede: "Open the invitation your HR team emailed you, choose a password and sign in.",
    tags: [
      { icon: <CircleCheck {...ic} />, text: "Invitation link" },
      { icon: <CircleCheck {...ic} />, text: "Your own password" },
      { icon: <CircleCheck {...ic} />, text: "Sign in" },
    ],
  },
};

export function SignedOutFrame({ children }: { children: ReactNode }) {
  const route = routeOf(usePathname());
  return (
    <div className="ac-so">
      <div className="v2-page">
        <BackgroundArt />
        <div className="v2 wide">
          <Header route={route} />
          <main className="v2-main">
            {/* The stack comes first in reading order, so the form's h1 is the first heading; CSS shows the photo panel first (CL-SO-1 #2). */}
            <div className="v2-stack">
              <section className="v2-form" aria-label={route === "sign-in" ? "Sign in" : route === "recovery" ? "Account recovery" : "Activate your account"}>
                <SignArt />
                <div className="v2-form-in">
                  <div className="v2-box">{children}</div>
                </div>
              </section>
              {route === "sign-in" && <JoinCard />}
              <p className="v2-note">
                {route === "recovery" ? (
                  <>
                    <CircleHelp size={13} strokeWidth={1.75} aria-hidden="true" />
                    Still stuck? IT support ·{" "}
                    <a href={`mailto:${SUPPORT_EMAIL}`} className="v2-txt">
                      {SUPPORT_EMAIL}
                    </a>
                  </>
                ) : (
                  <>
                    <Lock size={13} strokeWidth={1.75} aria-hidden="true" />
                    Encrypted sign-in · we never email your password
                  </>
                )}
              </p>
            </div>
            <ArtPanel route={route} />
          </main>
          <footer className="v2-foot">
            <span>© ACubetech Solutions Pvt Ltd 2026. All rights reserved.</span>
            <nav aria-label="Legal">
              <Link href="/legal/privacy">Privacy</Link>
              <Link href="/legal/acceptable-use">Acceptable use</Link>
              <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
            </nav>
          </footer>
        </div>
      </div>
    </div>
  );
}

function Header({ route }: { route: Route }) {
  const out =
    route === "sign-in"
      ? { href: "/activate", text: "New joiner? Activate", icon: <UserPlus size={15} strokeWidth={1.75} aria-hidden="true" /> }
      : route === "recovery"
        ? { href: "/sign-in", text: "Back to sign in", icon: <LogIn size={15} strokeWidth={1.75} aria-hidden="true" /> }
        : { href: "/sign-in", text: "Already activated? Sign in", icon: <LogIn size={15} strokeWidth={1.75} aria-hidden="true" /> };
  return (
    <header className="v2-head">
      <Link href="/sign-in" aria-label="ACUBE home" className="flex rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
        {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG brand mark, which next/image does not optimise */}
        <img src="/brand/logo-light.svg" alt="" width={119} height={36} className="block h-9 w-auto dark:hidden" />
        {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG brand mark, which next/image does not optimise */}
        <img src="/brand/logo-dark.svg" alt="" width={119} height={36} className="hidden h-9 w-auto dark:block" />
      </Link>
      <nav aria-label="Utilities">
        <a className="v2-link" href={`mailto:${SUPPORT_EMAIL}`} aria-label="Help">
          <CircleHelp size={15} strokeWidth={1.75} aria-hidden="true" />
          <span>Help</span>
        </a>
        <Link className="v2-link out" href={out.href} aria-label={out.text}>
          {out.icon}
          <span>{out.text}</span>
        </Link>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-ac-border" />
        <ThemeSwitch />
      </nav>
    </header>
  );
}

// "In the browser" never changes once true, so there is nothing to subscribe to.
const noChange = () => () => {};

/** The design's sliding theme switch. Before hydration the theme is unknown, so neither button claims to be pressed. */
function ThemeSwitch() {
  const { resolvedTheme, setTheme } = useTheme();
  // False on the server and while hydrating, then true.
  const ready = useSyncExternalStore(noChange, () => true, () => false);
  const dark = ready && resolvedTheme === "dark";
  return (
    <div className="v2-theme" role="group" aria-label="Theme" data-pos={dark ? "1" : "0"}>
      <IconTip tip="Light theme">
        <button type="button" aria-pressed={ready && !dark} aria-label="Light theme" onClick={() => setTheme("light")}>
          <Sun size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </IconTip>
      <IconTip tip="Dark theme">
        <button type="button" aria-pressed={dark} aria-label="Dark theme" onClick={() => setTheme("dark")}>
          <Moon size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </IconTip>
    </div>
  );
}

function ArtPanel({ route }: { route: Route }) {
  const a = ART[route];
  return (
    <section className="v2-art" aria-label={a.label}>
      <div className="img" aria-hidden="true" />
      <div className="v2-art-in v2-in-anim">
        <div className="flex items-start justify-between gap-3">
          <span className="v2-chip v2-glass">{a.chips[0]}</span>
          {a.chips[1] && <span className="v2-chip v2-glass v2-hide-sm">{a.chips[1]}</span>}
        </div>
        <div>
          <p className="v2-hide-sm m-0 text-[12px] leading-[17px] font-semibold tracking-[.14em] text-[rgba(242,245,250,.65)] uppercase">{a.eyebrow}</p>
          <h2 className="mt-1 mb-0 text-[28px] leading-[34px] font-bold tracking-[-.02em] text-balance">{a.title}</h2>
          {a.lede && <p className="v2-hide-sm mt-2 mb-0 max-w-[580px] text-[14.5px] leading-[22px] text-[rgba(242,245,250,.8)]">{a.lede}</p>}
          <ul className="v2-hide-sm m-0 mt-3 flex list-none flex-wrap gap-2 p-0">
            {a.tags.map((t) => (
              <li key={t.text} className="v2-chip v2-glass">
                {t.icon}
                {t.text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function JoinCard() {
  const steps = ["Invitation email", "Password", "Sign in"];
  return (
    <section className="v2-joincard" aria-label="New joiners">
      <span className="jc-ic" aria-hidden="true">
        <UserPlus size={18} strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h2 className="m-0 text-[15px] leading-5 font-[650]">New joiner?</h2>
          <span className="jc-tag">{steps.length} steps</span>
        </div>
        <p className="mt-0.5 mb-0 text-[12.5px] text-ac-muted">Get set up before day one.</p>
      </div>
      <Link className="jc-go" href="/activate">
        Activate
        <ChevronRight size={15} strokeWidth={1.75} aria-hidden="true" />
      </Link>
      <ol className="jc-steps" aria-label={`${steps.length} steps: ${steps.join(", ").toLowerCase()}`}>
        {steps.map((s, i) => (
          <li key={s} className="contents">
            <span>{s}</span>
            {i < steps.length - 1 && <i aria-hidden="true">›</i>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function BackgroundArt() {
  return (
    <div className="v2-bgart" aria-hidden="true" data-bleed="">
      <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
        <defs>
          <pattern id="so-bgDots" width="18" height="18" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.1" style={{ fill: "var(--ac-art-dot)" }} />
          </pattern>
          <radialGradient id="so-bgDM1" cx="96%" cy="4%" r="40%">
            <stop offset="0" stopColor="#fff" />
            <stop offset="1" stopColor="#000" />
          </radialGradient>
          <radialGradient id="so-bgDM2" cx="4%" cy="98%" r="36%">
            <stop offset="0" stopColor="#fff" />
            <stop offset="1" stopColor="#000" />
          </radialGradient>
          <mask id="so-bgDotMask">
            <rect width="1440" height="900" fill="url(#so-bgDM1)" />
          </mask>
          <mask id="so-bgDotMask2">
            <rect width="1440" height="900" fill="url(#so-bgDM2)" />
          </mask>
          <radialGradient id="so-bgOrbW" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#F5C98E" stopOpacity=".45" />
            <stop offset="1" stopColor="#F5C98E" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="so-bgOrbB" cx="50%" cy="50%" r="50%">
            <stop offset="0" stopColor="#8CAFEF" stopOpacity=".42" />
            <stop offset="1" stopColor="#8CAFEF" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle className="orb" cx="300" cy="760" r="170" fill="url(#so-bgOrbW)" />
        <circle className="orb2" cx="1180" cy="120" r="190" fill="url(#so-bgOrbB)" />
        <rect width="1440" height="900" fill="url(#so-bgDots)" mask="url(#so-bgDotMask)" />
        <rect width="1440" height="900" fill="url(#so-bgDots)" mask="url(#so-bgDotMask2)" />
        <Rings cx={1390} cy={40} />
        <Rings cx={50} cy={880} />
        <g className="lg br">
          <path d="M1290 190h90M1290 190v34" />
          <path d="M20 520h90M20 520v34" />
          <path d="M1330 860h90M1420 860v-30" />
        </g>
        <g className="fl">
          <circle cx="1250" cy="250" r="3.5" className="p" />
          <circle cx="1250" cy="250" r="9" className="pr" />
        </g>
        <g className="fl2">
          <circle cx="1330" cy="420" r="3" className="c3" />
          <circle cx="120" cy="420" r="2.6" className="c4" />
        </g>
        <g className="fl3">
          <circle cx="210" cy="760" r="3.2" className="p" />
          <circle cx="210" cy="760" r="8" className="pr" />
        </g>
        <rect className="sq" x="1236" y="70" width="22" height="22" rx="6" />
        <rect className="sq s2" x="118" y="620" width="18" height="18" rx="5" />
      </svg>
    </div>
  );
}

/** Concentric rings and the logo's three chevrons drawn at one corner (design bgart). */
function Rings({ cx, cy }: { cx: number; cy: number }) {
  const o = { transformOrigin: `${cx}px ${cy}px` };
  // The chevrons point up from below the centre at the top corner, and up to the centre at the bottom one.
  const base = cy < 450 ? cy + 260 : cy;
  const apex = (d: number) => (cy < 450 ? cy + d : cy - 260 + d);
  return (
    <g className="lg">
      <circle cx={cx} cy={cy} r="96" />
      <circle className="spin" cx={cx} cy={cy} r="156" strokeDasharray="2 7" style={o} />
      <circle cx={cx} cy={cy} r="228" />
      <circle className="spin rev" cx={cx} cy={cy} r="310" strokeDasharray="1 10" style={o} />
      <circle className="spin slow" cx={cx} cy={cy} r="400" strokeDasharray="60 18 6 18" style={o} />
      <circle className="ping" cx={cx} cy={cy} r="96" style={o} />
      <path className="draw d0" d={`M${cx - 161} ${base} L${cx} ${apex(0)} L${cx + 161} ${base}`} />
      <path className="draw d1" d={`M${cx - 113} ${base} L${cx} ${apex(78)} L${cx + 113} ${base}`} />
      <path className="draw d2" d={`M${cx - 64} ${base} L${cx} ${apex(156)} L${cx + 64} ${base}`} />
    </g>
  );
}

/** Dots, rings and chevrons fading down from the top of the form panel (design v2-signart). */
function SignArt() {
  return (
    <div className="v2-signart" aria-hidden="true" data-bleed="">
      <svg width="100%" height="100%" viewBox="0 0 420 280" preserveAspectRatio="xMidYMin slice" fill="none">
        <defs>
          <radialGradient id="so-sgFade" cx="50%" cy="0%" r="80%">
            <stop offset="0" stopColor="#fff" />
            <stop offset=".55" stopColor="#888" />
            <stop offset="1" stopColor="#000" />
          </radialGradient>
          <mask id="so-sgMask">
            <rect width="420" height="280" fill="url(#so-sgFade)" />
          </mask>
          <pattern id="so-sgDots" width="16" height="16" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.1" style={{ fill: "var(--ac-art-dot)" }} />
          </pattern>
        </defs>
        <rect width="420" height="280" fill="url(#so-sgDots)" mask="url(#so-sgMask)" />
        <g mask="url(#so-sgMask)" style={{ stroke: "var(--ac-art-line)" }} strokeWidth="1">
          <circle cx="210" cy="-10" r="70" />
          <circle cx="210" cy="-10" r="124" strokeDasharray="2 6" />
          <circle cx="210" cy="-10" r="184" />
          <circle cx="210" cy="-10" r="250" strokeDasharray="1 9" />
          <path d="M150 150 210 10 270 150" />
          <path d="M168 150 210 52 252 150" />
          <path d="M186 150 210 94 234 150" />
          <path d="M20 30h70M20 30v26M330 236h70M400 236v-26" />
        </g>
        <g className="float">
          <circle cx="118" cy="44" r="3.5" style={{ fill: "var(--ac-primary)" }} opacity=".5" />
          <circle cx="118" cy="44" r="9" style={{ stroke: "var(--ac-primary)" }} opacity=".22" />
        </g>
        <g className="float2">
          <circle cx="344" cy="92" r="3" style={{ fill: "var(--ac-c3)" }} opacity=".55" />
          <circle cx="300" cy="150" r="2.5" style={{ fill: "var(--ac-c4)" }} opacity=".6" />
        </g>
        <rect className="float" x="352" y="26" width="20" height="20" rx="5" style={{ stroke: "var(--ac-art-line)" }} transform="rotate(12 362 36)" />
      </svg>
    </div>
  );
}
