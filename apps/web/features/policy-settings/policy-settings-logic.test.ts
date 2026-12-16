// Words for Admin › Policy settings (IMP-152).
import { describe, expect, it } from "vitest";
import { appliesFrom, closedLine, dayAfter, fieldLabel, reasonError, valueWords, versionRows } from "./policy-settings-logic";

describe("policy settings words", () => {
  it("says when values apply and where the closed months end", () => {
    expect(appliesFrom(null)).toBe("From the start");
    expect(appliesFrom("2026-12-01")).toBe("From 1 Dec 2026");
    expect(dayAfter("2026-12-31")).toBe("2027-01-01");
    expect(closedLine("2026-11-30")).toBe("Payroll is approved up to 30 Nov 2026: changes apply from 1 Dec 2026.");
    expect(closedLine(null)).toBeNull();
  });

  it("says a leave-year area is closed by a closed leave year or approved payroll (IMP-155)", () => {
    expect(closedLine("2026-12-31", "leave_policy")).toBe(
      "A closed leave year or approved payroll runs up to 31 Dec 2026: changes apply from 1 Jan 2027.",
    );
    expect(closedLine("2026-11-30", "payroll")).toBe("Payroll is approved up to 30 Nov 2026: changes apply from 1 Dec 2026.");
  });

  it("names the rows of a covered table by their names, never as raw data (Codex, IMP-152)", () => {
    expect(valueWords([{ id: "1", name: "General" }, { id: "2", name: "Night" }])).toBe("General, Night");
    expect(valueWords([{ id: "1", code: "BASIC" }])).toBe("BASIC");
    expect(valueWords([{ id: "1", days: 3 }, { id: "2", days: 4 }])).toBe("2 entries");
    expect(valueWords([])).toBe("None");
    expect(valueWords([6, 7])).toBe("6, 7");
    expect(valueWords(true)).toBe("Yes");
    expect(valueWords(null)).toBe("Not set");
    expect(fieldLabel("salary_components")).toBe("Salary components");
    expect(versionRows({ values: { grace_minutes: 10, shifts: [{ id: "1", name: "General" }] } })).toEqual([
      { label: "Grace minutes", value: "10" },
      { label: "Shifts", value: "General" },
    ]);
  });

  it("asks for a reason of 3 to 500 characters", () => {
    expect(reasonError("  ab ")).toBe("Give a reason, in 3 to 500 characters.");
    expect(reasonError("abc")).toBeUndefined();
    expect(reasonError("x".repeat(501))).toBe("Give a reason, in 3 to 500 characters.");
  });
});