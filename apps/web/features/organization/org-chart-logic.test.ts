// The reporting structure behind Organisation › Org chart (ORG-007; Organisation.dc.html
// L1020-1075): a forest built from the directory's reporting managers, and the chart's pan and
// zoom arithmetic.
import { describe, expect, it } from "vitest";
import { buildChart, clampZoom, fitView, initials, type ChartPerson } from "./org-chart-logic";

const p = (id: string, manager: string | null, status: ChartPerson["status"] = "active"): ChartPerson => ({
  id,
  name: `Person ${id}`,
  title: "Engineer",
  team: "Engineering",
  managerId: manager,
  status,
});

describe("buildChart", () => {
  it("roots the tree at people without a manager in the company, with direct and total reports", () => {
    const chart = buildChart([p("ceo", null), p("a", "ceo"), p("b", "ceo"), p("a1", "a"), p("a2", "a"), p("a1x", "a1")]);
    expect(chart.roots.map((r) => r.person.id)).toEqual(["ceo"]);
    const ceo = chart.roots[0]!;
    expect(ceo.kids.map((k) => k.person.id)).toEqual(["a", "b"]);
    expect(ceo.total).toBe(5);
    const a = ceo.kids[0]!;
    expect(a.kids.map((k) => k.person.id)).toEqual(["a1", "a2"]);
    expect(a.total).toBe(3);
    expect(a.kids[0]!.kids.map((k) => k.person.id)).toEqual(["a1x"]);
  });

  it("leaves out joiners who have not joined and people who have left", () => {
    const chart = buildChart([p("ceo", null), p("j", "ceo", "onboarding"), p("x", "ceo", "exited"), p("n", "ceo", "on_notice")]);
    expect(chart.roots[0]!.kids.map((k) => k.person.id)).toEqual(["n"]);
    expect(chart.people).toBe(2);
  });

  it("makes a root of anyone whose manager is not shown, and orders roots by team size", () => {
    const chart = buildChart([p("solo", null), p("ceo", null), p("a", "ceo"), p("orphan", "gone")]);
    expect(chart.roots.map((r) => r.person.id)).toEqual(["ceo", "orphan", "solo"]);
  });

  it("counts a person once when pages repeat them", () => {
    const chart = buildChart([p("ceo", null), p("a", "ceo"), p("ceo", null), p("a", "ceo")]);
    expect(chart.people).toBe(2);
    expect(chart.roots).toHaveLength(1);
    expect(chart.roots[0]!.kids).toHaveLength(1);
  });

  it("builds a very deep chain without overflowing the stack (Codex, IMP-139)", () => {
    const chain = [p("0", null), ...Array.from({ length: 20_000 }, (_, i) => p(String(i + 1), String(i)))];
    const chart = buildChart(chain);
    expect(chart.people).toBe(20_001);
    expect(chart.roots[0]!.total).toBe(20_000);
  });

  it("survives a reporting loop without recursing forever", () => {
    const chart = buildChart([p("a", "b"), p("b", "a"), p("c", "a")]);
    expect(chart.people).toBe(3);
    const ids = new Set<string>();
    const walk = (n: (typeof chart.roots)[number]) => {
      ids.add(n.person.id);
      n.kids.forEach(walk);
    };
    chart.roots.forEach(walk);
    expect([...ids].sort()).toEqual(["a", "b", "c"]);
  });
});

describe("view arithmetic", () => {
  it("keeps zoom between 20% and 150% in 10% steps", () => {
    expect(clampZoom(0.05)).toBe(0.2);
    expect(clampZoom(2)).toBe(1.5);
    expect(clampZoom(1.04)).toBe(1);
    expect(clampZoom(0.86)).toBe(0.9);
  });

  it("fits the chart into the viewport, never above 100%, and centres it", () => {
    expect(fitView({ width: 600, height: 400 }, { width: 1200, height: 600 })).toEqual({ x: 0, y: 0, z: 0.5 });
    expect(fitView({ width: 1600, height: 900 }, { width: 800, height: 300 })).toEqual({ x: 0, y: 0, z: 1 });
    // A wide chart is shrunk below 50% so that it fits (Codex, IMP-139).
    expect(fitView({ width: 600, height: 600 }, { width: 2400, height: 400 })).toEqual({ x: 0, y: 0, z: 0.2 });
  });

  it("makes initials from the first and last words", () => {
    expect(initials("Meenakshi Sundaram Ramachandran")).toBe("MR");
    expect(initials("Devi")).toBe("D");
    expect(initials("  ")).toBe("?");
  });
});
