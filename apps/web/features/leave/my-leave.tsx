"use client";
// Leave and work from home (07-01; LVE-001, LVE-004; IMP-155): the signed-in person's balances
// for the year with the days carried forward, their requests with cancel, Apply leave with a
// live day count and the balance after (and the maternity facts the policy needs), and work
// from home with this month's days against the company's cap (owner decisions 2026-12-16,
// items 4, 5, 21, 30). Every request opens its Details sheet (request-sheet.tsx; UX-C-037): the
// approval steps, the request's facts and its history, with Cancel request and Apply again.
import { dropParam, onQuickAction } from "@/features/shell/header-logic";
import { useEffect, useState, type ReactNode } from "react";
import type { ApiClient } from "@acube/api-client";
import { CalendarDays, Check, HeartPulse, House, Search, Sun, Wallet } from "lucide-react";
import { FormDrawer, TextAreaField } from "@/components/app/form-drawer";
import {
  Busy,
  EmptyLine,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  PageHeader,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad, type Loaded } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  apply,
  applyProblem,
  cancel,
  countDays,
  dateRange,
  daysLabel,
  listTypes,
  myBalances,
  allPages,
  myRequests,
  myWorkFromHome,
  requestWorkFromHome,
  cancelWorkFromHome,
  type DayCount,
  type MaternityCase,
  type WorkFromHome,
  type WorkFromHomeList,
  type EndHalf,
  type LeaveBalance,
  type LeaveRequest,
  type LeaveType,
  type StartHalf,
} from "./leave-client";
import { wfhMonthUsed, wfhProblem } from "./leave-policy-logic";
import { CompOffSection } from "./comp-off";
import { MyEncashment } from "./encashment";
import { AttachCertificate, LeaveDocumentLinks } from "./leave-documents";
import { LeaveRequestSheet } from "./request-sheet";
import { MaternityBenefits } from "./maternity-benefits";
import { TeamAwayCard } from "./team-away";
import { UpcomingHolidays } from "./upcoming-holidays";

const STATUS_LABEL: Record<LeaveRequest["status"], string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

/** A decision's comment is shown unless it only repeats the status beside it (IMP-420). */
const saysMore = (comment: string | null | undefined, status: LeaveRequest["status"]) =>
  !!comment && comment.trim().replace(/\.$/, "").toLowerCase() !== STATUS_LABEL[status].toLowerCase();

/** Z-31c (D-21): "With HR" while a pending request waits for HR's second step. */
export function RequestStatus({ status, secondStep }: { status: LeaveRequest["status"]; secondStep?: boolean }) {
  return (
    <StatusPill status={status === "cancelled" ? "inactive" : status} label={status === "pending" && secondStep ? "With HR" : STATUS_LABEL[status]} />
  );
}

/** The request's lead icon, toned by type as the export's (Leave script; UX-C-037): sick in error,
 * casual (sun) in warning, unpaid (wallet) neutral, other leave (calendar) in primary. */
export function TypeIcon({ code, paid }: { code: string; paid: boolean }) {
  const [Icon, tone] = !paid
    ? [Wallet, "bg-ac-surface-2 text-ac-fg-2"]
    : code.startsWith("S")
      ? [HeartPulse, "bg-ac-error-soft text-ac-error"]
      : code.startsWith("C")
        ? [Sun, "bg-ac-warning-soft text-ac-warning"]
        : [CalendarDays, "bg-ac-primary-soft text-ac-primary"];
  return (
    <span aria-hidden="true" className={cn("grid size-8 shrink-0 place-items-center rounded-lg", tone)}>
      <Icon size={16} strokeWidth={1.75} />
    </span>
  );
}

/** The balances band (Leave.dc.html .lv-bal, L743-745; UX-C-035): auto-fit cells of 170px or more, the
 * days left at 22px/700, "of N days left", a 5px bar on surface-2 and a note. `extra` adds cells after
 * the leave types (My leave's work-from-home allowance). */
export function BalanceCells({ balances, label, extra }: { balances: LeaveBalance[]; label: string; extra?: ReactNode }) {
  if (balances.length === 0 && !extra)
    return <p className="px-5 py-4 text-[13px] text-ac-muted">No leave types are set up yet. HR adds them in Leave policy.</p>;
  return (
    <ul aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] overflow-hidden">
      {balances.map((b) => {
        const total = b.allowance == null ? null : Number(b.allowance) + Number(b.adjusted);
        const left = b.available == null ? null : Number(b.available);
        const pct = total && left != null ? Math.max(0, Math.min(100, (left / total) * 100)) : 0;
        return (
          <li key={b.leaveType.id} className={balanceCellClass}>
            <p className="truncate text-[12.5px] font-semibold text-ac-fg-2">{b.leaveType.name}</p>
            {left == null ? (
              <p className="text-[12px] text-ac-muted">
                <span className="num text-[22px] leading-[1.1] font-bold text-ac-fg">{b.taken}</span> taken · no limit
              </p>
            ) : (
              <p className="text-[12px] text-ac-muted">
                <span className="num text-[22px] leading-[1.1] font-bold text-ac-fg">{b.available}</span> of {total} days left
              </p>
            )}
            {left != null && <BalanceBar pct={pct} />}
            <p className="truncate text-[11.5px] text-ac-muted">
              {Number(b.pending) > 0 ? `${daysLabel(b.pending)} waiting for approval` : `${daysLabel(b.taken)} taken`}
              {Number(b.adjusted) !== 0 && ` · adjusted ${Number(b.adjusted) > 0 ? "+" : ""}${b.adjusted}`}
            </p>
            {Number(b.carriedForward) > 0 && <p className="text-[11.5px] text-ac-muted">{daysLabel(b.carriedForward)} carried forward from last year</p>}
          </li>
        );
      })}
      {extra}
    </ul>
  );
}

const balanceCellClass = "-ml-px grid content-start gap-2 border-l border-ac-border px-5 py-3.5 max-sm:border-b";
function BalanceBar({ pct, tone = "bg-ac-primary" }: { pct: number; tone?: string }) {
  return (
    <div aria-hidden="true" className="h-[5px] overflow-hidden rounded-[3px] bg-ac-surface-2">
      <div className={cn("transition-[width] duration-(--duration-slow) ease-(--ease-out) h-full rounded-[3px]", tone)} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** The work-from-home cell of the balances band, when the company sets a monthly cap (UX-C-035). */
function WfhCell({ state, today }: { state: Loaded<WorkFromHomeList>; today: string }) {
  if (state.kind !== "ok" || state.data.monthlyCap == null) return null;
  const cap = state.data.monthlyCap;
  const used = wfhMonthUsed(state.data.data, today);
  const left = Math.max(0, cap - used);
  return (
    <li className={balanceCellClass}>
      <p className="truncate text-[12.5px] font-semibold text-ac-fg-2">Work from home</p>
      <p className="text-[12px] text-ac-muted">
        <span className="num text-[22px] leading-[1.1] font-bold text-ac-fg">{left}</span> of {cap} days left
      </p>
      <BalanceBar pct={cap ? (left / cap) * 100 : 0} tone="bg-ac-c4" />
      <p className="truncate text-[11.5px] text-ac-muted">This month · {used} used</p>
    </li>
  );
}

export function MyLeave({
  api,
  today,
  startApplying = false,
  timeZone = "UTC",
  putFetch,
}: {
  api: ApiClient;
  today: string;
  /** The company's time zone, for the times in a request's Details; the page always passes it. */
  timeZone?: string;
  /** Opened from the top bar's quick action (IMP-075). */
  startApplying?: boolean;
  /** For tests: the certificate upload's PUT to the signed URL (Z-30a2). */
  putFetch?: typeof fetch;
}) {
  const year = Number(today.slice(0, 4));
  const [balances, reloadBalances] = useLoad(() => myBalances(api, year), [api, year]);
  const [requests, reloadRequests] = useLoad(() => allPages((c) => myRequests(api, c)), [api]);
  const [applying, setApplying] = useState(startApplying);
  // The request whose Details sheet is open, and the type "Apply again" starts Apply leave with.
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [againType, setAgainType] = useState<string | undefined>(undefined);
  const [wfh, reloadWfh] = useLoad(() => myWorkFromHome(api), [api]);
  const [requestingWfh, setRequestingWfh] = useState(false);
  // The quick action's ?apply=1 has done its work: a reload should not reopen the dialog.
  useEffect(() => {
    if (startApplying) dropParam("apply");
  }, [startApplying]);
  // On this page already, the top bar's Apply leave asks by event (IMP-075).
  useEffect(() => onQuickAction("apply-leave", () => setApplying(true)), []);
  // Outcomes are toasts (D-68). A request just sent can be cancelled from its toast: the same cancel
  // as the row's button, which the server refuses once the request is decided or has started.
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [filter, setFilter] = useState<LeaveRequest["status"] | "all">("all");
  // "Search requests" (Leave script tbl; UX-C-037): over the type, the reason and the dates.
  const [query, setQuery] = useState("");

  const reload = () => {
    reloadBalances();
    reloadRequests();
    reloadWfh();
  };

  async function doCancelWfh(r: WorkFromHome) {
    setCancelling(r.id);
    const res = await cancelWorkFromHome(api, r.id);
    setCancelling(null);
    if (res.kind === "signed_out") return goToSignIn();
    if (res.kind === "ok") {
      toasts.success({ title: "Work from home cancelled", description: `Your work from home for ${wfhRange(r)} is cancelled.` });
      return reload();
    }
    toasts.error({
      title: "Couldn't cancel the request",
      description: res.kind === "conflict" ? "This request can no longer be cancelled: it has started, or it was already decided." : failMessage(res),
    });
    reload();
  }

  async function doCancel(r: LeaveRequest) {
    setCancelling(r.id);
    const res = await cancel(api, r.id);
    setCancelling(null);
    if (res.kind === "signed_out") return goToSignIn();
    if (res.kind === "ok") {
      toasts.success({ title: "Leave cancelled", description: `Your ${r.leaveType.name.toLowerCase()} for ${dateRange(r)} is cancelled.` });
      setOpenedId((id) => (id === r.id ? null : id));
      return reload();
    }
    toasts.error({
      title: "Couldn't cancel the leave",
      description: res.kind === "conflict" ? "This leave can no longer be cancelled: it has started, or it was already decided." : failMessage(res),
    });
    reload();
  }

  const all = requests.kind === "ok" ? requests.data.data : [];
  const q = query.trim().toLowerCase();
  const shown = (filter === "all" ? all : all.filter((r) => r.status === filter)).filter(
    (r) => !q || [r.leaveType.name, r.reason ?? "", dateRange(r)].some((t) => t.toLowerCase().includes(q)),
  );
  const counts = (s: LeaveRequest["status"]) => all.filter((r) => r.status === s).length;
  // Pending leave, or approved leave that has not started, can be cancelled; the server decides again.
  const canCancel = (r: LeaveRequest) => r.status === "pending" || (r.status === "approved" && r.startDate > today);
  const opened = openedId ? (all.find((r) => r.id === openedId) ?? null) : null;

  return (
    <div className="grid gap-5">
      {/* One header card (Leave.dc.html L1004-1029; UX-C-035): the title, Request WFH and Apply leave top
          right, and the year's balances as the card's bottom band, with the WFH allowance when capped. */}
      <PageHeader
        title="Leave & work from home"
        description={`Your balances for ${year}, requests and days from home. The leave year runs January to December; weekly offs and your branch's holidays are not counted.`}
        actions={
          <>
            <button type="button" className={buttonClass} onClick={() => setRequestingWfh(true)}>
              <House aria-hidden="true" className="size-4" />
              Request WFH
            </button>
            <button type="button" className={primaryClass} onClick={() => setApplying(true)}>
              <CalendarDays aria-hidden="true" className="size-4" />
              Apply leave
            </button>
          </>
        }
        stats={
          <div className="border-t border-ac-border">
            {balances.kind === "loading" ? (
              <div className="p-3">
                <LoadingRows rows={1} label="Loading your balances" />
              </div>
            ) : balances.kind !== "ok" ? (
              <div className="p-3">
                <ErrorState message={balances.kind === "conflict" ? "Your account is not linked to an employee record. Ask HR to link it." : failMessage(balances)} onRetry={reloadBalances} />
              </div>
            ) : (
              <BalanceCells balances={balances.data} label={`Balances for ${year}`} extra={<WfhCell state={wfh} today={today} />} />
            )}
          </div>
        }
      />
      {/* Two columns (L1030, L1325; UX-C-036): the requests, then the aside with Upcoming holidays and
          Who's away this week. */}
      <div className="flex flex-wrap items-start gap-5">
      <div className="grid min-w-0 flex-[999_1_620px] gap-5">

      <section aria-labelledby="req-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <h2 id="req-h" className="text-[15px] font-semibold text-ac-fg">
            My requests
          </h2>
          {all.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">Search requests</span>
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ac-muted" />
              <input
                type="search"
                value={query}
                placeholder="Search requests"
                onChange={(e) => setQuery(e.target.value)}
                className="h-8 w-[200px] rounded-xs border border-ac-input bg-ac-card pr-2.5 pl-8 text-[13px] text-ac-fg outline-none placeholder:text-ac-muted focus-visible:border-ac-ring focus-visible:ring-[3px] focus-visible:ring-ac-ring/30 max-md:h-11"
              />
            </label>
            <div role="group" aria-label="Show" className="flex flex-wrap gap-1 rounded-lg border border-ac-border p-0.5">
              {(["all", "pending", "approved", "rejected", "cancelled"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[12px] font-medium",
                    filter === f ? "bg-ac-primary-soft text-ac-fg" : "text-ac-muted hover:text-ac-fg",
                  )}
                >
                  {f === "all" ? "All" : STATUS_LABEL[f]} <span className="text-ac-muted">{f === "all" ? all.length : counts(f)}</span>
                </button>
              ))}
            </div>
            </div>
          )}
        </div>
        {requests.kind === "loading" ? (
          <LoadingRows rows={4} label="Loading your requests" />
        ) : requests.kind !== "ok" ? (
          <ErrorState message={requests.kind === "conflict" ? "Your account is not linked to an employee record." : failMessage(requests)} onRetry={reloadRequests} />
        ) : shown.length === 0 ? (
          <EmptyState inCard title={all.length === 0 ? "No leave requests yet" : "Nothing here"}>
              {all.length === 0 ? "When you apply for leave, your requests and their decisions appear here." : q ? "No requests match the search." : "No requests have this status."}
            </EmptyState>
        ) : (
          <ScrollRegion label="My requests, scrollable">
            <table aria-label="My requests" role="table" className="ac-stack w-full sm:min-w-[640px] border-t border-ac-border text-[13px]">
              <thead role="rowgroup">
                <tr role="row" className="border-b border-ac-border">
                  <th scope="col" role="columnheader" className={thClass}>
                    Request
                  </th>
                  <th scope="col" role="columnheader" className={thClass}>
                    Dates
                  </th>
                  <th scope="col" role="columnheader" className={thClass}>
                    Status
                  </th>
                  <th scope="col" role="columnheader" className={cn(thClass, "text-right")}>
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {shown.map((r) => {
                  const cancellable = canCancel(r);
                  // Z-30a2: a certificate is attached to pending or approved leave only.
                  const open = r.status === "pending" || r.status === "approved";
                  return (
                    <tr key={r.id} role="row" className={cn("border-b border-ac-border last:border-0", r.certificateMissing && open && "ac-stack-wide")}>
                      <td role="cell" className={tdClass}>
                        <div className="flex items-center gap-3">
                          <TypeIcon code={r.leaveType.code} paid={r.leaveType.paid} />
                          <div className="grid min-w-0">
                            <span className="font-medium text-ac-fg">{r.leaveType.name}</span>
                            <span className="max-w-[260px] truncate text-[12px] text-ac-muted">{r.reason ?? "No reason given"}</span>
                          </div>
                        </div>
                      </td>
                      <td role="cell" className={tdClass}>
                        <div className="grid">
                          <span className="text-ac-fg">{dateRange(r)}</span>
                          <span className="text-[12px] text-ac-muted">{daysLabel(r.days)}</span>
                        </div>
                      </td>
                      <td role="cell" className={tdClass}>
                        <div className="grid justify-items-start gap-0.5">
                          <RequestStatus status={r.status} secondStep={r.secondStep} />
                          {saysMore(r.decisionComment, r.status) && <span className="max-w-[220px] truncate text-[12px] text-ac-muted max-sm:max-w-[150px]">{r.decisionComment}</span>}
                          {r.certificateMissing && open && <span className="text-[12px] font-medium text-ac-warning">Certificate missing</span>}
                          <LeaveDocumentLinks api={api} documents={r.documents} />
                        </div>
                      </td>
                      <td role="cell" className={cn(tdClass, "text-right")}>
                        <div className="flex flex-wrap items-start justify-end gap-2">
                        {r.certificateMissing && open && (
                          <AttachCertificate
                            api={api}
                            request={r}
                            putFetch={putFetch}
                            onAttached={() => {
                              toasts.success({ title: "Certificate attached", description: `Your certificate is attached to your ${r.leaveType.name.toLowerCase()}.` });
                              reloadRequests();
                            }}
                          />
                        )}
                        {cancellable && (
                          <button
                            type="button"
                            className={buttonClass}
                            disabled={cancelling === r.id}
                            aria-label={`Cancel ${r.leaveType.name.toLowerCase()} for ${dateRange(r)}`}
                            onClick={() => void doCancel(r)}
                          >
                            <Busy busy={cancelling === r.id} label="Cancelling…">
                              Cancel
                            </Busy>
                          </button>
                        )}
                        <button type="button" className={buttonClass} aria-label={`Details for ${r.leaveType.name.toLowerCase()} ${dateRange(r)}, ${STATUS_LABEL[r.status].toLowerCase()}`} onClick={() => setOpenedId(r.id)}>
                          Details
                        </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </section>

      <WorkFromHomeSection state={wfh} today={today} cancelling={cancelling} onCancel={(r) => void doCancelWfh(r)} onRetry={reloadWfh} />
      <CompOffSection api={api} today={today} />
      <MyEncashment api={api} />
      </div>
      <aside aria-label="Holidays and your team" className="grid min-w-0 flex-[1_0_300px] content-start gap-4 lg:max-w-[360px]">
        <UpcomingHolidays api={api} today={today} />
        {/* LVE-006 (IMP-384): the design's "Who's away this week · Your team", for every employee. */}
        <TeamAwayCard api={api} today={today} />
      </aside>
      </div>
      {/* The benefits notice every employee can read (Z-29b), last and folded: it is long, and most visits
          are for the balances and requests above (IMP-420). */}
      <MaternityBenefits api={api} folded />

      {requestingWfh && (
        <WfhDialog
          api={api}
          today={today}
          onClose={() => setRequestingWfh(false)}
          onRequested={(r) => {
            setRequestingWfh(false);
            toasts.success({
              title: "Work from home requested",
              description: `Your work from home for ${wfhRange(r)} (${daysLabel(String(r.days))}) is waiting for approval.`,
              actions: [{ label: "Cancel request", onClick: () => void doCancelWfh(r) }],
            });
            reload();
          }}
        />
      )}

      {opened && (
        <LeaveRequestSheet
          key={opened.id}
          api={api}
          request={opened}
          badge={<RequestStatus status={opened.status} secondStep={opened.secondStep} />}
          timeZone={timeZone}
          cancellable={canCancel(opened)}
          cancelling={cancelling === opened.id}
          onCancel={() => void doCancel(opened)}
          onApplyAgain={() => {
            setAgainType(opened.leaveType.id);
            setOpenedId(null);
            setApplying(true);
          }}
          onClose={() => setOpenedId(null)}
        />
      )}

      {applying && (
        <ApplyDialog
          api={api}
          today={today}
          balances={balances.kind === "ok" ? balances.data : []}
          startType={againType}
          onClose={() => {
            setApplying(false);
            setAgainType(undefined);
          }}
          onApplied={(r) => {
            setApplying(false);
            setAgainType(undefined);
            toasts.success({
              title: "Leave requested",
              description: `Your ${r.leaveType.name.toLowerCase()} for ${dateRange(r)} (${daysLabel(r.days)}) is waiting for approval.`,
              actions: [{ label: "Cancel request", onClick: () => void doCancel(r) }],
            });
            reload();
          }}
        />
      )}
    </div>
  );
}

function ApplyDialog({
  api,
  today,
  balances,
  startType,
  onClose,
  onApplied,
}: {
  api: ApiClient;
  today: string;
  balances: LeaveBalance[];
  /** "Apply again" from a request's Details: the type to start with, if it is still active. */
  startType?: string;
  onClose: () => void;
  onApplied: (r: LeaveRequest) => void;
}) {
  const [types] = useLoad(() => listTypes(api), [api]);
  const active: LeaveType[] = types.kind === "ok" ? types.data.filter((t) => t.status === "active") : [];
  const [typeId, setTypeId] = useState(startType ?? "");
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [startHalf, setStartHalf] = useState<StartHalf>("full");
  const [endHalf, setEndHalf] = useState<EndHalf>("full");
  const [reason, setReason] = useState("");
  const [mcase, setMcase] = useState<MaternityCase>("birth");
  const [children, setChildren] = useState("0");
  const [edd, setEdd] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [count, setCount] = useState<{ key: string; value: DayCount | null; note?: string } | null>(null);
  const chosen = (active.some((t) => t.id === typeId) ? typeId : active[0]?.id) || "";
  const kind = active.find((t) => t.id === chosen)?.kind ?? "regular";
  const maternity = kind === "maternity";
  // Maternity, miscarriage, tubectomy and illness from pregnancy run in calendar days (IMP-154).
  const calendar = maternity || kind === "miscarriage" || kind === "tubectomy" || kind === "pregnancy_illness";
  const key = `${start}|${end}|${startHalf}|${endHalf}`;
  const single = start === end;
  // A one-day request that starts in the afternoon runs to the end of that day: the pair
  // shown, counted and sent is the same (review CL-S10-1 #1).
  const sendEnd: EndHalf = single && startHalf === "second_half" ? "full" : endHalf;

  useEffect(() => {
    if (!start || !end) return;
    let live = true;
    const t = setTimeout(() => {
      void countDays(api, { startDate: start, endDate: end, startHalf, endHalf: sendEnd }).then((r) => {
        if (!live) return;
        if (r.kind === "ok") setCount({ key, value: r.data });
        else
          setCount({
            key,
            value: null,
            note: r.kind === "invalid" ? (r.fields.endDate ? "Check the dates: the end is before the start, or they cross into another year." : "Check the dates.") : undefined,
          });
      });
    }, 200);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [api, start, end, startHalf, sendEnd, key]);

  const days = count?.key === key && count.value ? Number(count.value.days) : null;
  const bal = balances.find((b) => b.leaveType.id === chosen);
  // Balances are this year's; for dates in another year the API checks that year's balance.
  const after = bal?.available != null && days != null && start.slice(0, 4) === today.slice(0, 4) ? Number(bal.available) - days : null;

  async function submit() {
    setProblem(null);
    setErrors({});
    if (!chosen) return setErrors({ leaveTypeId: "Choose a leave type." });
    setBusy(true);
    const r = await apply(api, {
      leaveTypeId: chosen,
      startDate: start,
      endDate: end,
      startHalf,
      endHalf: sendEnd,
      ...(reason.trim() ? { reason: reason.trim() } : {}),
      ...(maternity
        ? { maternityCase: mcase, ...(mcase === "birth" ? { survivingChildren: Number(children) || 0, ...(edd ? { expectedDeliveryDate: edd } : {}) } : {}) }
        : {}),
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onApplied(r.data);
    if (r.kind === "invalid") {
      const e: Record<string, string> = {};
      for (const [f, code] of Object.entries(r.fields))
        e[f] =
          code === "no_working_days"
            ? "These dates are all weekly offs or holidays."
            : f === "maternityCase" || f === "expectedDeliveryDate" || f === "survivingChildren"
              ? "This is needed for maternity leave."
              : f === "endDate"
              ? "The end date must be on or after the start, in the same year."
              : f === "reason"
                ? "Keep the reason to 500 characters."
                : "Check this field.";
      setErrors(e);
      return setProblem(e.startDate ?? e.endDate ?? e.endHalf ?? "Check the highlighted fields.");
    }
    // Beyond the balance, leave is unpaid (owner decision 2026-12-16, items 4 and 30): name the unpaid type.
    const unpaid = active.find((t) => t.kind === "unpaid" || (!t.paid && t.kind === "regular"));
    setProblem(
      r.kind === "conflict" && r.code === "insufficient_balance" && unpaid
        ? `${applyProblem(r)} Days beyond your balance are unpaid: apply for ${unpaid.name} for them.`
        : (applyProblem(r) ?? failMessage(r)),
    );
  }

  // The export's right drawer (Leave script drawerVals apply; UX-C-038). The type stays a select: a
  // company has any number of leave types, and work from home has its own form with its monthly cap.
  // The half-day choices stay selects: a request may start in the afternoon and end at noon.
  return (
    <FormDrawer
      title="Apply leave"
      description="Your request goes to your reporting manager, or to HR if your manager can't approve."
      submitLabel="Submit request"
      submitIcon={<Check aria-hidden="true" className="size-4" />}
      busy={busy}
      problem={problem}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      {types.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading leave types" />
      ) : active.length === 0 ? (
        <p className="text-[13px] text-ac-muted">No leave types are set up yet. Ask HR to add them.</p>
      ) : (
        <SelectField
          label="Leave type"
          value={chosen}
          error={errors.leaveTypeId}
          onChange={(e) => setTypeId(e.target.value)}
          options={active.map((t) => ({
            value: t.id,
            label:
              t.kind !== "regular" && t.kind !== "unpaid"
                ? `${t.name} (per the leave policy)`
                : t.annualDays == null && t.accrual !== "monthly"
                  ? `${t.name} (no limit)`
                  : t.name,
          }))}
        />
      )}
      {maternity && (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Maternity case"
            value={mcase}
            error={errors.maternityCase}
            onChange={(e) => setMcase(e.target.value as MaternityCase)}
            options={[
              { value: "birth", label: "Birth" },
              { value: "adoption", label: "Adopting a child under three months" },
              { value: "commissioning", label: "Commissioning mother" },
            ]}
          />
          {mcase === "birth" && (
            <>
              <TextField label="Expected delivery date" type="date" value={edd} required error={errors.expectedDeliveryDate} onChange={(e) => setEdd(e.target.value)} />
              <TextField
                label="Surviving children"
                inputMode="numeric"
                value={children}
                hint="Two or more gives the shorter maternity leave."
                error={errors.survivingChildren}
                onChange={(e) => setChildren(e.target.value.replace(/\D/g, "").slice(0, 2))}
              />
            </>
          )}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="From"
          type="date"
          value={start}
          required
          error={errors.startDate}
          onChange={(e) => {
            setStart(e.target.value);
            if (e.target.value > end) setEnd(e.target.value);
          }}
        />
        <TextField label="To" type="date" value={end} min={start} required error={errors.endDate} onChange={(e) => setEnd(e.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={single ? "Day" : "First day"}
          value={single && sendEnd === "first_half" ? "first_half" : startHalf}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "first_half") {
              setStartHalf("full");
              setEndHalf("first_half");
            } else {
              setStartHalf(v as StartHalf);
              if (single) setEndHalf("full");
            }
          }}
          options={[
            { value: "full", label: "Full day" },
            ...(single ? [{ value: "first_half", label: "Morning only" }] : []),
            { value: "second_half", label: single ? "Afternoon only" : "From the afternoon" },
          ]}
        />
        {!single && (
          <SelectField
            label="Last day"
            value={endHalf}
            error={errors.endHalf}
            onChange={(e) => setEndHalf(e.target.value as EndHalf)}
            options={[
              { value: "full", label: "Full day" },
              { value: "first_half", label: "Until noon" },
            ]}
          />
        )}
      </div>
      <TextAreaField label="Reason (optional)" value={reason} maxLength={500} placeholder="e.g. Family function in Madurai" error={errors.reason} onChange={setReason} />
      <div aria-live="polite" className="grid gap-1 rounded-lg bg-ac-primary-soft px-3 py-2 text-[13px] text-ac-fg">
        {days == null ? (
          <span className="text-ac-muted">{count?.key === key && count.note ? count.note : "Counting days…"}</span>
        ) : (
          <>
            {calendar && <span className="text-ac-muted">This leave runs in calendar days: every day from the start to the end counts, up to the leave policy's limit.</span>}
            <span>
              <strong>{daysLabel(String(days))}</strong> {calendar ? "working days in the range" : "counted"}
              {count?.value && count.value.excluded.length > 0 && (
                <span className="text-ac-muted">
                  {" "}
                  · {count.value.excluded.length} {count.value.excluded.length === 1 ? "day" : "days"} off not counted
                  {count.value.excluded.some((x) => x.reason === "holiday") &&
                    ` (${count.value.excluded
                      .filter((x) => x.reason === "holiday")
                      .map((x) => x.name)
                      .join(", ")})`}
                </span>
              )}
            </span>
            {after != null && (
              <span className={after < 0 ? "text-ac-error" : "text-ac-muted"}>
                {after < 0 ? `That is ${-after} more than you have left.` : `${after} ${after === 1 ? "day" : "days"} left after this.`}
              </span>
            )}
          </>
        )}
      </div>
    </FormDrawer>
  );
}

/** "Wed 3 – Fri 5 Mar" for a work-from-home range (whole days). */
export const wfhRange = (r: Pick<WorkFromHome, "startDate" | "endDate">) => dateRange({ ...r, startHalf: "full", endHalf: "full" });

function WorkFromHomeSection({
  state,
  today,
  cancelling,
  onCancel,
  onRetry,
}: {
  state: Loaded<WorkFromHomeList>;
  today: string;
  cancelling: string | null;
  onCancel: (r: WorkFromHome) => void;
  onRetry: () => void;
}) {
  const rows = state.kind === "ok" ? state.data.data : [];
  const cap = state.kind === "ok" ? state.data.monthlyCap : null;
  const used = wfhMonthUsed(rows, today);
  return (
    <section aria-labelledby="wfh-h" className={cn(cardClass, "min-w-0")}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="grid gap-0.5">
          <h2 id="wfh-h" className="text-[15px] font-semibold text-ac-fg">
            Work from home
          </h2>
          <p className="text-[12px] text-ac-muted">An approved day counts as present in your attendance.</p>
        </div>
        {state.kind === "ok" && (
          <p className="text-[13px] text-ac-muted">
            This month: <span className="font-semibold text-ac-fg">{used}</span>
            {cap == null ? " days, no monthly limit" : ` of ${cap} days`}
          </p>
        )}
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={2} label="Loading your work from home" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={state.kind === "conflict" ? "Your account is not linked to an employee record." : failMessage(state)} onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <EmptyLine title="No work from home requested">When you request work from home, your requests and their decisions appear here.</EmptyLine>
      ) : (
        <ScrollRegion label="Work from home, scrollable">
          <table aria-label="Work from home" role="table" className="ac-stack w-full sm:min-w-[560px] border-t border-ac-border text-[13px]">
            <thead role="rowgroup">
              <tr role="row" className="border-b border-ac-border">
                <th scope="col" role="columnheader" className={thClass}>
                  Dates
                </th>
                <th scope="col" role="columnheader" className={thClass}>
                  Reason
                </th>
                <th scope="col" role="columnheader" className={thClass}>
                  Status
                </th>
                <th scope="col" role="columnheader" className={cn(thClass, "text-right")}>
                  <span className="sr-only">Action</span>
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {rows.map((r) => {
                const cancellable = r.status === "pending" || (r.status === "approved" && r.startDate > today);
                return (
                  <tr key={r.id} role="row" className="border-b border-ac-border last:border-0">
                    <td role="cell" className={tdClass}>
                      <div className="grid">
                        <span className="text-ac-fg">{wfhRange(r)}</span>
                        <span className="text-[12px] text-ac-muted">{daysLabel(String(r.days))}</span>
                      </div>
                    </td>
                    <td role="cell" className={tdClass}>
                      <span className="block max-w-[260px] truncate">{r.reason}</span>
                    </td>
                    <td role="cell" className={tdClass}>
                      <div className="grid justify-items-start gap-0.5">
                        <RequestStatus status={r.status} secondStep={r.secondStep} />
                        {saysMore(r.decisionComment, r.status) && <span className="max-w-[220px] truncate text-[12px] text-ac-muted max-sm:max-w-[150px]">{r.decisionComment}</span>}
                      </div>
                    </td>
                    <td role="cell" className={cn(tdClass, "text-right")}>
                      {cancellable && (
                        <button
                          type="button"
                          className={buttonClass}
                          disabled={cancelling === r.id}
                          aria-label={`Cancel work from home for ${wfhRange(r)}`}
                          onClick={() => onCancel(r)}
                        >
                          <Busy busy={cancelling === r.id} label="Cancelling…">
                            Cancel
                          </Busy>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </section>
  );
}

function WfhDialog({ api, today, onClose, onRequested }: { api: ApiClient; today: string; onClose: () => void; onRequested: (r: WorkFromHome) => void }) {
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit() {
    setProblem(null);
    setErrors({});
    if (!reason.trim()) return setErrors({ reason: "Give a reason." });
    if (start.slice(0, 7) !== end.slice(0, 7)) return setErrors({ endDate: "Keep a request within one calendar month." });
    setBusy(true);
    const r = await requestWorkFromHome(api, { startDate: start, endDate: end, reason: reason.trim() });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onRequested(r.data);
    if (r.kind === "invalid") {
      const e: Record<string, string> = {};
      for (const [f, code] of Object.entries(r.fields))
        e[f] = code === "no_working_days" ? (wfhProblem({ kind: "invalid", code }) ?? "Check this field.") : f === "endDate" ? "The end must be on or after the start, in the same month." : "Check this field.";
      setErrors(e);
      return setProblem(e.startDate ?? e.endDate ?? "Check the highlighted fields.");
    }
    setProblem(wfhProblem(r) ?? failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Request work from home"
      description="Your request goes to your reporting manager, or to HR if your manager can't approve. Weekly offs and holidays are not counted."
      submitLabel="Request"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="From"
          type="date"
          value={start}
          required
          error={errors.startDate}
          onChange={(e) => {
            setStart(e.target.value);
            if (e.target.value > end) setEnd(e.target.value);
          }}
        />
        <TextField label="To" type="date" value={end} min={start} required error={errors.endDate} onChange={(e) => setEnd(e.target.value)} />
      </div>
      <TextField label="Reason" value={reason} maxLength={500} required error={errors.reason} onChange={(e) => setReason(e.target.value)} />
    </FormDialog>
  );
}