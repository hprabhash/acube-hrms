// Z-92c (owner decision D-43; KL-122; provisional): leave encashment on request. In December the
// employee asks to encash earned days up to what the company allows and may cancel a pending ask;
// HR approves or rejects on Leave policy › Encashment requests; the company's limit is set on the
// leave policy (empty: the days above the carry-forward cap). Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { routedApi } from "@/lib/fake-api";
import { EncashmentRequests, MyEncashment } from "./encashment";
import { LeavePolicySettings } from "./leave-policy-settings";

const el = { id: "lt-el", code: "EL", name: "Earned leave", paid: true };
const asha = { id: "e-asha", employeeCode: "ATS-000001", displayName: "Asha A" };
const request = (id: string, status: string, days = "5") => ({
  id, employee: asha, leaveType: el, year: 2026, days, reason: null, status, decisionComment: null, decidedAt: null, createdAt: "2026-12-02T05:30:00Z",
});

describe("asking to encash leave (Z-92c)", () => {
  it("offers what may be asked in December, asks, and cancels a pending ask", async () => {
    const user = userEvent.setup();
    let asked = false;
    let cancelled = false;
    const f = routedApi((c) => {
      if (c.url === "/me/leave/encashments" && c.method === "GET")
        return [200, {
          year: 2026, open: true, opensOn: "2026-12-01",
          data: asked ? [request("r1", cancelled ? "cancelled" : "pending")] : [],
          options: [{ leaveType: el, available: "50", limit: "40", mayAsk: asked && !cancelled ? "35" : "40" }],
        }];
      if (c.url === "/me/leave/encashments" && c.method === "POST") {
        asked = true;
        return [201, request("r1", "pending")];
      }
      if (c.url === "/me/leave/encashments/r1/cancel") {
        cancelled = true;
        return [200, request("r1", "cancelled")];
      }
      return [404];
    });
    const { container } = render(<MyEncashment api={f.api} />);
    const card = await screen.findByRole("region", { name: "Encash leave" });
    expect(within(card).getByText(/HR approves it, and payroll pays it with your next monthly salary/)).toBeTruthy();
    const row = within(card).getByRole("row", { name: /Earned leave/ });
    expect(row.textContent).toContain("50");
    expect(row.textContent).toContain("40");
    expect(await axeViolations(container)).toEqual([]);
    await user.type(within(card).getByLabelText("Days to encash"), "5");
    await user.click(within(card).getByRole("button", { name: "Ask to encash" }));
    // Outcomes are toasts (D-68): the title names it, the sentence says what happened.
    expect((await screen.findByRole("status", { name: "Encashment requested" })).textContent).toContain("You asked to encash 5 days of Earned leave. HR will decide.");
    const post = f.calls.find((c) => c.method === "POST" && c.url === "/me/leave/encashments")!;
    expect(post.body).toEqual({ leaveTypeId: "lt-el", days: "5" });
    await user.click(await within(card).findByRole("button", { name: "Cancel the request for 5 days of Earned leave" }));
    expect((await screen.findByRole("status", { name: "Request cancelled" })).textContent).toContain("Your request is cancelled.");
  });

  it("explains a refusal", async () => {
    const user = userEvent.setup();
    const f = routedApi((c) => {
      if (c.url === "/me/leave/encashments" && c.method === "GET")
        return [200, { year: 2026, open: true, opensOn: "2026-12-01", data: [], options: [{ leaveType: el, available: "50", limit: "40", mayAsk: "40" }] }];
      if (c.method === "POST") return [422, { status: 422, code: "validation_failed", errors: [{ pointer: "/days", code: "over_limit", message: "x" }] }];
      return [404];
    });
    render(<MyEncashment api={f.api} />);
    const card = await screen.findByRole("region", { name: "Encash leave" });
    await user.type(within(card).getByLabelText("Days to encash"), "41");
    await user.click(within(card).getByRole("button", { name: "Ask to encash" }));
    expect(await within(card).findByText("That is more than you may ask to encash of this leave type.")).toBeTruthy();
  });

  it("shows nothing outside December when nothing was asked", async () => {
    const f = routedApi((c) =>
      c.url === "/me/leave/encashments" ? [200, { year: 2026, open: false, opensOn: "2026-12-01", data: [], options: [] }] : [404],
    );
    const { container } = render(<MyEncashment api={f.api} />);
    await new Promise((r) => setTimeout(r, 30));
    expect(f.calls.some((c) => c.url === "/me/leave/encashments")).toBe(true);
    expect(container.textContent).toBe("");
  });
});

describe("HR deciding encashment requests (Z-92c)", () => {
  it("approves one and rejects another with a reason", async () => {
    const user = userEvent.setup();
    const decided: Record<string, string> = {};
    const f = routedApi((c) => {
      if (c.url === "/leave/encashments")
        return [200, {
          year: 2026,
          data: [
            { ...request("r1", decided.r1 ?? "pending"), canDecide: true },
            { ...request("r2", decided.r2 ?? "pending", "2.5"), canDecide: true },
          ],
        }];
      const m = /^\/leave\/encashments\/(r\d)\/decision$/.exec(c.url);
      if (m) {
        const d = (c.body as { decision: string }).decision;
        const id = m[1]!;
        decided[id] = d === "approve" ? "approved" : "rejected";
        return [200, request(id, decided[id])];
      }
      return [404];
    });
    const { container } = render(<EncashmentRequests api={f.api} />);
    const table = await screen.findByRole("table", { name: "Leave encashment requests" });
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(within(table).getByRole("button", { name: "Approve 5 days of Earned leave for Asha A" }));
    expect((await screen.findByRole("status", { name: "Encashment approved" })).textContent).toContain("Approved. Payroll pays it with the next monthly run.");
    expect(f.calls.find((c) => c.url === "/leave/encashments/r1/decision")!.body).toEqual({ decision: "approve" });
    await user.click(within(table).getByRole("button", { name: "Reject 2.5 days of Earned leave for Asha A" }));
    const dialog = await screen.findByRole("dialog", { name: "Reject the request" });
    await user.type(within(dialog).getByLabelText("Reason (optional)"), "Please take the days");
    await user.click(within(dialog).getByRole("button", { name: "Reject" }));
    expect((await screen.findByRole("status", { name: "Encashment rejected" })).textContent).toContain("Rejected. The days stay in the balance.");
    expect(f.calls.find((c) => c.url === "/leave/encashments/r2/decision")!.body).toEqual({ decision: "reject", comment: "Please take the days" });
  });
});

describe("the company's limit on the leave policy (Z-92c)", () => {
  it("saves a limit, and empty for the days above the cap", async () => {
    const user = userEvent.setup();
    const POLICY = {
      leaveLaw: "karnataka_shops_act", carryForwardCapShopsAct: "45", carryForwardCapOsh: "30", encashmentRate: "higher_of_both", sickLeaveCode: "SL",
      sickPaidOnDischarge: true, maternityWeeks: 26, maternityWeeksTwoOrMoreChildren: 12, maternityWeeksAdoption: 12, maternityEligibilityDays: 80,
      miscarriageWeeks: 6, tubectomyWeeks: 2, pregnancyIllnessMonths: 1, paternityDays: 5, bereavementDays: 3, medicalBonus: "3500.00",
      medicalBonusFreeCare: false, wfhMonthlyCap: null, encashRequestLimit: null, compOffEnabled: true, compOffFullDayMinutes: 480, compOffHalfDayMinutes: 240,
      compOffExpiryDays: 90, advanceAccrual: true, prorateJoiners: true, optionalHolidayLimit: 2, source: "Owner decision", belowMinimum: [], version: '"1"',
    };
    const f = routedApi((c) => {
      if (c.url === "/leave/policy" && c.method === "GET") return [200, POLICY];
      if (c.url === "/leave/policy" && c.method === "PUT") return [200, { ...POLICY, ...(c.body as object), version: '"2"' }];
      if (c.url === "/policy-settings") return [200, { data: [] }];
      if (c.url === "/leave/year-closings") return [200, { data: [] }];
      return [500];
    });
    render(<LeavePolicySettings api={f.api} canManage thisYear={2026} />);
    const section = await screen.findByRole("region", { name: /Leave policy/ });
    const field = within(section).getByLabelText(/Leave an employee may ask to encash in December/) as HTMLInputElement;
    expect(field.value).toBe("");
    expect(within(section).getByText(/Empty: the days above the carry-forward cap/)).toBeTruthy();
    await user.type(field, "8");
    await user.click(within(section).getByRole("button", { name: "Save leave policy" }));
    await screen.findByRole("status", { name: "Leave policy saved" });
    expect(f.calls.find((c) => c.method === "PUT")!.body).toMatchObject({ encashRequestLimit: "8" });
  });
});
