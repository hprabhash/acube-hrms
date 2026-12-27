// UX-D-014 / UX-D-020 (Payslips.dc.html L1572-1604; owner decision D-81 (3)): My payroll's Advance tab.
// A salary advance up to one month's last net pay, recovered over 1 to 3 months interest-free, one
// open at a time, approved by payroll: what the person may take, a request (the Loans page's form,
// set to an advance), and their advances. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyAdvanceTab } from "./loans";

const rule = {
  effectiveFrom: "2026-04-01", source: "Owner decisions 2026-12-16 (item 12) and D-81 (3) 2026-12-27; provisional default (BR-LOAN-001)",
  advanceMonths: { min: 1, max: 3 }, loanMonths: { min: 2, max: 24 }, loanLimit: "300000.00", loanMinServiceYears: 1, interestFreeUpTo: "20000.00",
  annualRateBp: 600, shareGuidelinePct: 40, perquisiteThreshold: "20000.00", version: 2, advanceNetPercent: 100,
};
const loan = (over: Record<string, unknown> = {}) => ({
  id: "l1", number: "LN-2026-001", kind: "advance", status: "closed", principal: "30000.00", instalment: "10000.00", interest: "0.00",
  totalRepayable: "30000.00", recovered: "30000.00", outstanding: "0.00", months: 3, annualRateBp: 0, recoveries: 3, startPeriod: "2026-08",
  endPeriod: "2026-10", settleReason: null, decisionReason: null, purpose: "Medical expense", requestedAt: "2026-07-01T05:30:00Z",
  decidedAt: "2026-07-02T05:30:00Z", schedule: [], perquisiteTerms: null, ...over,
});
const mine = (over: Record<string, unknown> = {}) => ({
  rule, netPay: "86800.00", serviceMonths: 23,
  advance: { limit: "86800.00", available: true, reason: null, offered: true },
  loan: { limit: "300000.00", available: false, reason: "off", offered: false },
  loans: [loan(), loan({ id: "l2", number: "LN-2026-004", kind: "loan", status: "active", principal: "100000.00" })],
  ...over,
});
const api = (m: unknown) => routedApi((c) => (c.url === "/me/loans" ? [200, m] : c.url === "/me/loans/quote" ? [200, { kind: "advance", principal: "30000.00", months: 3, annualRateBp: 0, instalment: "10000.00", interest: "0.00", totalRepayable: "30000.00", schedule: [] }] : [404]));

describe("My payroll's Advance tab (UX-D-014, D-81 (3))", () => {
  it("shows what the person may take and their advances only", async () => {
    const { container } = render(<MyAdvanceTab api={api(mine()).api} />);
    const ask = await screen.findByRole("region", { name: "Salary advance" });
    expect(within(ask).getByText("₹86,800")).toBeTruthy();
    expect(within(ask).getByText("Up to one month's last net pay, interest-free, recovered from your salary over 1 to 3 months. Payroll approves it; it is paid outside the payroll run.")).toBeTruthy();
    expect(within(ask).getByRole("button", { name: "Request an advance" })).toBeTruthy();
    const history = screen.getByRole("region", { name: "Your advances" });
    expect(within(history).getByText("LN-2026-001")).toBeTruthy();
    expect(within(history).queryByText("LN-2026-004")).toBeNull();
    expect(screen.getByRole("link", { name: "All loans and gratuity" }).getAttribute("href")).toBe("/loans");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("opens the request set to an advance, with 1 to 3 months", async () => {
    const user = userEvent.setup();
    render(<MyAdvanceTab api={api(mine()).api} />);
    await user.click(await screen.findByRole("button", { name: "Request an advance" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByRole("radio").map((r) => r.textContent ?? r.getAttribute("aria-label"))).toEqual(expect.arrayContaining([expect.stringMatching(/1/)]));
  });

  it("says why an advance cannot be asked for: one open, no paid payslip, not offered", async () => {
    const { unmount } = render(<MyAdvanceTab api={api(mine({ advance: { limit: "86800.00", available: false, reason: "open", offered: true } })).api} />);
    expect(await screen.findByText("You have an advance open. You can ask for another once it is recovered or closed.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Request an advance" }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    const second = render(<MyAdvanceTab api={api(mine({ netPay: null, advance: { limit: "0.00", available: false, reason: "no_pay", offered: true } })).api} />);
    expect(await screen.findByText("You can ask for an advance after your first paid payslip.")).toBeTruthy();
    second.unmount();
    render(<MyAdvanceTab api={api(mine({ advance: { limit: "0.00", available: false, reason: "off", offered: false } })).api} />);
    expect(await screen.findByText("Your company does not offer salary advances.")).toBeTruthy();
  });
});
