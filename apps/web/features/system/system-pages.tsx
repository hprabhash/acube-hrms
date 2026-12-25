"use client";
// The 404, 500, 503, 401 and offline states of SystemPages.dc.html (ADM-003, IMP-085,
// IMP-127). The design's
// "Report a broken link" and "Contact support" open the help desk (HELP-001) inside the app; outside
// it the visitor may not be signed in, so they are left out there (UX-A-043, UX-A-044). "Our team has been alerted
// automatically" and "Your data is safe" are left out too: nothing alerts anyone yet, and a write
// can fail part-way.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Clock, Copy, Search, Server, Settings, WifiOff } from "lucide-react";
import { Busy, IconTip, buttonClass, primaryClass } from "@/components/app/kit";
import { SystemState } from "@/components/app/system-state";

export function NotFoundState({ withSearch = false }: { withSearch?: boolean }) {
  const pathname = usePathname();
  return (
    <SystemState
      tone="info"
      code="404"
      icon={Search}
      kicker="Page not found"
      title="We couldn't find that page"
      actions={
        <>
          <Link href="/" className={primaryClass}>
            Go to your dashboard
          </Link>
          {withSearch && (
            <Link href="/helpdesk" className={buttonClass}>
              Report a broken link
            </Link>
          )}
        </>
      }
      foot={pathname ? `Requested ${pathname}` : undefined}
    >
      <p>
        The link may be old, or the page was moved.
        {withSearch && " Use search (Ctrl K) to find what you were looking for."}
      </p>
    </SystemState>
  );
}

/** Shows only the digest: a raw message can carry server details (Next.js hides them in production too). */
export function ServerErrorState({ error, retry, inShell = false }: { error: unknown; retry: () => void; inShell?: boolean }) {
  const digest =
    error instanceof Error && typeof (error as Error & { digest?: unknown }).digest === "string"
      ? (error as Error & { digest: string }).digest
      : null;
  return (
    <SystemState
      tone="err"
      code="500"
      icon={Server}
      kicker="Something went wrong"
      title="That didn't work on our side"
      actions={
        <>
          <button type="button" className={primaryClass} onClick={retry}>
            Try again
          </button>
          {inShell ? (
            <Link href="/helpdesk" className={buttonClass}>
              Contact support
            </Link>
          ) : (
            <Link href="/" className={buttonClass}>
              Go to your dashboard
            </Link>
          )}
        </>
      }
    >
      <p>Try again in a moment. If it keeps happening, tell your administrator and give them this error ID.</p>
      {digest && (
        <p className="mx-auto inline-flex h-[34px] items-center gap-2.5 rounded-[9px] border border-ac-border bg-ac-surface-2 px-3 text-[12.5px]">
          <span className="text-ac-muted">Error ID</span>
          <code className="font-mono text-ac-fg">{digest}</code>
          {inShell && <CopyErrorId id={digest} />}
        </p>
      )}
    </SystemState>
  );
}

/** The design's 26px copy button beside the error ID (SystemPages.dc.html L1327), with a polite
 * confirmation in place of the design's toast. */
function CopyErrorId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <IconTip tip="Copy error ID">
        <button
          type="button"
          aria-label="Copy error ID"
          onClick={() => {
            void navigator.clipboard?.writeText(id).then(() => setCopied(true), () => setCopied(false));
          }}
          className="-mr-1.5 inline-grid size-[26px] place-items-center rounded-xs text-ac-muted transition-colors duration-(--duration-fast) hover:bg-ac-hover hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:outline-none"
        >
          <Copy aria-hidden="true" className="size-3.5" strokeWidth={1.8} />
        </button>
      </IconTip>
      <span role="status" className="sr-only">
        {copied ? "Error ID copied" : ""}
      </span>
    </>
  );
}

/** The design's pill with a pulse (.sp-pill, .sp-pulse); the pulse stops for reduced motion. */
function Pill({ children }: { children: string }) {
  return (
    <p className="mx-auto inline-flex items-center gap-2.5 rounded-full bg-ac-surface-2 px-3.5 py-2 text-[13px] font-medium text-ac-fg">
      <span aria-hidden="true" className="size-2 rounded-full bg-ac-info motion-safe:animate-pulse" />
      {children}
    </p>
  );
}

/**
 * The 503 of SystemPages.dc.html ("maint"), for the API's `unavailable` answer (IMP-127). The
 * API never says why it is down, and there is no maintenance schedule or status page, so the
 * design's upgrade words, ETA, steps and "View status page" are left out. In the shell
 * (`onRetry`) the page stays mounted behind the stage; outside it, "Try again" reloads the
 * dashboard.
 */
export function UnavailableState({ onRetry, checking = false }: { onRetry?: () => void; checking?: boolean }) {
  return (
    <SystemState
      tone="info"
      code="503"
      icon={Settings}
      kicker="Service unavailable"
      title="ACUBE is unavailable right now"
      focusable={!!onRetry}
      actions={
        onRetry ? (
          <button type="button" className={primaryClass} onClick={onRetry} disabled={checking}>
            <Busy busy={checking} label="Checking…">
              Try again
            </Busy>
          </button>
        ) : (
          // A full page load on purpose: the service was down, so the server renders the dashboard afresh.
          // eslint-disable-next-line @next/next/no-html-link-for-pages
          <a href="/" className={primaryClass}>
            Try again
          </a>
        )
      }
    >
      {onRetry ? (
        <>
          <p>We can&apos;t reach the service at the moment. Your page is kept as it was, so nothing you typed is lost.</p>
          <Pill>Checking again automatically</Pill>
        </>
      ) : (
        <p>We can&apos;t reach the service at the moment. Try again in a few minutes.</p>
      )}
    </SystemState>
  );
}

/**
 * The 401 of SystemPages.dc.html, after a signed-in screen's call is refused (IMP-127). There
 * is no return-to after sign-in (IMP-054), the idle timeout is a company setting and no drafts
 * are kept, so the design's "12 hours", "come straight back here" and drafts foot are left out.
 */
export function SignedOutState() {
  return (
    <SystemState
      tone="info"
      code="401"
      icon={Clock}
      kicker="Session expired"
      title="You've been signed out"
      focusable
      actions={
        // A full page load on purpose: the session is gone, so no client state of it may survive.
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a href="/sign-in" className={primaryClass}>
          Sign in again
        </a>
      }
    >
      <p>For your security, sessions end after a period of inactivity or when they&apos;re signed out elsewhere. Sign in again to carry on.</p>
    </SystemState>
  );
}

/**
 * The "offline" state of SystemPages.dc.html as a banner above the page (IMP-127): the page
 * stays usable and keeps what was typed. There is no offline store or sync queue, so nothing
 * claims to be saved on the device or synced, and "3 changes waiting" and "Last synced" are left out.
 */
export function OfflineBanner({ onRetry, checking = false }: { onRetry: () => void; checking?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-ac-border bg-ac-card px-4 py-3 shadow-[0_1px_2px_rgba(16,36,62,.05)] max-md:items-start">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-[10px] border border-ac-border bg-ac-surface-2 text-ac-fg-2">
        <WifiOff className="size-5" strokeWidth={1.75} />
      </span>
      <div className="grid min-w-0 flex-1 basis-[240px] gap-0.5">
        <p className="text-[11px] font-bold tracking-[.14em] text-ac-fg-2 uppercase">No connection</p>
        <p className="text-[14px] font-semibold text-ac-fg">You&apos;re offline</p>
        <p className="text-[13px] text-ac-fg-2">
          Check your connection. What you&apos;ve typed stays on this page, so you can save it once you&apos;re back online.
        </p>
      </div>
      <button type="button" className={buttonClass} onClick={onRetry} disabled={checking}>
        <Busy busy={checking} label="Checking…">
          Try again
        </Busy>
      </button>
    </div>
  );
}