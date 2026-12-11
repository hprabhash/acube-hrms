// People overview logic (03-01; IMP-072): periods and totals over the report endpoints'
// rows. Pure functions; the counting rules are the reports' own (IMP-070).
import { describe, expect, it } from "vitest";
import {
  attendanceRate,
  branchStats,
  departmentTotals,
  leaveTotals,
  monthToDate,
  pendingByType,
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
      { branch: hq, department: eng, total: 6 },
      { branch: cbe, department: qa, total: 4 },
      { branch: cbe, department: eng, total: 2 },
      { branch: hq, department: null, total: 9 },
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
      { branch: hq, department: eng, total: 6 },
      { branch: hq, department: qa, total: 2 },
      { branch: cbe, department: qa, total: 4 },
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
