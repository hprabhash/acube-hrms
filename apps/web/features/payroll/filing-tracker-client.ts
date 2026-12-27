// The statutory filing tracker's calls and words (Z-28e; KL-157, KL-156 F3; Statutory.dc.html). The API
// derives the filings from approved payroll runs with the due dates of the statutory rule family
// filing_due (D-10, provisional); payroll marks each filed with the number the authority gave.
import type { ApiClient, Schemas } from "@acube/api-client";
import { call } from "@/lib/api-result";
import { dayWords } from "@/features/exits/exits-logic";
import { dayEventsIcs } from "@/features/organization/ics";
import { money } from "./payroll-logic";

export type StatutoryFiling = Schemas["StatutoryFiling"];
export type FilingList = Schemas["StatutoryFilingList"];
export type FilingKind = StatutoryFiling["kind"];
export type FilingRecordPut = Schemas["StatutoryFilingRecordPut"];

export const listFilings = (api: ApiClient, taxYear: number) =>
  call<Schemas["StatutoryFilingList"]>(() => api.GET("/payroll/filings", { params: { query: { taxYear } } }));
export const recordFiling = (api: ApiClient, kind: FilingKind, period: string, body: FilingRecordPut) =>
  call<Schemas["StatutoryFilingRecord"]>(() => api.PUT("/payroll/filings/{kind}/{period}", { params: { path: { kind, period } }, body }));
export const removeFilingRecord = (api: ApiClient, kind: FilingKind, period: string) =>
  call<null>(() => api.DELETE("/payroll/filings/{kind}/{period}", { params: { path: { kind, period } } }));

/** The tax year (April to March) a date falls in, by its first calendar year. */
export function taxYearStart(today: string): number {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return m >= 4 ? y : y - 1;
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export type Tone = "success" | "warn" | "error" | "neutral";

/** A filing's status in words, from today: filed (and whether late), overdue, or due. */
export function filingStatus(f: Pick<StatutoryFiling, "dueDate" | "record">, today: string): { tone: Tone; words: string } {
  if (f.record) {
    const late = f.record.filedOn > f.dueDate;
    return { tone: late ? "warn" : "success", words: `Filed ${dayWords(f.record.filedOn)}${late ? ", late" : ""}` };
  }
  const n = daysBetween(today, f.dueDate);
  if (n < 0) return { tone: "error", words: `Overdue by ${-n} ${-n === 1 ? "day" : "days"}` };
  if (n === 0) return { tone: "warn", words: "Due today" };
  return { tone: n <= 7 ? "warn" : "neutral", words: `Due in ${n} ${n === 1 ? "day" : "days"}` };
}

/** The number each authority gives for a filing. */
export function referenceLabel(kind: FilingKind): string {
  switch (kind) {
    case "pf":
      return "TRRN";
    case "tds_deposit":
      return "Challan serial number";
    case "tds_statement":
      return "Token number (Form 138 receipt)";
    case "lwf":
      return "Receipt number";
    default:
      return "Challan number";
  }
}

export type FilingValues = { filedOn: string; reference: string; bsrCode: string; paid: string; note: string };

/** The form's checks, as the API makes them. */
export function checkFiling(kind: FilingKind, v: FilingValues, today: string): Partial<Record<keyof FilingValues, string>> {
  const out: Partial<Record<keyof FilingValues, string>> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.filedOn)) out.filedOn = "Enter the day it was filed.";
  else if (v.filedOn > today) out.filedOn = "Enter a day on or before today.";
  if (!/^[A-Za-z0-9][A-Za-z0-9/-]{0,59}$/.test(v.reference.trim())) out.reference = "Enter the number as the authority gave it: letters, digits, / and -.";
  if (kind === "tds_deposit" && !/^\d{7}$/.test(v.bsrCode.trim())) out.bsrCode = "Enter the bank's 7-digit BSR code.";
  if (v.paid.trim() && !/^\d{1,12}(\.\d{1,2})?$/.test(v.paid.trim())) out.paid = "Enter an amount in rupees.";
  if (v.note.length > 500) out.note = "Keep the note to 500 characters.";
  return out;
}

export function filingBody(kind: FilingKind, v: FilingValues): FilingRecordPut {
  const paid = v.paid.trim();
  return {
    filedOn: v.filedOn,
    reference: v.reference.trim(),
    ...(kind === "tds_deposit" ? { bsrCode: v.bsrCode.trim() } : {}),
    ...(paid ? { paid: Number(paid).toFixed(2) } : {}),
    ...(v.note.trim() ? { note: v.note.trim() } : {}),
  };
}

/** UX-D-038 (D-80 (10); Statutory.dc.html "Compliance calendar"): the tax year's filings as an
 * iCalendar file, one all-day event a filing on its due date; a filed one says so. Each event says the
 * date is provisional, with its source, while the adviser has not confirmed filing_due. */
export function complianceIcs(list: FilingList, stamp: string): string {
  const note = list.provisional ? `Provisional due date (${list.source}): verify with your payroll adviser.` : `Due date: ${list.source}.`;
  return dayEventsIcs(
    list.filings.map((f) => ({
      uid: `${f.kind}-${f.period}@filings.acube-hrms`,
      date: f.dueDate,
      summary: `${f.record ? "Filed" : "Due"}: ${f.name}, ${f.periodLabel}`,
      description: [`${f.authority}.`, f.deducted ? `Amount ${money(f.deducted)}.` : "", note].filter(Boolean).join(" "),
    })),
    { product: "Statutory filings", name: `Statutory filings ${list.taxYear}`, stamp },
  );
}

export const complianceFileName = (taxYear: string) => `Compliance_calendar_${taxYear}.ics`;
