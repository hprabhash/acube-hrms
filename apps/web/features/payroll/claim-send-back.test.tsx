// Z-26b (owner decision D-18 (2)): payroll sends a claim back with a note; the employee reads it on
// the claim and claims again from it, the form filled in, naming the claim it replaces.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { PayrollReimbursements } from "./payroll-reimbursements";
import { MyReimbursements } from "./reimbursements";

const TAXI = {
  id: "t-taxi",
  code: "TAXI",
  name: "Taxi",
  group: "business",
  limit: null,
  period: "none",
  limitNote: "",
  proof: "Receipt",
  billRequired: false,
  managerStep: false,
  taxTreatment: "exempt",
  active: true,
  sortOrder: 1,
  source: "Company",
  version: '"1"',
  businessLimit: null,
};
const asha = { id: "e1", code: "ATS-000001", name: "Asha A" };
const claim = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  number: "RC-2026-001",
  type: { id: "t-taxi", code: "TAXI", name: "Taxi", group: "business" },
  expenseDate: "2026-11-21",
  value: "840.00",
  purpose: "Cab to the client office",
  project: null,
  billKept: true,
  bills: [],
  status: "approved",
  approver: null,
  submittedAt: "2026-11-22T09:30:00Z",
  managerDecidedAt: null,
  verifiedAt: null,
  rejectedAt: null,
  rejectReason: null,
  withdrawnAt: null,
  paidPeriod: null,
  businessLimit: null,
  sentBack: null,
  replaces: null,
  ...over,
});

describe("Sending a claim back (Z-26b)", () => {
  it("lets payroll send a claim back with a note", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.method === "GET" && c.url === "/payroll/reimbursements")
        return [200, { toVerify: 1, toVerifyTotal: "840.00", verified: 0, verifiedTotal: "0.00", missingBills: 0, claims: [{ employee: asha, claim: claim() }] }];
      if (c.method === "GET" && c.url === "/payroll/claim-types") return [200, { suggested: { effectiveFrom: "2026-04-01", source: "x", missing: 0 }, data: [] }];
      if (c.method === "POST") return [200, { employee: asha, claim: claim({ status: "sent_back" }) }];
      return [404];
    });
    render(<PayrollReimbursements api={f.api} canManage canSettings canReadTypes selfId={null} />);
    const table = await screen.findByRole("table", { name: "Claims to verify" });
    await user.click(within(table).getByRole("button", { name: "Send back RC-2026-001" }));
    const dialog = await screen.findByRole("dialog", { name: "Send this claim back?" });
    await user.click(within(dialog).getByRole("button", { name: "Send back" }));
    expect(within(dialog).getByText("Give a reason, in 3 to 300 characters.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/^What to change/), "Attach the cab receipt");
    await user.click(within(dialog).getByRole("button", { name: "Send back" }));
    await waitFor(() => expect(f.calls.find((c) => c.url === "/payroll/reimbursements/c1/send-back")?.body).toEqual({ note: "Attach the cab receipt" }));
    expect(await screen.findByText("RC-2026-001 sent back")).toBeTruthy();
  });

  it("shows the employee the note and claims again from it", async () => {
    const user = userEvent.setup();
    const back = claim({ status: "sent_back", sentBack: { note: "Attach the cab receipt", at: "2026-11-24T05:30:00Z", claimedAgain: null } });
    const f = routedApi((c) => {
      if (c.method === "GET" && c.url === "/me/reimbursements")
        return [
          200,
          {
            taxYear: { start: "2026-04-01", end: "2027-03-31" },
            approver: null,
            rules: { billThreshold: "1000000.00", managerFirst: false, benefitTypesEnabled: true, version: 2, source: "Company" },
            types: [{ type: TAXI, yearLimit: null, used: "0.00", left: null }],
            claims: [back],
            totals: { claimed: "0.00", claims: 0, waiting: "0.00", waitingClaims: 0, verified: "0.00", verifiedClaims: 0 },
          },
        ];
      if (c.method === "GET" && c.url === "/team/reimbursements") return [200, { waiting: 0, waitingTotal: "0.00", claims: [] }];
      if (c.method === "GET" && c.url === "/me/assignments") return [200, { data: [], page: { limit: 100, nextCursor: null } }];
      if (c.method === "POST") return [201, claim({ id: "c2", number: "RC-2026-002", replaces: "RC-2026-001" })];
      return [404];
    });
    render(<MyReimbursements api={f.api} />);
    const table = await screen.findByRole("table", { name: "Your claims" });
    expect(within(table).getByText("Sent back")).toBeTruthy();
    await user.click(within(table).getByRole("button", { name: /RC-2026-001/ }));
    const sheet = await screen.findByRole("dialog", { name: /Taxi/ });
    expect(within(sheet).getByText("Attach the cab receipt")).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Claim again" }));
    const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
    expect(within(form).getByText("Claiming again RC-2026-001, sent back: Attach the cab receipt")).toBeTruthy();
    expect(within(form).getByRole("radio", { name: "Taxi" }).getAttribute("aria-checked")).toBe("true");
    expect((within(form).getByLabelText(/^Amount/) as HTMLInputElement).value).toBe("840.00");
    expect((within(form).getByLabelText(/^What was it for\?/) as HTMLInputElement).value).toBe("Cab to the client office");
    await user.click(within(form).getByRole("button", { name: "Submit claim" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST")).toBe(true));
    expect(f.calls.find((c) => c.method === "POST")!.body).toMatchObject({ typeId: "t-taxi", value: "840.00", replacesClaimId: "c1", expenseDate: "2026-11-21" });
  });
});
