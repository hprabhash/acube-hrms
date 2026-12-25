"use client";
// The employee's reimbursements and the claims they approve (CLM-001; IMP-113;
// Reimbursements.dc.html, employee and manager views; DESIGN_SPEC_REIMBURSEMENTS.md). Every type,
// limit, balance, figure and approver comes from the API (IMP-111, IMP-112); the rules are
// provisional (BR-CLM-001, BR-APR-001 open). Not drawn, because the API has no source for them:
// the design's KPI offsets, "Next credit" and "15 Mar" dates, and the manager KPIs other than
// "Waiting for you". Project additions: the Withdrawn status (withdrawal keeps the claim), the "no
// claims yet" empty state, a reason for every rejection, and the team tabs only for someone who
// approves claims. IMP-167 (owner decision 2026-12-16 item 13): a claim above the company's bill
// threshold carries uploaded bills (scanned, the claimant's own); at or below it the bill is declared.
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, Plus } from "lucide-react";
import type { ApiClient, Schemas } from "@acube/api-client";
import { buttonClass, cardClass, EmptyState, ErrorState, inputClass, LoadingRows, PageHeader, primaryClass } from "@/components/app/kit";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { RadioGroup } from "@/components/app/radio-group";
import { goToSignIn } from "@/components/app/use-load";
import { failMessage, type Result } from "@/lib/api-result";
import { FileChip, FileDropZone } from "@/features/files/file-parts";
import { UPLOAD_HINT, uploadFile, type UploadStage } from "@/features/files/upload";
import { cn } from "@/lib/utils";
import { listMyAssignments } from "@/features/projects/projects-client";
import { Kpi, Kpis } from "./payroll-reports";
import { decideClaim, myReimbursements, removeClaimBill, submitClaim, teamReimbursements, withdrawClaim, type Claim, type ClaimType } from "./payroll-client";
import { money, paise, rupees } from "./payroll-logic";
import { needsUpload } from "./claim-settings-client";
import {
  ClaimSheet,
  ClaimsTable,
  claimRefusal,
  drawerClass,
  hasExcess,
  Messages,
  plural,
  plainQuantity,
  QUANTITY,
  rateAllows,
  rateLimitText,
  blockText,
  ReasonDialog,
  SectionTabs,
  TabPane,
  taxYearWords,
  UNIT_WORDS,
  useOpened,
  type ClaimRow,
  type Flash,
} from "./reimbursement-parts";
import { Busy } from "@/components/app/busy";

type Mine = Schemas["MyReimbursements"];
type Team = Schemas["TeamReimbursements"];
type TeamRow = Team["claims"][number];
type Project = { id: string; name: string };
type Load<T> = { kind: "loading" } | Result<T>;

const SUBTITLE = "Claim money you spent on work, and use your tax-free benefits with bills. Verified claims are paid with the next salary.";

function useRead<T>(read: () => Promise<Result<T>>, version: number): Load<T> {
  const [state, setState] = useState<Load<T>>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    void read().then((r) => {
      if (!live) return;
      if (r.kind === "signed_out") goToSignIn();
      else setState(r);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read is fixed per screen; version asks again
  }, [version]);
  return state;
}

export function MyReimbursements({ api, putFetch }: { api: ApiClient; putFetch?: typeof fetch }) {
  const [mineVersion, setMineVersion] = useState(0);
  const [teamVersion, setTeamVersion] = useState(0);
  // The API sends null for an empty list in these two (Go nil slices), so read null as empty.
  const mine = useRead(
    async () => {
      const r = await myReimbursements(api);
      return r.kind === "ok" ? { ...r, data: { ...r.data, types: r.data.types ?? [], claims: r.data.claims ?? [] } } : r;
    },
    mineVersion,
  );
  const team = useRead(
    async () => {
      const r = await teamReimbursements(api);
      return r.kind === "ok" ? { ...r, data: { ...r.data, claims: r.data.claims ?? [] } } : r;
    },
    teamVersion,
  );
  const projects = useRead(async (): Promise<Result<Project[]>> => {
    const r = await listMyAssignments(api);
    if (r.kind !== "ok") return r;
    const seen = new Map<string, Project>();
    for (const a of r.data.data) seen.set(a.project.id, { id: a.project.id, name: a.project.name });
    return { kind: "ok", data: [...seen.values()] };
  }, 0);
  const [tab, setTab] = useState<"team" | "mine">("team");
  const [form, setForm] = useState<{ typeId: string | null; again?: Claim } | null>(null);
  const [flash, setFlash] = useState<Flash>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const reloadMine = () => setMineVersion((n) => n + 1);
  const reloadTeam = () => setTeamVersion((n) => n + 1);

  if (mine.kind === "loading" || team.kind === "loading") return <LoadingRows rows={4} label="Loading your claims" />;
  const teamRows = team.kind === "ok" ? team.data.claims : [];
  const hasTeam = teamRows.length > 0;
  const noRecord = mine.kind === "conflict" && mine.code === "no_employee_record";
  if (noRecord && !hasTeam && team.kind === "ok")
    return <EmptyState title="No claims for this account">{claimRefusal(mine)}</EmptyState>;
  const d = mine.kind === "ok" ? mine.data : null;
  const types = d?.types ?? [];

  const shout = (f: Flash) => {
    setProblem(null);
    setFlash(f);
  };

  const minePane = (
    <MinePane
      api={api}
      state={mine}
      onRetry={reloadMine}
      onClaim={(typeId) => setForm({ typeId })}
      onClaimAgain={(again) => setForm({ typeId: again.type.id, again })}
      onFlash={shout}
      onProblem={(p) => (setFlash(null), setProblem(p))}
      onChanged={reloadMine}
    />
  );

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Reimbursements"
        description={SUBTITLE}
        actions={
          d && (
            <button type="button" className={primaryClass} disabled={types.length === 0} onClick={() => setForm({ typeId: null })}>
              <Plus aria-hidden="true" className="size-[15px]" />
              New claim
            </button>
          )
        }
      />
      <Messages flash={flash} problem={problem} />
      {team.kind !== "ok" && <ErrorState message={`The claims you approve could not be read. ${failMessage(team)}`} onRetry={reloadTeam} />}
      {hasTeam ? (
        <>
          <SectionTabs
            tabs={[
              ["team", "Team claims", "team"],
              ["mine", "My claims", "claim"],
            ]}
            value={tab}
            onChange={setTab}
          />
          {tab === "team" ? (
            <TabPane id="team">
              <TeamPane
                api={api}
                team={team.kind === "ok" ? team.data : null}
                onFlash={shout}
                onProblem={(p) => (setFlash(null), setProblem(p))}
                onChanged={reloadTeam}
              />
            </TabPane>
          ) : (
            <TabPane id="mine">{minePane}</TabPane>
          )}
        </>
      ) : (
        minePane
      )}
      {form && d && (
        <ClaimForm
          api={api}
          mine={d}
          putFetch={putFetch}
          projects={projects.kind === "ok" ? projects.data : []}
          typeId={form.typeId}
          again={form.again}
          onClose={() => setForm(null)}
          onDone={(c) => {
            setForm(null);
            shout({ title: `Claim submitted · ${money(c.value)}`, detail: c.approver ? `${c.approver} will review it, then payroll.` : "Payroll will verify it." });
            reloadMine();
          }}
        />
      )}
    </div>
  );
}

// ---- The employee's own claims ----

function MinePane({
  api,
  state,
  onRetry,
  onClaim,
  onClaimAgain,
  onFlash,
  onProblem,
  onChanged,
}: {
  api: ApiClient;
  state: Result<Mine>;
  onRetry: () => void;
  onClaim: (typeId: string | null) => void;
  /** Z-26b: claim again a claim payroll sent back. */
  onClaimAgain: (c: Claim) => void;
  onFlash: (f: Flash) => void;
  onProblem: (p: string) => void;
  onChanged: () => void;
}) {
  const sheet = useOpened();
  const [busy, setBusy] = useState(false);
  if (state.kind === "conflict" && state.code === "no_employee_record") return <EmptyState title="No claims for this account">{claimRefusal(state)}</EmptyState>;
  if (state.kind !== "ok") return <ErrorState message={failMessage(state)} onRetry={onRetry} />;
  const d = state.data;
  const year = taxYearWords(d.taxYear.start, d.taxYear.end);
  const limited = d.types.filter((t) => t.yearLimit !== null);
  const left = limited.reduce((s, t) => s + paise(t.left ?? "0"), 0n);
  const rows: ClaimRow[] = d.claims.map((claim) => ({ claim }));

  async function withdraw(c: Claim) {
    setBusy(true);
    const r = await withdrawClaim(api, c.id);
    setBusy(false);
    if (r.kind === "ok") {
      sheet.close();
      onFlash({ title: `${c.number} withdrawn` });
      onChanged();
    } else if (r.kind === "signed_out") goToSignIn();
    else onProblem(r.kind === "conflict" && r.code === "not_pending" ? "Only a claim payroll has not verified can be withdrawn." : claimRefusal(r));
  }

  async function removeBill(c: Claim, fileId: string) {
    const r = await removeClaimBill(api, c.id, fileId);
    if (r.kind === "ok") {
      sheet.close();
      onFlash({ title: `Bill removed from ${c.number}` });
      onChanged();
    } else if (r.kind === "signed_out") goToSignIn();
    else
      onProblem(
        r.kind === "conflict" && r.code === "not_removable"
          ? "Someone has acted on this claim since, so its bills stay. Withdraw it and claim again."
          : r.kind === "conflict" && r.code === "last_bill"
            ? "A claim keeps at least one bill. To replace it, withdraw the claim and claim again."
            : claimRefusal(r),
      );
  }

  return (
    <>
      <Kpis label="Reimbursements at a glance">
        <Kpi label="Claimed this year" value={money(d.totals.claimed)} detail={plural(d.totals.claims, "claim")} />
        <Kpi label="Waiting" value={money(d.totals.waiting)} detail={`${plural(d.totals.waitingClaims, "claim")} with the approver or payroll`} />
        <Kpi label="Verified for payroll" value={money(d.totals.verified)} detail="Paid with the next salary" />
        <Kpi label="Tax-free balance left" value={money(rupees(left))} detail={`Tax year ${year}`} />
      </Kpis>
      {d.types.length === 0 && (
        <p role="note" className="rounded-[10px] bg-ac-info-soft px-3.5 py-3 text-[13px] text-ac-fg-2">
          Payroll has not set up claim types yet. You can claim once they add them.
        </p>
      )}
      {limited.length > 0 && <Benefits year={year} types={limited} onClaim={onClaim} />}
      <ClaimsTable
        id="my-claims"
        title="Claims"
        label="Your claims"
        rows={rows}
        withSegment
        onOpen={sheet.open}
        empty={
          <>
            <p className="text-[13px] font-semibold text-ac-fg">No claims yet</p>
            <p className="mt-1 text-[12.5px] text-ac-muted">Claims you make appear here, with each step until they are paid with your salary.</p>
          </>
        }
      />
      {sheet.row && sheet.opened && (
        <ClaimSheet
          api={api}
          row={sheet.row}
          position={{ index: sheet.opened.index, total: sheet.opened.list.length }}
          onMove={sheet.move}
          onClose={sheet.close}
          onRemoveBill={(fileId) => removeBill(sheet.row!.claim, fileId)}
          actions={
            sheet.row.claim.status === "submitted" || sheet.row.claim.status === "approved" ? (
              <button type="button" className={cn(buttonClass, "h-8")} disabled={busy} onClick={() => void withdraw(sheet.row!.claim)}>
                <Busy busy={busy} label="Withdrawing…">
                  Withdraw claim
                </Busy>
              </button>
            ) : sheet.row.claim.sentBack && !sheet.row.claim.sentBack.claimedAgain ? (
              <button type="button" className={cn(primaryClass, "h-8")} onClick={() => (sheet.close(), onClaimAgain(sheet.row!.claim))}>
                Claim again
              </button>
            ) : undefined
          }
        />
      )}
    </>
  );
}

function Benefits({ year, types, onClaim }: { year: string; types: Mine["types"]; onClaim: (typeId: string) => void }) {
  return (
    <section aria-labelledby="claims-benefits-h" className={cn(cardClass, "flex flex-col gap-3.5 px-5 py-[18px] shadow-xs")}>
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 id="claims-benefits-h" className="flex-1 text-[15px] font-semibold text-ac-fg">
          {`Your tax-free benefits · Tax year ${year}`}
        </h2>
        <span className="text-[12px] text-ac-muted">Claimed with bills, against the year&apos;s limit set by payroll</span>
      </div>
      <div className="grid grid-cols-2 gap-3 min-[1101px]:grid-cols-4">
        {types.map((t) => {
          const limit = paise(t.yearLimit ?? "0");
          const used = paise(t.used);
          const pct = limit > 0n ? Math.min(100, Math.round(Number((used * 10000n) / limit) / 100)) : 0;
          const leftWords = money(t.left ?? "0");
          return (
            <div key={t.type.id} role="group" aria-labelledby={`claims-benefit-${t.type.id}`} className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-ac-border bg-ac-card p-3.5">
              <span className="flex min-w-0 items-start gap-2">
                <span className="grid min-w-0 flex-1">
                  <span id={`claims-benefit-${t.type.id}`} className="text-[13px] font-semibold break-words text-ac-fg">
                    {t.type.name}
                  </span>
                  <span className="text-[11px] break-words text-ac-muted">{t.type.limitNote}</span>
                </span>
                {/* The name starts with the visible word (WCAG 2.5.3, axe label-content-name-mismatch). */}
                <button type="button" aria-label={`Claim ${t.type.name}, ${leftWords} left`} onClick={() => onClaim(t.type.id)} className={cn(buttonClass, "h-7 shrink-0 px-2.5 text-[12px]")}>
                  Claim
                </button>
              </span>
              <span role="progressbar" aria-label={`${t.type.name} used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="block h-1.5 overflow-hidden rounded-full bg-ac-surface-2">
                <span className={cn("block h-full rounded-full", pct >= 90 ? "bg-ac-warning" : "bg-ac-primary")} style={{ width: `${pct}%` }} />
              </span>
              <span className="flex flex-wrap justify-between gap-x-2 text-[12px]">
                <span className="text-ac-fg-2 tabular-nums">{`${money(t.used)} of ${money(t.yearLimit ?? "0")}`}</span>
                <span className="font-semibold text-ac-fg tabular-nums">{`${leftWords} left`}</span>
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---- Claims the caller approves (the manager step, decided in the approvals inbox) ----

function TeamPane({
  api,
  team,
  onFlash,
  onProblem,
  onChanged,
}: {
  api: ApiClient;
  team: Team | null;
  onFlash: (f: Flash) => void;
  onProblem: (p: string) => void;
  onChanged: () => void;
}) {
  const sheet = useOpened();
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<TeamRow | null>(null);
  const [excess, setExcess] = useState<TeamRow | null>(null);
  if (!team) return null;
  const byId = new Map(team.claims.map((r) => [r.claim.id, r]));
  const rows: ClaimRow[] = team.claims.map((r) => ({ claim: r.claim, employee: r.employee }));
  const pendingOf = (r: ClaimRow) => {
    const t = byId.get(r.claim.id);
    return t && t.approval.pending && t.claim.status === "submitted" ? t : null;
  };

  const approved = (t: TeamRow) => {
    sheet.close();
    onFlash({ title: `${t.claim.number} approved`, detail: `${money(t.claim.value)} goes to payroll to verify.` });
    onChanged();
  };
  async function approve(t: TeamRow) {
    // An excess over the business limit is approved only with a reason (Z-26a; D-18 (1)).
    if (hasExcess(t.claim)) return void (sheet.close(), setExcess(t));
    setBusy(t.claim.id);
    const r = await decideClaim(api, t.approval.requestId, t.approval.stepId, "approve");
    setBusy(null);
    if (r.kind === "ok") approved(t);
    else if (r.kind === "signed_out") goToSignIn();
    else onProblem(claimRefusal(r));
  }

  const decisions = (r: ClaimRow, h = "h-8"): ReactNode => {
    const t = pendingOf(r);
    if (!t) return null;
    return (
      <>
        <button type="button" aria-label={`Reject ${r.claim.number}`} className={cn(buttonClass, h)} disabled={busy !== null} onClick={() => (sheet.close(), setRejecting(t))}>
          Reject
        </button>
        <button type="button" aria-label={`Approve ${r.claim.number}`} className={cn(primaryClass, h)} disabled={busy !== null} onClick={() => void approve(t)}>
          <Busy busy={Boolean(busy === t.claim.id)} label="Approving…">
            Approve
          </Busy>
        </button>
      </>
    );
  };

  return (
    <>
      <Kpis label="Team claims at a glance" className="md:grid-cols-1">
        <Kpi label="Waiting for you" value={team.waiting} detail={`${money(team.waitingTotal)} in total`} />
      </Kpis>
      <ClaimsTable
        id="team-claims"
        title="Claims"
        label="Team claims"
        rows={rows}
        withEmployee
        actions={(r) => decisions(r)}
        onOpen={sheet.open}
        empty={<p className="text-[13px] text-ac-muted">No claims wait for you.</p>}
      />
      {sheet.row && sheet.opened && (
        <ClaimSheet
          api={api}
          row={sheet.row}
          position={{ index: sheet.opened.index, total: sheet.opened.list.length }}
          onMove={sheet.move}
          onClose={sheet.close}
          actions={pendingOf(sheet.row) ? decisions(sheet.row) : undefined}
        />
      )}
      {excess && (
        <ReasonDialog
          mode="approve"
          row={{ claim: excess.claim, employee: excess.employee }}
          onClose={() => setExcess(null)}
          send={(reason) => decideClaim(api, excess.approval.requestId, excess.approval.stepId, "approve", reason)}
          onDone={() => {
            approved(excess);
            setExcess(null);
          }}
        />
      )}
      {rejecting && (
        <ReasonDialog
          row={{ claim: rejecting.claim, employee: rejecting.employee }}
          onClose={() => setRejecting(null)}
          send={(reason) => decideClaim(api, rejecting.approval.requestId, rejecting.approval.stepId, "reject", reason)}
          onDone={() => {
            onFlash({ title: `${rejecting.claim.number} rejected`, detail: `${rejecting.employee.name} sees your reason.` });
            setRejecting(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

// ---- The claim form (L1365-1429, L2356-2365) ----

type Field = "type" | "date" | "amount" | "quantity" | "purpose" | "bill" | "project";

const AMOUNT = /^\d{1,7}(\.\d{1,2})?$/;
const normalise = (v: string) => {
  const [w, f = ""] = v.trim().split(".");
  return `${Number(w)}.${(f + "00").slice(0, 2)}`;
};
const localToday = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
};

/** The client's checks, mirroring the API's (IMP-111): required fields, a bill where the type
 * needs one, and what is left of a tax-free benefit's year; IMP-167: an uploaded bill above the
 * company's threshold (bills: the uploads ready to send). */
export function claimErrors(
  v: { type: ClaimType | null; left: string | null; date: string; amount: string; purpose: string; bill: boolean; bills?: number; threshold?: string },
  taxYear: { start: string; end: string },
): Partial<Record<Field, string>> {
  const e: Partial<Record<Field, string>> = {};
  if (!v.type) e.type = "Claim type is required.";
  if (!v.date) e.date = "Expense date is required.";
  const amount = v.amount.trim();
  if (!amount) e.amount = "Amount is required.";
  else if (!AMOUNT.test(amount) || paise(normalise(amount)) <= 0n || paise(normalise(amount)) > paise("1000000.00"))
    e.amount = "Enter an amount more than zero and at most ₹10,00,000.";
  else if (v.type && v.left !== null && (!v.date || (v.date >= taxYear.start && v.date <= taxYear.end)) && paise(normalise(amount)) > paise(v.left))
    e.amount = `Only ${money(v.left)} of your ${v.type.name} limit is left this year.`;
  const purpose = v.purpose.trim();
  if (!purpose) e.purpose = "What was it for? is required.";
  else if (purpose.length < 3) e.purpose = "Say what it was for, in 3 to 300 characters.";
  const bills = v.bills ?? 0;
  if (v.threshold !== undefined && !e.amount && bills === 0 && needsUpload(amount, v.threshold))
    e.bill = `Upload the bill: a claim above ${money(v.threshold)} needs one.`;
  else if (v.type?.billRequired && !v.bill && bills === 0) e.bill = `${v.type.name} needs a bill.`;
  return e;
}

const MAX_BILLS = 5;
type Chosen = { key: number; file: File; stage: UploadStage | "ready" | "failed"; id?: string; message?: string; pendingId?: string };
const STAGE_WORDS: Record<UploadStage, string> = { uploading: "Uploading…", checking: "Checking the file…" };

function ClaimForm({
  api,
  mine,
  putFetch,
  projects,
  typeId: preset,
  again,
  onClose,
  onDone,
}: {
  api: ApiClient;
  mine: Mine;
  putFetch?: typeof fetch;
  projects: Project[];
  typeId: string | null;
  /** Z-26b: the claim payroll sent back, claimed again; the form starts from it. */
  again?: Claim;
  onClose: () => void;
  onDone: (c: Claim) => void;
}) {
  const [typeId, setTypeId] = useState<string | null>(preset);
  const [date, setDate] = useState(again?.expenseDate ?? "");
  const [amount, setAmount] = useState(again?.value ?? "");
  const [qty, setQty] = useState(again?.businessLimit ? plainQuantity(again.businessLimit.quantity) : "");
  const [purpose, setPurpose] = useState(again?.purpose ?? "");
  const [projectId, setProjectId] = useState<string>(again?.project?.id ?? "");
  const [bill, setBill] = useState(true);
  const [tried, setTried] = useState(false);
  const [server, setServer] = useState<Partial<Record<Field, string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [files, setFiles] = useState<Chosen[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const seq = useRef(0);
  const ids = { date: useId(), amount: useId(), qty: useId(), purpose: useId(), bill: useId(), err: useId(), hint: useId() };
  const item = mine.types.find((t) => t.type.id === typeId) ?? null;
  const type = item?.type ?? null;
  const rules = mine.rules;
  const ready = files.filter((f) => f.stage === "ready" && f.id);
  const working = files.some((f) => f.stage === "uploading" || f.stage === "checking");
  // Z-26c (D-18 (3)): the type's own bill threshold, else the company's.
  const threshold = type?.billThreshold ?? rules.billThreshold;
  const upload = needsUpload(amount, threshold);
  const errors = claimErrors({ type, left: item?.left ?? null, date, amount, purpose, bill, bills: ready.length, threshold }, mine.taxYear);
  // A business limit per km, night or day (Z-26a; D-18 (1)): the quantity, and the excess shown before sending.
  const rate = type?.businessLimit ?? null;
  const allows = rate ? rateAllows(rate.perUnit, qty) : null;
  if (rate && allows === null) errors.quantity = qty.trim() && !QUANTITY.test(qty.trim()) ? "Enter a number, like 12.5." : `Say how many ${UNIT_WORDS[rate.unit].many}.`;
  const over = allows !== null && !errors.amount && amount.trim() ? paise(normalise(amount)) - allows : 0n;
  const shown: Partial<Record<Field, string>> = { ...(tried ? errors : {}), ...server };
  const who = !type
    ? "Choose a claim type to see who decides."
    : (rules.managerFirst || type.managerStep) && mine.approver
      ? `Goes to ${mine.approver}, then payroll`
      : "Goes to payroll";

  const patch = (key: number, x: Partial<Chosen>) => setFiles((fs) => fs.map((f) => (f.key === key ? { ...f, ...x } : f)));
  async function run(key: number, file: File, resume?: string) {
    const up = await uploadFile(api, file, { purpose: "claim_bill", fetch: putFetch, resume, onStage: (stage) => patch(key, { stage }) });
    if (up.kind === "signed_out") return goToSignIn();
    if (up.kind === "failed") patch(key, { stage: "failed", message: up.message, pendingId: up.pendingFileId });
    else patch(key, { stage: "ready", id: up.file.id, message: undefined, pendingId: undefined });
  }
  function add(chosen: File[]) {
    setNotice(null);
    setServer((s) => ({ ...s, bill: undefined }));
    const take = chosen.slice(0, Math.max(0, MAX_BILLS - files.length));
    if (chosen.length > take.length) setNotice("Add up to five bills to a claim; remove one to add another.");
    const added = take.map((file) => ({ key: ++seq.current, file, stage: "uploading" as const }));
    setFiles((fs) => [...fs, ...added]);
    for (const a of added) void run(a.key, a.file);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setTried(true);
    setServer({});
    setProblem(null);
    if (working) return setProblem("Wait for the bills to finish uploading.");
    if (Object.keys(errors).length || !type) return;
    setBusy(true);
    const r = await submitClaim(api, {
      typeId: type.id,
      expenseDate: date,
      value: normalise(amount),
      purpose: purpose.trim(),
      ...(rate ? { quantity: qty.trim() } : {}),
      ...(again ? { replacesClaimId: again.id } : {}),
      ...(projectId ? { projectId } : {}),
      billKept: bill || ready.length > 0,
      ...(ready.length ? { billFileIds: ready.map((f) => f.id!) } : {}),
    });
    setBusy(false);
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") {
      const f = r.fields;
      const out: Partial<Record<Field, string>> = {};
      if (f.typeId === "benefit_off") out.type = "Tax-free benefit claims are off in your company. Choose another type.";
      else if (f.typeId) out.type = "Choose an active claim type.";
      // Z-26g (D-18 (8)): a journey beyond the type's block.
      if (f.expenseDate === "block_used") out.date = "This block's journeys are already claimed. Choose a date in another block.";
      else if (f.expenseDate) out.date = "The expense date cannot be in the future or before last tax year.";
      if (f.value === "over_limit")
        out.amount = item?.left ? `Only ${money(item.left)} of your ${type.name} limit is left this year.` : `This is more than is left of your ${type.name} limit this year.`;
      else if (f.value === "format") out.amount = "Enter an amount in rupees.";
      else if (f.value) out.amount = "Enter an amount more than zero and at most ₹10,00,000.";
      if (f.purpose) out.purpose = "Say what it was for, in 3 to 300 characters.";
      if (f.quantity) out.quantity = rate ? `Say how many ${UNIT_WORDS[rate.unit].many}.` : "This type takes no quantity.";
      if (f.billKept) out.bill = `${type.name} needs a bill.`;
      if (f.billFileIds === "bill_required") out.bill = `Upload the bill: a claim above ${money(threshold)} needs one.`;
      else if (f.billFileIds) out.bill = "Attach bills you uploaded for this claim, once they have finished uploading.";
      if (f.projectId) out.project = "Choose a project you are assigned to.";
      if (f.replacesClaimId) return setProblem("This claim can no longer be claimed again. Refresh to see it.");
      if (Object.keys(out).length) return setServer(out);
    }
    setProblem(claimRefusal(r));
  }

  const err = (k: Field) =>
    shown[k] ? (
      <p id={`${ids.err}-${k}`} role="alert" className="text-[12px] text-ac-error">
        {shown[k]}
      </p>
    ) : null;
  const described = (k: Field) => (shown[k] ? `${ids.err}-${k}` : undefined);
  const req = (
    <span aria-hidden="true" className="text-ac-error">
      {" *"}
    </span>
  );
  const label = "text-[13px] font-semibold text-ac-fg";
  const chip = (on: boolean) =>
    cn(
      "h-8 rounded-lg border px-2.5 text-[12.5px] outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
      on ? "border-ac-primary bg-ac-primary-soft font-semibold text-ac-primary-soft-fg" : "border-ac-border-strong bg-ac-card text-ac-fg-2 hover:text-ac-fg",
    );

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className={cn(drawerClass, "sm:max-w-[520px]")}>
        <div className="grid gap-1 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <DialogTitle>New reimbursement claim</DialogTitle>
          <DialogDescription>{who}</DialogDescription>
        </div>
        <form noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 content-start gap-x-3 gap-y-4 overflow-y-auto px-5 py-4 sm:grid-cols-2">
            {problem && (
              <p role="alert" className="rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2 text-[13px] text-ac-fg sm:col-span-2">
                {problem}
              </p>
            )}
            {again?.sentBack && (
              <p className="rounded-lg bg-ac-warning-soft px-3 py-2 text-[13px] text-ac-fg-2 sm:col-span-2">{`Claiming again ${again.number}, sent back: ${again.sentBack.note}`}</p>
            )}
            <div className="grid gap-1.5 sm:col-span-2">
              <span className={label} id={`${ids.err}-type-l`}>
                Claim type{req}
              </span>
              <RadioGroup aria-labelledby={`${ids.err}-type-l`} aria-describedby={described("type")} className="flex flex-wrap gap-1.5">
                {mine.types.map((t) => (
                  <button key={t.type.id} type="button" role="radio" aria-checked={typeId === t.type.id} onClick={() => setTypeId(t.type.id)} className={chip(typeId === t.type.id)}>
                    {t.type.name}
                  </button>
                ))}
              </RadioGroup>
              {err("type")}
              {rate && <p className="text-[12px] text-ac-muted">{rateLimitText(rate)}</p>}
              {type?.journeyBlock && <p className="text-[12px] text-ac-muted">{blockText(type.journeyBlock)}</p>}
            </div>
            <div className="grid content-start gap-1.5">
              <label htmlFor={ids.date} className={label}>
                Expense date{req}
              </label>
              <input
                id={ids.date}
                type="date"
                max={localToday()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-invalid={shown.date ? true : undefined}
                aria-describedby={described("date")}
                className={cn(inputClass, "h-[38px] bg-ac-surface-2")}
              />
              {err("date")}
            </div>
            <div className="grid content-start gap-1.5">
              <label htmlFor={ids.amount} className={label}>
                Amount{req}
              </label>
              <span className="relative">
                <input
                  id={ids.amount}
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  aria-invalid={shown.amount ? true : undefined}
                  aria-describedby={described("amount")}
                  className={cn(inputClass, "h-[38px] bg-ac-surface-2 pr-8 tabular-nums")}
                />
                <span aria-hidden="true" className="absolute top-1/2 right-3 -translate-y-1/2 text-[13px] text-ac-muted">
                  ₹
                </span>
              </span>
              {err("amount")}
            </div>
            {rate && (
              <div className="grid content-start gap-1.5 sm:col-span-2">
                <label htmlFor={ids.qty} className={label}>
                  {UNIT_WORDS[rate.unit].label}
                  {req}
                </label>
                <input
                  id={ids.qty}
                  inputMode="decimal"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  aria-invalid={shown.quantity ? true : undefined}
                  aria-describedby={described("quantity") ?? (over > 0n ? `${ids.err}-over` : undefined)}
                  className={cn(inputClass, "h-[38px] bg-ac-surface-2 tabular-nums sm:max-w-[200px]")}
                />
                {err("quantity")}
                {over > 0n && allows !== null && (
                  <p id={`${ids.err}-over`} className="text-[12px] text-ac-warning">
                    {`${money(rupees(over))} above the ${money(rupees(allows))} the limit allows: your approver and payroll decide on it.`}
                  </p>
                )}
              </div>
            )}
            <div className="grid gap-1.5 sm:col-span-2">
              <label htmlFor={ids.purpose} className={label}>
                What was it for?{req}
              </label>
              <input
                id={ids.purpose}
                maxLength={300}
                placeholder="e.g. Cab to the client's office for the sprint review"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                aria-invalid={shown.purpose ? true : undefined}
                aria-describedby={described("purpose")}
                className={cn(inputClass, "h-[38px] bg-ac-surface-2")}
              />
              {err("purpose")}
            </div>
            {projects.length > 0 && (
              <div className="grid gap-1.5 sm:col-span-2">
                <span className={label} id={`${ids.err}-project-l`}>
                  Client project (if billable)
                </span>
                <RadioGroup aria-labelledby={`${ids.err}-project-l`} aria-describedby={described("project")} className="flex flex-wrap gap-1.5">
                  {[{ id: "", name: "Not billable" }, ...projects].map((p) => (
                    <button key={p.id || "none"} type="button" role="radio" aria-checked={projectId === p.id} onClick={() => setProjectId(p.id)} className={chip(projectId === p.id)}>
                      {p.name}
                    </button>
                  ))}
                </RadioGroup>
                {err("project")}
              </div>
            )}
            <div className="grid gap-1.5 sm:col-span-2">
              <FileDropZone
                layout="row"
                multiple
                title={upload ? "Upload the bill (required)" : "Upload the bill"}
                sub={`Required above ${money(threshold)}${type ? ` · Proof needed: ${type.proof}` : ""}`}
                hint={`${UPLOAD_HINT} · up to five files`}
                hintId={ids.hint}
                invalid={!!shown.bill}
                errorId={shown.bill ? `${ids.err}-bill` : undefined}
                disabled={busy || files.length >= MAX_BILLS}
                onFiles={add}
              />
              {files.map((f) => (
                <FileChip
                  key={f.key}
                  name={f.file.name}
                  detail={f.stage === "ready" ? "Ready to submit" : f.stage === "failed" ? f.message : STAGE_WORDS[f.stage]}
                  tone={f.stage === "ready" ? "success" : f.stage === "failed" ? "error" : "muted"}
                  removeLabel={`Remove ${f.file.name}`}
                  disabled={busy || f.stage === "uploading" || f.stage === "checking"}
                  onRemove={() => (setNotice(null), setFiles((fs) => fs.filter((x) => x.key !== f.key)))}
                >
                  {f.stage === "failed" && f.pendingId && (
                    <button type="button" className={cn(buttonClass, "h-7 px-2 text-[12px]")} onClick={() => (patch(f.key, { stage: "checking" }), void run(f.key, f.file, f.pendingId))}>
                      Try again
                    </button>
                  )}
                </FileChip>
              ))}
              {notice && <p className="text-[12px] text-ac-warning">{notice}</p>}
              {!upload && ready.length === 0 && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-ac-border px-3 py-2.5">
                  <label htmlFor={ids.bill} className="grid gap-0.5">
                    <span className="text-[13px] font-semibold text-ac-fg">I have the bill or receipt</span>
                    <span className="text-[12px] text-ac-muted">Keep it until payroll has verified the claim.</span>
                  </label>
                  <Switch id={ids.bill} checked={bill} onCheckedChange={setBill} aria-label="I have the bill or receipt" aria-describedby={described("bill")} />
                </div>
              )}
              {err("bill")}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-ac-border bg-ac-card/90 px-5 py-3">
            <p className="mr-auto text-[12px] text-ac-muted">Verified claims are paid with the next salary run.</p>
            <button type="button" className={buttonClass} disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={primaryClass} disabled={busy}>
              <Busy busy={busy} label="Submitting…" icon={Check} iconClassName="size-[15px]">
                Submit claim
              </Busy>
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
