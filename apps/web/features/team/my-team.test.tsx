// The manager's team view (D-01, Z-11; KL-80): a reporting manager's current direct reports in a
// limited view, one report's card, their leave balances and their month of attendance, against
// the fake API. No pay, bank, tax, statutory, Aadhaar, personal contact or document field.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyTeamList, TeamMemberDetail } from "./my-team";

const ravi = {
  id: "e2",
  employeeCode: "ATS-000002",
  displayName: "Ravi Kumar",
  jobTitle: "Software Engineer",
  department: "Engineering",
  branch: "Head office A",
  workEmail: "ravi@tenant-a.example",
  workPhone: "+91 98450 00001",
  joiningDate: "2026-03-01",
  status: "active",
};
const meena = { ...ravi, id: "e3", employeeCode: "ATS-000003", displayName: "Meena S", jobTitle: "QA Engineer", workEmail: null, workPhone: null, status: "probation" };
const balance = {
  leaveType: { id: "lt1", code: "CL", name: "Casual leave" },
  year: 2026,
  allowance: "12",
  carriedForward: "0",
  adjusted: "0",
  taken: "3",
  pending: "0",
  available: "9",
};
const day = (date: string, kind: string, over: Record<string, unknown> = {}) => ({
  date,
  kind,
  punches: [],
  firstIn: null,
  lastOut: null,
  workedMinutes: 0,
  leave: null,
  holiday: null,
  correction: null,
  shift: null,
  marks: [],
  workFromHome: null,
  flag: null,
  ...over,
});

describe("MyTeamList", () => {
  it("lists the direct reports, each linking to their card", async () => {
    const { api, calls } = routedApi(() => [200, { data: [ravi, meena] }]);
    const { container } = render(<MyTeamList api={api} />);
    const table = await screen.findByRole("table", { name: "My team" });
    expect(calls.map((c) => c.url)).toEqual(["/team/members"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole("link", { name: "Ravi Kumar" }).getAttribute("href")).toBe("/team/members/e2");
    expect(rows[0]!.textContent).toContain("ATS-000002");
    expect(rows[0]!.textContent).toContain("Software Engineer");
    expect(rows[0]!.textContent).toContain("Engineering");
    expect(rows[0]!.textContent).toContain("Head office A");
    expect(rows[0]!.textContent).toContain("Active");
    expect(rows[0]!.textContent).toContain("1 Mar 2026");
    expect(rows[1]!.textContent).toContain("Probation");
    // Initials stand in for a photo: the system holds none.
    expect(rows[0]!.textContent).toContain("RK");
    expect(screen.getByText("2 people report to you")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says so when no one reports to the caller", async () => {
    const { api } = routedApi(() => [200, { data: [] }]);
    render(<MyTeamList api={api} />);
    expect(await screen.findByText("No one reports to you")).toBeTruthy();
  });

  it("shows a failure with a retry", async () => {
    const { api } = routedApi(() => [500, { type: "/problems/internal-error", title: "x", status: 500, code: "internal_error" }]);
    render(<MyTeamList api={api} />);
    expect(await screen.findByRole("button", { name: /try again/i })).toBeTruthy();
  });
});

describe("TeamMemberDetail", () => {
  it("shows the report's card, leave balances and this month's attendance", async () => {
    const { api, calls } = routedApi((c) => {
      if (c.url === "/team/members/e2") return [200, ravi];
      if (c.url === "/employees/e2/leave/balances") return [200, { data: [balance] }];
      if (c.url === "/employees/e2/attendance/days") return [200, { month: "2026-12", lateDays: 1, data: [day("2026-12-01", "worked", { workedMinutes: 540, marks: ["late"] }), day("2026-12-02", "leave")] }];
      return [404, { type: "/problems/not-found", title: "Not found", status: 404, code: "not_found" }];
    });
    const { container } = render(<TeamMemberDetail api={api} employeeId="e2" today="2026-12-20" timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("heading", { name: "Ravi Kumar" })).toBeTruthy();
    const card = screen.getByRole("region", { name: "Ravi Kumar" });
    for (const t of ["ATS-000002", "Software Engineer", "Engineering", "Head office A", "ravi@tenant-a.example", "+91 98450 00001", "1 Mar 2026", "Active"])
      expect(card.textContent).toContain(t);
    const balances = await screen.findByRole("list", { name: "Leave balances, 2026" });
    expect(balances.textContent).toContain("Casual leave");
    expect(balances.textContent).toContain("9 of 12 days left");
    const month = await screen.findByRole("list", { name: "This month" });
    // MonthStats wears the export's labels (UX-C-025): "Days worked" is now "Days present".
    expect(month.textContent).toContain("Days present1");
    expect(calls.find((c) => c.url === "/employees/e2/leave/balances")?.search).toBe("?year=2026");
    expect(calls.find((c) => c.url === "/employees/e2/attendance/days")?.search).toBe("?month=2026-12");
    expect(screen.getByRole("link", { name: "Back to My team" }).getAttribute("href")).toBe("/team/members");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("says the person is not on the team when the API answers 404", async () => {
    const { api } = routedApi(() => [404, { type: "/problems/not-found", title: "Not found", status: 404, code: "not_found" }]);
    render(<TeamMemberDetail api={api} employeeId="e9" today="2026-12-20" timeZone="Asia/Kolkata" />);
    expect(await screen.findByText("This person is not on your team")).toBeTruthy();
  });

  it("keeps the card when the balances fail, with their own retry", async () => {
    const { api } = routedApi((c) => {
      if (c.url === "/team/members/e2") return [200, ravi];
      if (c.url === "/employees/e2/attendance/days") return [200, { month: "2026-12", lateDays: 0, data: [] }];
      // Z-41c1 added the member's skills to this page; they load, so the only retry is the balances'.
      if (c.url === "/employees/e2/skills") return [200, { employeeId: "e2", skills: [], certifications: [], canEdit: false, canEndorse: true, canVerify: false }];
      return [500, { type: "/problems/internal-error", title: "x", status: 500, code: "internal_error" }];
    });
    render(<TeamMemberDetail api={api} employeeId="e2" today="2026-12-20" timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("heading", { name: "Ravi Kumar" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: /try again/i })).toBeTruthy();
  });
});
