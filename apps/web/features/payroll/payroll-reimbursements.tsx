"use client";
// Payroll's reimbursements (CLM-001; IMP-113; Reimbursements.dc.html, payroll view;
// DESIGN_SPEC_REIMBURSEMENTS.md): key figures, "To verify" (approved claims, verify or reject
// with a reason, never one's own), "All claims" and "Policy" (the company's claim types, edited by
// settings managers with If-Match, and the suggested set). Salary readers and run managers read;
// salary managers decide. Not built: the design's "Export claims" and "Paid this year" (no API
// source), bulk verify. Project additions: reject (the API needs a reason), the Tax column, the
// period and treatment fields in the edit, and the suggested set. Rules are provisional
// (BR-CLM-001, BR-APR-001 open).
import { useEffect, useState } from "react";
import { Check, Info, Plus } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { buttonClass, cardClass, EmptyState, ErrorState, FormDialog, LoadingRows, PageHeader, primaryClass, SelectField, TextField } from "@/components/app/kit";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ListExportButton } from "@/features/files/list-export";
import { Kpi, Kpis } from "./payroll-reports";
import { addSuggestedClaimTypes, claimTypes, payrollReimbursements, rejectClaim, sendBackClaim, updateClaimType, verifyClaim, type ClaimType, type PayrollClaim } from "./payroll-client";
import { money, paise } from "./payroll-logic";
import type { TabIconName } from "@/components/app/tab-icons";
import {
  ClaimSheet,
  ClaimsTable,
  claimRefusal,
  hasExcess,
  flashToast,
  problemToast,
  ReasonDialog,
  SectionTabs,
  TabPane,
  UNIT_WORDS,
  useOpened,
  type ClaimRow,
  type Flash,
  type RateUnit,
} from "./reimbursement-parts";
import { Busy } from "@/components/app/busy";
import { plainSource } from "@/lib/plain-source";

type List = Schemas["PayrollReimbursements"];
type Types = Schemas["ClaimTypes"];
type Load<T> = { kind: "loading" } | Result<T>;
type Tab = "verify" | "all" | "policy";

const DESCRIPTION = "Verify the claims managers have approved; verified claims are paid with the next payroll run.";

export function PayrollReimbursements({
  api,
  canManage,
  canSettings,
  canReadTypes,
  selfId,
  canExport = false,
}: {
  api: ApiClient;
  /** D-75 (UX-D-041): Export claims, every claim as a private CSV file. */
  canExport?: boolean;
  /** payroll.salary.manage: verify and reject. */
  canManage: boolean;
  /** payroll.settings.manage: edit claim types and add the suggested set. */
  canSettings: boolean;
  /** Settings or salary codes: read the claim types (the API's rule). */
  canReadTypes: boolean;
  selfId: string | null;
}) {
  const [state, setState] = useState<Load<List>>({ kind: "loading" });
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState<Tab>("verify");
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<ClaimRow | null>(null);
  const [excess, setExcess] = useState<ClaimRow | null>(null);
  const [sending, setSending] = useState<ClaimRow | null>(null);
  const sheet = useOpened();

  useEffect(() => {
    let live = true;
    void payrollReimbursements(api).then((r) => {
      if (!live) return;
      if (r.kind === "signed_out") goToSignIn();
      else setState(r);
    });
    return () => {
      live = false;
    };
  }, [api, version]);
  const reload = () => setVersion((n) => n + 1);

  const exportButton = canExport ? <ListExportButton api={api} kind="payrollReimbursements" label="Export claims" ghost /> : undefined;
  const header = <PageHeader title="Reimbursements" description={DESCRIPTION} actions={exportButton} />;
  if (state.kind === "loading")
    return (
      <div className="flex min-w-0 flex-col gap-5">
        {header}
        <LoadingRows rows={5} label="Loading reimbursements" />
      </div>
    );
  if (state.kind !== "ok")
    return (
      <div className="flex min-w-0 flex-col gap-5">
        {header}
        <ErrorState message={failMessage(state)} onRetry={reload} />
      </div>
    );
  const d = state.data;
  const rows: ClaimRow[] = d.claims.map((c: PayrollClaim) => ({ claim: c.claim, employee: c.employee }));
  const toVerify = rows.filter((r) => r.claim.status === "approved");
  const own = (r: ClaimRow) => r.employee?.id === selfId;
  const decides = (r: ClaimRow) => canManage && r.claim.status === "approved" && !own(r);

  const done = (r: ClaimRow) => {
    sheet.close();
    flashToast({ title: `${r.claim.number} verified`, detail: `${r.employee?.name} · ${money(r.claim.value)} is paid with the next payroll run.` });
    reload();
  };
  async function verify(r: ClaimRow) {
    // An excess over the business limit is paid only with a reason (Z-26a; D-18 (1)).
    if (hasExcess(r.claim)) return void (sheet.close(), setExcess(r));
    setBusy(r.claim.id);
    const res = await verifyClaim(api, r.claim.id);
    setBusy(null);
    if (res.kind === "ok") done(r);
    else if (res.kind === "signed_out") goToSignIn();
    else problemToast(claimRefusal(res), "Couldn't verify the claim");
  }

  const decisions = (r: ClaimRow) =>
    decides(r) ? (
      <>
        <button type="button" aria-label={`Send back ${r.claim.number}`} className={cn(buttonClass, "h-8")} disabled={busy !== null} onClick={() => (sheet.close(), setSending(r))}>
          Send back
        </button>
        <button type="button" aria-label={`Reject ${r.claim.number}`} className={cn(buttonClass, "h-8")} disabled={busy !== null} onClick={() => (sheet.close(), setRejecting(r))}>
          Reject
        </button>
        <button type="button" aria-label={`Verify ${r.claim.number}`} className={cn(primaryClass, "h-8")} disabled={busy !== null} onClick={() => void verify(r)}>
          <Busy busy={Boolean(busy === r.claim.id)} label="Verifying…">
            Verify
          </Busy>
        </button>
      </>
    ) : canManage && r.claim.status === "approved" && own(r) ? (
      <span className="text-[12px] text-ac-muted">Your claim</span>
    ) : null;

  const tabs: [Tab, string, TabIconName][] = [
    ["verify", "To verify", "checksq"],
    ["all", "All claims", "claim"],
    ...(canReadTypes ? ([["policy", "Policy", "scale"]] as [Tab, string, TabIconName][]) : []),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Reimbursements"
        description={DESCRIPTION}
        actions={exportButton}
        stats={
          <Kpis label="Reimbursements at a glance" stats inHeader>
            <Kpi label="Waiting for payroll" value={d.toVerify} tone={d.toVerify > 0 ? "warning" : undefined} detail={`${money(d.toVerifyTotal)} approved by managers`} />
            <Kpi label="Verified for payroll" value={money(d.verifiedTotal)} detail="Added to the next payroll run" />
            <Kpi label="Missing bills" value={d.missingBills} tone={d.missingBills > 0 ? "error" : undefined} detail="Open claims without a declared bill" />
          </Kpis>
        }
        tabs={<SectionTabs tabs={tabs} value={tab} onChange={setTab} />}
      />
      <TabPane id={tab}>
        {tab === "verify" && (
          <ClaimsTable
            id="claims-verify"
            title="To verify"
            label="Claims to verify"
            rows={toVerify}
            withEmployee
            actions={decisions}
            onOpen={sheet.open}
            empty={
              <>
                <p className="text-[13px] font-semibold text-ac-fg">No claims to verify</p>
                <p className="mt-1 text-[12.5px] text-ac-muted">Claims appear here once their manager approves them, or straight away when no manager step applies.</p>
              </>
            }
          />
        )}
        {tab === "all" && (
          <ClaimsTable
            id="claims-all"
            title="All claims"
            label="All claims"
            rows={rows}
            withEmployee
            onOpen={sheet.open}
            empty={<p className="text-[13px] text-ac-muted">No one has claimed a reimbursement yet.</p>}
          />
        )}
        {tab === "policy" && <Policy api={api} canSettings={canSettings} onFlash={flashToast} />}
      </TabPane>
      {sheet.row && sheet.opened && (
        <ClaimSheet
          api={api}
          row={sheet.row}
          position={{ index: sheet.opened.index, total: sheet.opened.list.length }}
          onMove={sheet.move}
          onClose={sheet.close}
          actions={
            decides(sheet.row) ? (
              <>
                <button type="button" className={cn(buttonClass, "h-8")} disabled={busy !== null} onClick={() => (setRejecting(sheet.row), sheet.close())}>
                  Reject
                </button>
                <button type="button" className={cn(primaryClass, "h-8")} disabled={busy !== null} onClick={() => void verify(sheet.row!)}>
                  <Busy busy={Boolean(busy)} label="Verifying" icon={Check}>
                    Verify for payroll
                  </Busy>
                </button>
              </>
            ) : undefined
          }
        />
      )}
      {excess && (
        <ReasonDialog
          mode="verify"
          row={excess}
          onClose={() => setExcess(null)}
          send={(reason) => verifyClaim(api, excess.claim.id, reason)}
          onDone={() => {
            done(excess);
            setExcess(null);
          }}
        />
      )}
      {sending && (
        <ReasonDialog
          mode="send_back"
          row={sending}
          onClose={() => setSending(null)}
          send={(note) => sendBackClaim(api, sending.claim.id, note)}
          onDone={() => {
            flashToast({ title: `${sending.claim.number} sent back`, detail: `${sending.employee?.name} sees your note and can claim again.` });
            setSending(null);
            reload();
          }}
        />
      )}
      {rejecting && (
        <ReasonDialog
          row={rejecting}
          onClose={() => setRejecting(null)}
          send={(reason) => rejectClaim(api, rejecting.claim.id, reason)}
          onDone={() => {
            flashToast({ title: `${rejecting.claim.number} rejected`, detail: `${rejecting.employee?.name} sees your reason.` });
            setRejecting(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

// ---- Policy (L1061-1063, L2327-2332) ----

const TAX_WORDS: Record<ClaimType["taxTreatment"], string> = { exempt: "Exempt", old_regime: "Exempt in the old regime", taxable: "Taxable" };
const PERIOD_WORDS: Record<ClaimType["period"], string> = { month: "month", year: "year", none: "" };

export const limitWords = (t: ClaimType) => t.limitNote || (t.limit && t.period !== "none" ? `${money(t.limit)} / ${PERIOD_WORDS[t.period]}` : "Actuals");

function Policy({ api, canSettings, onFlash }: { api: ApiClient; canSettings: boolean; onFlash: (f: Flash) => void }) {
  const [state, setState] = useState<Load<Types>>({ kind: "loading" });
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState<ClaimType | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let live = true;
    void claimTypes(api).then((r) => {
      if (!live) return;
      if (r.kind === "signed_out") goToSignIn();
      else setState(r);
    });
    return () => {
      live = false;
    };
  }, [api, version]);
  const reload = () => setVersion((n) => n + 1);

  if (state.kind === "loading") return <LoadingRows rows={4} label="Loading claim types" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const d = state.data;

  async function addSuggested() {
    setAdding(true);
    const r = await addSuggestedClaimTypes(api);
    setAdding(false);
    if (r.kind === "ok") {
      setState(r);
      onFlash({ title: "Suggested types added", detail: "Review each limit and who approves before people claim." });
    } else if (r.kind === "signed_out") goToSignIn();
    else problemToast(failMessage(r), "Couldn't add the suggested types");
  }

  const suggest =
    canSettings && d.suggested.missing > 0 ? (
      <button type="button" className={cn(d.data.length ? buttonClass : primaryClass)} disabled={adding} onClick={() => void addSuggested()}>
        <Busy busy={adding} label="Adding the suggested types" icon={Plus}>
          {`Add suggested types (${d.suggested.missing})`}
        </Busy>
      </button>
    ) : null;

  const groups: [ClaimType["group"], string, string][] = [
    ["benefit", "Tax-free benefits", "Part of CTC"],
    ["business", "Business expenses", "Paid at actuals"],
  ];

  return (
    <>
      <div role="note" className="flex gap-2.5 rounded-[10px] bg-ac-info-soft px-3.5 py-3 text-[13px] text-ac-fg-2">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-info" />
        <span>
          Tax-free benefits are part of each person&apos;s CTC and are paid only against bills. Business expenses are paid at actuals after the manager approves. A change applies to
          claims submitted afterwards.
        </span>
      </div>
      {d.data.length === 0 ? (
        <EmptyState title="No claim types yet" action={suggest}>
          People can claim once payroll adds claim types. The suggested set is a provisional default to review.
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-[760px] text-[12px] text-ac-muted">{`Provisional defaults · ${plainSource(d.suggested.source)}`}</p>
            {suggest}
          </div>
          {groups.map(([group, title, sub]) => {
            const list = d.data.filter((t) => t.group === group);
            if (!list.length) return null;
            return (
              <section key={group} aria-labelledby={`policy-${group}-h`} className={cn(cardClass, "overflow-hidden shadow-xs")}>
                <div className="flex items-baseline gap-2 px-4 py-3">
                  <h2 id={`policy-${group}-h`} className="text-[15px] font-semibold text-ac-fg">
                    {title}
                  </h2>
                  <span className="text-[12px] text-ac-muted">{sub}</span>
                </div>
                <div className="overflow-x-auto">
                  <table aria-label={title} className="w-full min-w-[960px] border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="border-y border-ac-border bg-ac-surface-2 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                        <th scope="col" className="w-[220px] px-4 py-2 font-semibold">
                          Claim type
                        </th>
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Limit
                        </th>
                        <th scope="col" className="w-[200px] px-3 py-2 font-semibold">
                          Proof needed
                        </th>
                        <th scope="col" className="w-[160px] px-3 py-2 font-semibold">
                          Approved by
                        </th>
                        <th scope="col" className="w-[170px] px-3 py-2 font-semibold">
                          Tax
                        </th>
                        <th scope="col" className="w-[80px] px-3 py-2 text-right font-semibold">
                          <span className="sr-only">Edit</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((t) => (
                        <tr key={t.id} className="border-b border-ac-border last:border-b-0 hover:bg-ac-hover">
                          <th scope="row" className="px-4 py-2.5 font-semibold text-ac-fg">
                            <span className="flex flex-wrap items-center gap-2">
                              {t.name}
                              {!t.active && <span className="inline-flex h-5 items-center rounded bg-ac-surface-2 px-1.5 text-[11px] font-semibold text-ac-fg-2">Not in use</span>}
                            </span>
                          </th>
                          <td className="px-3 py-2.5 text-ac-fg-2">{limitWords(t)}</td>
                          <td className="px-3 py-2.5 text-ac-fg-2">{t.proof}</td>
                          <td className="px-3 py-2.5 text-ac-fg-2">{t.managerStep ? "Manager, then payroll" : "Payroll"}</td>
                          <td className="px-3 py-2.5 text-ac-fg-2">{TAX_WORDS[t.taxTreatment]}</td>
                          <td className="px-3 py-2.5 text-right">
                            {canSettings && (
                              <button type="button" aria-label={`Edit ${t.name}`} className={cn(buttonClass, "h-8")} onClick={() => setEditing(t)}>
                                Edit
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">{`Showing ${list.length} of ${list.length}`}</p>
              </section>
            );
          })}
        </>
      )}
      {editing && (
        <EditType
          api={api}
          type={editing}
          onClose={() => setEditing(null)}
          onDone={(t) => {
            setEditing(null);
            onFlash({ title: `${t.name} updated`, detail: "It applies to claims submitted from now on." });
            reload();
          }}
        />
      )}
    </>
  );
}

const LIMIT = /^\d{1,10}(\.\d{1,2})?$/;
const normalise = (v: string) => {
  const [w, f = ""] = v.trim().split(".");
  return `${Number(w)}.${(f + "00").slice(0, 2)}`;
};
const plainLimit = (v: string | null) => (v ? v.replace(/\.00$/, "") : "");

function EditType({ api, type, onClose, onDone }: { api: ApiClient; type: ClaimType; onClose: () => void; onDone: (t: ClaimType) => void }) {
  const [name, setName] = useState(type.name);
  const [period, setPeriod] = useState<ClaimType["period"]>(type.period);
  const [limit, setLimit] = useState(plainLimit(type.limit));
  const [limitNote, setLimitNote] = useState(type.limitNote);
  const [proof, setProof] = useState(type.proof);
  const [tax, setTax] = useState<ClaimType["taxTreatment"]>(type.taxTreatment);
  const [billRequired, setBillRequired] = useState(type.billRequired);
  const [managerStep, setManagerStep] = useState(type.managerStep);
  const [active, setActive] = useState(type.active);
  const [unit, setUnit] = useState<RateUnit | "">(type.businessLimit?.unit ?? "");
  const [rate, setRate] = useState(plainLimit(type.businessLimit?.perUnit ?? null));
  const [threshold, setThreshold] = useState(plainLimit(type.billThreshold ?? null));
  // Z-26g (D-18 (8)): the journey block and the unused payout, kept unless changed.
  const [journeys, setJourneys] = useState(type.journeyBlock ? String(type.journeyBlock.journeys) : "");
  const [blockYears, setBlockYears] = useState(String(type.journeyBlock?.years ?? 4));
  const [blockFrom, setBlockFrom] = useState(String(type.journeyBlock?.firstYear ?? 2026));
  const [payUnused, setPayUnused] = useState(type.payUnused ?? false);
  const benefit = type.group === "benefit";
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const errors: Record<string, string> = {};
  if (name.trim().length < 2 || name.trim().length > 80) errors.name = "Name the type in 2 to 80 characters.";
  if (period !== "none") {
    if (!limit.trim()) errors.limit = "A monthly or yearly limit needs an amount.";
    else if (!LIMIT.test(limit.trim()) || paise(normalise(limit)) <= 0n) errors.limit = "Enter a limit more than zero, in rupees.";
  }
  if (limitNote.length > 120) errors.limitNote = "Keep the note to 120 characters.";
  if (proof.length > 120) errors.proof = "Keep the proof to 120 characters.";
  if (unit && (!LIMIT.test(rate.trim()) || paise(normalise(rate)) <= 0n)) errors.rate = "Enter a rate more than zero, in rupees.";
  if (threshold.trim() && !LIMIT.test(threshold.trim())) errors.threshold = "Enter rupees from zero, or leave it empty.";
  const whole = (v: string, lo: number, hi: number) => /^\d{1,4}$/.test(v.trim()) && Number(v) >= lo && Number(v) <= hi;
  if (journeys.trim()) {
    if (!whole(journeys, 1, 10)) errors.journeys = "Allow 1 to 10 journeys, or leave it empty.";
    if (!whole(blockYears, 1, 10)) errors.blockYears = "A block lasts 1 to 10 years.";
    if (!whole(blockFrom, 1986, 2100)) errors.blockFrom = "Enter the first year of a block, like 2026.";
  }
  const shown = { ...(tried ? errors : {}), ...server };

  async function submit() {
    setTried(true);
    setServer({});
    setProblem(null);
    if (Object.keys(errors).length) return;
    setBusy(true);
    const r = await updateClaimType(api, type.id, type.version, {
      name: name.trim(),
      group: type.group,
      limit: period === "none" ? null : normalise(limit),
      period,
      limitNote: limitNote.trim(),
      proof: proof.trim(),
      billRequired,
      managerStep,
      taxTreatment: tax,
      active,
      sortOrder: type.sortOrder,
      ...(unit ? { businessLimit: { unit, perUnit: normalise(rate) } } : {}),
      // Z-26c (D-18 (3)): the type's own bill threshold; left out, the company's applies.
      ...(threshold.trim() ? { billThreshold: normalise(threshold) } : {}),
      ...(journeys.trim() ? { journeyBlock: { journeys: Number(journeys), years: Number(blockYears), firstYear: Number(blockFrom) } } : {}),
      ...(payUnused && benefit && period === "year" ? { payUnused: true } : {}),
    });
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const out: Record<string, string> = {};
      if (r.fields.name) out.name = "Name the type in 2 to 80 characters.";
      if (r.fields.limit) out.limit = "A monthly or yearly limit needs an amount more than zero; actuals have none.";
      if (r.fields.limitNote) out.limitNote = "Keep the note to 120 characters.";
      if (r.fields["businessLimit/perUnit"] || r.fields["businessLimit/unit"]) out.rate = "Enter a rate more than zero, in rupees.";
      if (r.fields.billThreshold) out.threshold = "Enter rupees from zero, or leave it empty.";
      if (r.fields.journeyBlock) out.journeys = "Allow 1 to 10 journeys in a block of 1 to 10 years.";
      if (r.fields.payUnused) out.payUnused = "Only a benefit with a yearly limit can pay out what is left unused.";
      if (Object.keys(out).length) return setServer(out);
    }
    setProblem(failMessage(r));
  }

  const toggle = (id: string, text: string, on: boolean, set: (v: boolean) => void) => (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id} className="text-[13px] text-ac-fg">
        {text}
      </Label>
      <Switch id={id} checked={on} onCheckedChange={set} />
    </div>
  );

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Edit claim type"
      description={`${type.code} · applies to claims submitted from now on`}
      submitLabel="Save"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} error={shown.name} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Limit runs"
          value={period}
          onChange={(e) => setPeriod(e.target.value as ClaimType["period"])}
          options={[
            { value: "month", label: "Each month" },
            { value: "year", label: "Each tax year" },
            { value: "none", label: "No limit (actuals)" },
          ]}
        />
        <TextField label="Limit (₹)" inputMode="decimal" value={period === "none" ? "" : limit} disabled={period === "none"} onChange={(e) => setLimit(e.target.value)} error={shown.limit} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Business limit"
          value={unit}
          onChange={(e) => setUnit(e.target.value as RateUnit | "")}
          options={[
            { value: "", label: "None" },
            { value: "km", label: "Per km" },
            { value: "night", label: "Per night" },
            { value: "day", label: "Per day" },
          ]}
        />
        <TextField
          label="Rate (₹)"
          inputMode="decimal"
          value={unit ? rate : ""}
          disabled={!unit}
          onChange={(e) => setRate(e.target.value)}
          error={shown.rate}
          hint={unit ? `A claim above this a ${UNIT_WORDS[unit].one} is flagged; approving it needs a reason.` : undefined}
        />
      </div>
      <TextField
        label="Bill upload above (₹)"
        inputMode="decimal"
        value={threshold}
        onChange={(e) => setThreshold(e.target.value)}
        error={shown.threshold}
        hint="Empty: the company's threshold applies."
      />
      {benefit && (
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="Journeys a block" inputMode="numeric" value={journeys} onChange={(e) => setJourneys(e.target.value)} error={shown.journeys} hint="Empty: no block." />
          <TextField label="Block years" inputMode="numeric" value={blockYears} disabled={!journeys.trim()} onChange={(e) => setBlockYears(e.target.value)} error={shown.blockYears} />
          <TextField label="First block from" inputMode="numeric" value={blockFrom} disabled={!journeys.trim()} onChange={(e) => setBlockFrom(e.target.value)} error={shown.blockFrom} />
        </div>
      )}
      <TextField label="Limit note" value={limitNote} maxLength={120} onChange={(e) => setLimitNote(e.target.value)} error={shown.limitNote} hint="Shown with the limit; business notes are not checked." />
      <TextField label="Proof needed" value={proof} maxLength={120} onChange={(e) => setProof(e.target.value)} error={shown.proof} />
      <SelectField
        label="Tax"
        value={tax}
        onChange={(e) => setTax(e.target.value as ClaimType["taxTreatment"])}
        options={[
          { value: "exempt", label: TAX_WORDS.exempt },
          { value: "old_regime", label: TAX_WORDS.old_regime },
          { value: "taxable", label: TAX_WORDS.taxable },
        ]}
      />
      <div className="grid gap-3 rounded-lg border border-ac-border px-3 py-3">
        {toggle("claim-type-bill", "Bill required", billRequired, setBillRequired)}
        {toggle("claim-type-manager", "Manager approves first", managerStep, setManagerStep)}
        {toggle("claim-type-active", "In use", active, setActive)}
        {benefit && period === "year" && toggle("claim-type-unused", "Pay the unused limit in March", payUnused, setPayUnused)}
        {shown.payUnused && <p className="text-[12px] text-ac-danger">{shown.payUnused}</p>}
      </div>
    </FormDialog>
  );
}
