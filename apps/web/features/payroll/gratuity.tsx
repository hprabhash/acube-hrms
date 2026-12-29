"use client";
// The employee's gratuity on /loans (IMP-110; Loans.dc.html "Your gratuity" and "Estimate for an
// exit date"; DESIGN_SPEC_LOANS.md). Every figure comes from the API, which uses the engine of
// payroll's liability report (BR-GRT-001 open, provisional): no arithmetic here beyond bar heights.
// Not built: the nominee row (Form F needs document uploads and e-sign).
import { useEffect, useId, useState } from "react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { inputClass, LoadingRows } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { estimateGratuity } from "./payroll-client";
import { Chip, Panel, Row, Segmented } from "./loan-parts";
import { money, paise, shortMonth } from "./payroll-logic";
import { plainSource } from "@/lib/plain-source";

export type MyGratuity = Schemas["MyGratuity"];
type Estimate = Schemas["GratuityEstimate"];

const day = (d: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
const month = (d: string) => shortMonth(d.slice(0, 7));
const years = (n: number) => `${n} year${n === 1 ? "" : "s"}`;
export const serviceWords = (y: number, m: number) => [y && years(y), m && `${m} month${m === 1 ? "" : "s"}`].filter(Boolean).join(" ") || "less than a month";
const addYears = (d: string, n: number) => `${Number(d.slice(0, 4)) + n}${d.slice(4)}`;
const lakhs = (v: string) => (paise(v) === 0n ? "₹0" : `₹${(Number(paise(v)) / 1e7).toFixed(2)}L`);
const formula = (wages: string, y: number) => `15 ÷ 26 × ${money(wages)} wages × ${years(y)}`;

export function GratuityPanel({ state }: { state: { kind: "loading" } | Result<MyGratuity> }) {
  if (state.kind === "loading")
    return (
      <Panel id="gratuity-h" title="Your gratuity">
        {/* UX-F-044: a placeholder of the rows, not a line of text. */}
        <div className="px-[18px] py-4">
          <LoadingRows rows={2} label="Loading your gratuity" />
        </div>
      </Panel>
    );
  if (state.kind !== "ok")
    return (
      <Panel id="gratuity-h" title="Your gratuity">
        <p role="alert" className="px-[18px] py-6 text-[13px] text-ac-error">
          {state.kind === "conflict" && state.code === "no_employee_record" ? "Gratuity needs an employee record, and your account has none." : failMessage(state)}
        </p>
      </Panel>
    );
  const g = state.data;
  const r = g.rule;
  const scale = Math.max(r.minYears + 2, g.yearsCounted + 2);
  const served = g.serviceYears * 12 + g.serviceMonths;
  const next = Math.max(g.yearsCounted + 1, r.minYears + 1);
  const milestones: { label: string; sub: string; done: boolean }[] = [
    { label: "Joined", sub: month(g.joiningDate), done: true },
    { label: `Eligible · ${r.minYears} yrs`, sub: month(g.eligibleFrom), done: g.eligible },
    { label: `${next} years`, sub: month(addYears(g.joiningDate, next)), done: served >= next * 12 },
  ];
  const points = [{ label: "Today", value: g.accrued, now: true }, ...g.projection.map((p) => ({ label: `${p.years} yrs`, value: p.payable, now: false }))];
  const top = points.reduce((m, p) => (paise(p.value) > m ? paise(p.value) : m), 1n);

  return (
    <Panel
      id="gratuity-h"
      title="Your gratuity"
      sub={`Earned so far, as of ${day(g.asOf)}`}
      side={<Chip tone={g.eligible ? "ok" : "warn"}>{g.eligible ? "Eligible" : `From ${month(g.eligibleFrom)}`}</Chip>}
    >
      <div className="grid gap-4 px-[18px] py-4">
        {!g.wages ? (
          <p className="text-[13px] text-ac-muted">Gratuity figures appear once payroll records your salary.</p>
        ) : (
          <>
            <div className="grid gap-1">
              <p className="text-[30px] leading-tight font-bold text-ac-fg tabular-nums">{money(g.accrued)}</p>
              <p className="text-[12px] text-ac-muted">{formula(g.wages, g.yearsCounted)}</p>
              {!g.eligible && (
                <p className="text-[12px] text-ac-fg-2">
                  {`Payable after ${years(r.minYears)} of service, from ${day(g.eligibleFrom)}. Until then this is what has accrued.`}
                </p>
              )}
            </div>
            <div className="grid gap-2">
              <div className="relative h-1.5 rounded-full bg-ac-surface-2">
                <div className="h-full rounded-full bg-ac-primary transition-[width] duration-(--duration-slow) ease-(--ease-out) motion-reduce:transition-none" style={{ width: `${Math.min(100, (served / (scale * 12)) * 100)}%` }} />
              </div>
              <ol aria-label="Service milestones" className="grid grid-cols-3 gap-2">
                {milestones.map((m, i) => (
                  <li key={m.label} className={cn("grid gap-0.5", i === 1 ? "text-center" : i === 2 ? "text-right" : "text-left")}>
                    <span className="text-[11.5px] font-semibold text-ac-fg">
                      <span aria-hidden="true" className={cn("mr-1 inline-block size-2 rounded-full border-2 border-ac-primary align-middle", m.done && "bg-ac-primary")} />
                      {m.label}
                    </span>
                    <span className="text-[10.5px] text-ac-muted">{m.sub}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="grid gap-3 rounded-xl bg-ac-surface-2 px-4 py-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12.5px]">
                <span className="text-ac-fg-2">If you stay on your current wages</span>
                <span className="font-semibold text-ac-success">{`+${money(g.perYear)} a year`}</span>
              </div>
              <ul aria-label="Gratuity if you stay" className="flex h-[150px] items-end justify-around gap-3">
                {points.map((p) => (
                  <li key={p.label} className="flex h-full w-full max-w-9 flex-col items-center justify-end gap-1">
                    <span className="text-[11px] font-semibold whitespace-nowrap text-ac-fg tabular-nums">{lakhs(p.value)}</span>
                    <span
                      aria-hidden="true"
                      className={cn("w-full rounded-t-md", p.now ? "bg-ac-primary" : "border border-dashed border-ac-primary bg-ac-primary/25")}
                      style={{ height: `${Math.max(4, Number((paise(p.value) * 100n) / top))}px` }}
                    />
                    <span className="text-[11px] whitespace-nowrap text-ac-muted">{p.label}</span>
                  </li>
                ))}
              </ul>
              {!g.eligible && (
                <p className="text-[11.5px] text-ac-muted">{`Nothing is payable before ${years(r.minYears)} of service. Today shows what has built up so far.`}</p>
              )}
            </div>
          </>
        )}
        <p className="text-[11.5px] text-ac-muted">Provisional rule ({plainSource(r.source)}); an estimate, not a payout statement.</p>
      </div>
    </Panel>
  );
}

const RUPEES = /^\d{1,10}(\.\d{1,2})?$/;

export function GratuityEstimator({ api, gratuity }: { api: ApiClient; gratuity: MyGratuity }) {
  const [fixed, setFixed] = useState(false);
  const [wages, setWages] = useState(gratuity.wages ?? "");
  const [exit, setExit] = useState(gratuity.asOf);
  const [res, setRes] = useState<{ key: string; est?: Estimate; fail?: Fail } | null>(null);
  const wagesId = useId();
  const exitId = useId();
  const joinId = useId();
  const valid = RUPEES.test(wages.trim()) && /^\d{4}-\d{2}-\d{2}$/.test(exit);
  const key = `${fixed}:${wages}:${exit}`;

  useEffect(() => {
    if (!valid) return;
    let live = true;
    const t = setTimeout(() => {
      void estimateGratuity(api, exit, wages.trim(), fixed).then((r) => {
        if (!live) return;
        if (r.kind === "ok") setRes({ key, est: r.data });
        else if (r.kind === "signed_out") goToSignIn();
        else setRes({ key, fail: r });
      });
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [api, exit, wages, fixed, valid, key]);

  const now = res && res.key === key ? res : null;
  const est = now?.est;
  const datesBad = now?.fail?.kind === "invalid" && "exitDate" in now.fail.fields;
  const r = gratuity.rule;

  return (
    <Panel id="gratuity-est-h" title="Estimate for an exit date" sub="Try a different exit date or wages.">
      <div className="grid gap-3.5 px-5 py-[18px]">
        <Segmented
          label="Employment type"
          value={fixed ? "fixed" : "permanent"}
          options={[
            ["permanent", "Permanent"],
            ["fixed", "Fixed-term"],
          ]}
          onChange={(v) => setFixed(v === "fixed")}
        />
        <div className="grid gap-1.5">
          <label htmlFor={wagesId} className="text-[12.5px] font-medium text-ac-fg-2">
            Last drawn wages (monthly)
          </label>
          <span className="relative">
            <span aria-hidden="true" className="absolute top-1/2 left-3 -translate-y-1/2 text-[13px] text-ac-muted">
              ₹
            </span>
            <input id={wagesId} inputMode="decimal" value={wages} onChange={(e) => setWages(e.target.value)} className={cn(inputClass, "h-9 pl-7 tabular-nums")} />
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="grid gap-1.5">
            <label htmlFor={joinId} className="text-[12.5px] font-medium text-ac-fg-2">
              Date of joining
            </label>
            <input id={joinId} type="date" value={gratuity.joiningDate} readOnly className={cn(inputClass, "h-9 bg-ac-surface-2")} />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={exitId} className="text-[12.5px] font-medium text-ac-fg-2">
              Exit date
            </label>
            <input id={exitId} type="date" value={exit} onChange={(e) => setExit(e.target.value)} className={cn(inputClass, "h-9")} />
          </div>
        </div>
        <div aria-live="polite" className={cn("grid gap-1 rounded-[10px] px-4 py-3", est?.eligible ? "bg-ac-primary-soft" : "bg-ac-surface-2")}>
          {now?.fail && !datesBad ? (
            <p role="alert" className="text-[12.5px] text-ac-error">
              {now.fail.kind === "invalid" ? "Enter monthly wages more than zero." : failMessage(now.fail)}
            </p>
          ) : (
            <>
              <p className={cn("text-[12px] font-semibold", est?.eligible ? "text-ac-primary-soft-fg" : "text-ac-muted")}>
                {datesBad ? "Check the dates" : !est ? "Estimated gratuity" : est.eligible ? "Estimated gratuity" : `Not yet eligible · needs ${years(est.needYears)} of continuous service`}
              </p>
              <p className="text-[24px] leading-tight font-semibold text-ac-fg tabular-nums">{est && !datesBad ? money(est.payable) : "—"}</p>
              <p className="text-[12px] text-ac-fg-2">
                {datesBad ? "The exit date must be after the joining date" : est ? `${formula(est.wages, est.yearsCounted)}${est.capped ? " (capped)" : ""}` : valid ? "Working it out…" : "Enter wages and an exit date"}
              </p>
            </>
          )}
        </div>
        <dl className="grid gap-1.5 text-[13px]">
          <Row k="Service" v={est && !datesBad ? serviceWords(est.serviceYears, est.serviceMonths) : "—"} />
          <Row k="Counted as" v={est && !datesBad ? years(est.yearsCounted) : "—"} />
          <Row
            k="Eligible from"
            v={
              est && !datesBad ? (
                <span className={cn(est.eligible && "text-ac-success")}>{`${day(addYears(est.joiningDate, est.needYears))} (after ${years(est.needYears)})`}</span>
              ) : (
                "—"
              )
            }
          />
        </dl>
        <details className="text-[12.5px] text-ac-fg-2">
          <summary className="cursor-pointer font-medium text-ac-fg outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50">How gratuity is worked out</summary>
          <p className="mt-2">
            {`Permanent staff qualify after ${years(r.minYears)} of continuous service and fixed-term staff after ${years(r.fixedTermMinYears)}; service over six months in the final year counts as a full year. Gratuity is 15 ÷ 26 of monthly wages under the Code (excluded pay above half of total pay is added back) for each year counted, capped at ${money(r.ceiling)}. These are provisional rules awaiting approval; this is an estimate, not a payout statement.`}
          </p>
        </details>
      </div>
    </Panel>
  );
}
