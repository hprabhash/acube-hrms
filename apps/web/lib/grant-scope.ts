// Whether the session holds a permission for every branch, not only some (RBAC scope). Some
// writes need it, such as the exit settings (IMP-124); the page offers the form only then, and the
// API checks again.
export type Grant = { code: string; scope: string; branchIds?: readonly string[] };

export function holdsForAllBranches(grants: readonly Grant[], code: string): boolean {
  return grants.some((g) => g.code === code && g.scope === "all");
}

/** A page's permission checks: `can` for any scope, `canAll` for a grant covering every branch,
 * which a write the API keeps to all-branch holders needs (scope sweep, 2026-12-24). */
export function sessionChecks(grants: readonly Grant[]): { can: (...codes: string[]) => boolean; canAll: (...codes: string[]) => boolean } {
  const codes = new Set(grants.map((g) => g.code));
  const all = new Set(grants.filter((g) => g.scope === "all").map((g) => g.code));
  return { can: (...c) => c.some((x) => codes.has(x)), canAll: (...c) => c.some((x) => all.has(x)) };
}
