// The bank advice (PAY-011, IMP-088): an approved run's salary payments as a generic CSV for
// the bank's bulk upload (the bank's own format waits on BR-INT-001). Only run managers are
// offered it; the API decides whether their bank-detail access covers everyone paid (Q-28).
// A failure says nothing was exported and no file went to the bank, and the button stays.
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

import { bankAdviceCsv } from "./payroll-logic";
import { PayrollRunPage } from "./run";

const advice = {
  reference: "SAL-202611-0A1B2C3D",
  runId: "r1",
  period: "2026-11",
  payDate: "2026-11-30",
  createdAt: "2026-11-28T10:00:00Z",
  createdBy: "Pooja Payroll",
  count: 2,
  total: "141387.00",
  payments: [
    { employee: { id: "e1", code: "ATS-000001", name: "Asha A" }, accountHolderName: "Asha A", accountNumber: "000123456789", ifsc: "HDFC0001234", netPay: "91800.00" },
    { employee: { id: "e2", code: "ATS-000002", name: "Ravi S" }, accountHolderName: "=Ravi, S", accountNumber: "50100099887766", ifsc: "ICIC0000123", netPay: "49587.00" },
  ],
};

describe("bankAdviceCsv", () => {
  it("is one row a payment, account numbers in full, the holder's name made safe", () => {
    expect(bankAdviceCsv(advice as never).trimEnd().split("\r\n")).toEqual([
      "Batch reference,Payment date,Employee code,Beneficiary name,Account number,IFSC,Amount,Narration",
      "SAL-202611-0A1B2C3D,2026-11-30,ATS-000001,Asha A,000123456789,HDFC0001234,91800.00,Salary November 2026",
      `SAL-202611-0A1B2C3D,2026-11-30,ATS-000002,"'=Ravi, S",50100099887766,ICIC0000123,49587.00,Salary November 2026`,
    ]);
  });

  it("refuses a batch whose payments do not make its count and total", () => {
    expect(() => bankAdviceCsv({ ...advice, total: "141386.00" } as never)).toThrow(/does not add up/);
    expect(() => bankAdviceCsv({ ...advice, count: 3 } as never)).toThrow(/does not add up/);
  });
});

describe("the run page's bank advice button", () => {
  beforeEach(() => {
    saved.files = [];
  });

  const page = (status: string, canManage: boolean, reply: [number, unknown?]) => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/payroll/runs/r1" && c.method === "GET")
        return [200, {
          id: "r1", period: "2026-11", payDate: "2026-11-30", status, computedAt: "2026-11-27T08:00:00Z", computedBy: "Payroll", youComputed: false,
          approvedAt: status === "computed" ? null : "2026-11-28T09:00:00Z", approvedBy: status === "computed" ? null : "Checker", disbursedAt: null, disbursedBy: null,
          totals: { employees: 2, gross: "150000.00", deductions: "8613.00", net: "141387.00", employerContributions: "4875.00", held: 0, heldNet: "0.00" },
          problems: [], inputsChanged: [], counts: { lop: 0, joiners: 0, leavers: 0, held: 0, noSalary: 0, variable: 0 }, statutory: [],
        }];
      if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
      if (c.url === "/payroll/runs/r1/bank-advice" && c.method === "POST") return reply;
      return [404];
    });
    return { calls, ...render(<PayrollRunPage api={api} runId="r1" canManage={canManage} canApprove={false} />) };
  };

  it("exports the approved run's payments", async () => {
    const { container, calls } = page("approved", true, [200, advice]);
    await userEvent.click(await screen.findByRole("button", { name: "Bank advice (CSV download)" }));
    expect(calls.filter((c) => c.url === "/payroll/runs/r1/bank-advice")).toHaveLength(1);
    expect(saved.files).toHaveLength(1);
    expect(saved.files[0]?.name).toBe("payroll-bank-advice-2026-11.csv");
    expect(await screen.findByText("Bank advice saved as payroll-bank-advice-2026-11.csv: 2 payments, ₹1,41,387, batch SAL-202611-0A1B2C3D.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is offered only to run managers, once the run is approved", async () => {
    page("approved", false, [200, advice]);
    expect(await screen.findByRole("heading", { name: "November 2026 payroll" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bank advice/ })).toBeNull();
  });

  it("is not offered before approval", async () => {
    page("computed", true, [409, { code: "not_approved" }]);
    expect(await screen.findByRole("heading", { name: "November 2026 payroll" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bank advice/ })).toBeNull();
  });

  it("says why when bank-detail access does not cover everyone, and saves nothing", async () => {
    page("approved", true, [403, { code: "bank_scope" }]);
    await userEvent.click(await screen.findByRole("button", { name: "Bank advice (CSV download)" }));
    expect(await screen.findByText(/Bank advice wasn't generated\. Nothing was exported and no file was sent to the bank\. Your access to bank details does not cover everyone paid in this run/)).toBeTruthy();
    expect(saved.files).toHaveLength(0);
  });

  it("says when everyone is on hold, so there is nothing to pay yet (IMP-090)", async () => {
    page("approved", true, [409, { code: "all_held" }]);
    await userEvent.click(await screen.findByRole("button", { name: "Bank advice (CSV download)" }));
    expect(await screen.findByText(/Everyone due pay in this run is on hold\. Release a salary under This month's changes, then export\./)).toBeTruthy();
    expect(saved.files).toHaveLength(0);
  });

  it("offers a retry after a failure, which repeats the same batch", async () => {
    let tries = 0;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/payroll/runs/r1" && c.method === "GET")
        return [200, {
          id: "r1", period: "2026-11", payDate: "2026-11-30", status: "approved", computedAt: "2026-11-27T08:00:00Z", computedBy: "Payroll", youComputed: false,
          approvedAt: "2026-11-28T09:00:00Z", approvedBy: "Checker", disbursedAt: null, disbursedBy: null,
          totals: { employees: 2, gross: "150000.00", deductions: "8613.00", net: "141387.00", employerContributions: "4875.00", held: 0, heldNet: "0.00" },
          problems: [], inputsChanged: [], counts: { lop: 0, joiners: 0, leavers: 0, held: 0, noSalary: 0, variable: 0 }, statutory: [],
        }];
      if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
      if (c.url === "/payroll/runs/r1/bank-advice") return ++tries === 1 ? [503] : [200, advice];
      return [404];
    });
    render(<PayrollRunPage api={api} runId="r1" canManage canApprove={false} />);
    await userEvent.click(await screen.findByRole("button", { name: "Bank advice (CSV download)" }));
    expect(await screen.findByText(/Nothing was exported and no file was sent to the bank/)).toBeTruthy();
    expect(saved.files).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Bank advice (CSV download)" }));
    expect(await screen.findByText(/batch SAL-202611-0A1B2C3D/)).toBeTruthy();
    expect(saved.files).toHaveLength(1);
    expect(calls.filter((c) => c.url === "/payroll/runs/r1/bank-advice")).toHaveLength(2);
  });
});
