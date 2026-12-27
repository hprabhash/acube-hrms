// UX-D-014 (Payslips.dc.html L1350-1372, the YTD tab): a tax year's paid payslips by month, April to
// March, an off-cycle run in its month, with the year's totals and the CSV the design downloads.
// Months not paid yet are empty (no projection). Fictional data.
import { describe, expect, it } from "vitest";
import { ytdCsv, ytdMonths, ytdTotals } from "./my-ytd-logic";

const slip = (period: string, gross: string, deductions: string, tds: string, net: string, kind = "regular") =>
  ({ lineId: period + kind, kind, label: null, period, payDate: `${period}-28`, gross, deductions, net, tds, held: false }) as never;

const slips = [
  slip("2026-04", "100000.00", "12000.00", "5000.00", "88000.00"),
  slip("2026-05", "100000.00", "12000.00", "5000.00", "88000.00"),
  slip("2026-05", "20000.00", "2000.00", "2000.00", "18000.00", "off_cycle"),
  slip("2025-12", "90000.00", "9000.00", "3000.00", "81000.00"),
];

describe("the year to date", () => {
  it("lays the tax year's months out April to March, summing a month's runs", () => {
    const months = ytdMonths(slips, 2026);
    expect(months.map((m) => m.period)).toEqual(["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]);
    expect(months[1]).toEqual({ period: "2026-05", paid: true, gross: "120000.00", deductions: "14000.00", tds: "7000.00", net: "106000.00" });
    expect(months[2]).toEqual({ period: "2026-06", paid: false, gross: "0.00", deductions: "0.00", tds: "0.00", net: "0.00" });
  });

  it("totals the paid months", () => {
    expect(ytdTotals(ytdMonths(slips, 2026))).toEqual({ months: 2, gross: "220000.00", deductions: "26000.00", tds: "12000.00", net: "194000.00" });
    expect(ytdTotals(ytdMonths(slips, 2025)).months).toBe(1);
  });

  it("writes the CSV with a row a figure and a column a month, unpaid months empty", () => {
    const csv = ytdCsv(ytdMonths(slips, 2026), 2026);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe("Tax year 2026-27,Apr 2026,May 2026,Jun 2026,Jul 2026,Aug 2026,Sep 2026,Oct 2026,Nov 2026,Dec 2026,Jan 2027,Feb 2027,Mar 2027,Total");
    expect(lines[1]).toBe("Gross pay,100000.00,120000.00,,,,,,,,,,,220000.00");
    expect(lines[4]).toBe("Net pay,88000.00,106000.00,,,,,,,,,,,194000.00");
  });
});
