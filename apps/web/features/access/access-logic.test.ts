// Users and roles (04-01 to 04-03): the effective permissions a person's grants give, and the
// words for each recorded refusal. The database decides; these only describe its answers.
import { describe, expect, it } from "vitest";
import { effectivePermissions, grantNeedsApproval, refusalMessage } from "./access-logic";

const roles = [
  { id: "r-emp", key: "employee", name: "Employee", isSystem: true, version: 1, mayAssign: [], permissions: [{ code: "holidays.view", scope: "all", branchIds: [] }] },
  {
    id: "r-hr",
    key: "hr",
    name: "HR",
    isSystem: true,
    version: 4,
    mayAssign: ["holidays.view"],
    permissions: [
      { code: "employees.records.view", scope: "all", branchIds: [] },
      { code: "holidays.view", scope: "all", branchIds: [] },
    ],
  },
  { id: "r-pm", key: "project_manager", name: "Project manager", isSystem: true, version: 2, mayAssign: [], permissions: [{ code: "projects.master.view", scope: "all", branchIds: [] }] },
] as const;

describe("effectivePermissions", () => {
  it("combines grants per code: rights, branch scope and the roles they come from", () => {
    const rows = effectivePermissions(
      [
        { id: "g1", role: { id: "r-emp", key: "employee", name: "Employee" }, allBranches: true, branchIds: [] },
        { id: "g2", role: { id: "r-hr", key: "hr", name: "HR" }, allBranches: false, branchIds: ["b1", "b2"] },
      ],
      roles,
    );
    expect(rows).toEqual([
      { code: "employees.records.view", use: true, mayAssign: false, allBranches: false, branchIds: ["b1", "b2"], from: ["HR"] },
      { code: "holidays.view", use: true, mayAssign: true, allBranches: true, branchIds: [], from: ["Employee", "HR"] },
    ]);
  });

  it("merges branch lists without duplicates and ignores roles it does not know", () => {
    const rows = effectivePermissions(
      [
        { id: "g2", role: { id: "r-hr", key: "hr", name: "HR" }, allBranches: false, branchIds: ["b2"] },
        { id: "g3", role: { id: "r-x", key: "x", name: "Gone" }, allBranches: true, branchIds: [] },
        { id: "g4", role: { id: "r-pm", key: "project_manager", name: "Project manager" }, allBranches: false, branchIds: ["b1", "b2"] },
      ],
      roles,
    );
    expect(rows.find((r) => r.code === "employees.records.view")).toMatchObject({ allBranches: false, branchIds: ["b2"] });
    expect(rows.map((r) => r.code)).toEqual(["employees.records.view", "holidays.view", "projects.master.view"]);
  });
});

describe("grantNeedsApproval", () => {
  it("is true when the role holds use of, or may assign for, a sensitive code", () => {
    const sensitive = new Set(["employees.records.view"]);
    expect(grantNeedsApproval(roles[1], sensitive)).toBe(true);
    expect(grantNeedsApproval(roles[2], sensitive)).toBe(false);
    expect(grantNeedsApproval({ ...roles[2], mayAssign: ["employees.records.view"] }, sensitive)).toBe(true);
  });
});

describe("refusalMessage", () => {
  it("explains each recorded refusal, and falls back for anything else", () => {
    expect(refusalMessage("delegation_self")).toMatch(/your own access/);
    expect(refusalMessage("delegation_missing_may_assign")).toMatch(/never granted in part/);
    expect(refusalMessage("delegation_branch_scope")).toMatch(/outside your own/);
    // KL-20 (Z-08): a containment that no other administrator could approve.
    expect(refusalMessage("no_eligible_approver")).toBe(
      "No other administrator can approve this. Another organisation administrator with all-branch access, signed in with two-step verification, is needed.",
    );
    expect(refusalMessage("not_dominant")).toMatch(/rights you may not assign/);
    expect(refusalMessage("delegation_last_admin")).toMatch(/administrator must remain/);
    expect(refusalMessage("restricted_actor")).toMatch(/recovery/);
    expect(refusalMessage(undefined)).toBe("You don't have permission to do this.");
  });
});
