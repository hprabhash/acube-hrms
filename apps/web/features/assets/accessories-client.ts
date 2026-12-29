// Browser calls and form rules for accessories (IMP-169; IMP-168 API; owner decision 2026-12-16
// item 16, BR-AST-001; AST-007, AST-005): accessories kept as countable stock and issued to people;
// a return puts usable ones back; loss or damage is recorded with a note, never a deduction. Every
// answer goes through the shared result mapping (lib/api-result.ts). The API checks again.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type Accessory = Schemas["Accessory"];
export type AccessoryDetail = Schemas["AccessoryDetail"];
export type AccessoryList = Schemas["AccessoryList"];
export type AccessoryWrite = Schemas["AccessoryWrite"];
export type AccessoryAssignment = Schemas["AccessoryAssignment"];
export type AccessoryOutcome = Schemas["AccessoryOutcome"];
export type MyAccessory = Schemas["MyAccessory"];
export type AccessorySettings = Schemas["AccessorySettings"];
export type AccessorySettingsPut = Schemas["AccessorySettingsPut"];

const key = () => ({ "Idempotency-Key": crypto.randomUUID() });

export const myAccessories = (api: ApiClient) =>
  call<{ data: readonly MyAccessory[] }>(() => api.GET("/me/accessories"));
export const listAccessories = (api: ApiClient) =>
  call<AccessoryList>(() => api.GET("/accessories"));
export const getAccessory = (api: ApiClient, itemId: string) =>
  call<AccessoryDetail>(() =>
    api.GET("/accessories/{itemId}", { params: { path: { itemId } } }),
  );
export const createAccessory = (api: ApiClient, body: AccessoryWrite) =>
  call<AccessoryDetail>(() =>
    api.POST("/accessories", { params: { header: key() }, body }),
  );
export const replaceAccessory = (
  api: ApiClient,
  itemId: string,
  body: AccessoryWrite,
  etag: string,
) =>
  call<AccessoryDetail>(() =>
    api.PUT("/accessories/{itemId}", {
      params: { path: { itemId }, header: { "If-Match": etag } },
      body,
    }),
  );
export const issueAccessory = (
  api: ApiClient,
  itemId: string,
  body: Schemas["AccessoryIssue"],
) =>
  call<AccessoryDetail>(() =>
    api.POST("/accessories/{itemId}/issue", {
      params: { path: { itemId }, header: key() },
      body,
    }),
  );
export const returnAccessory = (
  api: ApiClient,
  assignmentId: string,
  body: Schemas["AccessoryReturn"],
) =>
  call<AccessoryDetail>(() =>
    api.POST("/accessory-assignments/{assignmentId}/return", {
      params: { path: { assignmentId } },
      body,
    }),
  );
export const getAccessorySettings = (api: ApiClient) =>
  call<AccessorySettings>(() => api.GET("/accessory-settings"));
export const saveAccessorySettings = (
  api: ApiClient,
  body: AccessorySettingsPut,
  etag: string,
) =>
  call<AccessorySettings>(() =>
    api.PUT("/accessory-settings", {
      params: { header: { "If-Match": etag } },
      body,
    }),
  );

// ---- Words ----
export const OUTCOME_WORDS: Record<AccessoryOutcome, string> = {
  returned: "Returned",
  damaged: "Returned damaged",
  lost: "Lost",
};

/** "3 in stock", "1 in stock", "None in stock". */
export const stockWords = (n: number) =>
  n === 0 ? "None in stock" : `${n} in stock`;

const whole = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);

/** The item form's problems by field, as the API checks them (it checks again). */
export function accessoryErrors(f: {
  name: string;
  categoryId: string;
  inStock: string;
}): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.name.trim()) e.name = "Name the accessory.";
  if (!f.categoryId) e.categoryId = "Choose a category.";
  const n = whole(f.inStock);
  if (!Number.isInteger(n) || n < 0 || n > 100000)
    e.inStock = "Give a count from 0 to 1,00,000.";
  return e;
}

/** The issue form's problems by field. */
export function issueErrors(
  f: { employeeId: string; quantity: string; issuedOn: string },
  inStock: number,
  today: string,
): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.employeeId) e.employeeId = "Choose who gets it.";
  const q = whole(f.quantity);
  if (!Number.isInteger(q) || q < 1 || q > 100)
    e.quantity = "Issue 1 to 100 at a time.";
  else if (q > inStock) e.quantity = `Only ${inStock} in stock.`;
  if (!f.issuedOn || f.issuedOn > today)
    e.issuedOn = "The issue date is today or earlier.";
  return e;
}

export const RETURN_DATE_RULE =
  "The return date is from the issue date, or the last part returned, to today.";

/** The return form's problems by field: loss and damage need a note (AST-005). `earliest` is the
 * issue date, or the last part returned (Z-37e); `held` is how many the person still holds, and a
 * count, when given, is 1 to that. */
export function returnErrors(
  f: { returnedOn: string; outcome: AccessoryOutcome; note: string; quantity?: string },
  earliest: string,
  today: string,
  held?: number,
): Record<string, string> {
  const e: Record<string, string> = {};
  if (!f.returnedOn || f.returnedOn > today || f.returnedOn < earliest)
    e.returnedOn = RETURN_DATE_RULE;
  if (f.quantity !== undefined && held !== undefined) {
    const q = whole(f.quantity);
    if (!Number.isInteger(q) || q < 1 || q > held)
      e.quantity = `They hold ${held}; record 1 to ${held}.`;
  }
  if (f.outcome !== "returned" && !f.note.trim())
    e.note = "Say what happened: loss or damage is recorded with a note.";
  return e;
}

// ---- Settings ----

/** A category row as typed: an existing one keeps its id. */
export type CategoryDraft = {
  id: string | null;
  name: string;
  active: boolean;
  items: number;
};
export type SettingsDraft = {
  lowStockLevel: string;
  licenceWarningDays: string;
  repairSlaDays: string;
  replacementSlaDays: string;
  categories: CategoryDraft[];
};

export const settingsDraftOf = (s: AccessorySettings): SettingsDraft => ({
  lowStockLevel: String(s.lowStockLevel),
  licenceWarningDays: String(s.licenceWarningDays),
  repairSlaDays: String(s.repairSlaDays),
  replacementSlaDays: String(s.replacementSlaDays),
  categories: s.categories.map((c) => ({
    id: c.id,
    name: c.name,
    active: c.active,
    items: c.items,
  })),
});

/** The settings form's problems: by field name, and by category row as `category-<index>`. */
export function settingsErrors(d: SettingsDraft): Record<string, string> {
  const e: Record<string, string> = {};
  const n = whole(d.lowStockLevel);
  if (!Number.isInteger(n) || n < 0 || n > 1000)
    e.lowStockLevel = "Give 0 to 1,000.";
  // Z-37b (D-27 (6)): how many days before a licence expires its managers are warned.
  const w = whole(d.licenceWarningDays);
  if (!Number.isInteger(w) || w < 1 || w > 365)
    e.licenceWarningDays = "Give 1 to 365 days.";
  // D-78 (9): the request SLAs in working days.
  for (const k of ["repairSlaDays", "replacementSlaDays"] as const) {
    const v = whole(d[k]);
    if (!Number.isInteger(v) || v < 1 || v > 60) e[k] = "Give 1 to 60 working days.";
  }
  const seen = new Set<string>();
  d.categories.forEach((c, i) => {
    const name = c.name.trim();
    if (!name || name.length > 60)
      e[`category-${i}`] = "Name the category, up to 60 characters.";
    else if (seen.has(name.toLowerCase()))
      e[`category-${i}`] = "Each category needs its own name.";
    seen.add(name.toLowerCase());
  });
  return e;
}

export const settingsPutOf = (d: SettingsDraft): AccessorySettingsPut => ({
  lowStockLevel: whole(d.lowStockLevel),
  licenceWarningDays: whole(d.licenceWarningDays),
  repairSlaDays: whole(d.repairSlaDays),
  replacementSlaDays: whole(d.replacementSlaDays),
  categories: d.categories.map((c) => ({
    id: c.id,
    name: c.name.trim(),
    active: c.active,
  })),
});
