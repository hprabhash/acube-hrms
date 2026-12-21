// Half-day and "Absent?" flags for HR (IMP-157; owner decision 2026-12-16 item 3). Fictional data.
import { describe, expect, it } from "vitest";
import { dayFlagChip, dayFlagWords, flagProblem, flagWords, hm, thresholdMinutes } from "./flags-logic";

describe("hm", () => {
  it("writes minutes as the rule reads them", () => {
    expect(hm(270)).toBe("4 h 30 m");
    expect(hm(300)).toBe("5 h");
    expect(hm(45)).toBe("45 m");
    expect(hm(0)).toBe("0 m");
  });
});

describe("thresholdMinutes", () => {
  it("reads hours in quarter hours, up to 12; 0 turns the flag off", () => {
    expect(thresholdMinutes("4.5")).toBe(270);
    expect(thresholdMinutes(" 4.25 ")).toBe(255);
    expect(thresholdMinutes("5")).toBe(300);
    expect(thresholdMinutes("0")).toBe(0);
    expect(thresholdMinutes("12")).toBe(720);
  });
  it("refuses anything else", () => {
    for (const v of ["", "abc", "4.1", "12.25", "-1", "4,5"]) expect(thresholdMinutes(v)).toBeNull();
  });
});

describe("flag words", () => {
  it("names a day's flag for the employee and HR", () => {
    expect(dayFlagWords({ id: null, kind: "half_day", status: "open" })).toBe("Half day? Flagged for HR to review");
    expect(dayFlagWords({ id: "f1", kind: "absent", status: "open" })).toBe("Absent? Flagged for HR to confirm");
    expect(dayFlagWords({ id: "f1", kind: "absent", status: "confirmed_lop" })).toBe("Loss of pay, confirmed by HR: absent");
    expect(dayFlagWords({ id: "f1", kind: "half_day", status: "confirmed_lop" })).toBe("Loss of pay, confirmed by HR: half day");
    expect(dayFlagWords({ id: "f1", kind: "half_day", status: "dismissed" })).toBe("Flag dismissed by HR");
  });
  it("gives the calendar a short chip, none once dismissed", () => {
    expect(dayFlagChip({ id: null, kind: "half_day", status: "open" })).toBe("Half day?");
    expect(dayFlagChip({ id: null, kind: "absent", status: "open" })).toBe("Absent?");
    expect(dayFlagChip({ id: "f", kind: "absent", status: "confirmed_lop" })).toBe("Loss of pay");
    expect(dayFlagChip({ id: "f", kind: "absent", status: "dismissed" })).toBeNull();
  });
  it("describes a queue row", () => {
    expect(flagWords({ kind: "half_day", workedMinutes: 195 })).toBe("Half day · 3 h 15 m worked");
    expect(flagWords({ kind: "absent", workedMinutes: 0 })).toBe("Absent? · no check-in and no leave");
  });
  // Z-32a (D-22b (2)): a missed check-out, uncorrected, is flagged and decided like Absent?.
  it("names a missed check-out flag", () => {
    expect(dayFlagWords({ id: "f1", kind: "missed_check_out", status: "open" })).toBe("Missed check-out? Flagged for HR to confirm");
    expect(dayFlagWords({ id: "f1", kind: "missed_check_out", status: "confirmed_lop" })).toBe("Loss of pay, confirmed by HR: missed check-out");
    expect(dayFlagChip({ id: null, kind: "missed_check_out", status: "open" })).toBe("Missed check-out?");
    expect(flagWords({ kind: "missed_check_out", workedMinutes: 0 })).toBe("Missed check-out · checked in, never out, not corrected");
  });
});

describe("flagProblem", () => {
  it("explains the refusals", () => {
    expect(flagProblem({ kind: "conflict", code: "period_closed" })).toMatch(/payroll for this month is approved/i);
    expect(flagProblem({ kind: "conflict", code: "flag_outdated" })).toMatch(/changed since it was flagged/i);
    expect(flagProblem({ kind: "forbidden" })).toMatch(/your own/i);
    expect(flagProblem({ kind: "invalid", fields: { reason: "invalid" } })).toMatch(/reason of 3 to 500 characters/i);
    expect(flagProblem({ kind: "error" })).toBeNull();
  });
});

// Z-32a (D-22b (1), (2)): the early-leave and missed check-out marks in words.
describe("markWords", () => {
  it("says every mark", async () => {
    const { markWords } = await import("./month-view");
    const day = (marks: string[]) => ({ marks }) as unknown as Parameters<typeof markWords>[0];
    expect(markWords(day(["late", "early_leave"]))).toBe("Late · Left early");
    expect(markWords(day(["missed_check_out"]))).toBe("Missed check-out");
  });
});
