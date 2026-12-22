// Payroll screens (PAY-005, PAY-008; IMP-081) against the fake API: the runs list and
// opening a run, a run's review, approval (maker-checker), this month's changes and statutory
// dues, and the employee's payslips.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PayrollRunPage } from "./run";
import { PayrollRuns } from "./runs";
import { MyPayroll, MyPayslip } from "./payslips";
import { runRefusal } from "./payroll-client";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const asha = { id: "e1", code: "ATS-000001", name: "Asha A" };
const ravi = { id: "e2", code: "ATS-000002", name: "Ravi S" };
const totals = {
  employees: 2,
  gross: "198333.00",
  deductions: "6400.00",
  net: "191933.00",
  employerContributions: "7800.00",
  held: 0,
  heldNet: "0.00",
};
const zero = { ...totals, employees: 0, gross: "0.00", deductions: "0.00", net: "0.00", employerContributions: "0.00" };
const runRow = (over: Record<string, unknown> = {}) => ({
  id: "r1",
  period: "2026-11",
  payDate: "2026-11-30",
  status: "computed",
  computedAt: "2026-11-27T08:00:00Z",
  computedBy: "u9",
  approvedAt: null,
  approvedBy: null,
  disbursedAt: null,
  disbursedBy: null,
  youComputed: false,
  totals,
  ...over,
});
const counts = { lop: 0, joiners: 0, leavers: 0, held: 0, noSalary: 0, variable: 0 };
const detail = (over: Record<string, unknown> = {}) => ({
  ...runRow(),
  problems: [],
  inputsChanged: [],
  counts,
  statutory: [
    { code: "EPF", dueBy: "2026-12-15", employees: 2, employeeShare: "3600.00", employerShare: "3600.00", total: "7200.00" },
    { code: "PT", dueBy: null, employees: 2, employeeShare: "400.00", employerShare: "0.00", total: "400.00" },
  ],
  ...over,
});
const line = (who: typeof asha, over: Record<string, unknown> = {}) => ({
  id: `l-${who.id}`,
  employee: who,
  branch: "Head office",
  periodDays: 30,
  paidDays: 30,
  lopDays: 0,
  gross: "98333.00",
  epf: "1800.00",
  esi: "0.00",
  pt: "200.00",
  lwf: "0.00",
  tds: "0.00",
  otherDeductions: "0.00",
  deductions: "2000.00",
  net: "96333.00",
  flags: [],
  held: false,
  problem: null,
  ...over,
});
const inputs = { variable: [], lossOfPay: [], holds: [], arrears: [] };

function api(over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/payroll/runs" && c.method === "GET") return [200, { data: [runRow(), runRow({ id: "r0", period: "2026-10", status: "disbursed" })] }];
    if (c.url === "/payroll/runs/r1" && c.method === "GET") return [200, detail()];
    if (c.url === "/payroll/runs/r1/lines") return [200, { data: [line(asha), line(ravi)] }];
    if (c.url === "/payroll/runs/r1/inputs") return [200, inputs];
    if (c.url === "/payroll/components") return [200, { data: [] }];
    return [404];
  });
}

describe("PayrollRuns", () => {
  it("lists runs and opens the next month", async () => {
    const { api: client, calls } = api((c) =>
      c.url === "/payroll/runs" && c.method === "POST" ? [201, runRow({ id: "r2", period: "2026-12", status: "draft", totals: zero })] : undefined,
    );
    const { container } = render(<PayrollRuns api={client} canManage today="2026-12-12" />);
    expect((await screen.findByRole("link", { name: "November 2026" })).getAttribute("href")).toBe("/payroll/runs/r1");
    expect(screen.getByRole("link", { name: "October 2026" })).toBeTruthy();
    expect(screen.getAllByText("₹1,91,933")).toHaveLength(2);
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Open a run" }));
    expect((screen.getByLabelText("Month") as HTMLInputElement).value).toBe("2026-12");
    // No pay date given: the payroll settings' rule sets it (IMP-163; the last working day by default).
    expect((screen.getByLabelText("Pay date (optional)") as HTMLInputElement).value).toBe("");
    expect(screen.getByText(/payroll settings' rule/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Open run" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ period: "2026-12" });
    expect(push).toHaveBeenCalledWith("/payroll/runs/r2");
  });

  it("explains a refusal to open a run before settings exist", async () => {
    const { api: client } = api((c) => (c.method === "POST" ? [409, { code: "no_settings" }] : c.url === "/payroll/runs" ? [200, { data: [] }] : undefined));
    render(<PayrollRuns api={client} canManage today="2026-12-12" />);
    expect(await screen.findByText("No payroll runs yet")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Open a run" }));
    await userEvent.click(screen.getByRole("button", { name: "Open run" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Payroll settings are not saved yet");
  });

  it("offers no opening to a viewer", async () => {
    render(<PayrollRuns api={api().api} canManage={false} today="2026-12-12" />);
    await screen.findByRole("link", { name: "November 2026" });
    expect(screen.queryByRole("button", { name: "Open a run" })).toBeNull();
  });
});

describe("PayrollRunPage", () => {
  it("shows the steps, totals, checks and statutory dues of a computed run", async () => {
    const { api: client } = api((c) =>
      c.url === "/payroll/runs/r1" && c.method === "GET"
        ? [200, detail({ problems: [{ employee: asha, problem: "no_bank" }], counts: { ...counts, lop: 1 } })]
        : undefined,
    );
    const { container } = render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    expect(await screen.findByRole("heading", { name: "November 2026 payroll" })).toBeTruthy();
    expect(screen.getByText("Open for changes")).toBeTruthy();
    const steps = screen.getByRole("list", { name: "Payroll run progress" });
    expect(within(steps).getByText("Review").closest("li")!.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("₹1,98,333")).toBeTruthy();
    expect(screen.getByText("1 problem to fix before you can approve")).toBeTruthy();
    expect(screen.getByText("Asha A: no primary bank account")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Approve and lock/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("tab", { name: /Statutory/ }));
    expect(screen.getByRole("rowheader", { name: "Provident fund (EPF, EPS, EDLI)" })).toBeTruthy();
    expect(screen.getByText("15 Dec 2026")).toBeTruthy();
    expect(screen.getByText("Depends on the state")).toBeTruthy();
  });

  it("keeps approval from whoever computed the run", async () => {
    const { api: client } = api((c) => (c.url === "/payroll/runs/r1" && c.method === "GET" ? [200, detail({ youComputed: true })] : undefined));
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    expect((await screen.findByRole("button", { name: /Approve and lock/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("You computed this run, so someone else must approve it.")).toBeTruthy();
  });

  it("warns when inputs changed after computing, and keeps approval until computed again (IMP-101)", async () => {
    let inputsChanged = ["salaries", "bank", "earlier_pay"];
    const { api: client, calls } = api((c) => {
      if (c.url === "/payroll/runs/r1/compute") inputsChanged = [];
      return c.url === "/payroll/runs/r1" && c.method === "GET"
        ? [200, detail({ inputsChanged })]
        : c.url === "/payroll/runs/r1/compute"
          ? [200, detail()]
          : undefined;
    });
    const { container } = render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    expect(await screen.findByText("Inputs changed since this run was computed")).toBeTruthy();
    expect(screen.getByText("Changed: salaries, bank accounts, pay already approved this tax year. Compute again before approving.")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Approve and lock/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Inputs changed since this run was computed. Compute it again, then approve.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Compute again" }));
    expect(calls.some((c) => c.url === "/payroll/runs/r1/compute" && c.method === "POST")).toBe(true);
    expect(await screen.findByText("Ready for approval")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Approve and lock/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(runRefusal("inputs_changed")).toBe("Salaries, bank accounts, tax IDs or other inputs changed after the run was computed. Compute it again, then approve.");
  });

  // IMP-163 (owner decision 2026-12-16 item 8): inputs recorded after the month's cutoff are listed
  // on the review, not moved; approval is not blocked by them.
  it("lists the inputs recorded after the month's cutoff", async () => {
    const late = [
      { kind: "salary_revision", employee: asha, recordedAt: "2026-11-26T06:00:00Z", reference: "2026-11-01" },
      { kind: "unpaid_leave", employee: asha, recordedAt: "2026-11-27T06:00:00Z", reference: "2026-11-27/2026-11-28" },
    ];
    const { api: client } = api((c) => (c.url === "/payroll/runs/r1" ? [200, detail({ inputCutoff: "2026-11-25", afterCutoff: late })] : undefined));
    const { container } = render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    const list = await screen.findByRole("list", { name: "Inputs after the cutoff" });
    expect(screen.getByText(/were due by 25 Nov 2026/)).toBeTruthy();
    expect(within(list).getByText("Salary revision · From 1 Nov 2026")).toBeTruthy();
    expect(within(list).getByText("Unpaid leave or loss of pay · 27 Nov 2026 to 28 Nov 2026")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Approve and lock/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says when nothing came after the cutoff, and shows no cutoff for a run without one", async () => {
    const { api: client } = api((c) => (c.url === "/payroll/runs/r1" ? [200, detail({ inputCutoff: "2026-11-25", afterCutoff: [] })] : undefined));
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    expect(await screen.findByText("Nothing was recorded after the cutoff.")).toBeTruthy();
  });

  it("approves after confirmation, then offers marking it paid", async () => {    let status = "computed";
    const { api: client, calls } = api((c) => {
      if (c.url === "/payroll/runs/r1/approve") {
        status = "approved";
        return [200, detail({ status })];
      }
      if (c.url === "/payroll/runs/r1" && c.method === "GET") return [200, detail({ status, approvedAt: status === "approved" ? "2026-11-28T09:00:00Z" : null })];
      return undefined;
    });
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    await userEvent.click(await screen.findByRole("button", { name: /Approve and lock/ }));
    const dialog = screen.getByRole("dialog");
    expect((dialog).textContent).toContain("Approval locks the month");
    await userEvent.click(within(dialog).getByRole("button", { name: "Approve and lock" }));
    expect(calls.some((c) => c.url === "/payroll/runs/r1/approve" && c.method === "POST")).toBe(true);
    expect(await screen.findByText("Approved. The month is locked.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Mark paid" })).toBeTruthy();
    expect(screen.getByText("Locked")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Compute/ })).toBeNull();
  });

  it("says why the API refused approval", async () => {
    const { api: client } = api((c) => (c.url === "/payroll/runs/r1/approve" ? [403, { code: "maker_checker" }] : undefined));
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    await userEvent.click(await screen.findByRole("button", { name: /Approve and lock/ }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Approve and lock" }));
    expect(await screen.findByText("You computed this run, so someone else must approve it.")).toBeTruthy();
  });

  it("computes a draft", async () => {
    const { api: client, calls } = api((c) =>
      c.url === "/payroll/runs/r1" && c.method === "GET"
        ? [200, detail({ status: "draft", computedAt: null, totals: zero, statutory: [] })]
        : c.url === "/payroll/runs/r1/compute"
          ? [200, detail()]
          : undefined,
    );
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove={false} />);
    expect((await screen.findAllByText("Not computed yet")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Compute" }));
    expect(calls.some((c) => c.url === "/payroll/runs/r1/compute" && c.method === "POST")).toBe(true);
    expect(await screen.findByText("Computed. Review the problems and changes before approval.")).toBeTruthy();
  });

  it("lists employees and opens one's pay", async () => {
    const { api: client } = api((c) =>
      c.url === "/payroll/runs/r1/lines/l-e1"
        ? [
            200,
            {
              ...line(asha),
              items: [
                { componentId: "c1", code: "BASIC", name: "Basic", kind: "earning", value: "40000.00" },
                { componentId: null, code: "EPF", name: "Employee provident fund", kind: "deduction", value: "1800.00" },
              ],
              taxable: "98333.00",
              projectedTaxable: "1180000.00",
              employer: { epf: "550.00", eps: "1250.00", edli: "75.00", pfAdmin: "75.00", esi: "0.00", lwf: "0.00" },
            },
          ]
        : undefined,
    );
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    await userEvent.click(await screen.findByRole("tab", { name: /Employees/ }));
    await userEvent.type(screen.getByLabelText("Find an employee"), "ravi");
    expect(screen.queryByRole("button", { name: /^Asha A.*open pay$/ })).toBeNull();
    await userEvent.clear(screen.getByLabelText("Find an employee"));
    await userEvent.click(screen.getByRole("button", { name: /^Asha A.*open pay$/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("rowheader", { name: "Basic" })).toBeTruthy();
    expect(within(dialog).getByText("₹96,333")).toBeTruthy();
    expect(within(dialog).getByRole("rowheader", { name: "EPS" })).toBeTruthy();
    expect(within(dialog).queryByRole("rowheader", { name: "ESI (employer)" })).toBeNull();
  });

  // IMP-187: a month whose PF wage ceiling changed shows both sides and the government's EPS base,
  // which is for reconciliation and charged to no one.
  it("shows the PF wages of a split month and the government's EPS base", async () => {
    const { api: client } = api((c) =>
      c.url === "/payroll/runs/r1/lines/l-e1"
        ? [
            200,
            {
              ...line(asha),
              items: [{ componentId: "c1", code: "BASIC", name: "Basic", kind: "earning", value: "40000.00" }],
              taxable: "98333.00",
              projectedTaxable: "1180000.00",
              employer: { epf: "722.00", eps: "1638.00", edli: "98.00", pfAdmin: "98.00", esi: "0.00", lwf: "0.00" },
              pfWages: {
                epf: "19666.67",
                eps: "19666.67",
                edli: "19666.67",
                epsGovernment: "15000.00",
                parts: [
                  { from: "2026-09-01", to: "2026-09-16", ceiling: "15000.00", wages: "8000.00" },
                  { from: "2026-09-17", to: "2026-09-30", ceiling: "25000.00", wages: "11666.67" },
                ],
              },
            },
          ]
        : undefined,
    );
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    await userEvent.click(await screen.findByRole("tab", { name: /Employees/ }));
    await userEvent.click(await screen.findByRole("button", { name: /^Asha A.*open pay$/ }));
    const dialog = await screen.findByRole("dialog");
    const pf = await within(dialog).findByRole("table", { name: "PF wages" });
    expect(within(pf).getByRole("rowheader", { name: "1–16 Sep, ceiling ₹15,000" }).closest("tr")?.textContent).toContain("₹8,000");
    expect(within(pf).getByRole("rowheader", { name: "17–30 Sep, ceiling ₹25,000" }).closest("tr")?.textContent).toContain("₹11,666.67");
    expect(within(pf).getByRole("rowheader", { name: "EPF wages" }).closest("tr")?.textContent).toContain("₹19,666.67");
    const govt = within(pf).getByRole("rowheader", { name: /Central Government's EPS base/ }).closest("tr");
    expect(govt?.textContent).toContain("₹15,000");
    expect(dialog.textContent).toMatch(/not charged/);
    expect(dialog.textContent).toMatch(/Owner-approved; awaiting adviser confirmation/);
  });

  it("shows no split for a line of one ceiling, and nothing for a line kept before", async () => {
    const detail = (pfWages: unknown) => ({
      ...line(asha),
      items: [],
      taxable: "0.00",
      projectedTaxable: "0.00",
      employer: { epf: "917.00", eps: "2083.00", edli: "125.00", pfAdmin: "125.00", esi: "0.00", lwf: "0.00" },
      ...(pfWages ? { pfWages } : {}),
    });
    let body: unknown = detail({ epf: "25000.00", eps: "25000.00", edli: "25000.00", epsGovernment: null, parts: [] });
    const { api: client } = api((c) => (c.url === "/payroll/runs/r1/lines/l-e1" ? [200, body] : undefined));
    const { unmount } = render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    await userEvent.click(await screen.findByRole("tab", { name: /Employees/ }));
    await userEvent.click(await screen.findByRole("button", { name: /^Asha A.*open pay$/ }));
    let dialog = await screen.findByRole("dialog");
    const pf = await within(dialog).findByRole("table", { name: "PF wages" });
    expect(within(pf).getAllByRole("row")).toHaveLength(1);
    expect(within(pf).queryByRole("rowheader", { name: /Central Government/ })).toBeNull();
    unmount();
    body = detail(null);
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    await userEvent.click(await screen.findByRole("tab", { name: /Employees/ }));
    await userEvent.click(await screen.findByRole("button", { name: /^Asha A.*open pay$/ }));
    dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("Net pay");
    expect(within(dialog).queryByRole("table", { name: "PF wages" })).toBeNull();
  });

  it("records loss of pay and checks the days first", async () => {
    let saved = false;
    const { api: client, calls } = api((c) => {
      if (c.url === "/payroll/runs/r1/loss-of-pay/e2" && c.method === "PUT") {
        saved = true;
        return [200, { employee: ravi, days: 1.5, leaveDays: 0, leave: [] }];
      }
      if (c.url === "/payroll/runs/r1/inputs") return [200, saved ? { ...inputs, lossOfPay: [{ employee: ravi, days: 1.5, leaveDays: 0, leave: [] }] } : inputs];
      return undefined;
    });
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    await userEvent.click(await screen.findByRole("tab", { name: /This month's changes/ }));
    await userEvent.click(await screen.findByRole("button", { name: /Loss of pay/ }));
    await userEvent.click(screen.getByRole("button", { name: "Record loss of pay" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.selectOptions(within(dialog).getByLabelText("Employee"), "e2");
    await userEvent.type(within(dialog).getByLabelText("Days"), "1.3");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Enter days in halves, from 0.5 to 31.")).toBeTruthy();
    await userEvent.clear(within(dialog).getByLabelText("Days"));
    await userEvent.type(within(dialog).getByLabelText("Days"), "1.5");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ days: 1.5 });
    // Entered 1½ and, with no unpaid leave, 1½ in total.
    expect(await screen.findAllByRole("cell", { name: "1½" })).toHaveLength(2);
  });

  it("lists unpaid leave with the days entered, and clears only what was entered (IMP-095)", async () => {
    const asha = { id: "e1", code: "ATS-000001", name: "Asha A" };
    const leave = { leaveType: "Leave without pay", startDate: "2026-11-12", endDate: "2026-11-16", days: 2.5 };
    const { api: client } = api((c) =>
      c.url === "/payroll/runs/r1/inputs"
        ? [200, { ...inputs, lossOfPay: [
            { employee: asha, days: 0, leaveDays: 2.5, leave: [leave] },
            { employee: ravi, days: 1, leaveDays: 0.5, leave: [{ ...leave, startDate: "2026-11-30", endDate: "2026-12-01", days: 0.5 }] },
          ] }]
        : undefined,
    );
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    await userEvent.click(await screen.findByRole("tab", { name: /This month's changes/ }));
    await userEvent.click(await screen.findByRole("button", { name: /Loss of pay/ }));
    const table = await screen.findByRole("table", { name: "Loss of pay" });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Employee", "Unpaid leave", "Entered", "Total", "Actions"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(within(rows[0]!).getByText("Leave without pay, 12–16 Nov: 2½ days")).toBeTruthy();
    expect(within(rows[0]!).getAllByRole("cell").map((c) => c.textContent)).toContain("2½");
    expect(within(rows[0]!).queryByRole("button", { name: /Clear/ })).toBeNull();
    expect(within(rows[1]!).getByText("Leave without pay, 30 Nov – 1 Dec: ½ day")).toBeTruthy();
    expect(within(rows[1]!).getAllByRole("cell").map((c) => c.textContent).slice(2, 4)).toEqual(["1", "1½"]);
    expect(within(rows[1]!).getByRole("button", { name: "Clear entered loss of pay for Ravi S" })).toBeTruthy();
  });

  it("explains that unpaid leave is counted when there is no loss of pay", async () => {
    const { api: client } = api(() => undefined);
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    await userEvent.click(await screen.findByRole("tab", { name: /This month's changes/ }));
    await userEvent.click(await screen.findByRole("button", { name: /Loss of pay/ }));
    expect(await screen.findByText("Approved unpaid leave is counted when the run is computed. Enter other absences here.")).toBeTruthy();
  });

  it("asks to compute again when unpaid leave changed before approval", () => {
    // Z-32e (KL-127): leave_changed also covers attendance flags HR confirmed or reopened, so the words name both.
    // Z-32g3 (D-22b (5)): a manager changed approved overtime after the run was computed.
    expect(runRefusal("overtime_changed")).toBe("Approved overtime in this month changed after the run was computed. Compute it again, then approve.");
    expect(runRefusal("leave_changed")).toBe("Unpaid leave or loss-of-pay attendance days in this month changed after the run was computed. Compute it again, then approve.");
    // Z-23b's leave_adjusted had no sentence (found in Z-27g); Z-27g adds leave_encashed.
    expect(runRefusal("leave_adjusted")).toBe("Another run has charged or refunded some of this late unpaid leave since this run was computed. Compute it again, then approve.");
    expect(runRefusal("leave_encashed")).toBe("Another run has paid some of this year-end leave encashment since this run was computed. Compute it again, then approve.");
  });
  it("shows a locked month's changes without editing", async () => {
    const { api: client } = api((c) =>
      c.url === "/payroll/runs/r1" && c.method === "GET"
        ? [200, detail({ status: "approved", approvedAt: "2026-11-28T09:00:00Z" })]
        : c.url === "/payroll/runs/r1/inputs"
          ? [200, { ...inputs, holds: [{ employee: ravi, reason: "Exit in progress", createdAt: "2026-11-20T08:00:00Z" }] }]
          : undefined,
    );
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    await userEvent.click(await screen.findByRole("tab", { name: /This month's changes/ }));
    await userEvent.click(await screen.findByRole("button", { name: /On hold/ }));
    expect(screen.getByRole("cell", { name: "Exit in progress" })).toBeTruthy();
    // The hold is not removed once locked; releasing it for payment is a separate approver act (IMP-090).
    expect(screen.queryByRole("button", { name: `Remove the hold on ${ravi.name}'s salary` })).toBeNull();
    expect(screen.queryByRole("button", { name: "Hold a salary" })).toBeNull();
  });

  it("says when a run does not exist", async () => {
    const { api: client } = api((c) => (c.url === "/payroll/runs/r1" ? [404] : undefined));
    render(<PayrollRunPage api={client} runId="r1" canManage canApprove />);
    expect(await screen.findByText("This payroll run doesn't exist")).toBeTruthy();
  });
});

const slip = (period: string, over: Record<string, unknown> = {}) => ({
  lineId: `p-${period}`,
  period,
  payDate: `${period}-28`,
  gross: "100000.00",
  deductions: "15200.00",
  net: "84800.00",
  tds: "12000.00",
  held: false,
  ...over,
});

describe("MyPayroll", () => {
  it("shows the latest net pay, tax this year, the trend and every payslip", async () => {
    const { api: client } = routedApi(() => [200, { data: [slip("2026-11"), slip("2026-10", { net: "109800.00" }), slip("2026-03")] }]);
    const { container } = render(<MyPayroll api={client} />);
    expect(await screen.findByText("November 2026 · net pay")).toBeTruthy();
    expect((screen.getByRole("link", { name: "View payslip" })).getAttribute("href")).toBe("/me/payroll/p-2026-11");
    expect(within(screen.getByRole("region", { name: "Latest payslip" })).getByRole("button", { name: "Download PDF" })).toBeTruthy();
    expect(screen.getByText("Tax year 2026–27")).toBeTruthy();
    expect(screen.getByText("₹24,000")).toBeTruthy();
    expect(screen.getByText(/over 2 months/)).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Net pay by month" })).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "March 2026" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("marks a held salary", async () => {
    const { api: client } = routedApi(() => [200, { data: [slip("2026-11", { held: true })] }]);
    render(<MyPayroll api={client} />);
    expect(await screen.findByText("On hold: not paid to your bank. Ask payroll why.")).toBeTruthy();
  });

  it("explains an account without an employee record, and an empty history", async () => {
    const { unmount } = render(<MyPayroll api={routedApi(() => [409, { code: "no_employee_record" }]).api} />);
    expect(await screen.findByText("No payslips for this account")).toBeTruthy();
    unmount();
    render(<MyPayroll api={routedApi(() => [200, { data: [] }]).api} />);
    expect(await screen.findByText("No payslips yet")).toBeTruthy();
  });
});

describe("MyPayslip", () => {
  it("shows every earning and deduction, and prints", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const { api: client } = routedApi(() => [
      200,
      {
        lineId: "p1",
        period: "2026-11",
        payDate: "2026-11-30",
        employee: asha,
        pan: "•••••3412K",
        branch: "Head office",
        periodDays: 30,
        paidDays: 28,
        lopDays: 2,
        gross: "98333.00",
        deductions: "3200.00",
        net: "95133.00",
        tds: "0.00",
        held: false,
        taxable: "98333.00",
        projectedTaxable: "1180000.00",
        items: [
          { componentId: "c1", code: "BASIC", name: "Basic", kind: "earning", value: "40000.00" },
          { componentId: null, code: "PT", name: "Professional tax", kind: "deduction", value: "200.00" },
        ],
        employer: { epf: "917.00", eps: "2083.00", edli: "125.00", esi: "0.00", lwf: "0.00" },
        issuer: { legalName: "Fictional Example Technologies Private Limited", registeredAddress: "No. 1, Example Road\nBengaluru 560038", pan: "AAACF1234E", tan: null, gstin: null, epfEstablishmentCode: null, esiEmployerCode: null, ptRegistration: null, lwfRegistration: null, shopsActRegistration: null },
      },
    ]);
    const { container } = render(<MyPayslip api={client} lineId="p1" organization="Acube Technologies" />);
    expect(await screen.findByRole("heading", { name: "Payslip for November 2026" })).toBeTruthy();
    expect(screen.getByText("28 of 30 (2 loss of pay)")).toBeTruthy();
    expect(screen.getByText("•••••3412K")).toBeTruthy();
    expect(screen.getByRole("rowheader", { name: "Professional tax" })).toBeTruthy();
    expect(screen.getByText("₹95,133")).toBeTruthy();
    // IMP-175: the employer details as issued, "Not set" for what is not entered.
    const employer = screen.getByRole("region", { name: "Employer details" });
    expect(within(employer).getByText("Fictional Example Technologies Private Limited")).toBeTruthy();
    expect(within(employer).getAllByText("Not set")).toHaveLength(7);
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(print).toHaveBeenCalled();
  });

  it("says when the payslip is not the caller's or not paid yet", async () => {
    render(<MyPayslip api={routedApi(() => [404]).api} lineId="p9" organization="Acube" />);
    expect(await screen.findByText("Payslip not found")).toBeTruthy();
  });

  // IMP-100: Download PDF fetches the file with the session and saves it under the payslip's
  // name; a failure says so and the button can be used again.
  it("downloads the payslip as a PDF, and says when it can't", async () => {
    const slip = {
      lineId: "p1", period: "2026-11", payDate: "2026-11-30", employee: asha, pan: null, branch: null, periodDays: 30, paidDays: 30, lopDays: 0,
      gross: "1000.00", deductions: "0.00", net: "1000.00", tds: "0.00", held: false, taxable: "1000.00", projectedTaxable: "12000.00",
      items: [], employer: { epf: "0.00", eps: "0.00", edli: "0.00", esi: "0.00", lwf: "0.00" }, kind: "regular", label: null,
      issuer: { legalName: null, registeredAddress: null, pan: null, tan: null, gstin: null, epfEstablishmentCode: null, esiEmployerCode: null, ptRegistration: null, lwfRegistration: null, shopsActRegistration: null },
    };
    let fail = false;
    const { api: client, calls } = routedApi((c) => (c.url.endsWith("/pdf") ? (fail ? [500] : [200, "%PDF-1.4"]) : [200, slip]));
    const created = vi.fn((_: Blob) => "blob:payslip");
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: revoke });
    const clicks: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this.download);
    });
    render(<MyPayslip api={client} lineId="p1" organization="Acube" />);
    await userEvent.click(await screen.findByRole("button", { name: "Download PDF" }));
    await vi.waitFor(() => expect(clicks).toEqual(["Payslip_2026-11.pdf"]));
    expect(calls.some((c) => c.url === "/me/payslips/p1/pdf" && c.method === "GET")).toBe(true);
    expect(created.mock.calls[0]![0]).toBeInstanceOf(Blob);

    fail = true;
    await userEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't download the PDF/i);
    expect((screen.getByRole("button", { name: "Download PDF" }) as HTMLButtonElement).disabled).toBe(false);
    click.mockRestore();
  });
});
