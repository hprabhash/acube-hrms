// Browser calls for assets (S13; AST). Every answer goes through the shared result mapping
// (lib/api-result.ts). Provisional rules (IMP-069): IT keeps the inventory and hands devices
// over; the holder acknowledges; IT moves requests through stages with no approval chain.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call, type Result } from "@/lib/api-result";
import { allPages, type Page } from "@/features/leave/leave-client";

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
/** The person's requests, every page, with the company's SLAs from the first (D-78 (9)). */
export async function allMyRequests(api: ApiClient): Promise<Result<Page<AssetRequest> & { sla: AssetRequestSla | null }>> {
  let sla: AssetRequestSla | null = null;
  const r = await allPages<AssetRequest>(async (cursor) => {
    const got = await call<Schemas["AssetRequestPage"]>(() =>
      api.GET("/me/asset-requests", { params: { query: { limit: 25, ...(cursor ? { cursor } : {}) } } }),
    );
    if (got.kind === "ok" && !cursor) sla = got.data.sla ?? null;
    return page<AssetRequest>(got);
  });
  return r.kind === "ok" ? { kind: "ok", data: { ...r.data, sla } } : r;
}
export type AssetRequestSla = Schemas["AssetRequestSla"];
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
  /** UX-E-104 (D-79): the order, the tag by default; the API pages in it. */
  sort?: Schemas["AssetSort"];
  dir?: "asc" | "desc";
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
// The inventory's figures (GET /asset-summary): the devices and licences the caller's own lists
// return, by status, and the warranties ending within the days asked. With a branch, that branch's.
export type AssetSummary = Schemas["AssetSummary"];
export const SUMMARY_DAYS = 90; // the design's "Warranty ending · 90 days", the due report's default
const isSummary = (d: unknown): d is AssetSummary => {
  const s = d as Partial<AssetSummary> | null;
  return (
    !!s &&
    [s.total, s.licences, s.warrantyEndingSoon, s.warrantyEnded].every((n) => typeof n === "number") &&
    !!s.byStatus &&
    (Object.keys(ASSET_STATUS_WORDS) as AssetStatus[]).every((k) => typeof s.byStatus![k] === "number")
  );
};
/** An answer that is not the summary's shape counts as a failed read: the screen shows no figure
 * rather than a wrong one, and the list beside it is untouched. */
export const assetSummary = async (api: ApiClient, branchId?: string): Promise<Result<AssetSummary>> => {
  const r = await call<AssetSummary>(() =>
    api.GET("/asset-summary", {
      params: { query: { withinDays: SUMMARY_DAYS, ...(branchId ? { branchId } : {}) } },
    }),
  );
  return r.kind === "ok" && !isSummary(r.data) ? { kind: "error" } : r;
};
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
/** A page of IT's queue with the counts the API sends beside it: every request in the caller's
 * reach by stage (whatever the stage filter), and the requests the stage filter matches by kind.
 * Either is left out when the API does not send it. */
export type RequestPage = Page<AssetRequest> & {
  statusCounts?: Schemas["AssetRequestStatusCounts"];
  kindCounts?: Schemas["AssetRequestKindCounts"];
  /** D-77 (UX-E-119): requests per week for the last 8 weeks and this quarter's by kind. */
  insights?: Schemas["AssetRequestInsights"];
  /** D-78 (9): the company's SLAs in working days. */
  sla?: Schemas["AssetRequestSla"];
};
/** `stages` asks for the requests in any of them; none asks for every stage. */
export const listRequests = async (
  api: ApiClient,
  q: { stages?: readonly AssetRequestStatus[]; cursor?: string } = {},
): Promise<Result<RequestPage>> => {
  const stages = q.stages ?? [];
  const r = await call<Schemas["AssetRequestPage"]>(() =>
    api.GET("/asset-requests", {
      params: {
        query: {
          limit: 25,
          // One stage goes as `status`, several as `statuses`: the API unions the two.
          ...(stages.length === 1 ? { status: stages[0] } : stages.length > 1 ? { statuses: stages } : {}),
          ...(q.cursor ? { cursor: q.cursor } : {}),
        },
      },
    }),
  );
  return r.kind === "ok"
    ? {
        kind: "ok",
        data: {
          data: Array.from(r.data.data),
          nextCursor: r.data.page.nextCursor ?? null,
          ...(r.data.statusCounts ? { statusCounts: r.data.statusCounts } : {}),
          ...(r.data.kindCounts ? { kindCounts: r.data.kindCounts } : {}),
          ...(r.data.insights ? { insights: r.data.insights } : {}),
          ...(r.data.sla ? { sla: r.data.sla } : {}),
        },
      }
    : r;
};
/** UX-E-120 (D-79): approve, or reject with one note, up to 50 submitted requests at once. */
export const advanceRequestsInBulk = (api: ApiClient, body: Schemas["AssetRequestBulkAdvance"]) =>
  call<Schemas["AssetRequestBulkResult"]>(() => api.POST("/asset-requests/bulk-advance", { body }));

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

/** D-80 (12): IT hands an in-stock device over as the requester's loaner until the return-by date. */
export const handOverLoaner = (api: ApiClient, requestId: string, body: Schemas["AssetLoanerHandover"]) =>
  call<AssetRequest>(() =>
    api.POST("/asset-requests/{requestId}/loaner", { params: { path: { requestId } }, body }),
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
/** Every stage, in the order a request passes them. */
export const STAGES = Object.keys(REQUEST_STATUS_WORDS) as AssetRequestStatus[];
/** Open and closed requests, as My assets and the API's transitions have them: a stage that still
 * has a next move is open; rejected, closed and cancelled have none and are finished. */
export const OPEN_STAGES = STAGES.filter((s) => NEXT_STAGES[s]);
export const CLOSED_STAGES = STAGES.filter((s) => !NEXT_STAGES[s]);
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
