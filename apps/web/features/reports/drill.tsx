"use client";
// Z-40d2 (owner decision D-24 (8)): drill-down from a report's count to the people behind it. The
// Reports page provides DrillContext with its period and filters; a count shown without it (a saved
// report) stays a plain number. The API lists the people within the viewer's scope.
import { createContext, useContext } from "react";
import type { ApiClient } from "@acube/api-client";
import { ErrorState, LoadingRows } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { failMessage } from "@/lib/api-result";
import { num, reportPeople, type DrillQuery } from "./reports-client";

/** A count's row: what the dialog is titled, and the row's part of the query. */
export type DrillAsk = { label: string; query: Partial<DrillQuery> & Pick<DrillQuery, "report"> };

export const DrillContext = createContext<((ask: DrillAsk) => void) | null>(null);

/** The row of a group, as the API asks it: an id, or "none" for no position recorded. */
export const rowOf = (g: { id: string } | null | undefined) => g?.id ?? "none";

/** A count that opens its people where drill-down is offered. */
export function Count({ n, label, query }: { n: number; label: string; query: DrillAsk["query"] }) {
  const drill = useContext(DrillContext);
  if (!drill || n === 0) return <>{num(n)}</>;
  return (
    <button
      type="button"
      className="font-medium tabular-nums text-ac-accent underline-offset-2 hover:underline"
      onClick={() => drill({ label, query })}
    >
      {num(n)}
      <span className="sr-only">, show who: {label}</span>
    </button>
  );
}

const day = (d: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

export function DrillDialog({ api, label, query, onClose }: { api: ApiClient; label: string; query: DrillQuery; onClose: () => void }) {
  const [state, reload] = useLoad(() => reportPeople(api, query), [api, JSON.stringify(query)]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogTitle>{label}</DialogTitle>
        <DialogDescription>The people behind this count, among those you may report on.</DialogDescription>
        {state.kind === "loading" ? (
          <LoadingRows rows={3} label="Loading the people" />
        ) : state.kind !== "ok" ? (
          <ErrorState message={failMessage(state)} onRetry={reload} />
        ) : (
          <>
            <ul aria-label={`People: ${label}`} className="grid max-h-[60vh] gap-0 overflow-y-auto">
              {state.data.rows.map((p) => (
                <li key={p.employee.id} className="flex items-start justify-between gap-3 border-b border-ac-border py-2 last:border-0">
                  <span className="grid">
                    <span className="font-medium text-ac-fg">{p.employee.displayName}</span>
                    <span className="text-[12px] text-ac-muted">
                      {[p.employee.employeeCode, p.branch?.name, p.department?.name].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-[13px] text-ac-text-2">
                    {p.days != null
                      ? `${num(p.days)} ${p.days === 1 ? "day" : "days"}`
                      : query.kind === "leavers" && p.exitDate
                        ? `Left ${day(p.exitDate)}`
                        : query.kind === "joiners"
                          ? `Joined ${day(p.joiningDate)}`
                          : null}
                  </span>
                </li>
              ))}
            </ul>
            {state.data.rows.length >= 5000 && (
              <p className="text-[12px] text-ac-muted">Showing the first 5,000 people, by name.</p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
