"use client";
// Shared pieces of the platform screens (IMP-130): the API client for the platform session, loading
// with a signed-out answer sent to the platform's own sign-in (never the company sign-in), dates,
// and the company health pill.
import { fullLoad } from "@/lib/full-load";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { LogIn } from "lucide-react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { cardClass, primaryClass } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import type { CompanyHealth, Load } from "./platform-client";

const PlatformApi = createContext<ApiClient | null>(null);

/** Gives the platform screens a client that sends the platform session's CSRF token. */
export function PlatformApiProvider({ csrfToken, children }: { csrfToken: string; children: ReactNode }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <PlatformApi.Provider value={api}>{children}</PlatformApi.Provider>;
}

export function usePlatformApi(): ApiClient {
  const api = useContext(PlatformApi);
  if (!api) throw new Error("usePlatformApi outside PlatformApiProvider");
  return api;
}

export type Loading<T> = { kind: "loading" } | Load<T>;

/**
 * One platform API result for a screen, with a reload; a signed-out answer goes to the platform sign-in.
 * `load` keeps its identity between renders (useCallback): a new one is a new request.
 */
export function usePlatformLoad<T>(load: () => Promise<Load<T>>): { state: Loading<T>; reload: () => void; set: (data: T) => void } {
  const [state, setState] = useState<Loading<T>>({ kind: "loading" });
  const seq = useRef(0);
  // Sends the request; its answer is kept when it arrives, unless a later request has started.
  const start = useCallback(() => {
    const n = ++seq.current;
    void load().then((r) => {
      if (n !== seq.current) return;
      setState(r);
      if (r.kind === "signed_out") fullLoad("/platform/sign-in");
    });
  }, [load]);
  // Data on screen stays while it is read again; anything else shows loading.
  const run = useCallback(() => {
    setState((s) => (s.kind === "ok" ? s : { kind: "loading" }));
    start();
  }, [start]);
  // A new loader does the same before its request starts; compared while rendering, not in the
  // effect that sends the request.
  const [loader, setLoader] = useState(() => load);
  if (loader !== load) {
    setLoader(() => load);
    setState((s) => (s.kind === "ok" ? s : { kind: "loading" }));
  }
  useEffect(() => start(), [start]);
  const set = useCallback((data: T) => setState({ kind: "ok", data }), []);
  return { state, reload: run, set };
}

export function SignedOutState() {
  return (
    <div role="alert" className={cn(cardClass, "flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px] text-ac-fg")}>
      Your platform session ended.
      <Link href="/platform/sign-in" className={primaryClass}>
        <LogIn aria-hidden="true" className="size-4" />
        Sign in again
      </Link>
    </div>
  );
}

const DAY_UTC = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const DAY_IST = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const STAMP = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });

/** A calendar day (YYYY-MM-DD, as given) or a time's day in India time, as "15 Dec 2026". */
export function dateOnly(v: string): string {
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(v);
  const d = new Date(dayOnly ? `${v}T00:00:00Z` : v);
  if (Number.isNaN(d.getTime())) return v;
  return (dayOnly ? DAY_UTC : DAY_IST).format(d);
}

/** A time, in India time (the platform operator's), as "15 Dec 2026, 15:00 IST". */
export function dateTime(v: string): string {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : `${STAMP.format(d)} IST`;
}

/** Health from counts only: suspended, first admin invited, or active. */
export function healthOf(c: Pick<CompanyHealth, "status" | "firstAdminPending">): { label: string; tone: "ok" | "info" | "neutral" } {
  if (c.status === "suspended") return { label: "Suspended", tone: "neutral" };
  if (c.firstAdminPending) return { label: "First admin invited", tone: "info" };
  return { label: "Active", tone: "ok" };
}

const TONE = { ok: "bg-ac-success-soft text-ac-success", info: "bg-ac-info-soft text-ac-info", neutral: "bg-ac-hover text-ac-fg-2" };

export function HealthPill({ company }: { company: Pick<CompanyHealth, "status" | "firstAdminPending"> }) {
  const h = healthOf(company);
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-semibold whitespace-nowrap", TONE[h.tone])}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {h.label}
    </span>
  );
}
