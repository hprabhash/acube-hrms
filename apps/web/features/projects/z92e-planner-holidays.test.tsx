// Z-92e (owner decision D-47; KL-87; PRJ-006): the planner's month leaves out holidays as well as
// weekly offs. Each person's share is weighted by their own working days (their branch's holidays
// left out); where those differ from the company's month the row says so. Fictional data.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { ResourcePlanner } from "./planner";
import { subLine } from "./planner-logic";
const row = (id: string, name: string, workingDays: number) => ({
  employee: { id, employeeCode: `ATS-${id}`, displayName: name },
  designation: "Software Engineer",
  joiningDate: "2024-01-01",
  exitDate: null,
  workingDays,
  segments: [{ projectId: "p1", projectCode: "P1", projectName: "POS Modernisation", clientName: "Kaveri Retail", billable: true, percent: 80 }],
  totalPercent: 80,
  overAllocated: false,
  bench: false,
});
const withDays = {
  month: { month: "2026-12", start: "2026-12-01", end: "2026-12-31", workingDays: 22 },
  scope: "all",
  settings: { targetPercent: 85, overAllocatedAbovePercent: 100, benchBelowPercent: 50, isDefault: true, source: "Provisional default", version: '"0"' },
  kpis: { plannedUtilisationPercent: 80, overAllocatedCount: 0, benchCount: 0, people: 2 },
  rows: [row("e1", "Arjun Mehta", 22), row("e2", "Kavya Iyer", 21)],
};

describe("holidays in the planner's month", () => {
  it("names a person's own working days when their branch has a holiday", () => {
    expect(subLine(withDays.rows[1] as never, "2026-12", 22)).toBe("Software Engineer · 21 working days");
    expect(subLine(withDays.rows[0] as never, "2026-12", 22)).toBe("Software Engineer");
  });

  it("says the month leaves out weekly offs and holidays", async () => {
    const api = routedApi((c) => (c.url === "/resource-planner" ? [200, withDays] : [200, { data: [], page: { limit: 100, nextCursor: null } }])).api;
    render(<ResourcePlanner api={api} today="2026-12-16" canEdit={false} />);
    expect(
      await screen.findByText(/each share is weighted by the person's working days of the month it covers, weekly offs and their branch's holidays left out \(22 for the company\)\./),
    ).toBeTruthy();
    expect(screen.getByText("Software Engineer · 21 working days")).toBeTruthy();
  });
});
