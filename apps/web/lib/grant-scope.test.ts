import { describe, expect, it } from "vitest";
import { holdsForAllBranches, sessionChecks } from "./grant-scope";

describe("holdsForAllBranches", () => {
  it("is true only for a grant of the code that covers every branch (IMP-126, Codex)", () => {
    expect(holdsForAllBranches([{ code: "exits.manage", scope: "all", branchIds: [] }], "exits.manage")).toBe(true);
    expect(holdsForAllBranches([{ code: "exits.manage", scope: "branch", branchIds: ["b1"] }], "exits.manage")).toBe(false);
    expect(holdsForAllBranches([{ code: "exits.manage", scope: "branch", branchIds: ["b1"] }, { code: "exits.manage", scope: "all", branchIds: [] }], "exits.manage")).toBe(true);
    expect(holdsForAllBranches([{ code: "exits.clear.it", scope: "all", branchIds: [] }], "exits.manage")).toBe(false);
    expect(holdsForAllBranches([], "exits.manage")).toBe(false);
  });
});

describe("sessionChecks", () => {
  // The scope sweep of 2026-12-24 (KL-118 follow-up): pages offer controls the API refuses to a
  // branch-limited holder unless they ask canAll, not can.
  it("can is true for any scope, canAll only for a grant covering every branch", () => {
    const { can, canAll } = sessionChecks([
      { code: "leave.manage", scope: "branch", branchIds: ["b1"] },
      { code: "payroll.runs.view", scope: "all", branchIds: [] },
    ]);
    expect(can("leave.manage")).toBe(true);
    expect(canAll("leave.manage")).toBe(false);
    expect(canAll("payroll.runs.view")).toBe(true);
    expect(canAll("leave.manage", "payroll.runs.view")).toBe(true);
    expect(can("exits.manage")).toBe(false);
    expect(canAll()).toBe(false);
  });
});
