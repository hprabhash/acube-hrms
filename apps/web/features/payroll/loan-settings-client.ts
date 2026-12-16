// Browser calls and form rules for the loan and advance settings (IMP-165; IMP-164 API; owner
// decision 2026-12-16 item 12, BR-LOAN-001). Every answer goes through the shared result mapping
// (lib/api-result.ts). Amounts are whole rupees; the interest rate is typed as a percentage and
// sent in basis points.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type LoanSettings = Schemas["LoanSettings"];
export type LoanSettingsPut = Schemas["LoanSettingsPut"];

export const getLoanSettings = (api: ApiClient) =>
  call<LoanSettings>(() => api.GET("/loan-settings"));
export const saveLoanSettings = (
  api: ApiClient,
  body: LoanSettingsPut,
  etag: string,
) =>
  call<LoanSettings>(() =>
    api.PUT("/loan-settings", {
      params: { header: { "If-Match": etag } },
      body,
    }),
  );

/** The settings form as typed: numbers stay text until checked. */
export type LoanSettingsDraft = {
  advancesEnabled: boolean;
  advanceNetPercent: string;
  advanceMinMonths: string;
  advanceMaxMonths: string;
  personalLoansEnabled: boolean;
  loanLimit: string;
  loanMinServiceYears: string;
  loanMinMonths: string;
  loanMaxMonths: string;
  interestFreeUpTo: string;
  annualRatePercent: string;
  shareGuidelinePct: string;
};

/** "300000.00" as typed: "300000". */
const wholeText = (rupees: string) => rupees.replace(/\.00$/, "");

/** Basis points as a percentage, like 600 → "6" and 650 → "6.5". */
export const percentText = (bp: number) => String(bp / 100);

export function draftOf(s: LoanSettings): LoanSettingsDraft {
  return {
    advancesEnabled: s.advancesEnabled,
    advanceNetPercent: String(s.advanceNetPercent),
    advanceMinMonths: String(s.advanceMonths.min),
    advanceMaxMonths: String(s.advanceMonths.max),
    personalLoansEnabled: s.personalLoansEnabled,
    loanLimit: wholeText(s.loanLimit),
    loanMinServiceYears: String(s.loanMinServiceYears),
    loanMinMonths: String(s.loanMonths.min),
    loanMaxMonths: String(s.loanMonths.max),
    interestFreeUpTo: wholeText(s.interestFreeUpTo),
    annualRatePercent: percentText(s.annualRateBp),
    shareGuidelinePct: String(s.shareGuidelinePct),
  };
}

const int = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);
const inRange = (n: number, lo: number, hi: number) =>
  Number.isInteger(n) && n >= lo && n <= hi;

/** The settings' problems by field, as the API checks them (it checks again). */
export function loanSettingsErrors(d: LoanSettingsDraft): Record<string, string> {
  const e: Record<string, string> = {};
  if (!inRange(int(d.advanceNetPercent), 1, 100))
    e.advanceNetPercent = "Give 1% to 100% of a month's net pay.";
  for (const [lo, hi] of [
    ["advanceMinMonths", "advanceMaxMonths"],
    ["loanMinMonths", "loanMaxMonths"],
  ] as const) {
    const a = int(d[lo]);
    const b = int(d[hi]);
    if (!inRange(a, 1, 60)) e[lo] = "Give 1 to 60 months.";
    if (!inRange(b, 1, 60)) e[hi] = "Give 1 to 60 months.";
    else if (!e[lo] && a > b) e[hi] = "Give at least the shortest recovery.";
  }
  if (!inRange(int(d.loanLimit), 1, 10_000_000))
    e.loanLimit = "Give whole rupees from ₹1 to ₹1,00,00,000.";
  if (!inRange(int(d.interestFreeUpTo), 0, 10_000_000))
    e.interestFreeUpTo = "Give whole rupees from ₹0 to ₹1,00,00,000.";
  if (!inRange(int(d.loanMinServiceYears), 0, 40))
    e.loanMinServiceYears = "Give 0 to 40 years.";
  const rate = d.annualRatePercent.trim();
  const bp = Math.round(Number(rate) * 100);
  if (
    !/^\d+(\.\d{1,2})?$/.test(rate) ||
    !inRange(bp, 0, 3600)
  )
    e.annualRatePercent = "Give 0% to 36% a year, up to two decimal places.";
  if (!inRange(int(d.shareGuidelinePct), 1, 100))
    e.shareGuidelinePct = "Give 1% to 100% of net pay.";
  return e;
}

/** The request body of a checked draft. */
export function putOf(d: LoanSettingsDraft): LoanSettingsPut {
  return {
    advancesEnabled: d.advancesEnabled,
    advanceNetPercent: int(d.advanceNetPercent),
    advanceMonths: { min: int(d.advanceMinMonths), max: int(d.advanceMaxMonths) },
    personalLoansEnabled: d.personalLoansEnabled,
    loanLimit: `${int(d.loanLimit)}.00`,
    loanMinServiceYears: int(d.loanMinServiceYears),
    loanMonths: { min: int(d.loanMinMonths), max: int(d.loanMaxMonths) },
    interestFreeUpTo: `${int(d.interestFreeUpTo)}.00`,
    annualRateBp: Math.round(Number(d.annualRatePercent.trim()) * 100),
    shareGuidelinePct: int(d.shareGuidelinePct),
  };
}

/** The API's field pointers, as the form's fields. */
export const FIELD_OF: Record<string, keyof LoanSettingsDraft> = {
  advanceNetPercent: "advanceNetPercent",
  advanceMonths: "advanceMaxMonths",
  loanMonths: "loanMaxMonths",
  loanLimit: "loanLimit",
  interestFreeUpTo: "interestFreeUpTo",
  loanMinServiceYears: "loanMinServiceYears",
  annualRateBp: "annualRatePercent",
  shareGuidelinePct: "shareGuidelinePct",
};
