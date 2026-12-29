// UX-D-021 (Payslips.dc.html L1345 and L1388-1401; owner decision D-78 (4)): voluntary PF. The
// employee asks for a percentage of basic plus DA on the Salary tab; payroll approves it on Loans &
// advances; the Declaration tab shows the PF contribution payroll recorded. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PayrollVpfSection, PfContributionCard, VpfCard } from "./vpf";

const election = (over: Record<string, unknown> = {}) => ({
  id: "v1", percent: 10, status: "pending", requestedAt: "2026-12-02T05:30:00Z", decidedAt: null, decisionReason: null, startPeriod: null, ...over,
});
const mine = (over: Record<string, unknown> = {}) => ({
  percent: 0, since: null, taxYear: 2026, changedThisYear: false, pending: null, wagesMonthly: "50000.00", pfMember: true, pfOption: "none", history: [], ...over,
});

describe("Voluntary PF card (UX-D-021)", () => {
  it("asks for a percentage, showing what it adds a month", async () => {
    const user = userEvent.setup();
    const calls: Call[] = [];
    const { api } = routedApi((c) => {
      calls.push(c);
      if (c.url === "/me/vpf" && c.method === "GET") return [200, calls.some((x) => x.method === "POST") ? mine({ pending: election(), history: [election()] }) : mine()];
      if (c.url === "/me/vpf" && c.method === "POST") return [201, election()];
      return [404];
    });
    const { container } = render(<VpfCard api={api} />);
    const card = await screen.findByRole("region", { name: "Voluntary PF (VPF)" });
    expect(within(card).getByText("Off")).toBeTruthy();
    expect(within(card).getByText(/It earns the same EPF interest and counts under the old regime's investment deductions/)).toBeTruthy();
    const select = within(card).getByLabelText("Extra contribution");
    expect(within(card).getByRole("button", { name: "Ask payroll" }).hasAttribute("disabled")).toBe(true);
    await user.selectOptions(select, "10");
    expect(within(card).getByText("₹5,000 more a month")).toBeTruthy();
    await user.click(within(card).getByRole("button", { name: "Ask payroll" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST")?.body).toEqual({ percent: 10 }));
    expect(await within(card).findByText("10% of basic is waiting for payroll's approval.")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Cancel request" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows the percentage in force and says when the year's change is used", async () => {
    const { api } = routedApi((c) => (c.url === "/me/vpf" ? [200, mine({ percent: 10, since: "2026-12", changedThisYear: true,
      history: [election({ status: "approved", decidedAt: "2026-12-03T05:30:00Z", startPeriod: "2026-12" })] })] : [404]));
    render(<VpfCard api={api} />);
    const card = await screen.findByRole("region", { name: "Voluntary PF (VPF)" });
    expect(within(card).getByText("10% extra")).toBeTruthy();
    expect(within(card).getByText("You changed it this tax year. You can change it again from April 2027.")).toBeTruthy();
    expect((within(card).getByLabelText("Extra contribution") as HTMLSelectElement).disabled).toBe(true);
  });

  it("waits for PF to be deducted first", async () => {
    const { api } = routedApi((c) => (c.url === "/me/vpf" ? [200, mine({ pfMember: false })] : [404]));
    render(<VpfCard api={api} />);
    expect(await screen.findByText("Voluntary PF goes with your PF. You can ask for it once PF is deducted from your salary.")).toBeTruthy();
  });
});

describe("PF contribution card (UX-D-021)", () => {
  it("shows the option payroll recorded, read-only", async () => {
    const { api } = routedApi((c) => (c.url === "/me/vpf" ? [200, mine({ pfOption: "employee" })] : [404]));
    const { container } = render(<PfContributionCard api={api} />);
    const card = await screen.findByRole("region", { name: "PF contribution" });
    const chosen = within(card).getByRole("listitem", { current: true });
    expect(chosen.textContent).toContain("12% of your full basic");
    expect(within(card).getByText("Payroll records this option. To change it, ask payroll.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("Payroll's voluntary PF requests (UX-D-021)", () => {
  const row = (over: Record<string, unknown> = {}) => ({ employee: { id: "e1", code: "ATS-000001", name: "Asha A" }, election: election(), current: 0, ...over });

  it("approves a request; one's own is not decided here", async () => {
    const user = userEvent.setup();
    const calls: Call[] = [];
    const { api } = routedApi((c) => {
      calls.push(c);
      if (c.url === "/payroll/vpf") return [200, { data: [row(), row({ employee: { id: "me", code: "ATS-000077", name: "Pavithra P" }, election: election({ id: "v2", percent: 5 }) })] }];
      if (c.url === "/payroll/vpf/v1/approve") return [200, row({ election: election({ status: "approved", startPeriod: "2026-12" }), current: 10 })];
      return [404];
    });
    const { container } = render(<PayrollVpfSection api={api} canManage selfId="me" />);
    const section = await screen.findByRole("region", { name: "Voluntary PF requests" });
    expect(within(section).getByText("Your request")).toBeTruthy();
    expect(within(section).getByText("0% → 10% of basic")).toBeTruthy();
    await user.click(within(section).getByRole("button", { name: "Approve voluntary PF for Asha A" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/payroll/vpf/v1/approve" && c.method === "POST")).toBe(true));
    expect(await screen.findByText("Voluntary PF approved")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("rejects with a reason", async () => {
    const user = userEvent.setup();
    const calls: Call[] = [];
    const { api } = routedApi((c) => {
      calls.push(c);
      if (c.url === "/payroll/vpf") return [200, { data: [row()] }];
      if (c.url === "/payroll/vpf/v1/reject") return [200, row({ election: election({ status: "rejected", decisionReason: "Speak to payroll first" }) })];
      return [404];
    });
    render(<PayrollVpfSection api={api} canManage selfId={null} />);
    await user.click(await screen.findByRole("button", { name: "Reject voluntary PF for Asha A" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Reason"), "Speak to payroll first");
    await user.click(within(dialog).getByRole("button", { name: "Reject request" }));
    await waitFor(() => expect(calls.find((c) => c.url === "/payroll/vpf/v1/reject")?.body).toEqual({ reason: "Speak to payroll first" }));
  });

  it("shows nothing when nobody has asked", async () => {
    const calls: Call[] = [];
    const { api } = routedApi((c) => (calls.push(c), c.url === "/payroll/vpf" ? [200, { data: [] }] : [404]));
    const { container } = render(<PayrollVpfSection api={api} canManage selfId={null} />);
    await waitFor(() => expect(calls).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("region", { name: "Voluntary PF requests" })).toBeNull();
    expect(container.textContent).toBe("");
  });
});

describe("PF contribution card when it can't be read", () => {
  it("steps aside, leaving the declaration's own messages", async () => {
    const calls: Call[] = [];
    const { api } = routedApi((c) => (calls.push(c), [500]));
    const { container } = render(<PfContributionCard api={api} />);
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() => expect(container.textContent).toBe(""));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
