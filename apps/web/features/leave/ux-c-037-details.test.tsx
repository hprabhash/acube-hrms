// UX audit 03, row UX-C-037 (Leave.dc.html L2274-2287): a leave request's Details sheet with its
// Overview (the approval steps from GET /approvals/requests/{id}, the request's facts) and Activity
// tabs, Cancel request while it may be cancelled, and Apply again otherwise.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyLeave } from "./my-leave";

const CL = { id: "t1", code: "CL", name: "Casual leave", paid: true };
const SL = { id: "t3", code: "SL", name: "Sick leave", paid: true };
const type = (t: typeof CL) => ({ ...t, annualDays: "12", status: "active", version: '"1"', kind: "regular", accrual: "yearly_upfront", accrualPerMonth: null, carryForwardCap: null, lapseAtYearEnd: true, encashOnExit: false });
const req = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
  leaveType: CL,
  startDate: "2026-12-21",
  endDate: "2026-12-22",
  startHalf: "full",
  endHalf: "full",
  days: "2",
  reason: "Family function",
  status: "pending",
  secondStep: false,
  shortNotice: false,
  certificateMissing: false,
  documents: [],
  approvalRequestId: `ap-${id}`,
  decisionComment: null,
  createdAt: "2026-12-10T10:00:00Z",
  version: '"1"',
  ...over,
});
const karthik = { id: "u2", displayName: "Karthik Raman" };
const hr = { id: "u3", displayName: "Meena HR" };
const step = (n: number, over: Record<string, unknown> = {}) => ({ id: `s${n}`, stepNumber: n, approver: n === 1 ? karthik : hr, status: "pending", comment: null, decidedAt: null, decidedBy: null, ...over });
const approval = (id: string, status: string, steps: unknown[]) => ({ id, requestType: "leave.request", subjectId: id, status, requestedBy: { id: "u1", displayName: "Asha A" }, submittedAt: "2026-12-10T10:00:00Z", decidedAt: null, steps });
const page = (data: unknown[]) => ({ data, page: { limit: 25, nextCursor: null } });

const LIST = [
  req("r1"),
  req("r2", { leaveType: SL, status: "approved", startDate: "2026-11-12", endDate: "2026-11-13", reason: "Fever" }),
  req("r3", { leaveType: SL, status: "rejected", decisionComment: "Release week", startDate: "2026-12-28", endDate: "2026-12-28", days: "1" }),
];
const APPROVALS: Record<string, unknown> = {
  "ap-r1": approval("ap-r1", "pending", [step(1, { status: "approved", decidedAt: "2026-12-10T12:30:00Z", decidedBy: karthik, comment: "Fine by me" }), step(2)]),
  "ap-r2": approval("ap-r2", "approved", [step(1, { status: "approved", decidedAt: "2026-11-10T08:00:00Z", decidedBy: karthik })]),
  "ap-r3": approval("ap-r3", "rejected", [step(1, { status: "rejected", decidedAt: "2026-12-11T08:00:00Z", decidedBy: karthik, comment: "Release week" })]),
};

function fake(over: (c: Call) => [number, unknown?] | null = () => null) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/me/work-from-home" && c.method === "GET") return [200, { data: [], monthlyCap: null }];
    if (c.url === "/me/leave/balances") return [200, { year: 2026, data: [] }];
    if (c.url === "/me/leave/requests" && c.method === "GET") return [200, page(LIST)];
    if (c.url === "/leave-types") return [200, { data: [type(CL), type(SL)] }];
    const ap = /^\/approvals\/requests\/(.+)$/.exec(c.url);
    if (ap && c.method === "GET") return APPROVALS[ap[1]!] ? [200, APPROVALS[ap[1]!]] : [404, {}];
    return [500];
  });
}

describe("MyLeave request details (UX-C-037)", () => {
  it("opens Details as a side sheet with the approval steps and the request's facts", async () => {
    const user = userEvent.setup();
    const { api, calls } = fake();
    const { container } = render(<MyLeave api={api} today="2026-12-11" timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: "My requests" });
    await user.click(within(table).getByRole("button", { name: "Details for casual leave Mon 21 – Tue 22 Dec, pending" }));
    const sheet = await screen.findByRole("dialog", { name: "Casual leave" });
    expect(sheet.textContent).toContain("Mon 21 – Tue 22 Dec");
    expect(sheet.textContent).toContain("2 days");
    const tabs = within(sheet).getByRole("tablist", { name: "Request" });
    expect(within(tabs).getByRole("tab", { name: "Overview" }).getAttribute("aria-selected")).toBe("true");
    const steps = within(sheet).getByRole("list", { name: "Approval steps" });
    await waitFor(() => expect(within(steps).getAllByRole("listitem")).toHaveLength(3));
    const items = within(steps).getAllByRole("listitem").map((li) => li.textContent);
    expect(items[0]).toContain("Submitted, done");
    expect(items[0]).toContain("By you");
    expect(items[0]).toContain("10 Dec 2026");
    expect(items[1]).toContain("Approval, step 1, done");
    expect(items[1]).toContain("Approved by Karthik Raman");
    expect(items[2]).toContain("Approval, step 2, in progress");
    expect(items[2]).toContain("Waiting for Meena HR");
    expect(calls.some((c) => c.url === "/approvals/requests/ap-r1")).toBe(true);
    const facts = within(sheet).getByRole("region", { name: "Request" });
    expect(facts.textContent).toContain("Casual leave");
    expect(facts.textContent).toContain("Family function");
    expect(await axeViolations(container.ownerDocument.body)).toEqual([]);
    await user.click(within(tabs).getByRole("tab", { name: /^Activity/ }));
    const history = within(sheet).getByRole("list", { name: "History" });
    expect(history.textContent).toContain("Submitted by you");
    expect(history.textContent).toContain("Approved by Karthik Raman");
    expect(history.textContent).toContain("Fine by me");
    expect(history.textContent).toContain("10 Dec 2026, 18:00");
  });

  it("cancels a pending request from the sheet", async () => {
    const user = userEvent.setup();
    const { api, calls } = fake((c) => (c.url === "/me/leave/requests/r1/cancel" ? [200, req("r1", { status: "cancelled" })] : null));
    render(<MyLeave api={api} today="2026-12-11" />);
    await user.click(await screen.findByRole("button", { name: "Details for casual leave Mon 21 – Tue 22 Dec, pending" }));
    const sheet = await screen.findByRole("dialog", { name: "Casual leave" });
    expect(within(sheet).queryByRole("button", { name: "Apply again" })).toBeNull();
    await user.click(within(sheet).getByRole("button", { name: "Cancel request" }));
    expect((await screen.findByRole("status", { name: "Leave cancelled" })).textContent).toContain("is cancelled");
    expect(calls.some((c) => c.method === "POST" && c.url === "/me/leave/requests/r1/cancel")).toBe(true);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Casual leave" })).toBeNull());
  });

  it("says why a request was rejected, and Apply again opens Apply leave with the same type", async () => {
    const user = userEvent.setup();
    const { api } = fake();
    render(<MyLeave api={api} today="2026-12-11" />);
    await user.click(await screen.findByRole("button", { name: "Details for sick leave Mon 28 Dec, rejected" }));
    const sheet = await screen.findByRole("dialog", { name: "Sick leave" });
    const note = within(sheet).getByRole("note");
    expect(note.textContent).toContain("Rejected");
    expect(note.textContent).toContain("Reason: Release week");
    const steps = within(sheet).getByRole("list", { name: "Approval steps" });
    await waitFor(() => expect(steps.textContent).toContain("Rejected by Karthik Raman"));
    expect(within(sheet).queryByRole("button", { name: "Cancel request" })).toBeNull();
    await user.click(within(sheet).getByRole("button", { name: "Apply again" }));
    const apply = await screen.findByRole("dialog", { name: "Apply leave" });
    expect(screen.queryByRole("dialog", { name: "Sick leave" })).toBeNull();
    // The second type in the list: the drawer starts with the request's type, not the first one.
    await waitFor(() => expect((within(apply).getByLabelText(/^Leave type/) as HTMLSelectElement).value).toBe("t3"));
  });

  it("keeps the request's own state when the approval's steps can't be read", async () => {
    const user = userEvent.setup();
    const { api } = fake((c) => (c.url.startsWith("/approvals/requests/") ? [404, {}] : null));
    render(<MyLeave api={api} today="2026-12-11" />);
    await user.click(await screen.findByRole("button", { name: "Details for sick leave Thu 12 – Fri 13 Nov, approved" }));
    const sheet = await screen.findByRole("dialog", { name: "Sick leave" });
    const steps = within(sheet).getByRole("list", { name: "Approval steps" });
    await waitFor(() => expect(steps.textContent).toContain("Approval, done"));
    expect(within(steps).getAllByRole("listitem")).toHaveLength(2);
    expect(steps.textContent).toContain("Approved");
  });
});
