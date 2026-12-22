// Dashboard logic (01-01): the greeting, the next holidays, the leave summary and the list of
// recent requests. Pure functions; no business rule is decided here.
import { describe, expect, it } from "vitest";
import {
  daysUntil,
  greeting,
  leaveSummary,
  recentRequests,
  upcomingHolidays,
  duration,
  hoursByProject,
  weekBars,
  workedMinutes,
} from "./dashboard-logic";

describe("greeting", () => {
  it("follows the hour in the company's time zone", () => {
    // 03:30 UTC is 09:00 in Kolkata; 08:00 UTC is 13:30; 13:00 UTC is 18:30.
    expect(greeting(new Date("2026-12-12T03:30:00Z"), "Asia/Kolkata")).toBe(
      "Good morning",
    );
    expect(greeting(new Date("2026-12-12T08:00:00Z"), "Asia/Kolkata")).toBe(
      "Good afternoon",
    );
    expect(greeting(new Date("2026-12-12T13:00:00Z"), "Asia/Kolkata")).toBe(
      "Good evening",
    );
    // 23:00 UTC on the 11th is 04:30 on the 12th in Kolkata: still morning, not evening.
    expect(greeting(new Date("2026-12-11T23:00:00Z"), "Asia/Kolkata")).toBe(
      "Good morning",
    );
  });
});

describe("daysUntil", () => {
  it("counts calendar days between business dates", () => {
    expect(daysUntil("2026-12-12", "2026-12-12")).toBe(0);
    expect(daysUntil("2026-12-12", "2026-12-25")).toBe(13);
    expect(daysUntil("2026-12-31", "2027-01-01")).toBe(1);
  });
});

describe("upcomingHolidays", () => {
  // Z-35a, Z-35b: a holiday also has a type, a tentative mark and an optional mark.
  const h = (date: string, name: string) => ({ id: date, date, name, type: "national" as const, tentative: false, optional: false });
  it("leaves out optional holidays the employee has not chosen and approved (Z-35b)", () => {
    const opt = (date: string, name: string, choice: "pending" | "approved" | null) => ({ ...h(date, name), optional: true, choice });
    const got = upcomingHolidays("2026-01-01", [opt("2026-03-01", "Not chosen", null), opt("2026-03-02", "Waiting", "pending"), opt("2026-03-03", "Approved", "approved")], [], 5);
    expect(got.map((x) => x.name)).toEqual(["Approved"]);
  });
  it("keeps today and later, in date order, across the two years", () => {
    const got = upcomingHolidays(
      "2026-12-12",
      [
        h("2026-12-25", "Christmas"),
        h("2026-01-14", "Pongal"),
        h("2026-12-12", "Today"),
      ],
      [h("2027-01-01", "New Year")],
      3,
    );
    expect(got.map((x) => x.name)).toEqual(["Today", "Christmas", "New Year"]);
  });
  it("is empty when nothing is left", () => {
    expect(
      upcomingHolidays("2026-12-30", [h("2026-12-25", "Christmas")], [], 3),
    ).toEqual([]);
  });
});

describe("leaveSummary", () => {
  const b = (
    name: string,
    allowance: string | null,
    available: string | null,
  ) => ({
    leaveType: { id: name, code: name, name, paid: true },
    year: 2026,
    allowance,
    adjusted: "0",
    carriedForward: "0",
    taken: "0",
    pending: "0",
    available,
  });
  it("adds the available days of the types that have an allowance", () => {
    const s = leaveSummary([
      b("Casual", "12", "7.5"),
      b("Sick", "7", "6"),
      b("Unpaid", null, null),
    ]);
    expect(s.total).toBe(13.5);
    expect(s.parts).toEqual(["Casual 7.5", "Sick 6"]);
  });
  it("can be below zero when a type is overdrawn", () => {
    expect(leaveSummary([b("Casual", "1", "-0.5")]).total).toBe(-0.5);
  });
});

describe("safePath", () => {
  it("accepts only paths inside the site (CL-DASH-1 #4)", async () => {
    const { safePath } = await import("./dashboard-logic");
    expect(safePath("/leave")).toBe("/leave");
    expect(safePath("//evil.example/x")).toBeNull();
    expect(safePath("/\\evil.example")).toBeNull();
    expect(safePath("javascript:alert(1)")).toBeNull();
    expect(safePath("https://evil.example")).toBeNull();
    expect(safePath(null)).toBeNull();
  });
});

describe("recentRequests", () => {
  it("compares instants, not strings (CL-DASH-1 #8)", () => {
    const a = {
      id: "a",
      kind: "leave" as const,
      title: "A",
      status: "pending",
      at: "2026-12-10T10:00:00.5+05:30",
    };
    const b = {
      id: "b",
      kind: "timesheet" as const,
      title: "B",
      status: "draft",
      at: "2026-12-10T06:00:00Z",
    };
    // a is 04:30:00.5 UTC, before b.
    expect(recentRequests([a], [b], 2).map((r) => r.id)).toEqual(["b", "a"]);
  });
  it("merges leave and timesheet weeks, newest first, up to the limit", () => {
    const leave = [
      {
        id: "l1",
        kind: "leave" as const,
        title: "Casual leave",
        status: "approved",
        at: "2026-12-01T10:00:00Z",
      },
      {
        id: "l2",
        kind: "leave" as const,
        title: "Sick leave",
        status: "pending",
        at: "2026-12-10T10:00:00Z",
      },
    ];
    const weeks = [
      {
        id: "w1",
        kind: "timesheet" as const,
        title: "Week of 7 Dec",
        status: "submitted",
        at: "2026-12-08T10:00:00Z",
      },
    ];
    expect(recentRequests(leave, weeks, 2).map((r) => r.id)).toEqual([
      "l2",
      "w1",
    ]);
  });
});

describe("weekBars", () => {
  const e = (workDate: string, actualHours: number) => ({ workDate, actualHours });
  it("sums each day's actual hours, Monday to Sunday, and marks today and the days to come", () => {
    const bars = weekBars([e("2026-12-07", 5), e("2026-12-07", 3), e("2026-12-08", 3.5)], "2026-12-07", "2026-12-08");
    expect(bars.map((b) => [b.day, b.hours, b.isToday, b.future])).toEqual([
      ["Mon", 8, false, false],
      ["Tue", 3.5, true, false],
      ["Wed", 0, false, true],
      ["Thu", 0, false, true],
      ["Fri", 0, false, true],
      ["Sat", 0, false, true],
      ["Sun", 0, false, true],
    ]);
  });

  it("scales bars to the longest day, never dividing by zero", () => {
    const bars = weekBars([e("2026-12-07", 8), e("2026-12-08", 2)], "2026-12-07", "2026-12-13");
    expect(bars[0]!.share).toBe(1);
    expect(bars[1]!.share).toBe(0.25);
    expect(weekBars([], "2026-12-07", "2026-12-13").every((b) => b.share === 0)).toBe(true);
  });
});

describe("hoursByProject", () => {
  it("adds the hours of each project, largest first, named with the client", () => {
    const entry = (project: string, client: string, actualHours: number) => ({
      project: { id: project, name: project },
      client: { id: client, name: client },
      actualHours,
    });
    expect(
      hoursByProject([entry("Claims Portal", "Meridian", 4), entry("POS", "Kaveri", 6), entry("Claims Portal", "Meridian", 8), entry("Idle", "X", 0)]),
    ).toEqual([
      { id: "Claims Portal", label: "Meridian · Claims Portal", hours: 12 },
      { id: "POS", label: "Kaveri · POS", hours: 6 },
    ]);
  });
});

describe("workedMinutes", () => {
  const p = (direction: "in" | "out", punchedAt: string) => ({ direction, punchedAt });
  it("adds closed pairs and the open stretch up to now", () => {
    const now = new Date("2026-12-12T08:00:00Z");
    expect(workedMinutes([p("in", "2026-12-12T03:30:00Z"), p("out", "2026-12-12T06:30:00Z"), p("in", "2026-12-12T07:00:00Z")], now)).toBe(240);
  });
  it("is zero with no punches, and ignores an out without an in", () => {
    expect(workedMinutes([], new Date())).toBe(0);
    expect(workedMinutes([p("out", "2026-12-12T06:30:00Z")], new Date("2026-12-12T08:00:00Z"))).toBe(0);
  });
});

describe("duration", () => {
  it("writes hours and minutes as the design does", () => {
    expect(duration(264)).toBe("4h 24m");
    expect(duration(45)).toBe("0h 45m");
  });
});
