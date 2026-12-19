// The bank advice (PAY-011, IMP-088): an approved run's salary payments as a generic CSV for
// the bank's bulk upload (the bank's own format waits on BR-INT-001). Only run managers holding
// payroll.bank_advice.export are offered it (D-08); the API decides whether their bank-detail
// access covers everyone paid (Q-28). The API makes the file (its CSV is tested in Go,
// TestAdviceCSV), a private export file opened through a short link. A failure says nothing was
// exported and no file went to the bank, and the button stays.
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
  fileName: "payroll-bank-advice-2026-11.csv",
  exportId: "x1",
  fileId: "f1",
  expiresAt: "2026-11-29T10:00:00Z",
};
const opened: string[] = [];
const openUrl = (u: string) => {
  opened.push(u);
};

describe("the run page's bank advice button", () => {
  beforeEach(() => {
    saved.files = [];
    opened.length = 0;
  });

  const page = (status: string, canManage: boolean, reply: [number, unknown?], canExport = canManage) => {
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
      if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/f1?sig=1", expiresAt: "2026-11-28T10:05:00Z" }];
      return [404];
    });
    return {
      calls,
      ...render(<PayrollRunPage api={api} runId="r1" canManage={canManage} canApprove={false} canExportBankAdvice={canExport} openUrl={openUrl} />),
    };
  };

  it("exports the approved run's payments", async () => {
    const { container, calls } = page("approved", true, [200, advice]);
    await userEvent.click(await screen.findByRole("button", { name: "Bank advice (CSV download)" }));
    expect(calls.filter((c) => c.url === "/payroll/runs/r1/bank-advice")).toHaveLength(1);
    expect(await screen.findByText("Bank advice saved as payroll-bank-advice-2026-11.csv: 2 payments, ₹1,41,387, batch SAL-202611-0A1B2C3D. Only you can download it; it is deleted after 24 hours.")).toBeTruthy();
    expect(opened).toEqual(["https://files.example/f1?sig=1"]);
    expect(saved.files).toHaveLength(0);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is offered only to run managers, once the run is approved", async () => {
    page("approved", false, [200, advice]);
    expect(await screen.findByRole("heading", { name: "November 2026 payroll" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bank advice/ })).toBeNull();
  });

  it("is not offered to a run manager without the bank advice export permission (D-08)", async () => {
    page("approved", true, [200, advice], false);
    expect(await screen.findByRole("heading", { name: "November 2026 payroll" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bank advice/ })).toBeNull();
  });

  it.each([
    [[409, { code: "export_running" }], /Another export is running in your company/],
    [[409, { code: "export_limit" }], /today's export limit/],
    [[422, { code: "validation_failed", errors: [{ pointer: "", code: "too_many_rows", message: "x" }] }], /more than 100,000 payments/],
  ] as [[number, unknown], RegExp][])("says why the export limits refused it (%j)", async (reply, words) => {
    page("approved", true, reply);
    await userEvent.click(await screen.findByRole("button", { name: "Bank advice (CSV download)" }));
    expect((await screen.findByText(/Bank advice wasn't generated/)).textContent).toMatch(words);
    expect(opened).toHaveLength(0);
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
    expect(opened).toHaveLength(0);
  });

  it("says when everyone is on hold, so there is nothing to pay yet (IMP-090)", async () => {
    page("approved", true, [409, { code: "all_held" }]);
    await userEvent.click(await screen.findByRole("button", { name: "Bank advice (CSV download)" }));
    expect(await screen.findByText(/Everyone due pay in this run is on hold\. Release a salary under This month's changes, then export\./)).toBeTruthy();
    expect(opened).toHaveLength(0);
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
      if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/f1?sig=1", expiresAt: "2026-11-28T10:05:00Z" }];
      return [404];
    });
    render(<PayrollRunPage api={api} runId="r1" canManage canApprove={false} canExportBankAdvice openUrl={openUrl} />);
    await userEvent.click(await screen.findByRole("button", { name: "Bank advice (CSV download)" }));
    expect(await screen.findByText(/Nothing was exported and no file was sent to the bank/)).toBeTruthy();
    expect(opened).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Bank advice (CSV download)" }));
    expect(await screen.findByText(/batch SAL-202611-0A1B2C3D/)).toBeTruthy();
    expect(opened).toHaveLength(1);
    expect(calls.filter((c) => c.url === "/payroll/runs/r1/bank-advice")).toHaveLength(2);
  });
});
