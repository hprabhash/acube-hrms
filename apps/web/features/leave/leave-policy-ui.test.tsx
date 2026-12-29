// Leave policy and work from home (IMP-155; owner decisions 2026-12-16 items 4, 5, 21, 30, F1 to
// F3): HR changes the policy and sees values below the law's minimum, a lock stops changes, the
// year's close previews then confirms, leave types take accrual and carry-forward, and an
// employee requests work from home, sees this month's days against the cap and carried days.
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalsInbox } from "./approvals";
import { LeavePolicy } from "./leave-policy";
import { LeavePolicySettings } from "./leave-policy-settings";
import { MyLeave } from "./my-leave";

const POLICY = {
  leaveLaw: "karnataka_shops_act",
  carryForwardCapShopsAct: "45",
  carryForwardCapOsh: "30",
  encashmentRate: "higher_of_both",
  sickLeaveCode: "SL",
  sickPaidOnDischarge: true,
  maternityWeeks: 26,
  maternityWeeksTwoOrMoreChildren: 12,
  maternityWeeksAdoption: 12,
  maternityEligibilityDays: 80,
  miscarriageWeeks: 6,
  tubectomyWeeks: 2,
  pregnancyIllnessMonths: 1,
  paternityDays: 5,
  bereavementDays: 3,
  medicalBonus: "3500.00",
  medicalBonusFreeCare: false,
  wfhMonthlyCap: null,
  source: "Owner decision 2026-12-16 (items 4, 5, 21, 30; F1 to F3); provisional",
  belowMinimum: [],
  version: '"1"',
};
const AREA = (lock: unknown = null) => ({
  data: [
    {
      area: "leave_policy",
      title: "Leave policy",
      statutory: true,
      version: 0,
      effectiveFrom: null,
      source: POLICY.source,
      changedBy: null,
      changedAt: null,
      ...(lock ? { lock } : {}),
      closedThrough: "2025-12-31",
      canEdit: !lock,
      canLock: false,
      screenPath: "/hr/leave?tab=policy",
    },
  ],
});

function policyApi(over: (c: Call) => [number, unknown?] | null = () => null, lock: unknown = null) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/leave/policy" && c.method === "GET") return [200, POLICY];
    if (c.url === "/policy-settings") return [200, AREA(lock)];
    if (c.url === "/leave/year-closings" && c.method === "GET") return [200, { data: [{ year: 2025, leaveLaw: "karnataka_shops_act", closedAt: "2026-01-02T05:00:00Z", closedBy: "Hari HR" }] }];
    return [500];
  });
}

describe("LeavePolicySettings", () => {
  // Z-52b (KL-121): a policy change dated ahead, as the Effective-From header.
  it("dates a leave policy change ahead", async () => {
    const dated = { data: AREA().data.map((a) => ({ ...a, schedulable: true })) };
    const { api, calls } = policyApi((c) =>
      c.url === "/policy-settings" ? [200, dated] : c.url === "/leave/policy" && c.method === "PUT" ? [200, { ...POLICY, paternityDays: 7 }] : null,
    );
    const user = userEvent.setup();
    render(<LeavePolicySettings api={api} canManage thisYear={2026} today="2026-12-23" />);
    const section = await screen.findByRole("region", { name: /Leave policy/ });
    const days = within(section).getByLabelText("Paternity leave (working days)");
    await user.clear(days);
    await user.type(days, "7");
    await user.click(await within(section).findByRole("radio", { name: "From a later day" }));
    fireEvent.change(within(section).getByLabelText("From"), { target: { value: "2027-01-01" } });
    await user.click(within(section).getByRole("button", { name: "Save leave policy" }));
    expect((await screen.findByRole("status", { name: "Leave policy saved" })).textContent).toContain("It applies from 1 Jan 2027; today's values stay until then.");
    expect(calls.find((c) => c.method === "PUT")?.headers.get("Effective-From")).toBe("2027-01-01");
  });

  it("shows the policy with its source and the carry-forward rule, and saves a change with the minimum warnings", async () => {
    const saved = {
      ...POLICY,
      leaveLaw: "osh_code",
      maternityWeeks: 20,
      source: "Company setting",
      belowMinimum: [{ field: "maternityWeeks", minimum: "26 weeks", source: "Code on Social Security s.60(3)" }],
      version: '"2"',
    };
    const { api, calls } = policyApi((c) => (c.url === "/leave/policy" && c.method === "PUT" ? [200, saved] : null));
    const user = userEvent.setup();
    const { container } = render(<LeavePolicySettings api={api} canManage thisYear={2026} />);
    const section = await screen.findByRole("region", { name: /Leave policy/ });
    expect(section.textContent).toContain("Provisional");
    expect(section.textContent).toContain("Default set on 16 Dec 2026");
    expect(section.textContent).toContain("Carry forward up to 45 days; the rest lapses at the year's end.");
    expect(section.textContent).toContain("changes apply from 1 Jan 2026");
    expect(await axeViolations(container)).toEqual([]);
    await user.selectOptions(within(section).getByLabelText("Leave law"), "osh_code");
    const weeks = within(section).getByLabelText("Maternity leave (weeks)");
    await user.clear(weeks);
    await user.type(weeks, "20");
    await user.click(within(section).getByRole("button", { name: "Save leave policy" }));
    expect((await screen.findByRole("status", { name: "Leave policy saved" })).textContent).toContain("below the leave law's minimum");
    const put = calls.find((c) => c.method === "PUT" && c.url === "/leave/policy")!;
    expect(put.body).toMatchObject({ leaveLaw: "osh_code", maternityWeeks: 20, wfhMonthlyCap: null, sickPaidOnDischarge: true, medicalBonus: "3500.00" });
    // The request body is the values only: the API refuses unknown fields (closed body).
    for (const k of ["source", "belowMinimum", "version"]) expect(put.body as object).not.toHaveProperty(k);
    expect(put.headers.get("If-Match")).toBe('"1"');
  });

  // Z-29a (KL-141; s.64): payroll pays the policy's medical bonus unless the company provides free
  // pre-natal and post-natal care; HR records that here.
  it("records whether the company provides free maternity care, which stops the medical bonus", async () => {
    const { api, calls } = policyApi((c) => (c.url === "/leave/policy" && c.method === "PUT" ? [200, { ...POLICY, medicalBonusFreeCare: true, version: '"2"' }] : null));
    const user = userEvent.setup();
    const { container } = render(<LeavePolicySettings api={api} canManage thisYear={2026} />);
    const section = await screen.findByRole("region", { name: /Leave policy/ });
    const care = within(section).getByLabelText("Free pre-natal and post-natal care");
    expect((care as HTMLSelectElement).value).toBe("false");
    expect(within(section).getByLabelText("Maternity medical bonus (rupees)")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.selectOptions(care, "true");
    await user.click(within(section).getByRole("button", { name: "Save leave policy" }));
    await screen.findByRole("status", { name: "Leave policy saved" });
    const put = calls.find((c) => c.method === "PUT" && c.url === "/leave/policy")!;
    expect(put.body).toMatchObject({ medicalBonusFreeCare: true, medicalBonus: "3500.00" });
  });

  it("shows a value below the minimum with its source", async () => {
    const { api } = policyApi((c) =>
      c.url === "/leave/policy" && c.method === "GET"
        ? [200, { ...POLICY, paternityDays: 2, belowMinimum: [{ field: "paternityDays", minimum: "5 working days", source: "Owner decision 2026-12-16" }] }]
        : null,
    );
    render(<LeavePolicySettings api={api} canManage thisYear={2026} />);
    expect(await screen.findByText("Below the minimum of 5 working days (Default set on 16 Dec 2026)")).toBeTruthy();
  });

  it("stops changes while an org admin has locked the policy", async () => {
    const { api } = policyApi(() => null, { reason: "Agreed with the legal adviser", lockedBy: "Olga Admin", lockedAt: "2026-12-16T05:00:00Z" });
    render(<LeavePolicySettings api={api} canManage thisYear={2026} />);
    expect((await screen.findByRole("note")).textContent).toContain("Locked by Olga Admin: Agreed with the legal adviser");
    expect((screen.getByLabelText("Leave law") as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Save leave policy" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says the API's lock refusal", async () => {
    const { api } = policyApi((c) => (c.url === "/leave/policy" && c.method === "PUT" ? [409, { code: "setting_locked", title: "Locked", status: 409 }] : null));
    const user = userEvent.setup();
    render(<LeavePolicySettings api={api} canManage thisYear={2026} />);
    const section = await screen.findByRole("region", { name: /Leave policy/ });
    const pat = within(section).getByLabelText("Paternity leave (working days)");
    await user.clear(pat);
    await user.type(pat, "6");
    await user.click(within(section).getByRole("button", { name: "Save leave policy" }));
    expect((await screen.findByRole("alert")).textContent).toContain("An org admin has locked the leave policy");
  });

  it("previews the year's close, then closes it", async () => {
    const line = {
      employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" },
      leaveType: { id: "t9", code: "EL", name: "Earned leave", paid: true },
      balance: "58",
      carried: "45",
      refusedCarried: "3",
      lapsed: "10",
      encashed: "0",
    };
    const { api, calls } = policyApi((c) =>
      c.url === "/leave/year-closings" && c.method === "POST"
        ? [
            200,
            {
              year: 2025,
              leaveLaw: "karnataka_shops_act",
              closed: (c.body as { confirm: boolean }).confirm,
              closedAt: null,
              closedBy: null,
              lines: [line],
            },
          ]
        : null,
    );
    const user = userEvent.setup();
    render(<LeavePolicySettings api={api} canManage thisYear={2026} />);
    const close = await screen.findByRole("region", { name: "Close a leave year" });
    expect(within(close).getByRole("list", { name: "Closed leave years" }).textContent).toContain("2025: closed under the Karnataka");
    expect((within(close).getByRole("button", { name: "Close 2025" }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(within(close).getByRole("button", { name: "Preview" }));
    expect((await within(close).findByText(/Preview under the/)).textContent).toContain("45 days carried, 3 refused days carried beyond the cap, 10 lapsed");
    expect(within(close).getByRole("table", { name: "Leave year 2025 close" }).textContent).toContain("Asha A");
    await user.click(within(close).getByRole("button", { name: "Close 2025" }));
    expect((await screen.findByRole("status", { name: "2025 closed" })).textContent).toContain("2025 is closed");
    expect(calls.filter((c) => c.method === "POST" && c.url === "/leave/year-closings").map((c) => (c.body as { confirm: boolean }).confirm)).toEqual([false, true]);
  });

  it("says why a year can't close", async () => {
    const { api } = policyApi((c) => (c.url === "/leave/year-closings" && c.method === "POST" ? [409, { code: "pending_leave", title: "Pending", status: 409 }] : null));
    const user = userEvent.setup();
    render(<LeavePolicySettings api={api} canManage thisYear={2026} />);
    const close = await screen.findByRole("region", { name: "Close a leave year" });
    await user.click(within(close).getByRole("button", { name: "Preview" }));
    expect((await screen.findByRole("alert")).textContent).toContain("still pending");
  });

  it("is read-only without leave.manage", async () => {
    const { api } = policyApi();
    render(<LeavePolicySettings api={api} canManage={false} thisYear={2026} />);
    await screen.findByRole("region", { name: /Leave policy/ });
    expect(screen.queryByRole("button", { name: "Save leave policy" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
    expect((screen.getByLabelText("Leave law") as HTMLSelectElement).disabled).toBe(true);
  });
});

describe("leave types with accrual and carry-forward", () => {
  it("adds a monthly earned leave that carries forward to the law's cap and is encashed on exit", async () => {
    const created = {
      id: "t9",
      code: "EL",
      name: "Earned leave",
      paid: true,
      annualDays: null,
      status: "active",
      version: '"1"',
      kind: "regular",
      accrual: "monthly",
      accrualPerMonth: "1.5",
      carryForwardCap: null,
      lapseAtYearEnd: false,
      encashOnExit: true,
    };
    let types: unknown[] = [];
    const { api, calls } = routedApi((c) => {
      if (c.url === "/leave-types" && c.method === "POST") {
        types = [created];
        return [201, created];
      }
      if (c.url === "/leave-types") return [200, { data: types }];
      if (c.url === "/leave/settings") return [200, { weeklyOffDays: [6, 7], version: '"1"' }];
      if (c.url === "/leave/requests") return [200, { data: [], page: { limit: 25, nextCursor: null } }];
      return [500];
    });
    const user = userEvent.setup();
    render(<LeavePolicy api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Add leave type" }));
    const dialog = await screen.findByRole("dialog", { name: "Add leave type" });
    await user.type(within(dialog).getByLabelText("Code"), "EL");
    await user.type(within(dialog).getByLabelText("Name"), "Earned leave");
    await user.selectOptions(within(dialog).getByLabelText("How days are given"), "monthly");
    await user.type(within(dialog).getByLabelText("Days each month"), "1.5");
    await user.selectOptions(within(dialog).getByLabelText("At the year's end"), "law");
    await user.click(within(dialog).getByLabelText("Pay the balance on exit (earned leave)"));
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    expect((await screen.findByRole("table", { name: "Leave types" })).textContent).toContain("1.5 days a month; carries forward up to the leave law's cap");
    const post = calls.find((c) => c.method === "POST" && c.url === "/leave-types")!;
    expect(post.body).toMatchObject({ code: "EL", paid: true, kind: "regular", accrual: "monthly", accrualPerMonth: "1.5", carryForwardCap: null, lapseAtYearEnd: false, encashOnExit: true });
  });

  it("adds a maternity type that takes its weeks from the policy", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/leave-types" && c.method === "POST") return [201, { ...(c.body as object), id: "t8", status: "active", version: '"1"', annualDays: null, accrualPerMonth: null, carryForwardCap: null }];
      if (c.url === "/leave-types") return [200, { data: [] }];
      if (c.url === "/leave/settings") return [200, { weeklyOffDays: [6, 7], version: '"1"' }];
      if (c.url === "/leave/requests") return [200, { data: [], page: { limit: 25, nextCursor: null } }];
      return [500];
    });
    const user = userEvent.setup();
    render(<LeavePolicy api={api} canManage />);
    await user.click(await screen.findByRole("button", { name: "Add leave type" }));
    const dialog = await screen.findByRole("dialog", { name: "Add leave type" });
    await user.type(within(dialog).getByLabelText("Code"), "ML");
    await user.type(within(dialog).getByLabelText("Name"), "Maternity leave");
    await user.selectOptions(within(dialog).getByLabelText(/^Kind/), "maternity");
    expect(within(dialog).queryByLabelText("How days are given")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    await screen.findByRole("status", { name: "Leave type added" });
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ code: "ML", paid: true, kind: "maternity", accrual: "none", annualDays: null, lapseAtYearEnd: true, encashOnExit: false });
  });
});

const wfh = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  startDate: "2027-03-03",
  endDate: "2027-03-05",
  days: 3,
  reason: "Plumber visit",
  status: "approved",
  approvalRequestId: "ap7",
  decisionComment: null,
  createdAt: "2027-02-20T10:00:00Z",
  ...over,
});

function myApi(over: (c: Call) => [number, unknown?] | null = () => null, cap: number | null = 4) {
  return routedApi((c) => {
    const o = over(c);
    if (o) return o;
    if (c.url === "/me/work-from-home" && c.method === "GET") return [200, { data: [wfh("w1"), wfh("w2", { startDate: "2027-03-10", endDate: "2027-03-10", days: 1, status: "pending" })], monthlyCap: cap }];
    if (c.url === "/me/leave/balances")
      return [
        200,
        {
          year: 2027,
          data: [
            {
              leaveType: { id: "t9", code: "EL", name: "Earned leave", paid: true },
              year: 2027,
              allowance: "4.5",
              carriedForward: "33",
              adjusted: "0",
              taken: "0",
              pending: "0",
              available: "37.5",
            },
          ],
        },
      ];
    if (c.url === "/me/leave/requests") return [200, { data: [], page: { limit: 100, nextCursor: null } }];
    if (c.url === "/leave-types") return [200, { data: [] }];
    return [500];
  });
}

describe("work from home and carried days", () => {
  it("shows the days carried forward and this month's work from home against the cap", async () => {
    const { api } = myApi();
    const { container } = render(<MyLeave api={api} today="2027-03-20" />);
    expect((await screen.findByRole("list", { name: "Balances for 2027" })).textContent).toContain("33 days carried forward from last year");
    const section = screen.getByRole("region", { name: "Work from home" });
    expect(section.textContent).toContain("This month: 4 of 4 days");
    expect(within(section).getByRole("table", { name: "Work from home" }).textContent).toContain("Plumber visit");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("requests work from home and says the cap's refusal", async () => {
    let n = 0;
    const { api, calls } = myApi((c) =>
      c.url === "/me/work-from-home" && c.method === "POST" ? (n++ === 0 ? [409, { code: "wfh_cap_reached", title: "Cap", status: 409 }] : [201, wfh("w3", { status: "pending", startDate: "2027-03-24", endDate: "2027-03-24", days: 1 })]) : null,
    );
    const user = userEvent.setup();
    render(<MyLeave api={api} today="2027-03-20" />);
    await user.click(await screen.findByRole("button", { name: "Request WFH" }));
    const dialog = await screen.findByRole("dialog", { name: "Request work from home" });
    await user.clear(within(dialog).getByLabelText("From"));
    await user.type(within(dialog).getByLabelText("From"), "2027-03-24");
    await user.type(within(dialog).getByLabelText("Reason"), "Internet installation");
    await user.click(within(dialog).getByRole("button", { name: "Request" }));
    expect((await within(dialog).findByText(/monthly limit/)).textContent).toContain("monthly limit");
    await user.click(within(dialog).getByRole("button", { name: "Request" }));
    expect((await screen.findByRole("status", { name: "Work from home requested" })).textContent).toContain("is waiting for approval");
    expect(calls.filter((c) => c.method === "POST" && c.url === "/me/work-from-home")[0]!.body).toEqual({ startDate: "2027-03-24", endDate: "2027-03-24", reason: "Internet installation" });
  });

  it("cancels a pending request", async () => {
    const { api, calls } = myApi((c) => (c.url === "/me/work-from-home/w2/cancel" ? [200, wfh("w2", { status: "cancelled" })] : null));
    const user = userEvent.setup();
    render(<MyLeave api={api} today="2027-03-05" />);
    await user.click(await screen.findByRole("button", { name: "Cancel work from home for Wed 10 Mar" }));
    expect((await screen.findByRole("status", { name: "Work from home cancelled" })).textContent).toContain("is cancelled");
    expect(calls.some((c) => c.method === "POST" && c.url === "/me/work-from-home/w2/cancel")).toBe(true);
  });

  it("asks for the maternity facts and names the unpaid type beyond the balance", async () => {
    const ML = { id: "t8", code: "ML", name: "Maternity leave", paid: true, annualDays: null, status: "active", version: '"1"', kind: "maternity", accrual: "none", accrualPerMonth: null, carryForwardCap: null, lapseAtYearEnd: true, encashOnExit: false };
    const LWP = { ...ML, id: "t7", code: "LWP", name: "Leave without pay", paid: false, kind: "unpaid" };
    const { api, calls } = myApi((c) => {
      if (c.url === "/leave-types") return [200, { data: [ML, LWP] }];
      if (c.url === "/me/leave/day-count") return [200, { days: "130", excluded: [] }];
      if (c.url === "/me/leave/requests" && c.method === "POST") return [409, { code: "maternity_not_eligible", title: "Not eligible", status: 409 }];
      return null;
    });
    const user = userEvent.setup();
    render(<MyLeave api={api} today="2027-03-20" />);
    await user.click(await screen.findByRole("button", { name: "Apply leave" }));
    const dialog = await screen.findByRole("dialog", { name: "Apply leave" });
    expect(await within(dialog).findByText(/runs in calendar days/)).toBeTruthy();
    await user.type(within(dialog).getByLabelText("Expected delivery date"), "2027-04-01");
    await user.clear(within(dialog).getByLabelText("Surviving children"));
    await user.type(within(dialog).getByLabelText("Surviving children"), "1");
    await user.click(within(dialog).getByRole("button", { name: "Submit request" }));
    expect((await within(dialog).findByText(/days worked that the leave policy sets/)).textContent).toBeTruthy();
    expect(calls.find((c) => c.method === "POST" && c.url === "/me/leave/requests")!.body).toMatchObject({
      leaveTypeId: "t8",
      maternityCase: "birth",
      survivingChildren: 1,
      expectedDeliveryDate: "2027-04-01",
    });
  });
});

describe("work from home in the approvals inbox", () => {
  it("shows the dates before the manager decides", async () => {
    const approval = {
      id: "ap7",
      requestType: "wfh.request",
      subjectId: "w1",
      status: "pending",
      requestedBy: { id: "u1", displayName: "Asha A" },
      submittedAt: "2027-02-20T10:00:00Z",
      decidedAt: null,
      steps: [{ id: "s1", stepNumber: 1, status: "pending", approver: { id: "u2", displayName: "Manager" }, decidedAt: null, comment: null }],
    };
    const { api } = routedApi((c) => {
      if (c.url === "/approvals/inbox") return [200, { data: [approval], page: { limit: 50, nextCursor: null } }];
      if (c.url === "/leave/work-from-home/w1") return [200, wfh("w1", { status: "pending" })];
      return [500];
    });
    const user = userEvent.setup();
    render(<ApprovalsInbox api={api} timeZone="Asia/Kolkata" />);
    await user.click(await screen.findByRole("button", { name: /^Work from home/ }));
    expect((await screen.findByText(/Work from home · Wed 3 – Fri 5 Mar/)).textContent).toContain("3 days");
    expect(screen.getByRole("button", { name: "Approve Asha A's work from home for Wed 3 – Fri 5 Mar" })).toBeTruthy();
  });
});
