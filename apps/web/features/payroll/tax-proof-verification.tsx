"use client";
// Payroll's "Proof verification" (TAX-002; IMP-138 on IMP-137's API; ProofVerification.dc.html:
// header L1027-1039, table L1039-1329, record sheet L1408-1560, script L2241-2270;
// DESIGN_SPEC_TAX_PROOFS.md): the KPI strip, the "Proofs" table (one row per employee and
// section) with search, the section filter and To review / Done / All, and the 480px sheet with
// the amounts, the history and the files. Decisions follow the API (IMP-137): Verify at most the
// lower of the proof and the declared amount, a lower amount with a reason; Ask for info (from
// under review) and Reject (from under review or needs info) with a reason; Undo a verified or
// rejected proof; never one's own. Deviations recorded in IMP-138 as built (IMP-074 rule): no
// "Send reminders" or "Push to payroll" (no API; verification marks a computed run stale), no
// Group or card view, the section filter is a select, and the Document tab lists the files to
// download instead of a preview. Sort (UX-D-036) orders the proofs loaded; none keeps the API's order.
import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, ChevronUp, CircleAlert, Download, Info, Mail, Search, Send, TriangleAlert, Undo2 } from "lucide-react";
import type { ApiClient } from "@acube/api-client";
import { Busy, buttonClass, cardClass, EmptyState, ErrorState, FormDialog, IconTip, inputClass, LoadingRows, PageHeader, primaryClass, TabIcon, tabClass, tabStripClass, TextField } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { SortMenu, sortRows, type SortKey, type SortValue } from "@/components/app/sort-menu";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Avatar, SOFT } from "@/features/helpdesk/helpdesk-parts";
import { downloadLink } from "@/features/files/documents-client";
import { FileChip, isWebUrl } from "@/features/files/file-parts";
import { formatSize, type FileInfo } from "@/features/files/upload";
import { taxYearName } from "./declaration";
import { money, monthName, paise, rupees } from "./payroll-logic";
import { Kpi, Kpis } from "./payroll-reports";
import { day, dayOf, drawerClass, flashToast, problemToast, type Flash } from "./reimbursement-parts";
import {
  askTaxProofInfo,
  pushTaxProofs,
  rejectTaxProof,
  sendTaxProofReminders,
  taxProof,
  taxProofQueue,
  undoTaxProof,
  verifyTaxProof,
  type TaxProof,
  type TaxProofDetail,
  type TaxProofQueueItem,
} from "./tax-proofs-client";
import { daysBetween, eventWords, inSegment, matches, plural, proofRefusal, proofWords, pushRefusal, reminderRefusal, SECTION_WORDS, SECTIONS, SEGMENTS, statusWords, verifyCap, wholeRupees, type Section, type Segment } from "./tax-proofs-logic";

type Row = TaxProofQueueItem;
type Props = {
  api: ApiClient;
  /** payroll.salary.manage: verify, ask, reject and undo. */
  canDecide: boolean;
  /** The viewer's employee record: their own proof is never theirs to decide. */
  selfId: string | null;
  /** The company's today, for the days left and the oldest wait. */
  today: string;
  /** Also payroll.runs.manage: "Push to payroll" computes runs again (Z-21g). */
  canPush?: boolean;
  openUrl?: (url: string) => void;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

function StatusBadge({ status }: { status: Row["status"] }) {
  const [label, tone] = statusWords(status);
  // The kit's table badge (STT L2245): 22px, 4px radius, 12px/600 with a dot.
  return (
    <span className={cn("inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded px-2 text-[12px] font-semibold whitespace-nowrap", SOFT[tone])}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

export function TaxProofVerification({ api, canDecide, canPush = false, selfId, today, openUrl = (url) => window.location.assign(url) }: Props) {
  const [state, reload] = useLoad(() => taxProofQueue(api), [api]);
  const [busy, setBusy] = useState<"remind" | "push" | null>(null);
  const [opened, setOpened] = useState<{ ids: string[]; index: number } | null>(null);
  const [dialog, setDialog] = useState<{ kind: "lower" | "ask" | "reject"; row: Row } | null>(null);

  const header = (year?: number, actions?: ReactNode, stats?: ReactNode) => (
    <PageHeader
      title="Proof verification"
      actions={actions}
      stats={stats}
      description={
        year
          ? `Investment proofs for Tax Year ${taxYearName(year)}. Verify the amount each document supports; once proofs are due, TDS counts verified amounts only.`
          : "Investment proofs for the tax year."
      }
    />
  );
  if (state.kind === "loading")
    return (
      <div className="flex min-w-0 flex-col gap-5">
        {header()}
        <LoadingRows rows={5} label="Loading proofs" />
      </div>
    );
  if (state.kind !== "ok")
    return (
      <div className="flex min-w-0 flex-col gap-5">
        {header()}
        {state.kind === "forbidden" ? (
          <EmptyState title="No access to proofs">Proofs are personal financial data: you need all-branch payroll salary access to verify proofs.</EmptyState>
        ) : (
          <ErrorState message={failMessage(state)} onRetry={reload} />
        )}
      </div>
    );
  const q = state.data;
  const c = q.counts;
  const byId = new Map(q.data.map((r) => [r.id, r]));
  const openRow = opened ? (byId.get(opened.ids[opened.index] ?? "") ?? null) : null;
  const left = q.proofsDue ? daysBetween(today, q.proofsDue) : null;
  const decides = (r: Row) => canDecide && r.employee.id !== selfId;

  function decided(f: Flash) {
    setOpened(null);
    setDialog(null);
    flashToast(f);
    reload();
  }

  // Z-21g: the design's header actions (ProofVerification.dc.html L2253).
  async function remind() {
    setBusy("remind");
    const r = await sendTaxProofReminders(api, q.taxYear);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return problemToast(reminderRefusal(r), "Couldn't send the reminders");
    flashToast({ title: `Reminder sent to ${plural(r.data.recipients, "person", "people")}`, detail: q.proofsDue ? `Proofs are due by ${day(q.proofsDue)}.` : undefined });
    reload();
  }
  async function push() {
    setBusy("push");
    const r = await pushTaxProofs(api, q.taxYear);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind !== "ok") return problemToast(pushRefusal(r), "Couldn't push the proofs to payroll");
    flashToast(
      r.data.runs.length === 0
        ? { title: "No computed run waits for these proofs", detail: "A run uses the verified amounts when it is computed." }
        : { title: "Verified amounts applied", detail: `${r.data.runs.map((x) => monthName(x.period)).join(", ")} TDS recalculated for ${plural(r.data.people, "person", "people")}.` },
    );
  }
  const actions = canDecide ? (
    <>
      <span className="text-[12px] text-ac-muted">
        {q.outstanding === 0
          ? "Everyone has submitted their proofs"
          : q.lastReminder
            ? `Last reminder ${dayOf(q.lastReminder.at)} · ${plural(q.lastReminder.recipients, "person", "people")}`
            : `${plural(q.outstanding, "person", "people")} with proofs outstanding`}
      </span>
      <button type="button" className={buttonClass} disabled={busy !== null || q.outstanding === 0} onClick={() => void remind()}>
        <Busy busy={busy === "remind"} label="Sending reminders" icon={Mail}>
          Send reminders
        </Busy>
      </button>
      {canPush && (
        <button type="button" className={primaryClass} disabled={busy !== null} onClick={() => void push()}>
          <Busy busy={busy === "push"} label="Pushing to payroll" icon={Send}>
            Push to payroll
          </Busy>
        </button>
      )}
    </>
  ) : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {header(
        q.taxYear,
        actions,
        <Kpis label="Proofs at a glance" stats inHeader>
          {/* The design's "Awaiting review" counts the Under review status only (L2254); named after
              that status, since the To review segment also holds Needs info (Codex, Medium). */}
          <Kpi label="Under review" value={c.submitted} tone={c.submitted > 0 ? "warning" : undefined} detail={q.oldestSubmittedAt ? `Oldest waiting ${plural(Math.max(0, daysBetween(q.oldestSubmittedAt.slice(0, 10), today)), "day")}` : "None waiting"} />
          <Kpi label="Verified" value={c.verified} tone="success" detail={`Of ${plural(c.all, "proof")}`} />
          <Kpi label="Needs info / rejected" value={c.needsInfo + c.rejected} detail="The employee sees the reason" />
          <Kpi label="Proofs due" value={q.proofsDue ? day(q.proofsDue) : "—"} detail={left === null ? "No date set" : left < 0 ? "Passed; verified amounts only" : left === 0 ? "Today" : `${plural(left, "day")} left`} />
        </Kpis>,
      )}
      <ProofTable rows={q.data} onOpen={(r, shown) => setOpened({ ids: shown.map((x) => x.id), index: Math.max(0, shown.findIndex((x) => x.id === r.id)) })} />
      {openRow && opened && (
        <ProofSheet
          key={openRow.id}
          api={api}
          row={openRow}
          position={{ index: opened.index, total: opened.ids.length }}
          decides={decides(openRow)}
          own={canDecide && openRow.employee.id === selfId}
          openUrl={openUrl}
          onMove={(by) => setOpened((o) => (o ? { ...o, index: Math.min(o.ids.length - 1, Math.max(0, o.index + by)) } : o))}
          onClose={() => setOpened(null)}
          onDialog={(kind) => (setOpened(null), setDialog({ kind, row: openRow }))}
          onDecided={decided}
        />
      )}
      {dialog?.kind === "lower" && <LowerDialog api={api} row={dialog.row} onClose={() => setDialog(null)} onDone={decided} />}
      {dialog && dialog.kind !== "lower" && <ReasonDialog api={api} kind={dialog.kind} row={dialog.row} onClose={() => setDialog(null)} onDone={decided} />}
    </div>
  );
}

// ---- The table (L1039-1329) ----

const th = "px-3 py-2 font-semibold";

// UX-D-036: "Queue order" is the API's; the rest sort the proofs loaded.
const PROOF_SORTS = [
  { value: "queue", label: "Queue order" },
  { value: "name", label: "Employee" },
  { value: "section", label: "Section" },
  { value: "declared", label: "Declared" },
  { value: "claimed", label: "Proof" },
  { value: "verified", label: "Verified" },
  { value: "status", label: "Status" },
];
const amount = (v: string | null | undefined) => (v ? Number(v) : null);
const PROOF_SORT_KEYS: Record<string, SortKey<Row>> = {
  name: (r) => r.employee.name,
  section: (r) => SECTION_WORDS[r.section].label,
  declared: (r) => amount(r.declared),
  claimed: (r) => amount(r.claimed),
  verified: (r) => amount(r.verified),
  status: (r) => r.status,
};

function ProofTable({ rows, onOpen }: { rows: readonly Row[]; onOpen: (r: Row, shown: readonly Row[]) => void }) {
  const id = useId();
  const [q, setQ] = useState("");
  const [seg, setSeg] = useState<Segment>("review");
  const [section, setSection] = useState<Section | "">("");
  const [sort, setSort] = useState<SortValue>({ by: "queue", dir: "asc" });
  const shown = useMemo(
    () => sortRows(rows.filter((r) => inSegment(r.status, seg) && (!section || r.section === section) && matches(r, q)), sort, PROOF_SORT_KEYS),
    [rows, seg, section, q, sort],
  );
  const count = (s: Segment) => rows.filter((r) => inSegment(r.status, s)).length;

  return (
    <section aria-labelledby={`${id}-h`} className={cn(cardClass, "min-w-0 overflow-hidden rounded-[10px] shadow-xs")}>
      <h2 id={`${id}-h`} className="sr-only">
        Proofs
      </h2>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <span className="relative max-[720px]:w-full">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ac-muted" />
          <input
            type="search"
            aria-label="Search employee or section"
            placeholder="Search employee or section"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className={cn(inputClass, "h-8 w-[250px] max-w-full pl-8 text-[13px] max-[720px]:w-full")}
          />
        </span>
        <span className="flex items-center gap-2">
          <label htmlFor={`${id}-sec`} className="text-[12px] font-medium text-ac-fg-2">
            Section
          </label>
          <select id={`${id}-sec`} value={section} onChange={(e) => setSection(e.target.value as Section | "")} className={cn(inputClass, "h-8 w-[200px] text-[13px]")}>
            <option value="">Any</option>
            {SECTIONS.map((s) => (
              <option key={s} value={s}>
                {`${SECTION_WORDS[s].label} (${rows.filter((r) => r.section === s).length})`}
              </option>
            ))}
          </select>
        </span>
        <SortMenu options={PROOF_SORTS} value={sort} onChange={setSort} />
        <RadioGroup aria-label="Status" className="ml-auto flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5 max-[720px]:ml-0">
          {SEGMENTS.map(([s, words]) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={seg === s}
              aria-label={`${words} ${count(s)}`}
              onClick={() => setSeg(s)}
              className={cn(
                "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                seg === s && "bg-ac-card font-semibold text-ac-fg shadow-xs",
              )}
            >
              {words}
              <span className="text-[11px] text-ac-muted tabular-nums">{count(s)}</span>
            </button>
          ))}
        </RadioGroup>
      </div>
      {rows.length === 0 ? (
        <div className="border-t border-ac-border px-4 py-10 text-center">
          <p className="text-[13px] font-semibold text-ac-fg">No proofs yet</p>
          <p className="mt-0.5 text-[12px] text-ac-muted">Proofs appear here once employees on the old regime submit them.</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="border-t border-ac-border px-4 py-10 text-center">
          <p className="text-[13px] font-semibold text-ac-fg">Nothing matches</p>
          <p className="mt-0.5 text-[12px] text-ac-muted">Try a different filter or search.</p>
        </div>
      ) : (
        // A wide table's sideways scroll, reachable by keyboard (WCAG 2.1.1).
        <div role="region" aria-label="Proofs table" tabIndex={0} className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset">
          <table aria-label="Proofs" className="w-full min-w-[1080px] border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-y border-ac-border bg-ac-surface-2 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                <th scope="col" className={cn(th, "pl-4")}>
                  Employee
                </th>
                {/* The design's minmax(170px, 1.2fr) (L2257). */}
                <th scope="col" className={cn(th, "w-[200px]")}>
                  Section
                </th>
                <th scope="col" className={cn(th, "w-[110px] text-right")}>
                  Declared
                </th>
                <th scope="col" className={cn(th, "w-[130px] text-right")}>
                  Proof
                </th>
                <th scope="col" className={cn(th, "w-[110px] text-right")}>
                  Verified
                </th>
                <th scope="col" className={cn(th, "w-[120px]")}>
                  Status
                </th>
                <th scope="col" className={cn(th, "w-[90px] pr-4 text-right")}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const label = proofWords(r.section, r.item).label;
                const lower = paise(r.claimed) < paise(r.declared);
                return (
                  <tr key={r.id} className="border-b border-ac-border last:border-b-0 hover:bg-ac-hover">
                    <td className="py-2.5 pr-3 pl-4">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Avatar name={r.employee.name} />
                        <span className="grid min-w-0">
                          <span className="line-clamp-2 font-medium break-words text-ac-fg">{r.employee.name}</span>
                          <span className="truncate text-[12px] text-ac-muted">{r.branch ?? r.employee.code}</span>
                        </span>
                      </span>
                    </td>
                    <th scope="row" className="px-3 py-2.5 font-normal">
                      <span className="grid">
                        <span className="font-medium text-ac-fg">{label}</span>
                        <span className="text-[12px] text-ac-muted">{plural(r.files, "file")}</span>
                      </span>
                    </th>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">{money(r.declared)}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                      <span className="grid">
                        <span>{money(r.claimed)}</span>
                        {lower && <span className="text-[12px] text-ac-warning">Less than declared</span>}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">{r.verified ? money(r.verified) : "—"}</td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="py-2.5 pr-4 pl-3 text-right">
                      <button type="button" aria-label={`Review ${r.employee.name} ${label}`} className={cn(buttonClass, "h-7 border-ac-border-strong px-2.5 text-[12px] font-semibold")} onClick={() => onOpen(r, shown)}>
                        Review
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > 0 && <p className="border-t border-ac-border px-4 py-2.5 text-[12px] text-ac-muted">{`Showing ${shown.length} of ${rows.length}`}</p>}
    </section>
  );
}

// ---- The verification sheet (L1408-1560, L2262-2267) ----

/** The Form 124 particulars of a rent or home-loan proof (Z-21e; rule 205): shown, never blocking. */
function Particulars({ p }: { p: NonNullable<TaxProofDetail["particulars"]> }) {
  const title = p.party === "landlord" ? "Landlord (Form 124)" : "Lender (Form 124)";
  const id = `proof-${p.party}-h`;
  const words: Record<string, string> = { name: "name", address: "address", relation: "relationship", pan: "PAN" };
  const none = "Not given";
  return (
    <section aria-labelledby={id} className="grid gap-1">
      <h3 id={id} className="text-[13px] font-semibold text-ac-fg">
        {title}
      </h3>
      <dl className="text-[13px]">
        <Kv k="Name" v={p.name ?? none} />
        <Kv k="Address" v={p.address ?? none} />
        {p.party === "landlord" && <Kv k="Relationship" v={p.relation ?? none} />}
        <Kv k="PAN" v={p.panMasked ?? (p.panAsked ? none : "Not asked at this rent")} />
      </dl>
      {p.missing.length > 0 && (
        <Alert tone="warning" title="Particulars missing">
          {`Form 124 asks for these and the declaration lacks them: ${p.missing.map((m) => words[m] ?? m).join(", ")}.`}
        </Alert>
      )}
    </section>
  );
}

function Kv({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[130px_minmax(0,1fr)] gap-3 py-1.5">
      <dt className="text-ac-muted">{k}</dt>
      <dd className="break-words text-ac-fg">{v}</dd>
    </div>
  );
}

function Alert({ tone, title, children }: { tone: "warning" | "error" | "info"; title: string; children: ReactNode }) {
  const Icon = tone === "warning" ? TriangleAlert : tone === "error" ? CircleAlert : Info;
  const box = { warning: "border-ac-warning/40 bg-ac-warning-soft", error: "border-ac-error/40 bg-ac-error-soft", info: "border-ac-info/40 bg-ac-info-soft" }[tone];
  const icon = { warning: "text-ac-warning", error: "text-ac-error", info: "text-ac-info" }[tone];
  return (
    <div className={cn("flex gap-2.5 rounded-lg border px-3 py-2.5 text-[13px]", box)}>
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", icon)} />
      <span className="grid min-w-0 gap-0.5">
        <b className="font-semibold text-ac-fg">{title}</b>
        <span className="break-words text-ac-fg-2">{children}</span>
      </span>
    </div>
  );
}

type Tab = "proof" | "docs";

function ProofSheet({
  api,
  row,
  position,
  decides,
  own,
  openUrl,
  onMove,
  onClose,
  onDialog,
  onDecided,
}: {
  api: ApiClient;
  row: Row;
  position: { index: number; total: number };
  decides: boolean;
  own: boolean;
  openUrl: (url: string) => void;
  onMove: (by: -1 | 1) => void;
  onClose: () => void;
  onDialog: (kind: "lower" | "ask" | "reject") => void;
  onDecided: (f: Flash) => void;
}) {
  const [state, reload] = useLoad(() => taxProof(api, row.id), [api, row.id]);
  const [tab, setTab] = useState<Tab>("proof");
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const label = proofWords(row.section, row.item).label;
  const cap = verifyCap(row);
  const status = state.kind === "ok" ? state.data.status : row.status;

  function keys(e: KeyboardEvent) {
    if (!e.altKey) return;
    if (e.key === "ArrowUp" && position.index > 0) {
      e.preventDefault();
      onMove(-1);
    }
    if (e.key === "ArrowDown" && position.index < position.total - 1) {
      e.preventDefault();
      onMove(1);
    }
  }

  async function act(name: string, run: () => Promise<Result<TaxProof>>, done: (p: TaxProof) => Flash) {
    setBusy(name);
    setProblem(null);
    const r = await run();
    setBusy(null);
    if (r.kind === "ok") return onDecided(done(r.data));
    if (r.kind === "signed_out") return goToSignIn();
    setProblem(proofRefusal(r));
  }

  async function download(f: FileInfo) {
    setProblem(null);
    setBusy(`dl-${f.id}`);
    const r = await downloadLink(api, f.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" && isWebUrl(r.data.url)) return openUrl(r.data.url);
    setProblem(r.kind === "ok" || r.kind === "not_found" ? "This file can't be downloaded. Refresh the page." : failMessage(r));
  }

  const actions = decides ? (
    status === "verified" || status === "rejected" ? (
      <button type="button" className={cn(buttonClass, "h-8")} disabled={busy !== null} onClick={() => void act("undo", () => undoTaxProof(api, row.id), () => ({ title: "Back to review", detail: `${row.employee.name} · ${label}` }))}>
        <Busy busy={busy === "undo"} label="Undoing the decision" icon={Undo2}>
          Undo
        </Busy>
      </button>
    ) : (
      <>
        {status === "submitted" && (
          <button type="button" className={cn(buttonClass, "h-8")} disabled={busy !== null} onClick={() => onDialog("ask")}>
            Ask for info
          </button>
        )}
        <button type="button" className={cn(buttonClass, "h-8")} disabled={busy !== null} onClick={() => onDialog("reject")}>
          Reject
        </button>
        <button type="button" className={cn(buttonClass, "h-8")} disabled={busy !== null} onClick={() => onDialog("lower")}>
          Verify a lower amount
        </button>
        <button
          type="button"
          className={cn(primaryClass, "h-8")}
          disabled={busy !== null}
          onClick={() => void act("verify", () => verifyTaxProof(api, row.id), (p) => ({ title: `Verified ${money(p.verified ?? cap)}`, detail: `${row.employee.name} · ${label}` }))}
        >
          <Busy busy={busy === "verify"} label="Verifying" icon={Check}>
            {`Verify ${money(cap)}`}
          </Busy>
        </button>
      </>
    )
  ) : own ? (
    <p className="text-[12.5px] text-ac-muted">This is your own proof. Another payroll manager decides it.</p>
  ) : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent onKeyDown={keys} className={cn(drawerClass, "sm:max-w-[480px]")}>
        <div className="flex items-start gap-3 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <Avatar name={row.employee.name} size={36} />
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="pr-0">{label}</DialogTitle>
              <StatusBadge status={status} />
            </div>
            <DialogDescription className="break-words">{[row.employee.name, row.employee.code, row.branch].filter(Boolean).join(" · ")}</DialogDescription>
            <span className="inline-flex w-fit items-center rounded bg-ac-surface-2 px-2 py-0.5 text-[12px] text-ac-fg-2 tabular-nums">{`Declared ${money(row.declared)}`}</span>
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2 border-b border-ac-border px-5 py-3">{actions}</div>}
        <div role="tablist" aria-label="Proof sections" className={cn(tabStripClass, "mx-0 px-5")}>
          {(
            [
              ["proof", "Proof", "receipt"],
              // UX-D-042: "Documents", not the design's "Document": a proof holds up to five files
              // (TaxProof.files), so the tab lists them all (recorded deviation).
              ["docs", "Documents", "folder"],
            ] as const
          ).map(([t, words, icon]) => (
            <button
              key={t}
              id={`proof-tab-${t}`}
              type="button"
              role="tab"
              aria-selected={tab === t}
              aria-controls={`proof-pane-${t}`}
              tabIndex={tab === t ? 0 : -1}
              onClick={() => setTab(t)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  const next = t === "proof" ? "docs" : "proof";
                  setTab(next);
                  document.getElementById(`proof-tab-${next}`)?.focus();
                }
              }}
              className={cn(tabClass(tab === t), "h-10")}
            >
              <TabIcon icon={icon} />
              {words}
            </button>
          ))}
        </div>
        {/* Focusable, so a keyboard can scroll it on a short screen (axe scrollable-region-focusable). */}
        <div
          role="tabpanel"
          id={`proof-pane-${tab}`}
          aria-labelledby={`proof-tab-${tab}`}
          tabIndex={0}
          className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
        >
          {problem && (
            <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg">
              {problem}
            </p>
          )}
          {state.kind === "loading" ? (
            <LoadingRows rows={4} label="Loading the proof" />
          ) : state.kind !== "ok" ? (
            <ErrorState message={state.kind === "not_found" ? "This proof no longer exists. Refresh the page." : failMessage(state)} onRetry={reload} />
          ) : tab === "proof" ? (
            <ProofPane d={state.data} />
          ) : (
            <DocsPane d={state.data} busy={busy} onDownload={(f) => void download(f)} />
          )}
        </div>
        <div className="flex items-center gap-2 border-t border-ac-border px-5 py-2.5 text-[12px] text-ac-muted">
          <span className="flex-1 tabular-nums">{`${position.index + 1} of ${position.total}`}</span>
          <IconTip tip="Previous proof">
            <button type="button" className={cn(buttonClass, "h-7 px-2")} aria-label="Previous proof" disabled={position.index === 0} onClick={() => onMove(-1)}>
              <ChevronUp aria-hidden="true" className="size-3.5" />
            </button>
          </IconTip>
          <IconTip tip="Next proof">
            <button type="button" className={cn(buttonClass, "h-7 px-2")} aria-label="Next proof" disabled={position.index >= position.total - 1} onClick={() => onMove(1)}>
              <ChevronDown aria-hidden="true" className="size-3.5" />
            </button>
          </IconTip>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ProofPane({ d }: { d: TaxProofDetail }) {
  const claimed = paise(d.claimed);
  const declared = paise(d.declared);
  return (
    <>
      {claimed < declared && (
        <Alert tone="warning" title="Proof is lower than declared">
          {`Verify the proof amount; TDS uses it once proofs are due. Difference ${money(rupees(declared - claimed))}.`}
        </Alert>
      )}
      {claimed > declared && (
        <Alert tone="info" title="Proof is higher than declared">
          {`Verify at most the declared ${money(d.declared)}.`}
        </Alert>
      )}
      {d.reason && (
        <Alert tone={d.status === "rejected" ? "error" : d.status === "needs_info" ? "warning" : "info"} title={d.status === "rejected" ? "Rejected" : d.status === "needs_info" ? "Asked for more" : "Reason given"}>
          {d.reason}
        </Alert>
      )}
      <section aria-labelledby="proof-amounts-h" className="grid gap-1">
        <h3 id="proof-amounts-h" className="text-[13px] font-semibold text-ac-fg">
          Amounts
        </h3>
        <dl className="text-[13px]">
          <Kv k="Declared" v={<span className="tabular-nums">{money(d.declared)}</span>} />
          <Kv k="Proof submitted" v={<span className="tabular-nums">{money(d.claimed)}</span>} />
          <Kv k="Eligible limit" v={d.eligibleLimit ? `${money(d.eligibleLimit)} (provisional; guidance only)` : "None set for this section"} />
          <Kv k="Verified" v={d.verified ? <span className="font-semibold tabular-nums">{money(d.verified)}</span> : "Not yet"} />
          <Kv
            k="Reviewed by"
            v={
              d.reviewedBy ? (
                <>
                  <span>{d.reviewedBy.name}</span>
                  {d.reviewedAt && <span className="text-ac-muted">{` · ${dayOf(d.reviewedAt)}`}</span>}
                </>
              ) : (
                "Not yet"
              )
            }
          />
          <Kv k="Round" v={`${d.round} · submitted ${dayOf(d.submittedAt)}`} />
        </dl>
      </section>
      {d.particulars && <Particulars p={d.particulars} />}
      <section aria-labelledby="proof-history-h" className="grid gap-1.5">
        <h3 id="proof-history-h" className="text-[13px] font-semibold text-ac-fg">
          History
        </h3>
        <ol className="grid gap-2">
          {d.history.map((e, i) => (
            <li key={i} className="grid gap-0.5 rounded-lg bg-ac-surface-2 px-3 py-2 text-[12.5px]">
              <span className="font-medium text-ac-fg">{eventWords(e)}</span>
              <span className="text-[12px] text-ac-muted">{dayOf(e.at)}</span>
              {e.reason && <span className="break-words text-ac-fg-2">{e.reason}</span>}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

function DocsPane({ d, busy, onDownload }: { d: TaxProofDetail; busy: string | null; onDownload: (f: FileInfo) => void }) {
  const chip = (f: FileInfo) => (
    <FileChip key={f.id} name={f.originalName} detail={`${formatSize(f.sizeBytes)} · ${dayOf(f.createdAt)}`}>
      <IconTip tip={`Download ${f.originalName}`}>
        <button type="button" aria-label={`Download ${f.originalName}`} className={cn(buttonClass, "h-7 px-2")} disabled={busy !== null} onClick={() => onDownload(f)}>
          <Busy busy={busy === `dl-${f.id}`} label="Downloading" icon={Download} iconClassName="size-3.5">
            {null}
          </Busy>
        </button>
      </IconTip>
    </FileChip>
  );
  return (
    <>
      <p className="text-[12.5px] text-ac-muted">Files download to check them; each download is recorded.</p>
      <section aria-labelledby="proof-files-h" className="grid gap-2">
        <h3 id="proof-files-h" className="text-[13px] font-semibold text-ac-fg">
          {`This round (${d.round})`}
        </h3>
        {d.files.length ? d.files.map(chip) : <p className="text-[12.5px] text-ac-muted">No files in this round.</p>}
      </section>
      {d.earlierFiles.length > 0 && (
        <section aria-labelledby="proof-earlier-h" className="grid gap-2">
          <h3 id="proof-earlier-h" className="text-[13px] font-semibold text-ac-fg">
            Earlier rounds
          </h3>
          {d.earlierFiles.map(chip)}
        </section>
      )}
    </>
  );
}

// ---- Decisions that need words ----

function ReasonArea({ label, value, error, onChange }: { label: string; value: string; error?: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-[13px] text-ac-fg">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={500}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-e` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-[84px] rounded-lg border border-ac-input bg-ac-card px-3 py-2 text-[13px] text-ac-fg outline-none focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 aria-invalid:border-ac-error"
      />
      {error && (
        <p id={`${id}-e`} className="text-[12px] text-ac-error">
          {error}
        </p>
      )}
    </div>
  );
}

const REASON = "Give a reason, in 3 to 500 characters.";
const badReason = (r: string) => r.trim().length < 3 || r.trim().length > 500;

function ReasonDialog({ api, kind, row, onClose, onDone }: { api: ApiClient; kind: "ask" | "reject"; row: Row; onClose: () => void; onDone: (f: Flash) => void }) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = proofWords(row.section, row.item).label;
  async function submit() {
    setTried(true);
    setProblem(null);
    if (badReason(reason)) return;
    setBusy(true);
    const r = kind === "ask" ? await askTaxProofInfo(api, row.id, reason.trim()) : await rejectTaxProof(api, row.id, reason.trim());
    setBusy(false);
    if (r.kind === "ok")
      return onDone(kind === "ask" ? { title: `Asked ${firstName(row.employee.name)} for more documents`, detail: `${label}; they see your reason.` } : { title: "Proof rejected", detail: `${row.employee.name} · ${label}; they see your reason.` });
    if (r.kind === "signed_out") return goToSignIn();
    setProblem(proofRefusal(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={kind === "ask" ? `Ask ${row.employee.name} for more` : `Reject ${row.employee.name}'s proof?`}
      description={`${label} · proof of ${money(row.claimed)}. ${kind === "ask" ? "They can submit again with what you ask for." : "It then counts as nil; they can submit again."}`}
      submitLabel={kind === "ask" ? "Send" : "Reject proof"}
      tone={kind === "reject" ? "danger" : undefined}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <ReasonArea label={kind === "ask" ? "What is missing" : "Reason, for the employee"} value={reason} onChange={setReason} error={tried && badReason(reason) ? REASON : undefined} />
    </FormDialog>
  );
}

function LowerDialog({ api, row, onClose, onDone }: { api: ApiClient; row: Row; onClose: () => void; onDone: (f: Flash) => void }) {
  const cap = verifyCap(row);
  const [amount, setAmount] = useState(String(paise(cap) / 100n));
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const label = proofWords(row.section, row.item).label;
  const value = wholeRupees(amount);
  const amountError = !value ? "Enter an amount above nil, in whole rupees, or reject the proof." : paise(value) > paise(cap) ? `Verify at most ${money(cap)}, the lower of the proof and the declared amount.` : undefined;
  const reasonNeeded = !!value && paise(value) < paise(cap);
  const reasonError = (reasonNeeded || reason.trim()) && badReason(reason) ? REASON : undefined;

  async function submit() {
    setTried(true);
    setProblem(null);
    if (amountError || reasonError || !value) return;
    setBusy(true);
    const r = await verifyTaxProof(api, row.id, { verified: value, ...(reason.trim() ? { reason: reason.trim() } : {}) });
    setBusy(false);
    if (r.kind === "ok") return onDone({ title: `Verified ${money(r.data.verified ?? value)}`, detail: `${row.employee.name} · ${label}; they see your reason.` });
    if (r.kind === "signed_out") return goToSignIn();
    setProblem(proofRefusal(r));
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Verify a lower amount"
      description={`${row.employee.name} · ${label} · at most ${money(cap)}. A lower amount needs a reason the employee sees.`}
      submitLabel="Verify"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField label="Verified amount (₹)" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} error={tried ? amountError : undefined} />
      <ReasonArea label="Reason, for the employee" value={reason} onChange={setReason} error={tried ? reasonError : undefined} />
    </FormDialog>
  );
}
