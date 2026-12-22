"use client";
// Devices someone holds now (Z-37a; owner decision D-27 (5)): for a reporting manager, the devices
// their direct reports hold (D-01), on My team; for an employee's profile, the Assets tab. Read only:
// IT hands over, transfers and records returns from the device's page.
import type { ApiClient } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, StatusPill, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { CategoryIcon } from "./my-assets";
import { CONDITION_WORDS, employeeAssets, longDay, teamAssets } from "./assets-client";

export type HeldScope = { kind: "team" } | { kind: "employee"; employeeId: string; name: string };

/** The due-back words: overdue once the day has passed (the holder was told on the day). */
export function dueWords(dueOn: string | null | undefined, today: string): { text: string; overdue: boolean } | null {
  if (!dueOn) return null;
  return dueOn < today ? { text: `Overdue since ${longDay(dueOn)}`, overdue: true } : { text: `Due back ${longDay(dueOn)}`, overdue: false };
}

export function HeldAssets({ api, scope, today }: { api: ApiClient; scope: HeldScope; today: string }) {
  const key = scope.kind === "team" ? "team" : scope.employeeId;
  const [state, reload] = useLoad(() => (scope.kind === "team" ? teamAssets(api) : employeeAssets(api, scope.employeeId)), [api, key]);
  const team = scope.kind === "team";
  const label = team ? "Devices your team holds" : `Devices ${scope.name} holds`;
  if (state.kind === "loading") return team ? null : <LoadingRows rows={3} label="Loading devices" />;
  if (state.kind !== "ok") return team ? null : <ErrorState message={failMessage(state)} onRetry={reload} />;
  const rows = state.data.data;
  if (rows.length === 0)
    return team ? null : (
      <section className={cardClass}>
        <EmptyState title="No devices">{scope.name} holds no company devices.</EmptyState>
      </section>
    );
  return (
    <section aria-labelledby={`held-${key}`} className={cn(cardClass, "min-w-0 overflow-hidden")}>
      <h2 id={`held-${key}`} className="px-5 py-4 text-[15px] font-semibold text-ac-fg">
        {team ? "Team devices" : "Devices"}
      </h2>
      <ScrollRegion label={`${label}, scrollable`}>
        <table aria-label={label} className="w-full min-w-[720px] border-t border-ac-border text-[13px]">
          <thead>
            <tr className="border-b border-ac-border">
              <th scope="col" className={thClass}>
                Device
              </th>
              {team && (
                <th scope="col" className={thClass}>
                  Held by
                </th>
              )}
              <th scope="col" className={thClass}>
                Handed over
              </th>
              <th scope="col" className={thClass}>
                Acknowledged
              </th>
              <th scope="col" className={thClass}>
                Due back
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => {
              const due = dueWords(x.dueOn, today);
              return (
                <tr key={x.custodyId} className="border-b border-ac-border last:border-0">
                  <td className={tdClass}>
                    <div className="flex items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-ac-primary">
                        <CategoryIcon category={x.asset.category} className="size-4" />
                      </span>
                      <div className="grid min-w-0">
                        {team ? (
                          <span className="font-medium break-words text-ac-fg">{x.asset.name}</span>
                        ) : (
                          <a href={`/assets/${x.asset.id}`} className="font-medium break-words text-ac-link hover:underline">
                            {x.asset.name}
                          </a>
                        )}
                        <span className="font-mono text-[12px] text-ac-muted">{x.asset.tag}</span>
                      </div>
                    </div>
                  </td>
                  {team && (
                    <td className={tdClass}>
                      {x.employee.displayName}
                      <span className="block text-[12px] text-ac-muted">{x.employee.employeeCode}</span>
                    </td>
                  )}
                  <td className={cn(tdClass, "whitespace-nowrap")}>
                    {longDay(x.assignedOn)}
                    <span className="block text-[12px] text-ac-muted">{CONDITION_WORDS[x.conditionOut]}</span>
                  </td>
                  <td className={tdClass}>
                    {x.acknowledgedAt ? longDay(x.acknowledgedAt.slice(0, 10)) : <StatusPill status="pending" label="Not yet" />}
                  </td>
                  <td className={cn(tdClass, "whitespace-nowrap")}>
                    {due ? (
                      due.overdue ? (
                        <StatusPill status="rejected" label={due.text} />
                      ) : (
                        due.text
                      )
                    ) : (
                      <span className="text-ac-muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  );
}
