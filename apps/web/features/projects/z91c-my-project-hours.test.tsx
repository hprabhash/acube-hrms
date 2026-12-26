// Z-91c (PRJ-004; MyProjects.dc.html "Hours logged … this month", "Hours by client · All time"): My
// projects shows the person's own logged hours from GET /me/project-hours: this month on each
// current project, all time in the summary, and all time by client. Fictional data.
import { render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { MyProjects } from "./my-projects";

const assignment = (id: string, project: { id: string; code: string; name: string; client: { id: string; code: string; name: string } }, startDate = "2026-04-01", endDate: string | null = null) => ({
  id, project, employee: { id: "e2", employeeCode: "ATS-000102", displayName: "Divya Natarajan" },
  startDate, endDate, allocationPercent: "50.00", billable: true, roleOnProject: "Developer", version: '"1"',
});
const kaveri = { id: "c1", code: "KAV", name: "Kaveri Retail" };
const orbis = { id: "c2", code: "ORB", name: "Orbis Freight" };
const portal = { id: "p1", code: "NW-PORTAL", name: "Customer portal rebuild", client: kaveri };
const fleet = { id: "p2", code: "BP-TRACK", name: "Fleet tracking app", client: orbis };
const old = { id: "p3", code: "OLD", name: "Old work", client: kaveri };

function api(hoursFail = false) {
  return routedApi((c) => {
    if (c.url === "/me/assignments")
      return [200, { data: [assignment("a1", portal), assignment("a2", fleet), assignment("a3", old, "2025-01-01", "2025-12-31")], page: { limit: 100, nextCursor: null } }];
    if (c.url === "/me/project-hours")
      return hoursFail
        ? [500, { status: 500, title: "Server error" }]
        : [200, { month: "2026-12", data: [
            { project: portal, client: kaveri, totalHours: 326.5, monthHours: 41.5 },
            { project: old, client: kaveri, totalHours: 120, monthHours: 0 },
            { project: fleet, client: orbis, totalHours: 12, monthHours: 12 },
          ] }];
    return [404];
  });
}

describe("My projects hours", () => {
  // D-77 (UX-C-039): the design's "Hours this FY", once the API gives the financial year's hours.
  it("shows the hours this financial year, from 1 April, with this month's beside them", async () => {
    const { api: client } = routedApi((c) =>
      c.url === "/me/assignments"
        ? [200, { data: [assignment("a1", portal)], page: { limit: 100, nextCursor: null } }]
        : c.url === "/me/project-hours"
          ? [200, { month: "2026-12", yearFrom: "2026-04-01", data: [
              { project: portal, client: kaveri, totalHours: 326.5, monthHours: 41.5, yearHours: 210 },
              { project: fleet, client: orbis, totalHours: 12, monthHours: 12, yearHours: 12 },
            ] }]
          : [404],
    );
    render(<MyProjects api={client} today="2026-12-11" />);
    const summary = await screen.findByRole("list", { name: "Summary" });
    await waitFor(() => expect(summary.textContent).toMatch(/Hours this FY222 h/));
    expect(summary.textContent).toMatch(/Since 1 Apr 2026 · 53\.5 h this month/);
    expect(summary.textContent).not.toMatch(/Hours this month/);
  });

  it("shows this month's hours on each current project, the total, and hours by client", async () => {
    const { api: client } = api();
    const { container } = render(<MyProjects api={client} today="2026-12-11" />);
    const portalCard = (await screen.findByRole("heading", { level: 3, name: "Customer portal rebuild" })).closest("li")!;
    expect(await within(portalCard as HTMLElement).findByText("41.5 h this month")).toBeTruthy();
    const fleetCard = screen.getByRole("heading", { level: 3, name: "Fleet tracking app" }).closest("li")!;
    expect(within(fleetCard as HTMLElement).getByText("12 h this month")).toBeTruthy();
    const summary = screen.getByRole("list", { name: "Summary" });
    // The header card's figures (UX-C-039): this month's and all-time hours.
    expect(summary.textContent).toMatch(/Hours this month53\.5 h/);
    expect(summary.textContent).toMatch(/Total hours logged458\.5 h/);
    // The card's hours: all time, then this month (UX-C-040).
    expect(portalCard.textContent).toContain("326.5 h");
    const byClient = screen.getByRole("region", { name: "Hours by client" });
    expect(within(byClient).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Kaveri Retail446.5 h", "Orbis Freight12 h"]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it("keeps the projects when the hours cannot be read", async () => {
    const { api: client } = api(true);
    render(<MyProjects api={client} today="2026-12-11" />);
    const portalCard = (await screen.findByRole("heading", { level: 3, name: "Customer portal rebuild" })).closest("li")!;
    expect(await within(portalCard as HTMLElement).findByText("—")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Hours by client" })).toBeNull();
    expect(screen.getByRole("table", { name: "All my projects" })).toBeTruthy();
  });
});
