// Dashboard logic (01-01): the greeting, the next holidays, the leave summary and the list of
// recent requests. Pure functions; no business rule is decided here.
import { describe, expect, it } from "vitest";
import {
  daysUntil,
  greeting,
  leaveSummary,
  recentRequests,
  upcomingHolidays,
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
  const h = (date: string, name: string) => ({ id: date, date, name });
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
