// Browser calls for assets (S13; AST). Every answer goes through the shared result mapping
// (lib/api-result.ts). Provisional rules (IMP-069): IT keeps the inventory and hands devices
// over; the holder acknowledges; IT moves requests through stages with no approval chain.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";
import type { Page } from "@/features/leave/leave-client";

export type Asset = Schemas["Asset"];
export type AssetDetail = Schemas["AssetDetail"];
export type AssetWrite = Schemas["AssetWrite"];
export type AssetStatus = Schemas["AssetStatus"];
export type AssetCategory = Schemas["AssetCategory"];
export type AssetCustody = Schemas["AssetCustody"];
export type MyAsset = Schemas["MyAsset"];
export type AssetRequest = Schemas["AssetRequest"];
export type AssetRequestKind = Schemas["AssetRequestKind"];
export type AssetRequestStatus = Schemas["AssetRequestStatus"];
export type Urgency = Schemas["Urgency"];
export type HandoverCondition = Schemas["HandoverCondition"];
export type ReturnCondition = Schemas["ReturnCondition"];
export type HeldAsset = Schemas["HeldAsset"];
export type Licence = Schemas["Licence"];
export type LicenceDetail = Schemas["LicenceDetail"];
export type LicenceWrite = Schemas["LicenceWrite"];
export type MyLicence = Schemas["MyLicence"];
export type AssetMaintenance = Schemas["AssetMaintenance"];
export type AssetMaintenanceKind = Schemas["AssetMaintenanceKind"];

const page = <T>(
  r: Result<{
    readonly data: readonly T[];
    readonly page: { readonly nextCursor?: string | null };
  }>,
): Result<Page<T>> =>
  r.kind === "ok"
    ? {
        kind: "ok",
        data: {
          data: Array.from(r.data.data),
          nextCursor: r.data.page.nextCursor ?? null,
        },
      }
    : r;

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });

// ---- The caller's devices and requests ----
export const myAssets = (api: ApiClient) =>
  call<{ data: readonly MyAsset[] }>(() => api.GET("/me/assets"));
export const acknowledge = (api: ApiClient, custodyId: string) =>
  call<MyAsset>(() =>
    api.POST("/me/asset-custody/{custodyId}/acknowledge", {
      params: { path: { custodyId } },
    }),
  );
export const myRequests = async (api: ApiClient, cursor?: string) =>
  page<AssetRequest>(
    await call(() =>
      api.GET("/me/asset-requests", {
        params: { query: { limit: 25, ...(cursor ? { cursor } : {}) } },
      }),
    ),
  );
export const askIT = (api: ApiClient, body: Schemas["AssetRequestWrite"]) =>
  call<AssetRequest>(() =>
    api.POST("/me/asset-requests", { params: { header: key() }, body }),
  );
export const cancelRequest = (api: ApiClient, requestId: string) =>
  call<AssetRequest>(() =>
    api.POST("/me/asset-requests/{requestId}/cancel", {
      params: { path: { requestId } },
    }),
  );

// ---- IT ----
export type AssetQuery = {
  status?: AssetStatus;
  category?: AssetCategory;
  branchId?: string;
  q?: string;
  cursor?: string;
};
export const listAssets = async (
  api: ApiClient,
  q: AssetQuery = {},
  limit = 25, // the label sheet (Z-37d) asks for 100, the most a page holds
) =>
  page<Asset>(
    await call(() =>
      api.GET("/assets", { params: { query: { limit, ...q } } }),
    ),
  );
export const getAsset = (api: ApiClient, assetId: string) =>
  call<AssetDetail>(() =>
    api.GET("/assets/{assetId}", { params: { path: { assetId } } }),
  );
export const createAsset = (api: ApiClient, body: AssetWrite) =>
  call<AssetDetail>(() =>
    api.POST("/assets", { params: { header: key() }, body }),
  );
export const replaceAsset = (
  api: ApiClient,
  assetId: string,
  body: AssetWrite,
) =>
  call<AssetDetail>(() =>
    api.PUT("/assets/{assetId}", { params: { path: { assetId } }, body }),
  );
export const assignAsset = (
  api: ApiClient,
  assetId: string,
  body: Schemas["AssetAssign"],
) =>
  call<AssetDetail>(() =>
    api.POST("/assets/{assetId}/assign", {
      params: { path: { assetId } },
      body,
    }),
  );
export const returnAsset = (
  api: ApiClient,
  assetId: string,
  body: Schemas["AssetReturn"],
) =>
  call<AssetDetail>(() =>
    api.POST("/assets/{assetId}/return", {
      params: { path: { assetId } },
      body,
    }),
  );
export const transferAsset = (
  api: ApiClient,
  assetId: string,
  body: Schemas["AssetTransfer"],
) =>
  call<AssetDetail>(() =>
    api.POST("/assets/{assetId}/transfer", {
      params: { path: { assetId } },
      body,
    }),
  );
// The asset import (Z-37d, D-27 (9), D-37): checked row by row; saved whole or not at all.
export const importAssets = (api: ApiClient, csv: string, save: boolean) =>
  call<Schemas["AssetImportResult"]>(() =>
    api.POST("/asset-imports", { body: { csv, save } }),
  );
// The maintenance log and the due report (Z-37c, D-27 (7), (8)).
export const recordMaintenance = (
  api: ApiClient,
  assetId: string,
  body: Schemas["AssetMaintenanceWrite"],
) =>
  call<AssetDetail>(() =>
    api.POST("/assets/{assetId}/maintenance", {
      params: { path: { assetId } },
      body,
    }),
  );
export const assetDueDates = (api: ApiClient, withinDays: number) =>
  call<Schemas["AssetDueList"]>(() =>
    api.GET("/asset-due-dates", { params: { query: { withinDays } } }),
  );
// Software licences (Z-37b, D-27 (6)): seats given to people and an expiry warning.
export const listLicences = (api: ApiClient) =>
  call<Schemas["LicenceList"]>(() => api.GET("/licences"));
export const getLicence = (api: ApiClient, licenceId: string) =>
  call<LicenceDetail>(() =>
    api.GET("/licences/{licenceId}", { params: { path: { licenceId } } }),
  );
export const createLicence = (api: ApiClient, body: LicenceWrite) =>
  call<LicenceDetail>(() =>
    api.POST("/licences", { params: { header: key() }, body }),
  );
export const replaceLicence = (
  api: ApiClient,
  licenceId: string,
  body: LicenceWrite,
) =>
  call<LicenceDetail>(() =>
    api.PUT("/licences/{licenceId}", { params: { path: { licenceId } }, body }),
  );
export const giveSeat = (
  api: ApiClient,
  licenceId: string,
  body: Schemas["LicenceSeatAssign"],
) =>
  call<LicenceDetail>(() =>
    api.POST("/licences/{licenceId}/seats", {
      params: { path: { licenceId } },
      body,
    }),
  );
export const releaseSeat = (
  api: ApiClient,
  licenceId: string,
  seatId: string,
  body: Schemas["LicenceSeatRelease"],
) =>
  call<LicenceDetail>(() =>
    api.POST("/licences/{licenceId}/seats/{seatId}/release", {
      params: { path: { licenceId, seatId } },
      body,
    }),
  );
export const myLicences = (api: ApiClient) =>
  call<{ data: readonly MyLicence[] }>(() => api.GET("/me/licences"));
// Held devices (Z-37a, D-27 (5)): a manager's team, and one employee's for their profile.
export const teamAssets = (api: ApiClient) =>
  call<{ data: readonly HeldAsset[] }>(() => api.GET("/team/assets"));
export const employeeAssets = (api: ApiClient, employeeId: string) =>
  call<{ data: readonly HeldAsset[] }>(() =>
    api.GET("/employees/{employeeId}/assets", {
      params: { path: { employeeId } },
    }),
  );
export const listRequests = async (
  api: ApiClient,
  q: { status?: AssetRequestStatus; cursor?: string } = {},
) =>
  page<AssetRequest>(
    await call(() =>
      api.GET("/asset-requests", { params: { query: { limit: 25, ...q } } }),
    ),
  );
export const advanceRequest = (
  api: ApiClient,
  requestId: string,
  body: Schemas["AssetRequestAdvance"],
) =>
  call<AssetRequest>(() =>
    api.POST("/asset-requests/{requestId}/advance", {
      params: { path: { requestId } },
      body,
    }),
  );

// ---- Words ----
export const CATEGORY_WORDS: Record<AssetCategory, string> = {
  laptop: "Laptop",
  desktop: "Desktop",
  monitor: "Monitor",
  phone: "Phone",
  tablet: "Tablet",
  accessory: "Accessory",
  other: "Other",
};
export const ASSET_STATUS_WORDS: Record<AssetStatus, string> = {
  in_stock: "In stock",
  assigned: "Assigned",
  in_repair: "In repair",
  retired: "Retired",
};
export const KIND_WORDS: Record<AssetRequestKind, string> = {
  new_item: "New item",
  repair: "Repair",
  replacement: "Replacement",
  return: "Return",
};
export const REQUEST_STATUS_WORDS: Record<AssetRequestStatus, string> = {
  submitted: "Submitted",
  approved: "Approved",
  rejected: "Rejected",
  with_vendor: "With vendor",
  ready: "Ready for pickup",
  closed: "Closed",
  cancelled: "Cancelled",
};
export const URGENCY_WORDS: Record<Urgency, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
};
export const CONDITION_WORDS: Record<
  HandoverCondition | ReturnCondition,
  string
> = {
  new: "New",
  good: "Good",
  fair: "Fair",
  damaged: "Damaged",
  lost: "Lost",
};

/** The stages a request moves to next, in the order IT usually takes them (IMP-069). */
export const NEXT_STAGES: Partial<
  Record<AssetRequestStatus, AssetRequestStatus[]>
> = {
  submitted: ["approved", "rejected"],
  approved: ["with_vendor", "ready", "closed"],
  with_vendor: ["ready"],
  ready: ["closed"],
};
/** The button words for moving a request to a stage. */
export const STAGE_ACTIONS: Partial<Record<AssetRequestStatus, string>> = {
  approved: "Approve",
  rejected: "Reject",
  with_vendor: "Send to vendor",
  ready: "Mark ready for pickup",
  closed: "Close",
};
/** The progress steps shown for a request (the design's tracker). */
export const TRACK: AssetRequestStatus[] = [
  "submitted",
  "approved",
  "with_vendor",
  "ready",
  "closed",
];

/** A pill tone for a status: open stages amber, done green, refused red. */
export function requestTone(s: AssetRequestStatus): string {
  return s === "closed" || s === "ready"
    ? "approved"
    : s === "rejected"
      ? "rejected"
      : s === "cancelled"
        ? "cancelled"
        : "pending";
}
export function assetTone(s: AssetStatus): string {
  return s === "in_stock"
    ? "approved"
    : s === "in_repair"
      ? "pending"
      : s === "retired"
        ? "retired"
        : "active";
}

/** Rupees in Indian grouping, from an exact decimal string. */
export function rupees(v: string | null | undefined): string {
  if (v == null) return "—";
  const n = Number(v);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: n % 1 === 0 ? 0 : 2,
  }).format(n);
}

/** "12 Mar 2026" for a YYYY-MM-DD date. */
export function longDay(d: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${d}T00:00:00Z`));
}

/** Warranty words and the share of it left, for the design's warranty bar. */
export function warranty(
  a: Pick<Asset, "purchaseDate" | "warrantyEnd">,
  today: string,
): { words: string; left: number | null } {
  if (!a.warrantyEnd) return { words: "No warranty", left: null };
  if (a.warrantyEnd < today)
    return { words: `Warranty ended ${longDay(a.warrantyEnd)}`, left: 0 };
  const end = Date.parse(`${a.warrantyEnd}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  const start = a.purchaseDate
    ? Date.parse(`${a.purchaseDate}T00:00:00Z`)
    : null;
  const left =
    start && end > start
      ? Math.max(0, Math.min(1, (end - now) / (end - start)))
      : null;
  return { words: `Warranty until ${longDay(a.warrantyEnd)}`, left };
}
