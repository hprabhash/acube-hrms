// Z-40c1 (owner decision D-24 (6); KL-96): a manager's team reports of leave, attendance and timesheet
// hours for their current direct reports, with a period and no branch or department filters.
// Fictional data only.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { TeamReports } from "./team-reports";
import type { AttendanceReport, LeaveReport, TimesheetReport } from "./reports-client";

const LEAVE: LeaveReport = {
  crowding: { thresholdPercent: 25, branches: [] },
  from: "2026-12-01",
  to: "2026-12-23",
  rows: [{ leaveType: { id: "t1", code: "CL", name: "Casual leave", paid: true }, approvedDays: 3, approvedRequests: 2, pendingRequests: 1, people: 2 }],
};
const ATTENDANCE: AttendanceReport = {
  from: "2026-12-01",
  to: "2026-12-23",
  rows: [{ branch: { id: "b1", name: "Chennai head office" }, department: { id: "d1", name: "Engineering" }, people: 2, daysPresent: 31 }],
};
const HOURS: TimesheetReport = {
  from: "2026-12-01",
  to: "2026-12-23",
  rows: [{ client: { id: "c1", code: "NM", name: "Northwind Mills" }, project: { id: "p1", code: "NM-ERP", name: "ERP rollout" }, approvedHours: 64, awaitingHours: 8, people: 2 }],
};

function api() {
  return routedApi((c) => {
    if (c.url === "/team/reports/leave") return [200, LEAVE];
    if (c.url === "/team/reports/attendance") return [200, ATTENDANCE];
    if (c.url === "/team/reports/timesheet-hours") return [200, HOURS];
    return [404];
  });
}

describe("team reports", () => {
  it("shows the team's leave for the month so far and asks the team routes for the period", async () => {
    const { api: a, calls } = api();
    const { container } = render(<TeamReports api={a} today="2026-12-23" />);
    expect(await screen.findByRole("table", { name: "Leave by type" })).toBeTruthy();
    expect(screen.getByText("Casual leave")).toBeTruthy();
    expect(screen.queryByLabelText("Branch")).toBeNull();
    expect(calls.find((c) => c.url === "/team/reports/leave")?.search).toBe("?from=2026-12-01&to=2026-12-23");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("switches to attendance and timesheet hours, and checks the period", async () => {
    const { api: a } = api();
    render(<TeamReports api={a} today="2026-12-23" />);
    await userEvent.click(screen.getByRole("button", { name: "Attendance" }));
    expect(await screen.findByRole("table", { name: "Attendance by branch and department" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Timesheet hours" }));
    expect(await screen.findByRole("table", { name: "Timesheet hours by project" })).toBeTruthy();
    expect(screen.getByText("ERP rollout")).toBeTruthy();
    expect(screen.getByText("8 h")).toBeTruthy();
    await userEvent.clear(screen.getByLabelText("From"));
    await userEvent.type(screen.getByLabelText("From"), "2027-01-10");
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
