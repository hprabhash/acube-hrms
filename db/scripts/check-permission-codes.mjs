// Fails if app.permission_codes, as seeded by the migrations, differs from the
// contract's x-acube-permission-catalogue (Prompt 06, design 11.3 and 11.7).
// Checks: the same set of codes; scope = platform exactly for platform.* codes; every
// seeded row states sensitive explicitly (true or false); the sensitive set equals the
// design's list. Usage: node db/scripts/check-permission-codes.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

// The contract catalogue: top-level keys of x-acube-permission-catalogue.
const contract = readFileSync(join(root, "openapi/src/openapi.yaml"), "utf8");
const start = contract.indexOf("\nx-acube-permission-catalogue:");
if (start < 0) throw new Error("x-acube-permission-catalogue not found in the contract");
const contractCodes = new Set();
for (const line of contract.slice(start + 1).split("\n").slice(1)) {
  if (/^\S/.test(line)) break;
  const m = line.match(/^ {2}([a-z][a-z_]*(?:\.[a-z][a-z_]*)+):/);
  if (m) contractCodes.add(m[1]);
}

// The seeded rows: every (code, scope, delegation_policy, sensitive) tuple inserted into
// app.permission_codes by an Up section, in migration order.
const seeded = new Map();
const migrations = join(root, "db/migrations");
for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
  const up = readFileSync(join(migrations, file), "utf8").split("-- +goose Down")[0];
  for (const block of up.matchAll(/INSERT INTO app\.permission_codes\s*\(([^)]*)\)\s*VALUES([\s\S]*?);/g)) {
    const columns = block[1].split(",").map((c) => c.trim());
    if (columns.join(",") !== "code,scope,delegation_policy,sensitive")
      throw new Error(`${file}: app.permission_codes insert must name (code, scope, delegation_policy, sensitive)`);
    for (const row of block[2].matchAll(/\(\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*'([^']+)'\s*,\s*(true|false)\s*\)/g)) {
      seeded.set(row[1], { scope: row[2], policy: row[3], sensitive: row[4] === "true", file });
    }
  }
  // A later migration may change a seeded code's sensitivity (00120, D-02b).
  for (const upd of up.matchAll(/UPDATE app\.permission_codes SET sensitive = (true|false)\s+WHERE code IN \(([^)]*)\)/g)) {
    for (const code of upd[2].matchAll(/'([^']+)'/g)) {
      const row = seeded.get(code[1]);
      if (!row) throw new Error(`${file}: changes the sensitivity of an unseeded code ${code[1]}`);
      row.sensitive = upd[1] === "true";
    }
  }
}

const designSensitive = new Set([
  "employees.bank.view", "employees.bank.manage",
  "employees.records.view", "employees.records.manage",
  "employees.erasure.manage", // IMP-185: erases a former employee's personal data
  "employees.documents.view", "employees.documents.manage",
  "projects.billing.view", "projects.billing.manage",
  // Salary data (IMP-078, IMP-079; RPT-003, SEC-005): an extension of the approved list (X-34),
  // kept by the owner on 2026-12-12. Granting the payroll or finance viewer role needs a second
  // admin's approval.
  "payroll.settings.manage", "payroll.salary.view", "payroll.salary.manage",
  "payroll.runs.view", "payroll.runs.manage", "payroll.runs.approve",
  // Onboarding (IMP-121, BR-ONB-001 provisional): onboarding.manage creates employee records and
  // reads the offered CTC, so granting HR it needs a second admin's approval, as salary codes do.
  "onboarding.manage",
  // Help desk (IMP-117): HR and Payroll tickets are confidential (salary, tax, personal matters),
  // so their queues' codes are sensitive; IT and Facilities are not.
  "helpdesk.hr.handle", "helpdesk.payroll.handle",
  // Exits (IMP-124, BR-EXT-001 provisional): exits.manage ends employment and sign-in and reads
  // the exit interview, so granting it needs a second admin's approval; the clearing codes do not.
  "exits.manage",
  // Appraisals (IMP-182): appraisals.manage reads confidential appraisals and ratings (00088 seeds it
  // sensitive; this list had not been updated, found while running IMP-185's gates).
  "appraisals.manage",
  // Account recovery (Z-05): owner decision D-03 makes "Recover user accounts" sensitive.
  "users.recovery.manage",
  // Payroll file exports (Z-09b2, D-08): the bank advice carries full account numbers, the
  // statutory files every employee's numbers and pay.
  "payroll.bank_advice.export", "payroll.filings.export", "payroll.reports.export",
  // The list exports of D-75 (00258): tax declarations, reimbursement claims and the loan recovery
  // schedule carry salary and tax data; and the ratings export (00268, D-78 (7)): ratings are
  // confidential. Each was seeded sensitive on purpose; this list had not been updated.
  "payroll.declarations.export", "payroll.reimbursements.export", "payroll.loans.export", "appraisals.export",
  // Custom roles (Z-12, D-02b): managing users and roles and company settings are sensitive.
  "access.roles.assign", "users.manage", "organization.settings.manage",
  // Statutory rules (Z-20, D-10): the payroll adviser's confirm-and-lock is sensitive.
  "payroll.statutory.confirm",
  // Retention terms (Z-42, D-19): the legal adviser's confirm-and-lock is sensitive.
  "privacy.retention.confirm",
]);

const failures = [];
for (const code of contractCodes) if (!seeded.has(code)) failures.push(`in the contract but not seeded: ${code}`);
for (const [code, row] of seeded) {
  if (!contractCodes.has(code)) failures.push(`seeded (${row.file}) but not in the contract: ${code}`);
  const expectedScope = code.startsWith("platform.") ? "platform" : "tenant";
  if (row.scope !== expectedScope) failures.push(`${code}: scope ${row.scope}, expected ${expectedScope}`);
  if (row.sensitive !== designSensitive.has(code)) failures.push(`${code}: sensitive ${row.sensitive}, design says ${designSensitive.has(code)}`);
}
if (failures.length) {
  console.error("Permission catalogue mismatch:\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log(`PASS permission codes: ${seeded.size} seeded codes equal the contract catalogue (${designSensitive.size} sensitive)`);
