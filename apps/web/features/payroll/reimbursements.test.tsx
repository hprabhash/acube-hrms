// The employee's reimbursements (CLM-001; IMP-113; Reimbursements.dc.html, employee and manager
// views): key figures and tax-free balances from the API, the claims table with its status
// segment, the record sheet with withdraw, the claim form with its checks, and the team's claims
// decided through the approvals inbox.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyReimbursements } from "./reimbursements";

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
  version: '"1"',
  ...over,
});
const FUEL = claimType();
const BOOKS = claimType({ id: "t-books", code: "BOOKS", name: "Books & learning", limit: "6000.00", period: "year", limitNote: "₹6,000 / year", proof: "Invoice", taxTreatment: "taxable", sortOrder: 4 });
const HOTEL = claimType({
  id: "t-hotel",
  code: "HOTEL",
  name: "Hotel stay",
  group: "business",
  limit: null,
  period: "none",
  limitNote: "₹4,500 / night metro",
  proof: "Hotel invoice",
  billRequired: false,
  managerStep: true,
  sortOrder: 7,
});
const ref = (t: { id: string; code: string; name: string; group: string }) => ({ id: t.id, code: t.code, name: t.name, group: t.group });

const claim = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  number: "RC-2026-001",
  type: ref(HOTEL),
  expenseDate: "2026-11-21",
  value: "8900.00",
  purpose: "Two nights in Bengaluru for the client workshop",
  project: null,
  billKept: true,
  status: "submitted",
  approver: "Priya Venkatesh",
  submittedAt: "2026-11-22T09:30:00Z",
  managerDecidedAt: null,
  verifiedAt: null,
  rejectedAt: null,
  rejectReason: null,
  withdrawnAt: null,
  paidPeriod: null,
  bills: [],
  ...over,
});
const CLAIMS = [
  claim(),
  claim({ id: "c2", number: "RC-2026-002", type: ref(FUEL), expenseDate: "2026-11-02", value: "1600.00", purpose: "Fuel bills for October", status: "verified", approver: null, verifiedAt: "2026-11-20T05:30:00Z", paidPeriod: "2026-11" }),
  claim({ id: "c3", number: "RC-2026-003", type: ref(BOOKS), expenseDate: "2026-12-01", value: "2350.00", purpose: "Data systems book", status: "verified", approver: null, verifiedAt: "2026-12-05T05:30:00Z" }),
  claim({
    id: "c4",
    number: "RC-2026-004",
    expenseDate: "2026-10-18",
    value: "1420.00",
    purpose: "Team lunch on a client visit",
    status: "rejected",
    managerDecidedAt: "2026-10-20T05:30:00Z",
    rejectedAt: "2026-10-20T05:30:00Z",
    rejectReason: "Client entertainment needs pre-approval",
  }),
  claim({ id: "c5", number: "RC-2026-005", value: "700.00", purpose: "Cab booked twice", status: "withdrawn", withdrawnAt: "2026-11-23T05:30:00Z" }),
  claim({ id: "c6", number: "RC-2026-006", value: "3100.00", purpose: "One night in Coimbatore", billKept: false, status: "approved", managerDecidedAt: "2026-11-25T05:30:00Z", project: { id: "p1", name: "Customer portal rebuild" } }),
];
// The IMP-113 tests run with the company's claim settings (IMP-166) out of the way: no bill upload
// in reach, the type decides the manager step, benefit types on. The upload tests set the owner's.
const OUT_OF_THE_WAY = { billThreshold: "1000000.00", managerFirst: false, benefitTypesEnabled: true, version: 2, source: "Company setting" };
const OWNER = { billThreshold: "500.00", managerFirst: true, benefitTypesEnabled: false, version: 1, source: "Owner decision 2026-12-16 (item 13)" };
const mine = (over: Record<string, unknown> = {}) => ({
  taxYear: { start: "2026-04-01", end: "2027-03-31" },
  approver: "Priya Venkatesh",
  rules: OUT_OF_THE_WAY,
  types: [
    { type: FUEL, yearLimit: "19200.00", used: "12800.00", left: "6400.00" },
    { type: BOOKS, yearLimit: "6000.00", used: "5600.00", left: "400.00" },
    { type: HOTEL, yearLimit: null, used: "12000.00", left: null },
  ],
  claims: CLAIMS,
  totals: { claimed: "16950.00", claims: 4, waiting: "12000.00", waitingClaims: 2, verified: "3950.00", verifiedClaims: 2 },
  ...over,
});
const assignment = (id: string, projectId: string, name: string) => ({
  id,
  project: { id: projectId, code: projectId.toUpperCase(), name },
  employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
  startDate: "2026-04-01",
  endDate: null,
  allocationPercent: "50.00",
  billable: true,
  roleOnProject: null,
  version: '"1"',
});
const ASSIGNMENTS = { data: [assignment("a1", "p1", "Customer portal rebuild"), assignment("a2", "p2", "Fleet tracking app")], page: { limit: 100, nextCursor: null } };
const NO_TEAM = { waiting: 0, waitingTotal: "0.00", claims: [] };
const team = () => ({
  waiting: 1,
  waitingTotal: "740.00",
  claims: [
    {
      employee: { id: "e3", code: "ATS-000103", name: "Arjun Subramanian" },
      claim: claim({ id: "c9", number: "RC-2026-009", type: { id: "t-conv", code: "CONVEY", name: "Local conveyance", group: "business" }, value: "740.00", purpose: "Office to the client and back, 3 days", approver: "Asha A" }),
      approval: { requestId: "r1", stepId: "s1", pending: true },
    },
    {
      employee: { id: "e4", code: "ATS-000104", name: "Meena Krishnan" },
      claim: claim({ id: "c10", number: "RC-2026-010", status: "approved", approver: "Asha A", managerDecidedAt: "2026-11-25T05:30:00Z" }),
      approval: { requestId: "r2", stepId: "s2", pending: false },
    },
  ],
});

type Over = (c: Call) => [number, unknown?] | undefined;
function setup(body: unknown = mine(), over: Over = () => undefined, teamBody: unknown = NO_TEAM) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.method === "GET" && c.url === "/me/reimbursements") return [200, body];
    if (c.method === "GET" && c.url === "/team/reimbursements") return [200, teamBody];
    if (c.method === "GET" && c.url === "/me/assignments") return [200, ASSIGNMENTS];
    if (c.method === "POST" && c.url === "/me/reimbursements") return [201, claim({ id: "c7", number: "RC-2026-007", value: (c.body as { value: string }).value })];
    if (c.method === "POST" && c.url.endsWith("/withdraw")) return [200, claim({ status: "withdrawn", withdrawnAt: "2026-12-15T05:30:00Z" })];
    if (c.method === "POST" && c.url.endsWith("/decision")) return [200, {}];
    return [404];
  });
}

describe("MyReimbursements", () => {
  it("says it is loading", () => {
    render(<MyReimbursements api={setup().api} />);
    expect(screen.getByRole("status", { name: "Loading your claims" })).toBeTruthy();
  });

  it("shows the key figures and the tax-free balances from the API", async () => {
    render(<MyReimbursements api={setup().api} />);
    const kpis = await screen.findByRole("region", { name: "Reimbursements at a glance" });
    expect(within(kpis).getByText("₹16,950")).toBeTruthy();
    expect(within(kpis).getByText("4 claims")).toBeTruthy();
    expect(within(kpis).getByText("₹12,000")).toBeTruthy();
    expect(within(kpis).getByText("₹3,950")).toBeTruthy();
    expect(within(kpis).getByText("Paid with the next salary")).toBeTruthy();
    // ₹6,400 of fuel and ₹400 of books are left; the hotel has no year limit.
    expect(within(kpis).getByText("₹6,800")).toBeTruthy();
    expect(within(kpis).getByText("Tax year 2026–27")).toBeTruthy();
    const benefits = screen.getByRole("region", { name: "Your tax-free benefits · Tax year 2026–27" });
    expect(within(benefits).getAllByRole("button")).toHaveLength(2);
    // Each card is a named group with a visible "Claim" button (axe label-content-name-mismatch).
    const fuel = within(benefits).getByRole("group", { name: "Fuel & vehicle upkeep" });
    expect(within(fuel).getByRole("button", { name: "Claim Fuel & vehicle upkeep, ₹6,400 left" })).toBeTruthy();
    expect(within(fuel).getByText("₹12,800 of ₹19,200")).toBeTruthy();
    expect(within(fuel).getByText("₹1,600 / month")).toBeTruthy();
    expect(within(fuel).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("67");
    const books = within(benefits).getByRole("group", { name: "Books & learning" });
    expect(within(books).getByRole("button", { name: "Claim Books & learning, ₹400 left" })).toBeTruthy();
    expect(within(books).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("93");
  });

  it("lists the claims and filters them by status and search", async () => {
    const user = userEvent.setup();
    render(<MyReimbursements api={setup().api} />);
    const table = await screen.findByRole("table", { name: "Your claims" });
    expect(within(table).getAllByRole("row")).toHaveLength(7);
    const row = (n: string) => within(table).getByRole("row", { name: new RegExp(n) });
    expect(within(row("RC-2026-001")).getByText("Submitted")).toBeTruthy();
    expect(within(row("RC-2026-001")).getByText("21 Nov 2026")).toBeTruthy();
    expect(within(row("RC-2026-001")).getByText("₹8,900")).toBeTruthy();
    expect(within(row("RC-2026-002")).getByText("Paid")).toBeTruthy();
    expect(within(row("RC-2026-003")).getByText("Verified")).toBeTruthy();
    expect(within(row("RC-2026-004")).getByText("Rejected")).toBeTruthy();
    expect(within(row("RC-2026-005")).getByText("Withdrawn")).toBeTruthy();
    expect(within(row("RC-2026-006")).getByText("Approved")).toBeTruthy();
    expect(within(row("RC-2026-006")).getByText("Missing")).toBeTruthy();
    expect(within(row("RC-2026-001")).getByText("Yes")).toBeTruthy();

    const seg = screen.getByRole("radiogroup", { name: "Status" });
    await user.click(within(seg).getByRole("radio", { name: /^In progress/ }));
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    await user.click(within(seg).getByRole("radio", { name: /^Paid/ }));
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getByText(/RC-2026-002/)).toBeTruthy();
    await user.click(within(seg).getByRole("radio", { name: /^Rejected/ }));
    expect(within(table).getByText(/RC-2026-004/)).toBeTruthy();
    await user.click(within(seg).getByRole("radio", { name: /^All/ }));
    await user.type(screen.getByRole("searchbox", { name: "Search claims" }), "coimbatore");
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("Showing 1 of 6")).toBeTruthy();
    await user.clear(screen.getByRole("searchbox", { name: "Search claims" }));
    await user.type(screen.getByRole("searchbox", { name: "Search claims" }), "nothing like this");
    expect(screen.getByText("Nothing matches")).toBeTruthy();
  });

  it("opens a claim's record and withdraws it", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(<MyReimbursements api={f.api} />);
    await user.click(await screen.findByRole("button", { name: "Open RC-2026-001" }));
    const sheet = await screen.findByRole("dialog", { name: "Hotel stay" });
    expect(within(sheet).getByText(/RC-2026-001/)).toBeTruthy();
    const steps = within(sheet).getByRole("list", { name: "Progress" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(4);
    expect(within(steps).getByText("Priya Venkatesh")).toBeTruthy();
    expect(within(sheet).getByText("Not billable")).toBeTruthy();
    await user.click(within(sheet).getByRole("button", { name: "Withdraw claim" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/reimbursements/c1/withdraw")).toBe(true));
    expect(await screen.findByText("RC-2026-001 withdrawn")).toBeTruthy();
    await waitFor(() => expect(f.calls.filter((c) => c.url === "/me/reimbursements" && c.method === "GET")).toHaveLength(2));
  });

  it("shows a rejection's reason, a missing bill and the month a claim was paid", async () => {
    const user = userEvent.setup();
    render(<MyReimbursements api={setup().api} />);
    await user.click(await screen.findByRole("button", { name: "Open RC-2026-004" }));
    let sheet = await screen.findByRole("dialog", { name: "Hotel stay" });
    expect(within(sheet).getByText("Client entertainment needs pre-approval")).toBeTruthy();
    expect(within(sheet).queryByRole("button", { name: "Withdraw claim" })).toBeNull();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Open RC-2026-006" }));
    sheet = await screen.findByRole("dialog", { name: "Hotel stay" });
    expect(within(sheet).getByText("Bill missing")).toBeTruthy();
    expect(within(sheet).queryByRole("button", { name: /Upload bill/ })).toBeNull();
    expect(within(sheet).getByText("Customer portal rebuild")).toBeTruthy();
    // Approved is still the owner's to withdraw (the API's rule).
    expect(within(sheet).getByRole("button", { name: "Withdraw claim" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Open RC-2026-002" }));
    sheet = await screen.findByRole("dialog", { name: "Fuel & vehicle upkeep" });
    expect(within(sheet).getByText("Nov 2026 payroll")).toBeTruthy();
    expect(within(within(sheet).getByRole("list", { name: "Progress" })).getByText("Not needed")).toBeTruthy();
  });

  it("checks the claim before sending it", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(<MyReimbursements api={f.api} />);
    await user.click(await screen.findByRole("button", { name: "New claim" }));
    const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
    await user.click(within(form).getByRole("button", { name: "Submit claim" }));
    expect(within(form).getByText("Claim type is required.")).toBeTruthy();
    expect(within(form).getByText("Expense date is required.")).toBeTruthy();
    expect(within(form).getByText("Amount is required.")).toBeTruthy();
    expect(within(form).getByText("What was it for? is required.")).toBeTruthy();
    await user.click(within(form).getByRole("radio", { name: "Books & learning" }));
    await user.type(within(form).getByLabelText(/^Expense date/), "2026-12-01");
    await user.type(within(form).getByLabelText(/^Amount/), "500");
    await user.type(within(form).getByLabelText(/^What was it for\?/), "Course fee");
    await user.click(within(form).getByRole("switch", { name: "I have the bill or receipt" }));
    await user.click(within(form).getByRole("button", { name: "Submit claim" }));
    expect(within(form).getByText("Only ₹400 of your Books & learning limit is left this year.")).toBeTruthy();
    expect(within(form).getByText("Books & learning needs a bill.")).toBeTruthy();
    expect(f.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("works the status segment and the claim type with the keyboard (one tab stop, arrows select)", async () => {
    const user = userEvent.setup();
    render(<MyReimbursements api={setup().api} />);
    const table = await screen.findByRole("table", { name: "Your claims" });
    const seg = screen.getByRole("radiogroup", { name: "Status" });
    const all = within(seg).getByRole("radio", { name: /^All/ });
    expect(within(seg).getAllByRole("radio").map((r) => r.tabIndex)).toEqual([0, -1, -1, -1]);
    all.focus();
    await user.keyboard("{ArrowRight}");
    const progress = within(seg).getByRole("radio", { name: /^In progress/ });
    expect(document.activeElement).toBe(progress);
    expect(progress.getAttribute("aria-checked")).toBe("true");
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(within(seg).getByRole("radio", { name: /^Rejected/ }).getAttribute("aria-checked")).toBe("true");

    await user.click(screen.getByRole("button", { name: "New claim" }));
    const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
    const types = within(form).getByRole("radiogroup", { name: "Claim type" });
    const radios = within(types).getAllByRole("radio");
    // Nothing chosen yet: the first type is the group's tab stop.
    expect(radios.map((r) => r.tabIndex)).toEqual([0, ...radios.slice(1).map(() => -1)]);
    radios[0]!.focus();
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(radios.at(-1));
    expect(radios.at(-1)!.getAttribute("aria-checked")).toBe("true");
    await user.keyboard("{Home}");
    expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
  });

  it("names who decides and submits a claim", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(<MyReimbursements api={f.api} />);
    await user.click(await screen.findByRole("button", { name: "New claim" }));
    const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
    await user.click(within(form).getByRole("radio", { name: "Fuel & vehicle upkeep" }));
    expect(within(form).getByText("Goes to payroll")).toBeTruthy();
    await user.click(within(form).getByRole("radio", { name: "Hotel stay" }));
    expect(within(form).getByText("Goes to Priya Venkatesh, then payroll")).toBeTruthy();
    await user.type(within(form).getByLabelText(/^Expense date/), "2026-12-02");
    await user.type(within(form).getByLabelText(/^Amount/), "900");
    await user.type(within(form).getByLabelText(/^What was it for\?/), "Hotel near the client office");
    const project = within(form).getByRole("radiogroup", { name: "Client project (if billable)" });
    expect(within(project).getByRole("radio", { name: "Not billable" }).getAttribute("aria-checked")).toBe("true");
    await user.click(within(project).getByRole("radio", { name: "Customer portal rebuild" }));
    expect(within(form).getByText("Verified claims are paid with the next salary run.")).toBeTruthy();
    await user.click(within(form).getByRole("button", { name: "Submit claim" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/reimbursements")).toBe(true));
    const post = f.calls.find((c) => c.method === "POST" && c.url === "/me/reimbursements")!;
    expect(post.body).toEqual({ typeId: "t-hotel", expenseDate: "2026-12-02", value: "900.00", purpose: "Hotel near the client office", projectId: "p1", billKept: true });
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
    expect(await screen.findByText("Claim submitted · ₹900")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "New reimbursement claim" })).toBeNull());
  });

  it("puts the API's refusals on their fields", async () => {
    const user = userEvent.setup();
    const f = setup(mine(), (c) =>
      c.method === "POST" && c.url === "/me/reimbursements"
        ? [422, { type: "about:blank", title: "Invalid", status: 422, errors: [{ pointer: "/expenseDate", code: "range", detail: "x" }] }]
        : undefined,
    );
    render(<MyReimbursements api={f.api} />);
    await user.click(await screen.findByRole("button", { name: "New claim" }));
    const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
    await user.click(within(form).getByRole("radio", { name: "Hotel stay" }));
    await user.type(within(form).getByLabelText(/^Expense date/), "2026-12-02");
    await user.type(within(form).getByLabelText(/^Amount/), "900");
    await user.type(within(form).getByLabelText(/^What was it for\?/), "Hotel stay");
    await user.click(within(form).getByRole("button", { name: "Submit claim" }));
    expect(await within(form).findByText("The expense date cannot be in the future or before last tax year.")).toBeTruthy();
    expect(within(form).getByLabelText(/^Expense date/).getAttribute("aria-invalid")).toBe("true");
  });

  it("opens the form on a benefit's type from its card", async () => {
    const user = userEvent.setup();
    render(<MyReimbursements api={setup().api} />);
    await user.click(await screen.findByRole("button", { name: "Claim Fuel & vehicle upkeep, ₹6,400 left" }));
    const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
    expect(within(form).getByRole("radio", { name: "Fuel & vehicle upkeep" }).getAttribute("aria-checked")).toBe("true");
    expect(within(form).getByRole("switch", { name: "I have the bill or receipt" }).getAttribute("aria-checked")).toBe("true");
  });

  it("leaves out the project when no assignment can be read", async () => {
    const user = userEvent.setup();
    render(<MyReimbursements api={setup(mine(), (c) => (c.url === "/me/assignments" ? [403, { code: "forbidden" }] : undefined)).api} />);
    await user.click(await screen.findByRole("button", { name: "New claim" }));
    const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
    expect(within(form).queryByRole("radiogroup", { name: "Client project (if billable)" })).toBeNull();
  });

  it("says when there are no claims yet, and when no claim types are set up", async () => {
    const { unmount } = render(<MyReimbursements api={setup(mine({ claims: [] })).api} />);
    expect(await screen.findByText("No claims yet")).toBeTruthy();
    unmount();
    render(<MyReimbursements api={setup(mine({ claims: [], types: [] })).api} />);
    expect(await screen.findByText(/Payroll has not set up claim types yet/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "New claim" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("region", { name: /Your tax-free benefits/ })).toBeNull();
  });

  // The API sends null for an empty list here (Go nil slices: TeamReimbursements.claims with no
  // team claims, MyReimbursements.types with no types); found by the real-API journey.
  it("reads a null list from the API as empty", async () => {
    render(<MyReimbursements api={setup(mine({ claims: [], types: null }), undefined, { waiting: 0, waitingTotal: "0.00", claims: null }).api} />);
    expect(await screen.findByText("No claims yet")).toBeTruthy();
    expect(screen.getByText(/Payroll has not set up claim types yet/)).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("explains an account with no employee record, and retries after an error", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <MyReimbursements api={setup(mine(), (c) => (c.url === "/me/reimbursements" ? [409, { code: "no_employee_record" }] : undefined)).api} />,
    );
    expect(await screen.findByText("No claims for this account")).toBeTruthy();
    unmount();
    let fail = true;
    const f = setup(mine(), (c) => (c.url === "/me/reimbursements" && fail ? [500] : undefined));
    render(<MyReimbursements api={f.api} />);
    const alert = await screen.findByRole("alert");
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Your claims" })).toBeTruthy();
  });

  it("shows no team tabs to someone who approves no claim", async () => {
    render(<MyReimbursements api={setup().api} />);
    await screen.findByRole("table", { name: "Your claims" });
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("shows the team's claims first and decides them through the approvals inbox", async () => {
    const user = userEvent.setup();
    const f = setup(mine(), () => undefined, team());
    render(<MyReimbursements api={f.api} />);
    const tabs = await screen.findByRole("tablist", { name: "Sections" });
    expect(within(tabs).getByRole("tab", { name: "Team claims" }).getAttribute("aria-selected")).toBe("true");
    const kpis = screen.getByRole("region", { name: "Team claims at a glance" });
    expect(within(kpis).getByText("Waiting for you")).toBeTruthy();
    expect(within(kpis).getByText("1")).toBeTruthy();
    expect(within(kpis).getByText("₹740 in total")).toBeTruthy();
    const table = screen.getByRole("table", { name: "Team claims" });
    expect(within(table).getByText("Arjun Subramanian")).toBeTruthy();
    // Meena's claim is decided already: no decision buttons.
    expect(within(table).queryByRole("button", { name: "Approve RC-2026-010" })).toBeNull();
    await user.click(within(table).getByRole("button", { name: "Approve RC-2026-009" }));
    await waitFor(() => expect(f.calls.find((c) => c.url === "/approvals/requests/r1/steps/s1/decision")?.body).toEqual({ decision: "approve" }));
    expect(await screen.findByText("RC-2026-009 approved")).toBeTruthy();

    await user.click(within(screen.getByRole("table", { name: "Team claims" })).getByRole("button", { name: "Reject RC-2026-009" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject this claim?" });
    await user.click(within(dialog).getByRole("button", { name: "Reject claim" }));
    expect(within(dialog).getByText("Give a reason, in 3 to 300 characters.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText(/^Reason/), "Add the trip log");
    await user.click(within(dialog).getByRole("button", { name: "Reject claim" }));
    await waitFor(() =>
      expect(f.calls.filter((c) => c.url === "/approvals/requests/r1/steps/s1/decision").at(-1)?.body).toEqual({ decision: "reject", comment: "Add the trip log" }),
    );

    await user.click(within(tabs).getByRole("tab", { name: "My claims" }));
    expect(await screen.findByRole("table", { name: "Your claims" })).toBeTruthy();
  });

  // IMP-167 (owner decision 2026-12-16 item 13): a bill upload above the company's threshold, the
  // manager first, tax-free benefit types off.
  describe("under the owner's claim settings", () => {
    const bill = (id: string, name: string) => ({ id, purpose: "claim_bill", originalName: name, contentType: "application/pdf", sizeBytes: 48_211, status: "ready", createdAt: "2026-12-10T05:30:00Z" });
    const uploads: Over = (c) => {
      if (c.url === "/files/uploads") {
        const name = (c.body as { originalName: string; purpose: string }).originalName;
        return [201, { file: { ...bill("f9", name), status: "pending" }, upload: { method: "PUT", url: "http://web.test/s", headers: {}, expiresAt: "2026-12-15T06:15:00Z" } }];
      }
      if (c.url === "/files/f9/complete") return [200, bill("f9", "Hotel invoice.pdf")];
      return undefined;
    };
    const stored = (async () => new Response(null, { status: 200 })) as unknown as typeof fetch;
    async function fill(user: ReturnType<typeof userEvent.setup>, amount: string) {
      await user.click(await screen.findByRole("button", { name: "New claim" }));
      const form = await screen.findByRole("dialog", { name: "New reimbursement claim" });
      await user.click(within(form).getByRole("radio", { name: "Hotel stay" }));
      await user.type(within(form).getByLabelText(/^Expense date/), "2026-12-02");
      await user.type(within(form).getByLabelText(/^Amount/), amount);
      await user.type(within(form).getByLabelText(/^What was it for\?/), "Hotel near the client office");
      return form;
    }

    it("sends a claim of exactly ₹500 without an upload, and every claim goes to the manager first", async () => {
      const user = userEvent.setup();
      const f = setup(mine({ rules: OWNER }));
      render(<MyReimbursements api={f.api} />);
      const form = await fill(user, "500");
      await user.click(within(form).getByRole("radio", { name: "Fuel & vehicle upkeep" }));
      expect(within(form).getByText("Goes to Priya Venkatesh, then payroll")).toBeTruthy();
      await user.click(within(form).getByRole("radio", { name: "Hotel stay" }));
      expect(within(form).getByText(/Required above ₹500/)).toBeTruthy();
      await user.click(within(form).getByRole("button", { name: "Submit claim" }));
      await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/reimbursements")).toBe(true));
      expect(f.calls.find((c) => c.method === "POST" && c.url === "/me/reimbursements")!.body).toEqual({
        typeId: "t-hotel", expenseDate: "2026-12-02", value: "500.00", purpose: "Hotel near the client office", billKept: true,
      });
    });

    it("asks for an uploaded bill above ₹500, then sends it with the claim", async () => {
      const user = userEvent.setup();
      const f = setup(mine({ rules: OWNER }), uploads);
      render(<MyReimbursements api={f.api} putFetch={stored} />);
      const form = await fill(user, "500.01");
      expect(within(form).queryByRole("switch", { name: "I have the bill or receipt" })).toBeNull();
      await user.click(within(form).getByRole("button", { name: "Submit claim" }));
      expect(await within(form).findByText("Upload the bill: a claim above ₹500 needs one.")).toBeTruthy();
      expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/reimbursements")).toBe(false);
      await user.upload(within(form).getByLabelText(/Upload the bill \(required\)/), new File(["%PDF"], "Hotel invoice.pdf", { type: "application/pdf" }));
      expect(await within(form).findByText("Ready to submit")).toBeTruthy();
      expect(f.calls.find((c) => c.url === "/files/uploads")!.body).toMatchObject({ purpose: "claim_bill", originalName: "Hotel invoice.pdf" });
      await user.click(within(form).getByRole("button", { name: "Submit claim" }));
      await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/reimbursements")).toBe(true));
      expect(f.calls.find((c) => c.method === "POST" && c.url === "/me/reimbursements")!.body).toEqual({
        typeId: "t-hotel", expenseDate: "2026-12-02", value: "500.01", purpose: "Hotel near the client office", billKept: true, billFileIds: ["f9"],
      });
    });

    it("puts the API's bill and benefit refusals on their fields", async () => {
      const user = userEvent.setup();
      const f = setup(mine({ rules: OWNER }), (c) =>
        c.method === "POST" && c.url === "/me/reimbursements"
          ? [422, { type: "about:blank", title: "Invalid", status: 422, errors: [{ pointer: "/typeId", code: "benefit_off", detail: "x" }, { pointer: "/billFileIds", code: "bill_required", detail: "x" }] }]
          : undefined,
      );
      render(<MyReimbursements api={f.api} />);
      const form = await fill(user, "400");
      await user.click(within(form).getByRole("button", { name: "Submit claim" }));
      expect(await within(form).findByText("Tax-free benefit claims are off in your company. Choose another type.")).toBeTruthy();
      expect(within(form).getByText("Upload the bill: a claim above ₹500 needs one.")).toBeTruthy();
    });

    it("lists a claim's bills on its record and downloads one", async () => {
      const user = userEvent.setup();
      const open = vi.spyOn(window, "open").mockImplementation(() => null);
      const f = setup(mine({ claims: [claim({ bills: [bill("b1", "Hotel invoice.pdf")] })] }), (c) =>
        c.url === "/files/b1/download-link" ? [200, { url: "http://web.test/api/storage/local?k=b1", expiresAt: "2026-12-15T06:05:00Z" }] : undefined,
      );
      render(<MyReimbursements api={f.api} />);
      await user.click(await screen.findByRole("button", { name: "Open RC-2026-001" }));
      const sheet = await screen.findByRole("dialog", { name: "Hotel stay" });
      expect(within(sheet).getByText("1 bill uploaded")).toBeTruthy();
      await user.click(within(sheet).getByRole("button", { name: "Download Hotel invoice.pdf" }));
      await waitFor(() => expect(open).toHaveBeenCalledWith("http://web.test/api/storage/local?k=b1", "_blank", "noopener"));
      open.mockRestore();
    });

    // Z-26d (owner decision D-18 (5)): a bill is removed until the approver acts; one stays.
    it("removes a wrong bill from a claim waiting for the approver, after asking", async () => {
      const user = userEvent.setup();
      const two = [bill("b1", "Hotel invoice.pdf"), bill("b2", "Wrong receipt.pdf")];
      const f = setup(mine({ claims: [claim({ bills: two })] }), (c) =>
        c.method === "POST" && c.url === "/me/reimbursements/c1/bills/b2/remove" ? [200, claim({ bills: [two[0]] })] : undefined,
      );
      render(<MyReimbursements api={f.api} />);
      await user.click(await screen.findByRole("button", { name: "Open RC-2026-001" }));
      const sheet = await screen.findByRole("dialog", { name: "Hotel stay" });
      await user.click(within(sheet).getByRole("button", { name: "Remove Wrong receipt.pdf" }));
      expect(within(sheet).getByText("Remove Wrong receipt.pdf from this claim? It can't be added back; to add bills, withdraw the claim and claim again.")).toBeTruthy();
      expect(f.calls.some((c) => c.url.endsWith("/remove"))).toBe(false);
      await user.click(within(sheet).getByRole("button", { name: "Remove bill" }));
      await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/reimbursements/c1/bills/b2/remove")).toBe(true));
      expect(await screen.findByText("Bill removed from RC-2026-001")).toBeTruthy();
      await waitFor(() => expect(f.calls.filter((c) => c.url === "/me/reimbursements" && c.method === "GET")).toHaveLength(2));
    });

    it("keeps the last bill, and every bill once the approver has acted", async () => {
      const user = userEvent.setup();
      const f = setup(
        mine({
          claims: [
            claim({ bills: [bill("b1", "Hotel invoice.pdf")] }),
            claim({ id: "c8", number: "RC-2026-008", status: "approved", managerDecidedAt: "2026-11-25T05:30:00Z", bills: [bill("b3", "A.pdf"), bill("b4", "B.pdf")] }),
            claim({ id: "c9", number: "RC-2026-009", status: "approved", approver: null, bills: [bill("b5", "C.pdf"), bill("b6", "D.pdf")] }),
          ],
        }),
        (c) => (c.url.endsWith("/remove") ? [409, { type: "about:blank", title: "Conflict", status: 409, code: "not_removable", detail: "x" }] : undefined),
      );
      render(<MyReimbursements api={f.api} />);
      await user.click(await screen.findByRole("button", { name: "Open RC-2026-001" }));
      let sheet = await screen.findByRole("dialog", { name: "Hotel stay" });
      expect(within(sheet).queryByRole("button", { name: /^Remove / })).toBeNull();
      await user.keyboard("{Escape}");
      await user.click(screen.getByRole("button", { name: "Open RC-2026-008" }));
      sheet = await screen.findByRole("dialog", { name: "Hotel stay" });
      expect(within(sheet).queryByRole("button", { name: /^Remove / })).toBeNull();
      await user.keyboard("{Escape}");
      // Gone straight to payroll and not verified: still removable; the API may refuse since.
      await user.click(screen.getByRole("button", { name: "Open RC-2026-009" }));
      sheet = await screen.findByRole("dialog", { name: "Hotel stay" });
      await user.click(within(sheet).getByRole("button", { name: "Remove D.pdf" }));
      await user.click(within(sheet).getByRole("button", { name: "Remove bill" }));
      expect(await screen.findByText("Someone has acted on this claim since, so its bills stay. Withdraw it and claim again.")).toBeTruthy();
    });
  });

  it("has no accessibility violations", async () => {
    const { container } = render(<MyReimbursements api={setup().api} />);
    await screen.findByRole("table", { name: "Your claims" });
    expect(await axeViolations(container)).toEqual([]);
  });
});
