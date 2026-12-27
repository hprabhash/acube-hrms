"use client";
// Asset requests (11-04; AST-002): every request to IT by stage. assets.manage holders move a
// request on: approve or reject (a reason), send to the vendor, mark ready, close. Provisional
// rules (IMP-069): IT decides itself; no manager or finance step (X-27); one cannot move one's
// own request.
// A row opens the request's side sheet (MyAssets.dc.html L2645-2661; UX-E-120, UX-E-122): Overview and
// Activity, and the same stage actions as the row. The design's bulk select is not drawn: the API
// moves one request at a time (POST /asset-requests/{id}/advance) and has no bulk operation.
// The queue shows Open, Closed or All (L2641; UX-E-121), with the counts and the header KPIs
// (L2627; UX-E-119) the API sends beside the list. Open and closed are the code's own: a stage
// with a next move is open; rejected, closed and cancelled are finished (OPEN_STAGES). Left out:
// Export (owner decision D-08), the insight row (no weekly, quarterly or resolution-time data),
// and the SLA and loaner figures (no such data).
import { useState } from "react";
import Link from "next/link";
import type { ApiClient } from "@acube/api-client";
import { ArrowLeftRight, Check, CircleCheck, Clock, Inbox, Laptop, ListChecks, PackageCheck, Plus, Search, Send, Wrench, X } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  PageHeader,
  SelectField,
  TextField,
  buttonClass,
  cardClass,
  inputClass,
  primaryClass,
} from "@/components/app/kit";
import { FilterMenu, type FilterField, type FilterValue } from "@/components/app/filter-menu";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { ListExportButton } from "@/features/files/list-export";
import { toasts } from "@/components/app/toast";
import { SelectionBar } from "@/components/app/selection-bar";
import { Avatar, ScrollRegion, formatDate, tdClass, thClass } from "@/features/employees/employees";
import { HkKpi, KpiStrip } from "@/features/helpdesk/helpdesk-parts";
import { RequestStatusPill, StageTrack } from "./my-assets";
import { sheetButton } from "./record-sheet";
import { KIND_ICON, RequestSheet } from "./request-sheet";
import { Figure, FilterChips } from "./table-parts";
import {
  CLOSED_STAGES,
  KIND_WORDS,
  NEXT_STAGES,
  OPEN_STAGES,
  REQUEST_STATUS_WORDS,
  STAGES,
  STAGE_ACTIONS,
  URGENCY_WORDS,
  advanceRequest,
  advanceRequestsInBulk,
  handOverLoaner,
  listAssets,
  listRequests,
  longDay,
  type AssetRequest,
  type AssetRequestKind,
  type AssetRequestStatus,
  type RequestPage,
} from "./assets-client";

// The stage buttons' icons (L2636; UX-E-120): Approve Check, Reject X, Send to vendor Send.
const STAGE_ICON: Partial<Record<AssetRequestStatus, typeof Check>> = {
  approved: Check,
  rejected: X,
  with_vendor: Send,
  ready: PackageCheck,
  closed: CircleCheck,
};

// The segment (L2641): the stages each option lists.
type Segment = "open" | "closed" | "all";
const SEGMENTS: { id: Segment; label: string; stages: readonly AssetRequestStatus[] }[] = [
  { id: "open", label: "Open", stages: OPEN_STAGES },
  { id: "closed", label: "Closed", stages: CLOSED_STAGES },
  { id: "all", label: "All", stages: STAGES },
];
const KINDS = Object.keys(KIND_WORDS) as AssetRequestKind[];
type StageCounts = NonNullable<RequestPage["statusCounts"]>;
const sumOf = (counts: StageCounts, stages: readonly AssetRequestStatus[]) => stages.reduce((n, s) => n + counts[s], 0);

export function AssetRequests({
  api,
  canManage,
  myEmployeeId,
  canExport = false,
}: {
  api: ApiClient;
  canManage: boolean;
  myEmployeeId: string | null;
  /** D-75 (UX-E-119): Export, every request the caller's access reaches as a private CSV file. */
  canExport?: boolean;
}) {
  const [segment, setSegment] = useState<Segment>("open");
  // The stages picked in the Filter menu, within the segment; none lists all of the segment's.
  const [filter, setFilter] = useState<FilterValue>({});
  const [typed, setTyped] = useState("");
  const inSegment = SEGMENTS.find((s) => s.id === segment)!.stages;
  const picked = inSegment.filter((s) => filter.stage?.includes(s));
  // What the API is asked for: the stages picked, else the segment's; All asks for every stage by naming none.
  const stages = picked.length > 0 ? picked : segment === "all" ? [] : inSegment;
  const key = stages.join(",");
  // The answer carries the stages it was asked with: the counts beside the rows are those rows'.
  const [state, reload] = useLoad(async () => {
    const r = await listRequests(api, { stages });
    return r.kind === "ok" ? { ...r, data: { ...r.data, key, stages } } : r;
  }, [api, key]);
  const [more, setMore] = useState<{
    key: string;
    data: AssetRequest[];
    next: string | null;
    busy: boolean;
  } | null>(null);
  const [lending, setLending] = useState<AssetRequest | null>(null);
  const [moving, setMoving] = useState<{
    request: AssetRequest;
    to: AssetRequestStatus;
  } | null>(null);
  // The open sheet keeps the request as last read, so it stays open when a move takes the request
  // out of the stage the list shows.
  const [opened, setOpened] = useState<AssetRequest | null>(null);
  const extra = more?.key === key ? more : null;
  const rows =
    state.kind === "ok" ? [...state.data.data, ...(extra?.data ?? [])] : [];
  // The search (L2641 "Search requests") is over the requests loaded: the API has no search here.
  const q = typed.trim().toLowerCase();
  const shown = q
    ? rows.filter((r) =>
        [r.employee.displayName, r.employee.employeeCode, KIND_WORDS[r.kind], r.details, r.asset?.tag ?? "", r.asset?.name ?? ""].some((t) => t.toLowerCase().includes(q)),
      )
    : rows;
  const stagesFor = (q: AssetRequest) => (canManage && q.employee.id !== myEmployeeId ? (NEXT_STAGES[q.status] ?? []) : []);
  // UX-E-120 (D-79): submitted requests the caller may decide are selected for a bulk approval or
  // rejection (ITApprovals L2276), at most 50 at once. The selection is of the rows on screen: a
  // row the search hides or a move takes out of the list leaves it.
  const selectable = (q: AssetRequest) => q.status === "submitted" && stagesFor(q).length > 0;
  const [selected, setSelected] = useState<string[]>([]);
  const [deciding, setDeciding] = useState<"approved" | "rejected" | null>(null);
  const pickable = shown.filter(selectable);
  const chosen = pickable.filter((q) => selected.includes(q.id));
  const full = chosen.length >= BULK_MAX;
  const everyPicked = pickable.length > 0 && pickable.every((q) => selected.includes(q.id));
  // While another segment's or stage's answer is on its way the rows are still the last one's, and
  // their next page is not this one's: Show more waits for the answer.
  const fresh = state.kind === "ok" && state.data.key === key;
  const next =
    state.kind === "ok" && state.data.key === key
      ? extra
        ? extra.next
        : state.data.nextCursor
      : null;
  // The counts the API sent with the rows on screen (left out by an API that does not count):
  // every request in reach by stage, and the listed stages' requests by kind.
  const counts = state.kind === "ok" ? state.data.statusCounts : undefined;
  const kinds = state.kind === "ok" ? state.data.kindCounts : undefined;
  // "of M": the requests in the stages these rows were asked with. Shown only when it agrees with
  // the rows: never fewer than are listed, and exactly as many once every page is loaded.
  const matching = state.kind === "ok" && counts ? sumOf(counts, state.data.stages.length > 0 ? state.data.stages : STAGES) : undefined;
  const total = fresh && matching !== undefined && (next ? rows.length <= matching : rows.length === matching) ? matching : undefined;
  const fields: FilterField[] = [
    { id: "stage", label: "Stage", icon: ListChecks, options: inSegment.map((s) => ({ value: s, label: REQUEST_STATUS_WORDS[s], count: counts?.[s] })) },
  ];

  async function showMore() {
    if (!next) return;
    setMore({ key, data: extra?.data ?? [], next, busy: true });
    const r = await listRequests(api, { stages, cursor: next });
    if (r.kind === "signed_out") return goToSignIn();
    setMore(
      r.kind === "ok"
        ? {
            key,
            data: [...(extra?.data ?? []), ...r.data.data],
            next: r.data.nextCursor,
            busy: false,
          }
        : { key, data: extra?.data ?? [], next, busy: false },
    );
  }

  return (
    <div className="grid gap-6">
      {/* The header card (MyAssets admin L1374-1390; UX-E-119) with the KPIs the stage counts give.
          The tiles hold their shape while the first answer is on its way and when the list cannot
          be read; an API that sends no counts gets no strip. */}
      <PageHeader
        title="Asset requests"
        description="What people have asked IT for. IT moves each request through its stages; there is no approval chain yet."
        // "Assign asset" (L2617) goes to the inventory, where a device is handed over; for those who may.
        actions={
          canManage || canExport ? (
            <>
              {canExport && <ListExportButton api={api} kind="assetRequests" />}
              {canManage && (
                <Link href="/assets" className={primaryClass}>
                  <Plus aria-hidden="true" className="size-4" />
                  Assign asset
                </Link>
              )}
            </>
          ) : undefined
        }
        stats={state.kind === "ok" && !counts ? undefined : <RequestKpis counts={state.kind === "loading" ? "loading" : (counts ?? null)} insights={state.kind === "ok" ? state.data.insights : undefined} />}
      />
      {state.kind === "ok" && state.data.insights && <RequestInsights insights={state.data.insights} sla={state.data.sla} />}
      <section
        aria-labelledby="requests-h"
        className={cn(cardClass, "min-w-0")}
      >
        {/* One toolbar row (.tblbar; UX-E-121): search, the Stage filter and Open / Closed / All. */}
        <div className="flex flex-wrap items-center gap-2 px-5 py-4">
          <h2 id="requests-h" className="mr-2 text-[15px] font-semibold text-ac-fg">
            Requests to IT
          </h2>
          <span className="relative max-[720px]:w-full">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ac-muted"
            />
            <input
              type="search"
              aria-label="Search requests"
              placeholder="Search requests"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className={cn(inputClass, "h-8 w-[220px] max-w-full pl-8 text-[13px] max-[720px]:w-full")}
            />
          </span>
          <FilterMenu fields={fields} value={filter} onChange={setFilter} />
          <div
            role="group"
            aria-label="Show"
            className="ml-auto flex gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5 max-[720px]:ml-0"
          >
            {SEGMENTS.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={segment === s.id}
                onClick={() => {
                  setSegment(s.id);
                  setFilter({});
                }}
                className={cn(
                  "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  segment === s.id && "bg-ac-card font-semibold text-ac-fg shadow-xs",
                )}
              >
                {s.label}
                {counts && (
                  <>
                    {" "}
                    <span className="text-[11px] font-normal text-ac-muted tabular-nums">{sumOf(counts, s.stages)}</span>
                  </>
                )}
              </button>
            ))}
          </div>
        </div>
        <FilterChips fields={fields} value={filter} onChange={setFilter} />
        {state.kind === "loading" ? (
          <LoadingRows rows={4} label="Loading requests" />
        ) : state.kind !== "ok" ? (
          <ErrorState message={failMessage(state)} onRetry={reload} />
        ) : shown.length === 0 ? (
          <div className="border-t border-ac-border">
            <EmptyState title="No requests">
              {rows.length > 0
                ? "No requests match the search."
                : picked.length > 0
                  ? "No requests at the stages picked."
                  : segment === "open"
                    ? "Nothing is open with IT."
                    : segment === "closed"
                      ? "No request has been finished yet."
                      : "Nobody has asked IT for anything yet."}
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
                  {canManage && (
                    <th scope="col" className={cn(thClass, "w-10 pr-0")}>
                      <input
                        type="checkbox"
                        aria-label="Select all requests waiting for a decision"
                        disabled={pickable.length === 0 || pickable.length > BULK_MAX}
                        checked={everyPicked}
                        ref={(el) => {
                          if (el) el.indeterminate = chosen.length > 0 && !everyPicked;
                        }}
                        onChange={(e) => setSelected(e.target.checked ? pickable.map((q) => q.id) : [])}
                        className="size-4 accent-[var(--color-ac-primary)]"
                      />
                    </th>
                  )}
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
                {shown.map((q) => {
                  const own = q.employee.id === myEmployeeId;
                  const stages = stagesFor(q);
                  const review = stages.length > 0 && q.status === "submitted";
                  return (
                    <tr
                      key={q.id}
                      className={cn("border-b border-ac-border align-top last:border-0", selected.includes(q.id) && selectable(q) && "bg-ac-selected")}
                    >
                      {canManage && (
                        <td className={cn(tdClass, "w-10 pr-0")}>
                          {selectable(q) && (
                            <input
                              type="checkbox"
                              aria-label={`Select ${q.employee.displayName}'s ${KIND_WORDS[q.kind].toLowerCase()} request`}
                              checked={selected.includes(q.id)}
                              disabled={full && !selected.includes(q.id)}
                              onChange={(e) => setSelected((s) => (e.target.checked ? [...s, q.id] : s.filter((x) => x !== q.id)))}
                              className="mt-2.5 size-4 accent-[var(--color-ac-primary)]"
                            />
                          )}
                        </td>
                      )}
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
        {/* The table foot (.tfoot): "Showing n of M" from the stage counts, the listed stages' requests
            by type, and Show more (the list pages by cursor). A search counts against what is loaded. */}
        {state.kind === "ok" && rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-ac-border px-5 py-2.5">
            <div className="grid gap-0.5">
              <p className="text-[12px] text-ac-muted tabular-nums">
                {q ? `Showing ${shown.length} of the ${rows.length} loaded` : total === undefined ? `Showing ${rows.length}` : `Showing ${rows.length} of ${total}`}
              </p>
              {q && next && <p className="text-[12px] text-ac-muted">The search covers the requests loaded so far. Show more to search the rest.</p>}
            </div>
            {kinds && fresh && !q && (
              <ul aria-label="By type" className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-ac-muted">
                {KINDS.map((k) => (
                  <li key={k}>
                    {KIND_WORDS[k]} <span className="font-semibold text-ac-fg-2 tabular-nums">{kinds[k]}</span>
                  </li>
                ))}
              </ul>
            )}
            {next && (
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
            )}
          </div>
        )}
      </section>
      <SelectionBar
        count={chosen.length}
        noun={["request", "requests"]}
        selectAll={pickable.length <= BULK_MAX ? { n: pickable.length, onClick: () => setSelected(pickable.map((q) => q.id)) } : undefined}
        actions={[
          { label: "Approve", icon: Check, primary: true, onClick: () => setDeciding("approved") },
          { label: "Reject", icon: X, danger: true, onClick: () => setDeciding("rejected") },
        ]}
        onClear={() => setSelected([])}
      />
      {deciding && chosen.length > 0 && (
        <BulkDecisionDialog
          api={api}
          to={deciding}
          requests={chosen}
          onClose={() => setDeciding(null)}
          onDone={() => {
            setDeciding(null);
            setSelected([]);
            setMore(null);
            reload();
          }}
        />
      )}
      {opened && (
        <RequestSheet
          request={opened}
          viewer="it"
          onClose={() => setOpened(null)}
          actions={
            stagesFor(opened).length > 0
              ? [
                  ...(opened.loanerWanted && !opened.loaner
                    ? [
                        <button key="loaner" type="button" className={cn(buttonClass, sheetButton)} onClick={() => setLending(opened)}>
                          <ArrowLeftRight aria-hidden="true" className="size-3.5" />
                          Hand over a loaner
                        </button>,
                      ]
                    : []),
                  ...stagesFor(opened).map((to, i, all) => {
                  const Icon = STAGE_ICON[to];
                  // The design's primary action is the one that moves the request on (L2648-2651).
                  const primary = to !== "rejected" && (all.length === 1 || to === "approved" || (opened.status === "approved" && to === "with_vendor"));
                  return (
                    <button key={to} type="button" className={cn(primary ? primaryClass : buttonClass, sheetButton)} onClick={() => setMoving({ request: opened, to })}>
                      {Icon && <Icon aria-hidden="true" className="size-3.5" />}
                      {STAGE_ACTIONS[to]}
                    </button>
                  );
                }),
                ]
              : undefined
          }
        />
      )}
      {lending && (
        <LoanerDialog
          api={api}
          request={lending}
          onClose={() => setLending(null)}
          onDone={(q) => {
            setLending(null);
            setOpened((o) => (o?.id === q.id ? q : o));
            if (q.loaner)
              toasts.success({
                title: "Loaner handed over",
                description: `${q.loaner.asset.name} (${q.loaner.asset.tag}) is with ${q.employee.displayName} until ${longDay(q.loaner.returnBy)}.`,
              });
            setMore(null);
            reload();
          }}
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

/** The header KPIs (kpis L2627; UX-E-119): the figures the stage counts give, and the design's
 * "Loaners out" with those overdue (D-80 (12)) when the API sends its figures; without them, the
 * requests ready for pickup stand in that tile's place. The design's other second lines (branches,
 * the oldest request, vendors' names) have no data. */
function RequestKpis({ counts, insights }: { counts: StageCounts | "loading" | null; insights?: RequestPage["insights"] }) {
  const figure = (of: (c: StageCounts) => number) => <Figure value={counts === "loading" ? "loading" : counts ? of(counts) : null} />;
  const sub = (words: string) => (counts === null ? "Not available" : words);
  return (
    <KpiStrip label="Requests at a glance">
      <HkKpi icon={Inbox} tone="primary" label="Open requests" value={figure((c) => sumOf(c, OPEN_STAGES))} sub={sub("With IT now")} />
      <HkKpi icon={Clock} tone="warning" label="Awaiting review" value={figure((c) => c.submitted)} sub={sub("Submitted, not yet decided")} />
      <HkKpi icon={Wrench} tone="info" label={REQUEST_STATUS_WORDS.with_vendor} value={figure((c) => c.with_vendor)} sub={sub("Sent to a vendor")} />
      {insights ? (
        <HkKpi
          icon={Laptop}
          tone={insights.loanersOverdue > 0 ? "warning" : "success"}
          label="Loaners out"
          value={<Figure value={insights.loanersOut} />}
          sub={insights.loanersOverdue > 0 ? `${insights.loanersOverdue} overdue` : "None overdue"}
        />
      ) : (
        <HkKpi icon={PackageCheck} tone="success" label={REQUEST_STATUS_WORDS.ready} value={figure((c) => c.ready)} sub={sub("Waiting to be collected")} />
      )}
    </KpiStrip>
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

const BULK_MAX = 50;

/** The bulk decision (UX-E-120; D-79): approve with an optional note, or reject with the reason,
 * each selected request as one move would; the outcome is a toast naming any request refused. */
function BulkDecisionDialog({
  api,
  to,
  requests,
  onClose,
  onDone,
}: {
  api: ApiClient;
  to: "approved" | "rejected";
  requests: AssetRequest[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rejecting = to === "rejected";
  const words = `${requests.length} ${requests.length === 1 ? "request" : "requests"}`;

  async function submit() {
    if (rejecting && !note.trim()) return setError("Give the reason; each person sees it.");
    setError(undefined);
    setProblem(null);
    setBusy(true);
    const r = await advanceRequestsInBulk(api, { status: to, note: note.trim() || null, requestIds: requests.map((q) => q.id) });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "invalid") return setError("Give the reason; each person sees it.");
    if (r.kind !== "ok") return setProblem(failMessage(r));
    const refused = r.data.data.filter((x) => x.outcome === "refused");
    const done = r.data.data.length - refused.length;
    const verb = rejecting ? "rejected" : "approved";
    const names = refused.map((x) => requests.find((q) => q.id === x.requestId)?.employee.displayName ?? "A request").join(", ");
    if (done > 0)
      toasts.success({
        title: `${done} ${done === 1 ? "request" : "requests"} ${verb}`,
        description: refused.length > 0 ? `Not ${verb}, moved or out of reach: ${names}.` : "Each person is told by email.",
      });
    else toasts.error({ title: `No request ${verb}`, description: `Each was moved by someone else or is out of reach: ${names}.` });
    onDone();
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${rejecting ? "Reject" : "Approve"} ${words}`}
      description={requests.map((q) => `${q.employee.displayName}: ${KIND_WORDS[q.kind].toLowerCase()}`).join(" · ")}
      submitLabel={`${rejecting ? "Reject" : "Approve"} ${words}`}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <TextField
        label={rejecting ? "Reason" : "Note for each person (optional)"}
        value={note}
        required={rejecting}
        maxLength={1000}
        error={error}
        hint={rejecting ? "Each person sees it." : "For example, where to collect it."}
        onChange={(e) => setNote(e.target.value)}
      />
    </FormDialog>
  );
}

const STROKES = ["var(--ac-c2)", "var(--ac-c3)", "var(--ac-c4)", "var(--ac-c5)"];
const SWATCHES = ["bg-ac-c2", "bg-ac-c3", "bg-ac-c4", "bg-ac-c5"];
const weekLabel = (from: string) => new Date(`${from}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** The insight row (MyAssets.dc.html admin L1386-1389; D-77, UX-E-119): requests per week for the
 * last 8 weeks and this quarter's by type, from the figures the API sends beside the queue, over
 * every request the caller may see, and the resolution time of those closed in the last 90 days
 * against the company's SLAs (D-78 (9)). */
function RequestInsights({ insights, sla }: { insights: NonNullable<RequestPage["insights"]>; sla?: RequestPage["sla"] }) {
  const top = Math.max(1, ...insights.weeks.map((w) => w.count));
  const inWeeks = insights.weeks.reduce((n, w) => n + w.count, 0);
  const kinds = (Object.keys(KIND_WORDS) as AssetRequestKind[])
    .map((k) => ({ kind: k, n: insights.quarterKinds[k] }))
    .filter((k) => k.n > 0)
    .sort((a, b) => b.n - a.n);
  const sum = kinds.reduce((n, k) => n + k.n, 0);
  // Each arc starts where the ones before it end, on a circle of circumference 100.
  const lens = kinds.map((k) => (sum ? (k.n / sum) * 100 : 0));
  const arcs = lens.map((len, i) => ({ len, offset: -lens.slice(0, i).reduce((n, x) => n + x, 0), stroke: STROKES[i % STROKES.length]! }));
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-5">
      <section aria-labelledby="per-week-h" className={cn(cardClass, "grid min-w-0 content-start gap-3.5 px-5 py-[18px]")}>
        <div className="flex items-baseline gap-2">
          <h2 id="per-week-h" className="flex-1 text-[15px] font-semibold text-ac-fg">
            Requests per week
          </h2>
          <span className="text-[12px] text-ac-muted tabular-nums">{`${inWeeks} in 8 weeks`}</span>
        </div>
        <ol aria-label="Requests in each of the last 8 weeks" className="grid h-[132px] grid-cols-8 items-end gap-2">
          {insights.weeks.map((w, i) => (
            <li key={w.from} className="grid h-full min-w-0 grid-rows-[auto_1fr_auto] justify-items-center gap-1">
              <span className="text-[11px] font-semibold text-ac-fg tabular-nums">
                <span className="sr-only">{`Week of ${weekLabel(w.from)}: `}</span>
                {w.count}
              </span>
              <span className="flex w-full items-end justify-center">
                <span
                  aria-hidden="true"
                  className={cn("w-full max-w-7 rounded-t-[4px]", i === insights.weeks.length - 1 ? "bg-ac-primary" : "bg-ac-c2/50")}
                  style={{ height: `${Math.max(w.count ? 6 : 2, (w.count / top) * 88)}px` }}
                />
              </span>
              <span aria-hidden="true" className="text-[11px] whitespace-nowrap text-ac-muted tabular-nums">
                {weekLabel(w.from)}
              </span>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="by-type-h" className={cn(cardClass, "grid min-w-0 content-start gap-3.5 px-5 py-[18px]")}>
        <div className="flex items-baseline gap-2">
          <h2 id="by-type-h" className="flex-1 text-[15px] font-semibold text-ac-fg">
            By type
          </h2>
          <span className="text-[12px] text-ac-muted tabular-nums">{`${sum} this quarter`}</span>
        </div>
        {sum === 0 ? (
          <p className="text-[13px] text-ac-muted">{`No requests since ${formatDate(insights.quarterFrom)}.`}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-5">
            <svg
              role="img"
              aria-label={`Requests by type this quarter: ${kinds.map((k) => `${KIND_WORDS[k.kind]} ${k.n}`).join(", ")}`}
              viewBox="0 0 42 42"
              className="size-[120px] shrink-0 -rotate-90"
            >
              <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--ac-surface-2)" strokeWidth="6" />
              {arcs.map((a, i) => (
                <circle key={i} cx="21" cy="21" r="15.9155" fill="none" stroke={a.stroke} strokeWidth="6" strokeDasharray={`${a.len} ${100 - a.len}`} strokeDashoffset={a.offset} />
              ))}
            </svg>
            <ul className="grid min-w-0 flex-1 gap-1">
              {kinds.map((k, i) => (
                <li key={k.kind} className="flex items-center gap-2 py-1 text-[13px]">
                  <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-[3px]", SWATCHES[i % SWATCHES.length])} />
                  <span className="min-w-0 flex-1 text-ac-fg">{KIND_WORDS[k.kind]}</span>
                  <span className="font-semibold text-ac-fg tabular-nums">{k.n}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-[12px] text-ac-muted">{`Since ${formatDate(insights.quarterFrom)}, the start of this quarter.`}</p>
      </section>
      <ResolutionCard resolution={insights.resolution} sla={sla} />
    </div>
  );
}

/** "Resolution time" (L1389; D-78 (9)): the share closed by their last SLA day and the average
 * days from raised to closed, over the requests closed in the last 90 days. */
function ResolutionCard({ resolution: r, sla }: { resolution: NonNullable<RequestPage["insights"]>["resolution"]; sla?: RequestPage["sla"] }) {
  const pct = r.withinSlaPercent;
  return (
    <section aria-labelledby="resolution-h" className={cn(cardClass, "grid min-w-0 content-start gap-3.5 px-5 py-[18px]")}>
      <h2 id="resolution-h" className="text-[15px] font-semibold text-ac-fg">
        Resolution time
      </h2>
      {r.closed === 0 ? (
        <p className="text-[13px] text-ac-muted">{`No requests closed since ${formatDate(r.from)}.`}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            {pct !== null && pct !== undefined && <span className="text-[22px] font-semibold text-ac-fg tabular-nums">{`${pct}% within SLA`}</span>}
            {r.averageDays !== null && r.averageDays !== undefined && (
              <span className="text-[13px] text-ac-muted tabular-nums">{`${r.averageDays} days on average`}</span>
            )}
          </div>
          {pct !== null && pct !== undefined && (
            <div
              role="progressbar"
              aria-label="Closed within SLA"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              className="h-2 overflow-hidden rounded-full bg-ac-surface-2"
            >
              <span className={cn("block h-full rounded-full", pct >= 80 ? "bg-ac-success" : "bg-ac-warning")} style={{ width: `${pct}%` }} />
            </div>
          )}
          <p className="text-[12px] text-ac-muted">{`${r.closed} ${r.closed === 1 ? "request" : "requests"} closed since ${formatDate(r.from)}.`}</p>
        </>
      )}
      {sla && <p className="text-[12px] text-ac-muted">{`SLA: ${sla.repairDays} working days for repairs, ${sla.replacementDays} for replacements and new items.`}</p>}
    </section>
  );
}

/** D-80 (12): IT hands an in-stock device to the requester as a loaner, due back on a day IT sets. */
function LoanerDialog({
  api,
  request,
  onClose,
  onDone,
}: {
  api: ApiClient;
  request: AssetRequest;
  onClose: () => void;
  onDone: (q: AssetRequest) => void;
}) {
  const [stock] = useLoad(() => listAssets(api, { status: "in_stock" }, 100), [api]);
  const [assetId, setAssetId] = useState("");
  const [returnBy, setReturnBy] = useState("");
  const [errors, setErrors] = useState<{ assetId?: string; returnBy?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    if (!assetId) e.assetId = "Choose the device to lend.";
    if (!returnBy) e.returnBy = "Give the day it comes back.";
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await handOverLoaner(api, request.id, { assetId, returnBy });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid" && r.fields.returnBy) return setErrors({ returnBy: "Give today or a later day." });
    setProblem(
      r.kind === "conflict" && r.code === "not_in_stock"
        ? "That device is no longer in stock. Choose another."
        : r.kind === "conflict"
          ? "This request already has a loaner, or is no longer open. Close this and look again."
          : failMessage(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Hand over a loaner to ${request.employee.displayName}`}
      description={`While ${request.asset?.name ?? "the device"} is repaired. It is counted as a loaner out until it is returned.`}
      submitLabel="Hand over"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      {stock.kind === "loading" ? (
        <LoadingRows rows={1} label="Loading the devices in stock…" />
      ) : stock.kind !== "ok" ? (
        <ErrorState message="The devices in stock couldn't be loaded." />
      ) : stock.data.data.length === 0 ? (
        <p role="note" className="rounded-lg bg-ac-hover px-3 py-2 text-[13px] text-ac-fg">
          No device is in stock to lend.
        </p>
      ) : (
        <SelectField
          label="Loaner"
          required
          value={assetId}
          error={errors.assetId}
          options={[{ value: "", label: "Choose a device in stock" }, ...stock.data.data.map((a) => ({ value: a.id, label: `${a.tag} · ${a.name}` }))]}
          onChange={(e) => setAssetId(e.target.value)}
        />
      )}
      <TextField label="Return by" type="date" required value={returnBy} error={errors.returnBy} onChange={(e) => setReturnBy(e.target.value)} />
    </FormDialog>
  );
}
