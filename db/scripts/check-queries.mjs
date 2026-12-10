// Fails if a query on a tenant table does not filter by tenant_id (ADR-004, ADR-008).
// Row-level security is the second barrier; this check keeps the first one honest.
// Usage: node db/scripts/check-queries.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = new URL("../queries/", import.meta.url);
// Queries allowed without an explicit tenant filter, with the reason.
const exempt = new Map([
  [
    "platform.sql",
    "platform zone (acube_platform): tenants and platform tables",
  ],
]);
const exemptQueries = new Map([
  ["CreateOIDCFlow", "oidc_sign_in_flows has no tenant"],
  ["ConsumeOIDCFlow", "oidc_sign_in_flows has no tenant"],
  ["DeleteExpiredOIDCFlows", "oidc_sign_in_flows has no tenant"],
]);

const failures = [];
const grantKindFailures = [];
let checked = 0;
let functionCalls = 0;
for (const file of readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  if (exempt.has(file)) continue;
  const text = readFileSync(
    join(dir.pathname.replace(/^\/([A-Za-z]:)/, "$1"), file),
    "utf8",
  );
  for (const block of text.split(/^-- name: /m).slice(1)) {
    const name = block.split(/\s/)[0];
    if (exemptQueries.has(name)) continue;
    const sql = block.replace(/--.*$/gm, "");
    // A query that reads only from schema app functions (no table) is scoped by the
    // SECURITY DEFINER function itself, from the binding or the raw token (Prompt 06).
    const body = sql.slice(sql.indexOf("\n") + 1); // drop the "Name :kind" line
    const sources = [...body.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+([\w.]+)/gi)].map((m) => m[1]);
    const onlyFunctions = /^\s*SELECT\b/i.test(body) && sources.every((s) => /^app\.\w+$/i.test(s)) &&
      /\bapp\.\w+\s*\(/i.test(body);
    if (onlyFunctions) { functionCalls++; continue; }
    checked++;
    const filtered = /tenant_id\s*=\s*@tenant_id/.test(sql);
    const insertsTenant =
      /^\s*INSERT\s+INTO\s+\w+\s*\(\s*tenant_id\b/im.test(sql) &&
      /VALUES\s*\(\s*@tenant_id/i.test(sql);
    if (!filtered && !insertsTenant) failures.push(`${file}: ${name}`);
    // Design 11.5: may_assign rows never authorize anything. Every query that reads
    // role_permissions must keep only use rows (aliased rp, or the table name itself).
    if (/\brole_permissions\b/i.test(body) && !/\b(?:rp|role_permissions)\.grant_kind\s*=\s*'use'/i.test(sql)) {
      grantKindFailures.push(`${file}: ${name}`);
    }
  }
}
if (grantKindFailures.length) {
  console.error("Queries reading role_permissions without grant_kind = 'use':\n  " + grantKindFailures.join("\n  "));
  process.exit(1);
}
if (failures.length) {
  console.error("Queries without a tenant filter:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log(
  `PASS tenant filter check (${checked} queries checked, ${functionCalls} definer-function calls, ${exemptQueries.size} exempt by name, ${exempt.size} file exempt)`,
);
