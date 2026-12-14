// The payroll journal (PAY-011, IMP-089): an approved run as one balanced accounting entry.
// Debits are the salary cost (each earning) and the employer's contributions; credits are
// what is owed: net pay to employees (held pay apart) and each statutory payable. The ledger
// names are provisional defaults. Built from the register, so it needs no new data.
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

import { journalCsv } from "./payroll-logic";
import { PayrollRunPage } from "./run";

const totals = { employees: 2, gross: "150000.00", deductions: "8613.00", net: "141387.00", employerContributions: "4875.00", held: 1, heldNet: "49587.00" };
const run = {
  id: "r1", period: "2026-11", payDate: "2026-11-30", status: "approved", computedAt: "2026-11-27T08:00:00Z", computedBy: "Payroll",
  youComputed: false, approvedAt: "2026-11-28T09:00:00Z", approvedBy: "Checker", disbursedAt: null, disbursedBy: null, totals,
};
const item = (code: string, name: string, kind: string, value: string) => ({ componentId: kind === "earning" ? `c-${code}` : null, code, name, kind, value });
const line = (over: Record<string, unknown>) => ({
  id: "l1", employee: { id: "e1", code: "ATS-000001", name: "Asha A" }, branch: null, periodDays: 30, paidDays: 30, lopDays: 0,
  gross: "100000.00", epf: "3000.00", esi: "0.00", pt: "200.00", lwf: "0.00", tds: "5000.00", otherDeductions: "0.00", deductions: "8200.00",
  net: "91800.00", held: false, flags: [], problem: null, taxable: "100000.00", projectedTaxable: "1200000.00",
  employer: { epf: "917.00", eps: "2083.00", edli: "125.00", pfAdmin: "125.00", esi: "0.00", lwf: "0.00" },
  items: [item("BASIC", "Basic", "earning", "60000.00"), item("SPECIAL", "Special allowance", "earning", "40000.00")],
  ...over,
});
const register = {
  run,
  lines: [
    line({}),
    line({
      id: "l2", employee: { id: "e2", code: "ATS-000002", name: "Ravi S" }, gross: "50000.00", epf: "0.00", esi: "375.00", pt: "0.00",
      lwf: "0.00", tds: "0.00", otherDeductions: "38.00", deductions: "413.00", net: "49587.00", held: true,
      employer: { epf: "0.00", eps: "0.00", edli: "0.00", pfAdmin: "0.00", esi: "1625.00", lwf: "0.00" },
      items: [item("BASIC", "Basic", "earning", "30000.00"), item("SPECIAL", "Special allowance", "earning", "15000.00"), item("BONUS", "Spot award", "earning", "5000.00")],
    }),
  ],
};

describe("journalCsv", () => {
  it("debits the cost, credits what is owed, and balances", () => {
    const rows = journalCsv(register as never).trimEnd().split("\r\n");
    expect(rows).toEqual([
      "Date,Voucher,Ledger,Debit,Credit,Narration",
      "2026-11-30,PAYROLL-2026-11,Salaries and wages: Basic,90000.00,,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,Salaries and wages: Special allowance,55000.00,,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,Salaries and wages: Spot award,5000.00,,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,Employer provident fund (EPF and EPS),3000.00,,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,Employer EDLI contribution,125.00,,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,PF administration charges,125.00,,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,Employer ESI contribution,1625.00,,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,Net salaries payable,,91800.00,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,Held salaries payable,,49587.00,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,Provident fund payable,,6250.00,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,ESI payable,,2000.00,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,Professional tax payable,,200.00,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,TDS payable,,5000.00,Payroll for November 2026",
      "2026-11-30,PAYROLL-2026-11,Other deductions recovered,,38.00,Payroll for November 2026",
      ",,Total,154875.00,154875.00,",
    ]);
  });

  it("refuses an entry that does not balance, which the register's own checks do not see", () => {
    const parts = { ...register, lines: [{ ...register.lines[0]!, otherDeductions: "10.00" }, register.lines[1]] };
    expect(() => journalCsv(parts as never)).toThrow(/does not balance/);
  });

  it("refuses a register that does not add up, as the register does", () => {
    const off = { ...register, run: { ...register.run, totals: { ...register.run.totals, gross: "1.00" } } };
    expect(() => journalCsv(off as never)).toThrow(/do not add up/);
  });
});

describe("the run page's journal button", () => {
  beforeEach(() => {
    saved.files = [];
  });

  const page = (status: string, reply: [number, unknown?]) => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/payroll/runs/r1" && c.method === "GET")
        return [200, { ...run, status, problems: [], inputsChanged: [], counts: { lop: 0, joiners: 0, leavers: 0, held: 1, noSalary: 0, variable: 1 }, statutory: [] }];
      if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
      if (c.url === "/payroll/runs/r1/register") return reply;
      return [404];
    });
    return { calls, ...render(<PayrollRunPage api={api} runId="r1" canManage={false} canApprove={false} />) };
  };

  it("downloads the journal of an approved run", async () => {
    const { container } = page("approved", [200, register]);
    await userEvent.click(await screen.findByRole("button", { name: "Journal (CSV download)" }));
    expect(saved.files).toHaveLength(1);
    expect(saved.files[0]?.name).toBe("payroll-journal-2026-11.csv");
    expect(saved.files[0]?.text.startsWith("Date,Voucher,Ledger,")).toBe(true);
    expect(await screen.findByText("Journal saved as payroll-journal-2026-11.csv.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is not offered before approval", async () => {
    page("computed", [409, { code: "not_approved" }]);
    expect(await screen.findByRole("heading", { name: "November 2026 payroll" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Journal/ })).toBeNull();
  });

  it("says nothing was exported when the journal cannot be built", async () => {
    page("approved", [200, { ...register, lines: [{ ...register.lines[0]!, otherDeductions: "10.00" }, register.lines[1]] }]);
    await userEvent.click(await screen.findByRole("button", { name: "Journal (CSV download)" }));
    expect(await screen.findByText("Nothing was exported. The journal could not be built from the register. Reload the page and try Journal again; if it happens again, tell your administrator.")).toBeTruthy();
    expect(saved.files).toHaveLength(0);
  });

  it("says nothing was exported when it fails", async () => {
    page("approved", [500]);
    await userEvent.click(await screen.findByRole("button", { name: "Journal (CSV download)" }));
    expect(await screen.findByText(/Nothing was exported/)).toBeTruthy();
    expect(saved.files).toHaveLength(0);
  });
});
