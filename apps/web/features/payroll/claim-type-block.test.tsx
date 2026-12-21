// Z-26g (owner decision D-18 (8)): a benefit type's journey block and the payout of its unused
// yearly limit, both off until the adviser configures them; an edit keeps them unless changed.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { PayrollReimbursements } from "./payroll-reimbursements";
import { MyReimbursements } from "./reimbursements";

const LTA: Record<string, unknown> & { id: string; name: string } = {
  id: "t-lta",
  code: "LTA",
  name: "Leave travel (LTA)",
  group: "benefit",
  limit: "30000.00",
  period: "year",
  limitNote: "",
  proof: "Tickets",
  billRequired: true,
  managerStep: false,
  taxTreatment: "old_regime",
  active: true,
  sortOrder: 3,
  source: "Company",
  version: '"3"',
  businessLimit: null,
  billThreshold: null,
  journeyBlock: null,
  payUnused: false,
};

function policy(type: Record<string, unknown>) {
  return routedApi((c) => {
    if (c.method === "GET" && c.url === "/payroll/reimbursements") return [200, { toVerify: 0, toVerifyTotal: "0.00", verified: 0, verifiedTotal: "0.00", missingBills: 0, claims: [] }];
    if (c.method === "GET" && c.url === "/payroll/claim-types") return [200, { suggested: { effectiveFrom: "2026-04-01", source: "x", missing: 0 }, data: [type] }];
    if (c.method === "PUT") return [200, { ...type, ...(c.body as object) }];
    return [404];
  });
}

describe("A benefit type's journey block and unused payout (Z-26g)", () => {
  it("sets two journeys in a four-year block from 2026 and the March payout", async () => {
    const user = userEvent.setup();
    const f = policy(LTA);
    render(<PayrollReimbursements api={f.api} canManage canSettings canReadTypes selfId={null} />);
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    await user.click(await screen.findByRole("button", { name: "Edit Leave travel (LTA)" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit claim type" });
    expect(within(dialog).getByText("Empty: no block.")).toBeTruthy();
    const journeys = within(dialog).getByLabelText(/^Journeys a block/);
    await user.type(journeys, "0");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Allow 1 to 10 journeys, or leave it empty.")).toBeTruthy();
    await user.clear(journeys);
    await user.type(journeys, "2");
    await user.click(within(dialog).getByRole("switch", { name: "Pay the unused limit in March" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "PUT")).toBe(true));
    const body = f.calls.find((c) => c.method === "PUT")!.body as { journeyBlock?: unknown; payUnused?: boolean };
    expect(body.journeyBlock).toEqual({ journeys: 2, years: 4, firstYear: 2026 });
    expect(body.payUnused).toBe(true);
  });

  it("keeps a block and the payout on an unrelated edit", async () => {
    const user = userEvent.setup();
    const f = policy({ ...LTA, journeyBlock: { journeys: 2, years: 4, firstYear: 2026 }, payUnused: true });
    render(<PayrollReimbursements api={f.api} canManage canSettings canReadTypes selfId={null} />);
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    await user.click(await screen.findByRole("button", { name: "Edit Leave travel (LTA)" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit claim type" });
    await user.type(within(dialog).getByLabelText(/^Proof needed/), " and passes");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "PUT")).toBe(true));
    const body = f.calls.find((c) => c.method === "PUT")!.body as { journeyBlock?: unknown; payUnused?: boolean };
    expect(body.journeyBlock).toEqual({ journeys: 2, years: 4, firstYear: 2026 });
    expect(body.payUnused).toBe(true);
  });

  it("offers no block or payout on a business type", async () => {
    const user = userEvent.setup();
    const f = policy({ ...LTA, id: "t-hotel", code: "HOTEL", name: "Hotel stay", group: "business", limit: null, period: "none", taxTreatment: "exempt" });
    render(<PayrollReimbursements api={f.api} canManage canSettings canReadTypes selfId={null} />);
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    await user.click(await screen.findByRole("button", { name: "Edit Hotel stay" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit claim type" });
    expect(within(dialog).queryByLabelText(/^Journeys a block/)).toBeNull();
    expect(within(dialog).queryByRole("switch", { name: "Pay the unused limit in March" })).toBeNull();
  });

  it("tells the employee the block and refuses a journey beyond it in words", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.method === "GET" && c.url === "/me/reimbursements")
        return [
          200,
          {
            taxYear: { start: "2026-04-01", end: "2027-03-31" },
            approver: null,
            rules: { billThreshold: "500.00", managerFirst: false, benefitTypesEnabled: true, version: 2, source: "Company" },
            types: [{ type: { ...LTA, billRequired: false, journeyBlock: { journeys: 2, years: 4, firstYear: 2026 } }, yearLimit: "30000.00", used: "0.00", left: "30000.00" }],
            claims: [],
            totals: { claimed: "0.00", claims: 0, waiting: "0.00", waitingClaims: 0, verified: "0.00", verifiedClaims: 0 },
          },
        ];
      if (c.method === "GET" && c.url === "/team/reimbursements") return [200, { waiting: 0, waitingTotal: "0.00", claims: [] }];
      if (c.method === "GET" && c.url === "/me/assignments") return [200, { data: [], page: { limit: 100, nextCursor: null } }];
      if (c.method === "POST")
        return [422, { type: "about:blank", title: "Invalid", status: 422, code: "validation_failed", errors: [{ pointer: "/expenseDate", code: "block_used", message: "x" }] }];
      return [404];
    });
    render(<MyReimbursements api={f.api} />);
    await user.click(await screen.findByRole("button", { name: "New claim" }));
    const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
    await user.click(within(form).getByRole("radio", { name: "Leave travel (LTA)" }));
    expect(within(form).getByText("2 journeys in each 4-year block from 2026")).toBeTruthy();
    await user.type(within(form).getByLabelText(/^Expense date/), "2026-12-02");
    await user.type(within(form).getByLabelText(/^Amount/), "400");
    await user.type(within(form).getByLabelText(/^What was it for\?/), "Home town trip");
    await user.click(within(form).getByRole("button", { name: "Submit claim" }));
    expect(await within(form).findByText("This block's journeys are already claimed. Choose a date in another block.")).toBeTruthy();
  });
});
