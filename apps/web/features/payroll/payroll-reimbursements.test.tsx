// Payroll's reimbursements (CLM-001; IMP-113; Reimbursements.dc.html, payroll view): key figures,
// "To verify" with verify and reject (a reason), never one's own, "All claims", and "Policy"
// with the claim types, their edit (If-Match) and the suggested set.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PayrollReimbursements } from "./payroll-reimbursements";

const person = (id: string, code: string, name: string) => ({ id, code, name });
const asha = person("e1", "ATS-000001", "Asha A");
const meena = person("e4", "ATS-000104", "Meena Krishnan");
const arjun = person("e3", "ATS-000103", "Arjun Subramanian");

const claim = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  number: "RC-2026-001",
  type: { id: "t-hotel", code: "HOTEL", name: "Hotel stay", group: "business" },
  expenseDate: "2026-11-21",
  value: "8900.00",
  purpose: "Two nights in Bengaluru for the client workshop",
  project: null,
  billKept: true,
  status: "approved",
  approver: "Priya Venkatesh",
  submittedAt: "2026-11-22T09:30:00Z",
  managerDecidedAt: "2026-11-23T09:30:00Z",
  verifiedAt: null,
  rejectedAt: null,
  rejectReason: null,
  withdrawnAt: null,
  paidPeriod: null,
  ...over,
});
const list = (over: Record<string, unknown> = {}) => ({
  toVerify: 2,
  toVerifyTotal: "10500.00",
  verified: 1,
  verifiedTotal: "15200.00",
  missingBills: 1,
  claims: [
    { employee: asha, claim: claim() },
    { employee: meena, claim: claim({ id: "c2", number: "RC-2026-002", type: { id: "t-phone", code: "PHONE", name: "Phone & internet", group: "benefit" }, value: "1600.00", billKept: false, approver: null, managerDecidedAt: null }) },
    { employee: arjun, claim: claim({ id: "c3", number: "RC-2026-003", value: "15200.00", status: "verified", verifiedAt: "2026-11-28T05:30:00Z" }) },
    { employee: meena, claim: claim({ id: "c4", number: "RC-2026-004", value: "999.00", status: "verified", verifiedAt: "2026-11-02T05:30:00Z", paidPeriod: "2026-11" }) },
    { employee: arjun, claim: claim({ id: "c5", number: "RC-2026-005", value: "740.00", status: "submitted", managerDecidedAt: null }) },
  ],
  ...over,
});
const claimType = (over: Record<string, unknown> = {}) => ({
  id: "t-fuel",
  code: "FUEL",
  name: "Fuel & vehicle upkeep",
  group: "benefit",
  limit: "1600.00",
  period: "month",
  limitNote: "₹1,600 / month",
  proof: "Fuel or service bills",
  billRequired: true,
  managerStep: false,
  taxTreatment: "exempt",
  active: true,
  sortOrder: 1,
  source: "Provisional default (BR-CLM-001 open)",
  version: '"7"',
  ...over,
});
const types = (over: Record<string, unknown> = {}) => ({
  suggested: { effectiveFrom: "2026-04-01", source: "Provisional default (BR-CLM-001 and BR-APR-001 open)", missing: 3 },
  data: [
    claimType(),
    claimType({ id: "t-lta", code: "LTA", name: "Leave travel (LTA)", limit: "30000.00", period: "year", limitNote: "₹30,000 / year · 2 trips in 4 years", proof: "Tickets and boarding passes", taxTreatment: "old_regime", sortOrder: 3 }),
    claimType({ id: "t-hotel", code: "HOTEL", name: "Hotel stay", group: "business", limit: null, period: "none", limitNote: "₹4,500 / night metro", proof: "Hotel invoice", billRequired: false, managerStep: true, sortOrder: 7 }),
    claimType({ id: "t-gift", code: "GIFT", name: "Festival gift", limit: "5000.00", period: "year", limitNote: "", proof: "Invoice", taxTreatment: "taxable", active: false, sortOrder: 20 }),
  ],
  ...over,
});

type Over = (c: Call) => [number, unknown?] | undefined;
function setup(body: unknown = list(), over: Over = () => undefined, typesBody: unknown = types()) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.method === "GET" && c.url === "/payroll/reimbursements") return [200, body];
    if (c.method === "GET" && c.url === "/payroll/claim-types") return [200, typesBody];
    if (c.method === "POST" && c.url === "/payroll/claim-types/suggested") return [200, types({ suggested: { effectiveFrom: "2026-04-01", source: "x", missing: 0 } })];
    if (c.method === "PUT") return [200, claimType({ version: '"8"' })];
    if (c.method === "POST") return [200, { employee: asha, claim: claim({ status: "verified" }) }];
    return [404];
  });
}
type Props = Partial<{ canManage: boolean; canSettings: boolean; canReadTypes: boolean; selfId: string | null }>;
const view = (api: ReturnType<typeof setup>["api"], p: Props = {}) => (
  <PayrollReimbursements api={api} canManage={p.canManage ?? true} canSettings={p.canSettings ?? true} canReadTypes={p.canReadTypes ?? true} selfId={p.selfId ?? null} />
);

describe("PayrollReimbursements", () => {
  it("shows the key figures and the claims waiting for payroll", async () => {
    render(view(setup().api));
    const kpis = await screen.findByRole("region", { name: "Reimbursements at a glance" });
    expect(within(kpis).getByText("Waiting for payroll")).toBeTruthy();
    expect(within(kpis).getByText("2")).toBeTruthy();
    expect(within(kpis).getByText("₹10,500 approved by managers")).toBeTruthy();
    expect(within(kpis).getByText("₹15,200")).toBeTruthy();
    expect(within(kpis).getByText("Added to the next payroll run")).toBeTruthy();
    expect(within(kpis).getByText("1")).toBeTruthy();
    const tabs = screen.getByRole("tablist", { name: "Sections" });
    expect(within(tabs).getByRole("tab", { name: "To verify" }).getAttribute("aria-selected")).toBe("true");
    const table = screen.getByRole("table", { name: "Claims to verify" });
    // Only approved claims wait for payroll.
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getByText("Asha A")).toBeTruthy();
    expect(within(table).getByText("Missing")).toBeTruthy();
  });

  it("verifies a claim", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(view(f.api));
    await user.click(await screen.findByRole("button", { name: "Verify RC-2026-001" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/payroll/reimbursements/c1/verify")).toBe(true));
    expect(await screen.findByText("RC-2026-001 verified")).toBeTruthy();
    await waitFor(() => expect(f.calls.filter((c) => c.url === "/payroll/reimbursements" && c.method === "GET")).toHaveLength(2));
  });

  it("rejects a claim with a reason", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(view(f.api));
    await user.click(await screen.findByRole("button", { name: "Reject RC-2026-002" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject this claim?" });
    await user.click(within(dialog).getByRole("button", { name: "Reject claim" }));
    expect(within(dialog).getByText("Give a reason, in 3 to 300 characters.")).toBeTruthy();
    expect(f.calls.some((c) => c.method === "POST")).toBe(false);
    await user.type(within(dialog).getByLabelText(/^Reason/), "The bill is not in the employee's name");
    await user.click(within(dialog).getByRole("button", { name: "Reject claim" }));
    await waitFor(() => expect(f.calls.find((c) => c.url === "/payroll/reimbursements/c2/reject")?.body).toEqual({ reason: "The bill is not in the employee's name" }));
  });

  it("never decides one's own claim, and only salary managers decide", async () => {
    const { unmount } = render(view(setup().api, { selfId: "e1" }));
    const table = await screen.findByRole("table", { name: "Claims to verify" });
    expect(within(table).getByText("Your claim")).toBeTruthy();
    expect(within(table).queryByRole("button", { name: "Verify RC-2026-001" })).toBeNull();
    expect(within(table).getByRole("button", { name: "Verify RC-2026-002" })).toBeTruthy();
    unmount();
    render(view(setup().api, { canManage: false }));
    await screen.findByRole("table", { name: "Claims to verify" });
    expect(screen.queryByRole("button", { name: /^Verify RC/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Reject RC/ })).toBeNull();
  });

  it("says when a claim was decided since, in words", async () => {
    const user = userEvent.setup();
    const f = setup(list(), (c) => (c.method === "POST" ? [409, { type: "about:blank", title: "Conflict", status: 409, code: "not_pending" }] : undefined));
    render(view(f.api));
    await user.click(await screen.findByRole("button", { name: "Verify RC-2026-001" }));
    expect(await screen.findByText("This claim has been decided or withdrawn since. Refresh to see it.")).toBeTruthy();
  });

  it("lists every claim and opens one, with verify in its record", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(view(f.api));
    await user.click(await screen.findByRole("tab", { name: "All claims" }));
    const table = await screen.findByRole("table", { name: "All claims" });
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    expect(within(within(table).getByRole("row", { name: /RC-2026-004/ })).getByText("Paid")).toBeTruthy();
    expect(within(table).queryByRole("button", { name: /^Verify/ })).toBeNull();
    await user.click(within(table).getByRole("button", { name: "Open RC-2026-001" }));
    const sheet = await screen.findByRole("dialog", { name: "Hotel stay" });
    expect(within(sheet).getByText(/Asha A/)).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Verify for payroll" }));
    await waitFor(() => expect(f.calls.some((c) => c.url === "/payroll/reimbursements/c1/verify")).toBe(true));
  });

  it("says when nothing waits for payroll", async () => {
    render(view(setup(list({ toVerify: 0, toVerifyTotal: "0.00", verified: 0, verifiedTotal: "0.00", missingBills: 0, claims: [] })).api));
    expect(await screen.findByText("No claims to verify")).toBeTruthy();
  });

  it("shows an error with a retry", async () => {
    const user = userEvent.setup();
    let fail = true;
    const f = setup(list(), (c) => (c.url === "/payroll/reimbursements" && fail ? [500] : undefined));
    render(view(f.api));
    const alert = await screen.findByRole("alert");
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Claims to verify" })).toBeTruthy();
  });

  it("shows the policy: types by group, who approves, the tax, and the provisional source", async () => {
    const user = userEvent.setup();
    render(view(setup().api));
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    expect(await screen.findByRole("note")).toBeTruthy();
    const benefits = await screen.findByRole("table", { name: "Tax-free benefits" });
    const lta = within(benefits).getByRole("row", { name: /Leave travel/ });
    expect(within(lta).getByText("₹30,000 / year · 2 trips in 4 years")).toBeTruthy();
    expect(within(lta).getByText("Payroll")).toBeTruthy();
    expect(within(lta).getByText("Exempt in the old regime")).toBeTruthy();
    // A limit without a note shows the limit itself; a type out of use says so.
    const gift = within(benefits).getByRole("row", { name: /Festival gift/ });
    expect(within(gift).getByText("₹5,000 / year")).toBeTruthy();
    expect(within(gift).getByText("Not in use")).toBeTruthy();
    expect(within(gift).getByText("Taxable")).toBeTruthy();
    const business = screen.getByRole("table", { name: "Business expenses" });
    expect(within(within(business).getByRole("row", { name: /Hotel stay/ })).getByText("Manager, then payroll")).toBeTruthy();
    expect(screen.getByText(/Provisional defaults/)).toBeTruthy();
  });

  it("edits a claim type with its version", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(view(f.api));
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    await user.click(await screen.findByRole("button", { name: "Edit Fuel & vehicle upkeep" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit claim type" });
    const note = within(dialog).getByLabelText(/^Limit note/);
    await user.clear(note);
    await user.type(note, "₹1,800 / month");
    const limit = within(dialog).getByLabelText(/^Limit \(₹\)/);
    await user.clear(limit);
    await user.type(limit, "1800");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "PUT")).toBe(true));
    const put = f.calls.find((c) => c.method === "PUT")!;
    expect(put.url).toBe("/payroll/claim-types/t-fuel");
    expect(put.headers.get("If-Match")).toBe('"7"');
    expect(put.body).toEqual({
      name: "Fuel & vehicle upkeep",
      group: "benefit",
      limit: "1800.00",
      period: "month",
      limitNote: "₹1,800 / month",
      proof: "Fuel or service bills",
      billRequired: true,
      managerStep: false,
      taxTreatment: "exempt",
      active: true,
      sortOrder: 1,
    });
    expect(await screen.findByText("Fuel & vehicle upkeep updated")).toBeTruthy();
  });

  it("refuses an edit made over someone else's", async () => {
    const user = userEvent.setup();
    render(view(setup(list(), (c) => (c.method === "PUT" ? [412] : undefined)).api));
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    await user.click(await screen.findByRole("button", { name: "Edit Hotel stay" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit claim type" });
    // Actuals have no limit to enter.
    expect((within(dialog).getByLabelText(/^Limit \(₹\)/) as HTMLInputElement).disabled).toBe(true);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Someone else changed this record. Refresh the page and try again.")).toBeTruthy();
  });

  it("adds the suggested types, and offers them when there are none", async () => {
    const user = userEvent.setup();
    const f = setup();
    const { unmount } = render(view(f.api));
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    await user.click(await screen.findByRole("button", { name: "Add suggested types (3)" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/payroll/claim-types/suggested")).toBe(true));
    expect(await screen.findByText("Suggested types added")).toBeTruthy();
    unmount();
    render(view(setup(list(), () => undefined, types({ suggested: { effectiveFrom: "2026-04-01", source: "x", missing: 10 }, data: [] })).api));
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    expect(await screen.findByText("No claim types yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add suggested types (10)" })).toBeTruthy();
  });

  it("lets only settings managers change types, and hides the policy from those who cannot read it", async () => {
    const user = userEvent.setup();
    const { unmount } = render(view(setup().api, { canSettings: false }));
    await user.click(await screen.findByRole("tab", { name: "Policy" }));
    await screen.findByRole("table", { name: "Tax-free benefits" });
    expect(screen.queryByRole("button", { name: /^Edit / })).toBeNull();
    expect(screen.queryByRole("button", { name: /Add suggested types/ })).toBeNull();
    unmount();
    render(view(setup().api, { canReadTypes: false, canSettings: false }));
    await screen.findByRole("table", { name: "Claims to verify" });
    expect(screen.queryByRole("tab", { name: "Policy" })).toBeNull();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(view(setup().api));
    await screen.findByRole("table", { name: "Claims to verify" });
    expect(await axeViolations(container)).toEqual([]);
  });
});
