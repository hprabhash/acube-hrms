import { describe, expect, it } from "vitest";
import { barLabel, legendOf, monthLabel, segmentWidths, shiftMonth, subLine, totalText, type PlannerRow } from "./planner-logic";

// IMP-141: the resource planner's wording and arithmetic (Resources.dc.html, candidate
// accessibility rules). Fictional people.
const settings = { targetPercent: 85, overAllocatedAbovePercent: 100, benchBelowPercent: 50 };
const seg = (name: string | null, percent: number, id: string | null = name ? `id-${name}` : null) => ({
  projectId: id,
  projectCode: name ? name.slice(0, 3).toUpperCase() : null,
  projectName: name,
  clientName: name ? "Kaveri Retail" : null,
  billable: name ? true : null,
  percent,
});
const row = (over: Partial<PlannerRow> = {}): PlannerRow => ({
  employee: { id: "e1", employeeCode: "ATS-000101", displayName: "Arjun Mehta" },
  designation: "Software Engineer",
  joiningDate: "2024-01-01",
  exitDate: null,
  workingDays: 23, // Z-92e (D-47): rows carry the person's working days.
  workPercent: 100,
  segments: [seg("POS Modernisation", 80), seg(null, 40)],
  totalPercent: 120,
  overAllocated: true,
  bench: false,
  ...over,
});

describe("planner logic", () => {
  it("names and moves months", () => {
    expect(monthLabel("2026-12")).toBe("December 2026");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-06", -12)).toBe("2025-06");
  });

  it("scales the bar to the total when over 100%, so it is always full", () => {
    expect(segmentWidths(row())).toEqual([66.67, 33.33]);
    expect(segmentWidths(row({ segments: [seg("Claims Portal", 30)], totalPercent: 30 }))).toEqual([30]);
    expect(segmentWidths(row({ segments: [], totalPercent: 0 }))).toEqual([]);
  });

  it("gives the total in text, not colour alone", () => {
    expect(totalText(row(), settings)).toBe("120% · Over-allocated");
    expect(totalText(row({ totalPercent: 30, overAllocated: false, bench: true }), settings)).toBe("30% · Bench");
    expect(totalText(row({ totalPercent: 100, overAllocated: false }), settings)).toBe("100%");
  });

  it("labels the bar with every segment and the total", () => {
    expect(barLabel(row())).toBe("POS Modernisation 80%, Other projects 40%. Total 120%, over-allocated");
    expect(barLabel(row({ segments: [], totalPercent: 0, overAllocated: false, bench: true }))).toBe("Unallocated. Total 0%, on the bench");
    expect(barLabel(row({ segments: [seg("Claims Portal", 45.45)], totalPercent: 45, overAllocated: false, bench: true }))).toBe("Claims Portal 45%. Total 45%, on the bench");
  });

  it("adds a joining or leaving date inside the month to the sub-line", () => {
    expect(subLine(row(), "2026-12")).toBe("Software Engineer");
    expect(subLine(row({ joiningDate: "2026-12-07" }), "2026-12")).toBe("Software Engineer · Joins 7 Dec");
    expect(subLine(row({ exitDate: "2026-12-19", designation: null }), "2026-12")).toBe("Leaves 19 Dec");
    expect(subLine(row({ designation: null }), "2026-12")).toBe("No designation");
    // D-61 (c): a part-time person's share is named.
    expect(subLine(row({ workPercent: 50 }), "2026-12")).toBe("Software Engineer · Part time 50%");
    expect(subLine(row({ workPercent: 60, designation: null }), "2026-12")).toBe("Part time 60%");
  });

  it("builds the legend from the projects present, other projects last", () => {
    const rows = [row(), row({ employee: { id: "e2", employeeCode: "ATS-000102", displayName: "Divya" }, segments: [seg("Claims Portal", 30), seg("POS Modernisation", 20)] })];
    expect(legendOf(rows).map((l) => `${l.label}:${l.tone}`)).toEqual(["Claims Portal:c2", "POS Modernisation:c1", "Other projects:other"]);
    expect(legendOf([]).map((l) => l.label)).toEqual([]);
  });
});
