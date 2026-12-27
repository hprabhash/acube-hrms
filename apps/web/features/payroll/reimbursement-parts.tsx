"use client";
// Pieces shared by the employee's, the team's and payroll's reimbursement views (CLM-001;
// IMP-113; Reimbursements.dc.html): the claim status and its tone, the right-hand drawer (L1365,
// L2181-2186), the record sheet (L1430-1585) with its timeline, the claims table in the kit's
// table pattern (L1064-1361: search, status segment, "Showing n of N") and the reason dialog.
// Every figure, name and date comes from the API. A rejection always carries a reason (IMP-111),
// so "Reject" asks for one, which the design does not. IMP-167: the record sheet lists the bills uploaded
// with a claim (IMP-166), each downloadable through a short-lived link.
import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, ChevronUp, CircleAlert, Download, Receipt, Search, Trash2, TriangleAlert } from "lucide-react";
import type { TabIconName } from "@/components/app/tab-icons";
import type { ApiClient, Schemas } from "@acube/api-client";
import { buttonClass, cardClass, dangerClass, FormDialog, IconTip, inputClass, TabCount, TabIcon, tabClass, tabStripClass, TextField } from "@/components/app/kit";
import { RadioGroup } from "@/components/app/radio-group";
import { SortMenu, sortRows, type SortKey, type SortValue } from "@/components/app/sort-menu";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { goToSignIn } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Fail, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { downloadLink } from "@/features/files/documents-client";
import { FileChip, isWebUrl } from "@/features/files/file-parts";
import { formatSize } from "@/features/files/upload";
import type { Claim } from "./payroll-client";
import { money, monthName, paise, shortMonth } from "./payroll-logic";
import { Busy } from "@/components/app/busy";

export type Person = Schemas["RunPeople"];
export type ClaimRow = { claim: Claim; employee?: Person };

// ---- Business limits (Z-26a; owner decision D-18 (1)) ----

export type RateUnit = Schemas["ClaimRateUnit"];
export const UNIT_WORDS: Record<RateUnit, { label: string; one: string; many: string }> = {
  km: { label: "Kilometres", one: "km", many: "km" },
  night: { label: "Nights", one: "night", many: "nights" },
  day: { label: "Days", one: "day", many: "days" },
};
export const QUANTITY = /^\d{1,6}(\.\d{1,2})?$/;
/** "2" for "2.00", "123.5" for "123.50". */
export const plainQuantity = (q: string) => (q.includes(".") ? q.replace(/0+$/, "").replace(/\.$/, "") : q);
/** What a rate allows for a quantity, to the paisa (half up), or null for a quantity that is not one. */
export function rateAllows(amount: string, qty: string): bigint | null {
  const q = qty.trim();
  if (!QUANTITY.test(q)) return null;
  const [w = "0", f = ""] = q.split(".");
  const hundredths = BigInt(w) * 100n + BigInt((f + "00").slice(0, 2));
  if (hundredths <= 0n) return null;
  return (paise(amount) * hundredths + 50n) / 100n;
}
/** "At most ₹3,000 a night". */
export const rateLimitText = (r: { unit: RateUnit; perUnit: string }) => `At most ${money(r.perUnit)} a ${UNIT_WORDS[r.unit].one}`;
// Z-26g (D-18 (8)): a type's journey block, in words.
export const blockText = (b: { journeys: number; years: number; firstYear: number }) =>
  `${b.journeys} ${b.journeys === 1 ? "journey" : "journeys"} in each ${b.years}-year block from ${b.firstYear}`;
/** "2 nights at ₹3,000 allow ₹6,000". */
export function rateText(r: NonNullable<Claim["businessLimit"]>): string {
  const q = plainQuantity(r.quantity);
  return `${q} ${q === "1" ? UNIT_WORDS[r.unit].one : UNIT_WORDS[r.unit].many} at ${money(r.perUnit)} allow ${money(r.allowed)}`;
}
export const hasExcess = (c: Claim) => !!c.businessLimit && paise(c.businessLimit.excess) > 0n;

// ---- Words ----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "21 Nov 2026" for a date ("2026-11-21"). */
export function day(d: string): string {
  const [y, m, dd] = d.split("-").map(Number);
  return `${dd} ${MONTHS[m! - 1]} ${y}`;
}

/** "22 Nov 2026" for a moment, in the viewer's time zone. */
export function dayOf(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

/** "2026–27" for a tax year running from 1 April. */
export const taxYearWords = (start: string, end: string) => `${start.slice(0, 4)}–${end.slice(2, 4)}`;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A claim's shown status: Paid is a verified claim whose payroll run is paid (IMP-112). */
export type Shown = Claim["status"] | "paid";
const CLAIM_SORTS = [
  { value: "list", label: "List order" },
  { value: "employee", label: "Employee" },
  { value: "type", label: "Claim type" },
  { value: "date", label: "Date" },
  { value: "amount", label: "Amount" },
  { value: "status", label: "Status" },
];
const CLAIM_SORT_KEYS: Record<string, SortKey<ClaimRow>> = {
  employee: (r) => r.employee?.name,
  type: (r) => r.claim.type.name,
  date: (r) => r.claim.expenseDate,
  amount: (r) => Number(r.claim.value),
  status: (r) => shownStatus(r.claim),
};

export const shownStatus = (c: Claim): Shown => (c.status === "verified" && c.paidPeriod ? "paid" : c.status);

// The design's tones (ST, L2292); Withdrawn is a project addition, neutral.
const PILL: Record<Shown, [string, string]> = {
  submitted: ["Submitted", "bg-ac-info-soft text-ac-info"],
  approved: ["Approved", "bg-ac-primary-soft text-ac-primary-soft-fg"],
  verified: ["Verified", "bg-ac-warning-soft text-ac-warning"],
  paid: ["Paid", "bg-ac-success-soft text-ac-success"],
  rejected: ["Rejected", "bg-ac-error-soft text-ac-error"],
  withdrawn: ["Withdrawn", "bg-ac-surface-2 text-ac-fg-2"],
  // Z-26b: payroll's return to the employee, to claim again.
  sent_back: ["Sent back", "bg-ac-warning-soft text-ac-warning"],
};

export function ClaimPill({ claim }: { claim: Claim }) {
  const [label, tone] = PILL[shownStatus(claim)];
  return (
    <span className={cn("inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded px-2 text-[12px] font-semibold whitespace-nowrap", tone)}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

function BillBadge({ kept }: { kept: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center rounded px-2 text-[12px] font-semibold",
        kept ? "bg-ac-success-soft text-ac-success" : "bg-ac-error-soft text-ac-error",
      )}
    >
      {kept ? "Yes" : "Missing"}
    </span>
  );
}

/** A refused decision, in words. */
export function claimRefusal(f: Fail): string {
  if (f.kind === "conflict" && f.code === "not_pending") return "This claim has been decided or withdrawn since. Refresh to see it.";
  if (f.kind === "conflict" && f.code === "no_employee_record") return "Claims need an employee record, and your account has none.";
  if (f.kind === "forbidden") return "You can't decide your own claim, or you don't have permission to decide claims.";
  if (f.kind === "invalid" && (f.fields.reason || f.fields.comment)) return "Give a reason, in 3 to 300 characters.";
  return failMessage(f);
}

// ---- Messages ----

export type Flash = { title: string; detail?: string } | null;

// Outcomes are toasts (D-68): the flash's title names what happened and its detail says more; a
// refused action is an error toast. Errors that block a form stay inline beside the form.
export function flashToast(f: Flash) {
  if (f) toasts.success({ title: f.title, description: f.detail });
}

export function problemToast(problem: string, title = "That didn't go through") {
  toasts.error({ title, description: problem });
}

// ---- Header tabs (L1045-1048) ----

export function SectionTabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string, TabIconName, number?][]; value: T; onChange: (t: T) => void }) {
  function keys(e: KeyboardEvent) {
    const i = tabs.findIndex(([id]) => id === value);
    const next = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : e.key === "ArrowLeft" ? tabs[(i + tabs.length - 1) % tabs.length] : e.key === "Home" ? tabs[0] : e.key === "End" ? tabs.at(-1) : undefined;
    if (next) {
      e.preventDefault();
      onChange(next[0]);
      document.getElementById(`claims-tab-${next[0]}`)?.focus();
    }
  }
  return (
    <div role="tablist" aria-label="Sections" onKeyDown={keys} className={tabStripClass}>
      {tabs.map(([id, label, icon, count]) => (
        <button
          key={id}
          id={`claims-tab-${id}`}
          type="button"
          role="tab"
          aria-selected={value === id}
          aria-controls={`claims-pane-${id}`}
          tabIndex={value === id ? 0 : -1}
          onClick={() => onChange(id)}
          className={tabClass(value === id)}
        >
          <TabIcon icon={icon} />
          {label}
          {count !== undefined && <TabCount n={count} />}
        </button>
      ))}
    </div>
  );
}

export function TabPane({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`claims-pane-${id}`} aria-labelledby={`claims-tab-${id}`} className="flex min-w-0 flex-col gap-5">
      {children}
    </div>
  );
}

// ---- The claims table ----

type Segment = "all" | "progress" | "paid" | "rejected";
const SEGMENTS: [Segment, string][] = [
  ["all", "All"],
  ["progress", "In progress"],
  ["paid", "Paid"],
  ["rejected", "Rejected"],
];
// "In progress" is submitted, approved, or verified and not yet paid; "Paid" has a paid month.
const inSegment = (c: Claim, s: Segment) => {
  const shown = shownStatus(c);
  return s === "all" || (s === "progress" ? shown === "submitted" || shown === "approved" || shown === "verified" : shown === s);
};

const matches = (r: ClaimRow, q: string) => {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const c = r.claim;
  return `${c.number} ${c.type.name} ${c.purpose} ${c.project?.name ?? ""} ${r.employee?.name ?? ""} ${r.employee?.code ?? ""}`.toLowerCase().includes(needle);
};

const th = "px-3 py-2 font-semibold";

export function ClaimsTable({
  id,
  title,
  label,
  rows,
  withEmployee = false,
  withSegment = false,
  empty,
  actions,
  onOpen,
}: {
  id: string;
  title: string;
  /** The table's accessible name. */
  label: string;
  rows: readonly ClaimRow[];
  withEmployee?: boolean;
  withSegment?: boolean;
  /** Shown when there are no rows at all. */
  empty: ReactNode;
  /** Buttons beside "Open". */
  actions?: (r: ClaimRow) => ReactNode;
  onOpen: (r: ClaimRow, shown: readonly ClaimRow[]) => void;
}) {
  const [q, setQ] = useState("");
  const [seg, setSeg] = useState<Segment>("all");
  // UX-D-036: Sort over the claims loaded; "List order" keeps the API's.
  const [sort, setSort] = useState<SortValue>({ by: "list", dir: "asc" });
  const sorts = withEmployee ? CLAIM_SORTS : CLAIM_SORTS.filter((o) => o.value !== "employee");
  const shown = useMemo(() => sortRows(rows.filter((r) => inSegment(r.claim, seg) && matches(r, q)), sort, CLAIM_SORT_KEYS), [rows, seg, q, sort]);
  const count = (s: Segment) => rows.filter((r) => inSegment(r.claim, s)).length;
  return (
    <section aria-labelledby={`${id}-h`} className={cn(cardClass, "overflow-hidden shadow-xs")}>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <h2 id={`${id}-h`} className="mr-2 text-[15px] font-semibold text-ac-fg">
          {title}
        </h2>
        <span className="relative max-[720px]:w-full">
          <Search aria-hidden="true" className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ac-muted" />
          <input type="search" aria-label="Search claims" placeholder="Search claims" value={q} onChange={(e) => setQ(e.target.value)} className={cn(inputClass, "h-8 w-[250px] pl-8 text-[13px] max-[720px]:w-full")} />
        </span>
        <SortMenu options={sorts} value={sort} onChange={setSort} />
        {withSegment && (
          <RadioGroup aria-label="Status" className="ml-auto flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5 max-[720px]:ml-0">
            {SEGMENTS.map(([s, words]) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={seg === s}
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
        )}
      </div>
      {rows.length === 0 ? (
        <div className="border-t border-ac-border px-4 py-8 text-center">{empty}</div>
      ) : shown.length === 0 ? (
        <div className="border-t border-ac-border px-4 py-8 text-center">
          <p className="text-[13px] font-semibold text-ac-fg">Nothing matches</p>
          <p className="mt-1 text-[12.5px] text-ac-muted">Try a different filter or search.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label={label} className={cn("w-full border-collapse text-left text-[13px]", withEmployee ? "min-w-[1060px]" : "min-w-[880px]")}>
            <thead>
              <tr className="border-y border-ac-border bg-ac-surface-2 text-[11px] font-semibold tracking-[.06em] text-ac-muted uppercase">
                {withEmployee && (
                  <th scope="col" className="w-[200px] px-4 py-2 font-semibold">
                    Employee
                  </th>
                )}
                <th scope="col" className={cn(th, !withEmployee && "pl-4")}>
                  Claim
                </th>
                <th scope="col" className={cn(th, "w-[110px]")}>
                  Date
                </th>
                <th scope="col" className={cn(th, "w-[110px] text-right")}>
                  Amount
                </th>
                <th scope="col" className={cn(th, "w-[80px]")}>
                  Bill
                </th>
                <th scope="col" className={cn(th, "w-[110px]")}>
                  Status
                </th>
                <th scope="col" className={cn(th, actions ? "w-[230px]" : "w-[90px]", "text-right")}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.claim.id} className="border-b border-ac-border last:border-b-0 hover:bg-ac-hover">
                  {withEmployee && (
                    <td className="px-4 py-2.5">
                      <span className="grid">
                        <span className="font-semibold break-words text-ac-fg">{r.employee?.name}</span>
                        <span className="text-[12px] text-ac-muted">{r.employee?.code}</span>
                      </span>
                    </td>
                  )}
                  <th scope="row" className={cn("px-3 py-2.5 font-normal", !withEmployee && "pl-4")}>
                    <span className="grid">
                      <span className="font-semibold text-ac-fg">{`${r.claim.type.name} · ${r.claim.number}`}</span>
                      <span className="text-[12px] break-words text-ac-muted">{r.claim.purpose}</span>
                    </span>
                  </th>
                  <td className="px-3 py-2.5 whitespace-nowrap text-ac-fg-2">{day(r.claim.expenseDate)}</td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                    <span className="grid">
                      <span className="font-semibold">{money(r.claim.value)}</span>
                      {hasExcess(r.claim) && <span className="text-[12px] text-ac-warning">{`${money(r.claim.businessLimit!.excess)} above the limit`}</span>}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <BillBadge kept={r.claim.billKept} />
                  </td>
                  <td className="px-3 py-2.5">
                    <ClaimPill claim={r.claim} />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <span className="inline-flex flex-wrap items-center justify-end gap-2">
                      {actions?.(r)}
                      <button type="button" aria-label={`Open ${r.claim.number}`} className={cn(buttonClass, "h-8")} onClick={() => onOpen(r, shown)}>
                        Open
                      </button>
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

// ---- The right-hand drawer (L2181-2186) ----

export const drawerClass =
  "top-0 right-0 left-auto flex h-svh max-h-svh w-full translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-y-0 border-r-0 p-0 motion-reduce:animate-none sm:top-3 sm:right-3 sm:h-[calc(100svh-24px)] sm:max-h-[calc(100svh-24px)] sm:rounded-2xl sm:border";

// ---- The record sheet (L1430-1585) ----

type StepState = "done" | "current" | "todo" | "fail";
export type ClaimStep = { label: string; sub: string; state: StepState };

/** The claim's four steps (L2347): done before the claim's place, current at it, a cross where it
 * was rejected. Without a manager step the second is "Not needed". */
export function claimSteps(c: Claim): ClaimStep[] {
  const shown = shownStatus(c);
  const byManager = c.status === "rejected" && c.managerDecidedAt !== null && c.managerDecidedAt === c.rejectedAt;
  const subs = [
    dayOf(c.submittedAt),
    c.approver === null ? "Not needed" : byManager ? "Rejected" : c.approver,
    c.status === "rejected" && !byManager ? "Rejected" : c.verifiedAt ? dayOf(c.verifiedAt) : "Payroll",
    c.paidPeriod ? `With the ${monthName(c.paidPeriod)} salary` : "With the next payroll run",
  ];
  const labels = ["Submitted", "Manager approval", "Payroll verification", "Paid with salary"];
  let states: StepState[];
  if (c.status === "sent_back") {
    // Z-26b: payroll sent it back to claim again.
    subs[2] = "Sent back";
    states = ["done", "done", "fail", "todo"];
  } else if (c.status === "rejected") states = byManager ? ["done", "fail", "todo", "todo"] : ["done", "done", "fail", "todo"];
  else if (c.status === "withdrawn") states = ["done", "todo", "todo", "todo"];
  else {
    const at = { submitted: 1, approved: 2, verified: 3, paid: 4 }[shown as "submitted" | "approved" | "verified" | "paid"];
    states = [0, 1, 2, 3].map((n) => (n < at ? "done" : n === at ? "current" : "todo"));
  }
  return labels.map((label, i) => ({ label, sub: subs[i]!, state: states[i]! }));
}

const STEP_DOT: Record<StepState, string> = {
  done: "bg-ac-success-soft text-ac-success",
  current: "bg-ac-warning-soft text-ac-warning",
  todo: "border border-dashed border-ac-border-strong text-ac-muted",
  fail: "bg-ac-error-soft text-ac-error",
};
const STEP_WORD: Record<StepState, string> = { done: "done", current: "in progress", todo: "to do", fail: "rejected" };

function Steps({ steps }: { steps: ClaimStep[] }) {
  return (
    <ol aria-label="Progress" className="grid gap-1">
      {steps.map((s, i) => (
        <li key={s.label} className={cn("flex items-center gap-3 rounded-lg px-2.5 py-2", s.state === "current" && "bg-ac-surface-2")}>
          <span aria-hidden="true" className={cn("grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold", STEP_DOT[s.state])}>
            {s.state === "done" ? "✓" : s.state === "fail" ? "✕" : i + 1}
          </span>
          <span className="grid min-w-0">
            <span className={cn("text-[13px] font-semibold", s.state === "todo" ? "text-ac-muted" : "text-ac-fg")}>
              {s.label}
              <span className="sr-only">{`, ${STEP_WORD[s.state]}`}</span>
            </span>
            <span className="text-[12px] text-ac-muted">{s.sub}</span>
          </span>
        </li>
      ))}
    </ol>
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

/** Z-26d (D-18 (5)): a bill comes off a claim only while no one has acted on it (waiting for the
 *  approver, or gone straight to payroll and not yet decided), and the claim keeps one. */
export function billRemovable(c: Claim): boolean {
  return (c.status === "submitted" || (c.status === "approved" && c.approver === null)) && (c.bills ?? []).length > 1;
}

export function ClaimSheet({
  api,
  row,
  position,
  onMove,
  onClose,
  actions,
  onRemoveBill,
}: {
  /** Downloads the claim's bills; without it they are listed only. */
  api?: ApiClient;
  row: ClaimRow;
  position: { index: number; total: number };
  onMove: (by: -1 | 1) => void;
  onClose: () => void;
  /** The claim's actions for whoever is looking. */
  actions?: ReactNode;
  /** The claimant's: removes a bill (Z-26d); offered while billRemovable. */
  onRemoveBill?: (fileId: string) => Promise<void>;
}) {
  const c = row.claim;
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
  const paidIn = c.paidPeriod ? `${shortMonth(c.paidPeriod)} payroll` : "—";
  const [fetching, setFetching] = useState<string | null>(null);
  const [fileProblem, setFileProblem] = useState<string | null>(null);
  async function download(fileId: string) {
    if (!api) return;
    setFileProblem(null);
    setFetching(fileId);
    const r = await downloadLink(api, fileId);
    setFetching(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok" && isWebUrl(r.data.url)) return void window.open(r.data.url, "_blank", "noopener");
    setFileProblem(r.kind === "ok" || r.kind === "not_found" ? "This bill can't be downloaded. Refresh the page." : failMessage(r));
  }
  const bills = c.bills ?? [];
  const [asking, setAsking] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const removable = onRemoveBill !== undefined && billRemovable(c);
  async function remove() {
    if (!asking || !onRemoveBill) return;
    setRemoving(true);
    await onRemoveBill(asking.id);
    setRemoving(false);
    setAsking(null);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent onKeyDown={keys} className={cn(drawerClass, "sm:max-w-[480px]")}>
        <div className="flex items-start gap-3 border-b border-ac-border px-5 pt-4 pr-12 pb-3">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-ac-primary-soft text-ac-primary-soft-fg">
            <Receipt className="size-[18px]" />
          </span>
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="pr-0">{c.type.name}</DialogTitle>
              <ClaimPill claim={c} />
            </div>
            <DialogDescription>{[row.employee?.name, c.number, day(c.expenseDate), money(c.value)].filter(Boolean).join(" · ")}</DialogDescription>
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2 border-b border-ac-border px-5 py-3">{actions}</div>}
        {/* Focusable, so a keyboard can scroll it on a short screen (axe scrollable-region-focusable). */}
        <div
          role="region"
          aria-label="Claim details"
          tabIndex={0}
          className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ac-ring/50 focus-visible:ring-inset"
        >
          {c.status === "rejected" && (
            <div className="flex gap-2.5 rounded-lg border border-ac-error/40 bg-ac-error-soft px-3 py-2.5 text-[13px]">
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-error" />
              <span className="grid gap-0.5">
                <b className="font-semibold text-ac-fg">Rejected</b>
                <span className="text-ac-fg-2">{c.rejectReason}</span>
              </span>
            </div>
          )}
          {c.status === "withdrawn" && c.withdrawnAt && <p className="rounded-lg bg-ac-surface-2 px-3 py-2.5 text-[13px] text-ac-fg-2">{`Withdrawn on ${dayOf(c.withdrawnAt)}.`}</p>}
          {c.sentBack && (
            <div className="grid gap-0.5 rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-3 py-2.5 text-[13px]">
              <b className="font-semibold text-ac-fg">{`Sent back on ${dayOf(c.sentBack.at)}`}</b>
              <span className="text-ac-fg-2">{c.sentBack.note}</span>
              {c.sentBack.claimedAgain && <span className="text-ac-fg-2">{`Claimed again as ${c.sentBack.claimedAgain}.`}</span>}
            </div>
          )}
          {c.replaces && <p className="rounded-lg bg-ac-surface-2 px-3 py-2.5 text-[13px] text-ac-fg-2">{`Claims again ${c.replaces}, which payroll sent back.`}</p>}
          {c.businessLimit && (
            <div className={cn("grid gap-0.5 rounded-lg border px-3 py-2.5 text-[13px]", hasExcess(c) ? "border-ac-warning/40 bg-ac-warning-soft" : "border-ac-border")}>
              <b className="font-semibold text-ac-fg">{hasExcess(c) ? `${money(c.businessLimit.excess)} above the limit` : "Within the limit"}</b>
              <span className="text-ac-fg-2">{`${rateText(c.businessLimit)}.`}</span>
              {c.businessLimit.managerReason && <span className="text-ac-fg-2">{`Manager: ${c.businessLimit.managerReason}`}</span>}
              {c.businessLimit.payrollReason && <span className="text-ac-fg-2">{`Payroll: ${c.businessLimit.payrollReason}`}</span>}
            </div>
          )}
          {!c.billKept && (
            <div className="flex gap-2.5 rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-3 py-2.5 text-[13px]">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ac-warning" />
              <span className="grid gap-0.5">
                <b className="font-semibold text-ac-fg">Bill missing</b>
                <span className="text-ac-fg-2">No bill or receipt was declared or uploaded for this claim. Payroll decides whether it can be paid.</span>
              </span>
            </div>
          )}
          <section aria-labelledby="claim-kv-h" className="grid gap-1">
            <h3 id="claim-kv-h" className="text-[13px] font-semibold text-ac-fg">
              Claim
            </h3>
            <dl className="text-[13px]">
              <Kv k="Amount" v={<span className="font-semibold tabular-nums">{money(c.value)}</span>} />
              <Kv k="Expense date" v={day(c.expenseDate)} />
              <Kv k="Purpose" v={c.purpose} />
              <Kv k="Client project" v={c.project?.name ?? "Not billable"} />
              <Kv k="Bill" v={bills.length ? plural(bills.length, "bill") + " uploaded" : c.billKept ? "Kept by the employee" : "Not declared"} />
              <Kv k="Approver" v={c.approver ?? "Not needed"} />
              <Kv k="Paid in" v={paidIn} />
            </dl>
          </section>
          {bills.length > 0 && (
            <section aria-labelledby="claim-bills-h" className="grid gap-2">
              <h3 id="claim-bills-h" className="text-[13px] font-semibold text-ac-fg">
                Bills
              </h3>
              {bills.map((f) => (
                <FileChip key={f.id} name={f.originalName} detail={formatSize(f.sizeBytes)}>
                  {api && (
                    <IconTip tip={`Download ${f.originalName}`}>
                      <button type="button" aria-label={`Download ${f.originalName}`} className={cn(buttonClass, "h-7 px-2")} disabled={fetching !== null} onClick={() => void download(f.id)}>
                        <Busy busy={fetching === f.id} label="Downloading" icon={Download} iconClassName="size-3.5">
                          {null}
                        </Busy>
                      </button>
                    </IconTip>
                  )}
                  {removable && (
                    <IconTip tip={`Remove ${f.originalName}`}>
                      <button
                        type="button"
                        aria-label={`Remove ${f.originalName}`}
                        className={cn(buttonClass, "h-7 px-2")}
                        disabled={removing}
                        onClick={() => setAsking({ id: f.id, name: f.originalName })}
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                      </button>
                    </IconTip>
                  )}
                </FileChip>
              ))}
              {asking && (
                <div role="group" aria-label="Remove a bill" className="grid gap-2 rounded-lg border border-ac-warning/40 bg-ac-warning-soft px-3 py-2.5 text-[13px]">
                  <p className="text-ac-fg-2">{`Remove ${asking.name} from this claim? It can't be added back; to add bills, withdraw the claim and claim again.`}</p>
                  <div className="flex gap-2">
                    <button type="button" className={cn(dangerClass, "h-8")} disabled={removing} onClick={() => void remove()}>
                      <Busy busy={removing} label="Removing the bill" icon={Trash2}>
                        Remove bill
                      </Busy>
                    </button>
                    <button type="button" className={cn(buttonClass, "h-8")} disabled={removing} onClick={() => setAsking(null)}>
                      Keep it
                    </button>
                  </div>
                </div>
              )}
              {fileProblem && (
                <p role="alert" className="text-[12px] text-ac-error">
                  {fileProblem}
                </p>
              )}
            </section>
          )}
          <section aria-labelledby="claim-steps-h" className="grid gap-1.5">
            <h3 id="claim-steps-h" className="text-[13px] font-semibold text-ac-fg">
              Timeline
            </h3>
            <Steps steps={claimSteps(c)} />
          </section>
        </div>
        <div className="flex items-center gap-2 border-t border-ac-border px-5 py-2.5 text-[12px] text-ac-muted">
          <span className="flex-1 tabular-nums">
            {position.index + 1} of {position.total}
          </span>
          <IconTip tip="Previous claim">
            <button type="button" className={cn(buttonClass, "h-7 px-2")} aria-label="Previous claim" disabled={position.index === 0} onClick={() => onMove(-1)}>
              <ChevronUp aria-hidden="true" className="size-3.5" />
            </button>
          </IconTip>
          <IconTip tip="Next claim">
            <button type="button" className={cn(buttonClass, "h-7 px-2")} aria-label="Next claim" disabled={position.index >= position.total - 1} onClick={() => onMove(1)}>
              <ChevronDown aria-hidden="true" className="size-3.5" />
            </button>
          </IconTip>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The open record: its row and the list it was opened from, so previous and next follow that list. */
export type Opened = { list: readonly ClaimRow[]; index: number } | null;

export function useOpened() {
  const [opened, setOpened] = useState<Opened>(null);
  return {
    opened,
    row: opened ? (opened.list[opened.index] ?? null) : null,
    open: (r: ClaimRow, list: readonly ClaimRow[]) => setOpened({ list, index: Math.max(0, list.findIndex((x) => x.claim.id === r.claim.id)) }),
    move: (by: -1 | 1) => setOpened((o) => (o ? { ...o, index: Math.min(o.list.length - 1, Math.max(0, o.index + by)) } : o)),
    close: () => setOpened(null),
  };
}

// ---- Reject with a reason ----

export function ReasonDialog({
  row,
  onClose,
  send,
  onDone,
  mode = "reject",
}: {
  row: ClaimRow;
  onClose: () => void;
  send: (reason: string) => Promise<Result<unknown>>;
  onDone: () => void;
  /** reject: a rejection's reason; approve and verify: why an excess over the business limit is paid (Z-26a);
   * send_back: payroll's note to the employee, who claims again (Z-26b). */
  mode?: "reject" | "approve" | "verify" | "send_back";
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
    else setProblem(claimRefusal(r));
  }
  const who = row.employee ? `${row.employee.name}'s` : "This";
  const r = row.claim.businessLimit;
  const excess = mode !== "reject" && r;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={{ reject: "Reject this claim?", approve: "Approve the excess?", verify: "Pay the excess?", send_back: "Send this claim back?" }[mode]}
      description={
        excess
          ? `${who} ${row.claim.type.name.toLowerCase()} claim ${row.claim.number} of ${money(row.claim.value)} is ${money(r.excess)} above its limit: ${rateText(r)}.${
              r.managerReason ? ` The manager approved it: ${r.managerReason}.` : ""
            } Say why the excess is paid.`
          : mode === "send_back"
            ? `${who} ${row.claim.type.name.toLowerCase()} claim ${row.claim.number} of ${money(row.claim.value)} goes back to them with your note, to claim again.`
            : `${who} ${row.claim.type.name.toLowerCase()} claim ${row.claim.number} of ${money(row.claim.value)}. They see your reason.`
      }
      submitLabel={{ reject: "Reject claim", approve: "Approve with reason", verify: "Verify with reason", send_back: "Send back" }[mode]}
      tone={mode === "reject" ? "danger" : undefined}
      busy={busy}
      problem={problem}
      onSubmit={submit}
    >
      <TextField label={mode === "send_back" ? "What to change" : "Reason"} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} error={tried && bad ? "Give a reason, in 3 to 300 characters." : undefined} />
    </FormDialog>
  );
}
