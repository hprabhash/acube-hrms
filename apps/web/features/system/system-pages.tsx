"use client";
// The 404 and 500 states of SystemPages.dc.html (ADM-003, IMP-085). The design's
// "Report a broken link" and "Contact support" open the help desk, which is not built
// yet, so they are left out rather than linked to nothing. "Our team has been alerted
// automatically" and "Your data is safe" are left out too: nothing alerts anyone yet, and a write
// can fail part-way.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search, Server } from "lucide-react";
import { buttonClass, primaryClass } from "@/components/app/kit";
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
        <Link href="/" className={primaryClass}>
          Go to your dashboard
        </Link>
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
export function ServerErrorState({ error, retry }: { error: unknown; retry: () => void }) {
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
          <Link href="/" className={buttonClass}>
            Go to your dashboard
          </Link>
        </>
      }
    >
      <p>Try again in a moment. If it keeps happening, tell your administrator and give them this error ID.</p>
      {digest && (
        <p className="mx-auto inline-flex h-[34px] items-center gap-2.5 rounded-[9px] border border-ac-border bg-ac-surface-2 px-3 text-[12.5px]">
          <span className="text-ac-muted">Error ID</span>
          <code className="font-mono text-ac-fg">{digest}</code>
        </p>
      )}
    </SystemState>
  );
}
