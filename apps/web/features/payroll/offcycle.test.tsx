// Off-cycle runs (PAY-005, IMP-092; the design's "Off-cycle" button on the run page): one-time
// pay outside the monthly run, named by payroll. Its inputs are one-time pay and holds; the
// people come from the payroll employee list, since an off-cycle run has no lines until
// someone is paid in it. It is not compared with last month. Payslips carry its name.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { PayrollRuns } from "./runs";
import { PayrollRunPage } from "./run";
import { MyPayroll, MyPayslips } from "./payslips";

const totals = { employees: 0, gross: "0.00", deductions: "0.00", net: "0.00", employerContributions: "0.00", held: 0, heldNet: "0.00", released: 0, releasedNet: "0.00" };
const runOf = (over: Record<string, unknown> = {}) => ({
  id: "oc1", kind: "off_cycle", label: "Diwali bonus", period: "2026-11", payDate: "2026-11-20", status: "draft", computedAt: null,
  computedBy: null, youComputed: false, approvedAt: null, approvedBy: null, disbursedAt: null, disbursedBy: null, totals,
  problems: [], inputsChanged: [], counts: { lop: 0, joiners: 0, leavers: 0, held: 0, noSalary: 0, variable: 0 }, statutory: [], ...over,
});
const regular = { ...runOf(), id: "r1", kind: "regular", label: null, payDate: "2026-11-30", status: "approved" };
const employee = (id: string, name: string, code: string, joiningDate: string, exitDate: string | null = null) => ({
  id, code, name, status: exitDate ? "exited" : "active", branch: "Chennai", joiningDate, exitDate, salary: null,
});

describe("opening an off-cycle run", () => {
  it("names the run and opens it as an off-cycle draft", async () => {
    push.mockClear();
    const { api, calls } = routedApi((c) => {
      if (c.url === "/payroll/runs" && c.method === "GET") return [200, { data: [regular] }];
      if (c.url === "/payroll/runs" && c.method === "POST") return [201, runOf()];
      return [404];
    });
    render(<PayrollRuns api={api} canManage today="2026-11-14" />);
    await userEvent.click(await screen.findByRole("button", { name: "Off-cycle run" }));
    const dialog = await screen.findByRole("dialog", { name: "Open an off-cycle run" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Open run" }));
    expect(await within(dialog).findByText("Name the run, in 3 to 80 characters.")).toBeTruthy();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await userEvent.type(within(dialog).getByLabelText("Name"), "Diwali bonus");
    expect((within(dialog).getByLabelText("Month") as HTMLInputElement).value).toBe("2026-11");
    await userEvent.click(within(dialog).getByRole("button", { name: "Open run" }));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ period: "2026-11", payDate: "2026-11-30", kind: "off_cycle", label: "Diwali bonus" });
    expect(push).toHaveBeenCalledWith("/payroll/runs/oc1");
  });

  it("lists an off-cycle run by its name, marked off-cycle", async () => {
    const { api } = routedApi((c) => (c.url === "/payroll/runs" ? [200, { data: [runOf(), regular] }] : [404]));
    const { container } = render(<PayrollRuns api={api} canManage={false} today="2026-11-14" />);
    const link = await screen.findByRole("link", { name: "Diwali bonus · November 2026" });
    expect(link.getAttribute("href")).toBe("/payroll/runs/oc1");
    expect(within(link.closest("tr")!).getByText("Off-cycle")).toBeTruthy();
    expect(screen.getByRole("link", { name: "November 2026" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Off-cycle run" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
});

function runPage(employees: () => [number, unknown?] = () => [200, { data: [employee("e1", "Asha A", "ATS-000001", "2024-01-01"), employee("e2", "Kiran K", "ATS-000002", "2024-01-01", "2026-10-31"), employee("e3", "Ravi R", "ATS-000003", "2026-12-01")] }]) {
  const { api, calls } = routedApi((c) => {
    if (c.url === "/payroll/runs/oc1" && c.method === "GET") return [200, runOf()];
    if (c.url === "/payroll/runs/oc1/lines") return [200, { data: [] }];
    if (c.url === "/payroll/runs/oc1/inputs") return [200, { variable: [], lossOfPay: [], holds: [], arrears: [] }];
    if (c.url === "/payroll/employees") return employees();
    if (c.url === "/payroll/components") return [200, { data: [{ id: "c1", code: "BONUS", name: "Bonus", kind: "earning", active: true }] }];
    if (c.url === "/payroll/runs/oc1/variable" && c.method === "POST") return [201, {}];
    return [404];
  });
  return { calls, ...render(<PayrollRunPage api={api} runId="oc1" canManage canApprove={false} />) };
}

describe("an off-cycle run", () => {
  it("is headed by its name and takes one-time pay and holds, not loss of pay or a comparison", async () => {
    const { container } = runPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Diwali bonus" })).toBeTruthy();
    expect(screen.getByText("Off-cycle · November 2026")).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: /One-time pay and holds/ }));
    const kinds = await screen.findByRole("group", { name: "Kind of change" });
    expect(within(kinds).getByRole("button", { name: /One-time pay/ })).toBeTruthy();
    expect(within(kinds).getByRole("button", { name: /On hold/ })).toBeTruthy();
    expect(within(kinds).queryByRole("button", { name: /Loss of pay/ })).toBeNull();
    expect(within(kinds).queryByRole("button", { name: /Variance/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("opens another off-cycle run for the same month from the run's header", async () => {
    runPage();
    await userEvent.click(await screen.findByRole("button", { name: "Off-cycle" }));
    const dialog = await screen.findByRole("dialog", { name: "Open an off-cycle run" });
    expect((within(dialog).getByLabelText("Month") as HTMLInputElement).value).toBe("2026-11");
    expect(screen.getByText("One-time pay and holds", { selector: "span, p, div" })).toBeTruthy();
  });
  it("picks from the people employed in the month, before anyone is computed", async () => {
    const { calls } = runPage();
    await userEvent.click(await screen.findByRole("tab", { name: /One-time pay and holds/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Add one-time pay" }));
    const dialog = await screen.findByRole("dialog", { name: "Add one-time pay" });
    const options = within(within(dialog).getByLabelText("Employee")).getAllByRole("option").map((o) => o.textContent);
    // Kiran left in October and Ravi joins in December.
    expect(options).toEqual(["Choose an employee", "Asha A · ATS-000001"]);
    await userEvent.selectOptions(within(dialog).getByLabelText("Employee"), "e1");
    await userEvent.selectOptions(await within(dialog).findByLabelText("Component"), "c1");
    await userEvent.type(within(dialog).getByLabelText("Amount (₹)"), "50000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ employeeId: "e1", componentId: "c1", value: "50000.00", note: null });
  });

  it("says why no one can be picked without access to the payroll employee list", async () => {
    runPage(() => [403, { type: "about:blank", title: "Forbidden", status: 403, code: "forbidden" }]);
    await userEvent.click(await screen.findByRole("tab", { name: /One-time pay and holds/ }));
    expect(await screen.findByText(/needs access to employee salaries/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Add one-time pay" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("payslips of an off-cycle run", () => {
  it("are named after the run", async () => {
    const slip = (lineId: string, kind: string, label: string | null, net: string) => ({
      lineId, kind, label, period: "2026-11", payDate: "2026-11-30", gross: net, deductions: "0.00", net, tds: "0.00", held: false,
    });
    const { api } = routedApi((c) =>
      c.url === "/me/payslips" ? [200, { data: [slip("l2", "off_cycle", "Diwali bonus", "50000.00"), slip("l1", "regular", null, "84800.00")] }] : [404],
    );
    const { unmount } = render(<MyPayroll api={api} />);
    expect(await screen.findByText("Diwali bonus · November 2026 · net pay")).toBeTruthy();
    unmount();
    // UX-D-001: the Payslips tab's library.
    render(<MyPayslips api={api} organization="Acube" />);
    const lib = await screen.findByRole("navigation", { name: "Payslips" });
    expect(within(lib).getByRole("link", { name: /^Diwali bonus · November 2026/ }).getAttribute("href")).toBe("/me/payroll/l2");
    expect(within(lib).getByRole("link", { name: /^November 2026/ })).toBeTruthy();
  });
});
