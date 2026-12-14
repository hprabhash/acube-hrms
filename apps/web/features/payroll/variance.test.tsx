// Comparing a run with the month before (PAY-005, IMP-091), the design's "Variance vs Oct"
// view. It shows both months' gross and the change, then each cause of the change with how
// many people it touched; the API splits the change, the page only shows it. A draft run is
// not compared, and a first month has nothing to compare with.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { PayrollRunPage } from "./run";

const runOf = (status: string) => ({
  id: "r1", period: "2026-11", payDate: "2026-11-30", status, computedAt: status === "draft" ? null : "2026-11-27T08:00:00Z",
  computedBy: status === "draft" ? null : "Payroll", youComputed: false, approvedAt: null, approvedBy: null, disbursedAt: null, disbursedBy: null,
  totals: { employees: 3, gross: "250000.00", deductions: "10000.00", net: "240000.00", employerContributions: "5000.00", held: 0, heldNet: "0.00", released: 0, releasedNet: "0.00" },
  problems: [], inputsChanged: [], counts: { lop: 1, joiners: 1, leavers: 0, held: 0, noSalary: 0, variable: 0 }, statutory: [],
});
const compared = {
  period: "2026-11",
  gross: "250000.00",
  previous: { period: "2026-10", gross: "225000.00" },
  change: "25000.00",
  categories: [
    { kind: "joiners", people: 1, value: "40000.00" },
    { kind: "revisions", people: 2, value: "10000.00" },
    { kind: "variable", people: 1, value: "-5000.00" },
    { kind: "arrears", people: 1, value: "2500.00" },
    { kind: "paid_days", people: 1, value: "-3333.50" },
    { kind: "leavers", people: 1, value: "-19166.50" },
  ],
};

function page({ status = "computed", variance = (): [number, unknown?] => [200, compared] } = {}) {
  const { api, calls } = routedApi((c) => {
    if (c.url === "/payroll/runs/r1" && c.method === "GET") return [200, runOf(status)];
    if (c.url === "/payroll/runs/r1/lines") return [200, { data: [] }];
    if (c.url === "/payroll/runs/r1/inputs") return [200, { variable: [], lossOfPay: [], holds: [], arrears: [] }];
    if (c.url === "/payroll/runs/r1/variance") return variance();
    return [404];
  });
  return { calls, ...render(<PayrollRunPage api={api} runId="r1" canManage canApprove={false} />) };
}

async function openVariance() {
  await userEvent.click(await screen.findByRole("tab", { name: /This month's changes/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Variance vs Oct" }));
}

describe("comparing a run with the month before", () => {
  it("shows both months, the change and each cause of it", async () => {
    const { calls, container } = page();
    await userEvent.click(await screen.findByRole("tab", { name: /This month's changes/ }));
    // Read (and audited) only when asked for.
    expect(calls.some((c) => c.url === "/payroll/runs/r1/variance")).toBe(false);
    await userEvent.click(await screen.findByRole("button", { name: "Variance vs Oct" }));
    const top = await screen.findByRole("list", { name: "Gross pay against October 2026" });
    expect(within(top).getByText("October gross").nextSibling?.textContent).toBe("₹2,25,000");
    expect(within(top).getByText("November gross").nextSibling?.textContent).toBe("₹2,50,000");
    expect(within(top).getByText("Change").nextSibling?.textContent).toBe("+ ₹25,000 (+11.1%)");

    const rows = within(screen.getByRole("table", { name: "Causes of the change" })).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell").map((c) => c.textContent))).toEqual([
      ["New joiners", "1 person", "", "+ ₹40,000"],
      ["Salary revisions", "2 people", "", "+ ₹10,000"],
      ["One-time pay", "1 person", "", "− ₹5,000"],
      ["Arrears", "1 person", "", "+ ₹2,500"],
      ["Loss of pay and part months", "1 person", "", "− ₹3,333.50"],
      ["Leavers", "1 person", "", "− ₹19,166.50"],
    ]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when there is no approved month before to compare with", async () => {
    page({ variance: () => [200, { period: "2026-11", gross: "250000.00", previous: null, change: null, categories: [] }] });
    await openVariance();
    expect(await screen.findByText("Nothing to compare with")).toBeTruthy();
    expect(screen.getByText("October 2026 has no approved payroll run.")).toBeTruthy();
  });

  it("asks for a computation before comparing a draft, without calling the API", async () => {
    const { calls } = page({ status: "draft" });
    await openVariance();
    expect(await screen.findByText("Compute the run to compare it with October 2026.")).toBeTruthy();
    expect(calls.some((c) => c.url === "/payroll/runs/r1/variance")).toBe(false);
  });

  it("offers a retry when the comparison cannot be loaded", async () => {
    let fail = true;
    page({ variance: () => (fail ? [500] : [200, compared]) });
    await openVariance();
    const retry = await screen.findByRole("button", { name: /Try again/ });
    fail = false;
    await userEvent.click(retry);
    expect(await screen.findByRole("table", { name: "Causes of the change" })).toBeTruthy();
  });
});
