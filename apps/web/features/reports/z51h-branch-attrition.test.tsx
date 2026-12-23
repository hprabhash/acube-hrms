// Z-51h (KL-98; IMP-366; HRDashboard.dc.html "Branch statistics … 12-month attrition"): each branch's
// attrition over the 12 months to today, from the movement report narrowed to that branch (the same
// figure as the "Attrition, 12 months" KPI, D-24 (2)). Fictional data.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { routedApi } from "@/lib/fake-api";
import { axeViolations } from "@/test/axe";
import { PeopleOverview } from "./overview";

const hq = { id: "b1", name: "Chennai head office" };
const cbe = { id: "b2", name: "Coimbatore" };
const dept = { id: "d1", name: "Engineering" };
const branch = (x: { id: string; name: string }, code: string) => ({ ...x, code, city: x.name, state: "Tamil Nadu", status: "active", version: "1" });
const RATE: Record<string, string | null> = { b1: "10.80", b2: null, all: "8.70" };

function api() {
  return routedApi((c) => {
    const q = new URLSearchParams(c.search);
    const only = q.get("branchId");
    if (c.url === "/branches") return [200, { data: [branch(hq, "HQ"), branch(cbe, "CBE")] }];
    if (c.url === "/reports/headcount") {
      const rows = [{ branch: hq, department: dept, total: 8 }, { branch: cbe, department: dept, total: 5 }].filter((r) => !only || r.branch.id === only);
      return [200, { on: "2026-12-12", total: rows.reduce((s, r) => s + r.total, 0), rows }];
    }
    if (c.url === "/reports/movement") {
      const rate = RATE[only ?? "all"] ?? null;
      return [200, {
        from: q.get("from"), to: q.get("to"), opening: 10, closing: 13, joiners: 1, leavers: 1, voluntaryLeavers: 1, involuntaryLeavers: 0, attritionPercent: rate, months: [],
        rolling12: { from: "2025-12-13", to: q.get("to"), opening: 10, closing: 13, leavers: 1, voluntaryLeavers: 1, involuntaryLeavers: 0, attritionPercent: rate },
      }];
    }
    return [404, { status: 404, title: "Not found" }];
  });
}

describe("branch attrition in the people overview", () => {
  it("shows each branch's 12-month attrition, and the company's in the total row", async () => {
    const { api: client, calls } = api();
    const { container } = render(<PeopleOverview api={client} today="2026-12-12" can={{ leave: false, attendance: false, approvals: false }} />);
    const table = await screen.findByRole("table", { name: "Branch statistics" });
    expect(within(table).getByRole("columnheader", { name: "Attrition (12 months)" })).toBeTruthy();
    const row = (name: string) => within(table).getByRole("row", { name: new RegExp(name) });
    expect(await within(row("Chennai head office")).findByText("10.80%")).toBeTruthy();
    // No average headcount in the 12 months: no rate.
    expect(within(row("Coimbatore")).getByText("—")).toBeTruthy();
    expect(within(row("All branches")).getByText("8.70%")).toBeTruthy();
    const perBranch = calls.filter((c) => c.url === "/reports/movement" && new URLSearchParams(c.search).get("branchId"));
    expect(perBranch.map((c) => new URLSearchParams(c.search).get("branchId")).sort()).toEqual(["b1", "b2"]);
    expect(perBranch.every((c) => new URLSearchParams(c.search).get("to") === "2026-12-12")).toBe(true);
    expect(await axeViolations(container)).toEqual([]);
  });
});
