// Payroll reports (PAY-010, IMP-102; PayrollReports.dc.html): the salary register of any
// approved month, cost by department, salary structure and an employee's year to date, each
// with KPIs, a table and a CSV export; tabs follow the reader's permissions.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

const saved = vi.hoisted(() => ({ files: [] as { name: string; text: string }[] }));
vi.mock("@/features/reports/reports-client", async (original) => ({
  ...(await original<typeof import("@/features/reports/reports-client")>()),
  download: (name: string, text: string) => saved.files.push({ name, text }),
}));

import { PayrollReports } from "./payroll-reports";

const asha = { id: "e1", code: "ATS-000001", name: "Asha A" };
const ravi = { id: "e2", code: "ATS-000002", name: "Ravi S" };
const totals = { employees: 2, gross: "150000.00", deductions: "6400.00", net: "143600.00", employerContributions: "6500.00", held: 0, heldNet: "0.00" };
const run = (id: string, period: string, status: string, label: string | null = null) => ({
  id, period, label, kind: label ? "off_cycle" : "regular", payDate: `${period}-28`, status, computedAt: null, computedBy: null, youComputed: false,
  approvedAt: null, approvedBy: null, disbursedAt: null, disbursedBy: null, totals,
});
const employer = { epf: "1800.00", eps: "1250.00", edli: "0.00", pfAdmin: "200.00", esi: "0.00", lwf: "0.00" };
const item = (code: string, name: string, kind: string, value: string) => ({ componentId: null, code, name, kind, value });
const regLine = (who: typeof asha, gross: string, net: string) => ({
  id: `l-${who.id}`, employee: who, branch: "Head office", periodDays: 30, paidDays: 30, lopDays: 0, gross, epf: "3000.00", esi: "0.00",
  pt: "200.00", lwf: "0.00", tds: "0.00", otherDeductions: "0.00", deductions: "3200.00", net, held: false, flags: [], problem: null,
  taxable: gross, projectedTaxable: gross, employer,
  items: [item("BASIC", "Basic", "earning", gross), item("EPF", "Employee provident fund", "deduction", "3000.00"), item("PT", "Professional tax", "deduction", "200.00")],
});
const register = { run: run("r1", "2026-11", "disbursed"), lines: [regLine(asha, "100000.00", "96800.00"), regLine(ravi, "50000.00", "46800.00")] };
const cost = (headcount: number, gross: string, pf: string, other: string, total: string) => ({ headcount, gross, employerPf: pf, employerOther: other, cost: total });
const departmentCost = {
  period: "2026-11",
  runs: 1,
  totals: cost(2, "150000.00", "6500.00", "0.00", "156500.00"),
  departments: [
    { department: { id: "d1", name: "Engineering" }, ...cost(1, "100000.00", "3250.00", "0.00", "103250.00") },
    { department: null, ...cost(1, "50000.00", "3250.00", "0.00", "53250.00") },
  ],
};
const structure = {
  asOf: "2026-12-14",
  rows: [
    { employee: asha, department: "Engineering", branch: "Head office", effectiveFrom: "2026-04-01", annualCtc: "1200000.00", gross: "93333.00",
      items: [item("BASIC", "Basic", "earning", "50000.00"), item("HRA", "House rent allowance", "earning", "25000.00"), item("SPECIAL", "Special allowance", "earning", "18333.00")] },
    { employee: ravi, department: null, branch: null, effectiveFrom: "2026-10-01", annualCtc: "600000.00", gross: "46667.00",
      items: [item("BASIC", "Basic", "earning", "25000.00"), item("SPECIAL", "Special allowance", "earning", "21667.00")] },
  ],
};
const month = (period: string, gross: string, net: string, tds: string) => ({
  period, gross, deductions: "3200.00", net, tds,
  items: [item("BASIC", "Basic", "earning", gross), item("EPF", "Employee provident fund", "deduction", "3000.00"), item("PT", "Professional tax", "deduction", "200.00")],
});
const gratuity = {
  asOf: "2026-12-14",
  rule: { effectiveFrom: "2025-11-21", source: "Code on Social Security 2020 s.53(1)-(3)", tag: "secondary", minYears: 5, ceiling: "2000000.00" },
  totals: { employees: 2, eligible: 1, accrued: "98077.00", payable: "69231.00" },
  rows: [
    { employee: asha, joiningDate: "2020-06-01", serviceYears: 6, serviceMonths: 6, wages: "20000.00", yearsCounted: 6, accrued: "69231.00", payable: "69231.00" },
    { employee: ravi, joiningDate: "2025-01-06", serviceYears: 1, serviceMonths: 11, wages: "25000.00", yearsCounted: 2, accrued: "28846.00", payable: "0.00" },
  ],
};
const declarations = {
  taxYear: 2026,
  cap80C: "150000.00",
  counts: { employees: 5, submitted: 2, oldRegime: 1, newRegime: 1 },
  totals: { declared: "200000.00", average80C: "120000.00" },
  rows: [
    { employee: asha, submittedAt: "2026-11-29T05:30:00Z", section80C: "120000.00", rentYearly: "300000.00", d80dd: "0.00", d80ddb: "0.00",
      d80e: "30000.00", d80g: "0.00", homeLoanInterest: "50000.00", declared: "200000.00" },
  ],
};
const ytd = { employee: asha, taxYear: 2026, months: [month("2026-10", "100000.00", "96800.00", "0.00"), month("2026-11", "100000.00", "96800.00", "0.00")] };

function api(over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/payroll/runs") return [200, { data: [run("r2", "2026-12", "computed"), run("r1", "2026-11", "disbursed"), run("r0", "2026-10", "approved")] }];
    if (c.url === "/payroll/runs/r1/register") return [200, register];
    if (c.url === "/payroll/reports/department-cost") return [200, departmentCost];
    if (c.url === "/payroll/reports/salary-structure") return [200, structure];
    if (c.url === "/payroll/reports/year-to-date/employees") return [200, { data: [asha, ravi] }];
    if (c.url === "/payroll/reports/year-to-date") return [200, ytd];
    if (c.url === "/payroll/reports/gratuity") return [200, gratuity];
    if (c.url === "/payroll/reports/tax-declarations") return [200, declarations];
    return [404];
  });
}

describe("PayrollReports", () => {
  beforeEach(() => {
    saved.files = [];
  });

  it("opens on the latest approved month's register, and exports it", async () => {
    const { container } = render(<PayrollReports api={api().api} canRuns canSalary={false} today="2026-12-14" />);
    const tabs = screen.getByRole("tablist", { name: "Payroll reports" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Salary register", "Cost by department", "Year to date"]);
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    expect((screen.getByLabelText("Month") as HTMLSelectElement).value).toBe("r1");
    expect(screen.getByText("Net pay").closest("div")!.textContent).toContain("₹1,43,600");
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(saved.files[0]!.name).toBe("payroll-register-2026-11.csv");
    expect(saved.files[0]!.text).toContain("Total (2 employees)");
  });

  it("says when no month is approved yet", async () => {
    render(<PayrollReports api={api((c) => (c.url === "/payroll/runs" ? [200, { data: [run("r2", "2026-12", "computed")] }] : undefined)).api} canRuns canSalary={false} today="2026-12-14" />);
    expect(await screen.findByText("No approved payroll yet")).toBeTruthy();
  });

  it("shows the cost by department of a month, highest first, and exports it", async () => {
    const { api: client, calls } = api();
    render(<PayrollReports api={client} canRuns canSalary={false} today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Cost by department" }));
    expect(await screen.findByRole("rowheader", { name: "Engineering" })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "No department" })).toBeTruthy();
    expect(calls.find((c) => c.url === "/payroll/reports/department-cost")?.search).toBe("?period=2026-11");
    expect(screen.getByText("Monthly cost to company").closest("div")!.textContent).toContain("₹1,56,500");
    expect(screen.getByText("Biggest department").closest("div")!.textContent).toContain("Engineering");
    expect(screen.getByText("Biggest department").closest("div")!.textContent).toContain("66% of payroll cost");

    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    const rows = saved.files[0]!.text.trimEnd().split("\r\n");
    expect(saved.files[0]!.name).toBe("payroll-department-cost-2026-11.csv");
    expect(rows[0]).toBe("Department,Headcount,Gross pay,Employer PF,Other employer contributions,Monthly cost");
    expect(rows[1]).toBe("Engineering,1,100000.00,3250.00,0.00,103250.00");
    expect(rows[3]).toBe("Total,2,150000.00,6500.00,0.00,156500.00");

    await userEvent.selectOptions(screen.getByLabelText("Month"), "2026-10");
    expect(calls.filter((c) => c.url === "/payroll/reports/department-cost").at(-1)?.search).toBe("?period=2026-10");
  });

  it("never shows or exports the last month's figures while the chosen month loads (Codex review)", async () => {
    let answer: (r: [number, unknown]) => void = () => {};
    const { api: client } = routedApi((c) => {
      if (c.url === "/payroll/runs") return [200, { data: [run("r1", "2026-11", "disbursed"), run("r0", "2026-10", "approved")] }];
      if (c.url === "/payroll/reports/department-cost" && c.search === "?period=2026-10") return new Promise((r) => (answer = r));
      if (c.url === "/payroll/reports/department-cost") return [200, departmentCost];
      return [404];
    });
    render(<PayrollReports api={client} canRuns canSalary={false} today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Cost by department" }));
    expect(await screen.findByRole("rowheader", { name: "Engineering" })).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Month"), "2026-10");
    expect(screen.queryByRole("rowheader", { name: "Engineering" })).toBeNull();
    expect((screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement).disabled).toBe(true);
    answer([200, { ...departmentCost, period: "2026-10", departments: [{ department: { id: "d2", name: "Sales" }, ...cost(2, "150000.00", "6500.00", "0.00", "156500.00") }] }]);
    expect(await screen.findByRole("rowheader", { name: "Sales" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("offers a retry when a report cannot be loaded", async () => {
    let fail = true;
    render(<PayrollReports api={api((c) => (c.url === "/payroll/reports/department-cost" && fail ? [500] : undefined)).api} canRuns canSalary={false} today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Cost by department" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load the report.");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("rowheader", { name: "Engineering" })).toBeTruthy();
  });

  it("shows one employee's year to date, month by month", async () => {
    const { api: client, calls } = api();
    render(<PayrollReports api={client} canRuns canSalary={false} today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Year to date" }));
    expect((await screen.findByLabelText("Employee") as HTMLSelectElement).value).toBe("e1");
    const table = await screen.findByRole("table", { name: /Year to date/ });
    expect(within(table).getByRole("columnheader", { name: "Oct 2026" })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "Nov 2026" })).toBeTruthy();
    expect(within(within(table).getByRole("rowheader", { name: "Basic" }).closest("tr")!).getByText("₹2,00,000")).toBeTruthy();
    expect(screen.getByText("Gross so far").closest("div")!.textContent).toContain("₹2,00,000");
    expect(calls.find((c) => c.url === "/payroll/reports/year-to-date")?.search).toBe("?employeeId=e1&taxYear=2026");

    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    const rows = saved.files[0]!.text.trimEnd().split("\r\n");
    expect(saved.files[0]!.name).toBe("payroll-year-to-date-ATS-000001-2026-27.csv");
    expect(rows[0]).toBe("Component,Kind,Oct 2026,Nov 2026,Total");
    expect(rows[1]).toBe("Basic,Earning,100000.00,100000.00,200000.00");
  });

  it("shows the salary structure to a salary reader only", async () => {
    render(<PayrollReports api={api().api} canRuns={false} canSalary today="2026-12-14" />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Salary structure", "Tax declarations", "Gratuity liability"]);
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    expect(screen.getByText("Average annual CTC").closest("div")!.textContent).toContain("₹9,00,000");
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    const rows = saved.files[0]!.text.trimEnd().split("\r\n");
    expect(rows[0]).toBe("Employee code,Employee,Department,Branch,Effective from,Annual CTC,Basic,House rent allowance,Special allowance,Monthly gross");
    expect(rows[2]).toBe("ATS-000002,Ravi S,,,2026-10-01,600000.00,25000.00,0.00,21667.00,46667.00");
  });

  it("shows the gratuity liability on provisional rules, for a chosen day, and exports it (IMP-103)", async () => {
    const { api: client, calls } = api();
    const { container } = render(<PayrollReports api={client} canRuns={false} canSalary today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Gratuity liability" }));
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    expect(screen.getByText("Accrued liability").closest("div")!.textContent).toContain("₹98,077");
    expect(screen.getByText("Payable on resignation").closest("div")!.textContent).toContain("₹69,231");
    expect(screen.getByText(/Provisional default/).textContent).toMatch(/not an actuarial valuation/);
    expect(screen.getByText(/Code on Social Security 2020 s\.53/)).toBeTruthy();
    const ravi = within(screen.getByRole("rowheader", { name: /Ravi S/ }).closest("tr")!);
    expect(ravi.getByText("1 y 11 m")).toBeTruthy();
    expect(ravi.getByText("Under 5 years")).toBeTruthy();
    expect(calls.find((c) => c.url === "/payroll/reports/gratuity")?.search).toBe("?asOf=2026-12-14");
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    const rows = saved.files[0]!.text.trimEnd().split("\r\n");
    expect(saved.files[0]!.name).toBe("payroll-gratuity-2026-12-14.csv");
    expect(rows[0]).toBe("Employee code,Employee,Joining date,Service years,Service months,Monthly wages,Years counted,Accrued liability,Payable on resignation");
    expect(rows[2]).toBe("ATS-000002,Ravi S,2025-01-06,1,11,25000.00,2,28846.00,0.00");
    expect(rows[3]).toBe("Total,,,,,,,98077.00,69231.00");

    const day = screen.getByLabelText("As of");
    await userEvent.clear(day);
    await userEvent.type(day, "2026-03-31");
    await userEvent.tab();
    expect(calls.filter((c) => c.url === "/payroll/reports/gratuity").at(-1)?.search).toBe("?asOf=2026-03-31");
  });

  it("keeps the As of field and the report on the same day when the company's today changes (Codex review)", async () => {
    const { api: client, calls } = api();
    const view = render(<PayrollReports api={client} canRuns={false} canSalary today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Gratuity liability" }));
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    view.rerender(<PayrollReports api={client} canRuns={false} canSalary today="2026-12-15" />);
    expect((screen.getByLabelText("As of") as HTMLInputElement).value).toBe("2026-12-15");
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/reports/gratuity").at(-1)?.search).toBe("?asOf=2026-12-15"));
  });

  it("shows the old-regime declarations payroll runs use, for a tax year, and exports them (IMP-107)", async () => {
    const { api: client, calls } = api();
    const { container } = render(<PayrollReports api={client} canRuns={false} canSalary today="2026-12-15" />);
    await userEvent.click(screen.getByRole("tab", { name: "Tax declarations" }));
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    expect(calls.find((c) => c.url === "/payroll/reports/tax-declarations")?.search).toBe("?taxYear=2026");
    expect(screen.getByText(/Declared amounts for Tax Year 2026–27, old-regime employees/)).toBeTruthy();
    expect(screen.getByText("Old-regime employees").closest("div")!.textContent).toContain("1 chose the new regime");
    expect(screen.getByText("Deductions declared").closest("div")!.textContent).toContain("₹2,00,000");
    expect(screen.getByText("Average 80C").closest("div")!.textContent).toContain("Limit ₹1,50,000");
    expect(screen.getByText("Submitted").closest("div")!.textContent).toContain("2 of 5 employees");
    const row = screen.getByRole("rowheader", { name: /Asha A/ }).closest("tr")!;
    expect(row.textContent).toContain("₹1,20,000");
    expect(row.textContent).toContain("₹3,00,000");
    expect(row.textContent).toContain("₹30,000");
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    const rows = saved.files[0]!.text.trimEnd().split("\r\n");
    expect(saved.files[0]!.name).toBe("payroll-tax-declarations-2026-27.csv");
    expect(rows[0]).toBe("Employee code,Employee,Submitted,80C declared,Rent paid (year),80DD,80DDB,80E,80G,Home loan interest,Deductions declared");
    expect(rows[1]).toBe("ATS-000001,Asha A,2026-11-29,120000.00,300000.00,0.00,0.00,30000.00,0.00,50000.00,200000.00");
    expect(rows[2]).toBe("Total (1 employee),,,120000.00,300000.00,0.00,0.00,30000.00,0.00,50000.00,200000.00");

    await userEvent.selectOptions(screen.getByLabelText("Tax year"), "2025");
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/reports/tax-declarations").at(-1)?.search).toBe("?taxYear=2025"));
  });

  it("says when no old-regime declaration is submitted", async () => {
    const none = { ...declarations, counts: { employees: 5, submitted: 1, oldRegime: 0, newRegime: 1 }, totals: { declared: "0.00", average80C: "0.00" }, rows: [] };
    render(<PayrollReports api={api((c) => (c.url === "/payroll/reports/tax-declarations" ? [200, none] : undefined)).api} canRuns={false} canSalary today="2026-12-15" />);
    await userEvent.click(screen.getByRole("tab", { name: "Tax declarations" }));
    expect(await screen.findByText("No old-regime declarations submitted")).toBeTruthy();
    expect(screen.getByText("Old-regime employees").closest("div")!.textContent).toContain("1 chose the new regime");
  });
});