import { describe, expect, it } from "vitest";
import { holdsForAllBranches } from "./grant-scope";

describe("holdsForAllBranches", () => {
  it("is true only for a grant of the code that covers every branch (IMP-126, Codex)", () => {
    expect(holdsForAllBranches([{ code: "exits.manage", scope: "all", branchIds: [] }], "exits.manage")).toBe(true);
    expect(holdsForAllBranches([{ code: "exits.manage", scope: "branch", branchIds: ["b1"] }], "exits.manage")).toBe(false);
    expect(holdsForAllBranches([{ code: "exits.manage", scope: "branch", branchIds: ["b1"] }, { code: "exits.manage", scope: "all", branchIds: [] }], "exits.manage")).toBe(true);
    expect(holdsForAllBranches([{ code: "exits.clear.it", scope: "all", branchIds: [] }], "exits.manage")).toBe(false);
    expect(holdsForAllBranches([], "exits.manage")).toBe(false);
  });
});
