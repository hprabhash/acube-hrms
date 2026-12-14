// The salary register (PAY-010, IMP-087): an approved or paid run's lines as a CSV, one
// column per earning, the statutory deductions, net pay and the employer's contributions,
// with a total row that equals the run's totals. The run page offers it only once the run is
// approved, as the API does.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

const saved = vi.hoisted(() => ({ files: [] as { name: string; text: string }[] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/reports/reports-client", async (original) => ({
  ...(await original<typeof import("@/features/reports/reports-client")>()),
  download: (name: string, text: string) => saved.files.push({ name, text }),
}));

import { registerCsv } from "./payroll-logic";
import { PayrollRunPage } from "./run";

const totals = { employees: 2, gross: "150000.00", deductions: "6400.00", net: "143600.00", employerContributions: "6500.00", held: 1, heldNet: "46800.00" };
const run = (status: string) => ({
  id: "r1", period: "2026-11", payDate: "2026-11-30", status, computedAt: "2026-11-27T08:00:00Z", computedBy: "Payroll",
  youComputed: false, approvedAt: status === "computed" ? null : "2026-11-28T09:00:00Z", approvedBy: status === "computed" ? null : "Checker",
  disbursedAt: null, disbursedBy: null, totals,
});
const employer = { epf: "917.00", eps: "2083.00", edli: "125.00", pfAdmin: "125.00", esi: "0.00", lwf: "0.00" };
const item = (code: string, name: string, kind: string, value: string) => ({ componentId: kind === "earning" ? `c-${code}` : null, code, name, kind, value });
const line = (over: Record<string, unknown>) => ({
  id: "l1", employee: { id: "e1", code: "ATS-000001", name: "Asha A" }, branch: "Chennai, head office", periodDays: 30, paidDays: 30, lopDays: 0,
  gross: "100000.00", epf: "3000.00", esi: "0.00", pt: "200.00", lwf: "0.00", tds: "0.00", otherDeductions: "0.00", deductions: "3200.00",
  net: "96800.00", held: false, flags: [], problem: null, taxable: "100000.00", projectedTaxable: "500000.00", employer,
  items: [item("BASIC", "Basic", "earning", "40000.00"), item("HRA", "House rent allowance", "earning", "20000.00"),
    item("SPECIAL", "Special allowance", "earning", "40000.00"), item("EPF", "Employee provident fund", "deduction", "3000.00"),
    item("PT", "Professional tax", "deduction", "200.00")],
  ...over,
});
const register = {
  run: run("approved"),
  lines: [
    line({}),
    // Pavithra: half the pay, held, and a one-time bonus Asha does not have.
    line({ id: "l2", employee: { id: "e2", code: "ATS-000077", name: "=SUM(A1) Pavithra" }, branch: null, paidDays: 28.5, lopDays: 1.5,
      gross: "50000.00", net: "46800.00", held: true,
      items: [item("BASIC", "Basic", "earning", "20000.00"), item("HRA", "House rent allowance", "earning", "10000.00"),
        item("SPECIAL", "Special allowance", "earning", "15000.00"), item("BONUS", "Spot award", "earning", "5000.00"),
        item("EPF", "Employee provident fund", "deduction", "3000.00"), item("PT", "Professional tax", "deduction", "200.00")] }),
  ],
};

describe("registerCsv", () => {
  it("has a column per earning, the deductions and employer's share, and a total row equal to the run", () => {
    const rows = registerCsv(register as never).trimEnd().split("\r\n");
    expect(rows[0]).toBe(
      "Employee code,Employee,Branch,Paid days,Loss-of-pay days,Basic,House rent allowance,Special allowance,Spot award," +
        "Gross earnings,Employee PF,Employee ESI,Professional tax,Employee LWF,TDS,Other deductions,Total deductions,Net pay,Held," +
        "Employer EPF,EPS,EDLI,PF admin,Employer ESI,Employer LWF",
    );
    expect(rows[1]).toBe(
      'ATS-000001,Asha A,"Chennai, head office",30,0,40000.00,20000.00,40000.00,0.00,100000.00,3000.00,0.00,200.00,0.00,0.00,0.00,3200.00,96800.00,No,917.00,2083.00,125.00,125.00,0.00,0.00',
    );
    // A name that looks like a formula is defused; no branch is an empty cell.
    expect(rows[2]).toBe(
      "ATS-000077,'=SUM(A1) Pavithra,,28.5,1.5,20000.00,10000.00,15000.00,5000.00,50000.00,3000.00,0.00,200.00,0.00,0.00,0.00,3200.00,46800.00,Yes,917.00,2083.00,125.00,125.00,0.00,0.00",
    );
    expect(rows[3]).toBe(
      "Total (2 employees),,,,,60000.00,30000.00,55000.00,5000.00,150000.00,6000.00,0.00,400.00,0.00,0.00,0.00,6400.00,143600.00,1,1834.00,4166.00,250.00,250.00,0.00,0.00",
    );
    expect(rows).toHaveLength(4);
  });

  it("refuses a line whose earnings do not make its gross, or whose deductions and net do not", () => {
    const short = { ...register, lines: [register.lines[0], { ...register.lines[1], items: register.lines[1]!.items.filter((i) => i.code !== "BONUS") }] };
    expect(() => registerCsv(short as never)).toThrow(/ATS-000077/);
    const odd = { ...register, lines: [{ ...register.lines[0]!, deductions: "3100.00" }, register.lines[1]] };
    expect(() => registerCsv(odd as never)).toThrow(/ATS-000001/);
  });

  it("adds an earning that appears twice on one line into its one column", () => {
    const twice = item("SPECIAL", "Special allowance", "earning", "20000.00");
    const split = { ...register, lines: [{ ...register.lines[0]!, items: [...register.lines[0]!.items.filter((i) => i.code !== "SPECIAL"), twice, twice] }, register.lines[1]] };
    expect(registerCsv(split as never).split("\r\n")[1]).toContain(",40000.00,20000.00,40000.00,0.00,100000.00,");
  });

  it("refuses a register whose lines do not add up to the run's totals", () => {
    const off = { ...register, run: { ...register.run, totals: { ...totals, net: "143599.00" } } };
    expect(() => registerCsv(off as never)).toThrow(/do not add up/);
  });
});

describe("the run page's register button", () => {
  beforeEach(() => {
    saved.files = [];
  });

  const page = (status: string, reply: [number, unknown?]) => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/payroll/runs/r1" && c.method === "GET")
        return [200, { ...run(status), problems: [], inputsChanged: [], counts: { lop: 1, joiners: 0, leavers: 0, held: 1, noSalary: 0, variable: 1 }, statutory: [] }];
      if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
      if (c.url === "/payroll/runs/r1/register") return reply;
      return [404];
    });
    return { calls, ...render(<PayrollRunPage api={api} runId="r1" canManage={false} canApprove={false} />) };
  };

  it("downloads the register of an approved run", async () => {
    const { container, calls } = page("approved", [200, register]);
    await userEvent.click(await screen.findByRole("button", { name: "Register (CSV download)" }));
    expect(calls.some((c) => c.url === "/payroll/runs/r1/register" && c.method === "GET")).toBe(true);
    expect(saved.files).toHaveLength(1);
    expect(saved.files[0]?.name).toBe("payroll-register-2026-11.csv");
    expect(saved.files[0]?.text.startsWith("Employee code,")).toBe(true);
    expect(await screen.findByText("Register saved as payroll-register-2026-11.csv.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is not offered before approval", async () => {
    page("computed", [409, { code: "not_approved" }]);
    expect(await screen.findByRole("heading", { name: "November 2026 payroll" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Register/ })).toBeNull();
  });

  it("says why when the API refuses, and saves nothing", async () => {
    page("approved", [409, { code: "not_approved" }]);
    await userEvent.click(await screen.findByRole("button", { name: "Register (CSV download)" }));
    expect(await screen.findByText("The register is ready once the run is approved.")).toBeTruthy();
    expect(saved.files).toHaveLength(0);
  });

  it("says so when the figures do not add up, and saves nothing", async () => {
    page("approved", [200, { ...register, run: { ...register.run, totals: { ...totals, gross: "1.00" } } }]);
    await userEvent.click(await screen.findByRole("button", { name: "Register (CSV download)" }));
    expect(await screen.findByText(/The register's lines do not add up to the run's totals/)).toBeTruthy();
    expect(saved.files).toHaveLength(0);
  });
});
