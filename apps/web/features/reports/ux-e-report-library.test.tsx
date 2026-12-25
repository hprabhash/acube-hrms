// UX-E-414 to UX-E-421 (Reports.dc.html): the report library, saved reports first, the period
// control in the report card, the bar block above the table, the export bar and the pages of a
// long table. Fictional data.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { Reports } from "./reports";
import { presetOf, presetRange } from "./report-library";

const leaveRow = (i: number) => ({
  leaveType: { id: `t${i}`, code: `L${i}`, name: `Leave type ${i}`, paid: true },
  approvedDays: i,
  approvedRequests: 1,
  pendingRequests: 0,
  people: 1,
});

function api(rows = 2) {
  return routedApi((c) => {
    if (c.url === "/branches" || c.url === "/departments") return [200, { data: [] }];
    if (c.url === "/reports/saved")
      return [200, { attachmentsOn: false, emailReady: true, roles: [], data: [{ id: "s1", name: "Monthly headcount", reportKey: "headcount" }] }];
    if (c.url === "/reports/leave")
      return [200, { from: "2026-12-01", to: "2026-12-12", rows: Array.from({ length: rows }, (_, i) => leaveRow(i + 1)) }];
    if (c.url === "/reports/headcount") return [200, { on: "2026-12-12", total: 0, rows: [] }];
    return [404];
  });
}

describe("the report library", () => {
  it("lists the reports by module with descriptions, saved reports first, and searches them", async () => {
    const { container } = render(<Reports api={api().api} today="2026-12-12" available={["headcount", "leave"]} canExport />);
    const lib = screen.getByRole("navigation", { name: "Report library" });
    const saved = await within(lib).findByRole("list", { name: "Saved reports" });
    expect(within(saved).getByRole("link", { name: /Monthly headcount/ }).getAttribute("href")).toBe("/reports/saved/s1");
    const people = within(lib).getByRole("list", { name: "People" });
    const head = within(people).getByRole("button", { name: "Headcount" });
    expect(head.getAttribute("aria-current")).toBe("true");
    expect(head.getAttribute("aria-describedby")).toBeTruthy();
    expect(within(lib).getByText("Who is employed on a day, by branch and department")).toBeTruthy();
    await userEvent.type(within(lib).getByRole("searchbox", { name: "Search reports" }), "leave");
    expect(within(lib).queryByRole("button", { name: "Headcount" })).toBeNull();
    await userEvent.click(within(lib).getByRole("button", { name: "Leave" }));
    expect(await screen.findByRole("table", { name: "Leave by type" })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("collapses and expands the groups", async () => {
    render(<Reports api={api().api} today="2026-12-12" available={["headcount", "leave"]} />);
    const lib = screen.getByRole("navigation", { name: "Report library" });
    await userEvent.click(within(lib).getByRole("button", { name: "Collapse all groups" }));
    expect(within(lib).queryByRole("button", { name: "Headcount" })).toBeNull();
    await userEvent.click(within(lib).getByRole("button", { name: "Expand all groups" }));
    expect(within(lib).getByRole("button", { name: "Headcount" })).toBeTruthy();
  });

  it("sets the period from the card's Month, Quarter and Year control", async () => {
    const { api: a, calls } = api();
    render(<Reports api={a} today="2026-12-12" available={["leave"]} />);
    const card = await screen.findByRole("region", { name: "Leave by type" });
    const period = within(card).getByRole("radiogroup", { name: "Period" });
    expect(within(period).getByRole("radio", { name: "Year" }).getAttribute("aria-checked")).toBe("true");
    await userEvent.click(within(period).getByRole("radio", { name: "Month" }));
    await screen.findByRole("table", { name: "Leave by type" });
    expect(calls.filter((c) => c.url === "/reports/leave").at(-1)?.search).toContain("from=2026-12-01");
    expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("2026-12-01");
  });

  it("draws the bar block above the table and the export bar below it", async () => {
    render(<Reports api={api().api} today="2026-12-12" available={["leave"]} canExport />);
    const card = await screen.findByRole("region", { name: "Leave by type" });
    expect(within(card).getByRole("img", { name: "Leave by type: Leave type 2 2, Leave type 1 1" }).compareDocumentPosition(within(card).getByRole("table")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const bar = within(card).getByRole("group", { name: "Export" });
    for (const f of ["CSV", "Excel", "PDF"]) expect(within(bar).getByRole("button", { name: `Export ${f}` })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Save this report" })).toBeTruthy();
  });

  it("pages a long table 25 rows at a time", async () => {
    render(<Reports api={api(30).api} today="2026-12-12" available={["leave"]} />);
    const table = await screen.findByRole("table", { name: "Leave by type" });
    expect(within(table).getAllByRole("row")).toHaveLength(26);
    const pages = screen.getByRole("navigation", { name: "Leave by type pages" });
    expect(within(pages).getByText("1–25 of 30")).toBeTruthy();
    await userEvent.click(within(pages).getByRole("button", { name: "Next" }));
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    expect(within(pages).getByRole("button", { name: "Next" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("period presets", () => {
  it("are the calendar month, quarter and year to today", () => {
    expect(presetRange("month", "2026-11-20")).toEqual({ from: "2026-11-01", to: "2026-11-20" });
    expect(presetRange("quarter", "2026-11-20")).toEqual({ from: "2026-10-01", to: "2026-11-20" });
    expect(presetRange("year", "2026-11-20")).toEqual({ from: "2026-01-01", to: "2026-11-20" });
    expect(presetOf("2026-03-04", "2026-11-20", "2026-11-20")).toBeNull();
  });
});
