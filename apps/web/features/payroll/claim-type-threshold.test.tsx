// Z-26c (owner decision D-18 (3)): a claim type's own bill threshold, set on the type, falling back
// to the company's; the claim form asks for an upload above the type's.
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
  managerStep: false,
  taxTreatment: "exempt",
  active: true,
  sortOrder: 7,
  source: "Company",
  version: '"3"',
  businessLimit: null,
  billThreshold: null,
};

describe("A claim type's bill threshold (Z-26c)", () => {
  it("sets a type's own threshold, empty for the company's", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.method === "GET" && c.url === "/payroll/reimbursements") return [200, { toVerify: 0, toVerifyTotal: "0.00", verified: 0, verifiedTotal: "0.00", missingBills: 0, claims: [] }];
      if (c.method === "GET" && c.url === "/payroll/claim-types") return [200, { suggested: { effectiveFrom: "2026-04-01", source: "x", missing: 0 }, data: [HOTEL] }];
      if (c.method === "PUT") return [200, { ...HOTEL, billThreshold: "2000.00" }];
      return [404];
    });
    render(<PayrollReimbursements api={f.api} canManage canSettings canReadTypes selfId={null} />);
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    await user.click(await screen.findByRole("button", { name: "Edit Hotel stay" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit claim type" });
    const field = within(dialog).getByLabelText(/^Bill upload above \(₹\)/);
    expect(within(dialog).getByText("Empty: the company's threshold applies.")).toBeTruthy();
    await user.type(field, "-1");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Enter rupees from zero, or leave it empty.")).toBeTruthy();
    await user.clear(field);
    await user.type(field, "2000");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "PUT")).toBe(true));
    expect((f.calls.find((c) => c.method === "PUT")!.body as { billThreshold?: string }).billThreshold).toBe("2000.00");
  });

  it("asks for an upload above the type's threshold, not the company's", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.method === "GET" && c.url === "/me/reimbursements")
        return [
          200,
          {
            taxYear: { start: "2026-04-01", end: "2027-03-31" },
            approver: null,
            rules: { billThreshold: "500.00", managerFirst: false, benefitTypesEnabled: true, version: 2, source: "Company" },
            types: [{ type: { ...HOTEL, billThreshold: "2000.00" }, yearLimit: null, used: "0.00", left: null }],
            claims: [],
            totals: { claimed: "0.00", claims: 0, waiting: "0.00", waitingClaims: 0, verified: "0.00", verifiedClaims: 0 },
          },
        ];
      if (c.method === "GET" && c.url === "/team/reimbursements") return [200, { waiting: 0, waitingTotal: "0.00", claims: [] }];
      if (c.method === "GET" && c.url === "/me/assignments") return [200, { data: [], page: { limit: 100, nextCursor: null } }];
      // The created claim's value and approver feed the success message; an empty body threw after the
      // test ended (an unhandled rejection in the cp8 full run).
      if (c.method === "POST") return [201, { value: "1500.00", approver: null }];
      return [404];
    });
    render(<MyReimbursements api={f.api} />);
    await user.click(await screen.findByRole("button", { name: "New claim" }));
    const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
    await user.click(within(form).getByRole("radio", { name: "Hotel stay" }));
    expect(within(form).getByText(/Required above ₹2,000/)).toBeTruthy();
    await user.type(within(form).getByLabelText(/^Expense date/), "2026-12-02");
    await user.type(within(form).getByLabelText(/^Amount/), "1500");
    await user.type(within(form).getByLabelText(/^What was it for\?/), "Hotel near the client office");
    await user.click(within(form).getByRole("button", { name: "Submit claim" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST")).toBe(true));
  });
});
