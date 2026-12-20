// Arrears from back-dated salary revisions (PAY-005, IMP-093; the design's "Arrears" tab under
// "This month's changes"). Worked out by the API when a monthly run is computed; the page
// lists who is owed what for which months, and marks months of an earlier tax year, which can
// get relief. Nothing is entered by hand, so there is no add button; off-cycle runs have none.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { PayrollRunPage } from "./run";

const totals = { employees: 2, gross: "250000.00", deductions: "10000.00", net: "240000.00", employerContributions: "5000.00", held: 0, heldNet: "0.00", released: 0, releasedNet: "0.00" };
const runOf = (over: Record<string, unknown> = {}) => ({
  id: "r1", kind: "regular", label: null, period: "2026-11", payDate: "2026-11-30", status: "computed", computedAt: "2026-11-27T08:00:00Z",
  computedBy: "Payroll", youComputed: false, approvedAt: null, approvedBy: null, disbursedAt: null, disbursedBy: null, totals,
  problems: [], inputsChanged: [], counts: { lop: 0, joiners: 0, leavers: 0, held: 0, noSalary: 0, variable: 0 }, statutory: [], ...over,
});
const owed = [
  {
    employee: { id: "e1", code: "ATS-000001", name: "Asha A" }, effectiveFrom: "2026-09-01", recordedAt: "2026-11-28T05:30:00Z",
    months: [{ period: "2026-09", value: "2500.00" }, { period: "2026-10", value: "2500.00" }], value: "5000.00",
  },
  {
    employee: { id: "e2", code: "ATS-000002", name: "Lalitha S" }, effectiveFrom: "2026-02-01", recordedAt: "2026-11-04T06:00:00Z",
    months: [{ period: "2026-03", value: "4000.00" }, { period: "2026-04", value: "1250.50" }], value: "5250.50",
  },
];

function page({ run = runOf(), arrears = owed }: { run?: ReturnType<typeof runOf>; arrears?: unknown[] } = {}) {
  const { api } = routedApi((c) => {
    if (c.url === "/payroll/runs/r1" && c.method === "GET") return [200, run];
    if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
    if (c.url === "/payroll/runs/r1/inputs") return [200, { variable: [], lossOfPay: [], holds: [], arrears }];
    if (c.url === "/payroll/employees") return [200, { data: [] }];
    return [404];
  });
  return render(<PayrollRunPage api={api} runId="r1" canManage canApprove={false} />);
}

async function kinds() {
  await userEvent.click(await screen.findByRole("tab", { name: /This month's changes|One-time pay and holds/ }));
  return screen.findByRole("group", { name: "Kind of change" });
}

describe("arrears in a monthly run", () => {
  it("lists who is owed what, for which months, and which tax year they belong to", async () => {
    const { container } = page();
    const group = await kinds();
    const pills = within(group).getAllByRole("button").map((b) => b.textContent);
    expect(pills).toEqual(["One-time pay 0", "Arrears 2", "Loss of pay 0", "On hold 0", "Variance vs Oct"]);
    await userEvent.click(within(group).getByRole("button", { name: /Arrears/ }));
    const table = await screen.findByRole("table", { name: "Arrears" });
    const rows = within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
    expect(rows).toEqual([
      ["Asha A", "Saved 28 Nov 2026, effective 1 Sept 2026", "₹2,500 a month × 2 months (Sep 2026 to Oct 2026)", "₹5,000", "Same tax year"],
      ["Lalitha S", "Saved 4 Nov 2026, effective 1 Feb 2026", "Mar 2026 ₹4,000 · Apr 2026 ₹1,250.50", "₹5,250.50", "Earlier tax year · relief"],
    ]);
    expect(screen.getByText(/worked out when the run is computed/)).toBeTruthy();
    expect(screen.getByText(/relief under section 89/)).toBeTruthy();
    // Worked out, never entered by hand.
    expect(screen.queryByRole("button", { name: /^Add|^Record|^Hold a/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  // Z-23c (D-16 (3)): a back-dated decrease is recovered, at most half the net pay a month.
  it("shows a back-dated decrease as recovered, never as relief", async () => {
    page({
      arrears: [
        {
          employee: { id: "e3", code: "ATS-000003", name: "Ravi R" }, effectiveFrom: "2026-03-01", recordedAt: "2026-11-02T06:00:00Z",
          months: [{ period: "2026-03", value: "-1000.00" }], value: "-1000.00",
        },
      ],
    });
    const group = await kinds();
    await userEvent.click(within(group).getByRole("button", { name: /Arrears/ }));
    const table = await screen.findByRole("table", { name: "Arrears" });
    const cells = within(within(table).getAllByRole("row")[1]!).getAllByRole("cell").map((c) => c.textContent);
    expect(cells).toEqual(["Ravi R", "Saved 2 Nov 2026, effective 1 Mar 2026", "−₹1,000 recovered for Mar 2026", "−₹1,000", "Recovery"]);
    expect(screen.getByText(/at most half the net pay a month/)).toBeTruthy();
  });

  it("says when no one is owed arrears", async () => {
    page({ arrears: [] });
    const group = await kinds();
    await userEvent.click(within(group).getByRole("button", { name: /Arrears/ }));
    expect(await screen.findByText("No arrears this month")).toBeTruthy();
  });

  it("is not part of an off-cycle run", async () => {
    page({ run: runOf({ kind: "off_cycle", label: "Diwali bonus", status: "draft", computedAt: null, computedBy: null }), arrears: [] });
    const group = await kinds();
    expect(within(group).queryByRole("button", { name: /Arrears/ })).toBeNull();
  });
});
