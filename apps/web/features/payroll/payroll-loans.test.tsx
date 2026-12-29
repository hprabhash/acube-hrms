// Payroll's loans and advances (LOAN-001, LOAN-002; IMP-109; Loans.dc.html payroll view): key
// figures, requests with approve and reject (a reason), active loans with settle early.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PayrollLoans } from "./payroll-loans";

const person = (id: string, code: string, name: string) => ({ id, code, name });
const asha = person("e1", "ATS-000001", "Asha A");
const ravi = person("e2", "ATS-000002", "Ravi R");
const pavi = person("e3", "ATS-000003", "Pavithra P");
const loan = (over: Record<string, unknown> = {}) => ({
  id: "l1",
  number: "LN-2026-001",
  kind: "advance",
  status: "pending",
  principal: "25000.00",
  instalment: "8334.00",
  interest: "0.00",
  totalRepayable: "25000.00",
  recovered: "0.00",
  outstanding: "0.00",
  months: 3,
  annualRateBp: 0,
  recoveries: 0,
  startPeriod: null,
  endPeriod: null,
  settleReason: null,
  decisionReason: null,
  purpose: "Medical expense",
  requestedAt: "2026-12-01T05:30:00Z",
  decidedAt: null,
  schedule: [],
  perquisiteTerms: null,
  ...over,
});
const list = (over: Record<string, unknown> = {}) => ({
  counts: { active: 1, pending: 2 },
  outstanding: "20000.00",
  recoveredLast: { period: "2026-12", recovered: "10000.00" },
  requests: [
    { employee: asha, loan: loan() },
    { employee: pavi, loan: loan({ id: "l3", number: "LN-2026-003", kind: "loan", principal: "120000.00", months: 24, instalment: "5319.00", purpose: "Home repairs" }) },
  ],
  active: [
    {
      employee: ravi,
      loan: loan({ id: "l2", number: "LN-2026-002", status: "active", principal: "30000.00", instalment: "10000.00", totalRepayable: "30000.00", recovered: "10000.00", outstanding: "20000.00", recoveries: 1, startPeriod: "2026-12", endPeriod: "2027-02", decidedAt: "2026-12-02T05:30:00Z" }),
    },
  ],
  ...over,
});

function setup(body: Record<string, unknown> = list(), over: (c: Call) => [number, unknown?] | undefined = () => undefined) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/payroll/loans") return [200, body];
    if (c.method === "POST") return [200, { employee: asha, loan: loan({ status: "active" }) }];
    return [404];
  });
}

describe("PayrollLoans", () => {
  it("shows the key figures and both tables", async () => {
    const f = setup();
    render(<PayrollLoans api={f.api} canManage selfId={null} />);
    const kpis = await screen.findByRole("region", { name: "Loans at a glance" });
    expect(within(kpis).getByText("₹20,000")).toBeTruthy();
    expect(within(kpis).getByText("Recovered · Dec 2026")).toBeTruthy();
    expect(within(kpis).getByText("₹10,000")).toBeTruthy();
    const requests = screen.getByRole("table", { name: "Loan requests" });
    expect(within(requests).getAllByRole("row")).toHaveLength(3);
    expect(within(requests).getByText("Medical expense")).toBeTruthy();
    expect(within(requests).getByText("24 months")).toBeTruthy();
    const active = screen.getByRole("table", { name: "Active loans" });
    expect(within(active).getByText("Ravi R")).toBeTruthy();
    expect(within(active).getByText("Feb 2027")).toBeTruthy();
  });

  it("approves a request", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(<PayrollLoans api={f.api} canManage selfId={null} />);
    await user.click(await screen.findByRole("button", { name: "Approve loan for Asha A" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/payroll/loans/l1/approve")).toBe(true));
    expect(await screen.findByText(/Loan approved/)).toBeTruthy();
    await waitFor(() => expect(f.calls.filter((c) => c.url === "/payroll/loans")).toHaveLength(2));
  });

  it("rejects a request with a reason", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(<PayrollLoans api={f.api} canManage selfId={null} />);
    await user.click(await screen.findByRole("button", { name: "Reject loan for Asha A" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject this request?" });
    await user.click(within(dialog).getByRole("button", { name: "Reject request" }));
    expect(within(dialog).getByText("Give a reason, in 3 to 300 characters.")).toBeTruthy();
    expect(f.calls.some((c) => c.method === "POST")).toBe(false);
    await user.type(within(dialog).getByLabelText(/^Reason/), "Over the guideline");
    await user.click(within(dialog).getByRole("button", { name: "Reject request" }));
    await waitFor(() => expect(f.calls.some((c) => c.url === "/payroll/loans/l1/reject")).toBe(true));
    expect(f.calls.find((c) => c.url === "/payroll/loans/l1/reject")!.body).toEqual({ reason: "Over the guideline" });
  });

  it("marks an active loan to be settled in the next run", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(<PayrollLoans api={f.api} canManage selfId={null} />);
    await user.click(await screen.findByRole("button", { name: "Settle early for Ravi R" }));
    const dialog = await screen.findByRole("dialog", { name: "Settle this loan in the next run?" });
    await user.type(within(dialog).getByLabelText(/^Reason/), "Asked to repay the balance");
    await user.click(within(dialog).getByRole("button", { name: "Settle in next run" }));
    await waitFor(() => expect(f.calls.find((c) => c.url === "/payroll/loans/l2/settle")?.body).toEqual({ reason: "Asked to repay the balance" }));
  });

  it("shows a loan being settled, and the refusal of a decided request", async () => {
    const user = userEvent.setup();
    const base = list();
    const first = base.active[0]!;
    const f = setup(
      { ...base, active: [{ ...first, loan: { ...first.loan, settleReason: "Leaving" } }] },
      (c) => (c.method === "POST" ? [409, { type: "about:blank", title: "Conflict", status: 409, code: "not_pending", detail: "This request has already been decided." }] : undefined),
    );
    render(<PayrollLoans api={f.api} canManage selfId={null} />);
    const active = await screen.findByRole("table", { name: "Active loans" });
    expect(within(active).getByText("Settling next run")).toBeTruthy();
    expect(within(active).queryByRole("button", { name: /Settle early/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Approve loan for Asha A" }));
    expect(await screen.findByText("This request has already been decided.")).toBeTruthy();
  });

  it("reads without deciding, and never decides one's own", async () => {
    const f = setup();
    const { unmount } = render(<PayrollLoans api={f.api} canManage={false} selfId={null} />);
    await screen.findByRole("table", { name: "Loan requests" });
    expect(screen.queryByRole("button", { name: /Approve loan/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Settle early/ })).toBeNull();
    unmount();
    render(<PayrollLoans api={setup().api} canManage selfId="e1" />);
    const requests = await screen.findByRole("table", { name: "Loan requests" });
    expect(within(requests).getByText("Your request")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve loan for Asha A" })).toBeNull();
    expect(screen.getByRole("button", { name: "Approve loan for Pavithra P" })).toBeTruthy();
  });

  it("searches requests", async () => {
    const user = userEvent.setup();
    render(<PayrollLoans api={setup().api} canManage selfId={null} />);
    await user.type(await screen.findByRole("searchbox", { name: "Search requests" }), "pavi");
    const requests = screen.getByRole("table", { name: "Loan requests" });
    expect(within(requests).getAllByRole("row")).toHaveLength(2);
  });

  it("says when nothing is waiting", async () => {
    render(<PayrollLoans api={setup(list({ counts: { active: 0, pending: 0 }, outstanding: "0.00", recoveredLast: { period: null, recovered: "0.00" }, requests: [], active: [] })).api} canManage selfId={null} />);
    expect(await screen.findByText("No requests waiting")).toBeTruthy();
    expect(screen.getByText("No loans being recovered")).toBeTruthy();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(<PayrollLoans api={setup().api} canManage selfId={null} />);
    await screen.findByRole("table", { name: "Active loans" });
    expect(await axeViolations(container)).toEqual([]);
  });
});

// Z-25d (owner decision D-17 (7)): payroll records that a loan is for the medical treatment of a
// specified disease, and what insurance reimbursed; the run values the perquisite on that part only.
describe("A loan's tax terms (Z-25d)", () => {
  it("marks a loan as medical, with the insurance reimbursed and a reason", async () => {
    const user = userEvent.setup();
    const f = setup(list(), (c) => (c.method === "PUT" ? [200, { employee: ravi, loan: loan({ status: "active" }) }] : undefined));
    render(<PayrollLoans api={f.api} canManage selfId={null} />);
    await user.click(await screen.findByRole("button", { name: "Tax terms for Ravi R" }));
    const dialog = await screen.findByRole("dialog", { name: "Tax terms of LN-2026-002" });
    const insured = within(dialog).getByLabelText(/^Insurance reimbursed/) as HTMLInputElement;
    expect(insured.disabled).toBe(true);
    await user.click(within(dialog).getByRole("checkbox", { name: /medical treatment of a specified disease/ }));
    await user.clear(insured);
    await user.type(insured, "12000.00");
    await user.type(within(dialog).getByLabelText(/^Reason/), "Hospital letter seen");
    await user.click(within(dialog).getByRole("button", { name: "Save tax terms" }));
    await waitFor(() =>
      expect(f.calls.find((c) => c.url === "/payroll/loans/l2/perquisite-terms")?.body).toEqual({
        medical: true,
        insuranceReimbursed: "12000.00",
        reason: "Hospital letter seen",
      }),
    );
  });

  it("shows a medical loan's terms in the table", async () => {
    const base = list();
    const first = base.active[0]!;
    const terms = { medical: true, insuranceReimbursed: "0.00", reason: "Letter seen", setAt: "2026-12-05T05:30:00Z" };
    const f = setup({ ...base, active: [{ ...first, loan: { ...first.loan, perquisiteTerms: terms } }] });
    render(<PayrollLoans api={f.api} canManage selfId={null} />);
    const active = await screen.findByRole("table", { name: "Active loans" });
    expect(within(active).getByText("Medical: no perquisite")).toBeTruthy();
  });
});

// D-75 (UX-D-043): Export recovery schedule, for holders of payroll.loans.export only.
describe("PayrollLoans export", () => {
  it("shows Export recovery schedule only to a holder of the loan export", async () => {
    const f = setup();
    const { unmount } = render(<PayrollLoans api={f.api} canManage selfId={null} />);
    await screen.findByRole("region", { name: "Loans at a glance" });
    expect(screen.queryByRole("button", { name: "Export recovery schedule" })).toBeNull();
    unmount();
    render(<PayrollLoans api={f.api} canManage selfId={null} canExport />);
    await screen.findByRole("region", { name: "Loans at a glance" });
    expect(screen.getByRole("button", { name: "Export recovery schedule" })).toBeTruthy();
  });
});
