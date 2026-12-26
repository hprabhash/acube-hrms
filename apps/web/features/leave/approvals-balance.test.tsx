// D-77 (UX-C-022; Approvals, Leave.dc.html L1166-1185): a leave request in the inbox says the
// employee's balance of that leave after it, from the balances the approver may read (the reporting
// manager, or leave.view over the employee): "available" already counts pending requests, this one
// included. Unlimited leave and balances the approver may not read show no figure.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { ApprovalsInbox } from "./approvals";

const CL = { id: "t1", code: "CL", name: "Casual leave", paid: true };
const LOP = { id: "t2", code: "LOP", name: "Unpaid leave", paid: false };
const leave = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  employee: { id: `e-${id}`, employeeCode: "ATS-000001", displayName: name },
  leaveType: CL,
  startDate: "2026-12-21",
  endDate: "2026-12-22",
  startHalf: "full",
  endHalf: "full",
  days: "2",
  reason: "Trip",
  status: "pending",
  approvalRequestId: `a-${id}`,
  decisionComment: null,
  createdAt: "2026-12-10T10:00:00Z",
  version: '"1"',
  shortNotice: false,
  certificateMissing: false,
  documents: [],
  ...over,
});
const approval = (id: string, subject: string, name: string) => ({
  id,
  requestType: "leave.request",
  subjectId: subject,
  requestedBy: { id: `u-${id}`, displayName: name },
  status: "pending",
  submittedAt: "2026-12-10T10:00:00Z",
  decidedAt: null,
  steps: [{ id: `s-${id}`, stepNumber: 1, approver: { id: "me", displayName: "Me" }, status: "pending", decidedAt: null, decidedBy: null, comment: null }],
});
const balance = (type: typeof CL, available: string | null) => ({ leaveType: type, year: 2026, allowance: "12", carriedForward: "0", adjusted: "0", taken: "4", pending: "2", available });

describe("balance after a leave request", () => {
  it("says each request's balance after, once per employee, and nothing it may not read or that is unlimited", async () => {
    const leaves: Record<string, ReturnType<typeof leave>> = {
      r1: leave("r1", "Asha A"),
      r2: leave("r2", "Asha A", { employee: { id: "e-r1", employeeCode: "ATS-000001", displayName: "Asha A" }, startDate: "2026-12-28", endDate: "2026-12-28", days: "1" }),
      r3: leave("r3", "Bala B"),
      r4: leave("r4", "Chitra C", { leaveType: LOP }),
    };
    const { api, calls } = routedApi((c) => {
      if (c.url === "/approvals/inbox")
        return [200, { data: [approval("a1", "r1", "Asha A"), approval("a2", "r2", "Asha A"), approval("a3", "r3", "Bala B"), approval("a4", "r4", "Chitra C")], page: { limit: 50, nextCursor: null } }];
      if (c.url.startsWith("/leave/requests/")) return [200, leaves[c.url.split("/").pop()!]];
      if (c.url === "/employees/e-r1/leave/balances") return [200, { year: 2026, data: [balance(CL, "5.5")] }];
      if (c.url === "/employees/e-r3/leave/balances") return [404, { type: "/problems/not-found", title: "Not found", status: 404 }];
      if (c.url === "/employees/e-r4/leave/balances") return [200, { year: 2026, data: [balance(CL, "3"), balance(LOP, null)] }];
      return [500];
    });
    render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    const list = await screen.findByRole("region", { name: /requests$/ });
    const asha = await within(list).findAllByText(/Balance after: 5\.5 days/);
    expect(asha).toHaveLength(2);
    expect(within(list).getAllByText(/Balance after/)).toHaveLength(2);
    expect(calls.filter((c) => c.url === "/employees/e-r1/leave/balances")).toHaveLength(1);
    expect(calls.find((c) => c.url === "/employees/e-r1/leave/balances")?.url).toBeTruthy();
    expect(within(list).getAllByText(/Trip/).length).toBeGreaterThanOrEqual(4);
  });

  // Review of D-77: a request no longer pending (rejected or withdrawn) was never counted in the
  // balance, so no "balance after" is said for it, and its balances are not read.
  it("says nothing for a request that is no longer pending", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, { data: [approval("a1", "r1", "Asha A")], page: { limit: 50, nextCursor: null } }];
      if (c.url.startsWith("/leave/requests/")) return [200, leave("r1", "Asha A", { status: "rejected" })];
      if (c.url === "/employees/e-r1/leave/balances") return [200, { year: 2026, data: [balance(CL, "5.5")] }];
      return [500];
    });
    render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    const list = await screen.findByRole("region", { name: /requests$/ });
    await within(list).findAllByText(/Trip/);
    expect(within(list).queryByText(/Balance after/)).toBeNull();
    expect(calls.some((c) => c.url === "/employees/e-r1/leave/balances")).toBe(false);
  });
});
