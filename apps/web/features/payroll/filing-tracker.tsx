"use client";
// Payroll › Statutory filings, the filing tracker (Z-28e; KL-157, KL-156 F3; Statutory.dc.html "Statutory
// filings": KPIs, Due / Filed / All, the Authority filter, the filings table with a due date, amount
// and status). The filings come from the tax year's approved payroll runs; the due dates are the
// statutory rule family filing_due, provisional until the payroll adviser confirms them (D-10).
// Payroll marks each filed with the number the authority gave (a TDS deposit's BSR code too).
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createApiClient, type ApiClient } from "@acube/api-client";
import { Busy, cardClass, buttonClass, EmptyState, ErrorState, FormDialog, LoadingRows, TextField } from "@/components/app/kit";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { failMessage, type Result } from "@/lib/api-result";
import { goToSignIn } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { cn } from "@/lib/utils";
import { Calendar, Landmark } from "lucide-react";
import { saveFile } from "@/lib/save-file";
import { FilterMenu, type FilterValue } from "@/components/app/filter-menu";
import { SortMenu, sortRows, type SortKey, type SortValue } from "@/components/app/sort-menu";
import { dayWords } from "@/features/exits/exits-logic";
import { money } from "./payroll-logic";
import { Kpi, Kpis } from "./payroll-reports";
import {
  checkFiling,
  complianceFileName,
  complianceIcs,
  filingBody,
  filingStatus,
  listFilings,
  recordFiling,
  referenceLabel,
  removeFilingRecord,
  taxYearStart,
  type FilingList,
  type FilingValues,
  type StatutoryFiling,
  type Tone,
} from "./filing-tracker-client";
import { plainSource } from "@/lib/plain-source";

type Tab = "due" | "filed" | "all";
const TABS: [Tab, string][] = [
  ["due", "Due"],
  ["filed", "Filed"],
  ["all", "All"],
];
const TONE: Record<Tone, string> = {
  success: "bg-ac-success-soft",
  warn: "bg-ac-warning-soft",
  error: "bg-ac-error-soft",
  neutral: "bg-ac-surface-2",
};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayMonth = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;
const sumRupees = (xs: string[]) => (xs.reduce((s, x) => s + Math.round(Number(x) * 100), 0) / 100).toFixed(2);

const FILING_SORTS = [
  { value: "due", label: "Due date" },
  { value: "name", label: "Filing" },
  { value: "authority", label: "Authority" },
  { value: "amount", label: "Amount" },
  { value: "status", label: "Status" },
];
/** Status sorts by what needs doing first: overdue, then due, then filed; the due date breaks ties. */
const filingSortKeys = (today: string): Record<string, SortKey<StatutoryFiling>> => ({
  due: (f) => f.dueDate,
  name: (f) => f.name,
  authority: (f) => f.authority,
  amount: (f) => (f.deducted ? Number(f.deducted) : null),
  status: (f) => (f.record ? 2 : f.dueDate < today ? 0 : 1),
});

/** The tracker, and with `side` the page's two columns (Statutory.dc.html .np21, L1040; UX-D-037):
 * the filings left, and on the right `side` above "This month's challans" from the same filings,
 * one column below 1100px. */
export function FilingTracker({ api, today, canRecord, side }: { api: ApiClient; today: string; canRecord: boolean; side?: ReactNode }) {
  const [state, setState] = useState<Result<FilingList> | null>(null);
  const load = useCallback(
    () =>
      listFilings(api, taxYearStart(today)).then((r) => {
        if (r.kind === "signed_out") return goToSignIn();
        setState(r);
      }),
    [api, today],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const tracker = <Tracker state={state} reload={load} today={today} canRecord={canRecord} api={api} />;
  if (!side) return tracker;
  return (
    <div className="grid items-start gap-5 min-[1100px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div className="grid min-w-0 gap-5">{tracker}</div>
      <div className="grid min-w-0 gap-5">
        {side}
        <ChallansCard filings={state === null ? "loading" : state.kind === "ok" ? state.data.filings : null} today={today} />
      </div>
    </div>
  );
}

/** "This month's challans" (Statutory.dc.html L1341, L2264; UX-D-037): the latest wage month's
 * payments up to today, each with what the approved runs deducted and whether it is paid. The
 * design's member counts are not in the filings and are not drawn. */
export function ChallansCard({ filings, today }: { filings: readonly StatutoryFiling[] | "loading" | null; today: string }) {
  const months = Array.isArray(filings) ? [...new Set(filings.filter((f) => /^\d{4}-\d{2}$/.test(f.period) && f.period <= today.slice(0, 7)).map((f) => f.period))].sort() : [];
  const month = months.at(-1);
  const rows = Array.isArray(filings) && month ? filings.filter((f) => f.period === month) : [];
  return (
    <section aria-labelledby="challans-h" className={cn(cardClass, "grid gap-3.5 px-5 py-4")}>
      <div className="flex items-baseline gap-2">
        <h2 id="challans-h" className="flex-1 text-[15px] font-semibold text-ac-fg">
          {"This month's challans"}
        </h2>
        {rows[0] && <span className="text-[12px] text-ac-muted">{rows[0].periodLabel}</span>}
      </div>
      {filings === "loading" ? (
        <LoadingRows rows={3} label="Loading challans" />
      ) : filings === null ? (
        <p className="text-[13px] text-ac-muted">The challans could not be read; the filings beside say why.</p>
      ) : rows.length === 0 ? (
        <p className="text-[13px] text-ac-muted">No challans yet. They appear when a payroll run of the tax year is approved.</p>
      ) : (
        <ul aria-label={`Challans, ${rows[0]!.periodLabel}`} className="grid">
          {rows.map((f) => (
            <li key={`${f.kind}-${f.period}`} className="flex items-center gap-3 border-b border-ac-border py-2.5 text-[13px] last:border-b-0 last:pb-0">
              <span className="grid min-w-0 flex-1">
                <span className="font-semibold break-words text-ac-fg">{f.name}</span>
                <span className="text-[12px] text-ac-muted">
                  {f.authority} · {f.record ? `Paid ${dayWords(f.record.filedOn)}` : `Due ${dayWords(f.dueDate)}`}
                </span>
              </span>
              <span className="font-semibold text-ac-fg tabular-nums">{f.deducted ? money(f.deducted) : "—"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Tracker({
  api,
  state,
  reload: load,
  today,
  canRecord,
}: {
  api: ApiClient;
  state: Result<FilingList> | null;
  reload: () => Promise<unknown>;
  today: string;
  canRecord: boolean;
}) {

  const [tab, setTab] = useState<Tab>("due");
  // UX-D-036: the authority filter is the kit's Filter menu, left of the status segment.
  const [filters, setFilters] = useState<FilterValue>({});
  // UX-D-036: Sort over the year's filings (one answer), by due date first as the API sends them.
  const [sort, setSort] = useState<SortValue>({ by: "due", dir: "asc" });
  const [marking, setMarking] = useState<StatutoryFiling | null>(null);
  const [removing, setRemoving] = useState<StatutoryFiling | null>(null);


  if (!state) return <LoadingRows label="Loading filings" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={() => void load()} />;
  const all = state.data.filings;
  const month = today.slice(0, 7);
  const open = all.filter((f) => !f.record);
  const soon = open.filter((f) => f.dueDate >= today && f.dueDate <= addDays(today, 7));
  const thisMonth = open.filter((f) => f.dueDate.slice(0, 7) === month);
  const filed = all.filter((f) => f.record);
  const onTime = filed.filter((f) => f.record && f.record.filedOn <= f.dueDate);
  const paid = filed.filter((f) => f.record?.filedOn.slice(0, 7) === month && f.record.paid).map((f) => f.record?.paid ?? "0");
  const authorities = [...new Set(all.map((f) => f.authority))].sort();
  const shown = sortRows(
    all.filter((f) => (tab === "all" || (tab === "filed") === !!f.record) && (!filters.authority?.length || filters.authority.includes(f.authority))),
    sort,
    filingSortKeys(today),
  );
  const counts: Record<Tab, number> = { due: open.length, filed: filed.length, all: all.length };

  return (
    <section aria-labelledby="tracker-h" className="grid min-w-0 gap-4">
      <h2 id="tracker-h" className="sr-only">
        Filing tracker
      </h2>
      <Kpis label="Filings at a glance" stats className="grid-cols-1 sm:grid-cols-2">
        <Kpi label="Due in 7 days" value={soon.length} tone={soon.length > 0 ? "error" : undefined} detail={soon[0] ? `${soon[0].name} · ${dayMonth(soon[0].dueDate)}` : "Nothing due this week"} />
        <Kpi label="Due this month" value={thisMonth.length} detail={thisMonth.length ? thisMonth.map((f) => f.name).join(", ") : "Nothing else due this month"} />
        <Kpi
          label="Filed on time (tax year)"
          value={filed.length ? `${Math.round((onTime.length * 100) / filed.length)}%` : "—"}
          detail={filed.length ? `${onTime.length} of ${filed.length} filings` : "Nothing marked filed yet"}
          tone={filed.length && onTime.length === filed.length ? "success" : undefined}
        />
        <Kpi label="Paid this month" value={money(sumRupees(paid))} detail="Amounts recorded with the filings" />
      </Kpis>
      <section className={cn(cardClass, "overflow-hidden")} aria-labelledby="filings-h">
        <div className="grid gap-3 border-b border-ac-border px-5 py-4">
          <div className="grid gap-1">
            <h3 id="filings-h" className="text-[15px] font-semibold text-ac-fg">
              Filings, tax year {state.data.taxYear}
            </h3>
            <p className="text-[12.5px] text-ac-muted">
              {state.data.provisional ? "Provisional due dates. The payroll adviser confirms them in Payroll › Statutory rules." : "Due dates your payroll adviser confirmed."}
            </p>
            <details className="text-[12.5px] text-ac-muted">
              <summary className="w-fit cursor-pointer rounded font-medium text-ac-link outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">Where these dates come from</summary>
              <p className="mt-1">{plainSource(state.data.source)}.</p>
            </details>
            {state.data.ptDueUnset && (
              // UX-D-038 (D-80 (10)): PT due dates start empty per state; Karnataka keeps s.6A.
              <p className="text-[12.5px] text-ac-warning">
                {`Professional tax due dates for ${state.data.ptDueUnset} are not set, so its statements are not listed. Set them in Payroll › Statutory rules › Due dates.`}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
            <FilterMenu
              fields={[
                {
                  id: "authority",
                  label: "Authority",
                  icon: Landmark,
                  options: authorities.map((a) => ({ value: a, label: a, count: all.filter((f) => f.authority === a).length })),
                },
              ]}
              value={filters}
              onChange={setFilters}
            />
            <SortMenu options={FILING_SORTS} value={sort} onChange={setSort} />
            </div>
            <Tabs tab={tab} counts={counts} onPick={setTab} />
          </div>
        </div>
        <div id="filings-panel" role="tabpanel" aria-labelledby={`filings-tab-${tab}`}>
          {shown.length === 0 ? (
            <div>
              <EmptyState inCard title={tab === "filed" ? "Nothing marked filed" : "Nothing to show"}>
                Filings appear when a payroll run of the tax year is approved.
              </EmptyState>
            </div>
          ) : (
            <ScrollRegion label="Filings table">
              <table aria-label="Filings" className="w-full min-w-[600px] border-collapse text-[13px]">
                <thead>
                  <tr>
                    {["Filing", "Due date", "Amount", "Status"].map((h) => (
                      <th key={h} scope="col" className={cn(thClass, h === "Amount" && "text-right")}>
                        {h}
                      </th>
                    ))}
                    {canRecord && (
                      <th scope="col" className={cn(thClass, "text-right")}>
                        <span className="sr-only">Actions</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((f) => {
                    const st = filingStatus(f, today);
                    return (
                      <tr key={`${f.kind}-${f.period}`}>
                        <td className={tdClass}>
                          <span className="block font-medium text-ac-fg">{f.name}</span>
                          <span className="text-[12px] text-ac-muted">{`${f.authority} · ${f.periodLabel}`}</span>
                        </td>
                        <td className={cn(tdClass, "whitespace-nowrap")}>{dayWords(f.dueDate)}</td>
                        <td className={cn(tdClass, "text-right tabular-nums")}>{f.deducted ? money(f.deducted) : "—"}</td>
                        <td className={tdClass}>
                          <span className={cn("rounded-full px-2 py-0.5 text-[12px] font-medium whitespace-nowrap text-ac-fg", TONE[st.tone])}>{st.words}</span>
                          {f.record && <span className="mt-1 block text-[12px] text-ac-muted">{`${referenceLabel(f.kind)} ${f.record.reference}`}</span>}
                        </td>
                        {canRecord && (
                          <td className={cn(tdClass, "text-right")}>
                            <div className="flex flex-wrap justify-end gap-2">
                              <button type="button" className={buttonClass} aria-label={`${f.record ? "Change the record of" : "Mark filed:"} ${f.name} for ${f.periodLabel}`} onClick={() => setMarking(f)}>
                                {f.record ? "Change" : "Mark filed"}
                              </button>
                              {f.record && (
                                <button type="button" className={buttonClass} aria-label={`Remove the record of ${f.name} for ${f.periodLabel}`} onClick={() => setRemoving(f)}>
                                  Remove
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollRegion>
          )}
        </div>
      </section>
      {marking && (
        <MarkFiled
          api={api}
          filing={marking}
          today={today}
          onClose={() => setMarking(null)}
          onSaved={(words) => {
            setMarking(null);
            toasts.success({ title: "Marked filed", description: words });
            void load();
          }}
        />
      )}
      {removing && (
        <RemoveRecord
          api={api}
          filing={removing}
          onClose={() => setRemoving(null)}
          onRemoved={(words) => {
            setRemoving(null);
            toasts.success({ title: "Filing record removed", description: words });
            void load();
          }}
        />
      )}
    </section>
  );
}

function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

function Tabs({ tab, counts, onPick }: { tab: Tab; counts: Record<Tab, number>; onPick: (t: Tab) => void }) {
  const refs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  function onKey(e: KeyboardEvent) {
    const i = TABS.findIndex(([t]) => t === tab);
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = TABS[(i + step + TABS.length) % TABS.length]![0];
    onPick(next);
    refs.current[next]?.focus();
  }
  return (
    // UX-D-036 (Statutory.dc.html L1043-1065): the design's .tseg segment.
    <div role="tablist" aria-label="Filings" className="flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5" onKeyDown={onKey}>
      {TABS.map(([t, label]) => {
        const on = t === tab;
        return (
          <button
            key={t}
            ref={(el) => {
              refs.current[t] = el;
            }}
            id={`filings-tab-${t}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls="filings-panel"
            tabIndex={on ? 0 : -1}
            onClick={() => onPick(t)}
            className={cn(
              "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
              on ? "bg-ac-card font-semibold text-ac-fg shadow-xs" : "text-ac-fg-2 hover:text-ac-fg",
            )}
          >
            {label}
            <span className="text-[11px] text-ac-muted tabular-nums">{counts[t]}</span>
          </button>
        );
      })}
    </div>
  );
}

function MarkFiled({
  api,
  filing: f,
  today,
  onClose,
  onSaved,
}: {
  api: ApiClient;
  filing: StatutoryFiling;
  today: string;
  onClose: () => void;
  onSaved: (words: string) => void;
}) {
  const [v, setV] = useState<FilingValues>(() => ({
    filedOn: f.record?.filedOn ?? today,
    reference: f.record?.reference ?? "",
    bsrCode: f.record?.bsrCode ?? "",
    paid: f.record?.paid ?? f.deducted ?? "",
    note: f.record?.note ?? "",
  }));
  const [errors, setErrors] = useState<Partial<Record<keyof FilingValues, string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: keyof FilingValues) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const label = useMemo(() => referenceLabel(f.kind), [f.kind]);

  async function save() {
    const bad = checkFiling(f.kind, v, today);
    setErrors(bad);
    if (Object.keys(bad).length) return;
    setBusy(true);
    setProblem(null);
    const r = await recordFiling(api, f.kind, f.period, filingBody(f.kind, v));
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onSaved(`${f.name} for ${f.periodLabel} marked filed.`);
    if (r.kind === "invalid") {
      setErrors({
        filedOn: r.fields.filedOn ? "Enter a day on or before today." : undefined,
        reference: r.fields.reference ? "Enter the number as the authority gave it: letters, digits, / and -." : undefined,
        bsrCode: r.fields.bsrCode ? "Enter the bank's 7-digit BSR code." : undefined,
      });
      return;
    }
    setProblem(r.kind === "not_found" ? "This filing is no longer in the tax year's payroll. Reload the page." : failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Mark ${f.name} filed`}
      description={`${f.periodLabel} · ${f.authority} · due ${dayWords(f.dueDate)}`}
      submitLabel="Mark filed"
      busy={busy}
      problem={problem}
      onSubmit={() => void save()}
    >
      <TextField label="Filed on" type="date" value={v.filedOn} max={today} onChange={set("filedOn")} error={errors.filedOn} />
      <TextField label={label} value={v.reference} onChange={set("reference")} error={errors.reference} autoComplete="off" />
      {f.kind === "tds_deposit" && (
        <TextField label="BSR code" inputMode="numeric" value={v.bsrCode} onChange={set("bsrCode")} error={errors.bsrCode} hint="The bank's code on the challan; Form 130 Part B prints it." />
      )}
      <TextField label="Amount paid (₹)" inputMode="decimal" value={v.paid} onChange={set("paid")} error={errors.paid} />
      <TextField label="Note" value={v.note} onChange={set("note")} error={errors.note} />
    </FormDialog>
  );
}

function RemoveRecord({ api, filing: f, onClose, onRemoved }: { api: ApiClient; filing: StatutoryFiling; onClose: () => void; onRemoved: (words: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function remove() {
    setBusy(true);
    const r = await removeFilingRecord(api, f.kind, f.period);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" || r.kind === "not_found") return onRemoved(`The record of ${f.name} for ${f.periodLabel} was removed; it shows as due again.`);
    setProblem(failMessage(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Remove the record of ${f.name}?`}
      description={`${f.periodLabel}: the filing shows as due again. The removal is recorded in the audit log.`}
      submitLabel="Remove the record"
      tone="danger"
      busy={busy}
      problem={problem}
      onSubmit={() => void remove()}
    >
      <span />
    </FormDialog>
  );
}

export function FilingTrackerScreen({ csrfToken, today, canRecord, side }: { csrfToken: string; today: string; canRecord: boolean; side?: ReactNode }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <FilingTracker api={api} today={today} canRecord={canRecord} side={side} />;
}

/** UX-D-038 (Statutory.dc.html L2256, lucide calendar; D-80 (10)): the header's "Compliance
 * calendar", the tax year's due dates as an .ics file made in the browser from the tracker's list. */
export function ComplianceCalendarButton({ api, today }: { api: ApiClient; today: string }) {
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    const r = await listFilings(api, taxYearStart(today));
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") {
      toasts.error({
        title: "Couldn't make the compliance calendar",
        description: r.kind === "forbidden" ? "Only those who export statutory filings for every branch can download it." : failMessage(r),
      });
      return;
    }
    saveFile(complianceFileName(r.data.taxYear), new Blob([complianceIcs(r.data, new Date().toISOString())], { type: "text/calendar;charset=utf-8" }));
    toasts.success({ title: "Compliance calendar downloaded", description: `The ${r.data.taxYear} due dates, to add to your calendar.` });
  }
  return (
    <button type="button" className={buttonClass} disabled={busy} onClick={() => void download()}>
      <Busy busy={busy} label="Making the calendar" icon={Calendar}>
        Compliance calendar
      </Busy>
    </button>
  );
}

export function ComplianceCalendarScreen({ csrfToken, today }: { csrfToken: string; today: string }) {
  const api = useMemo(() => createApiClient({ getCsrfToken: () => csrfToken }), [csrfToken]);
  return <ComplianceCalendarButton api={api} today={today} />;
}
