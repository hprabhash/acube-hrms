"use client";
// Approvals inbox (05-01; APR-001, APR-002, APR-006): requests with a step waiting for the
// signed-in person: timesheet weeks (S12), leave requests (S10) and attendance corrections
// (S9), one tab each; work from home arrives with its module. Approve inline; rejecting needs a reason. Nobody sees their
// own requests here: the API never makes the requester an approver. Resignations (exit.resignation;
// IMP-124, IMP-126) are accepted, never rejected, optionally with another last working day; the
// employee withdraws instead. The design has no acceptance step anywhere (recorded). Bank account
// and PAN change requests (employee.bank_change, employee.pan_change; IMP-143) are reviewed in a
// sheet first, masked, and never approved unseen. IMP-159: an item is marked Overdue past the
// company's reminder days, "Escalated to you" for HR, and "For <approver>" for a delegate.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Check, CircleAlert, X } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { toasts } from "@/components/app/toast";
import { failMessage, type Result } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { Avatar } from "@/features/employees/employees";
import {
  correctionTimes,
  getCorrection,
  shortDay,
  type Correction,
} from "@/features/attendance/attendance-client";
import { getExit, type Exit } from "@/features/exits/exits-client";
import { getChangeRequest, type ChangeRequest } from "@/features/employees/profile-changes-client";
import { changeNoun, changeSummary, changeTitle } from "@/features/employees/profile-changes-logic";
import { ChangeReview } from "@/features/employees/profile-changes";
import { dayWords } from "@/features/exits/exits-logic";
import {
  dayLabel,
  hrs,
  weekDays,
  weekLabel,
  type TimesheetWeek,
  getWeek,
} from "@/features/timesheets/timesheets-client";
import {
  allPages,
  dateRange,
  daysLabel,
  leaveFlags,
  decide,
  decideInBulk,
  getRequest,
  getWorkFromHome,
  getCompOff,
  compOffVerdict,
  shortDate,
  type CompOff,
  inbox,
  type ApprovalRequest,
  type LeaveRequest,
  type WorkFromHome,
} from "./leave-client";
import { LeaveDocumentLinks } from "./leave-documents";
import { wfhRange } from "./my-leave";
import { inboxBadges } from "@/features/approvals/approvals-logic";

type Item = {
  approval: ApprovalRequest;
  leave: LeaveRequest | null;
  correction?: Correction | null;
  week?: TimesheetWeek | null;
  exit?: Exit | null;
  change?: ChangeRequest | null;
  wfh?: WorkFromHome | null;
  compOff?: CompOff | null;
};
type Kind =
  | "timesheet.week"
  | "leave.request"
  | "wfh.request"
  | "comp_off.request"
  | "attendance.correction"
  | "exit.resignation"
  | "employee.bank_change"
  | "employee.pan_change"
  | "employee.detail_change";
const CHANGE_TYPES: string[] = ["employee.bank_change", "employee.pan_change", "employee.detail_change"];
// Z-31b (D-21): decided in bulk; every other type one at a time.
const BULK_KINDS: string[] = ["leave.request", "wfh.request", "timesheet.week", "attendance.correction"];
/** Whether an item may be selected for a bulk decision: loaded, pending, and not leave missing its certificate. */
function bulkable(item: Item): boolean {
  if (!BULK_KINDS.includes(item.approval.requestType) || !item.approval.steps.some((s) => s.status === "pending")) return false;
  if (item.approval.requestType === "leave.request") return !!item.leave && !item.leave.certificateMissing;
  if (item.approval.requestType === "wfh.request") return !!item.wfh;
  if (item.approval.requestType === "timesheet.week") return !!item.week;
  return !!item.correction;
}
const KINDS: { id: Kind; label: string; empty: string }[] = [
  {
    id: "leave.request",
    label: "Leave",
    empty:
      "When someone you approve for applies for leave, the request appears here.",
  },
  {
    id: "wfh.request",
    label: "Work from home",
    empty: "When someone you approve for asks to work from home, the request appears here.",
  },
  {
    id: "comp_off.request",
    label: "Compensatory off",
    empty: "When someone you approve for asks for compensatory off for a day they worked, it appears here.",
  },
  {
    id: "timesheet.week",
    label: "Timesheets",
    empty:
      "When someone you approve for submits a timesheet week, it appears here.",
  },
  {
    id: "attendance.correction",
    label: "Attendance corrections",
    empty:
      "When someone you approve for asks to correct a day, it appears here.",
  },
  {
    id: "exit.resignation",
    label: "Resignations",
    empty:
      "When someone who reports to you resigns, it appears here for you to accept.",
  },
  {
    id: "employee.bank_change",
    label: "Bank changes",
    empty:
      "When someone you approve for asks to change their bank account, it appears here.",
  },
  {
    id: "employee.pan_change",
    label: "PAN corrections",
    empty:
      "When someone you approve for asks to correct their PAN, it appears here.",
  },
  {
    id: "employee.detail_change",
    label: "Details changes",
    empty:
      "When someone asks HR to change their legal name, date of birth, gender or permanent address, it appears here.",
  },
];

async function loadInbox(api: ApiClient): Promise<Result<Item[]>> {
  const r = await allPages((c) => inbox(api, c));
  if (r.kind !== "ok") return r;
  const items = await Promise.all(
    r.data.data.map(async (a): Promise<Item> => {
      if (a.requestType === "timesheet.week") {
        const w = await getWeek(api, a.subjectId);
        return {
          approval: a,
          leave: null,
          week: w.kind === "ok" ? w.data : null,
        };
      }
      if (a.requestType === "attendance.correction") {
        const c = await getCorrection(api, a.subjectId);
        return {
          approval: a,
          leave: null,
          correction: c.kind === "ok" ? c.data : null,
        };
      }
      if (CHANGE_TYPES.includes(a.requestType)) {
        const x = await getChangeRequest(api, a.subjectId);
        return { approval: a, leave: null, change: x.kind === "ok" ? x.data : null };
      }
      if (a.requestType === "comp_off.request") {
        const x = await getCompOff(api, a.subjectId);
        return { approval: a, leave: null, compOff: x.kind === "ok" ? x.data : null };
      }
      if (a.requestType === "wfh.request") {
        const x = await getWorkFromHome(api, a.subjectId);
        return { approval: a, leave: null, wfh: x.kind === "ok" ? x.data : null };
      }
      if (a.requestType === "exit.resignation") {
        const x = await getExit(api, a.subjectId);
        return { approval: a, leave: null, exit: x.kind === "ok" ? x.data : null };
      }
      if (a.requestType !== "leave.request")
        return { approval: a, leave: null };
      const l = await getRequest(api, a.subjectId);
      return { approval: a, leave: l.kind === "ok" ? l.data : null };
    }),
  );
  return { kind: "ok", data: items };
}

export function ApprovalsInbox({
  api,
  timeZone,
  openUrl,
}: {
  api: ApiClient;
  timeZone: string;
  /** Where a change request's proof download link is opened (tests). */
  openUrl?: (url: string) => void;
}) {
  const [state, reload] = useLoad(() => loadInbox(api), [api]);
  const [busy, setBusy] = useState<string | null>(null);
  // Outcomes are toasts (D-68). The one result kept inline is a bulk decision's list of requests
  // that were not decided: it names each request and can be long.
  const [problem, setProblem] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Item | null>(null);
  const [accepting, setAccepting] = useState<Item | null>(null);
  const [reviewing, setReviewing] = useState<Item | null>(null);
  // Z-31b: the items selected for a bulk decision, by approval id, and the decision being confirmed.
  const [selected, setSelected] = useState<string[]>([]);
  const [bulk, setBulk] = useState<"approve" | "reject" | null>(null);
  // Change requests loaded again after their first load failed, by approval (Codex, IMP-143).
  const [retried, setRetried] = useState<Record<string, ChangeRequest>>({});
  const [retrying, setRetrying] = useState<string | null>(null);

  async function retryChange(item: Item) {
    setProblem(null);
    setRetrying(item.approval.id);
    const r = await getChangeRequest(api, item.approval.subjectId);
    setRetrying(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") setRetried((x) => ({ ...x, [item.approval.id]: r.data }));
    else toasts.error({ title: "Couldn't load the change", description: failMessage(r) });
  }
  const [kind, setKind] = useState<Kind>("leave.request");

  async function approve(item: Item) {
    const step = item.approval.steps.find((s) => s.status === "pending");
    if (!step) return;
    setProblem(null);
    setBusy(item.approval.id);
    const r = await decide(api, item.approval.id, step.id, "approve");
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") toasts.success({ title: "Request approved", description: `Approved ${describe(item)}.` });
    else
      toasts.error({
        title: "Couldn't approve the request",
        description:
          r.kind === "conflict"
            ? r.code === "no_attendance"
              ? "Attendance does not show enough work that day to approve compensatory off. Reject it, or approve once the day's attendance is corrected."
              : "This request was already decided or withdrawn."
            : failMessage(r),
      });
    reload();
  }

  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading approvals" />;
  if (state.kind !== "ok")
    return <ErrorState message={failMessage(state)} onRetry={reload} />;
  const all = state.data.map((i) => (retried[i.approval.id] ? { ...i, change: retried[i.approval.id] } : i));
  const items = all.filter((i) => i.approval.requestType === kind);
  const current = KINDS.find((k) => k.id === kind) ?? KINDS[0];
  const eligible = items.filter(bulkable);
  const chosen = eligible.filter((i) => selected.includes(i.approval.id));
  const showBulk = BULK_KINDS.includes(kind) && items.length > 0;
  const toggle = (id: string) => setSelected((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));

  return (
    <div className="grid gap-6">
      <div
        role="group"
        aria-label="Request types"
        className={cn(cardClass, "flex gap-1 overflow-x-auto px-3")}
      >
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            aria-pressed={kind === k.id}
            onClick={() => {
              setKind(k.id);
              setSelected([]);
            }}
            className={cn(
              "-mb-px flex shrink-0 items-center gap-2 border-b-2 px-2 py-3 text-[13px]",
              kind === k.id
                ? "border-ac-primary font-semibold text-ac-fg"
                : "border-transparent text-ac-muted hover:text-ac-fg",
            )}
          >
            {k.label}{" "}
            <span className="text-[12px] text-ac-muted">
              {all.filter((i) => i.approval.requestType === k.id).length}
            </span>
          </button>
        ))}
      </div>
      {problem && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          <CircleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-ac-error"
          />
          {problem}
        </p>
      )}
      {showBulk && (
        <div className={cn(cardClass, "flex flex-wrap items-center gap-3 px-4 py-3")}>
          <label className="flex items-center gap-2 text-[13px] text-ac-fg">
            <input
              type="checkbox"
              className="size-4 accent-ac-primary"
              aria-label="Select all"
              disabled={eligible.length === 0}
              checked={eligible.length > 0 && chosen.length === eligible.length}
              onChange={(e) => setSelected(e.target.checked ? eligible.map((i) => i.approval.id) : [])}
            />
            Select all
          </label>
          <div className="ml-auto flex flex-wrap gap-2">
            {chosen.length > 0 && (
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setProblem(null);
                  setBulk("reject");
                }}
              >
                <X aria-hidden="true" className="size-4" />
                {`Reject ${chosen.length} selected`}
              </button>
            )}
            <button
              type="button"
              className={primaryClass}
              disabled={chosen.length === 0}
              onClick={() => {
                setProblem(null);
                setBulk("approve");
              }}
            >
              <Check aria-hidden="true" className="size-4" />
              {chosen.length > 0 ? `Approve ${chosen.length} selected` : "Select requests to approve"}
            </button>
          </div>
          {items.some((i) => i.leave?.certificateMissing) && (
            <p className="basis-full text-[12px] text-ac-muted">Leave with a missing certificate is decided on its own.</p>
          )}
        </div>
      )}
      {items.length === 0 ? (
        <EmptyState title="Nothing waiting for you">
          {current?.empty}
        </EmptyState>
      ) : (
        <ul aria-label="Waiting for your decision" className="grid gap-3">
          {items.map((item) => (
            <li
              key={item.approval.id}
              className={cn(
                cardClass,
                "grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center",
              )}
            >
              <div className="flex min-w-0 items-start gap-3">
                {showBulk &&
                  (bulkable(item) ? (
                    <input
                      type="checkbox"
                      className="mt-2.5 size-4 shrink-0 accent-ac-primary"
                      aria-label={`Select ${describe(item)}`}
                      checked={selected.includes(item.approval.id)}
                      onChange={() => toggle(item.approval.id)}
                    />
                  ) : (
                    <span aria-hidden="true" className="size-4 shrink-0" />
                  ))}
                <Avatar name={who(item)} />
                <div className="grid min-w-0 gap-1">
                  <p className="font-semibold break-words text-ac-fg">
                    {who(item)}
                  </p>
                  {inboxBadges(item.approval).length > 0 && (
                    <p className="flex flex-wrap gap-1.5">
                      {inboxBadges(item.approval).map((b) => (
                        <span
                          key={b}
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-medium text-ac-fg",
                            b === "Overdue" ? "bg-ac-warning-soft" : "bg-ac-surface-2",
                          )}
                        >
                          {b}
                        </span>
                      ))}
                    </p>
                  )}
                  {item.change ? (
                    <>
                      <p className="text-[13px] break-words text-ac-fg">
                        {item.change.changeType === "personal_details"
                          ? changeSummary(item.change)
                          : `${changeTitle(item.change)}: ${changeSummary(item.change)}`}
                      </p>
                      {item.change.note && (
                        <p className="text-[12px] break-words text-ac-muted">
                          {item.change.note}
                        </p>
                      )}
                    </>
                  ) : CHANGE_TYPES.includes(item.approval.requestType) ? (
                    <p className="text-[13px] text-ac-muted">
                      The request&apos;s details could not be loaded.{" "}
                      <button
                        type="button"
                        className="font-medium text-ac-link underline underline-offset-2 disabled:opacity-60"
                        disabled={retrying === item.approval.id}
                        onClick={() => void retryChange(item)}
                      >
                        Try loading it again
                      </button>
                    </p>
                  ) : item.week ? (
                    <WeekDetail week={item.week} />
                  ) : item.exit ? (
                    <>
                      <p className="text-[13px] text-ac-fg">
                        {`Resignation · last working day asked ${dayWords(item.exit.requestedLastWorkingDay)}`}
                      </p>
                      <p className="text-[12px] text-ac-muted">
                        {`${item.exit.noticeDays} days' notice, to ${dayWords(item.exit.policyLastWorkingDay)} by notice`}
                      </p>
                      {item.exit.reason && (
                        <p className="text-[12px] break-words text-ac-muted">
                          {item.exit.reason}
                        </p>
                      )}
                    </>
                  ) : item.approval.requestType === "exit.resignation" ? (
                    <p className="text-[13px] text-ac-muted">
                      The resignation&apos;s details could not be loaded. Refresh the page to accept it.
                    </p>
                  ) : item.correction ? (
                    <>
                      <p className="text-[13px] text-ac-fg">
                        Correction for {shortDay(item.correction.workDate)} ·{" "}
                        <strong>
                          {correctionTimes(item.correction)}
                        </strong>
                      </p>
                      <p className="text-[12px] break-words text-ac-muted">
                        {item.correction.reason}
                      </p>
                    </>
                  ) : item.wfh ? (
                    <>
                      <p className="text-[13px] text-ac-fg">
                        Work from home · {wfhRange(item.wfh)} · <strong>{daysLabel(String(item.wfh.days))}</strong>
                      </p>
                      <p className="text-[12px] break-words text-ac-muted">{item.wfh.reason}</p>
                    </>
                  ) : item.compOff ? (
                    <>
                      <p className="text-[13px] text-ac-fg">
                        Compensatory off for {shortDate(item.compOff.workDate)}, a day off worked
                      </p>
                      <p className={cn("text-[12px]", item.compOff.creditIfApproved ? "text-ac-muted" : "font-medium text-ac-warning")}>
                        {compOffVerdict(item.compOff)}
                      </p>
                      <p className="text-[12px] break-words text-ac-muted">{item.compOff.reason}</p>
                    </>
                  ) : item.approval.requestType === "comp_off.request" ? (
                    <p className="text-[13px] text-ac-muted">The request&apos;s details could not be loaded. Refresh the page to decide it.</p>
                  ) : item.approval.requestType === "wfh.request" ? (
                    <p className="text-[13px] text-ac-muted">The request&apos;s details could not be loaded. Refresh the page to decide it.</p>
                  ) : item.leave ? (
                    <>
                      <p className="text-[13px] text-ac-fg">
                        {item.leave.leaveType.name} · {dateRange(item.leave)} ·{" "}
                        <strong>{daysLabel(item.leave.days)}</strong>
                      </p>
                      <p className="text-[12px] break-words text-ac-muted">
                        {item.leave.reason ?? "No reason given"}
                      </p>
                      {leaveFlags(item.leave).length > 0 && (
                        <p className="flex flex-wrap gap-1.5">
                          {leaveFlags(item.leave).map((f) => (
                            <span key={f} className="rounded-full bg-ac-warning-soft px-2 py-0.5 text-[11px] font-medium text-ac-fg">
                              {f}
                            </span>
                          ))}
                        </p>
                      )}
                      <LeaveDocumentLinks api={api} documents={item.leave.documents} />
                    </>
                  ) : (
                    <p className="text-[13px] text-ac-muted">
                      A {item.approval.requestType} request
                    </p>
                  )}
                  <p className="text-[12px] text-ac-muted">
                    Submitted {submitted(item.approval.submittedAt, timeZone)}
                  </p>
                </div>
              </div>
              {CHANGE_TYPES.includes(item.approval.requestType) ? (
                <div className="flex flex-wrap gap-2 sm:justify-end">
                  <button
                    type="button"
                    className={primaryClass}
                    // Never decided unseen: the sheet shows what is on file and what is asked.
                    disabled={!item.change}
                    aria-label={`Review ${describe(item)}`}
                    onClick={() => {
                      setProblem(null);
                      setReviewing(item);
                    }}
                  >
                    Review
                  </button>
                </div>
              ) : item.approval.requestType === "exit.resignation" ? (
                <div className="flex flex-wrap gap-2 sm:justify-end">
                  <a
                    href={`/hr/exits?exit=${encodeURIComponent(item.approval.subjectId)}`}
                    className={buttonClass}
                  >
                    Open in Exits &amp; settlement
                  </a>
                  <button
                    type="button"
                    className={primaryClass}
                    // Never accepted unseen: the day asked for and the notice come from the exit.
                    disabled={!item.exit}
                    aria-label={`Accept ${who(item)}'s resignation`}
                    onClick={() => {
                      setProblem(null);
                      setAccepting(item);
                    }}
                  >
                    <Check aria-hidden="true" className="size-4" />
                    Accept
                  </button>
                </div>
              ) : (
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <button
                  type="button"
                  className={buttonClass}
                  // Never decided unseen: a work-from-home request needs its dates loaded.
                  disabled={busy === item.approval.id || (item.approval.requestType === "wfh.request" && !item.wfh) || (item.approval.requestType === "comp_off.request" && !item.compOff)}
                  aria-label={`Reject ${describe(item)}`}
                  onClick={() => {
                    setProblem(null);
                    setRejecting(item);
                  }}
                >
                  <X aria-hidden="true" className="size-4" />
                  Reject
                </button>
                <button
                  type="button"
                  className={primaryClass}
                  disabled={busy === item.approval.id || (item.approval.requestType === "wfh.request" && !item.wfh) || (item.approval.requestType === "comp_off.request" && !item.compOff)}
                  aria-label={`Approve ${describe(item)}`}
                  onClick={() => void approve(item)}
                >
                  <Busy busy={busy === item.approval.id} label="Approving…">
                    <Check aria-hidden="true" className="size-4" />
                    Approve
                  </Busy>
                </button>
              </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {accepting && (
        <AcceptDialog
          api={api}
          item={accepting}
          onClose={() => setAccepting(null)}
          onDone={(text, ok) => {
            setAccepting(null);
            if (ok) toasts.success({ title: "Resignation accepted", description: text });
            else toasts.error({ title: "Couldn't accept the resignation", description: text });
            reload();
          }}
        />
      )}
      {reviewing?.change && (
        <ChangeReview
          api={api}
          approval={reviewing.approval}
          change={reviewing.change}
          openUrl={openUrl}
          onClose={() => setReviewing(null)}
          onReject={() => {
            setRejecting(reviewing);
            setReviewing(null);
          }}
          onDone={(text, ok) => {
            setReviewing(null);
            if (ok) toasts.success({ title: "Change approved", description: text });
            else toasts.error({ title: "Couldn't decide the change", description: text });
            reload();
          }}
        />
      )}
      {bulk && chosen.length > 0 && (
        <BulkDialog
          api={api}
          decision={bulk}
          items={chosen}
          onClose={() => setBulk(null)}
          onDone={(done, refused) => {
            setBulk(null);
            setSelected([]);
            if (done) toasts.success({ title: bulk === "reject" ? "Requests rejected" : "Requests approved", description: done });
            // Those not decided stay on the page: the list names each request and why.
            if (refused) setProblem(refused);
            reload();
          }}
        />
      )}
      {rejecting && (
        <RejectDialog
          api={api}
          item={rejecting}
          onClose={() => setRejecting(null)}
          onDone={(text, ok) => {
            setRejecting(null);
            if (ok) toasts.success({ title: "Request rejected", description: text });
            else toasts.error({ title: "Couldn't reject the request", description: text });
            reload();
          }}
        />
      )}
    </div>
  );
}

function who(item: Item): string {
  return (
    item.change?.employee.displayName ??
    item.exit?.employee.displayName ??
    item.leave?.employee.displayName ??
    item.correction?.employee.displayName ??
    item.week?.employee.displayName ??
    item.approval.requestedBy.displayName
  );
}

function describe(item: Item): string {
  if (item.change) return `${who(item)}'s ${changeNoun(item.change)}`;
  if (item.week)
    return `${who(item)}'s timesheet for ${weekLabel(item.week.weekStart)}`;
  if (item.correction)
    return `${who(item)}'s correction for ${shortDay(item.correction.workDate)}`;
  if (item.wfh) return `${who(item)}'s work from home for ${wfhRange(item.wfh)}`;
  if (item.compOff) return `${who(item)}'s compensatory off for ${shortDate(item.compOff.workDate)}`;
  return item.leave
    ? `${who(item)}'s ${item.leave.leaveType.name.toLowerCase()} for ${dateRange(item.leave)}`
    : `${who(item)}'s request`;
}

function submitted(at: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

/**
 * Accepting a resignation (exit.resignation; IMP-124): the manager may propose another last working
 * day, from today to a year ahead; HR confirms the final one. The API answers 422 on the day.
 */
function AcceptDialog({
  api,
  item,
  onClose,
  onDone,
}: {
  api: ApiClient;
  item: Item;
  onClose: () => void;
  onDone: (text: string, ok: boolean) => void;
}) {
  const [day, setDay] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  async function submit() {
    const step = item.approval.steps.find((s) => s.status === "pending");
    if (!step) return onClose();
    setError(undefined);
    setBusy(true);
    const r = await decide(api, item.approval.id, step.id, "approve", undefined, day || undefined);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(`Accepted ${who(item)}'s resignation.`, true);
    if (r.kind === "invalid")
      return setError("Pick a day from today to a year ahead.");
    onDone(
      r.kind === "conflict"
        ? "This resignation was already accepted or withdrawn."
        : failMessage(r),
      false,
    );
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Accept resignation"
      description={`Accept ${who(item)}'s resignation. HR then confirms the type and the final last working day.`}
      submitLabel="Accept"
      busy={busy}
      onSubmit={() => void submit()}
    >
      <TextField
        label="Propose another last working day (optional)"
        type="date"
        value={day}
        error={error}
        onChange={(e) => setDay(e.target.value)}
      />
    </FormDialog>
  );
}

// Z-31b (D-21): one confirmation for the selected; a rejection's reason goes to each request.
function BulkDialog({
  api,
  decision,
  items,
  onClose,
  onDone,
}: {
  api: ApiClient;
  decision: "approve" | "reject";
  items: Item[];
  onClose: () => void;
  onDone: (done: string | null, refused: string | null) => void;
}) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const n = items.length;
  const reject = decision === "reject";
  async function submit() {
    if (reject && !comment.trim()) return setError("Say why, so they can plan around it.");
    const sent = items.flatMap((i) => {
      const step = i.approval.steps.find((s) => s.status === "pending");
      return step ? [{ item: i, requestId: i.approval.id, stepId: step.id }] : [];
    });
    setBusy(true);
    setProblem(null);
    const r = await decideInBulk(
      api,
      decision,
      sent.map(({ requestId, stepId }) => ({ requestId, stepId })),
      reject ? comment.trim() : undefined,
    );
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") return setError("Keep the reason to 2,000 characters.");
    if (r.kind !== "ok") return setProblem(failMessage(r));
    const done = r.data.data.filter((d) => d.outcome === "decided").length;
    const refused = r.data.data.filter((d) => d.outcome !== "decided");
    const verb = reject ? "Rejected" : "Approved";
    onDone(
      done > 0 ? `${verb} ${done} ${done === 1 ? "request" : "requests"}.` : null,
      refused.length > 0
        ? `Not decided: ${refused
            .map((d) => {
              const it = sent.find((s) => s.requestId === d.requestId)?.item;
              return `${it ? describe(it) : "a request"}: ${d.message ?? "Decide it on its own."}`;
            })
            .join("; ")}.`
        : null,
    );
  }
  const noun = `${n} ${n === 1 ? "request" : "requests"}`;
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${reject ? "Reject" : "Approve"} ${noun}`}
      description={reject ? "The reason is given to each of them, and each is told." : "Each is decided and told on its own."}
      submitLabel={`${reject ? "Reject" : "Approve"} ${n}`}
      tone={reject ? "danger" : undefined}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <ul className="grid max-h-48 gap-1 overflow-y-auto text-[13px] text-ac-fg">
        {items.map((i) => (
          <li key={i.approval.id} className="break-words">
            {describe(i)}
          </li>
        ))}
      </ul>
      {reject && (
        <TextField
          label="Reason, given to each"
          value={comment}
          required
          maxLength={2000}
          error={error}
          onChange={(e) => setComment(e.target.value)}
        />
      )}
    </FormDialog>
  );
}

function RejectDialog({
  api,
  item,
  onClose,
  onDone,
}: {
  api: ApiClient;
  item: Item;
  onClose: () => void;
  onDone: (text: string, ok: boolean) => void;
}) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  async function submit() {
    if (!comment.trim())
      return setError("Say why, so they can plan around it.");
    const step = item.approval.steps.find((s) => s.status === "pending");
    if (!step) return onClose();
    setBusy(true);
    const r = await decide(
      api,
      item.approval.id,
      step.id,
      "reject",
      comment.trim(),
    );
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(`Rejected ${describe(item)}.`, true);
    if (r.kind === "invalid")
      return setError("Keep the reason to 2,000 characters.");
    onDone(
      r.kind === "conflict"
        ? "This request was already decided or withdrawn."
        : failMessage(r),
      false,
    );
  }
  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Reject request"
      description={`Reject ${describe(item)}. The reason is shown to them.`}
      submitLabel="Reject"
      tone="danger"
      busy={busy}
      onSubmit={() => void submit()}
    >
      <TextField
        label="Reason"
        value={comment}
        required
        maxLength={2000}
        error={error}
        onChange={(e) => setComment(e.target.value)}
      />
    </FormDialog>
  );
}

/** A submitted week: totals by day, then its entries on request. */
function WeekDetail({ week }: { week: TimesheetWeek }) {
  const total = week.entries.reduce((n, e) => n + e.actualHours, 0);
  return (
    <>
      <p className="text-[13px] text-ac-fg">
        Timesheet for {weekLabel(week.weekStart)} ·{" "}
        <strong>{hrs(total)}</strong> · {week.entries.length}{" "}
        {week.entries.length === 1 ? "entry" : "entries"}
      </p>
      <ul
        aria-label={`Hours by day, ${weekLabel(week.weekStart)}`}
        className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ac-muted"
      >
        {weekDays(week.weekStart).map((d) => (
          <li key={d}>
            {dayLabel(d).slice(0, 3)}{" "}
            <span className="font-medium text-ac-fg">
              {hrs(
                week.entries
                  .filter((e) => e.workDate === d)
                  .reduce((n, e) => n + e.actualHours, 0),
              )}
            </span>
          </li>
        ))}
      </ul>
      <details className="text-[12px]">
        <summary className="w-fit cursor-pointer text-ac-link">
          Show entries
        </summary>
        <ul className="mt-1 grid gap-1">
          {week.entries.map((e) => (
            <li key={e.id} className="break-words text-ac-fg-2">
              {dayLabel(e.workDate)} · {e.project.name} ({e.client.name}) ·{" "}
              {e.jiraRef ? `${e.jiraRef} · ` : ""}
              {e.title} ·{" "}
              <strong className="text-ac-fg">{hrs(e.actualHours)}</strong>{" "}
              <span className="text-ac-muted">
                (est {hrs(e.estimatedHours)})
              </span>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}
