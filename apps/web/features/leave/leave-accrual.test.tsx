// Z-30d (KL-125; owner decision D-20 (5), (6)): HR decides whether leave dated ahead may use what will
// have accrued by its start, and whether someone joining during the year gets a share of a yearly
// type's days; both are on by default and saved with the leave policy.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { LeavePolicySettings } from "./leave-policy-settings";

const POLICY = {
  leaveLaw: "karnataka_shops_act", carryForwardCapShopsAct: "45", carryForwardCapOsh: "30", encashmentRate: "higher_of_both", sickLeaveCode: "SL",
  sickPaidOnDischarge: true, maternityWeeks: 26, maternityWeeksTwoOrMoreChildren: 12, maternityWeeksAdoption: 12, maternityEligibilityDays: 80,
  miscarriageWeeks: 6, tubectomyWeeks: 2, pregnancyIllnessMonths: 1, paternityDays: 5, bereavementDays: 3, medicalBonus: "3500.00",
  medicalBonusFreeCare: false, wfhMonthlyCap: null, compOffEnabled: true, compOffFullDayMinutes: 480, compOffHalfDayMinutes: 240, compOffExpiryDays: 90,
  advanceAccrual: true, prorateJoiners: true,
  source: "Owner decision", belowMinimum: [], version: '"1"',
};

describe("Leave accrual settings", () => {
  it("shows both rules on and saves a change", async () => {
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
    const group = within(section).getByRole("group", { name: "Accrual" });
    const advance = within(group).getByLabelText("Leave dated ahead") as HTMLSelectElement;
    const joiners = within(group).getByLabelText("Joiners during the year") as HTMLSelectElement;
    expect(advance.value).toBe("true");
    expect(joiners.value).toBe("true");
    expect(within(group).getByRole("option", { name: "May use what will have accrued by its start" })).toBeTruthy();
    expect(within(group).getByRole("option", { name: "Get yearly days for the months left, to the nearest half day" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    await user.selectOptions(joiners, "false");
    await user.click(within(section).getByRole("button", { name: "Save leave policy" }));
    await screen.findByRole("status", { name: "Leave policy saved" });
    const put = f.calls.find((c) => c.method === "PUT")!;
    expect(put.body).toMatchObject({ advanceAccrual: true, prorateJoiners: false });
  });
});
