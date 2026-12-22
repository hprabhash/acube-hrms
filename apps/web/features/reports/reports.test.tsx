// Reports (S14; RPT-001, RPT-004): the tabs a viewer may open, filters and periods, each
// report's table and the CSV export, against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { Reports } from "./reports";
import { periodProblem } from "./reports-client";

const hq = { id: "b1", name: "Chennai head office" };
const eng = { id: "d1", name: "Engineering" };
const branches = {
  data: [
    {
      ...hq,
      code: "HQ",
      city: "Chennai",
      state: "Tamil Nadu",
      status: "active",
      version: "1",
    },
  ],
};
const departments = {
  data: [{ ...eng, parentDepartmentId: null, status: "active", version: "1" }],
};

function api(exportReply: [number, unknown?] = [200, { exportId: "x1", fileId: "f1", fileName: "headcount-2026-12-12.csv", rows: 2, expiresAt: "2026-12-13T10:00:00Z" }]) {
  return routedApi((c) => {
    if (c.url === "/reports/exports" && c.method === "POST") return exportReply;
    if (c.url === "/files/f1/download-link") return [200, { url: "https://files.example/f1?sig=1", expiresAt: "2026-12-12T10:05:00Z" }];
    if (c.url === "/branches") return [200, branches];
    if (c.url === "/departments") return [200, departments];
    if (c.url === "/reports/headcount")
      return [
        200,
        {
          on: "2026-12-12",
          total: 5,
          rows: [
            { branch: hq, department: eng, total: 4 },
            { branch: hq, department: null, total: 1 },
          ],
        },
      ];
    if (c.url === "/reports/movement")
      return [
        200,
        {
          from: "2026-01-01",
          to: "2026-12-12",
          opening: 3,
          closing: 5,
          joiners: 3,
          leavers: 1,
          // Z-40a (D-24 (2)): the split, each month's attrition and the 12 months to the last day.
          voluntaryLeavers: 1,
          involuntaryLeavers: 0,
          attritionPercent: "25.00",
          rolling12: { from: "2025-12-13", to: "2026-12-12", opening: 3, closing: 5, leavers: 1, voluntaryLeavers: 1, involuntaryLeavers: 0, attritionPercent: "25.00" },
          months: [{ month: "2026-01", opening: 3, closing: 5, joiners: 2, leavers: 0, voluntaryLeavers: 0, involuntaryLeavers: 0, attritionPercent: "0.00" }],
        },
      ];
    if (c.url === "/reports/leave")
      return [
        200,
        {
          from: "2026-01-01",
          to: "2026-12-12",
          rows: [
            {
              leaveType: {
                id: "t1",
                code: "CL",
                name: "Casual leave",
                paid: true,
              },
              approvedDays: 6.5,
              approvedRequests: 4,
              pendingRequests: 1,
              people: 3,
            },
          ],
        },
      ];
    if (c.url === "/reports/timesheet-hours")
      return [
        200,
        {
          from: "2026-01-01",
          to: "2026-12-12",
          rows: [
            {
              client: { id: "c1", code: "KAV", name: "Kaveri Retail" },
              project: { id: "p1", code: "POS", name: "POS Modernisation" },
              approvedHours: 120.5,
              awaitingHours: 16,
              people: 3,
            },
          ],
        },
      ];
    if (c.url === "/reports/billable-expenses")
      return [
        200,
        {
          from: "2026-01-01",
          to: "2026-12-12",
          rows: [
            {
              client: { id: "c1", code: "KAV", name: "Kaveri Retail" },
              project: { id: "p1", code: "POS", name: "POS Modernisation" },
              verified: "12400.00",
              waiting: "750.50",
              claims: 5,
              people: 2,
            },
          ],
        },
      ];
    return [500];
  });
}

describe("report helpers", () => {
  it("checks the period (the CSV's rules are the API's: csvfile_test.go)", () => {
    expect(periodProblem("2026-01-01", "2026-12-31")).toBeNull();
    expect(periodProblem("2026-02-01", "2026-01-31")).toBe(
      "The last day is on or after the first.",
    );
    expect(periodProblem("2025-01-01", "2026-01-02")).toBe(
      "A report covers at most 366 days.",
    );
    expect(periodProblem("2025-01-01", "2026-01-01")).toBeNull();
  });
});

describe("Reports", () => {
  it("opens on headcount with filters and bars, with no access problems", async () => {
    const { api: a, calls } = api();
    const { container } = render(
      <Reports
        api={a}
        today="2026-12-12"
        available={["headcount", "movement", "leave", "timesheets"]}
      />,
    );
    const table = await screen.findByRole("table", {
      name: "Headcount by branch and department",
    });
    expect(screen.getByRole("heading", { name: "Headcount: 5" })).toBeTruthy();
    expect(table.textContent).toContain("Not recorded");
    expect(screen.queryByRole("button", { name: "Attendance" })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
    await screen.findByRole("option", { name: "Chennai head office" });
    await userEvent.selectOptions(screen.getByLabelText(/^Branch/), "b1");
    await screen.findByRole("table", {
      name: "Headcount by branch and department",
    });
    expect(
      calls.some(
        (c) =>
          c.url === "/reports/headcount" &&
          c.search.includes("branchId=b1") &&
          c.search.includes("on=2026-12-12"),
      ),
    ).toBe(true);
  });

  it("shows joiners and leavers with attrition, from the first of the year by default", async () => {
    const { api: a, calls } = api();
    render(
      <Reports
        api={a}
        today="2026-12-12"
        available={["headcount", "movement"]}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Joiners and leavers" }),
    );
    // Z-40a: the 12 months' attrition tile shows the same figure here, so read the period's tile.
    expect((await screen.findByText("Attrition", { selector: "dt" })).nextElementSibling?.textContent).toBe("25.00%");
    expect(
      screen.getByRole("table", { name: "Joiners and leavers by month" })
        .textContent,
    ).toContain("Jan 2026");
    expect(calls.find((c) => c.url === "/reports/movement")?.search).toContain(
      "from=2026-01-01",
    );
  });

  it("refuses a period over 366 days before asking", async () => {
    const { api: a, calls } = api();
    render(<Reports api={a} today="2026-12-12" available={["leave"]} />);
    await screen.findByRole("table", { name: "Leave by type" });
    const from = screen.getByLabelText(/^From/);
    await userEvent.clear(from);
    await userEvent.type(from, "2025-01-01");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "at most 366 days",
    );
    expect(
      calls
        .filter((c) => c.url === "/reports/leave")
        .every((c) => !c.search.includes("from=2025-01-01")),
    ).toBe(true);
  });

  it("lists leave and timesheet hours", async () => {
    const { api: a } = api();
    render(
      <Reports
        api={a}
        today="2026-12-12"
        available={["leave", "timesheets"]}
      />,
    );
    const leave = await screen.findByRole("table", { name: "Leave by type" });
    expect(within(leave).getByText("Casual leave")).toBeTruthy();
    expect(leave.textContent).toContain("6.5");
    await userEvent.click(
      screen.getByRole("button", { name: "Timesheet hours" }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "Timesheet hours: 120.5 h approved",
      }),
    ).toBeTruthy();
  });

  // Z-26e (owner decision D-18 (6)): claims billable to a client project; no invoicing.
  it("lists billable expenses by project, verified and waiting apart", async () => {
    const { api: a, calls } = api();
    render(
      <Reports
        api={a}
        today="2026-12-12"
        available={["timesheets", "billable_expenses"]}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Billable expenses" }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "Billable expenses: ₹12,400 verified",
      }),
    ).toBeTruthy();
    const table = screen.getByRole("table", { name: "Billable expenses by project" });
    expect(within(table).getByText("POS Modernisation")).toBeTruthy();
    expect(table.textContent).toContain("₹750.50");
    expect(screen.getByText(/Nothing is invoiced from them/)).toBeTruthy();
    expect(calls.some((c) => c.url === "/reports/billable-expenses")).toBe(true);
  });

  it("says so when no report is open to the viewer", () => {
    const { api: a } = api();
    render(<Reports api={a} today="2026-12-12" available={[]} />);
    expect(screen.getByText("No reports for you")).toBeTruthy();
  });
});

// Z-09b3a (owner decision D-08): the API makes the table's CSV as a private export file of the
// viewer's, through a 5-minute link, with its own permission; the browser no longer makes it.
describe("the report export", () => {
  const opened: string[] = [];
  const openUrl = (u: string) => {
    opened.push(u);
  };

  it("asks the API for the report on screen and opens the file", async () => {
    opened.length = 0;
    const { api: a, calls } = api();
    render(<Reports api={a} today="2026-12-12" available={["headcount", "leave"]} canExport openUrl={openUrl} />);
    await screen.findByRole("table", { name: "Headcount by branch and department" });
    await screen.findByRole("option", { name: "Chennai head office" });
    await userEvent.selectOptions(screen.getByLabelText(/^Branch/), "b1");
    await screen.findByRole("table", { name: "Headcount by branch and department" });
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect((await screen.findByRole("status")).textContent).toContain("Exported 2 rows. Only you can download it; it is deleted after 24 hours.");
    expect(calls.find((c) => c.url === "/reports/exports")?.body).toEqual({ report: "headcount", to: "2026-12-12", branchId: "b1" });
    expect(opened).toEqual(["https://files.example/f1?sig=1"]);
    await userEvent.click(screen.getByRole("button", { name: "Leave" }));
    await screen.findByRole("table", { name: "Leave by type" });
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    await screen.findByRole("status");
    expect(calls.filter((c) => c.url === "/reports/exports").at(-1)?.body).toEqual({ report: "leave", from: "2026-01-01", to: "2026-12-12", branchId: "b1" });
  });

  it("offers no export without the report export permission", async () => {
    const { api: a } = api();
    render(<Reports api={a} today="2026-12-12" available={["headcount"]} canExport={false} openUrl={openUrl} />);
    await screen.findByRole("table", { name: "Headcount by branch and department" });
    expect(screen.queryByRole("button", { name: "Export CSV" })).toBeNull();
  });

  it.each([
    [[409, { code: "export_running" }], /Another export is running in your company/],
    [[409, { code: "export_limit" }], /today's export limit/],
    [[422, { code: "validation_failed", errors: [{ pointer: "", code: "too_many_rows", message: "x" }] }], /more than 100,000 rows/],
  ] as [[number, unknown], RegExp][])("says why an export was refused (%j)", async (reply, words) => {
    opened.length = 0;
    const { api: a } = api(reply);
    render(<Reports api={a} today="2026-12-12" available={["headcount"]} canExport openUrl={openUrl} />);
    await screen.findByRole("table", { name: "Headcount by branch and department" });
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(words);
    expect(opened).toHaveLength(0);
  });
});
