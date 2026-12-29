// D-77 (UX-E-119; MyAssets.dc.html admin "Requests per week · Last 8 weeks" and "By type · this
// quarter"): the insight row from the figures GET /asset-requests sends beside the queue; left out
// when it sends none. Fictional data.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { AssetRequests } from "./asset-requests";

const weeks = ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21"].map((from, i) => ({ from, count: [3, 0, 5, 2, 4, 1, 6, 2][i]! }));
const insights = { weeks, quarterFrom: "2026-10-01", quarterKinds: { new_item: 12, repair: 21, replacement: 9, return: 0 },
  loanersOut: 0, loanersOverdue: 0, resolution: { from: "2026-10-02", closed: 0, averageDays: null, withinSlaPercent: null } };

function queue(withInsights: boolean) {
  const fake = routedApi((c) =>
    c.url === "/asset-requests"
      ? [200, { data: [], page: { limit: 25, nextCursor: null }, statusCounts: { submitted: 0, approved: 0, rejected: 0, with_vendor: 0, ready: 0, closed: 0, cancelled: 0 }, kindCounts: { new_item: 0, repair: 0, replacement: 0, return: 0 }, ...(withInsights ? { insights } : {}) }]
      : [500],
  );
  return render(<AssetRequests api={fake.api} canManage myEmployeeId="e1" />);
}

describe("the asset requests insight row", () => {
  it("draws requests per week for the last 8 weeks and this quarter's requests by type", async () => {
    const { container } = queue(true);
    const perWeek = await screen.findByRole("region", { name: "Requests per week" });
    const bars = within(perWeek).getByRole("list", { name: "Requests in each of the last 8 weeks" });
    const items = within(bars).getAllByRole("listitem");
    expect(items).toHaveLength(8);
    expect(items[0]!.textContent).toMatch(/Week of 2 Nov.*3/);
    expect(items[7]!.textContent).toMatch(/Week of 21 Dec.*2/);
    expect(within(perWeek).getByText("23 in 8 weeks")).toBeTruthy();
    const byType = screen.getByRole("region", { name: "By type" });
    expect(within(byType).getByText("42 this quarter")).toBeTruthy();
    expect(within(byType).getByRole("img", { name: "Requests by type this quarter: Repair 21, New item 12, Replacement 9" })).toBeTruthy();
    expect(within(byType).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Repair21", "New item12", "Replacement9"]);
    expect(within(byType).getByText(/Since 1 Oct 2026/)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("is left out when the API sends no figures", async () => {
    queue(false);
    await screen.findByRole("heading", { name: "Requests to IT" });
    expect(screen.queryByRole("region", { name: "Requests per week" })).toBeNull();
    expect(screen.queryByRole("region", { name: "By type" })).toBeNull();
  });
});
