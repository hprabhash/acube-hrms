"use client";
// Asset inventory (11-03, 11-02; AST-001, AST-003, AST-004): every device with its status and
// holder, search and filters, Add asset; one device's page with its details, handovers and
// returns, and Edit, Hand over and Record return for assets.manage holders. Provisional
// rules (IMP-069): custody only; loss or damage is recorded with a note, never a deduction (AST-005,
// BR-AST-001; owner decision 2026-12-16 item 16).
import Link from "next/link";
import { fullLoad } from "@/lib/full-load";
import { useEffect, useState } from "react";
import type { ApiClient } from "@acube/api-client";
import { ArrowLeft, ArrowRightLeft, CalendarClock, CircleAlert, Pencil, Plus, QrCode as QrCodeIcon, Search, Undo2, Upload, UserRoundPlus, Wrench, Save } from "lucide-react";
import {
  Busy,
  EmptyState,
  ErrorState,
  FormDialog,
  LoadingRows,
  PageHeader,
  SelectField,
  StatusPill,
  TabLinks,
  TextField,
  buttonClass,
  cardClass,
  inputClass,
  primaryClass,
} from "@/components/app/kit";
import { goToSignIn, useLoad } from "@/components/app/use-load";
import { FormDrawer, Segmented } from "@/components/app/form-drawer";
import { failMessage } from "@/lib/api-result";
import { cn } from "@/lib/utils";
import { toasts } from "@/components/app/toast";
import {
  Avatar,
  ScrollRegion,
  tdClass,
  thClass,
} from "@/features/employees/employees";
import { PersonPicker } from "@/features/employees/person-picker";
import { listBranches, type Branch } from "@/features/organization/org-client";
import { dueWords } from "./held-assets";
import { MaintenanceLog } from "./maintenance";
import { CategoryIcon, WarrantyBar } from "./my-assets";
import { AssetDirectory, type DirectoryStart } from "./asset-directory";
import {
  ASSET_STATUS_WORDS,
  CATEGORY_WORDS,
  CONDITION_WORDS,
  assetTone,
  assignAsset,
  createAsset,
  getAsset,
  listAssets,
  longDay,
  replaceAsset,
  returnAsset,
  rupees,
  transferAsset,
  type Asset,
  type AssetCategory,
  type AssetDetail,
  type AssetStatus,
  type AssetWrite,
  type HandoverCondition,
  type ReturnCondition,
} from "./assets-client";

export function AssetStatusPill({ status }: { status: AssetStatus }) {
  return (
    <StatusPill status={assetTone(status)} label={ASSET_STATUS_WORDS[status]} />
  );
}

// The company's branches for the Branch filter and field (Z-37a, D-27 (1)). Without
// organization.structure.view the list is empty and the field offers no branch.
function useBranches(api: ApiClient): Branch[] {
  const [state] = useLoad(() => listBranches(api), [api]);
  return state.kind === "ok" ? state.data : [];
}

const NO_BRANCH = "All branches";

const STATUS_FILTERS: { id: AssetStatus | ""; label: string }[] = [
  { id: "", label: "All" },
  { id: "assigned", label: "Assigned" },
  { id: "in_stock", label: "In stock" },
  { id: "in_repair", label: "In repair" },
  { id: "retired", label: "Retired" },
];

export function AssetInventory({
  api,
  canManage,
  today,
}: {
  api: ApiClient;
  canManage: boolean;
  today: string;
}) {
  const [status, setStatus] = useState<AssetStatus | "">("");
  const [category, setCategory] = useState<AssetCategory | "">("");
  const [branchId, setBranchId] = useState("");
  const branches = useBranches(api);
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);
  const query = {
    ...(status ? { status } : {}),
    ...(category ? { category } : {}),
    ...(branchId ? { branchId } : {}),
    ...(q ? { q } : {}),
  };
  const qkey = JSON.stringify(query);
  const [state, reload] = useLoad(() => listAssets(api, query), [api, qkey]);
  const [more, setMore] = useState<{
    key: string;
    data: Asset[];
    next: string | null;
    busy: boolean;
  } | null>(null);
  const [adding, setAdding] = useState(false);
  const extra = more?.key === qkey ? more : null;
  const rows =
    state.kind === "ok" ? [...state.data.data, ...(extra?.data ?? [])] : [];
  const next = extra
    ? extra.next
    : state.kind === "ok"
      ? state.data.nextCursor
      : null;

  async function showMore() {
    if (!next) return;
    setMore({ key: qkey, data: extra?.data ?? [], next, busy: true });
    const r = await listAssets(api, { ...query, cursor: next });
    if (r.kind === "signed_out") return goToSignIn();
    setMore(
      r.kind === "ok"
        ? {
            key: qkey,
            data: [...(extra?.data ?? []), ...r.data.data],
            next: r.data.nextCursor,
            busy: false,
          }
        : { key: qkey, data: extra?.data ?? [], next, busy: false },
    );
  }

  return (
    <div className="grid gap-6">
      {/* The header card (Assets.dc.html .ig-hcard L1027-1042; UX-E-100, 101, 103): the design's
          actions and the Devices / Software licences tabs. The KPI strip needs counts the list
          API does not give (it pages by cursor), so it waits for a summary read (recorded). */}
      <PageHeader
        title="Asset inventory"
        description="Company devices, who holds them and their warranty. Loss or damage is recorded with a note and handled by HR case by case; nothing is deducted from pay."
        actions={
          <>
            {/* Z-37c (D-27 (8)): the warranty and refresh due report. */}
            <Link href="/assets/due" className={buttonClass}>
              <CalendarClock aria-hidden="true" className="size-4" />
              Due dates
            </Link>
            {/* Z-37d (D-27 (9), (10)): labels for anyone with asset access; the import for IT. */}
            <Link href="/assets/labels" className={buttonClass}>
              <QrCodeIcon aria-hidden="true" className="size-4" />
              Labels
            </Link>
            {canManage && (
              <Link href="/assets/import" className={buttonClass}>
                <Upload aria-hidden="true" className="size-4" />
                Import CSV
              </Link>
            )}
            {canManage && (
              <button
                type="button"
                className={primaryClass}
                onClick={() => setAdding(true)}
              >
                <Plus aria-hidden="true" className="size-4" />
                Add asset
              </button>
            )}
          </>
        }
        tabs={<AssetTabs current="devices" />}
      />
    <section aria-label="Devices" className={cn(cardClass, "min-w-0")}>
      {/* One toolbar row (.tblbar L1045-1070; UX-E-104, 105): the inline search, the Type and
          Branch filters and the status segment. Sort, group and the card view are not built:
          the API sorts the list itself and pages by cursor (recorded). */}
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <span className="relative max-[720px]:w-full">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ac-muted"
          />
          <input
            type="search"
            aria-label="Search devices"
            value={typed}
            placeholder="Search tag, name, serial or holder"
            onChange={(e) => setTyped(e.target.value)}
            className={cn(inputClass, "h-8 w-[250px] max-w-full pl-8 text-[13px] max-[720px]:w-full")}
          />
        </span>
        <select
          aria-label="Type"
          value={category}
          onChange={(e) => setCategory(e.target.value as AssetCategory | "")}
          className={cn(inputClass, "h-8 w-auto text-[13px]")}
        >
          <option value="">All types</option>
          {Object.entries(CATEGORY_WORDS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {branches.length > 0 && (
          <select
            aria-label="Branch"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className={cn(inputClass, "h-8 w-auto text-[13px]")}
          >
            <option value="">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        <div
          role="group"
          aria-label="Status"
          className="ml-auto flex flex-wrap gap-0.5 rounded-[9px] border border-ac-border bg-ac-surface-2 p-0.5 max-[720px]:ml-0"
        >
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={status === f.id}
              onClick={() => setStatus(f.id)}
              className={cn(
                "inline-flex h-[26px] items-center rounded-[7px] px-2.5 text-[12px] text-ac-fg-2 outline-none hover:text-ac-fg focus-visible:ring-[3px] focus-visible:ring-ac-ring/50",
                status === f.id && "bg-ac-card font-semibold text-ac-fg shadow-xs",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {state.kind === "loading" ? (
        <LoadingRows rows={5} label="Loading devices" />
      ) : state.kind !== "ok" ? (
        <ErrorState message={failMessage(state)} onRetry={reload} />
      ) : rows.length === 0 ? (
        <div className="border-t border-ac-border">
          <EmptyState title="No devices">
            {q || status || category || branchId
              ? "Nothing matches. Clear a filter or search for something else."
              : "Add the first device to start the inventory."}
          </EmptyState>
        </div>
      ) : (
        <ScrollRegion label="Devices, scrollable">
          <table
            aria-label="Devices"
            className="w-full min-w-[860px] border-t border-ac-border text-[13px]"
          >
            <thead>
              <tr className="border-b border-ac-border">
                <th scope="col" className={thClass}>
                  Device
                </th>
                <th scope="col" className={thClass}>
                  Status
                </th>
                <th scope="col" className={thClass}>
                  Held by
                </th>
                <th scope="col" className={thClass}>
                  Branch
                </th>
                <th scope="col" className={thClass}>
                  Warranty
                </th>
                <th scope="col" className={cn(thClass, "text-right")}>
                  Value
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr
                  key={a.id}
                  className="border-b border-ac-border last:border-0"
                >
                  <td className={tdClass}>
                    <div className="flex items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-ac-primary-soft text-ac-primary">
                        <CategoryIcon
                          category={a.category}
                          className="size-4"
                        />
                      </span>
                      <div className="grid min-w-0">
                        <a
                          href={`/assets/${a.id}`}
                          className="font-medium break-words text-ac-link hover:underline"
                        >
                          {a.name}
                        </a>
                        <span className="text-[12px] text-ac-muted">
                          <span className="font-mono">{a.tag}</span>
                          {a.serialNumber && <> · {a.serialNumber}</>}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className={tdClass}>
                    <AssetStatusPill status={a.status} />
                  </td>
                  <td className={tdClass}>
                    {a.holder ? (
                      a.holder.displayName
                    ) : (
                      <span className="text-ac-muted">—</span>
                    )}
                  </td>
                  <td className={tdClass}>
                    {a.branch ? (
                      a.branch.name
                    ) : (
                      <span className="text-ac-muted">{NO_BRANCH}</span>
                    )}
                  </td>
                  <td className={tdClass}>
                    <WarrantyBar asset={a} today={today} />
                  </td>
                  <td className={cn(tdClass, "text-right whitespace-nowrap")}>
                    {rupees(a.purchaseValue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
      {/* The table footer (.tfoot L1333-1339; UX-E-107): the count shown. The API pages by cursor
          with no total, so "of M" and page buttons wait for a count; Show more loads the next page. */}
      {state.kind === "ok" && rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ac-border px-4 py-2.5">
          <p className="text-[12px] text-ac-muted">{`Showing ${rows.length}`}</p>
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
      {adding && (
        <AssetDialog
          api={api}
          onClose={() => setAdding(false)}
          onDone={(a) => {
            fullLoad(`/assets/${a.id}`);
          }}
        />
      )}
    </section>
    </div>
  );
}

/** The Assets tabs (.ac-tabs L1040-1042, data L2267; UX-E-101): Devices and Software licences.
 * The design's Vendors tab is not built (D-27). Counts wait for a count read (recorded). */
export function AssetTabs({ current }: { current: "devices" | "licences" }) {
  return (
    <TabLinks
      label="Asset sections"
      current={current}
      tabs={[
        { id: "devices", label: "Devices", href: "/assets", icon: "laptop" },
        { id: "licences", label: "Software licences", href: "/assets/licences", icon: "package" },
      ]}
    />
  );
}

function AssetDialog({
  api,
  asset,
  onClose,
  onDone,
}: {
  api: ApiClient;
  asset?: AssetDetail;
  onClose: () => void;
  onDone: (a: AssetDetail) => void;
}) {
  const branches = useBranches(api);
  const [f, setF] = useState({
    branchId: asset?.branch?.id ?? "",
    tag: asset?.tag ?? "",
    category: asset?.category ?? "laptop",
    name: asset?.name ?? "",
    serialNumber: asset?.serialNumber ?? "",
    purchaseDate: asset?.purchaseDate ?? "",
    purchaseValue: asset?.purchaseValue ?? "",
    vendor: asset?.vendor ?? "",
    warrantyEnd: asset?.warrantyEnd ?? "",
    refreshOn: asset?.refreshOn ?? "",
    notes: asset?.notes ?? "",
    status: asset && asset.status !== "assigned" ? asset.status : "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit() {
    const e: Record<string, string> = {};
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{1,19}$/.test(f.tag.trim()))
      e.tag = "Use letters, digits and hyphens, like LAP-0042.";
    if (!f.name.trim()) e.name = "Name the device.";
    if (
      f.purchaseValue.trim() &&
      !/^\d{1,10}(\.\d{1,2})?$/.test(f.purchaseValue.trim())
    )
      e.purchaseValue = "Rupees, like 98000 or 98000.50.";
    if (f.purchaseDate && f.warrantyEnd && f.warrantyEnd < f.purchaseDate)
      e.warrantyEnd = "The warranty ends on or after the purchase date.";
    if (f.purchaseDate && f.refreshOn && f.refreshOn < f.purchaseDate)
      e.refreshOn = "The refresh date is on or after the purchase date.";
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    const body: AssetWrite = {
      tag: f.tag.trim(),
      category: f.category as AssetCategory,
      name: f.name.trim(),
      serialNumber: f.serialNumber.trim() || null,
      purchaseDate: f.purchaseDate || null,
      purchaseValue: f.purchaseValue.trim() || null,
      vendor: f.vendor.trim() || null,
      warrantyEnd: f.warrantyEnd || null,
      refreshOn: f.refreshOn || null,
      notes: f.notes.trim() || null,
      branchId: f.branchId || null,
      ...(f.status
        ? { status: f.status as "in_stock" | "in_repair" | "retired" }
        : {}),
    };
    setBusy(true);
    const r = asset
      ? await replaceAsset(api, asset.id, body)
      : await createAsset(api, body);
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "conflict" && r.code === "tag_taken")
      return setErrors({ tag: "Another device already has this tag." });
    if (r.kind === "forbidden")
      return setErrors({
        branchId:
          "You manage assets in other branches only. Choose one of yours.",
      });
    if (r.kind === "invalid") {
      const next: Record<string, string> = {};
      for (const k of Object.keys(r.fields))
        next[k] =
          k === "warrantyEnd"
            ? "The warranty ends on or after the purchase date."
            : k === "refreshOn"
              ? "The refresh date is on or after the purchase date."
              : k === "branchId"
              ? "Choose one of the company's branches."
              : "Check this value.";
      setErrors(next);
      return;
    }
    setProblem(
      r.kind === "conflict"
        ? "Someone holds this device: record its return before changing its status."
        : failMessage(r),
    );
  }

  return (
    // The export's right drawer (Assets drawer spec L2294; UX-E-108): more than four fields, so a
    // drawer, with Type as chips and the required fields marked.
    <FormDrawer
      onClose={onClose}
      title={asset ? `Edit ${asset.tag}` : "Add asset"}
      description={
        asset
          ? "Change the device's details."
          : "A new device starts in stock. Hand it over from its page."
      }
      submitLabel={asset ? "Save" : "Add asset"}
      submitIcon={asset ? <Save aria-hidden="true" className="size-4" /> : <Plus aria-hidden="true" className="size-4" />}
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <Segmented
        label="Type"
        required
        value={f.category}
        options={Object.entries(CATEGORY_WORDS).map(([value, label]) => ({ value: value as AssetCategory, label }))}
        onChange={(v) => setF((x) => ({ ...x, category: v }))}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Tag"
          value={f.tag}
          required
          maxLength={20}
          error={errors.tag}
          hint="Stored in capitals"
          onChange={set("tag")}
        />
      </div>
      <TextField
        label="Name"
        value={f.name}
        required
        maxLength={120}
        error={errors.name}
        hint="Make and model"
        onChange={set("name")}
      />
      {(branches.length > 0 || f.branchId) && (
        <SelectField
          label="Branch"
          value={f.branchId}
          error={errors.branchId}
          hint="IT in that branch keeps it; without one, only IT for all branches does"
          options={[
            { value: "", label: "No branch" },
            ...branches.map((b) => ({ value: b.id, label: b.name })),
            ...(f.branchId && !branches.some((b) => b.id === f.branchId) && asset?.branch
              ? [{ value: asset.branch.id, label: asset.branch.name }]
              : []),
          ]}
          onChange={set("branchId")}
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Serial number"
          value={f.serialNumber}
          maxLength={60}
          onChange={set("serialNumber")}
        />
        <TextField
          label="Vendor"
          value={f.vendor}
          maxLength={120}
          onChange={set("vendor")}
        />
        <TextField
          label="Purchase date"
          type="date"
          value={f.purchaseDate}
          onChange={set("purchaseDate")}
        />
        <TextField
          label="Value in rupees"
          inputMode="decimal"
          value={f.purchaseValue}
          error={errors.purchaseValue}
          onChange={set("purchaseValue")}
        />
        <TextField
          label="Warranty ends"
          type="date"
          value={f.warrantyEnd}
          error={errors.warrantyEnd}
          onChange={set("warrantyEnd")}
        />
        <TextField
          label="Refresh due"
          type="date"
          hint="When the device is due to be replaced"
          value={f.refreshOn}
          error={errors.refreshOn}
          onChange={set("refreshOn")}
        />
        {asset && asset.status !== "assigned" && (
          <SelectField
            label="Status"
            value={f.status}
            options={(["in_stock", "in_repair", "retired"] as const).map(
              (s) => ({ value: s, label: ASSET_STATUS_WORDS[s] }),
            )}
            onChange={set("status")}
          />
        )}
      </div>
      <TextField
        label="Notes"
        value={f.notes}
        maxLength={1000}
        onChange={set("notes")}
      />
    </FormDrawer>
  );
}

// A bordered field of the detail grid (L1035-1046; UX-E-112).
const fieldCell = "-mt-px -ml-px grid gap-0.5 border-t border-l border-ac-border px-4 py-3";

/** The write body of a device as it stands, for a change of one field. */
function writeOf(d: AssetDetail): AssetWrite {
  return {
    tag: d.tag,
    category: d.category,
    name: d.name,
    serialNumber: d.serialNumber,
    purchaseDate: d.purchaseDate,
    purchaseValue: d.purchaseValue,
    vendor: d.vendor,
    warrantyEnd: d.warrantyEnd,
    refreshOn: d.refreshOn,
    notes: d.notes,
    branchId: d.branch?.id ?? null,
  };
}

/** One device with the asset directory beside it from 900px (Assets.dc.html L1015-1016; UX-E-109).
 * The design's "IT assets" header card is not drawn here: its four figures (tagged, assigned, in
 * stock, in repair) need fleet totals, and the list read pages by cursor without them. */
export function AssetPage({
  directory,
  ...device
}: {
  api: ApiClient;
  assetId: string;
  canManage: boolean;
  today: string;
  /** The directory's search and category, from the page's address. */
  directory?: DirectoryStart;
}) {
  return (
    <div className="grid items-start gap-5 min-[900px]:grid-cols-[minmax(260px,330px)_minmax(0,1fr)]">
      <AssetDirectory api={device.api} currentId={device.assetId} start={directory} />
      <AssetDevice {...device} />
    </div>
  );
}

function AssetDevice({
  api,
  assetId,
  canManage,
  today,
}: {
  api: ApiClient;
  assetId: string;
  canManage: boolean;
  today: string;
}) {
  const [state, reload] = useLoad(() => getAsset(api, assetId), [api, assetId]);
  const [dialog, setDialog] = useState<
    "edit" | "assign" | "return" | "transfer" | null
  >(null);
  const [repairing, setRepairing] = useState(false);
  if (state.kind === "loading")
    return <LoadingRows rows={4} label="Loading the device" />;
  if (state.kind !== "ok")
    return (
      <ErrorState
        message={
          state.kind === "not_found"
            ? "This device does not exist."
            : failMessage(state)
        }
        onRetry={reload}
      />
    );
  const a = state.data;
  const current = a.custody.find((c) => !c.returnedOn) ?? null;
  // Send for repair (UX-E-110): the device's own fields with the status in repair.
  async function sendForRepair(d: AssetDetail) {
    setRepairing(true);
    const r = await replaceAsset(api, d.id, { ...writeOf(d), status: "in_repair" });
    setRepairing(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") {
      toasts.success({ title: "Sent for repair", description: `${d.tag} is now in repair.` });
      reload();
    } else
      toasts.error({
        title: "Couldn't send the device for repair",
        description: r.kind === "conflict" ? "Someone holds this device: record its return first." : failMessage(r),
      });
  }
  // Outcomes are toasts (D-68).
  const done = (title: string, text: string) => {
    setDialog(null);
    toasts.success({ title, description: text });
    reload();
  };
  return (
    <div className="grid gap-6">
      <Link
        href="/assets"
        className="flex w-fit items-center gap-1 text-[13px] text-ac-link hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        All devices
      </Link>
      <section
        aria-labelledby="device-h"
        className={cn(cardClass, "grid gap-4 p-5")}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-ac-primary-soft text-ac-primary">
              <CategoryIcon category={a.category} />
            </span>
            {/* The detail head (L1035-1046; UX-E-112): the bordered mono tag chip, a 22px pill and a
                20/28 heading. */}
            <div className="grid min-w-0 gap-1.5">
              <p className="flex flex-wrap items-center gap-2 text-[12px] text-ac-muted">
                <span className="rounded-[5px] border border-ac-border px-1.5 font-mono text-[11.5px] leading-5 text-ac-fg-2">
                  {a.tag}
                </span>
                {CATEGORY_WORDS[a.category]}
                <AssetStatusPill status={a.status} />
              </p>
              <h2
                id="device-h"
                className="text-[20px] leading-7 font-semibold tracking-[-.01em] break-words text-ac-fg"
              >
                {a.name}
              </h2>
            </div>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonClass}
                onClick={() => setDialog("edit")}
              >
                <Pencil aria-hidden="true" className="size-4" />
                Edit
              </button>
              {/* Send for repair (L1055-1060; UX-E-110, IMP-323): an in-stock device only; a held
                  device is returned first (the API refuses otherwise). */}
              {a.status === "in_stock" && (
                <button
                  type="button"
                  className={buttonClass}
                  disabled={repairing}
                  onClick={() => void sendForRepair(a)}
                >
                  <Busy busy={repairing} label="Sending…" icon={Wrench}>
                    Send for repair
                  </Busy>
                </button>
              )}
              {a.status === "in_stock" && (
                <button
                  type="button"
                  className={primaryClass}
                  onClick={() => setDialog("assign")}
                >
                  <UserRoundPlus aria-hidden="true" className="size-4" />
                  Hand over
                </button>
              )}
              {a.status === "assigned" && (
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() => setDialog("transfer")}
                >
                  <ArrowRightLeft aria-hidden="true" className="size-4" />
                  Transfer
                </button>
              )}
              {a.status === "assigned" && (
                <button
                  type="button"
                  className={primaryClass}
                  onClick={() => setDialog("return")}
                >
                  <Undo2 aria-hidden="true" className="size-4" />
                  Record return
                </button>
              )}
            </div>
          )}
        </div>
        <dl className="grid overflow-hidden rounded-[10px] border border-ac-border text-[13px] sm:grid-cols-2 lg:grid-cols-3">
          {[
            [
              "Held by",
              a.holder
                ? `${a.holder.displayName} · ${a.holder.employeeCode}`
                : "Nobody",
            ],
            ["Branch", a.branch ? a.branch.name : NO_BRANCH],
            ["Serial number", a.serialNumber ?? "—"],
            ["Vendor", a.vendor ?? "—"],
            ["Purchased", a.purchaseDate ? longDay(a.purchaseDate) : "—"],
            ["Value", rupees(a.purchaseValue)],
            ["Refresh due", a.refreshOn ? longDay(a.refreshOn) : "—"],
          ].map(([k, v]) => (
            <div key={k} className={fieldCell}>
              <dt className="text-[12px] text-ac-muted">{k}</dt>
              <dd className="break-words text-ac-fg">{v}</dd>
            </div>
          ))}
          <div className={fieldCell}>
            <dt className="text-[12px] text-ac-muted">Warranty</dt>
            <dd>
              <WarrantyBar asset={a} today={today} />
            </dd>
          </div>
          {a.notes && (
            <div className={cn(fieldCell, "sm:col-span-2 lg:col-span-3")}>
              <dt className="text-[12px] text-ac-muted">Notes</dt>
              <dd className="break-words text-ac-fg">{a.notes}</dd>
            </div>
          )}
        </dl>
      </section>

      {/* Current custody (L1071; UX-E-111): who holds the device now. */}
      {current && (
        <section aria-labelledby="current-h" className={cn(cardClass, "grid gap-3 p-5")}>
          <h2 id="current-h" className="text-[15px] font-semibold text-ac-fg">
            Current custody
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <Avatar name={current.employee.displayName} />
            <div className="grid min-w-0">
              <span className="font-medium text-ac-fg">{current.employee.displayName}</span>
              <span className="text-[12px] text-ac-muted">
                {current.employee.employeeCode} · Since {longDay(current.assignedOn)} · handed over{" "}
                {CONDITION_WORDS[current.conditionOut].toLowerCase()}
              </span>
            </div>
            <span className="ml-auto">
              {current.acknowledgedAt ? (
                <StatusPill status="approved" label="Acknowledged" />
              ) : (
                <StatusPill status="pending" label="Not yet acknowledged" />
              )}
            </span>
          </div>
          {dueWords(current.dueOn, today) && (
            <p
              className={cn(
                "text-[12px]",
                dueWords(current.dueOn, today)?.overdue ? "font-medium text-ac-error" : "text-ac-muted",
              )}
            >
              {dueWords(current.dueOn, today)?.text}
            </p>
          )}
        </section>
      )}

      {/* Assignment and recovery history (L1088; UX-E-111): a timeline built from custody[]. */}
      <section aria-labelledby="custody-h" className={cn(cardClass, "min-w-0")}>
        <h2
          id="custody-h"
          className="px-5 py-4 text-[15px] font-semibold text-ac-fg"
        >
          Assignment and recovery history
        </h2>
        {a.custody.length === 0 ? (
          <div className="border-t border-ac-border">
            <EmptyState title="Never handed over">
              When IT hands this device to someone, the handover and its return
              are kept here.
            </EmptyState>
          </div>
        ) : (
          <ol aria-label="Handovers" className="grid gap-0 border-t border-ac-border px-5 py-4">
            {a.custody.map((c, i) => (
              <li key={c.id} className="relative grid grid-cols-[30px_minmax(0,1fr)] gap-3 pb-5 last:pb-0">
                {i < a.custody.length - 1 && (
                  <span aria-hidden="true" className="absolute top-[34px] bottom-1 left-[14px] w-px bg-ac-border" />
                )}
                <Avatar name={c.employee.displayName} />
                <div className="grid min-w-0 gap-0.5 text-[13px]">
                  <span className="font-medium text-ac-fg">
                    {c.employee.displayName}
                    <span className="font-normal text-ac-muted"> · {c.employee.employeeCode}</span>
                  </span>
                  <span className="text-ac-fg-2">
                    Handed over {longDay(c.assignedOn)} · {CONDITION_WORDS[c.conditionOut]}
                    {" · "}
                    {c.acknowledgedAt ? `Acknowledged ${longDay(c.acknowledgedAt.slice(0, 10))}` : "Not yet acknowledged"}
                  </span>
                  {!c.returnedOn && dueWords(c.dueOn, today) && (
                    <span
                      className={cn(
                        "text-[12px]",
                        dueWords(c.dueOn, today)?.overdue ? "font-medium text-ac-error" : "text-ac-muted",
                      )}
                    >
                      {dueWords(c.dueOn, today)?.text}
                    </span>
                  )}
                  {c.returnedOn ? (
                    <span className="text-ac-fg-2">
                      Returned {longDay(c.returnedOn)}
                      {c.conditionIn ? ` · ${CONDITION_WORDS[c.conditionIn]}` : ""}
                      {c.returnNote && (
                        <span className="block text-[12px] break-words text-ac-muted">{c.returnNote}</span>
                      )}
                    </span>
                  ) : (
                    <span className="text-[12px] text-ac-muted">Still held</span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <MaintenanceLog
        api={api}
        asset={a}
        canManage={canManage}
        today={today}
        onLogged={(text) => done("Maintenance logged", text)}
      />

      {dialog === "edit" && (
        <AssetDialog
          api={api}
          asset={a}
          onClose={() => setDialog(null)}
          onDone={() => done("Device saved", `Saved ${a.tag}.`)}
        />
      )}
      {dialog === "assign" && (
        <AssignDialog
          api={api}
          asset={a}
          today={today}
          onClose={() => setDialog(null)}
          onDone={(d) =>
            done(
              "Device assigned",
              `Handed ${a.tag} to ${d.holder?.displayName ?? "them"}. They acknowledge it in My assets.`,
            )
          }
        />
      )}
      {dialog === "transfer" && (
        <TransferDialog
          api={api}
          asset={a}
          today={today}
          onClose={() => setDialog(null)}
          onDone={(d, from) =>
            done(
              "Device transferred",
              `Transferred ${a.tag} to ${d.holder?.displayName ?? "them"}. ${from} was told, and ${d.holder?.displayName ?? "the new holder"} acknowledges it in My assets.`,
            )
          }
        />
      )}
      {dialog === "return" && (
        <ReturnDialog
          api={api}
          asset={a}
          today={today}
          onClose={() => setDialog(null)}
          onDone={() => done("Return recorded", `Recorded the return of ${a.tag}.`)}
        />
      )}
    </div>
  );
}

function AssignDialog({
  api,
  asset,
  today,
  onClose,
  onDone,
}: {
  api: ApiClient;
  asset: AssetDetail;
  today: string;
  onClose: () => void;
  onDone: (d: AssetDetail) => void;
}) {
  const [employeeId, setEmployeeId] = useState("");
  const [assignedOn, setAssignedOn] = useState(today);
  const [condition, setCondition] = useState<HandoverCondition>("good");
  const [dueOn, setDueOn] = useState("");
  const [errors, setErrors] = useState<{
    employeeId?: string;
    assignedOn?: string;
    dueOn?: string;
  }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    if (!employeeId) e.employeeId = "Choose who gets it.";
    if (!assignedOn || assignedOn > today)
      e.assignedOn = "The handover date is today or earlier.";
    if (dueOn && assignedOn && dueOn < assignedOn) e.dueOn = DUE_AFTER;
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await assignAsset(api, asset.id, {
      employeeId,
      assignedOn,
      condition,
      ...(dueOn ? { dueOn } : {}),
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data);
    if (r.kind === "invalid") {
      if (r.fields.employeeId)
        return setErrors({
          employeeId:
            r.fields.employeeId === "self"
              ? "Ask another IT administrator to hand a device to you."
              : "Choose a current employee.",
        });
      if (r.fields.dueOn) return setErrors({ dueOn: DUE_AFTER });
      if (r.fields.assignedOn)
        return setErrors({
          assignedOn:
            r.fields.assignedOn === "before_joining"
              ? "The handover date is on or after their joining date."
              : "The handover date is today or earlier.",
        });
    }
    setProblem(
      r.kind === "conflict"
        ? "This device is no longer in stock."
        : failMessage(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Hand over ${asset.tag}`}
      description="The person then acknowledges it in My assets."
      submitLabel="Hand over"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <PersonPicker
        api={api}
        label="Person"
        findLabel="Find a person"
        value={employeeId}
        required
        error={errors.employeeId}
        status="active"
        emptyLabel="Choose"
        onChange={setEmployeeId}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Handover date"
          type="date"
          value={assignedOn}
          max={today}
          required
          error={errors.assignedOn}
          onChange={(e) => setAssignedOn(e.target.value)}
        />
        <SelectField
          label="Condition"
          value={condition}
          options={(["new", "good", "fair", "damaged"] as const).map((c) => ({
            value: c,
            label: CONDITION_WORDS[c],
          }))}
          onChange={(e) => setCondition(e.target.value as HandoverCondition)}
        />
      </div>
      <TextField
        label="Due back (optional)"
        type="date"
        value={dueOn}
        min={assignedOn || undefined}
        error={errors.dueOn}
        hint="For a loan: the holder is told on the day"
        onChange={(e) => setDueOn(e.target.value)}
      />
    </FormDialog>
  );
}

const DUE_AFTER = "The device is due back on or after the handover date.";

// A one-step transfer (Z-37a, D-27 (2)): the present handover closes on the day in the condition
// given, and the device goes straight to the new holder, who acknowledges it as usual.
function TransferDialog({
  api,
  asset,
  today,
  onClose,
  onDone,
}: {
  api: ApiClient;
  asset: AssetDetail;
  today: string;
  onClose: () => void;
  onDone: (d: AssetDetail, from: string) => void;
}) {
  const open = asset.custody.find((c) => !c.returnedOn);
  const [employeeId, setEmployeeId] = useState("");
  const [transferredOn, setTransferredOn] = useState(today);
  const [condition, setCondition] = useState<HandoverCondition>("good");
  const [note, setNote] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [errors, setErrors] = useState<{
    employeeId?: string;
    transferredOn?: string;
    dueOn?: string;
  }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const RANGE = "The transfer date is from the present handover to today.";

  async function submit() {
    const e: typeof errors = {};
    if (!employeeId) e.employeeId = "Choose who gets it.";
    else if (open && employeeId === open.employee.id)
      e.employeeId = "They already hold this device.";
    if (
      !transferredOn ||
      transferredOn > today ||
      (open && transferredOn < open.assignedOn)
    )
      e.transferredOn = RANGE;
    if (dueOn && transferredOn && dueOn < transferredOn) e.dueOn = DUE_AFTER;
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await transferAsset(api, asset.id, {
      employeeId,
      transferredOn,
      condition,
      note: note.trim() || null,
      ...(dueOn ? { dueOn } : {}),
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone(r.data, open?.employee.displayName ?? "The previous holder");
    if (r.kind === "invalid") {
      const f = r.fields;
      if (f.employeeId)
        return setErrors({
          employeeId:
            f.employeeId === "same_holder"
              ? "They already hold this device."
              : f.employeeId === "self"
                ? "Ask another IT administrator to hand a device to you."
                : "Choose a current employee.",
        });
      if (f.dueOn) return setErrors({ dueOn: DUE_AFTER });
      if (f.transferredOn)
        return setErrors({
          transferredOn:
            f.transferredOn === "before_joining"
              ? "The transfer date is on or after their joining date."
              : RANGE,
        });
    }
    setProblem(
      r.kind === "conflict" ? "Nobody holds this device now." : failMessage(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Transfer ${asset.tag}`}
      description={
        open
          ? `Held by ${open.employee.displayName} since ${longDay(open.assignedOn)}. Both are told; the new holder acknowledges it in My assets.`
          : undefined
      }
      submitLabel="Transfer"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <PersonPicker
        api={api}
        label="New holder"
        findLabel="Find a person"
        value={employeeId}
        required
        error={errors.employeeId}
        status="active"
        emptyLabel="Choose"
        onChange={setEmployeeId}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Transfer date"
          type="date"
          value={transferredOn}
          max={today}
          required
          error={errors.transferredOn}
          onChange={(e) => setTransferredOn(e.target.value)}
        />
        <SelectField
          label="Condition"
          value={condition}
          options={(["new", "good", "fair", "damaged"] as const).map((c) => ({
            value: c,
            label: CONDITION_WORDS[c],
          }))}
          onChange={(e) => setCondition(e.target.value as HandoverCondition)}
        />
      </div>
      <TextField
        label="Note (optional)"
        value={note}
        maxLength={1000}
        onChange={(e) => setNote(e.target.value)}
      />
      <TextField
        label="Due back (optional)"
        type="date"
        value={dueOn}
        min={transferredOn || undefined}
        error={errors.dueOn}
        onChange={(e) => setDueOn(e.target.value)}
      />
    </FormDialog>
  );
}

function ReturnDialog({
  api,
  asset,
  today,
  onClose,
  onDone,
}: {
  api: ApiClient;
  asset: AssetDetail;
  today: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const open = asset.custody.find((c) => !c.returnedOn);
  const [returnedOn, setReturnedOn] = useState(today);
  const [condition, setCondition] = useState<ReturnCondition>("good");
  const [nextStatus, setNextStatus] = useState<
    "in_stock" | "in_repair" | "retired"
  >("in_stock");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{
    returnedOn?: string;
    nextStatus?: string;
    note?: string;
  }>({});
  const needsNote = condition === "lost" || condition === "damaged";
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const e: typeof errors = {};
    if (
      !returnedOn ||
      returnedOn > today ||
      (open && returnedOn < open.assignedOn)
    )
      e.returnedOn = "The return date is from the handover date to today.";
    if (condition === "lost" && nextStatus !== "retired")
      e.nextStatus = "A lost device is retired.";
    if (needsNote && !note.trim()) e.note = NOTE_NEEDED;
    setErrors(e);
    setProblem(null);
    if (Object.keys(e).length) return;
    setBusy(true);
    const r = await returnAsset(api, asset.id, {
      returnedOn,
      condition,
      nextStatus,
      note: note.trim() || null,
    });
    setBusy(false);
    if (r.kind === "signed_out") return goToSignIn();
    if (r.kind === "ok") return onDone();
    if (r.kind === "invalid")
      return setErrors(
        r.fields.nextStatus
          ? { nextStatus: "A lost device is retired." }
          : r.fields.note
            ? { note: NOTE_NEEDED }
            : {
              returnedOn: "The return date is from the handover date to today.",
            },
      );
    setProblem(
      r.kind === "conflict" ? "Nobody holds this device now." : failMessage(r),
    );
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Record the return of ${asset.tag}`}
      description={
        open
          ? `Held by ${open.employee.displayName} since ${longDay(open.assignedOn)}. Loss or damage is recorded with a note and handled by HR case by case. Nothing is deducted from pay.`
          : undefined
      }
      submitLabel="Record return"
      busy={busy}
      problem={problem}
      onSubmit={() => void submit()}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label="Return date"
          type="date"
          value={returnedOn}
          max={today}
          required
          error={errors.returnedOn}
          onChange={(e) => setReturnedOn(e.target.value)}
        />
        <SelectField
          label="Condition"
          value={condition}
          options={(["good", "fair", "damaged", "lost"] as const).map((c) => ({
            value: c,
            label: CONDITION_WORDS[c],
          }))}
          onChange={(e) => {
            const c = e.target.value as ReturnCondition;
            setCondition(c);
            if (c === "lost") setNextStatus("retired");
          }}
        />
      </div>
      <SelectField
        label="Then the device is"
        value={nextStatus}
        error={errors.nextStatus}
        options={(["in_stock", "in_repair", "retired"] as const).map((s) => ({
          value: s,
          label: ASSET_STATUS_WORDS[s],
        }))}
        onChange={(e) => setNextStatus(e.target.value as typeof nextStatus)}
      />
      <TextField
        label={needsNote ? "Note: what happened" : "Note (optional)"}
        value={note}
        maxLength={1000}
        required={needsNote}
        error={errors.note}
        onChange={(e) => setNote(e.target.value)}
      />
    </FormDialog>
  );
}

const NOTE_NEEDED = "Say what happened: loss or damage is recorded with a note.";

/** A small alert for pages that refuse (kept here so asset pages share wording). */
export function AssetsProblem({ text }: { text: string }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-ac-error/40 bg-ac-error-soft px-4 py-3 text-[13px] text-ac-fg"
    >
      <CircleAlert
        aria-hidden="true"
        className="mt-0.5 size-4 shrink-0 text-ac-error"
      />
      {text}
    </p>
  );
}
