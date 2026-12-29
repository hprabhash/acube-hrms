"use client";
// Z-36 (owner decision D-26 (5) to (9)): income from timesheet hours. Approved hours on a billable
// assignment times the hourly rate in force each day; hours still waiting for approval apart, as
// pending; each currency apart and never converted; billable expense claims beside, never added.
// On each project's page and company-wide by client, project and month, with export. Billing access
// (all branches) only. No invoices.
import { useState } from "react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { EmptyState, ErrorState, LoadingRows, SelectField, cardClass } from "@/components/app/kit";
import { useLoad } from "@/components/app/use-load";
import { call, failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { ExportFileButton } from "@/features/files/export-button";
import { exportReport } from "@/features/reports/reports-client";
import { formatMoney } from "./projects-client";
import { financialYear, groupIncome, incomeTotals, type IncomeBy, type IncomeGroup } from "./income-logic";

type Income = Schemas["ProjectIncomeReport"];
type Expense = Schemas["BillableExpenseReportRow"];

export const getProjectIncome = (api: ApiClient, projectId: string, from: string, to: string) =>
  call<Income>(() => api.GET("/projects/{projectId}/billing/income", { params: { path: { projectId }, query: { from, to } } }));
export const getIncome = (api: ApiClient, from: string, to: string) => call<Income>(() => api.GET("/billing/income", { params: { query: { from, to } } }));
const missingRates = (api: ApiClient, onDate: string) =>
  call<Schemas["MissingRateList"]>(() => api.GET("/billing/assignments-without-rate", { params: { query: { onDate } } }));

const hours = (h: number) => h.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const rupees = (amount: string) => formatMoney({ amount, currency: "INR" });

function YearPicker({ today, year, onChange }: { today: string; year: number; onChange: (y: number) => void }) {
  const now = Number(financialYear(today).from.slice(0, 4));
  return (
    <SelectField
      label="Financial year"
      className="w-40"
      value={String(year)}
      onChange={(e) => onChange(Number(e.target.value))}
      options={[now, now - 1, now - 2].map((y) => ({ value: String(y), label: financialYear(today, y).label }))}
    />
  );
}

function Totals({ rows }: { rows: Income["rows"] }) {
  return (
    <ul aria-label="Totals by currency" className="grid gap-1 text-[13px] text-ac-fg">
      {incomeTotals(rows).map((t) => (
        <li key={t.currency}>
          {`${t.currency}: ${formatMoney({ amount: t.approved, currency: t.currency })} earned from approved hours; ${formatMoney({ amount: t.pending, currency: t.currency })} waiting for approval.`}
        </li>
      ))}
    </ul>
  );
}

function IncomeTable({ label, first, groups, detail }: { label: string; first: string; groups: IncomeGroup[]; detail?: string }) {
  return (
    <ScrollRegion label={`${label}, scrollable`}>
      <table aria-label={label} className="w-full min-w-[640px] border-collapse text-[13px]">
        <thead className="bg-ac-surface-2">
          <tr>
            {[first, ...(detail ? [detail] : []), "Approved hours", "Income", "Waiting hours", "Waiting income"].map((h) => (
              <th key={h} scope="col" className={thClass}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ac-border">
          {groups.map((g) => (
            <tr key={g.key}>
              <td className={cn(tdClass, "font-medium text-ac-fg")}>{g.label}</td>
              {detail && <td className={tdClass}>{g.detail}</td>}
              <td className={tdClass}>{hours(g.approvedHours)}</td>
              <td className={tdClass}>{formatMoney({ amount: g.approved, currency: g.currency })}</td>
              <td className={tdClass}>{hours(g.pendingHours)}</td>
              <td className={tdClass}>{formatMoney({ amount: g.pending, currency: g.currency })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

/** One project's income by month (D-26 (8)), on the project's page. */
export function ProjectIncome({ api, projectId, today }: { api: ApiClient; projectId: string; today: string }) {
  const [year, setYear] = useState(() => Number(financialYear(today).from.slice(0, 4)));
  const fy = financialYear(today, year);
  const [state, reload] = useLoad(() => getProjectIncome(api, projectId, fy.from, fy.to), [api, projectId, fy.from, fy.to]);
  const claims = state.kind === "ok" ? state.data.expenses : [];
  return (
    <section aria-labelledby="income-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ac-border px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="income-h" className="text-[15px] font-semibold text-ac-fg">
            Income
          </h2>
          <p className="text-[13px] text-ac-muted">Approved hours times the rate in force each day. Each currency is kept apart. No invoices are made.</p>
        </div>
        <YearPicker today={today} year={year} onChange={setYear} />
      </div>
      <div className="grid gap-4 p-5">
        {state.kind === "loading" ? (
          <LoadingRows rows={2} label="Loading income" />
        ) : state.kind !== "ok" ? (
          <ErrorState message={state.kind === "forbidden" ? "Income needs billing access for all branches." : failMessage(state)} onRetry={reload} />
        ) : state.data.rows.length === 0 ? (
          <div className="-mx-5 -mt-[21px] -mb-5">
            <EmptyState inCard title={`No income in ${fy.label}`}>Approved hours on billable assignments with a rate earn income.</EmptyState>
          </div>
        ) : (
          <>
            <IncomeTable label="Income by month" first="Month" groups={groupIncome(state.data.rows, "month")} />
            <Totals rows={state.data.rows} />
          </>
        )}
        {claims.length > 0 && <ClaimsLine claims={claims} />}
      </div>
    </section>
  );
}

function ClaimsLine({ claims }: { claims: readonly Expense[] }) {
  const sum = (k: "verified" | "waiting") => (claims.reduce((n, c) => n + Math.round(Number(c[k]) * 100), 0) / 100).toFixed(2);
  return <p className="text-[13px] text-ac-muted">{`Billable expense claims, shown apart and never added: ${rupees(sum("verified"))} verified, ${rupees(sum("waiting"))} waiting.`}</p>;
}

const SHOW: { value: IncomeBy; label: string; table: string; first: string; detail?: string }[] = [
  { value: "row", label: "Month and project", table: "Income by month and project", first: "Month", detail: "Project" },
  { value: "client", label: "Client", table: "Income by client", first: "Client" },
  { value: "project", label: "Project", table: "Income by project", first: "Project", detail: "Client" },
  { value: "month", label: "Month", table: "Income by month", first: "Month" },
];

/** The company's income by client, project and month, with export (D-26 (8)). */
export function IncomeView({
  api,
  today,
  canExport,
  openUrl = (url) => window.location.assign(url),
}: {
  api: ApiClient;
  today: string;
  canExport: boolean;
  openUrl?: (url: string) => void;
}) {
  const [year, setYear] = useState(() => Number(financialYear(today).from.slice(0, 4)));
  const [by, setBy] = useState<IncomeBy>("row");
  const fy = financialYear(today, year);
  const [state, reload] = useLoad(() => getIncome(api, fy.from, fy.to), [api, fy.from, fy.to]);
  // PRJ-008: billable work without a rate is a warning, never a silent zero.
  const [missing] = useLoad(() => missingRates(api, today), [api, today]);
  const unpriced = missing.kind === "ok" ? missing.data.data.length : 0;
  const show = SHOW.find((s) => s.value === by)!;
  return (
    <div className="grid gap-4">
      <section aria-labelledby="income-all-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-ac-border px-5 py-4">
          <div className="grid gap-0.5">
            <h2 id="income-all-h" className="text-[15px] font-semibold text-ac-fg">
              Income from timesheet hours
            </h2>
            <p className="text-[13px] text-ac-muted">Approved hours times the rate in force each day; hours waiting for approval apart. Each currency is kept apart. No invoices are made.</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <YearPicker today={today} year={year} onChange={setYear} />
            <SelectField label="Show by" className="w-48" value={by} onChange={(e) => setBy(e.target.value as IncomeBy)} options={SHOW.map(({ value, label }) => ({ value, label }))} />
            {canExport && (
              <ExportFileButton
                api={api}
                start={() => exportReport(api, { report: "project_income", from: fy.from, to: fy.to })}
                openUrl={openUrl}
                disabled={state.kind !== "ok"}
                forbidden="You need the report export permission to export. Ask an administrator."
              />
            )}
          </div>
        </div>
        <div className="grid gap-4 p-5">
          {unpriced > 0 && (
            <p role="status" className="rounded-lg bg-ac-warning-soft px-4 py-3 text-[13px] text-ac-fg">
              {`${unpriced === 1 ? "1 billable assignment has" : `${unpriced} billable assignments have`} no rate today, so their hours earn nothing. Set the rates on each project's page.`}
            </p>
          )}
          {state.kind === "loading" ? (
            <LoadingRows rows={3} label="Loading income" />
          ) : state.kind !== "ok" ? (
            <ErrorState message={state.kind === "forbidden" ? "Income needs billing access for all branches." : failMessage(state)} onRetry={reload} />
          ) : state.data.rows.length === 0 ? (
            <EmptyState title={`No income in ${fy.label}`}>Approved hours on billable assignments with a rate earn income.</EmptyState>
          ) : (
            <>
              <IncomeTable label={show.table} first={show.first} detail={show.detail} groups={groupIncome(state.data.rows, by)} />
              <Totals rows={state.data.rows} />
            </>
          )}
        </div>
      </section>
      {state.kind === "ok" && state.data.expenses.length > 0 && (
        <section aria-labelledby="claims-h" className={cn(cardClass, "min-w-0")}>
          <div className="border-b border-ac-border px-5 py-4">
            <h2 id="claims-h" className="text-[15px] font-semibold text-ac-fg">
              Billable expense claims
            </h2>
            <p className="text-[13px] text-ac-muted">Claims marked billable to a project, in rupees. Shown beside the income, never added to it.</p>
          </div>
          <ScrollRegion label="Billable expense claims, scrollable">
            <table aria-label="Billable expense claims" className="w-full min-w-[560px] border-collapse text-[13px]">
              <thead className="bg-ac-surface-2">
                <tr>
                  {["Client", "Project", "Verified", "Waiting", "Claims"].map((h) => (
                    <th key={h} scope="col" className={thClass}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-ac-border">
                {state.data.expenses.map((x) => (
                  <tr key={x.project.id}>
                    <td className={tdClass}>{x.client.name}</td>
                    <td className={tdClass}>{x.project.name}</td>
                    <td className={tdClass}>{rupees(x.verified)}</td>
                    <td className={tdClass}>{rupees(x.waiting)}</td>
                    <td className={tdClass}>{x.claims}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </section>
      )}
    </div>
  );
}
