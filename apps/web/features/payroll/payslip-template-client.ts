// Browser calls and rules for the payslip template (UX-D-027; owner decision D-79, 2026-12-27;
// IMP-399): what the payslip PDF shows beyond the earnings and deductions. Every answer goes through
// the shared result mapping (lib/api-result.ts).
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";

export type PayslipTemplate = Schemas["PayslipTemplate"];
export type PayslipTemplatePut = Schemas["PayslipTemplatePut"];
export type SlipShow = Omit<PayslipTemplate, "source" | "version">;
export type SlipKey = keyof SlipShow;

export const getPayslipTemplate = (api: ApiClient) =>
  call<PayslipTemplate>(() => api.GET("/payroll/settings/payslip-template"));
export const savePayslipTemplate = (api: ApiClient, body: PayslipTemplatePut, etag: string) =>
  call<PayslipTemplate>(() =>
    api.PUT("/payroll/settings/payslip-template", { params: { header: { "If-Match": etag } }, body }),
  );

/** The sample's query: the switches that are on, in the contract's words. */
type SampleShow = "pan" | "bank" | "uan" | "days" | "leave" | "ytd" | "projectedTax" | "signatory";
const QUERY: Record<SlipKey, SampleShow> = {
  showPan: "pan",
  showBank: "bank",
  showUan: "uan",
  showDays: "days",
  showLeave: "leave",
  showYtd: "ytd",
  showProjectedTax: "projectedTax",
  showSignatory: "signatory",
};
export const sampleShow = (s: SlipShow) => (Object.keys(QUERY) as SlipKey[]).filter((k) => s[k]).map((k) => QUERY[k]);

/** The sample payslip PDF drawn with these switches, saved or not; nothing is stored. */
export const getPayslipSample = (api: ApiClient, s: SlipShow) =>
  call<Blob>(() =>
    api.GET("/payroll/settings/payslip-template/sample", {
      // With every switch off no list is sent, which the API reads as all off.
      params: { query: sampleShow(s).length ? { show: sampleShow(s) } : {} },
      parseAs: "blob",
    }),
  );

export const showOf = (t: PayslipTemplate): SlipShow => ({
  showPan: t.showPan,
  showBank: t.showBank,
  showUan: t.showUan,
  showDays: t.showDays,
  showLeave: t.showLeave,
  showYtd: t.showYtd,
  showProjectedTax: t.showProjectedTax,
  showSignatory: t.showSignatory,
});

/** The design's switches (PayrollSettings.dc.html SO), in its order, with what this product shows. */
export const SLIP_OPTIONS: { key: SlipKey; label: string; sub: string }[] = [
  { key: "showPan", label: "PAN", sub: "Masked except the last 4 characters" },
  { key: "showBank", label: "Bank name and account", sub: "Last 4 digits only" },
  { key: "showUan", label: "UAN and PF number", sub: "Shown in the header" },
  { key: "showDays", label: "Days paid and loss-of-pay days", sub: "Shown in the header" },
  { key: "showLeave", label: "Leave balance", sub: "Each paid leave's days left on the day the payslip is downloaded" },
  { key: "showYtd", label: "Year-to-date totals", sub: "Gross, deductions and tax so far" },
  { key: "showProjectedTax", label: "Projected annual tax", sub: "The year's tax as the month's run worked it out" },
  { key: "showSignatory", label: "Authorised signatory and signature", sub: "Set in Settings › Organisation › Legal details" },
];

/** The design's sample rows (DOC.slip), with the switched details after the totals. */
export function previewRows(s: SlipShow): { k: string; v: string; strong?: boolean; muted?: boolean }[] {
  const rows: { k: string; v: string; strong?: boolean; muted?: boolean }[] = [
    { k: "Basic", v: "₹61,600" },
    { k: "House rent allowance", v: "₹30,800" },
    { k: "Phone & internet", v: "₹1,000" },
    { k: "Special allowance", v: "₹29,800" },
    { k: "Gross earnings", v: "₹1,23,200", strong: true },
    { k: "Employee PF", v: "− ₹1,800" },
    { k: "Income tax (TDS)", v: "− ₹11,440" },
    { k: "Net pay", v: "₹1,09,960", strong: true },
  ];
  if (s.showPan) rows.push({ k: "PAN", v: "•••••3412K", muted: true });
  if (s.showBank) rows.push({ k: "Bank", v: "HDFC Bank · •••• 4417", muted: true });
  if (s.showUan) rows.push({ k: "UAN", v: "•••• •••• 7781", muted: true });
  if (s.showDays) rows.push({ k: "Days paid", v: "30 of 30 · LOP 0", muted: true });
  if (s.showYtd) rows.push({ k: "YTD gross", v: "₹9,85,600", muted: true });
  if (s.showLeave) rows.push({ k: "Leave balance", v: "EL 14 · CL 4 · SL 6", muted: true });
  if (s.showProjectedTax) rows.push({ k: "Projected annual tax", v: "₹1,37,280", muted: true });
  return rows;
}

/** The design's placeholders for the payslip (DOC.slip.vars): what is filled for each employee. */
export const SLIP_PLACEHOLDERS = [
  "{employee_name}",
  "{employee_code}",
  "{designation}",
  "{month}",
  "{earnings}",
  "{deductions}",
  "{net_pay}",
  "{net_pay_words}",
];
