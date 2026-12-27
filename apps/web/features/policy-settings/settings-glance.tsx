"use client";
// The Settings header's figures (Settings.dc.html L2173-2178 `st-stats`; UX-B-035, D-79), on every
// settings section, from GET /policy-settings: how many versioned settings areas the company has,
// and the latest change among them, with who made it and in which area. A tile holds its size while
// the list is read; the strip is left out when it cannot be read. The design's "Branch overrides"
// and "Security checks" are not drawn (IMP-074): no setting has a branch override, and two of the
// four checks (two-step for privileged users and for everyone) are not settings the product has.
import { useMemo } from "react";
import { History, SlidersVertical, type LucideIcon } from "lucide-react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import { useLoad } from "@/components/app/use-load";
import { cn } from "@/lib/utils";
import { listPolicySettings } from "./policy-settings-client";

/** One tile (.st-stat): the icon, the label, the figure and its line, each a skeleton until known. */
export function Stat({ icon: Icon, tone, label, value, sub }: { icon: LucideIcon; tone: string; label: string; value: string | null; sub: string | null }) {
  return (
    <li className="flex items-start gap-3 border-ac-border px-5 py-3.5 not-first:border-l max-sm:not-first:border-t max-sm:not-first:border-l-0">
      <span aria-hidden="true" className={cn("grid size-[34px] shrink-0 place-items-center rounded-[10px]", tone)}>
        <Icon className="size-[17px]" strokeWidth={1.9} />
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] text-ac-muted">{label}</span>
        {value === null ? <Skeleton className="my-1 h-4 w-24 rounded" /> : <span className="block text-[17px] leading-[1.3] font-bold text-ac-fg num">{value}</span>}
        {sub === null ? <Skeleton className="h-3 w-16 rounded" /> : <span className="block text-[11.5px] text-ac-muted">{sub}</span>}
      </span>
    </li>
  );
}

export function SettingsGlance({ api, timeZone }: { api: ApiClient; timeZone: string }) {
  const [state] = useLoad(() => listPolicySettings(api), [api]);
  if (state.kind !== "ok" && state.kind !== "loading") return null;
  const areas = state.kind === "ok" ? state.data.data : null;
  const latest = areas
    ?.filter((a) => a.changedAt)
    .sort((a, b) => (a.changedAt! < b.changedAt! ? 1 : -1))[0];
  const when = (opts: Intl.DateTimeFormatOptions) =>
    latest?.changedAt ? new Intl.DateTimeFormat("en-IN", { ...opts, timeZone }).format(new Date(latest.changedAt)).replace(/\bSept\b/, "Sep") : "";
  return (
    <ul aria-label="Settings at a glance" className="grid grid-cols-2 border-t border-ac-border max-sm:grid-cols-1">
      <Stat
        icon={SlidersVertical}
        tone="bg-ac-primary-soft text-ac-primary"
        label="Settings"
        value={areas ? String(areas.length) : null}
        sub={areas ? `Areas, each versioned and audited${areas.some((a) => a.lock) ? ` · ${areas.filter((a) => a.lock).length} locked` : ""}` : null}
      />
      <Stat
        icon={History}
        tone="bg-ac-surface-2 text-ac-fg-2"
        label="Last change"
        value={areas ? (latest ? when({ day: "numeric", month: "short", year: "numeric" }) : "None yet") : null}
        sub={areas ? (latest ? `${latest.changedBy ?? "Someone"} · ${latest.title}` : "Every area is at its default") : null}
      />
    </ul>
  );
}

/** For a server page: the glance with its own client. */
export function SettingsGlanceScreen({ csrfToken, timeZone }: { csrfToken: string; timeZone: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <SettingsGlance api={api} timeZone={timeZone} />;
}
