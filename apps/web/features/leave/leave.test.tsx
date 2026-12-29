// Leave (07-01, 06-03; LVE) and approvals (05-01; APR): date formatting, balances, applying
// with a live day count and the API's refusals, cancelling, approving and rejecting with a
// reason, the policy's types and weekly offs, and an employee's adjustments.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalsInbox } from "./approvals";
import { EmployeeLeave } from "./employee-leave";
import { dateRange, daysLabel } from "./leave-client";
import { LeavePolicy } from "./leave-policy";
import { MyLeave } from "./my-leave";

const CL = { id: "t1", code: "CL", name: "Casual leave", paid: true };
const LOP = { id: "t2", code: "LOP", name: "Loss of pay", paid: false };
const type = (t: typeof CL, annualDays: string | null, over: Record<string, unknown> = {}) => ({
  ...t,
  annualDays,
  status: "active",
  version: '"1"',
  kind: t.paid ? "regular" : "unpaid",
  accrual: annualDays == null ? "none" : "yearly_upfront",
  accrualPerMonth: null,
  carryForwardCap: null,
  lapseAtYearEnd: true,
  encashOnExit: false,
  ...over,
});
const balance = (t: typeof CL, allowance: string | null, taken: string, pending: string, available: string | null) => ({
  leaveType: t,
  year: 2026,
  allowance,
  carriedForward: "0",
  adjusted: "0",
  taken,
  pending,
  available,
});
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
  approvalRequestId: "ap1",
  decisionComment: null,
  createdAt: "2026-12-10T10:00:00Z",
  version: '"1"',
  ...over,
});
const page = (data: unknown[]) => ({ data, page: { limit: 25, nextCursor: null } });

describe("formatting", () => {
  it("writes date ranges and day counts as people say them", () => {
    expect(dateRange({ startDate: "2026-12-04", endDate: "2026-12-04", startHalf: "full", endHalf: "full" })).toBe("Fri 4 Dec");
    expect(dateRange({ startDate: "2026-10-22", endDate: "2026-10-23", startHalf: "full", endHalf: "full" })).toBe("Thu 22 – Fri 23 Oct");
    expect(dateRange({ startDate: "2026-12-28", endDate: "2027-01-01", startHalf: "second_half", endHalf: "full" })).toBe(
      "Mon 28 Dec (afternoon) – Fri 1 Jan",
    );
    expect(dateRange({ startDate: "2026-12-04", endDate: "2026-12-04", startHalf: "full", endHalf: "first_half" })).toBe("Fri 4 Dec (morning)");
    expect(daysLabel("1")).toBe("1 day");
    expect(daysLabel("0.5")).toBe("0.5 day");
    expect(daysLabel("2.5")).toBe("2.5 days");
  });
});

function myLeaveApi(over: (c: Call) => [number, unknown?] | null = () => null) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/me/work-from-home" && c.method === "GET") return [200, { data: [], monthlyCap: null }];
    if (c.url === "/me/leave/balances") return [200, { year: 2026, data: [balance(CL, "12", "2", "2", "8"), balance(LOP, null, "1", "0", null)] }];
    if (c.url === "/me/leave/requests" && c.method === "GET")
      return [200, page([req("r1"), req("r2", { status: "approved", startDate: "2026-11-12", endDate: "2026-11-13" }), req("r3", { status: "rejected", decisionComment: "Release week" })])];
    if (c.url === "/leave-types") return [200, { data: [type(CL, "12"), type(LOP, null)] }];
    if (c.url === "/me/leave/day-count") return [200, { days: "3", excluded: [{ date: "2026-12-25", reason: "holiday", name: "Christmas" }] }];
    return [500];
  });
}

describe("MyLeave", () => {
  it("draws the header card with the balances band, the WFH allowance, the aside and a request search (UX-C-035 to 037)", async () => {
    const { api } = myLeaveApi((c) => {
      if (c.url === "/me/work-from-home") return [200, { data: [], monthlyCap: 4 }];
      if (c.url === "/me/holidays")
        return [200, { data: c.search.includes("2026") ? [{ id: "h1", date: "2026-12-25", name: "Christmas", optional: false, tentative: false, type: "national" }] : [{ id: "h2", date: "2027-01-26", name: "Republic Day", optional: false, tentative: false, type: "national" }] }];
      if (c.url === "/me/team-away") return [200, { entries: [] }];
      return null;
    });
    const user = userEvent.setup();
    render(<MyLeave api={api} today="2026-12-11" />);
    expect(screen.getByRole("heading", { level: 1, name: "Leave & work from home" })).toBeTruthy();
    const cells = await screen.findByRole("list", { name: "Balances for 2026" });
    expect((await within(cells).findByText("Work from home")).closest("li")!.textContent).toContain("4 of 4 days left");
    const holidays = await screen.findByRole("region", { name: "Upcoming holidays" });
    expect(within(screen.getByRole("complementary", { name: "Holidays and your team" })).getByRole("region", { name: "Upcoming holidays" })).toBe(holidays);
    expect(await within(holidays).findByText("Next holiday · in 14 days")).toBeTruthy();
    expect(within(holidays).getByText("Christmas")).toBeTruthy();
    expect(within(holidays).getByText("Republic Day")).toBeTruthy();
    const table = await screen.findByRole("table", { name: "My requests" });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    await user.type(screen.getByRole("searchbox", { name: "Search requests" }), "nov");
    expect(within(screen.getByRole("table", { name: "My requests" })).getAllByRole("row")).toHaveLength(2);
    await user.clear(screen.getByRole("searchbox", { name: "Search requests" }));
    await user.type(screen.getByRole("searchbox", { name: "Search requests" }), "zzz");
    expect(screen.getByText("No requests match the search.")).toBeTruthy();
  });

  it("shows balances, requests with their decisions, and cancels only what may be cancelled", async () => {
    const { api, calls } = myLeaveApi((c) => (c.url === "/me/leave/requests/r1/cancel" ? [200, req("r1", { status: "cancelled" })] : null));
    const user = userEvent.setup();
    const { container } = render(<MyLeave api={api} today="2026-12-11" />);
    const cells = await screen.findByRole("list", { name: "Balances for 2026" });
    expect(within(cells).getAllByRole("listitem")[0]!.textContent).toContain("8 of 12 days left");
    expect(within(cells).getAllByRole("listitem")[1]!.textContent).toContain("no limit");
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Release week")).toBeTruthy();
    // Pending can be cancelled; the past approved one and the rejected one cannot. Every request has
    // its Details (UX-C-037), so the buttons are named rather than counted.
    expect(within(table).getAllByRole("button").map((x) => x.getAttribute("aria-label"))).toEqual([
      "Cancel casual leave for Mon 21 – Tue 22 Dec",
      "Details for casual leave Mon 21 – Tue 22 Dec, pending",
      "Details for casual leave Thu 12 – Fri 13 Nov, approved",
      "Details for casual leave Mon 21 – Tue 22 Dec, rejected",
    ]);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Cancel casual leave for Mon 21 – Tue 22 Dec" }));
    expect((await screen.findByRole("status", { name: "Leave cancelled" })).textContent).toContain("is cancelled");
    expect(calls.some((c) => c.method === "POST" && c.url === "/me/leave/requests/r1/cancel")).toBe(true);
  });

  it("filters requests by status", async () => {
    const { api } = myLeaveApi();
    const user = userEvent.setup();
    render(<MyLeave api={api} today="2026-12-11" />);
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: /^Rejected/ }));
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(2);
  });

  it("opens Apply leave straight away when the top bar's quick action asked for it", async () => {
    const { api } = myLeaveApi();
    render(<MyLeave api={api} today="2026-12-11" startApplying />);
    expect(await screen.findByRole("dialog", { name: "Apply leave" })).toBeTruthy();
  });

  it("opens Apply leave when the top bar asks on this page", async () => {
    const { api } = myLeaveApi();
    render(<MyLeave api={api} today="2026-12-11" />);
    await screen.findByRole("table");
    act(() => {
      window.dispatchEvent(new CustomEvent("acube:quick-action", { detail: "apply-leave" }));
    });
    expect(await screen.findByRole("dialog", { name: "Apply leave" })).toBeTruthy();
  });

  it("applies with a live day count and the balance after", async () => {
    const { api, calls } = myLeaveApi((c) => (c.url === "/me/leave/requests" && c.method === "POST" ? [201, req("r9", { days: "3" })] : null));
    const user = userEvent.setup();
    render(<MyLeave api={api} today="2026-12-11" />);
    await user.click(await screen.findByRole("button", { name: "Apply leave" }));
    const dialog = await screen.findByRole("dialog", { name: "Apply leave" });
    await user.clear(within(dialog).getByLabelText("To"));
    await user.type(within(dialog).getByLabelText("To"), "2026-12-26");
    expect(await within(dialog).findByText(/3 days/)).toBeTruthy();
    expect(within(dialog).getByText(/Christmas/)).toBeTruthy();
    expect(within(dialog).getByText("5 days left after this.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Reason (optional)"), "Year-end trip");
    await user.click(within(dialog).getByRole("button", { name: "Submit request" }));
    expect((await screen.findByRole("status", { name: "Leave requested" })).textContent).toContain("is waiting for approval");
    const post = calls.find((c) => c.method === "POST" && c.url === "/me/leave/requests")!;
    expect(post.body).toMatchObject({ leaveTypeId: "t1", startDate: "2026-12-11", endDate: "2026-12-26", reason: "Year-end trip" });
    expect(post.headers.get("Idempotency-Key")).toBeTruthy();
  });

  it("explains each refusal", async () => {
    for (const [code, text] of [
      ["overlapping_leave", "already have leave"],
      ["insufficient_balance", "enough of this leave"],
      ["no_approver", "Nobody can approve"],
    ] as const) {
      const { api } = myLeaveApi((c) => (c.url === "/me/leave/requests" && c.method === "POST" ? [409, { code }] : null));
      const user = userEvent.setup();
      const { unmount } = render(<MyLeave api={api} today="2026-12-11" />);
      await user.click(await screen.findByRole("button", { name: "Apply leave" }));
      const dialog = await screen.findByRole("dialog");
      await within(dialog).findByText("3 days");
      await user.click(within(dialog).getByRole("button", { name: "Submit request" }));
      expect((await within(dialog).findByRole("alert")).textContent).toContain(text);
      unmount();
    }
  });
});

describe("ApprovalsInbox", () => {
  const approval = (id: string, subject: string) => ({
    id,
    requestType: "leave.request",
    subjectId: subject,
    requestedBy: { id: "u1", displayName: "Asha A" },
    status: "pending",
    submittedAt: "2026-12-10T10:00:00Z",
    decidedAt: null,
    steps: [{ id: `s-${id}`, stepNumber: 1, approver: { id: "u2", displayName: "Priya" }, status: "pending", decidedAt: null, decidedBy: null, comment: null }],
  });

  it("marks overdue, escalated and delegated items (IMP-159)", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/approvals/inbox")
        return [
          200,
          page([
            { ...approval("a1", "r1"), actingAs: "approver", overdue: true },
            { ...approval("a2", "r2"), actingAs: "escalated", overdue: true },
            { ...approval("a3", "r3"), actingAs: "delegate", overdue: false, delegatedBy: { id: "u2", displayName: "Priya" } },
          ]),
        ];
      if (c.url.startsWith("/leave/requests/")) return [200, req(c.url.split("/").pop()!, { reason: "Trip" })];
      return [500];
    });
    const { container } = render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    const list = await screen.findByRole("list", { name: "Waiting for your decision" });
    const items = within(list).getAllByRole("listitem");
    expect(within(items[0]!).getByText("Overdue")).toBeTruthy();
    expect(within(items[1]!).getByText("Escalated to you")).toBeTruthy();
    expect(within(items[2]!).getByText("For Priya")).toBeTruthy();
    expect(within(items[2]!).queryByText("Overdue")).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("approves inline and rejects only with a reason", async () => {
    let decided: string[] = [];
    const { api, calls } = routedApi((c) => {
      if (c.url === "/approvals/inbox")
        return [200, page([approval("a1", "r1"), approval("a2", "r2")].filter((a) => !decided.includes(a.id)))];
      if (c.url.startsWith("/leave/requests/")) return [200, req(c.url.split("/").pop()!, { reason: "Trip" })];
      if (c.url.endsWith("/decision")) {
        decided = [...decided, c.url.split("/")[3]!];
        return [200, { ...approval("x", "y"), status: "approved" }];
      }
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    const list = await screen.findByRole("list", { name: "Waiting for your decision" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(await axeViolations(container)).toEqual([]);
    const items = within(list).getAllByRole("listitem");
    await user.click(within(items[0]!).getByRole("button", { name: /^Approve/ }));
    expect((await screen.findByRole("status", { name: "Request approved" })).textContent).toContain("Approved Asha A's casual leave");
    expect(calls.find((c) => c.url === "/approvals/requests/a1/steps/s-a1/decision")?.body).toEqual({ decision: "approve" });

    await user.click(await screen.findByRole("button", { name: /^Reject/ }));
    const dialog = await screen.findByRole("dialog", { name: "Reject request" });
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect(within(dialog).getByText("Say why, so they can plan around it.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Reason"), "Release week");
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect((await screen.findByRole("status", { name: "Request rejected" })).textContent).toContain("Rejected");
    expect(calls.find((c) => c.url === "/approvals/requests/a2/steps/s-a2/decision")?.body).toEqual({ decision: "reject", comment: "Release week" });
    expect(await screen.findByText("Nothing waiting for you")).toBeTruthy();
  });

  it("accepts a resignation, optionally with another last working day, and never rejects it (IMP-124, IMP-126)", async () => {
    let decided = false;
    const resignation = { ...approval("a9", "x2"), requestType: "exit.resignation", requestedBy: { id: "u9", displayName: "Rohan Das" } };
    const exit = {
      id: "x2",
      employee: { id: "e-rohan", employeeCode: "ATS-000131", displayName: "Rohan Das" },
      separationType: "resignation",
      status: "submitted",
      submittedOn: "2026-12-10",
      requestedLastWorkingDay: "2027-02-08",
      noticeDays: 60,
      policyLastWorkingDay: "2027-02-08",
    };
    const { api, calls } = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, page(decided ? [] : [resignation])];
      if (c.url === "/hr/exits/x2") return [200, exit];
      if (c.url.endsWith("/decision")) return (decided = true), [200, { ...resignation, status: "approved" }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: /^Resignations/ }));
    const list = await screen.findByRole("list", { name: "Waiting for your decision" });
    const row = within(list).getByRole("listitem");
    expect(within(row).getByText("Resignation · last working day asked 8 Feb 2027")).toBeTruthy();
    expect(within(row).getByText("60 days' notice, to 8 Feb 2027 by notice")).toBeTruthy();
    expect(within(row).queryByRole("button", { name: /^Reject/ })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(row).getByRole("button", { name: "Accept Rohan Das's resignation" }));
    const dialog = await screen.findByRole("dialog", { name: "Accept resignation" });
    await user.type(within(dialog).getByLabelText("Propose another last working day (optional)"), "2027-01-29");
    await user.click(within(dialog).getByRole("button", { name: "Accept" }));
    expect((await screen.findByRole("status", { name: "Resignation accepted" })).textContent).toContain("Accepted Rohan Das's resignation.");
    expect(calls.find((c) => c.url === "/approvals/requests/a9/steps/s-a9/decision")?.body).toEqual({ decision: "approve", lastWorkingDay: "2027-01-29" });
  });

  it("does not offer Accept when the resignation's details could not be loaded (Codex, IMP-126)", async () => {
    const resignation = { ...approval("a9", "x2"), requestType: "exit.resignation", requestedBy: { id: "u9", displayName: "Rohan Das" } };
    const { api } = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, page([resignation])];
      return [500];
    });
    const user = userEvent.setup();
    render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: /^Resignations/ }));
    const row = within(await screen.findByRole("list", { name: "Waiting for your decision" })).getByRole("listitem");
    expect(within(row).getByText("The resignation's details could not be loaded. Refresh the page to accept it.")).toBeTruthy();
    expect((within(row).getByRole("button", { name: "Accept Rohan Das's resignation" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("LeavePolicy", () => {
  it("adds a type, needs days for paid leave, and saves weekly offs", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/leave-types" && c.method === "GET") return [200, { data: [type(CL, "12")] }];
      if (c.url === "/leave-types" && c.method === "POST") return [201, type({ id: "t3", code: "SL", name: "Sick leave", paid: true }, "6")];
      if (c.url === "/leave/settings" && c.method === "GET") return [200, { weeklyOffDays: [6, 7], version: '"5"' }, { etag: '"5"' }];
      if (c.url === "/leave/settings" && c.method === "PUT") return [200, { weeklyOffDays: [7], version: '"6"' }];
      if (c.url === "/leave/requests") return [200, page([req("r1")])];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<LeavePolicy api={api} canManage />);
    expect((await screen.findAllByText("Casual leave")).length).toBeGreaterThan(0);
    expect(await screen.findByRole("link", { name: "Asha A" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Add leave type" }));
    const dialog = await screen.findByRole("dialog", { name: "Add leave type" });
    await user.type(within(dialog).getByLabelText("Code"), "sl");
    await user.type(within(dialog).getByLabelText("Name"), "Sick leave");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    expect(within(dialog).getByText("A paid leave type needs its days a year.")).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Days a year"), "6");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    expect((await screen.findByRole("status", { name: "Leave type added" })).textContent).toContain("Sick leave added.");
    // IMP-155: a new type says how it gives its days: yearly up front, lapsing, not encashed, by default.
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      code: "SL",
      name: "Sick leave",
      paid: true,
      kind: "regular",
      annualDays: "6",
      accrual: "yearly_upfront",
      accrualPerMonth: null,
      carryForwardCap: null,
      lapseAtYearEnd: true,
      encashOnExit: false,
      // Z-31a (D-21): the form now always sends HR's second step, off by default.
      hrStep: false,
      hrStepAboveDays: null,
    });

    await user.click(screen.getByLabelText("Saturday"));
    await user.click(screen.getByRole("button", { name: "Save weekly offs" }));
    // Z-30c (D-20 (4)): a weekly-off change recounts pending and not-yet-started approved leave, so
    // the page says so; before it, requests kept their counts.
    expect(screen.getByText(/Changing them counts pending leave and approved leave not yet started again/)).toBeTruthy();
    expect((await screen.findByRole("status", { name: "Weekly offs saved" })).textContent).toContain("Weekly offs saved. Pending leave and approved leave not yet started were counted again, and the people affected are told.");
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.body).toEqual({ weeklyOffDays: [7] });
    expect(put.headers.get("If-Match")).toBe('"5"');
  });

  // Z-52b (KL-121): weekly offs dated ahead; the recount runs on the day (the database's trigger).
  it("dates a weekly-offs change ahead", async () => {
    const { api, calls } = routedApi((c) =>
      c.url === "/leave-types"
        ? [200, { data: [type(CL, "12")] }]
        : c.url === "/leave/settings"
          ? [200, { weeklyOffDays: [6, 7], version: '"5"' }]
          : c.url === "/policy-settings"
            ? [200, { data: [{ area: "leave", title: "Leave settings and types", lock: null, schedulable: true, closedThrough: null }] }]
            : [200, page([])],
    );
    const user = userEvent.setup();
    render(<LeavePolicy api={api} canManage today="2026-12-23" />);
    await user.click(await screen.findByLabelText("Saturday"));
    const offs = screen.getByRole("region", { name: "Weekly offs" });
    await user.click(await within(offs).findByRole("radio", { name: "From a later day" }));
    fireEvent.change(within(offs).getByLabelText("From"), { target: { value: "2027-01-04" } });
    await user.click(within(offs).getByRole("button", { name: "Save weekly offs" }));
    expect((await screen.findByRole("status", { name: "Weekly offs saved" })).textContent).toMatch(/Weekly offs saved\. It applies from 4 Jan 2027; today's values stay until then\./);
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.headers.get("Effective-From")).toBe("2027-01-04");
    expect(put.body).toEqual({ weeklyOffDays: [7] });
  });

  it("is read-only without leave.manage", async () => {
    const { api } = routedApi((c) =>
      c.url === "/leave-types" ? [200, { data: [type(CL, "12")] }] : c.url === "/leave/settings" ? [200, { weeklyOffDays: [6, 7], version: '"5"' }] : [200, page([])],
    );
    render(<LeavePolicy api={api} canManage={false} />);
    expect(await screen.findByText("Casual leave")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add leave type" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save weekly offs" })).toBeNull();
    expect(screen.getByLabelText("Sunday").matches(":disabled")).toBe(true);
  });
});

describe("EmployeeLeave", () => {
  it("adjusts a balance with a reason and refuses one's own", async () => {
    let own = false;
    const { api, calls } = routedApi((c) => {
      if (c.url === "/employees/e1/leave/balances") return [200, { year: 2026, data: [balance(CL, "12", "2", "0", "10")] }];
      if (c.url === "/employees/e1/leave/adjustments" && c.method === "GET") return [200, { data: [] }];
      if (c.url === "/employees/e1/leave/adjustments" && c.method === "POST")
        return own ? [403, { code: "forbidden" }] : [201, { id: "a1", leaveType: CL, year: 2026, days: "1.5", reason: "Holiday work", createdBy: { id: "u", displayName: "HR" }, createdAt: "2026-12-11T10:00:00Z" }];
      if (c.url === "/leave-types") return [200, { data: [type(CL, "12")] }];
      return [500];
    });
    const user = userEvent.setup();
    render(<EmployeeLeave api={api} employeeId="e1" name="Asha A" year={2026} canManage />);
    await screen.findByRole("list", { name: "Asha A's balances for 2026" });
    // Nothing adjusted is a line in the card, not a card inside it (IMP-428).
    expect((await screen.findByText("No adjustments")).closest("[data-empty-line]")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Adjust balance" }));
    let dialog = await screen.findByRole("dialog", { name: "Adjust balance" });
    await user.type(within(dialog).getByLabelText("Days"), "1.2");
    await user.click(within(dialog).getByRole("button", { name: "Adjust" }));
    expect(within(dialog).getByText(/whole or half days/)).toBeTruthy();
    expect(within(dialog).getByText(/Give a reason/)).toBeTruthy();
    await user.clear(within(dialog).getByLabelText("Days"));
    await user.type(within(dialog).getByLabelText("Days"), "1.5");
    await user.type(within(dialog).getByLabelText("Reason"), "Holiday work");
    await user.click(within(dialog).getByRole("button", { name: "Adjust" }));
    expect((await screen.findByRole("status", { name: "Balance adjusted" })).textContent).toContain("adjusted by 1.5 days");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ leaveTypeId: "t1", year: 2026, days: "1.5", reason: "Holiday work" });

    own = true;
    await user.click(screen.getByRole("button", { name: "Adjust balance" }));
    dialog = await screen.findByRole("dialog", { name: "Adjust balance" });
    await user.type(within(dialog).getByLabelText("Days"), "1");
    await user.type(within(dialog).getByLabelText("Reason"), "Self");
    await user.click(within(dialog).getByRole("button", { name: "Adjust" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("can't adjust your own leave");
  });
});

describe("review CL-S10-1", () => {
  it("#1 shows the half it sends when the dates narrow to one day", async () => {
    const { api, calls } = myLeaveApi((c) => (c.url === "/me/leave/requests" && c.method === "POST" ? [201, req("r9")] : null));
    const user = userEvent.setup();
    render(<MyLeave api={api} today="2026-12-11" />);
    await user.click(await screen.findByRole("button", { name: "Apply leave" }));
    const dialog = await screen.findByRole("dialog", { name: "Apply leave" });
    await user.clear(within(dialog).getByLabelText("To"));
    await user.type(within(dialog).getByLabelText("To"), "2026-12-15");
    await user.selectOptions(within(dialog).getByLabelText("First day"), "second_half");
    await user.selectOptions(within(dialog).getByLabelText("Last day"), "first_half");
    await user.clear(within(dialog).getByLabelText("To"));
    await user.type(within(dialog).getByLabelText("To"), "2026-12-11");
    expect((within(dialog).getByLabelText("Day") as HTMLSelectElement).value).toBe("second_half");
    await within(dialog).findByText("3 days");
    await user.click(within(dialog).getByRole("button", { name: "Submit request" }));
    await screen.findByRole("status", { name: "Leave requested" });
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({ startHalf: "second_half", endHalf: "full" });
  });

  it("#2 follows every page of my requests and of the inbox", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/me/work-from-home" && c.method === "GET") return [200, { data: [], monthlyCap: null }];
    if (c.url === "/me/leave/balances") return [200, { year: 2026, data: [] }];
      if (c.url === "/me/leave/requests")
        return c.search.includes("cursor=p2") ? [200, page([req("r2", { status: "approved" })])] : [200, { data: [req("r1")], page: { limit: 25, nextCursor: "p2" } }];
      return [500];
    });
    render(<MyLeave api={api} today="2026-12-11" />);
    const table = await screen.findByRole("table", { name: "My requests" });
    expect(await within(table).findAllByRole("row")).toHaveLength(3);
    expect(screen.getByRole("button", { name: /^Approved/ }).textContent).toContain("1");
  });

  it("lists everyone's work-from-home requests by status (KL-124)", async () => {
    const entry = {
      employee: { id: "e3", employeeCode: "ATS-000003", displayName: "Meena K" },
      request: { id: "w1", startDate: "2026-12-21", endDate: "2026-12-22", days: 2, reason: "Fictional: a delivery", status: "pending", approvalRequestId: "ap1", decisionComment: null, createdAt: "2026-12-16T05:00:00Z" },
    };
    const { api, calls } = routedApi((c) => {
      if (c.url === "/leave-types") return [200, { data: [] }];
      if (c.url === "/leave/settings") return [200, { weeklyOffDays: [6, 7], version: '"1"' }];
      if (c.url === "/leave/requests") return [200, page([])];
      if (c.url === "/leave/work-from-home") return [200, page(new URLSearchParams(c.search).get("status") === "pending" ? [entry] : [])];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<LeavePolicy api={api} canManage={false} />);
    const table = await screen.findByRole("table", { name: "Work-from-home requests" });
    expect(within(table).getByRole("link", { name: "Meena K" }).getAttribute("href")).toBe("/hr/employees/e3");
    expect(within(table).getByText("Mon 21 – Tue 22 Dec")).toBeTruthy();
    expect(within(table).getByText("Fictional: a delivery")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.selectOptions(screen.getByLabelText("Work-from-home status"), "approved");
    expect(await screen.findByText("No work-from-home requests have this status.")).toBeTruthy();
    expect(calls.filter((c) => c.url === "/leave/work-from-home").map((c) => new URLSearchParams(c.search).get("status"))).toEqual(["pending", "approved"]);
  });

  it("#2 shows more of HR's requests", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/leave-types") return [200, { data: [] }];
      if (c.url === "/leave/settings") return [200, { weeklyOffDays: [6, 7], version: '"1"' }];
      if (c.url === "/leave/requests")
        return c.search.includes("cursor=p2") ? [200, page([req("r2", { employee: { id: "e2", employeeCode: "ATS-000002", displayName: "Bala" } })])] : [200, { data: [req("r1")], page: { limit: 25, nextCursor: "p2" } }];
      return [500];
    });
    const user = userEvent.setup();
    render(<LeavePolicy api={api} canManage={false} />);
    await user.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("link", { name: "Bala" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });
});
