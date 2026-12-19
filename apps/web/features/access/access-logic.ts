// What a person's grants add up to, and words for the database's recorded refusals (design
// security-and-access §1 to §4). Display only: the database decides every change.
import type { Grant, Role } from "./access-client";

type RoleLike = Pick<Role, "id" | "permissions" | "mayAssign">;
type GrantLike = Pick<Grant, "role" | "allBranches" | "branchIds"> & { id?: string };

export type EffectiveRow = {
  code: string;
  use: boolean;
  mayAssign: boolean;
  allBranches: boolean;
  branchIds: string[];
  from: string[];
};

/** Combines grants per code: use and may assign kept apart, branch scope merged, source roles named. */
export function effectivePermissions(grants: readonly GrantLike[], roles: readonly RoleLike[]): EffectiveRow[] {
  const byId = new Map(roles.map((r) => [r.id, r]));
  const out = new Map<string, EffectiveRow>();
  for (const g of grants) {
    const role = byId.get(g.role.id);
    if (!role) continue;
    const add = (code: string, right: "use" | "mayAssign") => {
      const row = out.get(code) ?? { code, use: false, mayAssign: false, allBranches: false, branchIds: [], from: [] };
      row[right] = true;
      if (g.allBranches) {
        row.allBranches = true;
        row.branchIds = [];
      } else if (!row.allBranches) {
        row.branchIds = Array.from(new Set([...row.branchIds, ...g.branchIds])).sort();
      }
      if (!row.from.includes(g.role.name)) row.from = [...row.from, g.role.name].sort();
      out.set(code, row);
    };
    for (const p of role.permissions) add(p.code, "use");
    for (const c of role.mayAssign) add(c, "mayAssign");
  }
  return Array.from(out.values()).sort((a, b) => (a.code < b.code ? -1 : 1));
}

/** The role gives use of, or may assign for, a sensitive code (v16 11.7, Triggers B and C). */
export function grantNeedsApproval(role: Pick<Role, "permissions" | "mayAssign">, sensitive: ReadonlySet<string>): boolean {
  return role.permissions.some((p) => sensitive.has(p.code)) || role.mayAssign.some((c) => sensitive.has(c));
}

const REFUSALS: Record<string, string> = {
  delegation_self: "You can't change your own access. Ask another administrator.",
  delegation_missing_may_assign:
    "You can't assign this role: it includes a permission you may not assign. Roles are never granted in part.",
  delegation_branch_scope: "Those branches are outside your own assignment scope.",
  not_dominant: "This person holds rights you may not assign, so you can't act on their access. Ask an administrator with broader rights.",
  delegation_last_admin: "At least one active organisation administrator must remain. Add or approve another administrator first.",
  restricted_actor: "You can't act on this account while its account recovery is open.",
  // KL-20 (Z-08): a containment that no other administrator could approve (IMP-002a).
  no_eligible_approver:
    "No other administrator can approve this. Another organisation administrator with all-branch access, signed in with two-step verification, is needed.",
  approver_ineligible:
    "You can't decide this request. Only an organisation administrator with all-branch access, signed in with two-step verification, who neither asked for it nor is the person concerned, may.",
};

/** Words for a recorded refusal (docs/api/ERRORS.md, access refusals). */
export function refusalMessage(code: string | undefined): string {
  return (code && REFUSALS[code]) || "You don't have permission to do this.";
}
