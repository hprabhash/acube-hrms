// People overview logic (03-01; IMP-072): periods and totals over the report endpoints'
// rows. Pure functions; the counting rules are the reports' own (IMP-070).
import { describe, expect, it } from "vitest";
import {
  attendanceRate,
  branchStats,
  deltaTone,
  departmentTotals,
  leaveShares,
  leaveTotals,
  monthToDate,
  onLeaveByBranch,
  pendingByType,
  pendingDetail,
  yearToDate12,
} from "./overview-logic";

const b = (id: string, name: string) => ({ id, name });
const hq = b("b1", "Chennai head office");
const cbe = b("b2", "Coimbatore");
const eng = b("d1", "Engineering");
const qa = b("d2", "Quality Assurance");

describe("periods", () => {
  it("month to date runs from the 1st to today", () => {
    expect(monthToDate("2026-12-12")).toEqual({
      from: "2026-12-01",
      to: "2026-12-12",
    });
    expect(monthToDate("2026-03-01")).toEqual({
      from: "2026-03-01",
      to: "2026-03-01",
    });
  });
  it("the last twelve months are 365 days ending today", () => {
    expect(yearToDate12("2026-12-12")).toEqual({
      from: "2025-12-13",
      to: "2026-12-12",
    });
    // Across 29 Feb 2028 the 365 days start a day later in the calendar.
    expect(yearToDate12("2028-03-01")).toEqual({
      from: "2027-03-03",
      to: "2028-03-01",
    });
  });
});

describe("departmentTotals", () => {
  it("adds each department across branches, largest first, with no department last", () => {
    const rows = [
      { branch: hq, department: eng, total: 6, active: 6 },
      { branch: cbe, department: qa, total: 4, active: 4 },
      { branch: cbe, department: eng, total: 2, active: 2 },
      { branch: hq, department: null, total: 9, active: 9 },
    ];
    expect(departmentTotals(rows)).toEqual([
      { name: "Engineering", total: 8 },
      { name: "Quality Assurance", total: 4 },
      { name: "Not recorded", total: 9 },
    ]);
  });
});

describe("attendanceRate", () => {
  it("is a whole percent, or null with nobody to count", () => {
    expect(attendanceRate(179, 214)).toBe(84);
    expect(attendanceRate(0, 0)).toBeNull();
  });
});

describe("branchStats", () => {
  it("puts each branch's people and today's check-ins side by side", () => {
    const head = [
      { branch: hq, department: eng, total: 6, active: 6 },
      { branch: hq, department: qa, total: 2, active: 2 },
      { branch: cbe, department: qa, total: 4, active: 4 },
    ];
    const att = [
      { branch: hq, department: eng, people: 5, daysPresent: 5 },
      { branch: cbe, department: qa, people: 1, daysPresent: 1 },
    ];
    expect(branchStats(head, att)).toEqual([
      { id: "b1", name: "Chennai head office", active: 8, present: 5 },
      { id: "b2", name: "Coimbatore", active: 4, present: 1 },
    ]);
  });
});

describe("leaveTotals", () => {
  it("adds approved days and waiting requests across types", () => {
    const t = (approvedDays: number, pendingRequests: number) => ({
      leaveType: { id: "x", code: "X", name: "X", paid: true },
      approvedDays,
      approvedRequests: 1,
      pendingRequests,
      people: 1,
    });
    expect(leaveTotals([t(10.5, 2), t(3, 1)])).toEqual({
      approvedDays: 13.5,
      pending: 3,
    });
  });
});

describe("pendingByType", () => {
  it("counts undecided inbox items by kind, in words", () => {
    const i = (requestType: string, decidedAt: string | null) => ({
      requestType,
      decidedAt,
    });
    expect(
      pendingByType([
        i("leave.request", null),
        i("leave.request", null),
        i("attendance.correction", null),
        i("leave.request", "2026-12-01T00:00:00Z"),
      ]),
    ).toEqual([
      { label: "Leave requests", count: 2 },
      { label: "Attendance corrections", count: 1 },
    ]);
  });
});

// UX-A-033, UX-A-035, UX-A-036 (HRDashboard.dc.html): the tone of a KPI's comparison, the leave
// types' shares of approved days, and each inbox kind's sub line.
describe("deltaTone", () => {
  it("colours a rise in people as good and a rise in attrition as a warning", () => {
    expect(deltaTone("+4 vs Nov", false)).toBe("success");
    expect(deltaTone("−2 vs Nov", false)).toBe("warning");
    expect(deltaTone("+0.8 pts vs last month", true)).toBe("warning");
    expect(deltaTone("−0.8 pts vs last month", true)).toBe("success");
    expect(deltaTone("No change vs Nov", false)).toBe("muted");
  });
});

describe("leaveShares", () => {
  it("gives each type with approved days its whole-percent share, largest first", () => {
    const row = (id: string, name: string, approvedDays: number) => ({
      leaveType: { id, code: id, name },
      approvedDays,
      pendingRequests: 0,
      people: 1,
    });
    expect(
      leaveShares([row("cl", "Casual", 3), row("sl", "Sick", 0), row("el", "Earned", 9)] as never),
    ).toEqual([
      { id: "el", name: "Earned", days: 9, pct: 75 },
      { id: "cl", name: "Casual", days: 3, pct: 25 },
    ]);
    expect(leaveShares([])).toEqual([]);
  });
});

describe("pendingDetail", () => {
  it("adds the overdue count and the oldest submission per kind", () => {
    const i = (requestType: string, submittedAt: string, overdue = false, decidedAt: string | null = null) => ({
      requestType,
      submittedAt,
      overdue,
      decidedAt,
    });
    expect(
      pendingDetail([
        i("leave.request", "2026-12-08T04:00:00Z"),
        i("leave.request", "2026-12-03T04:00:00Z", true),
        i("timesheet.week", "2026-12-10T04:00:00Z"),
        i("timesheet.week", "2026-12-01T04:00:00Z", false, "2026-12-02T00:00:00Z"),
      ]),
    ).toEqual([
      { label: "Leave requests", count: 2, overdue: 1, oldest: "2026-12-03T04:00:00Z" },
      { label: "Timesheet weeks", count: 1, overdue: 0, oldest: "2026-12-10T04:00:00Z" },
    ]);
  });
});

describe("onLeaveByBranch (UX-A-038)", () => {
  const on = (employee: string, branch?: { id: string; name: string }) => ({ employee: { id: employee }, ...(branch ? { branch } : {}) });
  it("counts each person once in the branch of their position today", () => {
    const r = onLeaveByBranch([on("e1", hq), on("e1", hq), on("e2", hq), on("e3", cbe)]);
    expect(r.known).toBe(true);
    expect([...r.by]).toEqual([["b1", 2], ["b2", 1]]);
  });
  it("counts a person with no branch in no branch", () => {
    const r = onLeaveByBranch([on("e1", hq), on("e2")]);
    expect(r.known).toBe(true);
    expect([...r.by]).toEqual([["b1", 1]]);
  });
  it("knows nobody is on leave, and does not know the branches when no request carries one", () => {
    expect(onLeaveByBranch([])).toEqual({ known: true, by: new Map() });
    expect(onLeaveByBranch([on("e1"), on("e2")]).known).toBe(false);
  });
});
