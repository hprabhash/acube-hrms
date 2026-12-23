// Browser calls and form rules for the reimbursement settings (IMP-167; IMP-166 API; owner decision
// 2026-12-16 item 13, BR-CLM-001). Every answer goes through the shared result mapping
// (lib/api-result.ts). The bill threshold is rupees with up to two decimals.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type ClaimSettings = Schemas["ClaimSettings"];
export type ClaimSettingsPut = Schemas["ClaimSettingsPut"];

export const getClaimSettings = (api: ApiClient) =>
  call<ClaimSettings>(() => api.GET("/claim-settings"));
/** from: Z-52a (KL-121), a later day the change applies from; "" applies it now. */
export const saveClaimSettings = (
  api: ApiClient,
  body: ClaimSettingsPut,
  etag: string,
  from = "",
) =>
  call<ClaimSettings>(() =>
    api.PUT("/claim-settings", {
      params: { header: { "If-Match": etag, ...(from ? { "Effective-From": from } : {}) } },
      body,
    }),
  );

/** The settings form as typed: the threshold stays text until checked. */
export type ClaimSettingsDraft = {
  billThreshold: string;
  managerFirst: boolean;
  benefitTypesEnabled: boolean;
};

/** "500.00" as typed: "500"; "500.50" stays. */
export const rupeesText = (rupees: string) => rupees.replace(/\.00$/, "");

export function draftOf(s: ClaimSettings): ClaimSettingsDraft {
  return {
    billThreshold: rupeesText(s.billThreshold),
    managerFirst: s.managerFirst,
    benefitTypesEnabled: s.benefitTypesEnabled,
  };
}

const MAX = 1_000_000;

/** The settings' problems by field, as the API checks them (it checks again). */
export function claimSettingsErrors(d: ClaimSettingsDraft): Record<string, string> {
  const e: Record<string, string> = {};
  const t = d.billThreshold.trim();
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t) || Number(t) > MAX)
    e.billThreshold = "Give ₹0 to ₹10,00,000, up to two decimal places.";
  return e;
}

/** The threshold as the API's rupees, like "500.00". */
export function apiRupees(typed: string): string {
  const [whole, frac = ""] = typed.trim().split(".");
  return `${Number(whole)}.${(frac + "00").slice(0, 2)}`;
}

/** The request body of a checked draft. */
export function putOf(d: ClaimSettingsDraft): ClaimSettingsPut {
  return {
    billThreshold: apiRupees(d.billThreshold),
    managerFirst: d.managerFirst,
    benefitTypesEnabled: d.benefitTypesEnabled,
  };
}

/** Whether a claim of the typed amount needs an uploaded bill: above the threshold, never at it. */
export function needsUpload(amount: string, threshold: string): boolean {
  const a = Number(amount.trim());
  return Number.isFinite(a) && amount.trim() !== "" && Math.round(a * 100) > Math.round(Number(threshold) * 100);
}
