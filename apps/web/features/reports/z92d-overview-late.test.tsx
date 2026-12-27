// Z-92d (owner decision D-46; KL-98; HRDashboard.dc.html "Late" and "Outside office"): the people
// overview's Attendance today card shows today's late arrivals and outside-office check-ins, of the
// people who checked in today, from GET /attendance/today (counts only), narrowed by the branch
// filter. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { PeopleOverview } from "./overview";

function api() {
  return routedApi((c) => {
    if (c.url === "/reports/headcount") return [200, { on: "2026-12-12", total: 10, rows: [] }];
    if (c.url === "/reports/attendance") return [200, { from: "2026-12-12", to: "2026-12-12", rows: [] }];
    if (c.url === "/attendance/today") return [200, { date: "2026-12-12", checkedIn: 7, late: 2, outsideOffice: 1 }];
    return [404, { status: 404, title: "Not found" }];
  });
}

describe("late arrivals and outside-office check-ins today (Z-92d)", () => {
  it("counts them in the Attendance today card", async () => {
    const { api: client, calls } = api();
    render(<PeopleOverview api={client} today="2026-12-12" can={{ leave: false, attendance: true, approvals: false }} />);
    const card = screen.getByRole("region", { name: "Attendance today" });
    expect((await within(card).findByText("Late arrivals")).nextSibling?.textContent).toBe("2");
    expect(within(card).getByText("Outside office").nextSibling?.textContent).toBe("1");
    expect(within(card).getByText(/Late, early departures and outside office are of the 7 people who checked in today, by their shift and grace\./)).toBeTruthy();
    expect(calls.find((c) => c.url === "/attendance/today")!.search).toBe("");
  });

  it("is not asked for without attendance access", async () => {
    const { api: client, calls } = api();
    render(<PeopleOverview api={client} today="2026-12-12" can={{ leave: false, attendance: false, approvals: false }} />);
    await screen.findAllByRole("region");
    expect(calls.some((c) => c.url === "/attendance/today")).toBe(false);
  });
});
