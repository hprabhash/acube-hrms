// UX-A-034 (owner decision D-82; IMP-400): on duty. The employee asks for whole days or part of one day
// with the place and the reason, sees each request's decision and withdraws one that is pending or has
// not started; the approver decides it in the inbox with its dates, place and reason; an approved day
// reads "On duty" on the month and the day panel says where.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalsInbox } from "@/features/leave/approvals";
import { OnDutySection } from "./on-duty";
import { DayPanel, dayWords } from "./month-view";
import type { AttendanceDay } from "./attendance-client";

const od = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  startDate: "2026-12-29",
  endDate: "2026-12-31",
  fromTime: null,
  toTime: null,
  days: 3,
  place: "Client office, Guindy",
  reason: "Go-live support",
  status: "pending",
  approvalRequestId: `ap-${id}`,
  decisionComment: null,
  createdAt: "2026-12-27T05:00:00Z",
  ...over,
});
const LIST = {
  data: [
    od("o1"),
    od("o2", { startDate: "2026-12-22", endDate: "2026-12-22", fromTime: "14:00", toTime: "17:30", days: null, place: "Bank", reason: "Documents", status: "rejected", decisionComment: "Send someone else" }),
    od("o3", { startDate: "2026-12-15", endDate: "2026-12-15", days: 1, status: "approved" }),
  ],
};

describe("OnDutySection", () => {
  it("lists the requests with their decision and withdraws only what may be", async () => {
    const f = routedApi((c) => {
      if (c.url === "/me/on-duty" && c.method === "GET") return [200, LIST];
      if (c.url === "/me/on-duty/o1/cancel") return [200, { ...od("o1"), status: "cancelled" }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<OnDutySection api={f.api} today="2026-12-27" />);
    const section = await screen.findByRole("region", { name: "On duty" });
    const rows = await within(section).findAllByRole("row");
    expect(rows[1]!.textContent).toContain("29 Dec 2026 – 31 Dec 2026");
    expect(rows[1]!.textContent).toContain("3 working days");
    expect(rows[1]!.textContent).toContain("Client office, Guindy");
    expect(rows[2]!.textContent).toContain("22 Dec 2026, 14:00–17:30");
    expect(rows[2]!.textContent).toContain("Rejected");
    expect(rows[2]!.textContent).toContain("Send someone else");
    // A past approved day, and a decided one, cannot be withdrawn.
    expect(within(section).getAllByRole("button", { name: /^Withdraw on duty/ })).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(section).getByRole("button", { name: "Withdraw on duty for 29 Dec 2026 – 31 Dec 2026" }));
    expect((await screen.findByRole("status", { name: "On duty withdrawn" })).textContent).toContain("29 Dec 2026 – 31 Dec 2026");
  });

  it("asks for part of a day with its hours, and places the API's refusal on its field", async () => {
    let posted = 0;
    const f = routedApi((c) => {
      if (c.url === "/me/on-duty" && c.method === "GET") return [200, { data: [] }];
      if (c.url === "/me/on-duty" && c.method === "POST") {
        posted++;
        return posted === 1
          ? [409, { code: "overlapping_request" }]
          : [201, od("o9", { startDate: "2026-12-30", endDate: "2026-12-30", fromTime: "10:00", toTime: "13:00", days: null, place: "SBI, Anna Salai", reason: "Bank guarantee" })];
      }
      return [500];
    });
    const user = userEvent.setup();
    render(<OnDutySection api={f.api} today="2026-12-27" />);
    const section = await screen.findByRole("region", { name: "On duty" });
    expect(await within(section).findByText("No on-duty requests yet")).toBeTruthy();
    await user.click(within(section).getByRole("button", { name: "Request on duty" }));
    const dialog = await screen.findByRole("dialog", { name: "Request on duty" });
    // Nothing is sent until the place and the reason are given.
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(within(dialog).getByText("Say where, like the client's office or the city.")).toBeTruthy();
    expect(f.calls.some((c) => c.method === "POST")).toBe(false);

    await user.click(within(dialog).getByRole("radio", { name: "Part of a day" }));
    const day = within(dialog).getByLabelText(/^Day/);
    await user.clear(day);
    await user.type(day, "2026-12-30");
    const from = within(dialog).getByLabelText(/^From time/);
    await user.clear(from);
    await user.type(from, "10:00");
    const to = within(dialog).getByLabelText(/^To time/);
    await user.clear(to);
    await user.type(to, "13:00");
    await user.type(within(dialog).getByLabelText(/^Place/), "SBI, Anna Salai");
    await user.type(within(dialog).getByLabelText(/^Reason/), "Bank guarantee");
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));
    expect(await within(dialog).findByText("You already have on duty, work from home or leave asked for or approved on these dates.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Request on duty" })).toBeNull());
    const post = f.calls.filter((c) => c.method === "POST").at(-1)!;
    expect(post.body).toEqual({ startDate: "2026-12-30", endDate: "2026-12-30", fromTime: "10:00", toTime: "13:00", place: "SBI, Anna Salai", reason: "Bank guarantee" });
    expect(post.headers.get("Idempotency-Key")).toMatch(/^[0-9a-f-]{36}$/);
    expect((await screen.findByRole("status", { name: "On duty requested" })).textContent).toContain("30 Dec 2026, 10:00–13:00 at SBI, Anna Salai");
  });
});

describe("the approver", () => {
  it("decides on duty with its dates, place and reason, one by one or together", async () => {
    const approval = (id: string, subject: string) => ({
      id,
      requestType: "on_duty.request",
      subjectId: subject,
      requestedBy: { id: "u1", displayName: "Asha A" },
      status: "pending",
      submittedAt: "2026-12-27T05:00:00Z",
      decidedAt: null,
      steps: [{ id: `s-${id}`, stepNumber: 1, approver: { id: "u2", displayName: "Priya" }, status: "pending", decidedAt: null, decidedBy: null, comment: null }],
    });
    const f = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, { data: [approval("a1", "o1"), approval("a2", "o2")], page: { limit: 25, nextCursor: null } }];
      if (c.url === "/on-duty/o1") return [200, od("o1")];
      if (c.url === "/on-duty/o2") return [200, od("o2", { startDate: "2027-01-05", endDate: "2027-01-05", days: 1 })];
      if (c.url === "/approvals/requests/a1/steps/s-a1/decision") return [200, { ...approval("a1", "o1"), status: "approved" }];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<ApprovalsInbox api={f.api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: /^On duty 2$/ }));
    const list = await screen.findByRole("list", { name: "Waiting for your decision" });
    expect(await within(list).findByText(/On duty · 29 Dec 2026 – 31 Dec 2026/)).toBeTruthy();
    expect(list.textContent).toContain("Client office, Guindy · Go-live support");
    expect(within(list).getByRole("checkbox", { name: /Asha A's on duty for 29 Dec 2026 – 31 Dec 2026/ })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(list).getByRole("button", { name: "Approve Asha A's on duty for 29 Dec 2026 – 31 Dec 2026" }));
    await waitFor(() => expect(f.calls.some((c) => c.url === "/approvals/requests/a1/steps/s-a1/decision")).toBe(true));
  });
});

describe("the month", () => {
  const base = { date: "2026-12-14", kind: "worked", punches: [], workedMinutes: 0, firstIn: null, lastOut: null, marks: [], flag: null, leave: null, holiday: null, workFromHome: false, correction: null } as unknown as AttendanceDay;
  it("reads an on-duty day without check-ins as on duty, and the day panel says where", () => {
    const whole = { ...base, onDuty: { place: "Client office", fromTime: null, toTime: null } } as AttendanceDay;
    expect(dayWords(whole, "2026-12-27")).toBe("On duty");
    const part = { ...base, workedMinutes: 240, punches: [{ id: "p1", direction: "in", punchedAt: "2026-12-14T03:30:00Z", source: "web" }, { id: "p2", direction: "out", punchedAt: "2026-12-14T07:30:00Z", source: "web" }], firstIn: "2026-12-14T03:30:00Z", lastOut: "2026-12-14T07:30:00Z", onDuty: { place: "Bank", fromTime: "14:00", toTime: "18:00" } } as unknown as AttendanceDay;
    render(<DayPanel day={part} today="2026-12-27" timeZone="Asia/Kolkata" />);
    expect(screen.getByRole("heading", { level: 2 }).nextElementSibling?.textContent).toBe("Worked 4h 00m · on duty at Bank, 14:00–18:00");
  });
});
