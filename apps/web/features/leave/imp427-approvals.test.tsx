// IMP-427 (live design session): the approvals inbox. A type with nothing waiting shows no count
// chip (it is still read out); one request has nothing to select in bulk; the week's entries are
// four columns, so no hours are cut off, with the project and the Jira reference under the work.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { ApprovalsInbox } from "./approvals";

const approval = (id: string, requestType: string) => ({
  id, requestType, subjectId: `x-${id}`, status: "pending", submittedAt: "2026-12-10T10:00:00Z", decidedAt: null, overdue: true,
  requestedBy: { id: "u1", displayName: "Asha A" },
  steps: [{ id: `s-${id}`, stepNumber: 1, status: "pending", approver: { id: "me", displayName: "Me" }, decidedBy: null, decidedAt: null, comment: null }],
});
const wfh = { id: "x", employee: { id: "e1", employeeCode: "A-1", displayName: "Asha A" }, startDate: "2026-12-21", endDate: "2026-12-21", days: 1, startHalf: "full", endHalf: "full", reason: "Plumber", status: "pending" };
const week = {
  id: "w1", employee: { id: "e1", employeeCode: "A-1", displayName: "Asha A" }, weekStart: "2026-12-21", status: "submitted", approvalRequestId: "a1",
  decisionComment: null, submittedAt: null, updatedAt: "2026-12-27T08:00:00Z", approver: "Me", dailyLimitHours: 12, late: null, overdue: false, reopened: null, canReopen: false,
  rules: { version: 1, deadlineAt: "2026-12-28T06:30:00Z", noteAboveHours: 9, donePercentEnabled: false, reopenEnabled: true },
  entries: [{ id: "n1", workDate: "2026-12-21", project: { id: "p1", code: "P1", name: "Customer portal" }, client: { id: "c1", code: "N", name: "Northwind" }, jiraRef: "NWP-1305", title: "Sprint planning", estimatedHours: 8, actualHours: 8.5, note: null }],
};
const api = (types: string[]) =>
  routedApi((c) => {
    if (c.url === "/approvals/inbox") return [200, { data: types.map((t, i) => approval(`a${i + 1}`, t)), page: { limit: 50, nextCursor: null } }];
    if (c.url.startsWith("/timesheets/x-")) return [200, week];
    if (/work-from-home/.test(c.url)) return [200, wfh];
    return [500];
  }).api;

describe("the approvals inbox", () => {
  it("shows a count only where something waits, and still reads out the zeros", async () => {
    render(<ApprovalsInbox api={api(["wfh.request", "wfh.request"])} timeZone="Asia/Kolkata" />);
    const waiting = await screen.findByRole("button", { name: "Work from home 2" });
    expect(within(waiting).getByText("2").className).not.toContain("sr-only");
    const none = screen.getByRole("button", { name: "Attendance corrections 0" });
    expect(within(none).getByText("0").className).toContain("sr-only");
    // The short name on a tab is part of its own words, never beside a separate label that says something
    // else: voice control must find what is drawn (axe: label-content-name-mismatch).
    for (const name of ["Attendance corrections 0", "Bank changes 0", "PAN corrections 0", "Details changes 0"])
      expect(screen.getByRole("button", { name }).hasAttribute("aria-label")).toBe(false);
    expect(screen.getByRole("checkbox", { name: "Select all" })).toBeTruthy();
  });

  it("offers no bulk selection for a single request", async () => {
    render(<ApprovalsInbox api={api(["wfh.request"])} timeZone="Asia/Kolkata" />);
    expect(await screen.findByRole("button", { name: /^Approve Asha A/ })).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Select requests to approve" })).toBeNull();
  });

  it("puts a week's entries in four columns, the project and reference under the work", async () => {
    const { container } = render(<ApprovalsInbox api={api(["timesheet.week"])} timeZone="Asia/Kolkata" />);
    const table = await screen.findByRole("table", { name: /^Entries, / });
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Date", "Work", "Est.", "Actual"]);
    const work = within(table).getByText("Sprint planning").closest("td")!;
    expect(work.textContent).toBe("Sprint planningNorthwind · Customer portal · NWP-1305");
    expect(screen.queryByRole("checkbox")).toBeNull(); // one week: nothing to select in bulk
    expect(await axeViolations(container)).toEqual([]);
  });
});
