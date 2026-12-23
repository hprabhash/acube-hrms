// Z-51j (KL-98; IMP-368; HRDashboard.dc.html KPI deltas "+4 vs Oct", "−0.8 pts"): the headcount
// against the end of last month (the movement report's closing headcount for last month), and the
// 12-month attrition against the 12 months to the end of last month (that report's rolling12).
// Fictional data.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PeopleOverview } from "./overview";
import { attritionDelta, countDelta } from "./overview-logic";

const dept = { id: "d1", name: "Engineering" };
const hq = { id: "b1", name: "Chennai head office" };
const move = (from: string, to: string, closing: number, rate: string | null, rolling: string | null) => ({
  from, to, opening: 10, closing, joiners: 1, leavers: 1, voluntaryLeavers: 1, involuntaryLeavers: 0, attritionPercent: rate, months: [],
  rolling12: { from: "2025-12-01", to, opening: 10, closing, leavers: 1, voluntaryLeavers: 1, involuntaryLeavers: 0, attritionPercent: rolling },
});

function api() {
  return routedApi((c) => {
    const q = new URLSearchParams(c.search);
    if (c.url === "/branches") return [200, { data: [] }];
    if (c.url === "/reports/headcount") return [200, { on: "2026-12-12", total: 13, rows: [{ branch: hq, department: dept, total: 13 }] }];
    if (c.url === "/reports/movement") {
      if (q.get("from") === "2026-11-01" && q.get("to") === "2026-11-30") return [200, move("2026-11-01", "2026-11-30", 9, "0.00", "9.50")];
      if (q.get("from") === "2026-12-01") return [200, move("2026-12-01", "2026-12-12", 13, "0.00", "8.70")];
      return [200, move(q.get("from")!, "2026-12-12", 13, "8.70", "8.70")];
    }
    return [404, { status: 404, title: "Not found" }];
  });
}

describe("KPI comparisons with last month", () => {
  it("words a count change and an attrition change in points", () => {
    expect(countDelta(13, 9, "2026-12-12")).toBe("+4 vs Nov");
    expect(countDelta(9, 13, "2026-12-12")).toBe("−4 vs Nov");
    expect(countDelta(9, 9, "2026-01-12")).toBe("No change vs Dec");
    expect(attritionDelta("8.70", "9.50")).toBe("−0.8 pts vs last month");
    expect(attritionDelta("9.50", "8.70")).toBe("+0.8 pts vs last month");
    expect(attritionDelta("8.70", null)).toBeNull();
    expect(attritionDelta(null, "8.70")).toBeNull();
  });

  it("shows them under the headcount and attrition KPIs", async () => {
    const { api: client, calls } = api();
    const { container } = render(<PeopleOverview api={client} today="2026-12-12" can={{ leave: false, attendance: false, approvals: false }} />);
    const kpis = await screen.findByRole("region", { name: "Key figures" });
    expect(await within(kpis).findByText("+4 vs Nov")).toBeTruthy();
    expect(await within(kpis).findByText("−0.8 pts vs last month")).toBeTruthy();
    expect(calls.some((c) => c.url === "/reports/movement" && c.search.includes("from=2026-11-01") && c.search.includes("to=2026-11-30"))).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
  });
});
