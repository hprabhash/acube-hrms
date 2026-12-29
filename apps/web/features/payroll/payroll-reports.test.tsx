// Payroll reports (PAY-010, IMP-102; PayrollReports.dc.html): the salary register of any
// approved month, cost by department, salary structure and an employee's year to date, each
// with KPIs, a table and a CSV export; tabs follow the reader's permissions. The CSV files are
// made by the API (D-08, Z-09b3b): their columns are checked in internal/payroll/payroll_csv_test.go.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

import { Kpi, Kpis, PayrollReports } from "./payroll-reports";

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
  covered: true,
  rules: "central",
  rule: { effectiveFrom: "2025-11-21", source: "Code on Social Security 2020 s.53(1)-(3)", tag: "secondary", minYears: 5, fixedTermMinYears: 1, ceiling: "2000000.00" },
  totals: { employees: 3, eligible: 2, accrued: "112500.00", payable: "83654.00" },
  rows: [
    { employee: asha, employmentType: "full_time", joiningDate: "2020-06-01", serviceYears: 6, serviceMonths: 6, wages: "20000.00", yearsCounted: 6, accrued: "69231.00", payable: "69231.00" },
    { employee: ravi, employmentType: "full_time", joiningDate: "2025-01-06", serviceYears: 1, serviceMonths: 11, wages: "25000.00", yearsCounted: 2, accrued: "28846.00", payable: "0.00" },
    { employee: { id: "e-k", code: "ATS-000701", name: "Kiran R" }, employmentType: "fixed_term", joiningDate: "2025-09-01", serviceYears: 1, serviceMonths: 3,
      wages: "25000.00", yearsCounted: 1, accrued: "14423.00", payable: "14423.00" },
  ],
};
const declarations = {
  taxYear: 2026,
  cap80C: "150000.00",
  counts: { employees: 5, submitted: 2, oldRegime: 1, newRegime: 1, proofs: 8, proofsVerified: 5 },
  totals: { declared: "200000.00", average80C: "120000.00" },
  rows: [
    { employee: asha, submittedAt: "2026-11-29T05:30:00Z", section80C: "120000.00", rentYearly: "300000.00", d80dd: "0.00", d80ddb: "0.00",
      d80e: "30000.00", d80g: "0.00", d80dSelf: "25000.00", d80dParents: "0.00", nps: "0.00", homeLoanInterest: "50000.00", declared: "225000.00" },
  ],
};
const ytd = { employee: asha, taxYear: 2026, months: [month("2026-10", "100000.00", "96800.00", "0.00"), month("2026-11", "100000.00", "96800.00", "0.00")] };

function api(over: (c: Call) => [number, unknown?] | undefined = () => undefined, hold?: (c: Call) => Promise<void> | undefined) {
  return routedApi(async (c): Promise<[number, unknown?]> => {
    await hold?.(c);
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
    if (c.url === "/payroll/reports/exports" && c.method === "POST")
      return [200, { exportId: "x1", fileId: "f1", fileName: "payroll.csv", rows: 3, expiresAt: "2026-12-21T09:00:00Z" }];
    if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/f1", expiresAt: "2026-12-20T09:05:00Z" }];
    return [404];
  });
}

/** Export CSV asks the API for the table on screen and says the file is private. */
async function exported(calls: Call[], body: unknown) {
  await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
  expect(await screen.findByText("Exported 3 rows. Only you can download it; it is deleted after 24 hours.")).toBeTruthy();
  expect(calls.filter((c) => c.url === "/payroll/reports/exports").at(-1)?.body).toEqual(body);
}

describe("PayrollReports", () => {
  it("opens on the latest approved month's register, and exports it", async () => {
    const { api: client, calls } = api();
    const { container } = render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns canSalary={false} today="2026-12-14" />);
    const tabs = screen.getByRole("tablist", { name: "Payroll reports" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Salary register", "Cost by department", "Year to date"]);
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    // UX-D-031: the month is the design's segment; the latest approved month (run r1) is chosen.
    const months = screen.getByRole("radiogroup", { name: "Month" });
    expect(within(months).getAllByRole("radio").map((r) => `${r.textContent}:${r.getAttribute("aria-checked")}`)).toEqual(["Oct 2026:false", "Nov 2026:true"]);
    expect(screen.queryByLabelText("Earlier months")).toBeNull();
    expect(screen.getByText("Net pay").closest("div")!.textContent).toContain("₹1,43,600");
    expect(await axeViolations(container)).toEqual([]);

    await exported(calls, { report: "register", runId: "r1" });
  });

  it("draws the report's figures inside its context card, holding their place while it is read (UX-D-031)", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const { api: client } = api(undefined, (c) => (c.url === "/payroll/runs/r1/register" ? gate : undefined));
    render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns canSalary={false} today="2026-12-14" />);
    const ctx = await screen.findByRole("region", { name: "Salary register options" });
    expect(ctx.querySelector("[aria-hidden='true'] .min-h-\\[74px\\]")).toBeTruthy();
    expect(within(ctx).queryByRole("region", { name: "Register figures" })).toBeNull();
    release();
    const figures = await within(ctx).findByRole("region", { name: "Register figures" });
    expect(within(figures).getByText("Net pay").parentElement!.textContent).toContain("₹1,43,600");
    expect(ctx.querySelector("[aria-hidden='true'] .min-h-\\[74px\\]")).toBeNull();
  });

  it("exports the table as Excel or PDF too, Excel first as the design draws it (UX-D-031)", async () => {
    const { api: client, calls } = api();
    render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns canSalary={false} today="2026-12-14" />);
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    const bar = screen.getByRole("group", { name: "Export" });
    expect(within(bar).getAllByRole("button").map((b) => b.textContent)).toEqual(["Export CSV", "Export Excel", "Export PDF"]);
    await userEvent.click(within(bar).getByRole("button", { name: "Export Excel" }));
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/reports/exports").at(-1)?.body).toEqual({ report: "register", runId: "r1", format: "xlsx" }));
    await userEvent.click(within(bar).getByRole("button", { name: "Export PDF" }));
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/reports/exports").at(-1)?.body).toEqual({ report: "register", runId: "r1", format: "pdf" }));
  });

  // UX-D-030, UX-D-031 (PayrollReports.dc.html L2328, L1082-1090): the tabs in the header card, and
  // the report's context card with its title, description, filters and download.
  it("draws the tabs in the header card and the report's context card", async () => {
    render(<PayrollReports canExport openUrl={() => {}} api={api().api} canRuns canSalary={false} today="2026-12-14" />);
    const title = screen.getByRole("heading", { level: 1, name: "Payroll reports" });
    const card = title.closest("div.rounded-\\[14px\\]") as HTMLElement;
    expect(within(card).getByRole("tablist", { name: "Payroll reports" })).toBeTruthy();
    const ctx = await screen.findByRole("region", { name: "Salary register options" });
    expect(within(ctx).getByRole("heading", { level: 2, name: "Salary register" })).toBeTruthy();
    expect(within(ctx).getByText("Each employee's pay in an approved payroll month.")).toBeTruthy();
    expect(await within(ctx).findByRole("radiogroup", { name: "Month" })).toBeTruthy();
  });

  it("offers no export without the payroll reports export permission", async () => {
    render(<PayrollReports api={api().api} canRuns canSalary={false} today="2026-12-14" />);
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
  });

  it("says when no month is approved yet", async () => {
    render(<PayrollReports canExport openUrl={() => {}} api={api((c) => (c.url === "/payroll/runs" ? [200, { data: [run("r2", "2026-12", "computed")] }] : undefined)).api} canRuns canSalary={false} today="2026-12-14" />);
    expect(await screen.findByText("No approved payroll yet")).toBeTruthy();
  });

  it("shows the cost by department of a month, highest first, and exports it", async () => {
    const { api: client, calls } = api();
    render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns canSalary={false} today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Cost by department" }));
    expect(await screen.findByRole("rowheader", { name: "Engineering" })).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "No department" })).toBeTruthy();
    expect(calls.find((c) => c.url === "/payroll/reports/department-cost")?.search).toBe("?period=2026-11");
    expect(screen.getByText("Monthly cost to company").closest("div")!.textContent).toContain("₹1,56,500");
    expect(screen.getByText("Biggest department").closest("div")!.textContent).toContain("Engineering");
    expect(screen.getByText("Biggest department").closest("div")!.textContent).toContain("66% of payroll cost");

    await exported(calls, { report: "department_cost", period: "2026-11" });

    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Month" })).getByRole("radio", { name: "Oct 2026" }));
    expect(calls.filter((c) => c.url === "/payroll/reports/department-cost").at(-1)?.search).toBe("?period=2026-10");
  });

  // UX-D-031 (PayrollReports.dc.html L850-852, L1086): the month is a segment of radios, the four
  // latest approved months with the newest last; earlier months stay reachable in a select.
  describe("the month segment (UX-D-031)", () => {
    const six = ["2026-11", "2026-10", "2026-09", "2026-08", "2026-07", "2026-06"].map((p, i) => run(`m${i}`, p, "disbursed"));
    const many = () =>
      api((c) => {
        if (c.url === "/payroll/runs") return [200, { data: six }];
        if (c.url === "/payroll/reports/department-cost") return [200, { ...departmentCost, period: c.search.slice("?period=".length) }];
        return c.url.endsWith("/register") ? [200, { ...register, run: six.find((r) => c.url === `/payroll/runs/${r.id}/register`)! }] : undefined;
      });
    const radios = () => within(screen.getByRole("radiogroup", { name: "Month" })).getAllByRole("radio");
    const checked = () => radios().filter((r) => r.getAttribute("aria-checked") === "true").map((r) => r.textContent);

    it("moves along the months with the arrow keys, loading the month it lands on", async () => {
      const { api: client, calls } = api();
      const user = userEvent.setup();
      render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns canSalary={false} today="2026-12-14" />);
      await user.click(screen.getByRole("tab", { name: "Cost by department" }));
      expect(await screen.findByRole("rowheader", { name: "Engineering" })).toBeTruthy();
      // One tab stop: the chosen month.
      expect(radios().map((r) => r.tabIndex)).toEqual([-1, 0]);
      radios()[1]!.focus();
      await user.keyboard("{ArrowLeft}");
      expect(checked()).toEqual(["Oct 2026"]);
      expect(document.activeElement).toBe(radios()[0]);
      expect(calls.filter((c) => c.url === "/payroll/reports/department-cost").at(-1)?.search).toBe("?period=2026-10");
      await user.keyboard("{End}");
      expect(checked()).toEqual(["Nov 2026"]);
    });

    it("shows the four latest months and keeps the earlier ones in a select", async () => {
      const { api: client, calls } = many();
      const user = userEvent.setup();
      const { container } = render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns canSalary={false} today="2026-12-14" />);
      await user.click(screen.getByRole("tab", { name: "Cost by department" }));
      expect(await screen.findByRole("rowheader", { name: "Engineering" })).toBeTruthy();
      expect(radios().map((r) => r.textContent)).toEqual(["Aug 2026", "Sep 2026", "Oct 2026", "Nov 2026"]);
      expect(checked()).toEqual(["Nov 2026"]);
      const earlier = screen.getByLabelText("Earlier months") as HTMLSelectElement;
      expect(Array.from(earlier.options).map((o) => o.textContent)).toEqual(["Earlier", "Jul 2026", "Jun 2026"]);
      expect(earlier.value).toBe("");
      await user.selectOptions(earlier, "2026-06");
      expect(calls.filter((c) => c.url === "/payroll/reports/department-cost").at(-1)?.search).toBe("?period=2026-06");
      expect(checked()).toEqual([]);
      expect((screen.getByLabelText("Earlier months") as HTMLSelectElement).value).toBe("2026-06");
      expect(await screen.findByRole("rowheader", { name: "Engineering" })).toBeTruthy();
      expect(await axeViolations(container)).toEqual([]);
      // Back to a month in the segment: the select goes back to its prompt.
      await user.click(screen.getByRole("radio", { name: "Sep 2026" }));
      expect(checked()).toEqual(["Sep 2026"]);
      expect((screen.getByLabelText("Earlier months") as HTMLSelectElement).value).toBe("");
    });

    it("names an off-cycle run in the register's segment", async () => {
      const { api: client } = api((c) => {
        if (c.url === "/payroll/runs") return [200, { data: [run("r1", "2026-11", "disbursed"), run("rb", "2026-11", "disbursed", "Diwali bonus")] }];
        return undefined;
      });
      render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns canSalary={false} today="2026-12-14" />);
      expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
      expect(radios().map((r) => r.textContent).sort()).toEqual(["Diwali bonus · Nov 2026", "Nov 2026"]);
    });
  });

  it("never shows or exports the last month's figures while the chosen month loads (Codex review)", async () => {
    let answer: (r: [number, unknown]) => void = () => {};
    const { api: client } = routedApi((c) => {
      if (c.url === "/payroll/runs") return [200, { data: [run("r1", "2026-11", "disbursed"), run("r0", "2026-10", "approved")] }];
      if (c.url === "/payroll/reports/department-cost" && c.search === "?period=2026-10") return new Promise((r) => (answer = r));
      if (c.url === "/payroll/reports/department-cost") return [200, departmentCost];
      return [404];
    });
    render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns canSalary={false} today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Cost by department" }));
    expect(await screen.findByRole("rowheader", { name: "Engineering" })).toBeTruthy();
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Month" })).getByRole("radio", { name: "Oct 2026" }));
    expect(screen.queryByRole("rowheader", { name: "Engineering" })).toBeNull();
    expect((screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement).disabled).toBe(true);
    answer([200, { ...departmentCost, period: "2026-10", departments: [{ department: { id: "d2", name: "Sales" }, ...cost(2, "150000.00", "6500.00", "0.00", "156500.00") }] }]);
    expect(await screen.findByRole("rowheader", { name: "Sales" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Export CSV" }) as HTMLButtonElement).disabled).toBe(false);
  });
  it("offers a retry when a report cannot be loaded", async () => {
    let fail = true;
    render(<PayrollReports canExport openUrl={() => {}} api={api((c) => (c.url === "/payroll/reports/department-cost" && fail ? [500] : undefined)).api} canRuns canSalary={false} today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Cost by department" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't load the report.");
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("rowheader", { name: "Engineering" })).toBeTruthy();
  });

  it("shows one employee's year to date, month by month", async () => {
    const { api: client, calls } = api();
    render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns canSalary={false} today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Year to date" }));
    expect((await screen.findByLabelText("Employee") as HTMLSelectElement).value).toBe("e1");
    const table = await screen.findByRole("table", { name: /Year to date/ });
    expect(within(table).getByRole("columnheader", { name: "Oct 2026" })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: "Nov 2026" })).toBeTruthy();
    expect(within(within(table).getByRole("rowheader", { name: "Basic" }).closest("tr")!).getByText("₹2,00,000")).toBeTruthy();
    expect(screen.getByText("Gross so far").closest("div")!.textContent).toContain("₹2,00,000");
    expect(calls.find((c) => c.url === "/payroll/reports/year-to-date")?.search).toBe("?employeeId=e1&taxYear=2026");

    await exported(calls, { report: "year_to_date", employeeId: "e1", taxYear: 2026 });
  });

  it("shows the salary structure to a salary reader only", async () => {
    const { api: client, calls } = api();
    render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns={false} canSalary today="2026-12-14" />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Salary structure", "Tax declarations", "Gratuity liability"]);
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    expect(screen.getByText("Average annual CTC").closest("div")!.textContent).toContain("₹9,00,000");
    await exported(calls, { report: "salary_structure" });
  });

  it("says when Chapter V does not cover the company: the figures are contractual or voluntary only (Z-22b)", async () => {
    const { api: client } = api((c) => (c.url === "/payroll/reports/gratuity" ? [200, { ...gratuity, covered: false }] : undefined));
    render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns={false} canSalary today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Gratuity liability" }));
    expect((await screen.findByRole("note", { name: "Not covered by Chapter V" })).textContent).toContain(
      "The company is not covered by Chapter V of the Code on Social Security, so these figures are contractual or voluntary only.",
    );
  });

  it("shows the gratuity liability on provisional rules, for a chosen day, and exports it (IMP-103)", async () => {
    const { api: client, calls } = api();
    const { container } = render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns={false} canSalary today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Gratuity liability" }));
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    expect(screen.getByText("Accrued liability").closest("div")!.textContent).toContain("₹1,12,500");
    expect(screen.getByText("Payable on resignation").closest("div")!.textContent).toContain("₹83,654");
    expect(screen.getByText(/Provisional default/).textContent).toMatch(/not an actuarial valuation/);
    expect(screen.getByText(/Code on Social Security 2020 s\.53/)).toBeTruthy();
    const ravi = within(screen.getByRole("rowheader", { name: /Ravi S/ }).closest("tr")!);
    expect(ravi.getByText("1 y 11 m")).toBeTruthy();
    expect(ravi.getByText("Under 5 years")).toBeTruthy();
    expect(ravi.getByText("Permanent")).toBeTruthy();
    // A fixed term qualifies after one year and is paid pro rata (Z-22a).
    const kiran = within(screen.getByRole("rowheader", { name: /Kiran R/ }).closest("tr")!);
    expect(kiran.getByText("Fixed-term")).toBeTruthy();
    expect(kiran.queryByText(/^Under/)).toBeNull();
    expect(kiran.getAllByText("₹14,423").length).toBe(2);
    expect(screen.getByRole("columnheader", { name: "Type" })).toBeTruthy();
    expect(calls.find((c) => c.url === "/payroll/reports/gratuity")?.search).toBe("?asOf=2026-12-14");
    expect(await axeViolations(container)).toEqual([]);

    await exported(calls, { report: "gratuity", asOf: "2026-12-14" });

    const day = screen.getByLabelText("As of");
    await userEvent.clear(day);
    await userEvent.type(day, "2026-03-31");
    await userEvent.tab();
    expect(calls.filter((c) => c.url === "/payroll/reports/gratuity").at(-1)?.search).toBe("?asOf=2026-03-31");
  });

  it("keeps the As of field and the report on the same day when the company's today changes (Codex review)", async () => {
    const { api: client, calls } = api();
    const view = render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns={false} canSalary today="2026-12-14" />);
    await userEvent.click(screen.getByRole("tab", { name: "Gratuity liability" }));
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    view.rerender(<PayrollReports canExport openUrl={() => {}} api={client} canRuns={false} canSalary today="2026-12-15" />);
    expect((screen.getByLabelText("As of") as HTMLInputElement).value).toBe("2026-12-15");
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/reports/gratuity").at(-1)?.search).toBe("?asOf=2026-12-15"));
  });

  it("shows the old-regime declarations payroll runs use, for a tax year, and exports them (IMP-107)", async () => {
    const { api: client, calls } = api();
    const { container } = render(<PayrollReports canExport openUrl={() => {}} api={client} canRuns={false} canSalary today="2026-12-15" />);
    await userEvent.click(screen.getByRole("tab", { name: "Tax declarations" }));
    expect(await screen.findByRole("rowheader", { name: /Asha A/ })).toBeTruthy();
    expect(calls.find((c) => c.url === "/payroll/reports/tax-declarations")?.search).toBe("?taxYear=2026");
    expect(screen.getByText(/Declared amounts for Tax Year 2026–27, old-regime employees/)).toBeTruthy();
    expect(screen.getByText("Old-regime employees").closest("div")!.textContent).toContain("1 chose the new regime");
    expect(screen.getByText("Deductions declared").closest("div")!.textContent).toContain("₹2,00,000");
    expect(screen.getByText("Average 80C").closest("div")!.textContent).toContain("Limit ₹1,50,000");
    // PAY-010: the design's fourth figure is the share of proofs verified (was "Submitted", 2 of 5 employees).
    expect(screen.getByText("Proofs verified").closest("div")!.textContent).toContain("63%");
    expect(screen.getByText("Proofs verified").closest("div")!.textContent).toContain("5 of 8 proofs");
    const row = screen.getByRole("rowheader", { name: /Asha A/ }).closest("tr")!;
    expect(row.textContent).toContain("₹1,20,000");
    expect(row.textContent).toContain("₹3,00,000");
    expect(row.textContent).toContain("₹30,000");
    // Z-21: health insurance and NPS have their own columns.
    expect(screen.getByRole("columnheader", { name: "80D self and family" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "80D parents" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "NPS 80CCD(1B)" })).toBeTruthy();
    expect(row.textContent).toContain("₹25,000");
    expect(await axeViolations(container)).toEqual([]);

    await exported(calls, { report: "tax_declarations", taxYear: 2026 });

    await userEvent.selectOptions(screen.getByLabelText("Tax year"), "2025");
    await waitFor(() => expect(calls.filter((c) => c.url === "/payroll/reports/tax-declarations").at(-1)?.search).toBe("?taxYear=2025"));
  });

  it("says when no old-regime declaration is submitted", async () => {
    const none = { ...declarations, counts: { employees: 5, submitted: 1, oldRegime: 0, newRegime: 1, proofs: 0, proofsVerified: 0 }, totals: { declared: "0.00", average80C: "0.00" }, rows: [] };
    render(<PayrollReports canExport openUrl={() => {}} api={api((c) => (c.url === "/payroll/reports/tax-declarations" ? [200, none] : undefined)).api} canRuns={false} canSalary today="2026-12-15" />);
    await userEvent.click(screen.getByRole("tab", { name: "Tax declarations" }));
    expect(await screen.findByText("No old-regime declarations submitted")).toBeTruthy();
    expect(screen.getByText("Old-regime employees").closest("div")!.textContent).toContain("1 chose the new regime");
  });
});
// UX-D-035 (Main.dc.html .hk-stat L655-660, kpi() L1976): a stats strip draws each KPI with an icon
// tile in its tone (an amount is info, a count primary) and colours the line under a toned figure.
describe("Kpis as the design's stats strip", () => {
  it("gives each KPI a tone icon tile and the toned line", () => {
    render(
      <Kpis label="At a glance" stats>
        <Kpi label="Paid" value="₹1,000" detail="This month" />
        <Kpi label="Count" value={3} detail="People" />
        <Kpi label="Late" value={2} tone="error" detail="Overdue" />
      </Kpis>,
    );
    const strip = screen.getByRole("region", { name: "At a glance" });
    const tiles = strip.querySelectorAll("span[aria-hidden='true']");
    expect(tiles).toHaveLength(3);
    expect(tiles[0]!.className).toContain("bg-ac-info-soft");
    expect(tiles[1]!.className).toContain("bg-ac-primary-soft");
    expect(tiles[2]!.className).toContain("bg-ac-error-soft");
    expect(within(strip).getByText("Overdue").className).toContain("text-ac-error");
    expect(within(strip).getByText("People").className).toContain("text-ac-muted");
    expect(within(strip).getByText("₹1,000").className).toContain("font-bold");
  });

  it("keeps the plain KPI row, at the design's 700 weight, outside a strip", () => {
    render(
      <Kpis label="Plain">
        <Kpi label="Drafts" value={4} />
      </Kpis>,
    );
    const row = screen.getByRole("region", { name: "Plain" });
    expect(row.querySelector("span[aria-hidden='true']")).toBeNull();
    expect(within(row).getByText("4").className).toContain("font-bold");
  });
});
