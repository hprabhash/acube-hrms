// Late unpaid leave (Z-23b, PAY-005; D-16 (1)): a charge is a negative earning, so sums in paise must
// keep a negative's paise, and the year-to-date report shows the months' adjustments as one row.
import { describe, expect, it } from "vitest";
import { paise, rupees } from "./payroll-logic";
import { yearToDateRows } from "./report-logic";

describe("negative rupees in paise", () => {
  it("reads and writes a negative with its paise", () => {
    expect(paise("-3225.81")).toBe(-322581n);
    expect(paise("-0.50")).toBe(-50n);
    expect(rupees(-322581n)).toBe("-3225.81");
    expect(rupees(-50n)).toBe("-0.50");
    expect(rupees(paise("1612.90") + paise("-3225.81"))).toBe("-1612.91");
  });
});

describe("late unpaid leave in the year to date", () => {
  it("is one row, whatever month each adjustment was for", () => {
    const item = (code: string, name: string, value: string) => ({ code, name, kind: "earning" as const, value });
    const month = (period: string, items: ReturnType<typeof item>[]) =>
      ({ period, gross: "0.00", deductions: "0.00", net: "0.00", items }) as never;
    const rows = yearToDateRows({
      months: [
        month("2026-11", [item("BASIC", "Basic", "50000.00"), item("LOP_ADJ", "Unpaid leave charged for Oct 2026", "-3225.81")]),
        month("2026-12", [
          item("BASIC", "Basic", "50000.00"),
          item("LOP_ADJ", "Unpaid leave refunded for Oct 2026", "1612.90"),
          item("LOP_ADJ", "Unpaid leave charged for Nov 2026", "-1666.67"),
        ]),
      ],
    } as never);
    const late = rows.filter((r) => r.code === "LOP_ADJ");
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({ name: "Unpaid leave of earlier months", values: ["-3225.81", "-53.77"], total: "-3279.58" });
  });
});

// Z-23c and Z-23d: arrears are one line a month on a payslip (named with the month and tax year), and
// recoveries one a month too; the year to date keeps one row for each.
describe("arrears and recoveries in the year to date", () => {
  it("are a row each, under their plain names", () => {
    const item = (code: string, name: string, value: string) => ({ code, name, kind: "earning" as const, value });
    const rows = yearToDateRows({
      months: [
        {
          period: "2026-11", gross: "0.00", deductions: "0.00", net: "0.00",
          items: [
            item("ARREARS", "Salary arrears for Mar 2026 (tax year 2025-26)", "1000.00"),
            item("ARREARS", "Salary arrears for Oct 2026 (tax year 2026-27)", "500.00"),
            item("SAL_REC", "Excess salary recovered for Sep 2026 (₹4,000 left)", "-2000.00"),
          ],
        },
      ],
    } as never);
    expect(rows.map((r) => [r.name, r.values[0]])).toEqual([
      ["Salary arrears", "1500.00"],
      ["Excess salary recovered", "-2000.00"],
    ]);
  });
});
