// The project manager dashboard (IMP-132; PMDashboard.dc.html; PRJ-005): a week of the caller's
// projects from GET /pm/dashboard, against the fake API. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi, type Call, type Reply } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PmDashboard } from "./pm-dashboard";

const TODAY = "2026-12-01";
const SETTINGS = {
  weeklyHours: 40,
  leaveDayHours: 8,
  underUtilisationPercent: 60,
  overUtilisationPercent: 110,
  approvalWaitDays: 2,
  isDefault: true,
  source: "Provisional default (IMP-131, owner directive 2026-12-13)",
  version: '"0"',
};
const person = (id: string, code: string, displayName: string) => ({ id, employeeCode: code, displayName });
const week = (start: string, s: string, a: string, p: string) => ({ weekStart: start, submittedHours: s, approvedHours: a, pendingHours: p });

export const DASHBOARD = {
  week: { isoWeek: "2026-W48", start: "2026-11-23", end: "2026-11-29", ended: true },
  settings: SETTINGS,
  kpis: {
    teamSize: 3,
    projectCount: 2,
    submittedCount: 2,
    notSubmittedCount: 1,
    teamUtilisationPercent: 70,
    loggedHours: "56.00",
    availableHours: "80.00",
    pendingApprovals: 2,
    projectsAtWarn: 1,
  },
  people: [
    { employee: person("e1", "ATS-000001", "Asha A"), timesheetStatus: "submitted", loggedHours: "46.00", availableHours: "40.00", leaveDays: 0, utilisationPercent: 115 },
    { employee: person("e2", "ATS-000312", "Divya Natarajan"), timesheetStatus: "approved", loggedHours: "10.00", availableHours: "40.00", leaveDays: 0, utilisationPercent: 25 },
    { employee: person("e3", "ATS-000311", "Ravi Shankar"), timesheetStatus: "draft", loggedHours: null, availableHours: "32.00", leaveDays: 1, utilisationPercent: null },
  ],
  flags: [
    { kind: "missing_timesheet", name: "Ravi Shankar", employeeId: "e3", projectId: null, requestId: null, percent: null, days: null, weeksInARow: null },
    // D-61 (a): over for a second week in a row.
    { kind: "over_utilised", name: "Asha A", employeeId: "e1", projectId: null, requestId: null, percent: 115, days: null, weeksInARow: 2 },
    { kind: "budget", name: "POS Modernisation", employeeId: null, projectId: "p1", requestId: null, percent: 83, days: null, weeksInARow: null },
    { kind: "approval_waiting", name: "Asha A", employeeId: null, projectId: null, requestId: "r1", percent: null, days: 3, weeksInARow: null },
    { kind: "approval_waiting", name: "Divya Natarajan", employeeId: null, projectId: null, requestId: "r2", percent: null, days: 3, weeksInARow: null },
  ],
  trend: [
    week("2026-10-19", "0.00", "0.00", "0.00"),
    week("2026-10-26", "0.00", "0.00", "0.00"),
    week("2026-11-02", "0.00", "0.00", "0.00"),
    week("2026-11-09", "0.00", "0.00", "0.00"),
    week("2026-11-16", "40.00", "40.00", "0.00"),
    week("2026-11-23", "56.00", "10.00", "46.00"),
  ],
  projects: [
    {
      id: "p1",
      code: "POS",
      name: "POS Modernisation",
      client: { id: "c1", code: "KAVERI", name: "Kaveri Retail" },
      status: "active",
      approvedHours: "50.00",
      estimatedHours: "60.00",
      usedPercent: 83,
      warnAtPercent: 80,
      atWarn: true,
      endDate: "2027-01-15",
      monthApprovedHours: "50.00",
    },
    {
      id: "p2",
      code: "WH",
      name: "Warehouse app",
      client: { id: "c2", code: "MERIDIAN", name: "Meridian Health" },
      status: "active",
      approvedHours: "8.00",
      estimatedHours: null,
      usedPercent: null,
      warnAtPercent: 80,
      atWarn: false,
      endDate: null,
      monthApprovedHours: "8.00",
    },
  ],
  month: { start: "2026-11-01", approvedHours: "58.00", billableHours: "50.00" },
  queue: [
    { requestId: "r1", kind: "timesheet_week", requestedBy: "Asha A", weekStart: "2026-11-23", hours: "46.00", startDate: null, endDate: null, days: null, submittedAt: "2026-11-28T10:00:00Z", waitingDays: 3 },
    // D-61 (b): a work-from-home request in the same queue.
    { requestId: "r2", kind: "work_from_home", requestedBy: "Divya Natarajan", weekStart: null, hours: null, startDate: "2026-12-04", endDate: "2026-12-04", days: 1, submittedAt: "2026-11-28T11:00:00Z", waitingDays: 3 },
  ],
};

const EMPTY = {
  ...DASHBOARD,
  kpis: { ...DASHBOARD.kpis, teamSize: 0, projectCount: 0, submittedCount: 0, notSubmittedCount: 0, teamUtilisationPercent: null, loggedHours: "0.00", availableHours: "0.00", pendingApprovals: 0, projectsAtWarn: 0 },
  people: [],
  flags: [],
  projects: [],
  queue: [],
  month: { start: "2026-11-01", approvedHours: "0.00", billableHours: "0.00" },
  trend: DASHBOARD.trend.map((t) => ({ ...t, submittedHours: "0.00", approvedHours: "0.00", pendingHours: "0.00" })),
};

function fake(body: unknown = DASHBOARD, over: (c: Call) => Reply | undefined = () => undefined) {
  return routedApi((c) => over(c) ?? (c.url === "/pm/dashboard" && c.method === "GET" ? [200, body] : [404, { status: 404 }]));
}

describe("PmDashboard", () => {
  // UX-A-040 (PMDashboard.dc.html kpis): the fifth figure is "Rejected · <month>", the timesheet
  // weeks the caller rejected in the company's current month, when the dashboard counts them.
  // Without myActions the budget warning stays (the test below).
  it("shows the weeks the caller rejected this month as the fifth figure (UX-A-040)", async () => {
    const { api } = fake({ ...DASHBOARD, myActions: { monthStart: "2026-12-01", rejectedWeeks: 3, entryQueries: 2 } });
    render(<PmDashboard api={api} today={TODAY} />);
    const kpis = await screen.findByRole("region", { name: "Figures for 23 – 29 Nov" });
    // The month is the company's current one, not the month of the week shown.
    const cell = within(kpis).getByText("Rejected · Dec").closest("div")!.parentElement!;
    expect(within(cell).getByText("3")).toBeTruthy();
    expect(within(cell).getByText("Returned for fixes")).toBeTruthy();
    expect(cell.querySelector("svg.lucide-x")).not.toBeNull();
    expect(within(kpis).queryByText("At budget warning")).toBeNull();
    expect(within(kpis).getByText("Approved · Nov")).toBeTruthy();
  });

  it("shows the week: header, KPIs, utilisation, flags, trend, budget and the queue", async () => {
    const { api } = fake();
    const { container } = render(<PmDashboard api={api} today={TODAY} />);
    expect(screen.getByRole("status", { name: "Loading the dashboard" })).toBeTruthy();
    expect(await screen.findByRole("heading", { level: 1, name: "Team timesheets" })).toBeTruthy();
    expect(screen.getByText("Tuesday, 1 December 2026")).toBeTruthy();
    expect(screen.getByText("3 people on Kaveri Retail · POS Modernisation and Meridian Health · Warehouse app")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Review 2 requests" }).getAttribute("href")).toBe("/team/approvals");

    // Codex IMP-132 (Medium): the figures and flags name the week shown, not "this week".
    const kpis = screen.getByRole("region", { name: "Figures for 23 – 29 Nov" });
    expect(within(kpis).getByText("Assigned employees")).toBeTruthy();
    expect(within(kpis).getByText("On 2 projects")).toBeTruthy();
    expect(within(kpis).getByText("Timesheets pending")).toBeTruthy();
    expect(within(kpis).getByText("Waiting for you")).toBeTruthy();
    expect(within(kpis).getByText("56 h")).toBeTruthy();
    expect(within(kpis).getByText("In 2 timesheets")).toBeTruthy();
    // UX-A-040: the export's table icon for submitted hours (PMDashboard.dc.html kpis).
    expect(within(kpis).getByText("Submitted hours").closest("div")!.parentElement!.querySelector("svg.lucide-panels-top-left")).not.toBeNull();
    expect(within(kpis).getByText("Approved · Nov")).toBeTruthy();
    expect(within(kpis).getByText("58 h")).toBeTruthy();
    expect(within(kpis).getByText("50 h on billable work")).toBeTruthy();
    expect(within(kpis).getByText("At budget warning")).toBeTruthy();
    expect(within(kpis).getByText("Of 2 open projects")).toBeTruthy();

    const util = screen.getByRole("region", { name: "Weekly team utilisation · 23 – 29 Nov" });
    expect(within(util).getByText("70%")).toBeTruthy();
    expect(within(util).getByText(/40 h a week minus approved leave/)).toBeTruthy();
    const rows = within(util).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["AAAsha A115% · 46 / 40 h", "DNDivya Natarajan25% · 10 / 40 h", "RSRavi Shankar— · not submitted · 32 h available"]);
    expect(within(util).getByText(/Provisional default \(IMP-131, owner directive 2026-12-13\)/)).toBeTruthy();

    const flags = screen.getByRole("region", { name: "Needs your attention" });
    expect(within(flags).getByText("From 23 – 29 Nov: timesheets, budgets and approvals")).toBeTruthy();
    expect(within(flags).getAllByRole("listitem").map((r) => r.textContent)).toEqual([
      "Ravi Shankar has not submitted a timesheetFor 23 – 29 Nov, which has ended",
      "Asha A logged 115% of available hoursSecond week in a row · Above the 110% band",
      "POS Modernisation is at 83% of budgeted hoursProject ends 15 Jan 2027 · 10 h left",
      "Asha A's timesheet has waited 3 daysLonger than 2 days",
      "Divya Natarajan's work-from-home request has waited 3 daysLonger than 2 days",
    ]);

    const trend = screen.getByRole("region", { name: "Approval trend · last 6 weeks" });
    expect(within(trend).getByRole("img").getAttribute("aria-label")).toBe(
      "Submitted and approved hours per week: 19 Oct 0 submitted, 0 approved; 26 Oct 0 submitted, 0 approved; 2 Nov 0 submitted, 0 approved; 9 Nov 0 submitted, 0 approved; 16 Nov 40 submitted, 40 approved; 23 Nov 56 submitted, 10 approved, 46 pending",
    );
    expect(within(trend).getByRole("table", { name: "Hours by week" })).toBeTruthy();

    const budget = screen.getByRole("region", { name: "Hours against budget" });
    expect(within(budget).getByText("Kaveri Retail · POS Modernisation")).toBeTruthy();
    expect(within(budget).getByText("83%")).toBeTruthy();
    expect(within(budget).getByText("50 h of 60 h")).toBeTruthy();
    expect(within(budget).getByText("Ends 15 Jan 2027")).toBeTruthy();
    expect(within(budget).getByText("8 h approved · No budget set")).toBeTruthy();
    expect(within(budget).getByText("Approved in November · 58 h")).toBeTruthy();
    expect(within(budget).getByText("POS Modernisation 50 h")).toBeTruthy();

    const queue = screen.getByRole("table", { name: "Waiting for your approval" });
    const cells = within(queue).getAllByRole("row")[1]!;
    expect(within(cells).getByRole("rowheader").textContent).toBe("Asha A");
    expect(Array.from(cells.querySelectorAll("td")).map((c) => c.textContent)).toEqual(["Timesheet", "23 – 29 Nov", "46 h", "3 days"]);
    const wfh = within(queue).getAllByRole("row")[2]!;
    expect(within(wfh).getByRole("rowheader").textContent).toBe("Divya Natarajan");
    expect(Array.from(wfh.querySelectorAll("td")).map((c) => c.textContent)).toEqual(["Work from home", "Fri 4 Dec", "1 day", "3 days"]);
    expect(screen.getByRole("link", { name: "Open approvals" }).getAttribute("href")).toBe("/team/approvals");
    expect(await axeViolations(container)).toEqual([]);
  });

  it("moves between weeks, not past this week nor 52 weeks back", async () => {
    const { api, calls } = fake();
    render(<PmDashboard api={api} today={TODAY} />);
    await screen.findByRole("heading", { level: 1, name: "Team timesheets" });
    expect([calls[0]!.url, calls[0]!.search]).toEqual(["/pm/dashboard", ""]);
    await userEvent.click(screen.getByRole("button", { name: "Previous week" }));
    await screen.findByRole("heading", { level: 1, name: "Team timesheets" });
    expect(calls.at(-1)!.search).toBe("?week=2026-W47");
    await userEvent.click(screen.getByRole("button", { name: "Next week" }));
    await userEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(calls.at(-1)!.search).toBe("?week=2026-W49");
    expect((screen.getByRole("button", { name: "Next week" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("disables Previous week 52 weeks back", async () => {
    const { api } = fake({ ...DASHBOARD, week: { isoWeek: "2025-W49", start: "2025-12-01", end: "2025-12-07", ended: true } });
    render(<PmDashboard api={api} today={TODAY} initialWeek="2025-W49" />);
    await screen.findByRole("heading", { level: 1, name: "Team timesheets" });
    expect((screen.getByRole("button", { name: "Previous week" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says what is empty when nobody is assigned and nothing waits", async () => {
    const { api } = fake(EMPTY);
    const { container } = render(<PmDashboard api={api} today={TODAY} />);
    expect(await screen.findByText("You have no open projects")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Open approvals" }).map((a) => a.getAttribute("href"))).toEqual(["/team/approvals", "/team/approvals"]);
    expect(screen.getByText("No one was assigned to your projects in 23 – 29 Nov.")).toBeTruthy();
    expect(screen.getByText("Nothing needs your attention for 23 – 29 Nov.")).toBeTruthy();
    expect(screen.getByText("No open projects to show.")).toBeTruthy();
    expect(screen.getByText("Nothing is waiting for your approval.")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Waiting for your approval" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Weekly team utilisation · 23 – 29 Nov" })).getByText("—")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("fails with a retry", async () => {
    let fail = true;
    const { api } = fake(DASHBOARD, () => (fail ? [500, { status: 500 }] : undefined));
    render(<PmDashboard api={api} today={TODAY} />);
    expect(await screen.findByText(/The dashboard could not be loaded/)).toBeTruthy();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Team timesheets" })).toBeTruthy();
  });
});
