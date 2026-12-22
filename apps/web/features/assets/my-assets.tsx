"use client";
// My assets (11-01; AST-002, AST-003): the devices I hold, each with its warranty and an
// Acknowledge button until I confirm I received it, and my requests to IT with their stage.
// Provisional rules (IMP-069): IT moves requests itself; no approval chain (X-27).
import { useState } from "react";
import type { ApiClient } from "@acube/api-client";
import {
  CircleAlert,
  Laptop,
  Monitor,
  Package,
  Plus,
  Smartphone,
  Tablet,
} from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  SelectField,
  StatusPill,
  TextField,
  buttonClass,
  cardClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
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

/** The design's stage tracker: Submitted → Approved → With vendor → Ready → Closed. */
export function StageTrack({ status }: { status: AssetRequest["status"] }) {
  if (status === "rejected" || status === "cancelled") return null;
  const at = TRACK.indexOf(status);
  return (
    <ol
      aria-label="Stages"
      className="flex flex-wrap items-center gap-1 text-[11px]"
    >
      {TRACK.map((s, i) => (
        <li
          key={s}
          className={cn(
            "flex items-center gap-1",
            i <= at ? "text-ac-fg" : "text-ac-muted",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-2 rounded-full",
              i <= at ? "bg-ac-primary" : "bg-ac-border",
            )}
          />
          {REQUEST_STATUS_WORDS[s]}
          {i <= at && <span className="sr-only"> (reached)</span>}
          {i < TRACK.length - 1 && (
            <span aria-hidden="true" className="mx-0.5 text-ac-muted">
              ›
            </span>
          )}
        </li>
      ))}
    </ol>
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

export function MyAssets({ api, today }: { api: ApiClient; today: string }) {
  const [devices, reloadDevices] = useLoad(() => myAssets(api), [api]);
  const [requests, reloadRequests] = useLoad(() => myRequests(api), [api]);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<{
    kind: AssetRequestKind;
    assetId?: string;
  } | null>(null);
  const [tab, setTab] = useState<"open" | "closed" | "all">("open");

  async function doAcknowledge(m: MyAsset) {
    setMessage(null);
    setProblem(null);
    setBusy(m.custodyId);
    const r = await acknowledge(api, m.custodyId);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok")
      setMessage(`Thanks: you acknowledged ${m.asset.name} (${m.asset.tag}).`);
    else
      setProblem(
        r.kind === "conflict"
          ? "You already acknowledged this device."
          : failMessage(r),
      );
    reloadDevices();
  }

  async function doCancel(q: AssetRequest) {
    setMessage(null);
    setProblem(null);
    setBusy(q.id);
    const r = await cancelRequest(api, q.id);
    setBusy(null);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") setMessage("Request cancelled.");
    else
      setProblem(
        r.kind === "conflict"
          ? "IT has already picked this request up, so it can't be cancelled."
          : failMessage(r),
      );
    reloadRequests();
  }

  const held = devices.kind === "ok" ? devices.data.data : [];
  const allRequests = requests.kind === "ok" ? requests.data.data : [];
  const isOpen = (q: AssetRequest) =>
    !["closed", "rejected", "cancelled"].includes(q.status);
  const shown = allRequests.filter((q) =>
    tab === "all" ? true : tab === "open" ? isOpen(q) : !isOpen(q),
  );

  return (
    <div className="grid gap-6">
      {message && (
        <p
          role="status"
          className="rounded-lg bg-ac-success-soft px-4 py-3 text-[13px] text-ac-fg"
        >
          {message}
        </p>
      )}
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
          <button
            type="button"
            className={primaryClass}
            onClick={() => setAsking({ kind: "new_item" })}
          >
            <Plus aria-hidden="true" className="size-4" />
            Ask IT for something
          </button>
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
                className="grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_200px_auto] md:items-center"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-ac-primary">
                    <CategoryIcon category={m.asset.category} />
                  </span>
                  <div className="grid min-w-0 gap-0.5">
                    <span className="font-semibold break-words text-ac-fg">
                      {m.asset.name}
                    </span>
                    <span className="text-[12px] text-ac-muted">
                      {CATEGORY_WORDS[m.asset.category]} ·{" "}
                      <span className="font-mono">{m.asset.tag}</span>
                      {m.asset.serialNumber && (
                        <> · Serial {m.asset.serialNumber}</>
                      )}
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
                  <button
                    type="button"
                    className={buttonClass}
                    aria-label={`Report a problem with ${m.asset.tag}`}
                    onClick={() =>
                      setAsking({ kind: "repair", assetId: m.asset.id })
                    }
                  >
                    Report a problem
                  </button>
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
        <div className="flex flex-wrap items-end justify-between gap-3 px-5 py-4">
          <h2 id="requests-h" className="text-[15px] font-semibold text-ac-fg">
            My requests
          </h2>
          <div
            role="group"
            aria-label="Show"
            className="flex gap-1 rounded-lg border border-ac-border p-0.5"
          >
            {(["open", "closed", "all"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                onClick={() => setTab(t)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[12px] font-medium capitalize",
                  tab === t
                    ? "bg-ac-primary-soft text-ac-fg"
                    : "text-ac-muted hover:text-ac-fg",
                )}
              >
                {t}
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
              {tab === "open"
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
                        {URGENCY_WORDS[q.urgency]} urgency · asked{" "}
                        {longDay(q.createdAt.slice(0, 10))}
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

      {asking && (
        <AskDialog
          api={api}
          held={held}
          start={asking}
          onClose={() => setAsking(null)}
          onDone={(q) => {
            setAsking(null);
            setProblem(null);
            setTab("open");
            setMessage(
              `Sent to IT: ${KIND_WORDS[q.kind].toLowerCase()}${q.asset ? ` for ${q.asset.tag}` : ""}.`,
            );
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
      <TextField
        label="Details"
        value={details}
        required
        maxLength={1000}
        error={errors.details}
        hint="What is wrong, or what you need it for."
        onChange={(e) => setDetails(e.target.value)}
      />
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
