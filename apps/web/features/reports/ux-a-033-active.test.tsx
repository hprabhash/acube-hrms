// UX-A-033 (HRDashboard.dc.html L1549-1550; D-78 (8)): the KPI band splits "Total employees" from
// "Active" (working, excluding notice period and long leave), the Active count with its change since
// the end of last month, read from the headcount report on that day. Fictional data only.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { PeopleOverview } from "./overview";

const hq = { id: "b1", name: "Head office" };
const move = (from: string, to: string) => ({
  from, to, opening: 12, closing: 13, joiners: 1, leavers: 0, voluntaryLeavers: 0, involuntaryLeavers: 0, attritionPercent: "0.00",
  rolling12: { from, to, opening: 12, closing: 13, leavers: 0, voluntaryLeavers: 0, involuntaryLeavers: 0, attritionPercent: "0.00" }, months: [],
});

describe("Total employees and Active (UX-A-033)", () => {
  it("draws both cells, Active with its change since last month", async () => {
    const { api, calls } = routedApi((c) => {
      const q = new URLSearchParams(c.search);
      if (c.url === "/reports/headcount" && q.get("on") === "2026-11-30") return [200, { on: "2026-11-30", total: 12, active: 12, rows: [{ branch: hq, department: null, total: 12, active: 12 }] }];
      if (c.url === "/reports/headcount") return [200, { on: "2026-12-12", total: 13, active: 11, rows: [{ branch: hq, department: null, total: 13, active: 11 }] }];
      if (c.url === "/reports/movement") return [200, move(q.get("from")!, q.get("to")!)];
      return [404, { status: 404, title: "Not found" }];
    });
    render(<PeopleOverview api={api} today="2026-12-12" can={{ leave: false, attendance: false, approvals: false }} />);
    const kpis = await screen.findByRole("region", { name: "Key figures" });
    const cell = (label: string) => within(kpis).getByText(label).parentElement!;
    expect(await within(cell("Total employees")).findByText("13")).toBeTruthy();
    expect(within(cell("Total employees")).getByText(/^People employed in/)).toBeTruthy();
    expect(await within(cell("Active")).findByText("11")).toBeTruthy();
    expect(within(cell("Active")).getByText("−1 vs Nov")).toBeTruthy();
    expect(within(cell("Active")).getByText("Working, excluding notice period and long leave")).toBeTruthy();
    expect(within(kpis).queryByText("Headcount today")).toBeNull();
    expect(calls.some((c) => c.url === "/reports/headcount" && c.search.includes("on=2026-11-30"))).toBe(true);
  });
});
