// UX-D-023 (Payroll.dc.html .pr-meta L1008: "214 employees · 3 branches"): the run page's header
// says how many branches the run's people belong to, from PayrollRunDetail.counts.branches. The
// count is the API's; when it is not sent the header is as it was. Fictional data.
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { PayrollRunPage } from "./run";

const totals = (employees: number) => ({ employees, gross: "150000.00", deductions: "6400.00", net: "143600.00", employerContributions: "6500.00", held: 0, heldNet: "0.00" });
const run = (status: string, employees: number) => ({
  id: "r1", period: "2026-11", payDate: "2026-11-30", status, computedAt: status === "draft" ? null : "2026-11-27T08:00:00Z", computedBy: status === "draft" ? null : "Payroll",
  youComputed: false, approvedAt: null, approvedBy: null, disbursedAt: null, disbursedBy: null, totals: totals(employees),
});

function page({ status = "computed", employees = 214, branches }: { status?: string; employees?: number; branches?: number }) {
  const { api } = routedApi((c) => {
    if (c.url === "/payroll/runs/r1" && c.method === "GET")
      return [200, { ...run(status, employees), problems: [], inputsChanged: [], counts: { lop: 1, joiners: 0, leavers: 0, held: 0, noSalary: 0, variable: 1, ...(branches === undefined ? {} : { branches }) }, statutory: [] }];
    if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
    return [404];
  });
  return render(<PayrollRunPage api={api} runId="r1" canManage={false} canApprove={false} canExportReports={false} />);
}
/** The words of the header's metadata line (.pr-metas): the pay date, the employees and the branches. */
const meta = async () => (await screen.findByText(/^Pay date/)).parentElement!.textContent;

describe("the run page's header: employees and branches (UX-D-023)", () => {
  it("says how many branches the run covers, beside its employees", async () => {
    const { container } = page({ branches: 3 });
    expect(await meta()).toContain("214 employees · 3 branches");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says one branch, and none, as the API counts them", async () => {
    const one = page({ employees: 1, branches: 1 });
    expect(await meta()).toContain("1 employee · 1 branch");
    expect(await meta()).not.toContain("branches");
    one.unmount();
    // People with no position by the month's end add no branch.
    page({ employees: 2, branches: 0 });
    expect(await meta()).toContain("2 employees · 0 branches");
  });

  it("is as it was when the API sends no branch count", async () => {
    page({});
    const words = await meta();
    expect(words).toContain("214 employees");
    expect(words).not.toMatch(/branch/i);
    expect(words).not.toContain("214 employees ·");
  });

  it("shows neither before the run is computed", async () => {
    page({ status: "draft", employees: 0, branches: 0 });
    const words = await meta();
    expect(words).toContain("Pay date 30 Nov 2026");
    expect(words).not.toMatch(/employee|branch/i);
  });
});
