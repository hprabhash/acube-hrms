// Reports (S14; RPT-001, RPT-004): the tabs a viewer may open, filters and periods, each
// report's table and the CSV export, against the fake API.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { Reports } from "./reports";
import { csvField, periodProblem, toCsv } from "./reports-client";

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

function api() {
  return routedApi((c) => {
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
          attritionPercent: "25.00",
          months: [{ month: "2026-01", joiners: 2, leavers: 0 }],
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
    return [500];
  });
}

describe("report helpers", () => {
  it("checks the period and writes safe CSV", () => {
    expect(periodProblem("2026-01-01", "2026-12-31")).toBeNull();
    expect(periodProblem("2026-02-01", "2026-01-31")).toBe(
      "The last day is on or after the first.",
    );
    expect(periodProblem("2025-01-01", "2026-01-02")).toBe(
      "A report covers at most 366 days.",
    );
    expect(periodProblem("2025-01-01", "2026-01-01")).toBeNull();
    expect(csvField('Kaveri, "Retail"')).toBe('"Kaveri, ""Retail"""');
    expect(csvField("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvField(6.5)).toBe("6.5");
    expect(toCsv(["A", "B"], [["x", 1]])).toBe("A,B\r\nx,1\r\n");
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
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeTruthy();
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
    expect(await screen.findByText("25.00%")).toBeTruthy();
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

  it("says so when no report is open to the viewer", () => {
    const { api: a } = api();
    render(<Reports api={a} today="2026-12-12" available={[]} />);
    expect(screen.getByText("No reports for you")).toBeTruthy();
  });
});
