"use client";
// The platform zone's own shell (16-06-c1; IMP-130): a platform-only navigation of exactly three
// items (Overview, Companies, Audit log), the signed-in admin, and the session's security: limits,
// recovery codes and sign-out. No company switcher, support view or tenant navigation (X-23).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Building2, LayoutDashboard, LogOut, ScrollText, ServerCog, ShieldCheck } from "lucide-react";
import { buttonClass, Busy, dangerClass } from "@/components/app/kit";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { platformSignOut, regenerateCodes } from "./platform-client";
import { PLATFORM_NAV } from "./platform-logic";
import { dateTime, PlatformApiProvider, usePlatformApi } from "./platform-parts";
import type { PlatformSession } from "./read-platform-session";

const ICONS = { "/platform": LayoutDashboard, "/platform/companies": Building2, "/platform/audit": ScrollText } as const;

function isCurrent(path: string, href: string) {
  return href === "/platform" ? path === "/platform" : path === href || path.startsWith(`${href}/`);
}

export function PlatformShell({ session, children }: { session: PlatformSession; children: ReactNode }) {
  return (
    <PlatformApiProvider csrfToken={session.csrfToken}>
      <Frame session={session}>{children}</Frame>
    </PlatformApiProvider>
  );
}

function Frame({ session, children }: { session: PlatformSession; children: ReactNode }) {
  const path = usePathname() ?? "/platform";
  const [account, setAccount] = useState(false);
  return (
    <div className="grid min-h-svh grid-cols-[232px_1fr] gap-2 bg-ac-canvas p-2 max-md:grid-cols-1 max-md:p-0">
      <a href="#platform-main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-ac-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="flex flex-col gap-4 rounded-2xl border border-ac-border bg-ac-card p-3 max-md:rounded-none max-md:border-x-0 max-md:border-t-0">
        <div className="flex items-center gap-2.5 px-1">
          <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-ac-primary text-ac-primary-fg">
            <ServerCog className="size-4" />
          </span>
          <span className="grid leading-tight">
            <span className="text-[14px] font-bold text-ac-fg">ACUBE HRMS</span>
            <span className="text-[12px] text-ac-muted">Platform administration</span>
          </span>
        </div>
        <nav aria-label="Platform" className="max-md:overflow-x-auto">
          <ul className="grid gap-0.5 max-md:flex max-md:gap-1">
            {PLATFORM_NAV.map((n) => {
              const Icon = ICONS[n.href];
              const current = isCurrent(path, n.href);
              return (
                <li key={n.href}>
                  <Link
                    href={n.href}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13px] whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                      current ? "bg-ac-primary-soft font-semibold text-ac-primary-soft-fg" : "text-ac-fg-2 hover:bg-ac-hover hover:text-ac-fg",
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4" />
                    {n.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <button
          type="button"
          onClick={() => setAccount(true)}
          className="mt-auto flex items-center gap-2.5 rounded-lg p-2 text-left outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 max-md:mt-0"
        >
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-ac-primary-soft text-[12px] font-semibold text-ac-primary-soft-fg">
            {session.admin.displayName
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase())
              .join("")}
          </span>
          <span className="grid min-w-0 leading-tight">
            <span className="truncate text-[13px] font-semibold text-ac-fg">{session.admin.displayName}</span>
            <span className="text-[12px] text-ac-muted">
              Platform admin<span className="sr-only">: session and sign-out</span>
            </span>
          </span>
        </button>
      </header>
      <div id="platform-main" className="min-w-0 rounded-2xl border border-ac-border bg-ac-panel max-md:rounded-none max-md:border-0">
        {children}
      </div>
      {account && <SessionDialog session={session} onClose={() => setAccount(false)} />}
    </div>
  );
}

function SessionDialog({ session, onClose }: { session: PlatformSession; onClose: () => void }) {
  const api = usePlatformApi();
  const [busy, setBusy] = useState<"codes" | "out" | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function regenerate() {
    setBusy("codes");
    setProblem(null);
    const r = await regenerateCodes(api);
    setBusy(null);
    if (r.kind === "ok") setCodes(r.codes);
    else if (r.kind === "signed_out") window.location.assign("/platform/sign-in");
    else setProblem("New recovery codes couldn't be made. Your old codes still work.");
  }
  async function signOut() {
    setBusy("out");
    if (await platformSignOut(api)) return window.location.assign("/platform/sign-in");
    setBusy(null);
    setProblem("Sign-out didn't complete. Try again.");
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <DialogTitle>Your platform session</DialogTitle>
        <DialogDescription>Navigation stays platform-only. There is no access to a company&apos;s data.</DialogDescription>
        <dl className="grid gap-2 text-[13px]">
          {[
            ["Signed in as", `${session.admin.displayName} (${session.admin.email})`],
            ["Two-step", "Verified"],
            ["Idle limit", `30 minutes, now until ${dateTime(session.idleExpiresAt)}`],
            ["Absolute limit", dateTime(session.absoluteExpiresAt)],
          ].map(([k, v]) => (
            <div key={k} className="grid grid-cols-[120px_1fr] gap-3 border-b border-ac-border pb-2 last:border-0">
              <dt className="text-ac-muted">{k}</dt>
              <dd className="break-words text-ac-fg">{v}</dd>
            </div>
          ))}
        </dl>
        {problem && (
          <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
            {problem}
          </p>
        )}
        {codes && (
          <div role="status" className="grid gap-2">
            <p className="text-[13px] text-ac-fg">New recovery codes. Save them now: the old ones no longer work, and these are not shown again.</p>
            <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-1.5 rounded-lg border border-ac-border bg-ac-surface-2 p-3 font-mono text-[13px] text-ac-fg">
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={buttonClass} onClick={regenerate} disabled={!!busy}>
            <Busy busy={busy === "codes"} label="Making codes…">
              <ShieldCheck aria-hidden="true" className="size-4" />
              Regenerate recovery codes
            </Busy>
          </button>
          <button type="button" className={dangerClass} onClick={signOut} disabled={!!busy}>
            <Busy busy={busy === "out"} label="Signing out…">
              <LogOut aria-hidden="true" className="size-4" />
              Sign out
            </Busy>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
