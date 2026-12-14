// The employee's loans and advances (LOAN-001, LOAN-002; IMP-109; Loans.dc.html): key figures,
// what they can borrow, the calculator from the API's quote, history with cancel, and the request.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyLoans } from "./loans";

const rule = {
  effectiveFrom: "2026-04-01",
  source: "Provisional default (BR-LOAN-001 open)",
  advanceMonths: { min: 2, max: 6 },
  loanMonths: { min: 2, max: 24 },
  loanLimit: "300000.00",
  loanMinServiceYears: 1,
  interestFreeUpTo: "20000.00",
  annualRateBp: 600,
  shareGuidelinePct: 40,
  perquisiteThreshold: "20000.00",
};
const loan = (over: Record<string, unknown> = {}) => ({
  id: "l1",
  number: "LN-2026-001",
  kind: "advance",
  status: "active",
  principal: "30000.00",
  instalment: "10000.00",
  interest: "0.00",
  totalRepayable: "30000.00",
  recovered: "10000.00",
  outstanding: "20000.00",
  months: 3,
  annualRateBp: 0,
  recoveries: 1,
  startPeriod: "2026-12",
  endPeriod: "2027-02",
  settleReason: null,
  decisionReason: null,
  purpose: "Medical expense",
  requestedAt: "2026-12-01T05:30:00Z",
  decidedAt: "2026-12-02T05:30:00Z",
  ...over,
});
const mine = (over: Record<string, unknown> = {}) => ({
  rule,
  netPay: "86800.00",
  serviceMonths: 23,
  advance: { limit: "86800.00", available: true, reason: null },
  loan: { limit: "300000.00", available: true, reason: null },
  loans: [],
  ...over,
});
const quote = (q: URLSearchParams) => {
  const loanKind = q.get("kind") === "loan";
  const months = Number(q.get("months"));
  return {
    kind: q.get("kind"),
    principal: q.get("principal"),
    months,
    annualRateBp: loanKind ? 600 : 0,
    instalment: loanKind ? (months === 24 ? "4432.00" : "8607.00") : "10000.00",
    interest: loanKind ? "3280.00" : "0.00",
    totalRepayable: loanKind ? "103280.00" : "30000.00",
    sharePct: loanKind ? 10 : 12,
    startPeriod: "2026-12",
    endPeriod: loanKind ? "2027-11" : "2027-02",
  };
};

function setup(
  body: Record<string, unknown> = mine(),
  over: (c: Call) => [number, unknown?] | undefined = () => undefined,
) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/me/loans" && c.method === "GET") return [200, body];
    if (c.url === "/me/loans/quote") return [200, quote(new URLSearchParams(c.search))];
    if (c.url === "/me/loans" && c.method === "POST") return [201, loan({ id: "l9", status: "pending", recovered: "0.00", outstanding: "0.00", recoveries: 0 })];
    if (c.url.endsWith("/cancel")) return [200, loan({ status: "cancelled" })];
    return [404];
  });
}

describe("MyLoans", () => {
  it("shows what can be borrowed, from the API", async () => {
    const f = setup();
    render(<MyLoans api={f.api} />);
    const kpis = await screen.findByRole("region", { name: "Loans at a glance" });
    expect(within(kpis).getAllByText("₹86,800").length).toBeGreaterThan(0);
    expect(within(kpis).getByText("₹3,00,000")).toBeTruthy();
    expect(within(kpis).getByText("No loans being recovered")).toBeTruthy();
    const borrow = screen.getByRole("region", { name: "What you can borrow" });
    expect(within(borrow).getAllByText("Eligible")).toHaveLength(2);
    expect(within(borrow).getByText(/6% a year/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Request advance or loan" })).toHaveProperty("disabled", false);
  });

  it("says why a product cannot be requested", async () => {
    const f = setup(
      mine({
        netPay: null,
        serviceMonths: 4,
        advance: { limit: "0.00", available: false, reason: "no_pay" },
        loan: { limit: "300000.00", available: false, reason: "service" },
      }),
    );
    render(<MyLoans api={f.api} />);
    const borrow = await screen.findByRole("region", { name: "What you can borrow" });
    expect(within(borrow).getByText("Needs a paid payslip")).toBeTruthy();
    expect(within(borrow).getByText("Needs 1 year of service")).toBeTruthy();
    expect(within(borrow).getByRole("button", { name: "Request advance" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Request advance or loan" })).toHaveProperty("disabled", true);
  });

  it("plans a loan with the API's quote", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(<MyLoans api={f.api} />);
    const plan = await screen.findByRole("region", { name: "Plan a loan" });
    await waitFor(() => expect(within(plan).getByText("₹10,000")).toBeTruthy());
    const first = f.calls.find((c) => c.url === "/me/loans/quote")!;
    expect(Object.fromEntries(new URLSearchParams(first.search))).toEqual({ kind: "advance", principal: "30000.00", months: "3" });
    expect(within(plan).getByText("12% of your monthly net pay")).toBeTruthy();
    expect(within(plan).getByText("₹76,800")).toBeTruthy(); // take-home
    expect(within(plan).getByText("Dec 2026 – Feb 2027")).toBeTruthy();
    expect(within(plan).getByText("None")).toBeTruthy();

    await user.click(within(plan).getByRole("radio", { name: "Personal loan" }));
    await waitFor(() => expect(within(plan).getByText("₹8,607")).toBeTruthy());
    const last = f.calls.filter((c) => c.url === "/me/loans/quote").at(-1)!;
    expect(Object.fromEntries(new URLSearchParams(last.search))).toEqual({ kind: "loan", principal: "100000.00", months: "12" });
    expect(within(plan).getByText("₹3,280")).toBeTruthy();
    expect(within(plan).getByText("₹1,03,280")).toBeTruthy();
    await user.click(within(plan).getByRole("radio", { name: "24 months" }));
    await waitFor(() =>
      expect(new URLSearchParams(f.calls.filter((c) => c.url === "/me/loans/quote").at(-1)!.search).get("months")).toBe("24"),
    );
    await waitFor(() => expect(within(plan).getByText("₹4,432")).toBeTruthy()); // the display follows the new quote
  });

  it("says when a plan cannot be quoted, and tries again", async () => {
    const user = userEvent.setup();
    let refuse = true;
    const f = setup(mine(), (c) =>
      c.url === "/me/loans/quote" && refuse
        ? [422, { type: "about:blank", title: "Invalid", status: 422, errors: [{ pointer: "/principal", code: "limit", detail: "Too much." }] }]
        : undefined,
    );
    render(<MyLoans api={f.api} />);
    const plan = await screen.findByRole("region", { name: "Plan a loan" });
    expect(await within(plan).findByText(/Check the amount/)).toBeTruthy();
    refuse = false;
    await user.click(within(plan).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(plan).getByText("₹10,000")).toBeTruthy());
  });

  it("lists loans, and cancels a pending request", async () => {
    const user = userEvent.setup();
    const f = setup(
      mine({
        advance: { limit: "86800.00", available: false, reason: "open" },
        loans: [
          loan(),
          loan({ id: "l2", number: "LN-2026-002", kind: "loan", status: "pending", principal: "50000.00", instalment: "4304.00", recovered: "0.00", outstanding: "0.00", recoveries: 0, months: 12, startPeriod: null, endPeriod: null }),
        ],
      }),
    );
    render(<MyLoans api={f.api} />);
    const history = await screen.findByRole("table", { name: "Loan history" });
    const [, active, pending] = within(history).getAllByRole("row") as [HTMLElement, HTMLElement, HTMLElement];
    expect(within(active).getByText("LN-2026-001")).toBeTruthy();
    expect(within(active).getByText("1/3")).toBeTruthy();
    expect(within(active).getByText("Active")).toBeTruthy();
    expect(within(pending).getByText("Pending")).toBeTruthy();
    expect(screen.getByText("One already open")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Loans at a glance" })).getByText("₹20,000")).toBeTruthy();

    await user.click(within(pending).getByRole("button", { name: "Cancel request LN-2026-002" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/loans/l2/cancel")).toBe(true));
    await waitFor(() => expect(f.calls.filter((c) => c.url === "/me/loans" && c.method === "GET")).toHaveLength(2));
  });

  it("says when there is no history", async () => {
    const f = setup();
    render(<MyLoans api={f.api} />);
    expect(await screen.findByText("No advances or loans yet")).toBeTruthy();
  });

  it("requests an advance, checking it first", async () => {
    const user = userEvent.setup();
    const f = setup();
    render(<MyLoans api={f.api} />);
    await user.click(await screen.findByRole("button", { name: "Request advance or loan" }));
    const dialog = await screen.findByRole("dialog", { name: "Request an advance or loan" });
    expect(within(dialog).getByRole("radio", { name: "Salary advance" }).getAttribute("aria-checked")).toBe("true");
    expect(within(dialog).getByRole("radio", { name: "3 months" }).getAttribute("aria-checked")).toBe("true");
    await user.click(within(dialog).getByRole("button", { name: "Submit request" }));
    expect(within(dialog).getByText("Amount is required.")).toBeTruthy();
    expect(within(dialog).getByText("Purpose is required.")).toBeTruthy();
    expect(f.calls.some((c) => c.method === "POST")).toBe(false);

    await user.type(within(dialog).getByLabelText(/^Amount/), "90000");
    await user.type(within(dialog).getByLabelText(/^Purpose/), "Medical expense");
    await user.click(within(dialog).getByRole("button", { name: "Submit request" }));
    expect(within(dialog).getByText("Advances are limited to one month's net pay (₹86,800).")).toBeTruthy();

    await user.clear(within(dialog).getByLabelText(/^Amount/));
    await user.type(within(dialog).getByLabelText(/^Amount/), "30000");
    await waitFor(() => expect(within(dialog).getByText(/About ₹10,000 a month for 3 months/)).toBeTruthy());
    await user.click(within(dialog).getByRole("button", { name: "Submit request" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/loans")).toBe(true));
    const post = f.calls.find((c) => c.method === "POST")!;
    expect(post.body).toEqual({ kind: "advance", principal: "30000.00", months: 3, purpose: "Medical expense" });
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
    expect(await screen.findByText("Request submitted")).toBeTruthy();
  });

  it("notes the perquisite for a loan above the threshold, and shows refusals", async () => {
    const user = userEvent.setup();
    const f = setup(mine(), (c) =>
      c.method === "POST" && c.url === "/me/loans"
        ? [409, { type: "about:blank", title: "Conflict", status: 409, code: "loan_open", detail: "You already have one open. Close it before asking for another." }]
        : undefined,
    );
    render(<MyLoans api={f.api} />);
    const borrow = await screen.findByRole("region", { name: "What you can borrow" });
    await user.click(within(borrow).getByRole("button", { name: "Request loan" }));
    const dialog = await screen.findByRole("dialog", { name: "Request an advance or loan" });
    expect(within(dialog).getByRole("radio", { name: "Personal loan" }).getAttribute("aria-checked")).toBe("true");
    expect(within(dialog).getByRole("radio", { name: "12 months" }).getAttribute("aria-checked")).toBe("true");
    await user.type(within(dialog).getByLabelText(/^Amount/), "100000");
    await user.type(within(dialog).getByLabelText(/^Purpose/), "Home repairs");
    await waitFor(() => expect(within(dialog).getByText(/taxable perquisite/)).toBeTruthy());
    await user.click(within(dialog).getByRole("button", { name: "Submit request" }));
    expect(await within(dialog).findByText("You already have one open. Close it before asking for another.")).toBeTruthy();
  });

  it("explains a missing employee record", async () => {
    const f = setup(mine(), (c) =>
      c.url === "/me/loans" && c.method === "GET"
        ? [409, { type: "about:blank", title: "Conflict", status: 409, code: "no_employee_record", detail: "Your account is not linked to an employee record." }]
        : undefined,
    );
    render(<MyLoans api={f.api} />);
    expect(await screen.findByText(/need an employee record/)).toBeTruthy();
  });

  it("has no accessibility violations", async () => {
    const f = setup(mine({ loans: [loan()] }));
    const { container } = render(<MyLoans api={f.api} />);
    await screen.findByRole("table", { name: "Loan history" });
    await waitFor(() => expect(screen.getAllByText("₹10,000").length).toBeGreaterThan(1));
    expect(await axeViolations(container)).toEqual([]);
  });
});
