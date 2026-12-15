// Whether the session holds a permission for every branch, not only some (RBAC scope). Some
// writes need it, such as the exit settings (IMP-124); the page offers the form only then, and the
// API checks again.
export type Grant = { code: string; scope: string; branchIds?: readonly string[] };

export function holdsForAllBranches(grants: readonly Grant[], code: string): boolean {
  return grants.some((g) => g.code === code && g.scope === "all");
}
