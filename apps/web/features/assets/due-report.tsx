"use client";
// The warranty and refresh due report (Z-37c; owner decision D-27 (8); KL-95): devices in the
// caller's reach, not retired, whose warranty ends or refresh is due within the window chosen
// (90 days by default, a view choice, not a policy), overdue ones first. The API checks again.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  SelectField,
  StatusPill,
  cardClass,
} from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { assetDueDates, longDay, type Asset } from "./assets-client";

const WINDOWS = [30, 90, 180, 365] as const;

/** What is due first on a device, its day, and whether that day has passed. */
export function dueReason(
  a: Pick<Asset, "warrantyEnd" | "refreshOn">,
  today: string,
): { what: "Warranty ends" | "Refresh due"; on: string; past: boolean } | null {
  const w = a.warrantyEnd ?? null;
  const r = a.refreshOn ?? null;
  if (!w && !r) return null;
  const warrantyFirst = w !== null && (r === null || w <= r);
  const on = (warrantyFirst ? w : r) as string;
  return { what: warrantyFirst ? "Warranty ends" : "Refresh due", on, past: on < today };
}

export function AssetDueReport({ api, today }: { api: ApiClient; today: string }) {
  const [within, setWithin] = useState<number>(90);
  const [state, reload] = useLoad(() => assetDueDates(api, within), [api, within]);
  const rows = state.kind === "ok" ? state.data.data : [];
  return (
    <section aria-labelledby="due-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-end justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="due-h" className="text-[15px] font-semibold text-ac-fg">
            Warranty and refresh due
          </h2>
          <p className="text-[12px] text-ac-muted">
            Devices whose warranty ends or that are due to be replaced. Retired devices are left out.
          </p>
        </div>
        <div className="w-44">
          <SelectField
            label="Due within"
            value={String(within)}
            options={WINDOWS.map((d) => ({ value: String(d), label: `${d} days` }))}
            onChange={(e) => setWithin(Number(e.target.value))}
          />
        </div>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading devices due" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title={`Nothing due in the next ${within} days`}>
            No device in your branches has a warranty ending or a refresh due in that time.
          </EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Devices due, scrollable">
          <table aria-label="Devices due" className="w-full min-w-[720px] border-t border-ac-border text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>Device</th>
                <th scope="col" className={thClass}>Due</th>
                <th scope="col" className={thClass}>Held by</th>
                <th scope="col" className={thClass}>Branch</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const due = dueReason(a, today);
                return (
                  <tr key={a.id} className="border-b border-ac-border last:border-0">
                    <td className={cn(tdClass, "max-w-[320px]")}>
                      <a href={`/assets/${a.id}`} className="font-mono font-medium text-ac-link hover:underline">
                        {a.tag}
                      </a>
                      <span className="block break-words text-[12px] text-ac-muted">{a.name}</span>
                    </td>
                    <td className={tdClass}>
                      {due && (
                        <span className="flex flex-wrap items-center gap-2">
                          {due.past ? (due.what === "Warranty ends" ? "Warranty ended" : "Refresh was due") : due.what}{" "}
                          {longDay(due.on)}
                          {due.past && <StatusPill status="rejected" label="Overdue" />}
                        </span>
                      )}
                    </td>
                    <td className={tdClass}>{a.holder ? a.holder.displayName : "Nobody"}</td>
                    <td className={tdClass}>{a.branch ? a.branch.name : "All branches"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </section>
  );
}
