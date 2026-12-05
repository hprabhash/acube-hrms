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
  ["FindSignInAccount", "pre-tenant lookup through app.find_sign_in_account"],
  ["FindSession", "pre-tenant lookup through app.find_session"],
  [
    "FindExternalIdentity",
    "pre-tenant lookup through app.find_external_identity",
  ],
  ["FindInvitation", "pre-tenant lookup through app.find_invitation"],
  ["FindPasswordReset", "pre-tenant lookup through app.find_password_reset"],
  ["NextEmployeeCode", "app.next_employee_code uses the transaction's tenant"],
  ["CreateOIDCFlow", "oidc_sign_in_flows has no tenant"],
  ["ConsumeOIDCFlow", "oidc_sign_in_flows has no tenant"],
  ["DeleteExpiredOIDCFlows", "oidc_sign_in_flows has no tenant"],
]);

const failures = [];
let checked = 0;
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
    checked++;
    const sql = block.replace(/--.*$/gm, "");
    const filtered = /tenant_id\s*=\s*@tenant_id/.test(sql);
    const insertsTenant =
      /^\s*INSERT\s+INTO\s+\w+\s*\(\s*tenant_id\b/im.test(sql) &&
      /VALUES\s*\(\s*@tenant_id/i.test(sql);
    if (!filtered && !insertsTenant) failures.push(`${file}: ${name}`);
  }
}
if (failures.length) {
  console.error("Queries without a tenant filter:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log(
  `PASS tenant filter check (${checked} queries checked, ${exemptQueries.size} exempt by name, ${exempt.size} file exempt)`,
);
