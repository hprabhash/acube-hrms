"use client";
// My assets (11-01; AST-002, AST-003): the devices I hold, each with its warranty and an
// Acknowledge button until I confirm I received it, and my requests to IT with their stage.
// Provisional rules (IMP-069): IT moves requests itself; no approval chain (X-27).
import { useId, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import {
  ChevronRight,
  Clock,
  Laptop,
  Monitor,
  Package,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Smartphone,
  Tablet,
  TriangleAlert,
  Undo2,
  Wrench,
} from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  IconTip,
  LoadingRows,
  PageHeader,
  SelectField,
  StatusPill,
  buttonClass,
  cardClass,
  inputClass,
  primaryClass,
} from "@/components/app/kit";
import { Label } from "@/components/ui/label";
import { HkKpi, KpiStrip } from "@/features/helpdesk/helpdesk-parts";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import { ScrollRegion, tdClass, thClass } from "@/features/employees/employees";
import {
  CATEGORY_WORDS,
  CONDITION_WORDS,
  KIND_WORDS,
  REQUEST_STATUS_WORDS,
  TRACK,
  URGENCY_WORDS,
  acknowledge,
  askIT,
  cancelRequest,
  longDay,
  myAssets,
  myRequests,
  requestTone,
  warranty,
  type AssetCategory,
  type AssetRequest,
  type AssetRequestKind,
  type MyAsset,
  type Urgency,
} from "./assets-client";

const NO_RECORD =
  "Your account is not linked to an employee record. Ask HR to link it.";

export function CategoryIcon({
  category,
  className,
}: {
  category: AssetCategory;
  className?: string;
}) {
  const Icon =
    category === "laptop" || category === "desktop"
      ? Laptop
      : category === "monitor"
        ? Monitor
        : category === "phone"
          ? Smartphone
          : category === "tablet"
            ? Tablet
            : Package;
  return <Icon aria-hidden="true" className={cn("size-5", className)} />;
}

export function RequestStatusPill({
  status,
}: {
  status: AssetRequest["status"];
}) {
  return (
    <StatusPill
      status={requestTone(status)}
      label={REQUEST_STATUS_WORDS[status]}
    />
  );
}

/** The design's stage indicator (C.stage L2643; UX-E-117): a five-segment bar for Submitted →
 * Approved → With vendor → Ready → Closed, each segment named for screen readers, and the next step
 * under it. The status pill beside it carries the label. */
export function StageTrack({ status }: { status: AssetRequest["status"] }) {
  if (status === "rejected" || status === "cancelled") return null;
  const at = TRACK.indexOf(status);
  const next = TRACK[at + 1];
  return (
    <div className="grid gap-1">
      <ol aria-label="Stages" className="flex items-center gap-0.5">
        {TRACK.map((s, i) => (
          <li key={s} className="flex">
            <span
              aria-hidden="true"
              className={cn(
                "block h-1.5 w-6 rounded-full",
                i <= at ? "bg-ac-primary" : "bg-ac-surface-2",
              )}
            />
            <span className="sr-only">
              {REQUEST_STATUS_WORDS[s]}
              {i <= at ? " (reached)" : ""}
            </span>
          </li>
        ))}
      </ol>
      {next && (
        <span className="text-[11.5px] text-ac-muted">
          Next: {REQUEST_STATUS_WORDS[next]}
        </span>
      )}
    </div>
  );
}

export function WarrantyBar({
  asset,
  today,
}: {
  asset: Pick<MyAsset["asset"], "purchaseDate" | "warrantyEnd">;
  today: string;
}) {
  const w = warranty(asset, today);
  return (
    <div className="grid gap-1">
      <span className="text-[12px] text-ac-muted">{w.words}</span>
      {w.left !== null && (
        <span
          aria-hidden="true"
          className="h-1.5 w-full max-w-[160px] overflow-hidden rounded-full bg-ac-hover"
        >
          <span
            className={cn(
              "block h-full rounded-full",
              w.left < 0.15 ? "bg-ac-warning" : "bg-ac-primary",
            )}
            style={{ width: `${Math.round(w.left * 100)}%` }}
          />
        </span>
      )}
    </div>
  );
}

// The quick tiles (L1072), one per request kind.
const TILES: { kind: AssetRequestKind; icon: typeof Plus; title: string; sub: string }[] = [
  { kind: "new_item", icon: Plus, title: "Request accessory", sub: "A new item, like a headset or a hub" },
  { kind: "repair", icon: Wrench, title: "Repair a device", sub: "Something you hold is not working" },
  { kind: "replacement", icon: Laptop, title: "Replace a device", sub: "Swap one you hold for another" },
  { kind: "return", icon: Undo2, title: "Return a device", sub: "Hand a device back to IT" },
];

export function MyAssets({ api, today }: { api: ApiClient; today: string }) {
  const [devices, reloadDevices] = useLoad(() => myAssets(api), [api]);
  const [requests, reloadRequests] = useLoad(() => myRequests(api), [api]);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<{
    kind: AssetRequestKind;
    assetId?: string;
  } | null>(null);
  const [tab, setTab] = useState<"open" | "closed" | "all">("open");
  const [q, setQ] = useState("");

  // Outcomes are toasts (D-68).
  async function doAcknowledge(m: MyAsset) {
    setBusy(m.custodyId);
    const r = await acknowledge(api, m.custodyId);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok")
      toasts.success({ title: "Device acknowledged", description: `Thanks: you acknowledged ${m.asset.name} (${m.asset.tag}).` });
    else
      toasts.error({
        title: "Couldn't acknowledge the device",
        description: r.kind === "conflict" ? "You already acknowledged this device." : failMessage(r),
      });
    reloadDevices();
  }

  async function doCancel(q: AssetRequest) {
    setBusy(q.id);
    const r = await cancelRequest(api, q.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") toasts.success({ title: "Request cancelled", description: "Request cancelled." });
    else
      toasts.error({
        title: "Couldn't cancel the request",
        description: r.kind === "conflict" ? "IT has already picked this request up, so it can't be cancelled." : failMessage(r),
      });
    reloadRequests();
  }

  const held = devices.kind === "ok" ? devices.data.data : [];
  const allRequests = requests.kind === "ok" ? requests.data.data : [];
  const isOpen = (q: AssetRequest) =>
    !["closed", "rejected", "cancelled"].includes(q.status);
  const inTab = (t: "open" | "closed" | "all", r: AssetRequest) =>
    t === "all" ? true : t === "open" ? isOpen(r) : !isOpen(r);
  const needle = q.trim().toLowerCase();
  const shown = allRequests.filter(
    (r) =>
      inTab(tab, r) &&
      (!needle ||
        [KIND_WORDS[r.kind], r.details, r.asset?.tag ?? "", r.asset?.name ?? ""].some((x) =>
          x.toLowerCase().includes(needle),
        )),
  );
  const openRequests = allRequests.filter(isOpen);
  const ask = (kind: AssetRequestKind, assetId?: string) =>
    setAsking({ kind, ...(assetId ? { assetId } : held.length === 1 && kind !== "new_item" ? { assetId: held[0]!.asset.id } : {}) });
  // The header KPIs (L2618; UX-E-113), from the devices and requests already loaded.
  const loaded = devices.kind === "ok";
  const nextWarranty = held
    .filter((m) => m.asset.warrantyEnd && m.asset.warrantyEnd >= today)
    .sort((x, y) => (x.asset.warrantyEnd! < y.asset.warrantyEnd! ? -1 : 1))[0];
  const nextRefresh = held
    .filter((m) => m.asset.category === "laptop" && m.asset.refreshOn)
    .sort((x, y) => (x.asset.refreshOn! < y.asset.refreshOn! ? -1 : 1))[0];

  return (
    <div className="grid gap-6">
      {/* The header card (MyAssets.dc.html L1052-1065; UX-E-113): the two actions and four KPIs. */}
      <PageHeader
        title="My assets"
        description="Devices and accessories the company has handed to you, and what you have asked IT for."
        actions={
          <>
            <button type="button" className={buttonClass} onClick={() => ask("new_item")}>
              <Plus aria-hidden="true" className="size-[15px]" />
              Request accessory
            </button>
            <button type="button" className={primaryClass} onClick={() => ask("repair")}>
              <TriangleAlert aria-hidden="true" className="size-[15px]" />
              Report an issue
            </button>
          </>
        }
        stats={
          <KpiStrip label="Your assets at a glance">
            <HkKpi icon={Laptop} tone="primary" label="Assigned to you" value={loaded ? held.length : "—"} sub={held.some((m) => !m.acknowledgedAt) ? "Some wait for your acknowledgement" : "Devices you hold"} subTone={held.some((m) => !m.acknowledgedAt) ? "warning" : undefined} />
            <HkKpi icon={Clock} tone="warning" label="Open requests" value={requests.kind === "ok" ? openRequests.length : "—"} sub="With IT now" />
            <HkKpi icon={Shield} tone="success" label="Next warranty end" value={nextWarranty ? longDay(nextWarranty.asset.warrantyEnd!) : "None"} sub={nextWarranty ? nextWarranty.asset.tag : "No warranty running"} />
            <HkKpi icon={RefreshCw} tone="info" label="Laptop refresh" value={nextRefresh ? longDay(nextRefresh.asset.refreshOn!) : "Not set"} sub={nextRefresh ? nextRefresh.asset.tag : "IT sets the refresh date"} />
          </KpiStrip>
        }
      />
      {/* Two columns (.ma-grid L1066; UX-E-114): the devices and requests, and beside them the quick
          tiles and the latest open request. The design's loaner tile has no request kind (D-27). */}
      <div className="grid items-start gap-6 min-[1100px]:grid-cols-[minmax(0,1fr)_360px]">
      <div className="grid min-w-0 gap-6">
      <section aria-labelledby="held-h" className={cn(cardClass, "min-w-0")}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="grid gap-0.5">
            <h2 id="held-h" className="text-[15px] font-semibold text-ac-fg">
              Assigned to you
            </h2>
            <p className="text-[12px] text-ac-muted">
              Acknowledge each device once you have it. Report a problem from
              its row.
            </p>
          </div>
        </div>
        {devices.kind === "loading" ? (
          <LoadingRows rows={2} label="Loading your devices" />
        ) : devices.kind !== "ok" ? (
          <ErrorState
            message={
              devices.kind === "conflict" ? NO_RECORD : failMessage(devices)
            }
            onRetry={reloadDevices}
          />
        ) : held.length === 0 ? (
          <div className="border-t border-ac-border">
            <EmptyState title="No devices">
              When IT hands you a device, it appears here for you to
              acknowledge.
            </EmptyState>
          </div>
        ) : (
          <ul
            aria-label="Your devices"
            className="divide-y divide-ac-border border-t border-ac-border"
          >
            {held.map((m) => (
              <li
                key={m.custodyId}
                className="grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_180px_auto] md:items-center"
              >
                {/* The device row (.ma-row L830, L1068; UX-E-115). */}
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-linear-to-br from-ac-primary-soft to-ac-surface-2 text-ac-primary">
                    <CategoryIcon category={m.asset.category} />
                  </span>
                  <div className="grid min-w-0 gap-0.5">
                    <span className="font-semibold break-words text-ac-fg">
                      {m.asset.name}
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[12px] text-ac-muted">
                      <span className="rounded-[5px] border border-ac-border px-1.5 font-mono text-[11.5px] leading-[18px] text-ac-fg-2">
                        {m.asset.tag}
                      </span>
                      {CATEGORY_WORDS[m.asset.category]}
                      {m.asset.serialNumber && <> · Serial {m.asset.serialNumber}</>}
                    </span>
                    <span className="text-[12px] text-ac-muted">
                      Since {longDay(m.assignedOn)} · handed over{" "}
                      {CONDITION_WORDS[m.conditionOut].toLowerCase()}
                    </span>
                    {m.dueOn && (
                      <span
                        className={cn(
                          "text-[12px] font-medium",
                          m.dueOn < today ? "text-ac-error" : "text-ac-fg-2",
                        )}
                      >
                        Due back to IT on {longDay(m.dueOn)}
                      </span>
                    )}
                  </div>
                </div>
                <WarrantyBar asset={m.asset} today={today} />
                <div className="flex flex-wrap items-center gap-2 md:justify-end">
                  {m.acknowledgedAt ? (
                    <StatusPill status="approved" label="Acknowledged" />
                  ) : (
                    <button
                      type="button"
                      className={primaryClass}
                      disabled={busy === m.custodyId}
                      aria-label={`Acknowledge ${m.asset.name} (${m.asset.tag})`}
                      onClick={() => void doAcknowledge(m)}
                    >
                      <Busy busy={busy === m.custodyId} label="Saving…">
                        Acknowledge
                      </Busy>
                    </button>
                  )}
                  <IconTip tip="Report a problem">
                    <button
                      type="button"
                      className={cn(buttonClass, "w-8 px-0")}
                      aria-label={`Report a problem with ${m.asset.tag}`}
                      onClick={() => ask("repair", m.asset.id)}
                    >
                      <Wrench aria-hidden="true" className="size-[15px]" />
                    </button>
                  </IconTip>
                  <IconTip tip="Ask for a replacement">
                    <button
                      type="button"
                      className={cn(buttonClass, "w-8 px-0")}
                      aria-label={`Ask for a replacement of ${m.asset.tag}`}
                      onClick={() => ask("replacement", m.asset.id)}
                    >
                      <RefreshCw aria-hidden="true" className="size-[15px]" />
                    </button>
                  </IconTip>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        aria-labelledby="requests-h"
        className={cn(cardClass, "min-w-0")}
      >
        {/* The request history toolbar (L1079; UX-E-116): search and Open / Closed / All with counts. */}
        <div className="flex flex-wrap items-center gap-2 px-5 py-4">
          <h2 id="requests-h" className="mr-2 text-[15px] font-semibold text-ac-fg">
            My requests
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
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className={cn(inputClass, "h-8 w-[220px] max-w-full pl-8 text-[13px] max-[720px]:w-full")}
            />
          </span>
          <div
            role="group"
            aria-label="Show"
            className="ml-auto flex gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5 max-[720px]:ml-0"
          >
            {(["open", "closed", "all"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  "inline-flex h-[26px] items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                  tab === t && "bg-ac-card font-semibold text-ac-fg shadow-xs",
                )}
              >
                {t === "open" ? "Open" : t === "closed" ? "Closed" : "All"}{" "}
                <span className="text-[11px] text-ac-muted tabular-nums">
                  {allRequests.filter((r) => inTab(t, r)).length}
                </span>
              </button>
            ))}
          </div>
        </div>
        {requests.kind === "loading" ? (
          <LoadingRows rows={2} label="Loading your requests" />
        ) : requests.kind !== "ok" ? (
          <ErrorState
            message={
              requests.kind === "conflict" ? NO_RECORD : failMessage(requests)
            }
            onRetry={reloadRequests}
          />
        ) : shown.length === 0 ? (
          <div className="border-t border-ac-border">
            <EmptyState title="No requests">
              {needle
                ? "Nothing matches. Search for something else."
                : tab === "open"
                  ? "Nothing open. Ask IT for something when you need it."
                  : "Nothing here yet."}
            </EmptyState>
          </div>
        ) : (
          <ScrollRegion label="My requests, scrollable">
            <table
              aria-label="My requests"
              className="w-full min-w-[720px] border-t border-ac-border text-[13px]"
            >
              <thead>
                <tr className="border-b border-ac-border">
                  <th scope="col" className={thClass}>
                    Request
                  </th>
                  <th scope="col" className={thClass}>
                    Device
                  </th>
                  <th scope="col" className={thClass}>
                    Raised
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
                {shown.map((q) => (
                  <tr
                    key={q.id}
                    className="border-b border-ac-border align-top last:border-0"
                  >
                    <td className={cn(tdClass, "max-w-[320px]")}>
                      <span className="font-medium text-ac-fg">
                        {KIND_WORDS[q.kind]}
                      </span>
                      <span className="block text-[12px] break-words text-ac-fg-2">
                        {q.details}
                      </span>
                      <span className="block text-[12px] text-ac-muted">
                        {URGENCY_WORDS[q.urgency]} urgency
                      </span>
                    </td>
                    <td className={tdClass}>
                      {q.asset ? (
                        <span className="font-mono text-[12px]">
                          {q.asset.tag}
                        </span>
                      ) : (
                        <span className="text-ac-muted">—</span>
                      )}
                    </td>
                    <td className={cn(tdClass, "whitespace-nowrap")}>
                      {longDay(q.createdAt.slice(0, 10))}
                    </td>
                    <td className={tdClass}>
                      <div className="grid justify-items-start gap-1">
                        <RequestStatusPill status={q.status} />
                        <StageTrack status={q.status} />
                        {q.resolutionNote && (
                          <span className="text-[12px] break-words text-ac-muted">
                            IT: {q.resolutionNote}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className={cn(tdClass, "text-right")}>
                      {q.status === "submitted" && (
                        <button
                          type="button"
                          className={buttonClass}
                          disabled={busy === q.id}
                          aria-label={`Cancel ${KIND_WORDS[q.kind].toLowerCase()} request`}
                          onClick={() => void doCancel(q)}
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
      </section>

      </div>
      <aside aria-label="Help with your assets" className="grid min-w-0 gap-6">
        {/* "Need something?" (L1072): a tile per request kind. */}
        <section aria-labelledby="need-h" className={cn(cardClass, "min-w-0")}>
          <h2 id="need-h" className="px-5 pt-4 pb-2 text-[15px] font-semibold text-ac-fg">
            Need something?
          </h2>
          <ul className="grid gap-1 px-2 pb-2">
            {TILES.map(({ kind, icon: Icon, title, sub }) => (
              <li key={kind}>
                <button
                  type="button"
                  onClick={() => ask(kind)}
                  className="flex w-full items-center gap-3 rounded-[8px] px-3 py-2.5 text-left outline-none ac-hit hover:bg-ac-hover focus-visible:ring-[3px] focus-visible:ring-ac-ring/50"
                >
                  <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-ac-primary-soft text-ac-primary-soft-fg">
                    <Icon className="size-4" />
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <span className="text-[13px] font-semibold text-ac-fg">{title}</span>
                    <span className="text-[12px] text-ac-muted">{sub}</span>
                  </span>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ac-muted" />
                </button>
              </li>
            ))}
          </ul>
        </section>
        {/* "Open request" (L1073): the latest request still with IT. */}
        {openRequests[0] && (
          <section aria-labelledby="open-h" className={cn(cardClass, "grid min-w-0 gap-2 p-5")}>
            <h2 id="open-h" className="text-[15px] font-semibold text-ac-fg">
              Open request
            </h2>
            <p className="text-[13px] font-medium text-ac-fg">
              {KIND_WORDS[openRequests[0].kind]}
              {openRequests[0].asset && <span className="font-normal text-ac-muted"> · {openRequests[0].asset.tag}</span>}
            </p>
            <p className="text-[12px] break-words text-ac-fg-2">{openRequests[0].details}</p>
            <div className="flex flex-wrap items-center gap-3">
              <RequestStatusPill status={openRequests[0].status} />
              <StageTrack status={openRequests[0].status} />
            </div>
          </section>
        )}
      </aside>
      </div>
      {asking && (
        <AskDialog
          api={api}
          held={held}
          start={asking}
          onClose={() => setAsking(null)}
          onDone={(q) => {
            setAsking(null);
            setTab("open");
            toasts.success({
              title: "Request sent",
              description: `Sent to IT: ${KIND_WORDS[q.kind].toLowerCase()}${q.asset ? ` for ${q.asset.tag}` : ""}.`,
            });
            reloadRequests();
          }}
        />
      )}
    </div>
  );
}

function AskDialog({
  api,
  held,
  start,
  onClose,
  onDone,
}: {
  api: ApiClient;
  held: readonly MyAsset[];
  start: { kind: AssetRequestKind; assetId?: string };
  onClose: () => void;
  onDone: (q: AssetRequest) => void;
}) {
  const [kind, setKind] = useState<AssetRequestKind>(start.kind);
  const [assetId, setAssetId] = useState(start.assetId ?? "");
  const [details, setDetails] = useState("");
  const [urgency, setUrgency] = useState<Urgency>("normal");
  const [errors, setErrors] = useState<{ assetId?: string; details?: string }>(
    {},
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsDevice = kind !== "new_item";
  const detailsId = useId();

  async function submit() {
    const e: typeof errors = {};
    if (needsDevice && !assetId) e.assetId = "Choose the device.";
    if (!details.trim()) e.details = "Say what you need.";
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await askIT(api, {
      kind,
      assetId: needsDevice ? assetId : null,
      details: details.trim(),
      urgency,
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid" && r.fields.assetId)
      setErrors({ assetId: "Choose a device you hold." });
    else setProblem(r.kind === "conflict" ? NO_RECORD : failMessage(r));
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Ask IT"
      description="IT reviews it and moves it through its stages: approved, with the vendor if needed, ready for pickup, closed."
      submitLabel="Send to IT"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <SelectField
        label="What do you need?"
        value={kind}
        options={(["new_item", "repair", "replacement", "return"] as const).map(
          (k) => ({ value: k, label: KIND_WORDS[k] }),
        )}
        onChange={(e) => setKind(e.target.value as AssetRequestKind)}
      />
      {needsDevice &&
        (held.length === 0 ? (
          <p
            role="note"
            className="rounded-lg bg-ac-hover px-3 py-2 text-[13px] text-ac-fg"
          >
            You hold no devices. Ask for a new item instead.
          </p>
        ) : (
          <SelectField
            label="Device"
            value={assetId}
            required
            error={errors.assetId}
            options={[
              { value: "", label: "Choose a device" },
              ...held.map((m) => ({
                value: m.asset.id,
                label: `${m.asset.tag} · ${m.asset.name}`,
              })),
            ]}
            onChange={(e) => setAssetId(e.target.value)}
          />
        ))}
      {/* Details as a textarea (L2663; UX-E-118). */}
      <div className="grid gap-1.5">
        <Label htmlFor={detailsId} className="text-[13px] text-ac-fg">
          Details
        </Label>
        <textarea
          id={detailsId}
          rows={4}
          value={details}
          required
          maxLength={1000}
          aria-invalid={errors.details ? true : undefined}
          aria-describedby={`${detailsId}-h${errors.details ? ` ${detailsId}-e` : ""}`}
          onChange={(e) => setDetails(e.target.value)}
          className={cn(inputClass, "h-auto min-h-[92px] resize-y py-2 leading-normal")}
        />
        <p id={`${detailsId}-h`} className="text-[12px] text-ac-muted">
          What is wrong, or what you need it for.
        </p>
        {errors.details && (
          <p id={`${detailsId}-e`} className="text-[12px] text-ac-error">
            {errors.details}
          </p>
        )}
      </div>
      <SelectField
        label="Urgency"
        value={urgency}
        options={(["low", "normal", "high"] as const).map((u) => ({
          value: u,
          label: URGENCY_WORDS[u],
        }))}
        onChange={(e) => setUrgency(e.target.value as Urgency)}
      />
    </FormDialog>
  );
}
