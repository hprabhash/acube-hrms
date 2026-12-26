// Z-26a (owner decision D-18 (1)): a claim type's business limit per km, night or day. Payroll sets
// it on the type; the employee gives the quantity and sees the excess before sending; the manager
// and payroll approve an excess only with a reason.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { PayrollReimbursements } from "./payroll-reimbursements";
import { MyReimbursements } from "./reimbursements";

const HOTEL = {
  id: "t-hotel",
  code: "HOTEL",
  name: "Hotel stay",
  group: "business",
  limit: null,
  period: "none",
  limitNote: "",
  proof: "Hotel invoice",
  billRequired: false,
  managerStep: true,
  taxTreatment: "exempt",
  active: true,
  sortOrder: 7,
  source: "Company",
  version: '"3"',
  businessLimit: { unit: "night", perUnit: "3000.00" },
};
const asha = { id: "e1", code: "ATS-000001", name: "Asha A" };
const rate = (excess: string, over: Record<string, unknown> = {}) => ({
  unit: "night",
  perUnit: "3000.00",
  quantity: "2.00",
  allowed: "6000.00",
  excess,
  managerReason: null,
  payrollReason: null,
  ...over,
});
const claim = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  number: "RC-2026-001",
  type: { id: "t-hotel", code: "HOTEL", name: "Hotel stay", group: "business" },
  expenseDate: "2026-11-21",
  value: "8900.00",
  purpose: "Two nights in Bengaluru",
  project: null,
  billKept: true,
  bills: [],
  status: "approved",
  approver: "Priya Venkatesh",
  submittedAt: "2026-11-22T09:30:00Z",
  managerDecidedAt: "2026-11-23T09:30:00Z",
  verifiedAt: null,
  rejectedAt: null,
  rejectReason: null,
  withdrawnAt: null,
  paidPeriod: null,
  businessLimit: rate("2900.00", { managerReason: "Only hotel near the site" }),
  ...over,
});

describe("Claim rates (Z-26a)", () => {
  it("sets a type's business limit per night", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.method === "GET" && c.url === "/payroll/reimbursements") return [200, { toVerify: 0, toVerifyTotal: "0.00", verified: 0, verifiedTotal: "0.00", missingBills: 0, claims: [] }];
      if (c.method === "GET" && c.url === "/payroll/claim-types")
        return [200, { suggested: { effectiveFrom: "2026-04-01", source: "x", missing: 0 }, data: [{ ...HOTEL, businessLimit: null }] }];
      if (c.method === "PUT") return [200, HOTEL];
      return [404];
    });
    render(<PayrollReimbursements api={f.api} canManage canSettings canReadTypes selfId={null} />);
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    await user.click(await screen.findByRole("button", { name: "Edit Hotel stay" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit claim type" });
    const amount = within(dialog).getByLabelText(/^Rate \(₹\)/);
    expect((amount as HTMLInputElement).disabled).toBe(true);
    await user.selectOptions(within(dialog).getByLabelText(/^Business limit/), "night");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Enter a rate more than zero, in rupees.")).toBeTruthy();
    await user.type(amount, "3000");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "PUT")).toBe(true));
    expect((f.calls.find((c) => c.method === "PUT")!.body as { businessLimit: unknown }).businessLimit).toEqual({ unit: "night", perUnit: "3000.00" });
  });

  it("asks payroll why an excess is paid before verifying it", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.method === "GET" && c.url === "/payroll/reimbursements")
        return [200, { toVerify: 1, toVerifyTotal: "8900.00", verified: 0, verifiedTotal: "0.00", missingBills: 0, claims: [{ employee: asha, claim: claim() }] }];
      if (c.method === "GET" && c.url === "/payroll/claim-types") return [200, { suggested: { effectiveFrom: "2026-04-01", source: "x", missing: 0 }, data: [] }];
      if (c.method === "POST") return [200, { employee: asha, claim: claim({ status: "verified" }) }];
      return [404];
    });
    render(<PayrollReimbursements api={f.api} canManage canSettings canReadTypes selfId={null} />);
    const table = await screen.findByRole("table", { name: "Claims to verify" });
    expect(within(table).getByText("₹2,900 above the limit")).toBeTruthy();
    await user.click(within(table).getByRole("button", { name: "Verify RC-2026-001" }));
    const dialog = await screen.findByRole("dialog", { name: "Pay the excess?" });
    expect(within(dialog).getByText(/2 nights at ₹3,000 allow ₹6,000/)).toBeTruthy();
    expect(within(dialog).getByText(/Only hotel near the site/)).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Verify with reason" }));
    expect(within(dialog).getByText("Give a reason, in 3 to 300 characters.")).toBeTruthy();
    expect(f.calls.some((c) => c.method === "POST")).toBe(false);
    await user.type(within(dialog).getByLabelText(/^Reason/), "Agreed with the client");
    await user.click(within(dialog).getByRole("button", { name: "Verify with reason" }));
    await waitFor(() => expect(f.calls.find((c) => c.url === "/payroll/reimbursements/c1/verify")?.body).toEqual({ excessReason: "Agreed with the client" }));
  });

  it("asks for the nights, shows the excess, and asks the manager for a reason", async () => {
    const user = userEvent.setup();
    const team = {
      waiting: 1,
      waitingTotal: "8900.00",
      claims: [{ employee: asha, claim: claim({ status: "submitted", managerDecidedAt: null, businessLimit: rate("2900.00") }), approval: { requestId: "r1", stepId: "s1", pending: true } }],
    };
    const f = routedApi((c) => {
      if (c.method === "GET" && c.url === "/me/reimbursements")
        return [
          200,
          {
            taxYear: { start: "2026-04-01", end: "2027-03-31" },
            approver: "Priya Venkatesh",
            rules: { billThreshold: "1000000.00", managerFirst: false, benefitTypesEnabled: true, version: 2, source: "Company" },
            types: [{ type: HOTEL, yearLimit: null, used: "0.00", left: null }],
            claims: [],
            totals: { claimed: "0.00", claims: 0, waiting: "0.00", waitingClaims: 0, verified: "0.00", verifiedClaims: 0 },
          },
        ];
      if (c.method === "GET" && c.url === "/team/reimbursements") return [200, team];
      if (c.method === "GET" && c.url === "/me/assignments") return [200, { data: [], page: { limit: 100, nextCursor: null } }];
      if (c.method === "POST" && c.url === "/me/reimbursements") return [201, claim({ status: "submitted" })];
      if (c.method === "POST") return [200, {}];
      return [404];
    });
    render(<MyReimbursements api={f.api} />);
    const table = await screen.findByRole("table", { name: "Team claims" });
    await user.click(within(table).getByRole("button", { name: "Approve RC-2026-001" }));
    const ask = await screen.findByRole("dialog", { name: "Approve the excess?" });
    await user.type(within(ask).getByLabelText(/^Reason/), "Only hotel near the site");
    await user.click(within(ask).getByRole("button", { name: "Approve with reason" }));
    await waitFor(() => expect(f.calls.find((c) => c.url === "/approvals/requests/r1/steps/s1/decision")?.body).toEqual({ decision: "approve", comment: "Only hotel near the site" }));

    await user.click(screen.getByRole("tab", { name: "My claims" }));
    await user.click(await screen.findByRole("button", { name: "New claim" }));
    const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
    await user.click(within(form).getByRole("radio", { name: "Hotel stay" }));
    expect(within(form).getByText("At most ₹3,000 a night")).toBeTruthy();
    await user.type(within(form).getByLabelText(/^Expense date/), "2026-12-02");
    await user.type(within(form).getByLabelText(/^Amount/), "7000");
    await user.type(within(form).getByLabelText(/^What was it for\?/), "Hotel near the client office");
    await user.click(within(form).getByRole("button", { name: "Submit claim" }));
    expect(within(form).getByText("Say how many nights.")).toBeTruthy();
    await user.type(within(form).getByLabelText(/^Nights/), "2");
    expect(within(form).getByText("₹1,000 above the ₹6,000 the limit allows: your approver and payroll decide on it.")).toBeTruthy();
    await user.click(within(form).getByRole("button", { name: "Submit claim" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/reimbursements")).toBe(true));
    expect(f.calls.find((c) => c.method === "POST" && c.url === "/me/reimbursements")!.body).toMatchObject({ typeId: "t-hotel", value: "7000.00", quantity: "2" });
  });
});

// D-75 (UX-D-041): Export claims, for holders of payroll.reimbursements.export only.
describe("PayrollReimbursements export", () => {
  it("shows Export claims only to a holder of the claims export, while loading too", async () => {
    const f = routedApi((c) =>
      c.method === "GET" && c.url === "/payroll/reimbursements"
        ? [200, { toVerify: 0, toVerifyTotal: "0.00", verified: 0, verifiedTotal: "0.00", missingBills: 0, claims: [] }]
        : [404],
    );
    const { unmount } = render(<PayrollReimbursements api={f.api} canManage canSettings canReadTypes selfId={null} />);
    await screen.findByRole("region", { name: "Reimbursements at a glance" });
    expect(screen.queryByRole("button", { name: "Export claims" })).toBeNull();
    unmount();
    render(<PayrollReimbursements api={f.api} canManage canSettings canReadTypes selfId={null} canExport />);
    // In the header from the first paint, so it does not move the header when the list arrives.
    expect(screen.getByRole("button", { name: "Export claims" })).toBeTruthy();
    await screen.findByRole("region", { name: "Reimbursements at a glance" });
    expect(screen.getByRole("button", { name: "Export claims" })).toBeTruthy();
  });
});
