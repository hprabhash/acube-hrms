// Z-40d2 (owner decision D-24 (8)): a report's count opens the people behind it, as the API lists them
// within the viewer's scope. Saved reports show the counts only. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { HeadcountResult, Reports } from "./reports";
import type { HeadcountReport, LeaveReport, MovementReport } from "./reports-client";

const HEADCOUNT: HeadcountReport = {
  on: "2026-12-23",
  total: 2,
  active: 2,
  rows: [{ branch: { id: "b1", name: "Head office A" }, department: { id: "d1", name: "Engineering" }, total: 2, active: 2 }],
};
const MOVEMENT: MovementReport = {
  from: "2026-11-01", to: "2026-11-30", opening: 10, closing: 11, joiners: 1, leavers: 0, voluntaryLeavers: 0, involuntaryLeavers: 0, attritionPercent: "0.00",
  rolling12: { from: "2025-12-01", to: "2026-11-30", opening: 9, closing: 11, leavers: 1, voluntaryLeavers: 1, involuntaryLeavers: 0, attritionPercent: "10.00" },
  months: [{ month: "2026-11", opening: 10, closing: 11, joiners: 1, leavers: 0, voluntaryLeavers: 0, involuntaryLeavers: 0, attritionPercent: "0.00" }],
};
const LEAVE: LeaveReport = {
  crowding: { thresholdPercent: 25, branches: [] },
  from: "2026-01-01", to: "2026-12-23",
  rows: [{ leaveType: { id: "t1", code: "CL", name: "Casual leave", paid: true }, approvedDays: 3, approvedRequests: 2, pendingRequests: 0, people: 1 }],
};
const person = (code: string, name: string, days: number | null = null) => ({
  employee: { id: code, employeeCode: code, displayName: name },
  branch: { id: "b1", name: "Head office A" }, department: { id: "d1", name: "Engineering" },
  joiningDate: "2026-01-05", exitDate: null, days,
});

function api() {
  return routedApi((c) => {
    if (c.url === "/branches" || c.url === "/departments") return [200, { data: [] }];
    if (c.url === "/reports/headcount") return [200, HEADCOUNT];
    if (c.url === "/reports/movement") return [200, MOVEMENT];
    if (c.url === "/reports/leave") return [200, LEAVE];
    if (c.url === "/reports/people") {
      const q = new URLSearchParams(c.search);
      const rows = q.get("report") === "leave" ? [person("ATS-000002", "Ravi Kumar", 3)] : q.get("report") === "movement" ? [person("ATS-000003", "Mani Iyer")] : [person("ATS-000001", "Asha Rao"), person("ATS-000002", "Ravi Kumar")];
      return [200, { report: q.get("report"), from: q.get("from") ?? q.get("to"), to: q.get("to"), rows }];
    }
    return [404];
  });
}
const asked = (calls: { url: string; search: string }[]) =>
  new URLSearchParams(calls.filter((c) => c.url === "/reports/people").at(-1)?.search);

describe("drill-down", () => {
  it("opens the people behind a headcount row, asking for that row", async () => {
    const { api: a, calls } = api();
    const { container } = render(<Reports api={a} today="2026-12-23" available={["headcount", "movement", "leave"]} />);
    await userEvent.click(await screen.findByRole("button", { name: /show who: Head office A, Engineering$/ }));
    const dialog = await screen.findByRole("dialog", { name: "Head office A, Engineering" });
    expect(await within(dialog).findByText("Asha Rao")).toBeTruthy();
    expect(within(dialog).getByText("Ravi Kumar")).toBeTruthy();
    const q = asked(calls);
    expect([q.get("report"), q.get("to"), q.get("rowBranchId"), q.get("rowDepartmentId")]).toEqual(["headcount", "2026-12-23", "b1", "d1"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("opens a month's joiners and a leave type's people with their days", async () => {
    const { api: a, calls } = api();
    render(<Reports api={a} today="2026-12-23" available={["headcount", "movement", "leave"]} />);
    await userEvent.click(screen.getByRole("button", { name: "Joiners and leavers" }));
    await userEvent.click(await screen.findByRole("button", { name: /show who: Joiners, Nov 2026$/ }));
    expect(await screen.findByText("Mani Iyer")).toBeTruthy();
    let q = asked(calls);
    expect([q.get("report"), q.get("kind"), q.get("month")]).toEqual(["movement", "joiners", "2026-11"]);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Leave" }));
    await userEvent.click(await screen.findByRole("button", { name: /show who: Casual leave$/ }));
    const dialog = await screen.findByRole("dialog", { name: "Casual leave" });
    expect(await within(dialog).findByText("Ravi Kumar")).toBeTruthy();
    expect(within(dialog).getByText("3 days")).toBeTruthy();
    q = asked(calls);
    expect([q.get("report"), q.get("leaveTypeId")]).toEqual(["leave", "t1"]);
  });

  it("shows counts only where there is no drill-down, as in a saved report", () => {
    render(<HeadcountResult r={HEADCOUNT} />);
    expect(screen.queryByRole("button", { name: /show who/ })).toBeNull();
  });
});
