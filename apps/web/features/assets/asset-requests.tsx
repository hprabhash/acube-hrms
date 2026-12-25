"use client";
// Asset requests (11-04; AST-002): every request to IT by stage. assets.manage holders move a
// request on: approve or reject (a reason), send to the vendor, mark ready, close. Provisional
// rules (IMP-069): IT decides itself; no manager or finance step (X-27); one cannot move one's
// own request.
// A row opens the request's side sheet (MyAssets.dc.html L2645-2661; UX-E-120, UX-E-122): Overview and
// Activity, and the same stage actions as the row. The design's bulk select is not drawn: the API
// moves one request at a time (POST /asset-requests/{id}/advance) and has no bulk operation.
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { Check, CircleCheck, PackageCheck, Send, X } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  PageHeader,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { Avatar, ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import { RequestStatusPill, StageTrack } from "./my-assets";
import { sheetButton } from "./record-sheet";
import { KIND_ICON, RequestSheet } from "./request-sheet";
import {
  KIND_WORDS,
  NEXT_STAGES,
  REQUEST_STATUS_WORDS,
  STAGE_ACTIONS,
  URGENCY_WORDS,
  advanceRequest,
  listRequests,
  longDay,
  type AssetRequest,
  type AssetRequestStatus,
} from "./assets-client";

// The stage buttons' icons (L2636; UX-E-120): Approve Check, Reject X, Send to vendor Send.
const STAGE_ICON: Partial<Record<AssetRequestStatus, typeof Check>> = {
  approved: Check,
  rejected: X,
  with_vendor: Send,
  ready: PackageCheck,
  closed: CircleCheck,
};

const FILTERS: { id: AssetRequestStatus | ""; label: string }[] = [
  { id: "submitted", label: "New" },
  { id: "approved", label: "Approved" },
  { id: "with_vendor", label: "With vendor" },
  { id: "ready", label: "Ready" },
  { id: "closed", label: "Closed" },
  { id: "", label: "All" },
];

export function AssetRequests({
  api,
  canManage,
  myEmployeeId,
}: {
  api: ApiClient;
  canManage: boolean;
  myEmployeeId: string | null;
}) {
  const [status, setStatus] = useState<AssetRequestStatus | "">("submitted");
  const [state, reload] = useLoad(
    () => listRequests(api, status ? { status } : {}),
    [api, status],
  );
  const [more, setMore] = useState<{
    key: string;
    data: AssetRequest[];
    next: string | null;
    busy: boolean;
  } | null>(null);
  const [moving, setMoving] = useState<{
    request: AssetRequest;
    to: AssetRequestStatus;
  } | null>(null);
  // The open sheet keeps the request as last read, so it stays open when a move takes the request
  // out of the stage the list shows.
  const [opened, setOpened] = useState<AssetRequest | null>(null);
  const extra = more?.key === status ? more : null;
  const rows =
    state.kind === "ok" ? [...state.data.data, ...(extra?.data ?? [])] : [];
  const stagesFor = (q: AssetRequest) => (canManage && q.employee.id !== myEmployeeId ? (NEXT_STAGES[q.status] ?? []) : []);
  const next = extra
    ? extra.next
    : state.kind === "ok"
      ? state.data.nextCursor
      : null;

  async function showMore() {
    if (!next) return;
    setMore({ key: status, data: extra?.data ?? [], next, busy: true });
    const r = await listRequests(api, {
      ...(status ? { status } : {}),
      cursor: next,
    });
    if (r.kind === "signed_out") return goToSignIn();
    setMore(
      r.kind === "ok"
        ? {
            key: status,
            data: [...(extra?.data ?? []), ...r.data.data],
            next: r.data.nextCursor,
            busy: false,
          }
        : { key: status, data: extra?.data ?? [], next, busy: false },
    );
  }

  return (
    <div className="grid gap-6">
      {/* The header card (MyAssets admin L1374-1390; UX-E-119). Its KPIs and insight row need
          counts across stages that the list API does not give (it pages one stage by cursor). */}
      <PageHeader
        title="Asset requests"
        description="What people have asked IT for. IT moves each request through its stages; there is no approval chain yet."
      />
      <section
        aria-labelledby="requests-h"
        className={cn(cardClass, "min-w-0")}
      >
        <div className="grid gap-3 px-5 py-4">
          <h2 id="requests-h" className="text-[15px] font-semibold text-ac-fg">
            Requests to IT
          </h2>
          <div
            role="group"
            aria-label="Stage"
            className="flex w-fit flex-wrap gap-1 rounded-lg border border-ac-border p-0.5"
          >
            {FILTERS.map((f) => (
              <button
                key={f.label}
                type="button"
                aria-pressed={status === f.id}
                onClick={() => {
                  setStatus(f.id);
                }}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[12px] font-medium",
                  status === f.id
                    ? "bg-ac-primary-soft text-ac-fg"
                    : "text-ac-muted hover:text-ac-fg",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        {state.kind === "loading" ? (
          <LoadingRows rows={4} label="Loading requests" />
        ) : state.kind !== "ok" ? (
          <ErrorState message={failMessage(state)} onRetry={reload} />
        ) : rows.length === 0 ? (
          <div className="border-t border-ac-border">
            <EmptyState title="No requests">
              {status === "submitted"
                ? "Nothing new is waiting for IT."
                : "No requests at this stage."}
            </EmptyState>
          </div>
        ) : (
          <ScrollRegion label="Requests to IT, scrollable">
            <table
              aria-label="Requests to IT"
              className="w-full min-w-[900px] border-t border-ac-border text-[13px]"
            >
              <thead>
                <tr className="border-b border-ac-border">
                  <th scope="col" className={thClass}>
                    Person
                  </th>
                  <th scope="col" className={thClass}>
                    Request
                  </th>
                  <th scope="col" className={thClass}>
                    Device
                  </th>
                  <th scope="col" className={thClass}>
                    Stage
                  </th>
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((q) => {
                  const own = q.employee.id === myEmployeeId;
                  const stages = stagesFor(q);
                  const review = stages.length > 0 && q.status === "submitted";
                  return (
                    <tr
                      key={q.id}
                      className="border-b border-ac-border align-top last:border-0"
                    >
                      <td className={tdClass}>
                        <div className="flex items-center gap-2.5">
                          <Avatar name={q.employee.displayName} />
                          <div className="grid min-w-0">
                            <span className="font-medium text-ac-fg">
                              {q.employee.displayName}
                            </span>
                            <span className="text-[12px] text-ac-muted">
                              {q.employee.employeeCode}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className={cn(tdClass, "max-w-[300px]")}>
                        <span className="flex items-center gap-2 font-medium text-ac-fg">
                          <KindTile kind={q.kind} />
                          {KIND_WORDS[q.kind]}
                        </span>
                        <span className="block text-[12px] break-words text-ac-fg-2">
                          {q.details}
                        </span>
                        <span
                          className={cn(
                            "block text-[12px]",
                            q.urgency === "high"
                              ? "font-semibold text-ac-error"
                              : "text-ac-muted",
                          )}
                        >
                          {URGENCY_WORDS[q.urgency]} urgency ·{" "}
                          {longDay(q.createdAt.slice(0, 10))}
                        </span>
                      </td>
                      <td className={tdClass}>
                        {q.asset ? (
                          <a
                            href={`/assets/${q.asset.id}`}
                            className="font-mono text-[12px] text-ac-link hover:underline"
                          >
                            {q.asset.tag}
                          </a>
                        ) : (
                          <span className="text-ac-muted">Not yet assigned</span>
                        )}
                      </td>
                      <td className={tdClass}>
                        <div className="grid justify-items-start gap-1">
                          <RequestStatusPill status={q.status} />
                          <StageTrack status={q.status} />
                          {q.resolutionNote && (
                            <span className="max-w-[240px] text-[12px] break-words text-ac-muted">
                              {q.resolutionNote}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className={cn(tdClass, "text-right")}>
                        <div className="flex flex-wrap justify-end gap-2">
                          {stages.map((to) => (
                            <button
                              key={to}
                              type="button"
                              className={buttonClass}
                              aria-label={`${STAGE_ACTIONS[to]}: ${q.employee.displayName}'s ${KIND_WORDS[q.kind].toLowerCase()} request`}
                              onClick={() => setMoving({ request: q, to })}
                            >
                              {(() => {
                                const Icon = STAGE_ICON[to];
                                return Icon ? <Icon aria-hidden="true" className="size-4" /> : null;
                              })()}
                              {STAGE_ACTIONS[to]}
                            </button>
                          ))}
                          {own && NEXT_STAGES[q.status] && (
                            <span className="text-[12px] text-ac-muted">
                              Your own request
                            </span>
                          )}
                          {/* C.btn L2645: "Review" while it waits for IT's decision, else "Details". */}
                          <button
                            type="button"
                            className={buttonClass}
                            aria-label={`${review ? "Review" : "Details of"} ${q.employee.displayName}'s ${KIND_WORDS[q.kind].toLowerCase()} request`}
                            onClick={() => setOpened(q)}
                          >
                            {review ? "Review" : "Details"}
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
        {state.kind === "ok" && next && (
          <div className="flex justify-center border-t border-ac-border px-5 py-3">
            <button
              type="button"
              className={buttonClass}
              disabled={extra?.busy}
              onClick={() => void showMore()}
            >
              <Busy busy={!!extra?.busy} label="Loading…">
                Show more
              </Busy>
            </button>
          </div>
        )}
      </section>
      {opened && (
        <RequestSheet
          request={opened}
          viewer="it"
          onClose={() => setOpened(null)}
          actions={
            stagesFor(opened).length > 0
              ? stagesFor(opened).map((to, i, all) => {
                  const Icon = STAGE_ICON[to];
                  // The design's primary action is the one that moves the request on (L2648-2651).
                  const primary = to !== "rejected" && (all.length === 1 || to === "approved" || (opened.status === "approved" && to === "with_vendor"));
                  return (
                    <button key={to} type="button" className={cn(primary ? primaryClass : buttonClass, sheetButton)} onClick={() => setMoving({ request: opened, to })}>
                      {Icon && <Icon aria-hidden="true" className="size-3.5" />}
                      {STAGE_ACTIONS[to]}
                    </button>
                  );
                })
              : undefined
          }
        />
      )}
      {moving && (
        <AdvanceDialog
          api={api}
          request={moving.request}
          to={moving.to}
          onClose={() => setMoving(null)}
          onDone={(q) => {
            setMoving(null);
            setOpened((o) => (o?.id === q.id ? q : o));
            toasts.success({
              title: "Request updated",
              description: `${q.employee.displayName}'s request is now: ${REQUEST_STATUS_WORDS[q.status].toLowerCase()}.`,
            });
            setMore(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function KindTile({ kind }: { kind: AssetRequest["kind"] }) {
  const Icon = KIND_ICON[kind];
  return (
    <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-ac-primary-soft text-ac-primary-soft-fg">
      <Icon className="size-3.5" />
    </span>
  );
}

function AdvanceDialog({
  api,
  request,
  to,
  onClose,
  onDone,
}: {
  api: ApiClient;
  request: AssetRequest;
  to: AssetRequestStatus;
  onClose: () => void;
  onDone: (q: AssetRequest) => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rejecting = to === "rejected";

  async function submit() {
    if (rejecting && !note.trim())
      return setError("Give the reason; the person sees it.");
    setError(undefined);
    setProblem(null);
    setBusy(true);
    const r = await advanceRequest(api, request.id, {
      status: to as "approved",
      note: note.trim() || null,
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid")
      return setError("Give the reason; the person sees it.");
    setProblem(
      r.kind === "conflict"
        ? "Someone has already moved this request. Close this and look again."
        : failMessage(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${STAGE_ACTIONS[to]}: ${KIND_WORDS[request.kind].toLowerCase()} for ${request.employee.displayName}`}
      description={request.details}
      submitLabel={STAGE_ACTIONS[to] ?? "Save"}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField
        label={rejecting ? "Reason" : "Note for the person (optional)"}
        value={note}
        required={rejecting}
        maxLength={1000}
        error={error}
        hint={rejecting ? undefined : "For example, where to collect it."}
        onChange={(e) => setNote(e.target.value)}
      />
    </FormDialog>
  );
}
