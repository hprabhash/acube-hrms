// Fails if the audit event names in the migrations disagree with the API contract
// (Prompt 06 Gate 1, G1R-F5 and the final branch correction; design 11.19).
// The contract's tenant event names are every name in an x-acube-audit value (values may
// list several names separated by " / "), except "none" and the platform.* names, which
// go to platform_audit_events and are never written by acube_app.
// Checks:
//   1. app.application_audit_actions (the acube_app allowlist) and
//      app.database_audit_actions (names reserved for database functions) are disjoint;
//   2. together they cover every contract tenant name;
//   3. every allowlisted name is a contract name, exactly (no lookalikes);
//   4. every reserved name is a contract name, or one of the documented database-only
//      names that have no contract operation;
//   5. every name a database function writes (app.write_audit) is reserved, and every name
//      written to the platform log (app.write_platform_audit) is a contract platform name
//      or a documented database-only name;
//   6. no migration inserts into audit_events directly except app.write_audit and
//      app.write_unauthenticated_audit (Gate 1 F2), so every database-written name passes
//      through check 5 (independent review F4).
// Usage: node db/scripts/check-audit-actions.mjs
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const NAME = /^[a-z][a-z_]*(\.[a-z][a-z_]*)+$/;
// Written by the database with no contract counterpart (design 11.19): recovery-code
// sign-in completions. Renaming them would change their meaning, which is not decided.
// 00009 adds the Stage D database-only names (r5 D.3, D.4) unit by unit, as their writers
// are added.
const DATABASE_ONLY = new Set([
  "employee.personal_data_erased", // IMP-185: written by app.erase_personal_data when an erasure is approved
  "retention.purged", // IMP-185: written by the worker's retention run (system)
  "auth.recovery_code_used",
  "platform.recovery_code_used",
  "platform.totp_enrolment_failed", // r5 C.6 and D.4 #5 (E10, migration 00062, IMP-129)
  "user.action_refused", // r5 D.3 #22: a Part F refusal
  "employee.aadhaar_purged", // written only by app.purge_aadhaar_after_exit (00081, IMP-170): no API writer
  "report.schedule_sent", // written only by app.report_schedules_run, the worker's job (00086, IMP-180): no API writer
  "report.schedule_file_sent", // written only by app.queue_report_file with the file it queues (00237, Z-92a2, D-40): no API writer
  "attendance_flag.reopened", // written only by app.reopen_flag_on_correction when a correction is approved (00104, IMP-227)
  "attendance_flag.reraised", // written only by app.attendance_flag_kind_guard when a dismissed flag is raised again as the other kind (00177, IMP-307)
  "attendance.device_punches_received", // written only by app.device_push when a biometric device's push has records (00184, Z-33b, IMP-314)
  "auth.password_rehashed", // written only by app.auth_rehash_password after a password sign-in (00107, KL-46)
  "auth.reauth_failed", // written only by app.auth_record_reauth_failure after a wrong re-authentication (00105, D-04)
  "auth.reauth_locked", // written only by app.auth_record_reauth_failure when it starts a lock (00105, D-04)
  // r5 D.3 #1-#5: sensitive-role grant requests (unit D3)
  "role_grant.requested",
  "role_grant.approved",
  "role_grant.rejected",
  "role_grant.cancelled",
  "role_grant.invalidated",
  // r5 D.3 #6-#10: role-change requests (unit D4)
  "role_change.requested",
  "role_change.applied",
  "role_change.rejected",
  "role_change.cancelled",
  "role_change.invalidated",
  "user.invitation_revoked", // r5 D.3 #23 (D1 widened: reissue, admin_revoke; unit D5)
  "first_admin.invitation_reissued", // r5 D.3 #30 (unit D6b)
  "platform.first_admin_invitation_reissued", // r5 platform log #1 (unit D6b)
  // r5 D.3 #24-#29 and platform log #2 (unit D6c)
  "second_admin.requested",
  "second_admin.cancelled",
  "second_admin.expired",
  "second_admin.fulfilled",
  "second_admin.completed",
  "second_admin.voided",
  "platform.second_admin_fulfilled",
  // 00111 (Z-08, D-07 (7)): every second-admin step in the platform log (trigger, no platform user)
  "platform.second_admin_requested",
  "platform.second_admin_cancelled",
  "platform.second_admin_expired",
  "platform.second_admin_completed",
  "platform.second_admin_voided",
  // 00117 (Z-09c, D-08): the security alerts in the platform log (no platform user)
  "platform.security_alert",
  // r5 D.3 #11-#15 and #21 (unit D7b)
  "account_action.requested",
  "account_action.approved",
  "account_action.rejected",
  "account_action.cancelled",
  "account_action.invalidated",
  "user.recovery_restricted",
  // r5 D.3 #31 and #34-#36 (unit D7e)
  "clearance.started",
  "clearance.invalidated",
  "clearance.expired",
  "clearance.cancelled",
  "clearance.superseded", // 00111 (Z-08, D-07 (10)): an attempt replaced by a newer one
  // r5 D.3 #16, #32 and #33 (unit D7f)
  "clearance.email_requested",
  "clearance.completed",
  "user.email_changed",
  // r5 D.3 #37-#40 and platform log #3-#4 (unit D8b)
  "company_suspension.requested",
  "company_suspension.cancelled",
  "company_suspension.actioned",
  "company_suspension.dismissed",
  "platform.suspension_request_actioned",
  "platform.suspension_request_dismissed",
  // r5 D.3 #19 and #20 (unit D9a)
  "user.protection_cleared",
  "user.trusted_devices_revoked",
  // 00170 (Z-30c, IMP-298): app.recount_leave, on a weekly-off change or a published holiday calendar.
  "leave.recounted",
  // 00191 (Z-36, D-26 (3), (4)): triggers, when an assignment or project stops being billable and
  // when an employee's last working day is set.
  "project.billing_rates_closed",
  "project.assignment_ended_on_exit",
  // Z-52a (00226, KL-121): a change dated ahead is scheduled within the owning screen's save, and
  // the worker applies or blocks it on the day.
  "policy_setting.change_scheduled",
  "policy_setting.change_applied",
  "policy_setting.change_blocked",
  // D-52 (00244, IMP-393): a sign-in refused for its address (recorded after the rollback by
  // app.auth_record_unauthenticated_event; the operations answer 403 network_not_allowed).
  "auth.sign_in_network_refused",
  // D-52: updateIpAllowlist turning the list on from off files a request instead
  // of saving, so the one operation writes either name.
  "organization.ip_allowlist_requested",
  // D-52 part 2 (00245, IMP-394): the company's record of disableTenantIpAllowlist (the platform
  // operation's own name is platform.ip_allowlist_disabled).
  "organization.ip_allowlist_disabled_by_platform",
]);

const contractNames = new Set();
const pathsDir = join(root, "openapi/src/paths");
for (const file of readdirSync(pathsDir).filter((f) => f.endsWith(".yaml"))) {
  for (const m of readFileSync(join(pathsDir, file), "utf8").matchAll(/^\s*x-acube-audit:\s*(.+?)\s*$/gm)) {
    for (const name of m[1].split("/").map((n) => n.trim())) {
      if (name === "none") continue;
      if (!NAME.test(name)) throw new Error(`${file}: malformed audit name '${name}'`);
      contractNames.add(name);
    }
  }
}
const contractTenant = new Set([...contractNames].filter((n) => !n.startsWith("platform.")));
const contractPlatform = new Set([...contractNames].filter((n) => n.startsWith("platform.")));

const seeded = { application: new Set(), database: new Set() };
const written = { tenant: new Set(), platform: new Set() };
const directInserts = [];
const migrations = join(root, "db/migrations");
for (const file of readdirSync(migrations).filter((f) => f.endsWith(".sql")).sort()) {
  const up = readFileSync(join(migrations, file), "utf8").split("-- +goose Down")[0];
  for (const [table, key] of [["application_audit_actions", "application"], ["database_audit_actions", "database"]]) {
    for (const block of up.matchAll(new RegExp(`INSERT INTO app\\.${table}\\s*\\(action\\)\\s*VALUES([\\s\\S]*?);`, "g"))) {
      for (const row of block[1].matchAll(/\(\s*'([^']+)'\s*\)/g)) seeded[key].add(row[1]);
    }
    // A later migration may move a name between the lists (00009, r5 D.2).
    for (const block of up.matchAll(new RegExp(`DELETE FROM app\\.${table}\\s+WHERE action IN \\(([^)]*)\\);`, "g"))) {
      for (const row of block[1].matchAll(/'([^']+)'/g)) seeded[key].delete(row[1]);
    }
  }
  for (const call of up.matchAll(/app\.write_(?:unauthenticated_)?audit\(([^;]*?)\);/g)) {
    const m = call[1].match(/'([a-z_]+(?:\.[a-z_]+)+)'/);
    if (m) written.tenant.add(m[1]);
  }
  for (const fn of up.split(/CREATE (?:OR REPLACE )?FUNCTION /i).slice(1)) {
    const name = fn.match(/^[\w.]+/)?.[0] ?? "?";
    if (/INSERT\s+INTO\s+(?:public\.)?audit_events\b/i.test(fn) && !["app.write_audit", "app.write_unauthenticated_audit"].includes(name)) directInserts.push(`${file}: ${name}`);
  }
  for (const call of up.matchAll(/app\.write_platform_audit\(([^;]*?)\);/g)) {
    const m = call[1].match(/'([a-z_]+(?:\.[a-z_]+)+)'/);
    if (m) written.platform.add(m[1]);
  }
}

const problems = [];
const sorted = (s) => [...s].sort().join(", ");
const both = [...seeded.application].filter((n) => seeded.database.has(n));
if (both.length) problems.push(`allowlisted and reserved at once: ${sorted(both)}`);
const uncovered = [...contractTenant].filter((n) => !seeded.application.has(n) && !seeded.database.has(n));
if (uncovered.length) problems.push(`contract tenant names in neither list: ${sorted(uncovered)}`);
const notContract = [...seeded.application].filter((n) => !contractTenant.has(n));
if (notContract.length) problems.push(`allowlisted names not in the contract: ${sorted(notContract)}`);
const reservedOdd = [...seeded.database].filter((n) => !contractTenant.has(n) && !DATABASE_ONLY.has(n));
if (reservedOdd.length) problems.push(`reserved names neither in the contract nor documented as database-only: ${sorted(reservedOdd)}`);
const unreserved = [...written.tenant].filter((n) => !seeded.database.has(n));
if (unreserved.length) problems.push(`names written by database functions but not reserved: ${sorted(unreserved)}`);
const reservedUnwritten = [...seeded.database].filter((n) => !written.tenant.has(n));
if (reservedUnwritten.length) problems.push(`reserved names no database function writes: ${sorted(reservedUnwritten)}`);
const platformOdd = [...written.platform].filter((n) => !contractPlatform.has(n) && !DATABASE_ONLY.has(n));
if (platformOdd.length) problems.push(`platform log names not in the contract: ${sorted(platformOdd)}`);
if (directInserts.length) problems.push(`functions inserting into audit_events other than app.write_audit: ${directInserts.join(", ")}`);

if (problems.length) {
  for (const p of problems) console.error(`FAIL audit actions: ${p}`);
  process.exit(1);
}
console.log(`PASS audit actions: ${seeded.application.size} application names and ${seeded.database.size} reserved database names match the contract's ${contractTenant.size} tenant names (${DATABASE_ONLY.size} documented database-only names); ${written.platform.size} platform log names checked`);
