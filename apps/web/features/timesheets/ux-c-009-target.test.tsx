// UX-C-009 (Timesheet.dc.html L1090-1102, .ws-top; D-78 (3)): the week summary draws the design's
// ring of actual hours against the week's target (the shift's scheduled hours less holidays and
// approved leave, from the API) and "Left to log"; with no target (no shift) both are left out and
// a line says why. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WeekSummary } from "./week-side";
import type { TimesheetWeek } from "./timesheets-client";

const pos = { id: "p1", code: "POS", name: "POS Modernisation" };
const kaveri = { id: "c1", code: "KAV", name: "Kaveri Retail" };
const e = (id: string, workDate: string, actualHours: number) => ({
  id, workDate, project: pos, client: kaveri, jiraRef: "KRT-1", title: "Work", estimatedHours: actualHours, actualHours, note: null,
});
const week = (targetHours: number | null, entries: ReturnType<typeof e>[]) =>
  ({
    id: "w1", employee: { id: "e1", employeeCode: "ATS-000001", displayName: "Asha A" }, weekStart: "2026-11-30", status: "draft",
    approvalRequestId: null, decisionComment: null, submittedAt: null, updatedAt: null, approver: null, dailyLimitHours: 12, targetHours,
    rules: { version: 1, deadlineAt: "2026-12-07T06:30:00Z", noteAboveHours: 9, donePercentEnabled: false, reopenEnabled: true },
    late: null, overdue: false, reopened: null, canReopen: false, canWithdraw: false, queries: [], entries,
  }) as unknown as TimesheetWeek;

describe("the week target (UX-C-009)", () => {
  it("rings the actual hours against the target and says what is left", () => {
    render(<WeekSummary week={week(28, [e("x1", "2026-11-30", 8), e("x2", "2026-12-01", 6)])} today="2026-12-01" />);
    const card = screen.getByRole("region", { name: "Week summary" });
    const ring = within(card).getByRole("img", { name: "14 h of 28 h" });
    expect(ring.textContent).toContain("50%");
    expect(ring.textContent).toContain("of 28 h");
    expect(within(card).getByText("Left to log").nextSibling?.textContent).toBe("14 h");
  });

  it("caps the ring when over and leaves nothing to log", () => {
    render(<WeekSummary week={week(10, [e("x1", "2026-11-30", 12)])} today="2026-12-01" />);
    const card = screen.getByRole("region", { name: "Week summary" });
    expect(within(card).getByRole("img", { name: "12 h of 10 h" }).textContent).toContain("120%");
    expect(within(card).getByText("Left to log").nextSibling?.textContent).toBe("0 h");
  });

  it("leaves the ring out without a target", () => {
    render(<WeekSummary week={week(null, [e("x1", "2026-11-30", 8)])} today="2026-12-01" />);
    const card = screen.getByRole("region", { name: "Week summary" });
    expect(within(card).queryByRole("img", { name: / of / })).toBeNull();
    expect(within(card).queryByText("Left to log")).toBeNull();
    expect(within(card).getByText("No weekly target: no shift is set for this week.")).toBeTruthy();
  });
});
