// IMP-420 (live design session, 2026-12-29): on My leave the maternity benefits open on request, the
// decision is not said twice, and an empty list is one line. Fictional data.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyLeave } from "./my-leave";

const request = (id: string, decisionComment: string | null) => ({
  id, employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" }, leaveType: { id: "CL", code: "CL", name: "Casual leave", paid: true },
  startDate: "2026-11-12", endDate: "2026-11-13", startHalf: false, endHalf: false, days: "2", reason: "Family function", status: "approved",
  approvalRequestId: `ap-${id}`, decisionComment, createdAt: "2026-11-01T05:00:00Z", documents: [], certificateMissing: false,
});
const benefits = {
  maternityWeeks: 26, maternityWeeksTwoOrMoreChildren: 12, maternityWeeksAdoption: 12, maternityEligibilityDays: 80, miscarriageWeeks: 6,
  tubectomyWeeks: 2, pregnancyIllnessMonths: 1, medicalBonusPaid: true, medicalBonus: "3500.00", source: "x",
};
const page = () => {
  const { api } = routedApi((c) => {
    if (c.url === "/me/leave/balances") return [200, { data: [] }];
    if (c.url === "/me/leave/requests") return [200, { data: [request("r1", "Approved"), request("r2", "Enjoy the wedding")], page: { nextCursor: null } }];
    if (c.url === "/me/work-from-home") return [200, { monthlyCap: 4, data: [], page: { nextCursor: null } }];
    if (c.url === "/me/maternity-benefits") return [200, benefits];
    return [500];
  });
  return render(<MyLeave api={api} today="2026-12-29" />);
};

describe("My leave (IMP-420)", () => {
  it("folds the maternity benefits, after the holidays and the team", async () => {
    const { container } = page();
    const card = await screen.findByRole("region", { name: "Maternity benefits" });
    const fold = (await within(card).findByText(/26 weeks/)).closest("details");
    expect(fold).not.toBeNull();
    expect(fold!.open).toBe(false);
    expect(within(card).getByText("See the benefits").tagName).toBe("SUMMARY");
    const aside = screen.getByRole("complementary", { name: "Holidays and your team" });
    expect(aside.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("shows a decision's comment unless it only repeats the status", async () => {
    page();
    const table = await screen.findByRole("table", { name: "My requests" });
    expect(await within(table).findByText("Enjoy the wedding")).toBeTruthy();
    expect(within(table).getAllByText("Approved")).toHaveLength(2); // one status on each row
  });

  it("says in one line that no work from home was requested", async () => {
    page();
    const line = await screen.findByText("No work from home requested");
    expect(line.closest("[data-empty-line]")).not.toBeNull();
  });
});
