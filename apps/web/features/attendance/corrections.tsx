"use client";
// Attendance corrections (06-02; ATT-005): HR's view of the corrections of the people their
// grant covers, by status. Each is decided by its approver in Approvals (IMP-067), so this
// list shows decisions rather than making them.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Busy, EmptyState, ErrorState, LoadingRows, buttonClass, cardClass } from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Avatar, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { Search } from "lucide-react";
import { CORRECTION_FIXES, correctionFix, correctionTimes, listCorrections, shortDay, type Correction, type CorrectionStatus } from "./attendance-client";
import { CorrectionStatusPill } from "./my-attendance";

const FILTERS: { id: CorrectionStatus | ""; label: string }[] = [
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "", label: "All" },
];

export function AttendanceCorrections({ api }: { api: ApiClient }) {
  const [status, setStatus] = useState<CorrectionStatus | "">("pending");
  const [state, reload] = useLoad(() => listCorrections(api, status ? { status } : {}), [api, status]);
  // The toolbar's search and Type filter (AttendanceAdmin tbl, L2267-2272; UX-C-033), over the rows loaded.
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [more, setMore] = useState<{ status: string; data: Correction[]; next: string | null; busy: boolean } | null>(null);
  const extra = more?.status === status ? more : null;
  const loaded = state.kind === "ok" ? [...state.data.data, ...(extra?.data ?? [])] : [];
  const q = query.trim().toLowerCase();
  const rows = loaded.filter(
    (c) =>
      (!q || c.employee.displayName.toLowerCase().includes(q) || c.employee.employeeCode.toLowerCase().includes(q)) &&
      (!type || (type === "none" ? correctionFix(c.reason).fix === null : correctionFix(c.reason).fix === type)),
  );
  const next = extra ? extra.next : state.kind === "ok" ? state.data.nextCursor : null;

  async function showMore() {
    if (!next) return;
    setMore({ status, data: extra?.data ?? [], next, busy: true });
    const r = await listCorrections(api, { ...(status ? { status } : {}), cursor: next });
    if (r.kind === "signed_out") return goToSignIn();
    setMore(r.kind === "ok" ? { status, data: [...(extra?.data ?? []), ...r.data.data], next: r.data.nextCursor, busy: false } : { status, data: extra?.data ?? [], next, busy: false });
  }

  return (
    <section aria-labelledby="corrections-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-end justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="corrections-h" className="text-[15px] font-semibold text-ac-fg">
            Corrections
          </h2>
          <p className="text-[12px] text-ac-muted">Each correction is decided by the person's approver in Approvals.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <label className="relative">
          <span className="sr-only">Search people</span>
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-[15px] -translate-y-1/2 text-ac-muted" />
          <input
            type="search"
            value={query}
            placeholder="Search people"
            onChange={(e) => setQuery(e.target.value)}
            className="h-8 w-[200px] rounded-xs border border-ac-input bg-ac-card pr-2.5 pl-8 text-[13px] text-ac-fg outline-none placeholder:text-ac-muted focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/30 max-md:h-11"
          />
        </label>
        <label className="flex items-center gap-1.5 text-[12px] text-ac-muted">
          Type
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="h-8 rounded-xs border border-ac-input bg-ac-card px-2 text-[13px] text-ac-fg outline-none focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/30 max-md:h-11"
          >
            <option value="">All types</option>
            {CORRECTION_FIXES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
            <option value="none">Not given</option>
          </select>
        </label>
        <div role="group" aria-label="Show" className="flex flex-wrap gap-1 rounded-lg border border-ac-border p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={status === f.id}
              onClick={() => setStatus(f.id)}
              className={cn("rounded-md px-2.5 py-1 text-[12px] font-medium", status === f.id ? "bg-ac-primary-soft text-ac-fg" : "text-ac-muted hover:text-ac-fg")}
            >
              {f.label}
            </button>
          ))}
        </div>
        </div>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={4} label="Loading corrections" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No corrections">
            {loaded.length > 0 ? "No corrections match the search or type." : status ? "No corrections have this status." : "Nobody has asked for a correction yet."}
          </EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Corrections, scrollable">
          <table aria-label="Corrections" className="w-full min-w-[720px] border-t border-ac-border text-[13px]">
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Employee
                </th>
                <th scope="col" className={thClass}>
                  Day
                </th>
                <th scope="col" className={thClass}>
                  Type
                </th>
                <th scope="col" className={thClass}>
                  Times asked for
                </th>
                <th scope="col" className={thClass}>
                  Reason
                </th>
                <th scope="col" className={thClass}>
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-b border-ac-border last:border-0">
                  <td className={tdClass}>
                    <div className="flex items-center gap-3">
                      <Avatar name={c.employee.displayName} />
                      <div className="grid min-w-0">
                        <a href={`/hr/employees/${c.employee.id}`} className="font-medium text-ac-link hover:underline">
                          {c.employee.displayName}
                        </a>
                        <span className="text-[12px] text-ac-muted">{c.employee.employeeCode}</span>
                      </div>
                    </div>
                  </td>
                  <td className={tdClass}>{shortDay(c.workDate)}</td>
                  <td className={tdClass}>
                    <FixBadge reason={c.reason} />
                  </td>
                  <td className={tdClass}>
                    {correctionTimes(c)}
                  </td>
                  <td className={cn(tdClass, "max-w-[280px]")}>
                    <span className="line-clamp-2 break-words">{correctionFix(c.reason).rest}</span>
                  </td>
                  <td className={tdClass}>
                    <div className="grid justify-items-start gap-0.5">
                      <CorrectionStatusPill status={c.status} />
                      {c.decisionComment && <span className="max-w-[200px] truncate text-[12px] text-ac-muted">{c.decisionComment}</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {state.kind === "ok" && next && (
        <div className="flex justify-center border-t border-ac-border px-5 py-3">
          <button type="button" className={buttonClass} disabled={extra?.busy} onClick={() => void showMore()}>
            <Busy busy={!!extra?.busy} label="Loading…">
              Show more
            </Busy>
          </button>
        </div>
      )}
    </section>
  );
}

/** The correction's type as the export's badge: a missed punch in warning, the others in info. */
function FixBadge({ reason }: { reason: string }) {
  const { fix } = correctionFix(reason);
  if (!fix) return <span className="text-ac-muted">Not given</span>;
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center rounded-[4px] px-2 text-[12px] font-medium whitespace-nowrap",
        fix.startsWith("Missed") ? "bg-ac-warning-soft text-ac-warning" : "bg-ac-info-soft text-ac-info",
      )}
    >
      {fix}
    </span>
  );
}
