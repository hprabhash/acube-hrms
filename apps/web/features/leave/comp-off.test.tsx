// Z-30b (KL-91 part; owner decision D-20 (1)): compensatory off. The employee asks for credit for a
// weekly off or holiday they worked and sees what is left to use and when it expires; the approver sees
// the day's worked time before deciding; HR sets the company's rule; the leave kind takes the credit.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalsInbox } from "./approvals";
import { CompOffSection } from "./comp-off";
import { LeavePolicy } from "./leave-policy";
import { LeavePolicySettings } from "./leave-policy-settings";

const co = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  workDate: "2026-12-13",
  reason: "Release support on Sunday",
  status: "approved",
  approvalRequestId: `ap-${id}`,
  decisionComment: null,
  workedMinutes: 510,
  days: "1",
  creditedOn: "2026-12-15",
  expiresOn: "2027-03-15",
  createdAt: "2026-12-14T05:00:00Z",
  ...over,
});
const LIST = (over: Record<string, unknown> = {}) => ({
  enabled: true,
  fullDayMinutes: 480,
  halfDayMinutes: 240,
  expiryDays: 90,
  available: "1.5",
  data: [co("c1"), co("c2", { workDate: "2026-12-06", workedMinutes: 300, days: "0.5", expiresOn: "2027-03-08" }), co("c3", { workDate: "2026-12-20", status: "pending", workedMinutes: 0, days: null, creditedOn: null, expiresOn: null })],
  ...over,
});

describe("CompOffSection", () => {
  it("shows the credit to use, each day worked with its time, credit and expiry, and asks for a day", async () => {
    const user = userEvent.setup();
    let asked = false;
    const f = routedApi((c) => {
      if (c.url === "/me/comp-off" && c.method === "GET") return [200, asked ? LIST({ data: [co("c4", { workDate: "2026-11-29", status: "pending", workedMinutes: 600, days: null, creditedOn: null, expiresOn: null }), ...LIST().data] }) : LIST()];
      if (c.url === "/me/comp-off" && c.method === "POST") {
        asked = true;
        return [201, co("c4", { workDate: "2026-11-29", status: "pending", workedMinutes: 600, days: null, creditedOn: null, expiresOn: null })];
      }
      return [500];
    });
    const { container } = render(<CompOffSection api={f.api} today="2026-12-21" />);
    const section = await screen.findByRole("region", { name: "Compensatory off" });
    expect(await within(section).findByText("1.5 days to use")).toBeTruthy();
    expect(section.textContent).toContain("A full day for 8 h worked, half a day for 4 h; unused credit expires 90 days after it is credited.");
    const rows = within(section).getAllByRole("row");
    expect(rows[1]!.textContent).toContain("Sun 13 Dec");
    expect(rows[1]!.textContent).toContain("8 h 30 min");
    expect(rows[1]!.textContent).toContain("1 day");
    expect(rows[1]!.textContent).toContain("Expires 15 Mar 2027");
    expect(rows[3]!.textContent).toContain("Pending");
    expect(await axeViolations(container)).toEqual([]);

    await user.click(within(section).getByRole("button", { name: "Ask for compensatory off" }));
    const dialog = await screen.findByRole("dialog", { name: "Ask for compensatory off" });
    await user.type(within(dialog).getByLabelText(/^Day worked/), "2026-11-29");
    await user.type(within(dialog).getByLabelText(/^What did you work on\?/), "Data centre move");
    await user.click(within(dialog).getByRole("button", { name: "Send to approver" }));
    await waitFor(() => expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/comp-off")).toBe(true));
    expect(f.calls.find((c) => c.method === "POST")!.body).toEqual({ workDate: "2026-11-29", reason: "Data centre move" });
    // The outcome is a toast (D-68): its title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Request sent" })).textContent).toContain("Your request for Sun 29 Nov went to your approver.");
  });

  it("withdraws a request just sent from its toast", async () => {
    const user = userEvent.setup();
    const pending = co("c4", { workDate: "2026-11-29", status: "pending", workedMinutes: 600, days: null, creditedOn: null, expiresOn: null });
    const f = routedApi((c) => {
      if (c.url === "/me/comp-off" && c.method === "GET") return [200, LIST()];
      if (c.url === "/me/comp-off" && c.method === "POST") return [201, pending];
      if (c.url === "/me/comp-off/c4/cancel") return [200, { ...pending, status: "cancelled" }];
      return [500];
    });
    render(<CompOffSection api={f.api} today="2026-12-21" />);
    const section = await screen.findByRole("region", { name: "Compensatory off" });
    await user.click(await within(section).findByRole("button", { name: "Ask for compensatory off" }));
    const dialog = await screen.findByRole("dialog", { name: "Ask for compensatory off" });
    await user.type(within(dialog).getByLabelText(/^Day worked/), "2026-11-29");
    await user.type(within(dialog).getByLabelText(/^What did you work on\?/), "Data centre move");
    await user.click(within(dialog).getByRole("button", { name: "Send to approver" }));
    const toast = await screen.findByRole("status", { name: "Request sent" });
    await user.click(within(toast).getByRole("button", { name: "Withdraw" }));
    expect((await screen.findByRole("status", { name: "Request withdrawn" })).textContent).toContain("Your request for Sun 29 Nov is withdrawn.");
    expect(f.calls.some((c) => c.method === "POST" && c.url === "/me/comp-off/c4/cancel")).toBe(true);
  });

  it("puts the API's refusals on the day and withdraws a pending request", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.url === "/me/comp-off" && c.method === "GET") return [200, LIST()];
      if (c.url === "/me/comp-off" && c.method === "POST")
        return [422, { type: "about:blank", title: "Invalid", status: 422, errors: [{ pointer: "/workDate", code: "not_off_day", detail: "x" }] }];
      if (c.url === "/me/comp-off/c3/cancel") return [200, co("c3", { status: "cancelled", workedMinutes: null, days: null, creditedOn: null, expiresOn: null })];
      return [500];
    });
    render(<CompOffSection api={f.api} today="2026-12-21" />);
    const section = await screen.findByRole("region", { name: "Compensatory off" });
    await user.click(await within(section).findByRole("button", { name: "Ask for compensatory off" }));
    const dialog = await screen.findByRole("dialog", { name: "Ask for compensatory off" });
    await user.type(within(dialog).getByLabelText(/^Day worked/), "2026-12-18");
    await user.type(within(dialog).getByLabelText(/^What did you work on\?/), "Support");
    await user.click(within(dialog).getByRole("button", { name: "Send to approver" }));
    expect(await within(dialog).findByText("Choose a weekly off or holiday you worked.")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await user.click(within(section).getByRole("button", { name: "Withdraw the request for Sun 20 Dec" }));
    await waitFor(() => expect(f.calls.some((c) => c.url === "/me/comp-off/c3/cancel")).toBe(true));
  });

  it("says so when the company does not take requests", async () => {
    const f = routedApi((c) => (c.url === "/me/comp-off" ? [200, LIST({ enabled: false, available: "0", data: [] })] : [500]));
    render(<CompOffSection api={f.api} today="2026-12-21" />);
    const section = await screen.findByRole("region", { name: "Compensatory off" });
    expect(await within(section).findByText("Your company does not take compensatory off requests.")).toBeTruthy();
    expect(within(section).queryByRole("button", { name: "Ask for compensatory off" })).toBeNull();
  });
});

describe("the approver", () => {
  const approval = (id: string, subject: string) => ({
    id,
    requestType: "comp_off.request",
    subjectId: subject,
    requestedBy: { id: "u1", displayName: "Asha A" },
    status: "pending",
    submittedAt: "2026-12-20T10:00:00Z",
    decidedAt: null,
    steps: [{ id: `s-${id}`, stepNumber: 1, approver: { id: "u2", displayName: "Priya" }, status: "pending", decidedAt: null, decidedBy: null, comment: null }],
  });
  it("sees the day worked and its recorded time, or that nothing is recorded yet", async () => {
    const f = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, { data: [approval("a1", "c3"), approval("a2", "c5")], page: { limit: 25, nextCursor: null } }];
      if (c.url === "/comp-off/c3") return [200, co("c3", { status: "pending", workedMinutes: 495, creditIfApproved: "1", days: null, creditedOn: null, expiresOn: null })];
      if (c.url === "/comp-off/c5") return [200, co("c5", { workDate: "2026-12-20", status: "pending", workedMinutes: 0, days: null, creditedOn: null, expiresOn: null })];
      return [500];
    });
    const user = userEvent.setup();
    const { container } = render(<ApprovalsInbox api={f.api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: /^Compensatory off 2$/ }));
    const list = await screen.findByRole("list", { name: "Waiting for your decision" });
    expect(await within(list).findByText(/Compensatory off for Sun 13 Dec/)).toBeTruthy();
    expect(list.textContent).toContain("8 h 15 min recorded: a full day");
    expect(list.textContent).toContain("No worked time recorded yet: it cannot be approved");
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("HR", () => {
  const POLICY = {
    leaveLaw: "karnataka_shops_act", carryForwardCapShopsAct: "45", carryForwardCapOsh: "30", encashmentRate: "higher_of_both", sickLeaveCode: "SL",
    sickPaidOnDischarge: true, maternityWeeks: 26, maternityWeeksTwoOrMoreChildren: 12, maternityWeeksAdoption: 12, maternityEligibilityDays: 80,
    miscarriageWeeks: 6, tubectomyWeeks: 2, pregnancyIllnessMonths: 1, paternityDays: 5, bereavementDays: 3, medicalBonus: "3500.00",
    medicalBonusFreeCare: false, wfhMonthlyCap: null, compOffEnabled: true, compOffFullDayMinutes: 480, compOffHalfDayMinutes: 240, compOffExpiryDays: 90, advanceAccrual: true, prorateJoiners: true,
    source: "Owner decision", belowMinimum: [], version: '"1"',
  };
  it("sets the rule in hours and days, sent as minutes", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.url === "/leave/policy" && c.method === "GET") return [200, POLICY];
      if (c.url === "/leave/policy" && c.method === "PUT") return [200, { ...POLICY, ...(c.body as object), version: '"2"' }];
      if (c.url === "/policy-settings") return [200, { data: [] }];
      if (c.url === "/leave/year-closings") return [200, { data: [] }];
      return [500];
    });
    const { container } = render(<LeavePolicySettings api={f.api} canManage thisYear={2026} />);
    const section = await screen.findByRole("region", { name: /Leave policy/ });
    const group = within(section).getByRole("group", { name: "Compensatory off" });
    expect((within(group).getByLabelText("Compensatory off requests") as HTMLSelectElement).value).toBe("true");
    const full = within(group).getByLabelText("Worked time for a full day (hours)");
    expect((full as HTMLInputElement).value).toBe("8");
    expect(await axeViolations(container)).toEqual([]);
    await user.clear(full);
    await user.type(full, "7.5");
    const expiry = within(group).getByLabelText("Credit expires after (days)");
    await user.clear(expiry);
    await user.type(expiry, "60");
    await user.click(within(section).getByRole("button", { name: "Save leave policy" }));
    await screen.findByRole("status", { name: "Leave policy saved" });
    const put = f.calls.find((c) => c.method === "PUT")!;
    expect(put.body).toMatchObject({ compOffEnabled: true, compOffFullDayMinutes: 450, compOffHalfDayMinutes: 240, compOffExpiryDays: 60 });
  });

  it("names the compensatory off kind among the leave types", async () => {
    const f = routedApi((c) =>
      c.url === "/leave-types"
        ? [200, { data: [{ id: "t9", code: "CO", name: "Compensatory off", paid: true, kind: "comp_off", accrual: "none", annualDays: null, accrualPerMonth: null, carryForwardCap: null, lapseAtYearEnd: true, encashOnExit: false, status: "active", version: '"1"', noticeDays: 0, documentAfterDays: null }] }]
        : [500],
    );
    render(<LeavePolicy api={f.api} canManage />);
    expect(await screen.findByText(/Compensatory off, from approved requests/)).toBeTruthy();
  });
});
