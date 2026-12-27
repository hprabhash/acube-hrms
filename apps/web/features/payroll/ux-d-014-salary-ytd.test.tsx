// UX-D-014 (Payslips.dc.html L1329-1372; KL-101): My payroll's Salary tab (the salary structure in
// force with its components a month and a year, the deductions and take-home of the latest payslip,
// where the CTC goes and the revision history) and YTD tab (a tax year's paid months: the totals,
// net pay month by month, the summary table and its CSV). Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

const saved = vi.hoisted(() => ({ files: [] as { name: string; blob: Blob }[] }));
vi.mock("@/lib/save-file", () => ({ saveFile: (name: string, blob: Blob) => saved.files.push({ name, blob }) }));

import { MySalaryTab, MyYtdTab } from "./my-salary-ytd";

const salary = (effectiveFrom: string, annualCtc: string, reason: string, basic: string) => ({
  id: effectiveFrom, effectiveFrom, annualCtc, monthlyCtc: (Number(annualCtc) / 12).toFixed(2), ctcBasis: "ctc", monthlyGross: "92000.00",
  employerPf: "1800.00", employerEsi: "0.00", gratuity: "3200.00", rounding: "0.00", structure: { id: "s1", name: "Standard" }, reason,
  lines: [
    { componentId: "c1", code: "BASIC", name: "Basic", monthly: basic },
    { componentId: "c2", code: "HRA", name: "House rent allowance", monthly: "23000.00" },
    { componentId: "c3", code: "SPECIAL", name: "Special allowance", monthly: (92000 - Number(basic) - 23000).toFixed(2) },
  ],
  createdAt: `${effectiveFrom}T00:00:00Z`,
});
const slip = (period: string, net: string, kind = "regular") => ({
  lineId: `l-${period}-${kind}`, kind, label: null, period, payDate: `${period}-28`, gross: "92000.00", deductions: "9800.00", net, tds: "8000.00", held: false,
});
const detail = {
  ...slip("2026-11", "82200.00"),
  items: [
    { componentId: "c1", code: "BASIC", name: "Basic", kind: "earning", value: "46000.00" },
    { componentId: null, code: "PF", name: "Employee PF", kind: "deduction", value: "1800.00" },
    { componentId: null, code: "TDS", name: "Income tax (TDS)", kind: "deduction", value: "8000.00" },
  ],
};

function api(over: Record<string, unknown> = {}) {
  return routedApi((c) => {
    if (c.url in over) return [200, over[c.url]];
    if (c.url === "/me/salary") return [200, { data: [salary("2026-04-01", "1200000.00", "Annual increment", "46000.00"), salary("2025-04-01", "1000000.00", "Joining", "40000.00")] }];
    if (c.url === "/me/payslips") return [200, { data: [slip("2026-10", "82200.00"), slip("2026-11", "82200.00"), slip("2026-11", "10000.00", "off_cycle")] }];
    if (c.url === "/me/payslips/l-2026-11-regular") return [200, detail];
    return [404];
  });
}

describe("My payroll's Salary tab (UX-D-014)", () => {
  it("shows the structure in force a month and a year, the latest payslip's deductions and the revisions", async () => {
    const { container } = render(<MySalaryTab api={api().api} today="2026-12-27" />);
    const table = await screen.findByRole("table", { name: "Salary structure" });
    expect(screen.getByText("Latest revision effective 1 Apr 2026 · Annual increment")).toBeTruthy();
    const basic = within(table).getByRole("row", { name: /Basic/ });
    expect(within(basic).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Basic", "₹46,000", "₹5,52,000"]);
    expect(within(table).getByRole("row", { name: /Gross pay/ }).textContent).toContain("₹92,000");
    expect(await within(table).findByText("Deductions in your Nov 2026 payslip")).toBeTruthy();
    expect(within(table).getByRole("row", { name: /Employee PF/ }).textContent).toContain("₹1,800");
    expect(within(table).getByRole("row", { name: /Take-home in that payslip/ }).textContent).toContain("₹82,200");
    const ctc = screen.getByRole("region", { name: "Where your CTC goes" });
    expect(within(ctc).getByText("Employer PF")).toBeTruthy();
    const history = screen.getByRole("region", { name: "Revision history" });
    expect(within(history).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("1 Apr 2026"),
      expect.stringContaining("1 Apr 2025"),
    ]);
    expect(within(history).getAllByRole("listitem")[0]!.textContent).toContain("+20.0%");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when no salary is recorded", async () => {
    render(<MySalaryTab api={api({ "/me/salary": { data: [] } }).api} today="2026-12-27" />);
    expect(await screen.findByText("No salary recorded yet")).toBeTruthy();
  });
});

describe("My payroll's YTD tab (UX-D-014)", () => {
  it("totals the tax year's paid months and lays them out by month", async () => {
    const { container } = render(<MyYtdTab api={api().api} today="2026-12-27" />);
    const table = await screen.findByRole("table", { name: "Year-to-date summary, tax year 2026-27" });
    expect(within(table).getByRole("row", { name: /^Net pay/ }).textContent).toContain("₹92,200");
    expect(screen.getByText("Net pay so far")).toBeTruthy();
    expect(screen.getByRole("list", { name: "Net pay by month" }).children).toHaveLength(12);
    expect(screen.getByText("2 months paid. Months not paid yet are left empty.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("downloads the table as CSV", async () => {
    saved.files.length = 0;
    const user = userEvent.setup();
    render(<MyYtdTab api={api().api} today="2026-12-27" />);
    await user.click(await screen.findByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(saved.files).toHaveLength(1));
    expect(saved.files[0]!.name).toBe("Year_to_date_2026-27.csv");
  });

  it("says when nothing is paid in the year", async () => {
    render(<MyYtdTab api={api({ "/me/payslips": { data: [] } }).api} today="2026-12-27" />);
    expect(await screen.findByText("No payslips this tax year yet")).toBeTruthy();
  });
});
