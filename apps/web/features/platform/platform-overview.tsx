"use client";
// Platform overview (IMP-130; SuperAdmin.dc.html with X-23, PLAT-004 and PLAT-006): the key
// figures, each company's health from counts and a day, the platform's own security posture, the
// needs-attention list and recent platform activity. No "View as", no support view, no company's
// people: the API returns counts only (getPlatformOverview, IMP-129).
import Link from "next/link";
import { useCallback } from "react";
import { ArrowRight, Building2, CircleAlert, ShieldCheck } from "lucide-react";
import { cardClass, EmptyState, ErrorState, LoadingRows, PageHeader, PageMain } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { getOverview, type PlatformOverview } from "./platform-client";
import { attentionItems, auditActionLabel } from "./platform-logic";
import { dateOnly, dateTime, HealthPill, SignedOutState, usePlatformApi, usePlatformLoad } from "./platform-parts";

function Kpi({ label, value, hint, tone }: { label: string; value: number; hint: string; tone?: "warn" }) {
  return (
    <div className={cn(cardClass, "grid gap-1 p-4")}>
      <span className="text-[12px] font-medium text-ac-muted">{label}</span>
      <span className={cn("text-[24px] leading-8 font-semibold text-ac-fg", tone === "warn" && "text-ac-warning")}>{value.toLocaleString("en-IN")}</span>
      <span className="text-[11px] text-ac-muted">{hint}</span>
    </div>
  );
}

function Card({ title, sub, link, children }: { title: string; sub?: string; link?: { href: string; label: string }; children: React.ReactNode }) {
  const id = title.toLowerCase().replace(/[^a-z]+/g, "-");
  return (
    <section aria-labelledby={id} className={cn(cardClass, "grid content-start gap-3 p-4")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
            {title}
          </h2>
          {sub && <p className="text-[12px] text-ac-muted">{sub}</p>}
        </div>
        {link && (
          <Link href={link.href} className="inline-flex items-center gap-1 rounded text-[13px] font-medium text-ac-link outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            {link.label}
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export function OverviewView({ data }: { data: PlatformOverview }) {
  const t = data.totals;
  const s = data.security;
  const attention = attentionItems(data);
  return (
    <>
      <section aria-label="Key figures" className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
        <Kpi label="Companies" value={t.companies} hint="On the platform" />
        <Kpi label="Active" value={t.active} hint="People can sign in" />
        <Kpi label="Suspended" value={t.suspended} hint="Sign-in blocked, data kept" tone={t.suspended > 0 ? "warn" : undefined} />
        <Kpi label="Employees" value={t.employees} hint="Records not exited, all companies" />
        <Kpi label="Active users" value={t.activeUsers} hint="Accounts with sign-in access" />
      </section>

      <Card title="Company health" sub="Counts only · each company's data stays its own" link={{ href: "/platform/companies", label: "All companies" }}>
        {data.companies.length === 0 ? (
          <EmptyState title="No companies yet" action={<Link href="/platform/companies?add=1" className="text-[13px] font-medium text-ac-link hover:underline">Add the first company</Link>}>
            Companies you add appear here with their counts.
          </EmptyState>
        ) : (
          <div role="region" aria-label="Company health, scrollable" tabIndex={0} className="relative overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
            <table aria-label="Company health" className="w-full min-w-[760px] border-collapse text-left text-[13px]">
              <thead>
                <tr className="bg-ac-surface-2 text-[11px] tracking-wide text-ac-muted uppercase">
                  <th scope="col" className="px-3 py-2 font-semibold">Company</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Health</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Employees</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Active users</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Last sign-in</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Open requests</th>
                </tr>
              </thead>
              <tbody>
                {data.companies.map((c) => (
                  <tr key={c.id} className="border-t border-ac-border">
                    <th scope="row" className="px-3 py-2.5 font-semibold text-ac-fg">
                      <span className="grid">
                        {c.name}
                        <span className="text-[12px] font-normal text-ac-muted">Since {dateOnly(c.createdAt)}</span>
                      </span>
                    </th>
                    <td className="px-3 py-2.5">
                      <HealthPill company={c} />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{c.employees.toLocaleString("en-IN")}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{c.activeUsers.toLocaleString("en-IN")}</td>
                    <td className="px-3 py-2.5">{c.lastSignInOn ? dateOnly(c.lastSignInOn) : <span className="text-ac-muted">None yet</span>}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{c.openRequests}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Needs your attention" sub="From the counts above">
          {attention.length === 0 ? (
            <p className="flex items-center gap-2 text-[13px] text-ac-muted">
              <ShieldCheck aria-hidden="true" className="size-4 text-ac-success" />
              Nothing needs you right now.
            </p>
          ) : (
            <ul className="grid gap-2">
              {attention.map((a) => (
                <li key={a.id}>
                  <Link href={a.href} className="flex items-start gap-2 rounded-lg p-1.5 text-[13px] text-ac-fg outline-none hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
                    <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-warning" />
                    {a.text}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Platform security" sub="The platform's own administrators">
          <dl className="grid gap-2 text-[13px]">
            {[
              ["Authenticator set up", `${s.adminsWithTwoStep} of ${s.admins}`],
              ["Locked out now", String(s.lockedAdmins)],
              ["Failed sign-ins, 24 hours", String(s.failedSignIns24h)],
              ["Security alerts, 24 hours", s.urgentAlerts24h > 0 ? `${s.alerts24h} (${s.urgentAlerts24h} urgent)` : String(s.alerts24h)],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3 border-b border-ac-border pb-2 last:border-0">
                <dt className="text-ac-fg-2">{k}</dt>
                <dd className="font-semibold text-ac-fg tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card title="Recent platform activity" sub="From the platform audit log" link={{ href: "/platform/audit", label: "Audit log" }}>
          {data.recentEvents.length === 0 ? (
            <p className="text-[13px] text-ac-muted">No platform activity yet.</p>
          ) : (
            <ul className="grid gap-2 text-[13px]">
              {data.recentEvents.map((e) => (
                <li key={e.id} className="grid gap-0.5">
                  <span className="text-ac-fg">
                    <span className="font-semibold">{auditActionLabel(e.action, e.details)}</span>
                    {e.targetTenantName && <> · {e.targetTenantName}</>}
                  </span>
                  <span className="text-[12px] text-ac-muted">
                    {e.admin?.displayName ?? "System"} · {dateTime(e.occurredAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

export function PlatformOverviewPage({ today }: { today: string }) {
  const api = usePlatformApi();
  const { state, reload } = usePlatformLoad(useCallback(() => getOverview(api), [api]));
  return (
    <PageMain>
      <div className="grid gap-1">
        <p className="text-[12px] font-medium text-ac-muted">{today}</p>
        <PageHeader
          title="Platform overview"
          description="Companies on ACUBE HRMS, their health from counts, and the platform's own security. The platform never opens a company's data."
          actions={
            <Link href="/platform/companies?add=1" className="inline-flex h-9 items-center gap-2 rounded-lg bg-ac-primary px-3 text-[13px] font-semibold text-ac-primary-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
              <Building2 aria-hidden="true" className="size-4" />
              Add company
            </Link>
          }
        />
      </div>
      {state.kind === "loading" && <LoadingRows rows={4} label="Loading the overview" />}
      {state.kind === "error" && <ErrorState message="The overview couldn't be loaded." onRetry={reload} />}
      {state.kind === "signed_out" && <SignedOutState />}
      {state.kind === "ok" && <OverviewView data={state.data} />}
    </PageMain>
  );
}
