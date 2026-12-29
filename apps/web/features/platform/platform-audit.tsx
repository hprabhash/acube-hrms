"use client";
// Platform audit log (15-06-c1; IMP-130): actions taken by platform administrators, newest first,
// with the admin, the action in words and the company (its record's name). Platform events never
// name a company's users. The contract has no filter parameters yet, so there are no filters.
import { fullLoad } from "@/lib/full-load";
import { useCallback, useState } from "react";
import { buttonClass, Busy, cardClass, EmptyState, ErrorState, LoadingRows, PageHeader, PageMain } from "@/components/app/kit";
import { cn } from "@/lib/utils";
import { listAudit, type PlatformAuditEvent } from "./platform-client";
import { auditActionLabel, auditActor } from "./platform-logic";
import { dateTime, SignedOutState, usePlatformApi, usePlatformLoad } from "./platform-parts";

export function AuditView({ events, more, loadingMore, onMore }: { events: PlatformAuditEvent[]; more: boolean; loadingMore: boolean; onMore: () => void }) {
  if (events.length === 0) return <EmptyState title="No platform events yet">Sign-ins and company changes appear here.</EmptyState>;
  return (
    <section aria-label="Events" className={cn(cardClass, "grid gap-3 p-4")}>
      <p className="text-[12px] text-ac-muted">Platform events never name a company&apos;s users.</p>
      <div role="region" aria-label="Platform audit log, scrollable" tabIndex={0} className="relative overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">
        <table aria-label="Platform audit log" className="w-full min-w-[720px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="bg-ac-surface-2 text-[11px] tracking-wide text-ac-muted uppercase">
              <th scope="col" className="px-3 py-2 font-semibold">Time</th>
              <th scope="col" className="px-3 py-2 font-semibold">Platform admin</th>
              <th scope="col" className="px-3 py-2 font-semibold">Action</th>
              <th scope="col" className="px-3 py-2 font-semibold">Company</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id} className="border-t border-ac-border align-top">
                <td className="px-3 py-2.5 whitespace-nowrap text-ac-fg-2">{dateTime(e.occurredAt)}</td>
                <td className="px-3 py-2.5 text-ac-fg">{e.admin ? e.admin.displayName : <span className="text-ac-muted">{auditActor(e)}</span>}</td>
                <td className="px-3 py-2.5">
                  <span className="grid">
                    <span className="font-semibold text-ac-fg">{auditActionLabel(e.action, e.details)}</span>
                    <code className="text-[11px] text-ac-muted">{e.action}</code>
                  </span>
                </td>
                <td className="px-3 py-2.5 text-ac-fg">{e.targetTenantName ?? <span className="text-ac-muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more && (
        <div>
          <button type="button" className={buttonClass} onClick={onMore} disabled={loadingMore}>
            <Busy busy={loadingMore} label="Loading…">
              Show more
            </Busy>
          </button>
        </div>
      )}
    </section>
  );
}

export function PlatformAuditPage() {
  const api = usePlatformApi();
  const { state, reload, set } = usePlatformLoad(useCallback(() => listAudit(api), [api]));
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  async function more() {
    if (state.kind !== "ok" || !state.data.next) return;
    setLoadingMore(true);
    setMoreFailed(false);
    const r = await listAudit(api, state.data.next);
    setLoadingMore(false);
    if (r.kind === "ok") set({ events: [...state.data.events, ...r.data.events], next: r.data.next });
    else if (r.kind === "signed_out") fullLoad("/platform/sign-in");
    else setMoreFailed(true);
  }
  return (
    <PageMain>
      <PageHeader title="Platform audit log" description="Actions taken by platform administrators, newest first." />
      {state.kind === "loading" && <LoadingRows rows={5} label="Loading the audit log" />}
      {state.kind === "error" && <ErrorState message="The audit log couldn't be loaded." onRetry={reload} />}
      {state.kind === "signed_out" && <SignedOutState />}
      {state.kind === "ok" && <AuditView events={state.data.events} more={!!state.data.next} loadingMore={loadingMore} onMore={more} />}
      {moreFailed && <ErrorState message="More events couldn't be loaded." onRetry={more} />}
    </PageMain>
  );
}
