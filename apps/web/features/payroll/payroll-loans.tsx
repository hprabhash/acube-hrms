"use client";
// Payroll's loans and advances (LOAN-001, LOAN-002; IMP-109; Loans.dc.html, payroll view;
// DESIGN_SPEC_LOANS.md). Key figures, "Requests" with approve and (a project addition, since the
// API needs a reason) reject, and "Active loans" with settle early (a project addition, the
// BR-LOAN-001 default). Salary readers read; salary managers decide, never on their own loan.
// "Export recovery schedule" is not built (KL-105).
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { buttonClass, cardClass, ErrorState, FormDialog, inputClass, LoadingRows, PageHeader, primaryClass, TextField } from "@/components/app/kit";
import { goToSignIn } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ListExportButton } from "@/features/files/list-export";
import { Kpi, Kpis } from "./payroll-reports";
import { approveLoan, payrollLoans, rejectLoan, setLoanTerms, settleLoan } from "./payroll-client";
import { KIND_WORDS } from "./loans";
import { money, monthName, paise, shortMonth } from "./payroll-logic";
import { Busy } from "@/components/app/busy";
import { PayrollVpfSection } from "./vpf";

type List = Schemas["PayrollLoans"];
type Row = Schemas["PayrollLoan"];
type Load = { kind: "loading" } | Result<List>;

function refusal(f: Fail): string {
  if (f.kind === "conflict") {
    switch (f.code) {
      case "not_pending":
        return "This request has already been decided.";
      case "not_active":
        return "Only a loan being recovered can be settled early.";
      case "settling":
        return "This loan is already marked to be settled in the next run.";
    }
  }
  if (f.kind === "forbidden") return "You can't decide your own loan, or you don't have permission to decide loans.";
  if (f.kind === "invalid" && f.fields.reason) return "Give a reason, in 3 to 300 characters.";
  return failMessage(f);
}

const matches = (r: Row, q: string) => {
  const needle = q.trim().toLowerCase();
  return !needle || `${r.employee.name} ${r.employee.code} ${r.loan.number} ${r.loan.purpose}`.toLowerCase().includes(needle);
};

export function PayrollLoans({
  api,
  canManage,
  selfId,
  canExport = false,
}: {
  api: ApiClient;
  canManage: boolean;
  selfId: string | null;
  /** D-75 (UX-D-043): Export recovery schedule, as a private CSV file. */
  canExport?: boolean;
}) {
  const [state, setState] = useState<Load>({ kind: "loading" });
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ mode: "reject" | "settle"; row: Row } | null>(null);
  const [terms, setTerms] = useState<Row | null>(null);

  useEffect(() => {
    let live = true;
    void payrollLoans(api).then((r) => {
      if (!live) return;
      if (r.kind === "signed_out") goToSignIn();
      else setState(r);
    });
    return () => {
      live = false;
    };
  }, [api, version]);
  const reload = () => setVersion((n) => n + 1);

  if (state.kind === "loading") return <LoadingRows rows={5} label="Loading loans and advances" />;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const d = state.data;
  const decides = (r: Row) => canManage && r.employee.id !== selfId;

  async function approve(r: Row) {
    setBusy(r.loan.id);
    const res = await approveLoan(api, r.loan.id);
    setBusy(null);
    if (res.kind === "ok") {
      const start = res.data.loan.startPeriod;
      toasts.success({
        title: "Loan approved",
        description: `${r.employee.name} · ${money(r.loan.principal)}. ${start ? `The first instalment of ${money(r.loan.instalment)} is deducted in the ${monthName(start)} run.` : ""}`,
      });
      reload();
    } else if (res.kind === "signed_out") goToSignIn();
    else toasts.error({ title: "Couldn't approve the loan", description: refusal(res) });
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Loans & advances"
        description="Salary advances and personal loans, recovered through payroll."
        actions={canExport ? <ListExportButton api={api} kind="loanSchedule" label="Export recovery schedule" ghost /> : undefined}
        stats={
          <Kpis label="Loans at a glance" stats inHeader>
            <Kpi label="Active loans" value={d.counts.active} detail="Being recovered through payroll" />
            <Kpi label="Outstanding" value={money(d.outstanding)} detail="Yet to be recovered" />
            <Kpi
              label={d.recoveredLast.period ? `Recovered · ${shortMonth(d.recoveredLast.period)}` : "Recovered"}
              value={money(d.recoveredLast.recovered)}
              detail={d.recoveredLast.period ? `Deducted in the ${monthName(d.recoveredLast.period)} run` : "No monthly run approved yet"}
            />
            <Kpi label="Pending requests" value={d.counts.pending} tone={d.counts.pending > 0 ? "warning" : undefined} detail="Awaiting payroll approval" />
          </Kpis>
        }
      />

      <Requests rows={d.requests} decides={decides} own={(r) => canManage && r.employee.id === selfId} busy={busy} onApprove={approve} onReject={(row) => setAsk({ mode: "reject", row })} />
      <Active rows={d.active} decides={decides} onSettle={(row) => setAsk({ mode: "settle", row })} onTerms={setTerms} />
      {/* UX-D-021 (D-78 (4)): the same approvers decide voluntary PF requests. */}
      <PayrollVpfSection api={api} canManage={canManage} selfId={selfId} />

      {terms && (
        <TermsDialog
          row={terms}
          onClose={() => setTerms(null)}
          send={(body) => setLoanTerms(api, terms.loan.id, body)}
          onDone={() => {
            toasts.success({ title: "Tax terms saved", description: `${terms.employee.name} · ${terms.loan.number}` });
            setTerms(null);
            reload();
          }}
        />
      )}

      {ask && (
        <ReasonDialog
          mode={ask.mode}
          row={ask.row}
          onClose={() => setAsk(null)}
          send={(reason) => (ask.mode === "reject" ? rejectLoan(api, ask.row.loan.id, reason) : settleLoan(api, ask.row.loan.id, reason))}
          onDone={() => {
            toasts.success(
              ask.mode === "reject"
                ? { title: "Request rejected", description: `${ask.row.employee.name} · ${money(ask.row.loan.principal)}` }
                : { title: "Marked to settle", description: `${ask.row.employee.name}'s balance is recovered in the next monthly run.` },
            );
            setAsk(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function Toolbar({ id, title, search, value, onChange }: { id: string; title: string; search: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-ac-border px-4 py-3">
      <h2 id={id} className="text-[15px] font-semibold text-ac-fg">
        {title}
      </h2>
      <span className="relative ml-auto max-[720px]:w-full">
        <Search aria-hidden="true" className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ac-muted" />
        <input type="search" aria-label={search} placeholder="Search" value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputClass, "h-8 w-[250px] pl-8 max-[720px]:w-full")} />
      </span>
    </div>
  );
}

function Person({ row, sub }: { row: Row; sub?: string }) {
  return (
    <span className="grid">
      <span className="font-semibold text-ac-fg">{row.employee.name}</span>
      <span className="text-[12px] text-ac-muted">{sub ?? row.employee.code}</span>
    </span>
  );
}

const th = "px-3 py-2 font-medium";

function Requests({
  rows,
  decides,
  own,
  busy,
  onApprove,
  onReject,
}: {
  rows: readonly Row[];
  decides: (r: Row) => boolean;
  own: (r: Row) => boolean;
  busy: string | null;
  onApprove: (r: Row) => void;
  onReject: (r: Row) => void;
}) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => rows.filter((r) => matches(r, q)), [rows, q]);
  return (
    <section aria-labelledby="loan-requests-h" className={cn(cardClass, "overflow-hidden")}>
      <Toolbar id="loan-requests-h" title="Requests" search="Search requests" value={q} onChange={setQ} />
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-ac-muted">No requests waiting</p>
      ) : shown.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-ac-muted">No requests match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label="Loan requests" className="w-full min-w-[860px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-ac-border text-[12px] text-ac-muted">
                <th scope="col" className="px-4 py-2 font-medium">
                  Employee
                </th>
                <th scope="col" className={cn(th, "w-[130px]")}>
                  Type
                </th>
                <th scope="col" className={cn(th, "w-[110px] text-right")}>
                  Amount
                </th>
                <th scope="col" className={cn(th, "w-[100px]")}>
                  Tenure
                </th>
                <th scope="col" className={cn(th, "w-[90px] text-right")}>
                  EMI
                </th>
                <th scope="col" className={cn(th, "w-[190px] text-right")}>
                  <span className="sr-only">Decision</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.loan.id} className="border-b border-ac-border last:border-b-0 hover:bg-ac-hover">
                  <th scope="row" className="px-4 py-2.5 font-normal">
                    <Person row={r} sub={r.loan.purpose} />
                  </th>
                  <td className="px-3 py-2.5">{KIND_WORDS[r.loan.kind]}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money(r.loan.principal)}</td>
                  <td className="px-3 py-2.5">{r.loan.months} months</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money(r.loan.instalment)}</td>
                  <td className="px-3 py-2.5 text-right">
                    {decides(r) ? (
                      <span className="inline-flex gap-2">
                        <button type="button" aria-label={`Reject loan for ${r.employee.name}`} className={cn(buttonClass, "h-8")} disabled={busy !== null} onClick={() => onReject(r)}>
                          Reject
                        </button>
                        <button type="button" aria-label={`Approve loan for ${r.employee.name}`} className={cn(primaryClass, "h-8")} disabled={busy !== null} onClick={() => onApprove(r)}>
                          <Busy busy={Boolean(busy === r.loan.id)} label="Approving…">
                            Approve
                          </Busy>
                        </button>
                      </span>
                    ) : own(r) ? (
                      <span className="text-[12px] text-ac-muted">Your request</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">{`Showing ${shown.length} of ${rows.length}`}</p>}
    </section>
  );
}

function Active({
  rows,
  decides,
  onSettle,
  onTerms,
}: {
  rows: readonly Row[];
  decides: (r: Row) => boolean;
  onSettle: (r: Row) => void;
  onTerms: (r: Row) => void;
}) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => rows.filter((r) => matches(r, q)), [rows, q]);
  return (
    <section aria-labelledby="loan-active-h" className={cn(cardClass, "overflow-hidden")}>
      <Toolbar id="loan-active-h" title="Active loans" search="Search loans" value={q} onChange={setQ} />
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-ac-muted">No loans being recovered</p>
      ) : shown.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-ac-muted">No loans match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label="Active loans" className="w-full min-w-[820px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-ac-border text-[12px] text-ac-muted">
                <th scope="col" className="px-4 py-2 font-medium">
                  Employee
                </th>
                <th scope="col" className={cn(th, "w-[130px]")}>
                  Type
                </th>
                <th scope="col" className={cn(th, "w-[110px] text-right")}>
                  Principal
                </th>
                <th scope="col" className={cn(th, "w-[120px] text-right")}>
                  Outstanding
                </th>
                <th scope="col" className={cn(th, "w-[90px] text-right")}>
                  EMI
                </th>
                <th scope="col" className={cn(th, "w-[90px]")}>
                  Ends
                </th>
                <th scope="col" className={cn(th, "w-[150px] text-right")}>
                  <span className="sr-only">Settlement</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.loan.id} className="border-b border-ac-border last:border-b-0 hover:bg-ac-hover">
                  <th scope="row" className="px-4 py-2.5 font-normal">
                    <Person row={r} sub={`${r.employee.code} · ${r.loan.number}`} />
                  </th>
                  <td className="px-3 py-2.5">{KIND_WORDS[r.loan.kind]}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money(r.loan.principal)}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{money(r.loan.outstanding)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{money(r.loan.instalment)}</td>
                  <td className="px-3 py-2.5">{r.loan.endPeriod ? shortMonth(r.loan.endPeriod) : "—"}</td>
                  <td className="px-3 py-2.5 text-right">
                    <span className="flex flex-wrap items-center justify-end gap-2">
                      {r.loan.perquisiteTerms?.medical && (
                        <span className="text-[12px] text-ac-muted">
                          {paise(r.loan.perquisiteTerms.insuranceReimbursed) > 0n
                            ? `Medical: perquisite on ${money(r.loan.perquisiteTerms.insuranceReimbursed)}`
                            : "Medical: no perquisite"}
                        </span>
                      )}
                      {decides(r) && (
                        <button type="button" aria-label={`Tax terms for ${r.employee.name}`} className={cn(buttonClass, "h-8")} onClick={() => onTerms(r)}>
                          Tax terms
                        </button>
                      )}
                      {r.loan.settleReason ? (
                        <span className="text-[12px] font-medium text-ac-warning">Settling next run</span>
                      ) : decides(r) ? (
                        <button type="button" aria-label={`Settle early for ${r.employee.name}`} className={cn(buttonClass, "h-8")} onClick={() => onSettle(r)}>
                          Settle early
                        </button>
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">{`Showing ${shown.length} of ${rows.length}`}</p>}
    </section>
  );
}

function ReasonDialog({
  mode,
  row,
  onClose,
  send,
  onDone,
}: {
  mode: "reject" | "settle";
  row: Row;
  onClose: () => void;
  send: (reason: string) => Promise<Result<Row>>;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const bad = reason.trim().length < 3 || reason.trim().length > 300;
  async function submit() {
    setTried(true);
    setProblem(null);
    if (bad) return;
    setBusy(true);
    const r = await send(reason.trim());
    setBusy(false);
    if (r.kind === "ok") onDone();
    else if (r.kind === "signed_out") goToSignIn();
    else setProblem(refusal(r));
  }
  const reject = mode === "reject";
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={reject ? "Reject this request?" : "Settle this loan in the next run?"}
      description={
        reject
          ? `${row.employee.name} asked for ${KIND_WORDS[row.loan.kind].toLowerCase()} of ${money(row.loan.principal)}. They see your reason.`
          : `The next monthly run recovers what ${row.employee.name} still owes of the principal, with interest to the end of that month only (D-17).`
      }
      submitLabel={reject ? "Reject request" : "Settle in next run"}
      tone={reject ? "danger" : undefined}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label="Reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} error={tried && bad ? "Give a reason, in 3 to 300 characters." : undefined} />
    </FormDialog>
  );
}


/** A loan's tax terms (Z-25d; owner decision D-17 (7)): a loan for the medical treatment of a
 * specified disease has no perquisite but on what medical insurance reimbursed. */
function TermsDialog({
  row,
  onClose,
  send,
  onDone,
}: {
  row: Row;
  onClose: () => void;
  send: (body: Schemas["LoanPerquisiteTermsInput"]) => Promise<Result<Row>>;
  onDone: () => void;
}) {
  const now = row.loan.perquisiteTerms;
  const [medical, setMedical] = useState(now?.medical ?? false);
  const [insured, setInsured] = useState(now?.insuranceReimbursed ?? "0.00");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const badReason = reason.trim().length < 3 || reason.trim().length > 300;
  const badInsured = !/^\d{1,10}(\.\d{1,2})?$/.test(insured.trim());
  async function submit() {
    setTried(true);
    setProblem(null);
    if (badReason || (medical && badInsured)) return;
    setBusy(true);
    const amount = medical ? Number(insured.trim()).toFixed(2) : "0.00";
    const r = await send({ medical, insuranceReimbursed: amount, reason: reason.trim() });
    setBusy(false);
    if (r.kind === "ok") onDone();
    else if (r.kind === "signed_out") goToSignIn();
    else setProblem(refusal(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Tax terms of ${row.loan.number}`}
      description={`${row.employee.name}'s ${KIND_WORDS[row.loan.kind].toLowerCase()} of ${money(row.loan.principal)}. A loan for the medical treatment of a disease the tax rules specify has no perquisite, but on what medical insurance reimbursed (while the company's rule says so).`}
      submitLabel="Save tax terms"
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <label className="flex items-start gap-2 text-[13px] text-ac-fg">
        <input type="checkbox" className="mt-0.5 size-4 accent-ac-primary" checked={medical} onChange={(e) => setMedical(e.target.checked)} />
        <span>For the medical treatment of a specified disease</span>
      </label>
      <TextField
        label="Insurance reimbursed (₹)"
        inputMode="decimal"
        value={medical ? insured : "0.00"}
        disabled={!medical}
        onChange={(e) => setInsured(e.target.value)}
        error={tried && medical && badInsured ? "Enter rupees, like 40000.00." : undefined}
      />
      <TextField label="Reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} error={tried && badReason ? "Give a reason, in 3 to 300 characters." : undefined} />
    </FormDialog>
  );
}
