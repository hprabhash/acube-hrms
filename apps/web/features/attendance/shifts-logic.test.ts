// Shifts & rules (IMP-147, ATT-004; BR-ATT-001 provisional defaults): the words a shift is shown
// with, and the body a shift form sends. Fictional data.
import { describe, expect, it } from "vitest";
import { safeguardLabel, shiftBody, shiftSub, shiftTime, weekdaysLabel } from "./shifts-logic";

const general = {
  kind: "fixed" as const,
  startTime: "09:00",
  endTime: "18:00",
  breakMinutes: 60,
  weekdays: [1, 2, 3, 4, 5],
  coreStart: null,
  coreEnd: null,
  netMinutes: 480,
};

describe("weekdaysLabel", () => {
  it("names the usual weeks and lists the others", () => {
    expect(weekdaysLabel([1, 2, 3, 4, 5])).toBe("Mon–Fri");
    expect(weekdaysLabel([1, 2, 3, 4, 5, 6])).toBe("Mon–Sat");
    expect(weekdaysLabel([1, 2, 3, 4, 5, 6, 7])).toBe("Every day");
    expect(weekdaysLabel([1, 3, 5])).toBe("Mon, Wed, Fri");
  });
});

describe("shiftSub and shiftTime", () => {
  it("shows a fixed shift's week, break and times", () => {
    expect(shiftSub(general)).toBe("Mon–Fri · 60 min break");
    expect(shiftTime(general)).toBe("09:00–18:00");
  });
  it("says when a shift ends the next day", () => {
    expect(shiftTime({ ...general, startTime: "18:30", endTime: "03:30" })).toBe("18:30–03:30 (next day)");
  });
  it("shows a flexi shift's core hours and hours a day", () => {
    const flexi = { ...general, kind: "flexi" as const, startTime: "08:00", endTime: "20:00", breakMinutes: 0, coreStart: "11:00", coreEnd: "16:00", netMinutes: 480 };
    expect(shiftSub(flexi)).toBe("Mon–Fri · core hours 11:00–16:00");
    expect(shiftTime(flexi)).toBe("8h a day");
  });
});

describe("shiftBody", () => {
  const values = { name: " US support ", kind: "fixed", startTime: "18:30", endTime: "03:30", breakMinutes: "60", weekdays: "1,2,3,4,5", coreStart: "", coreEnd: "", netHours: "" };
  it("sends a fixed shift without core hours", () => {
    expect(shiftBody(values, false)).toEqual({ name: "US support", kind: "fixed", startTime: "18:30", endTime: "03:30", breakMinutes: 60, weekdays: [1, 2, 3, 4, 5] });
  });
  it("sends a flexi shift's core hours and net minutes", () => {
    expect(shiftBody({ ...values, kind: "flexi", breakMinutes: "", coreStart: "11:00", coreEnd: "16:00", netHours: "8" }, false)).toEqual({
      name: "US support",
      kind: "flexi",
      startTime: "18:30",
      endTime: "03:30",
      breakMinutes: 0,
      weekdays: [1, 2, 3, 4, 5],
      coreStart: "11:00",
      coreEnd: "16:00",
      netMinutes: 480,
    });
  });
  it("sends no kind when editing, and the active flag from the status", () => {
    expect(shiftBody({ ...values, status: "inactive" }, true)).toEqual({ name: "US support", startTime: "18:30", endTime: "03:30", breakMinutes: 60, weekdays: [1, 2, 3, 4, 5], active: false });
  });
});

describe("safeguardLabel", () => {
  it("names each safeguard in words", () => {
    expect(safeguardLabel("transport")).toBe("Transport to and from home");
    expect(safeguardLabel("icc")).toBe("Internal committee against sexual harassment");
  });
});
