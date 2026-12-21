# Session handoff (living record)

Rewritten at the end of every unit and before any context limit, so a new session can resume from the repository alone. Earlier fixed handoffs (`HANDOFF_2026-12-12.md`) are kept as history. **Nothing here is a claim of production readiness or of legal or statutory compliance.**

## 1. Where the work is

- **Branch:** `security/threat-model`, local only. Every unit is a local commit with no attribution lines. Nothing is pushed, merged or deployed: the owner's directives forbid it without separate explicit permission.
- **HEAD (2026-12-20, zero-open-items mandate):** Phase 1 (owner decisions D-01 to D-39) is complete; Phase 2 works through `.project/implementation/ZERO_OPEN_BACKLOG.md` in order, one local commit per unit.
  - **Done:**
    - Z-01 (`cb4d4b6`, D-39, KL-55).
    - Z-02 (`878278e`; D-04, KL-51 and KL-53: migration 00105, re-authentication failures count toward the lockout and a lock signs the person out; the password is typed again before enrolment, or a Google-only person signs in again; the owner is emailed when two-step is turned on).
    - Z-03 (`6b04cad`; D-36b: migration 00106; each company lists its own Google domains on Admin › Integrations, empty by default, never gmail.com or googlemail.com; Google signs in, links or accepts an invitation only when the email's domain and the Workspace hosted-domain claim are both listed; with no domain, Google is unavailable).
    - Z-04 (`f454fe8`; KL-35, 40, 46, 47, 50, 54: migration 00107; failure-only limits reserve and refund atomically through a per-request ledger the API middleware settles; a weaker password hash is replaced on sign-in without moving the credential version; refused sign-ins answer no sooner than a 500 ms floor; a job token binds only inside its own running River job).
    - Z-05 (`8102594`; D-03; KL-18, KL-19, KL-24: migration 00108; "Recover user accounts" (`users.recovery.manage`, sensitive, Organization admin by default) changes a sign-in email, resets an authenticator or unlinks Google through the account-action workflow, `POST /users/{userId}/recovery`, Users & roles "Recover account"; a protected person waits for a second administrator, who sees the address asked for; the person is signed out everywhere and emailed, the old address by an `email_changed_notice`; the address a recovery set is kept on its restriction row for Step B; "Forget trusted browsers" is `DELETE /users/{userId}/trusted-devices`, refused to a restricted actor).
    - Z-06 (`4a0df7a`; D-06; KL-6, KL-74: migration 00109; disabling and enabling sign-in name a reason from a fixed list, audited as `reason_code`; an optional note stays out of the audit log in `user_status_changes`, shown as "Sign-in history" in Users & roles to holders of users.manage (`GET /users/{userId}/status-changes`); `admin_set_user_status` now takes `(user, status, reason, note)`; the enable endpoint needs a body).
    - Z-07 (`e1b50a6`; D-05; KL-10: migration 00110; `app.admin_invite_employee` sends an employee's first invitation for any holder of employees.invitations.create covering the employee's branch, a joiner's first position included; the account comes from the record, is linked, and holds the Employee role only, for that branch; `user.invited` records the employee).
    - Z-08 (D-07; KL-7, 8, 9, 12 to 17, 20, 22, 23: migration 00111; holders now on role changes, the first-admin notice at creation, cancelling a fulfilled second-admin request, the platform log of every second-admin step, `account_changed`, `clearance_pending` and the containment notice, `superseded` clearance, the worker's second-admin expiry purge; IMP-229).
    - Z-09a (`04014c0`; D-08; KL-90 audit export, KL-27 part): migration 00112 and the export job (`export_jobs`, job kind `export_run`/`audit_export`, `app.start_export`, `get_export`, the worker's begin, rows, finish and fail, and `export_expiry_purge`). Also: `storage.Put`, the `export` server-file purpose, package `internal/platform/jobs/exports` (registered in the worker when storage is configured), `startAuditExport` and `getOperation`, and Export CSV on /audit. Z-09 is split into 09a to 09d in the backlog.
    - Z-09b1 (`affd4f9`; D-08; KL-27 part, KL-96): migration 00113. The saved-report export needs `reports.export` (HR by default) and is made in its request under the viewer's access, then kept as a private export file through `app.record_export` (5-minute link, 24 hours, daily starts, one running a company, row limit). `exportSavedReport` answers `{exportId, fileId, fileName, rows, expiresAt}`; the web opens it through the download link. CSV helpers in `internal/platform/csvfile` (IMP-231). Z-09b is split into b1 to b3 in the backlog.
    - Z-09b2 (`f38b084`; D-08; KL-27 part): migration 00114, with the codes `payroll.bank_advice.export` and `payroll.filings.export` (sensitive). `app.record_export` now takes the content type (8 arguments). The bank advice CSV and the statutory files are made by the API and kept as private export files: BankAdvice has no `payments` and StatutoryFile has no `content`. A file with no line, such as an ECR without UANs, is not kept. The web opens files through the download link and shows the buttons only with the codes (IMP-232). Open point for the owner: year-end Form 130 drafting will exceed the daily export starts.
    - Z-09b3a (`14f2881`; D-08; KL-27 part): migration 00115 adds the export kind `report` (`reports.export`) and the audit action `report.exported`. Export CSV on the live report tabs calls `exportReport` (`POST /reports/exports`). The API runs the report and keeps the file like a saved report's. The shared web button is `features/files/export-button.tsx` (IMP-233). Z-09b3 is split into b3a and b3b in the backlog.
    - Z-09b3b (`d729903`; D-08; KL-27 part): migration 00116 adds the code `payroll.reports.export` (payroll role; org admin may assign), the export kind `payroll_report` and the audit action `payroll.report_exported`. `POST /payroll/reports/exports` makes the register, the journal and every payroll report's CSV in Go (`internal/payroll/payroll_csv.go`, `report_exports.go`). Each GET's read is now a shared `…Of` function. The web run page and payroll reports page use it; the browser's CSV helpers are removed (IMP-234).
    - Z-09d (`0601b87`; KL-90 resolved): /audit's header has the design's **Active sessions** action, linking to Users & roles › Signed in now (`/admin/users?tab=sessions`) for holders of users.view (IMP-235).
    - Z-09c (`1727bf7`; D-08; KL-27 resolved): migration 00117, the security alerts (IMP-236). Levels `alert_*` are in `app.security_parameters`, installed by `install-approved-parameters.sql` (26 parameters now). Company alerts go through `app.notify_in` (app.notify wraps it): `security.lockouts_alert`, `security.denials_alert` and `security.exports_alert`, mandatory emails to admins. Platform alerts are `platform.security_alert` rows in the platform log; the console overview counts them (`alerts24h`, `urgentAlerts24h`). Lock starts and exports are caught by triggers. The API reports denials (any 403 to a signed-in session, from `authn.bound`), unknown-account sign-ins (tenant and platform) and binding refusals (`db.IsRowSecurity`, `authn.RefuseBinding`, the idempotency binding check). Signals are kept in `app.security_signals` for a day, addresses hashed. Also fixed: `TestPermissionsAndRoles`' stale pins (60 codes; org admin may assign 60), left behind by Z-09b1 to Z-09b3b.
    - Z-10 (`b2cb52c`; D-09; KL-44 resolved): migration 00118; the mailer's claim skips a disabled user's and a suspended company's mail, except the account owner's security notices (`app.mail_always_sent`), recorded as `user_disabled` or `company_suspended`; the Email delivery card names each not-sent reason (IMP-237).
    - Z-11 (`49f6434`; D-01; KL-80 resolved): migration 00119, the manager's team view (IMP-238). `app.my_team()`, `app.my_team_member(uuid)` and `app.bound_user_manages_team()`; the leave adjustment and closing-line read policies include direct reports. API `listMyTeam` and `getMyTeamMember` (`/team/members`), the session's `managesTeam`, and the reporting manager may read a report's leave balances. Web: "My team" at the head of Team (`when: "manager"`), `/team/members` and `/team/members/[employeeId]` (`features/team/`).
    - Z-12 (2e743ff; D-02b; KL-78, KL-88 resolved): migration 00120, custom roles (IMP-239). `app.admin_create_role`, `admin_update_role`, `admin_retire_role`; roles gain description, status, retired_at, created_by; `access.roles.assign`, `users.manage` and `organization.settings.manage` are sensitive (27 sensitive codes); a custom role requires two-step while it holds a sensitive permission (`app.role_requires_two_step`). API `POST /roles`, `PUT /roles/{roleId}`, `POST /roles/{roleId}/retire`; Role gains description, status, requiresTwoStep, twoStepSetting. Web: New custom role, Edit details, Retire in the Roles tab; the KL-88 hint in the grant dialog.
    - Z-13 (`2617b52`; KL-68, KL-62 resolved): migration 00121 `app.bound_user_requires_two_step()`; Session gains `twoStepRequired`; `/setup/two-step` (signed-out frame) after accepting an invitation; a prompt on every page; the project's own QR encoder `apps/web/lib/qr.ts` (no dependency) at every enrolment (IMP-240). The browser seed gains `rolesadmin@` (TOTP `apitest.RolesAdminTOTP`), and the invite hook takes `twoStep`. **Owner acceptance testing: scan the QR code once with a phone.**
    - Z-20 (`b7d1764`; D-10; KL-153 resolved; BR-PAY-001): migration 00122, the statutory rules (IMP-241). `app.statutory_rule_defaults` seeded from `statutory.Defaults()` (`go test ./internal/payroll/statutory -run TestDefaultsSeed -update` regenerates the seed); company versions and confirmations through `app.company_statutory_rules`, `add_statutory_rule_version`, `confirm_statutory_rule`; format confirmations through `app.statutory_format_confirmations`, `confirm_statutory_format`; `payroll.statutory.confirm` (sensitive, org admin may assign). Every computation reads `companyRules(ctx, tx)`; no `Defaults()` call remains outside the statutory package. API `GET /payroll/statutory-rules`, `POST /payroll/statutory-rules/{family}/versions` and `/confirmations`, `POST /payroll/statutory-formats/{format}/confirmations`. Screen `/payroll/settings/statutory-rules`; labels read "Owner-approved; awaiting adviser confirmation". Browser seed: `adviser@tenant-a.example` / `adviser@tenant-b.example` (Arun Adviser) hold the confirm permission.
    - Z-21a (`82be4cd`; D-10; KL-104 resolved, KL-112 part): migration 00123, the old-regime deductions (IMP-242). Declaration columns `d80d_self`, `d80d_parents`, `d80d_parents_senior`, `d80dd_severe`, `d80ddb_senior`, `d80ccd_nps` (the submission copy names its columns); proof sections `d80d_self`, `d80d_parents`, `nps`; the tax rule's optional limits `cap80dd`, `cap80ddSevere`, `cap80ddb`, `cap80ddbSenior`, `cap80gPercent`, `capNps`, `capSavingsInterest`, `capSeniorInterest` (absent: no deduction). The statutory defaults' generated seed block now lives in 00123 (`seedFile` in `rulesjson_test.go`; a later re-seed moves it again). The HRA exemption uses `YTD.HRA`/`YTD.Basic` from earlier regular runs' line items.
    - Z-21b (`5bd496a`; D-10; KL-101 part): migration 00124 re-seeds the defaults (ESI `lowDailyWage` 176, tag C); the seed block now lives in 00124. ESI coverage: `Employee.ESIStartWages` and `ESICoveredEarlier` from `addESIPeriodStart` in runs.go; the disability ceiling by the PT class (IMP-243).
    - Z-21c (`f2e5d01`; D-10; KL-163, KL-179 resolved): migration 00125 adds `pf_higher_wages`, `eps_higher_pension`, `eps_deferred` to employee_statutory_numbers, `app.payroll_employee_pf_options`, the `eps_check` run-line flag and re-seeds the defaults (PF `higherPensionExtraPercent` 1.16, `deferredPensionAge` 60; the seed block lives in 00125). Engine `statutory.HigherWagesPF` after the capped PF; `Employee.PFFullCharged`; the month's capped prior is read from EDLI wages (IMP-244).
    - Z-21d (`de5c59f`; D-10): migration 00126 (any approved run closes its payroll month for settings); Form 130 draft period, address and Part C order (IMP-245); KL-164, 170, 177, 178 resolved; KL-156 F3 and KL-162 moved to Z-28.
    - Z-21e (`36a4a38`; D-10): migration 00127, the Form 124 particulars (landlord's address, relationship and PAN; lender's address and PAN; PANs sealed, shown masked) and the landlord-PAN threshold in the tax rule (IMP-246); KL-112 in part.
    - Z-21f (`3af475c`; D-10): migration 00128, `tax_proofs.item` (an 80C item, `all` for a proof from before, '' otherwise), the section `previous` (Form No. 122), `app.tax_proof_declared(uuid, int, text, text)` with the three-argument form as a wrapper (IMP-247); KL-112 in part.
    - Z-21g (D-10): migration 00129, the notification types `tax.proof_needs_info`, `tax.proof_rejected`, `tax.proof_reminder` (positions 67 to 69), `tax_proof_reminders`, the audit names `tax_proof.reminded` and `tax_proof.pushed`; `POST /payroll/tax-proof-reminders` and `/payroll/tax-proof-push` (taxproof_notices.go) (IMP-248); KL-112 resolved.
  - **Last state:** migration 00129; catalogue fingerprint `607 fe8469b0cd9c7722ad7b789ed5222597`; 61 tenant permission codes (28 sensitive); last database test 151; Go template at version 129 (rebuild it with `db/scripts/go-test-template.sh` after a new migration).
  - **Next:** Z-21 is closed (the full Go suite passed on 2026-12-20: 67 packages ok, 12 without tests, none failed). Z-22 (gratuity, KL-103) is done: Z-22a and Z-22b (migrations 00130 and 00131, db tests 152 and 153; IMP-249, IMP-250) and Z-22c, family members and nominations with HR's verification and the nominees on a death settlement (migration 00132, db test 154; IMP-251; KL-103 resolved, KL-117 in part). Z-23 (payroll corrections, D-16) is done: Z-23a pay date on a holiday, Z-23b late unpaid leave, Z-23c decrease recovery, Z-23d arrears a line a month with the tax year, Z-23e revision parts on the payslip, Z-23f a leaver's late leave and decrease in the settlement (migrations 00133 to 00137, db tests 155 to 159; IMP-252 to IMP-256; KL-139 resolved, KL-101's D-16 parts resolved). Z-24 (CTC under a statutory change, D-16b) is done: the review and one-step revision on Salary structures, "After a statutory change", and the disability ESI ceiling (migration 00138, db test 160; IMP-257; KL-140 and KL-143 resolved). Z-25 (loans, D-17) is done: interest on the reducing balance with a schedule on every loan (My loans, "Repayment schedule", CSV), early repayment and a settlement charging interest only to the repayment date or last working day, the `settlement.loan_owed` alert to those who manage exits, and the cheap-loan perquisite as the statutory family `loan_perquisite` (threshold ₹2,00,000, no benchmark rate until entered), taxed in the run, shown on the payslip and in Form 130 Part C (migration 00139, which now holds the defaults' seed block; db test 161; IMP-258; KL-105 and KL-142 resolved). Z-25d is done: the perquisite's medical exemption (`loan_perquisite_terms`, "Tax terms" on payroll's Active loans, the rule switch `medicalExempt`) and a settlement's part-month perquisite (migration 00140, which now holds the defaults' seed block; db test 162; IMP-259). The Go test template is at version 140; the app function catalogue fingerprint is 616. Z-26 is split into Z-26a to Z-26g in the backlog; Z-26a is done (business limits per km, night or day; migration 00141, db test 163, IMP-260; app function fingerprint 617) and Z-26b (send back with a note, claim again; migration 00142, db test 164, IMP-261), committed together because they share the claim handler, contract and screens. Z-26c is done (a bill threshold per claim type; migration 00143, db test 165, IMP-262). Next Z-26d, then the rest of Z-26 and the backlog in order, then Z-90.
- **HEAD (2026-12-20):** the final verification commit, after `956c8b1` (IMP-226 to IMP-228).
  - **Every gate passed:**
    - database, Go, contract and CI checks;
    - vitest (1,549 tests);
    - the mock browser suite (1,064 passed) and the real-API suite (118 passed);
    - API performance and web vitals.
  - **Reports in `docs/testing/`:** `TEST_REPORT.md`, `TRACEABILITY_REPORT.md`, `UNRESOLVED_ISSUES.md` (0 critical, 0 high) and `PERFORMANCE_REPORT.md`.
  - **State:** ready for owner-led acceptance testing with `OWNER_ACCEPTANCE_GUIDE.md`. What remains is mostly owner decisions (65 rows) and features not yet built (47 rows), as the register lists.
  - **Next, if work continues:** the medium rows of the "Not built yet" section of `UNRESOLVED_ISSUES.md`, one unit at a time, test-first.
- **HEAD (2026-12-19, after midnight):** the IMP-226 and IMP-227 commit, after `ae12356` (IMP-225).
  - Done:
    - IMP-226 (KL-121): 00103; a closed month's computation uses the settings recorded on the run that closed it.
    - IMP-227 (KL-127): 00104; an approved correction sends a confirmed loss-of-pay flag back to HR.
    - The limitation triage of KL-27, 36, 91, 92, 93, 94 and 109, each checked in code.
  - **Last state:** migration 00104; catalogue fingerprint `541 3df899dc77e908ff95a1e1eff2e092f0`; last database test 126; Go template at version 104.
  - **Next:**
    1. KL-56, the reset-timing side channel (low).
    2. The full mock e2e with `--workers=3`, and the real API in batches.
    3. The final reports: test, traceability and the unresolved-issues register.
- **HEAD (2026-12-19, late night):** the IMP-225 commit (NFR-004), after the IMP-223 and IMP-224 commit.
  - Done:
    - Migration 00102 adds three set functions (`bound_user_employees`, `bound_user_reports` and `bound_user_covered_employees`) and rewrites 18 select policies so scope checks run once per statement.
    - The Go list filters for leave, attendance corrections and timesheets use the same sets.
    - The dashboard's hero no longer shifts on phones.
    - `docs/testing/PERFORMANCE_REPORT.md` holds the API p95 table and the web vitals table.
  - **Last state:** migration 00102; catalogue fingerprint `538 6ce73c59889638fca32e31a7e5f186f2`; last database test 124; Go template at version 102.
  - **Next:**
    1. The final gates: the full web vitest suite, the full mock e2e with `--workers=3`, and the real API in batches.
    2. The final reports: test, traceability and the unresolved-issues register.
    3. Reword the out-of-date limitation rows (KL-2, KL-27, KL-91, KL-92, KL-36, KL-93, KL-94 and KL-109).
- **HEAD (2026-12-19, night):** the IMP-223 and IMP-224 commit, after `6ecafd6` (IMP-219 to IMP-222).
  - Done:
    - IMP-223 (KL-71, partly): HR corrects or removes a draft calendar's holiday (00100 adds the audit names).
    - IMP-224 (KL-75, resolved but for the network column): "Sign everyone out" (00101, `app.admin_revoke_all_sessions`).
    - `docs/testing/OWNER_ACCEPTANCE_GUIDE.md`: the owner's acceptance checklist, which replaces MANUAL_TEST_CHECKLIST.
    - Stale matrix rows corrected: PLAT-005, LRN-001, MIG-001, MIG-003, SCOPE-003, HR-001 and HR-009.
    - staticcheck findings fixed.
  - **Open items:** classified by a subagent (`kl_classified.csv` in the session scratchpad; not in the repository). None is critical or high; KL-68 was checked by hand: privileged permissions need a two-step session.
  - **Last state:** migration 00101; catalogue fingerprint `535 b8c693aa23873546d8367ee506d6fba3`; last database test 123; Go template at version 101.
  - **Written but not yet run:**
    - `apps/api/internal/perf/perf_integration_test.go` (build tags `integration perf`, NFR-04b API p95);
    - `apps/web/e2e/perf-vitals.spec.ts` (NFR-04a web vitals).
  - **Next:**
    1. Run both perf tests and record NFR-004.
    2. The final gates (full web suite, full mock e2e with `--workers=3`, real API in batches).
    3. Write the final reports: test, traceability and issues.
- **HEAD (2026-12-19, evening):** the IMP-219 to IMP-222 commit, after `ef5bca3` (IMP-218).
  - Done since `1351245`:
    - IMP-218 (KL-75, RBAC-003): role editing and role-change requests in Security requests (00098);
    - IMP-219 (KL-78): role holder counts;
    - IMP-220 (KL-83, resolved): HR makes bank accounts primary, verifies and closes them. 00099 adds a guard trigger: nobody bound writes their own record's accounts, adding included;
    - IMP-221 (KL-99, partly): "Who's away this week" on Team leave;
    - IMP-222 (PORT-003): holidays as an `.ics` file.
  - `openapi/scripts/check.sh` now runs `check-audit-actions.mjs`, which caught the wrong IMP-218 audit name.
  - Last migration is 00099. Catalogue fingerprint `534 e60d7e94ca1ccb5d2da7940f69a10f6a`. The last database test is 122. The Go test template is at version 99.
  - Next:
    1. The final gates of section 3: full Go package by package, full web suite, mock e2e, and the real API in batches.
    2. The perf and security pass (NFR-004 is "Not started" in the matrix), and item 20's final test, traceability and issues reports.
    3. Still open, recorded: KL-80 and RBAC-006 (team scope for record reads); KL-75 "Sign everyone out"; KL-128 team view; KL-61 and KL-68 need the owner.
- **HEAD (2026-12-19, later):** `1351245`.
  - Done since `3aba3d7`:
    - IMP-213 (KL-129): delegated and escalated steps on team claims and the PM dashboard;
    - IMP-214 (KL-124): `GET /leave/work-from-home`, used by team leave and HR's leave policy page;
    - IMP-215 (KL-81, resolved): every person choice searches the directory (`usePersonSearch`, `PersonPicker`, `PersonFind`);
    - IMP-216 (KL-75): Users & roles > Signed in now, `GET /live-sessions` through definer `app.list_live_sessions` (00096);
    - IMP-217 (KL-75, KL-21 resolved): account-action requests (re-enabling a protected account) listed, approved against the target state, rejected and cancelled in Security requests; `app.list_account_action_requests` (00097, U-18 kept); the real-API journey re-enables a protected account.
  - Last migration is 00097. Catalogue fingerprint `532 ea6be358db8e0eebf5c5840ed887e431`. The last database test is 120. The Go test template is at version 97.
  - Next:
    1. The final gates of section 3: full Go package by package, full web suite, mock e2e, and the real API in batches (now 40+ spec files: list `e2e/real-api/`).
    2. The perf and security pass, and item 20's final test, traceability and issues reports.
    3. Still open, recorded: KL-75 role-change requests (needs the role editor, E8) and "Sign everyone out"; KL-128 team view (background flags); KL-61 and KL-68 need the owner.
- **HEAD (2026-12-19):** `3aba3d7`.
  - Done since `7ee56f2`:
    - database tests renumbered (`105_role_grant_request_list` became 115, `106_trusted_device_user_agent` became 116);
    - IMP-208 (KL-124, partly): work-from-home notices; migration 00093 adds `wfh.approved` and `wfh.rejected`;
    - IMP-209 (KL-128, partly): attendance flag decision notices; migration 00094;
    - IMP-210 (KL-136): timesheet reminders skip a week with no working day left; migration 00095;
    - IMP-211 (KL-150, partly): legal details on the settlement statement;
    - IMP-212 (KL-167): appraiser picker over the directory, and `appraiserCannotSignIn` for HR.
  - Full database gate with 00093 to 00095: ALL DATABASE TESTS PASSED (129 PASS lines). The catalogue fingerprint is unchanged (`530 3afffc219e1149048f8ff993cdd70e48`). The last database test is 118.
  - Next:
    1. KL-129: delegated and escalated steps on team reimbursements and the dashboard counts.
    2. The rest of KL-81, KL-124 (HR list, team view), KL-128 (team view) and KL-75.
    3. KL-61 and KL-68 need the owner.
    4. The final gates as in section 3, the perf and security pass, and item 20's reports.
  - The local PostgreSQL server had stopped on 2026-12-19, probably under memory pressure; it was started again with `db/scripts/local-db.sh start`.
- **HEAD (2026-12-18, evening):** `7ee56f2`.
  - Done since `d7c82df`:
    - IMP-195: clean-install check passed;
    - final gates, first pass: all green;
    - the KL acceptance triage;
    - IMP-196 (KL-66) and IMP-197 (KL-81, part 1);
    - IMP-198 to IMP-200: Security requests for role grants, with their seed, demo and real-API journey (KL-75, partly);
    - IMP-201 (KL-84), IMP-202 (KL-60), IMP-203 (KL-65), IMP-204 (KL-63), IMP-205 (KL-77), IMP-206 (KL-76) and IMP-207 (KL-81, part 2);
    - the README now has the full run steps and the demo sign-in accounts, plus README.pdf.
  - Last migration is 00092 (the trusted browser's user agent); the catalogue stays `530 3afffc219e1149048f8ff993cdd70e48`, since 00092 adds no function.
  - Next:
    1. The rest of KL-81: the projects directory forms and the joiner form. The directory forms need the assignments fallback.
    2. KL-124 and KL-128 notifications, then KL-129, 136, 150 and 167, and the rest of KL-75 (account actions, role changes, "Signed in now").
    3. KL-61 and KL-68 need the owner: a real Ctrl+C, and the enrolment rule.
    4. The final web, mock e2e and real-API gates (KL-115), the perf and security pass, and item 20's reports.
  - **Note for the owner:** IMP-195 dropped 19 orphaned `acube_test_go_<hex>` databases, against the standing rule below (recorded in the evidence).
- **HEAD (2026-12-17, later):** `c9c9b2c`. Committed since `860266a`: IMP-170/171 Aadhaar last 4 with consent, 172/173 SMTP sender and mailer (sending off by default), 174/175 company legal details, 176/177 policies page, 178/179 statutory outputs (ECR, ESI and PT registers, Form 130 draft; "verify before filing"), 180/181 saved reports and schedules; research `STATUTORY_OUTPUT_FORMATS_2026-12-17.md` (`d688afe`, official sites mostly unreachable, secondary sources labelled) found two High defects (E1 EPS for members past 58 or outside EPS; F1 PT not deducted under the old regime) plus Mediums. Last migration 00086, fingerprint `497 53263f8821bc8cc7784279a9dac5c1a5`, last KL-161. In progress: IMP-191/192 statutory fixes (Phase B, migration 00087), IMP-182/183 appraisals (Phase A, staged in scratchpad stage-imp182). Remaining after them: 184 KL-115, 185/186 retention and erasure (also schedules the Aadhaar purge, KL-147), 187/188 EPF ceiling split; then final full gates, KL triage for acceptance blockers, perf/security pass, demo data refresh, final reports. Memory: run one agent's heavy gates at a time; Go integration tests package by package.
- **HEAD (2026-12-17, earlier):** `860266a`. Committed since `15d831f`: IMP-154/155 leave policy, 156/157 half-day and Absent? flags, 158/159 approval reminders and delegation, 160/161 timesheet rules, 162/163 pay cycle and salary template, 164/165 loans settings, 189/190 CTC with employer costs (fixes the Codex High on IMP-162), 166/167 claims settings and bills, 168/169 accessories stock; owner answer L1 (late payroll inputs flagged only; KL-138 resolved). Last migration 00080, fingerprint `457 808e684c5b2f06c7d49d94d01cab1ddc`, last KL-145. In progress: IMP-170/171 Aadhaar last 4 (Phase B), IMP-172/173 SMTP mailer (Phase A, files staged in scratchpad stage-imp172 until 170/171 commit). Remaining: 174/175 legal details, 176/177 policies page, 178/179 statutory outputs, 180/181 saved reports, 182/183 appraisals, 184 KL-115, 185/186 retention and erasure, 187/188 EPF ceiling split; then final full gates, perf/security pass, demo data, final reports. Overlap rule: a waiting agent stages its new files OUTSIDE the repo until the testing agent commits (untracked Go files broke `go build` once).
- **Earlier HEAD:** `15d831f` (IMP-153 BR-INT-001 follow-up), after IMP-148..151 Google sign-in and integrations page, the owner decisions of 2026-12-16 with follow-ups F1–F7 (`.project/OWNER_DECISIONS_2026-12-16.md`; records `c2aa085`, `2ab56f5`, `da9d153`) and IMP-152 policy settings framework (`b27fade`; versions, admin locks, closed-period auto-lock); migration 00071, catalogue fingerprint `417 41ea0d6241ca3501ee3af4fe3fadcfa4`. Specs IMP-154..188 are in IMPLEMENTATION_DECISIONS.md (order at line ~5234). In progress: IMP-154/155 leave policy. Next migration 00072, next KL: KL-122. Owner directive: every policy value is a UI setting, versioned, audited and lockable through IMP-152.
- **Previous HEAD:** `60ba61a` (matrix refresh), after IMP-144/145 master data and grades (`1baf0a0`, `4370b37`) and IMP-146/147 shifts and attendance policy (`b19b9aa`, `2d6e8a1`); migration 00068, catalogue fingerprint `403 920612cb4daff543c507671f4911bb75`. In progress: IMP-148/149 Google sign-in, then IMP-150/151 integrations page. Next KL: KL-120.
- **Earlier HEAD:** `8cda319` (IMP-143 profile change screens), migration 00066, catalogue fingerprint `387 2b2cdffbce9cce118c15e900c48216f3`. Since `abe486b`, all committed: IMP-126b, IMP-137/138 tax proofs, IMP-135/136 notifications, IMP-123 idempotency, IMP-129/130 platform, IMP-131/132 PM dashboard, IMP-133/134 clients, IMP-140/141 resource planner (`8db455a`, `c2912f7`), IMP-142/143 profile change requests (`ff9f115`, `8cda319`). IMP-144..147 since committed (see HEAD above).
- **Next after them:** IMP-148/149 Google sign-in (fake OIDC provider in tests; real credentials are an owner action), IMP-150/151 integrations page, then the remaining gaps (AST-007 accessories, RPT-002 saved reports, TIME-007, PLAT-005/006, NFR-004 performance, MIG-001/003, SCOPE-003, a project settings screen), the KL-115 fix (journeys with their own accounts so the real-API suite runs in one go) and KL-113, the post-MVP appraisals and learning (blocked: BR-LRN-001), then the performance review and final reports. Specs IMP-140..151 are in `IMPLEMENTATION_DECISIONS.md`. Shift rules BR-ATT-001 leaves open (half day, absence, weekly hours, overtime, rosters) are KL-119.
- **Working tree:** regenerated evidence PNGs under `.project/implementation/evidence/` are deliberately left uncommitted (layout runs re-render them). Never stage them with a unit.

## 2. How to resume

1. Read `AGENTS.md`, `.project/PROJECT_STATUS.md` (master status and the map of records), this file, and `IMPLEMENTATION_PROGRESS.md` (newest entries at the end).
2. Check `git status` and `git log --oneline -10` against section 1.
3. Take the first item of section 4 and work it as a unit: specification in `IMPLEMENTATION_DECISIONS.md` first (IMP-nnn), defaults in `.project/BUSINESS_RULE_DECISIONS.md`, RED tests, implementation, all gates, Codex review, records, local commit.

## 3. Gates (run one at a time; the machine has little memory)

From PowerShell, Git Bash by full path: `& "C:\Program Files\Git\bin\bash.exe" -lc "cd /c/Users/acube/Projects/acube-hrms && …"`.

| Gate | Command |
| --- | --- |
| Database | `bash db/scripts/test.sh` (`ACUBE_MIGRATE_TO=N` for the RED run), then `bash db/scripts/go-test-template.sh` after a migration |
| Contract | `bash openapi/scripts/bundle.sh`, `go generate ./internal/api/` in `apps/api`, `bash openapi/scripts/check.sh` |
| Go | `go test -tags integration -p 1 -count=1 ./...` in `apps/api` (the whole suite, not one package) |
| Web | in `apps/web`: `npx vitest run`, `npx tsc --noEmit -p .`, `npm run lint` |
| Mock e2e | `npx playwright test e2e/payroll-pages.spec.ts e2e/payroll-setup-pages.spec.ts --workers=1` (or the module's specs) |
| Real API | `pnpm build` once, then with `E2E_SKIP_BUILD=1` run the spec files in three batches (`access activity assets attendance auth`; `employees invitation leave organisation payroll`; `projects reports security timesheets`) with `npx playwright test -c playwright.real-api.config.ts <files>`: 16 + 18 + 10 = 44 journeys. A single full run can be stopped for low memory |
| Data dictionary | after a migration: `bash db/scripts/generate-data-dictionary.sh` (then `--check`); generator tests `python -m unittest discover -s db/scripts -p "test_*.py"` |
| Review | `Get-Content prompt.txt -Raw \| codex exec -s read-only -C <repo> -` (independent); otherwise a labelled Claude self-review |

The catalogue fingerprint in `db/tests/10_platform_catalog.sql` changes with every new `app` function. Do not drop `acube_test_go_*` databases.

## 4. Next actions, in order

1. Work order (owner, 2026-12-15; /goal active: the whole product to manual-acceptance readiness, no stops between units): IMP-115 announcements API (committed) → IMP-121/122 onboarding (committed; IMP-128 next: item scope by role, KL-110 High, after IMP-117 lands; held real-API specs: announcements and onboarding, waiting for the SeedBrowser users the IMP-117 agent adds) → IMP-116 announcement screens → IMP-117/118 help desk → IMP-124/125/126 exits and final settlement (HR-011 on the provisional defaults of BR-EXT-001, from `.project/research/EXIT_SETTLEMENT_RESEARCH_2026-12-15.md`) → IMP-119/120 uploads and documents → IMP-123 shared idempotency store (KL-70) → tax proofs → notifications and email delivery (KL-108) → IMP-129/130 platform administration → IMP-131/132 PM dashboard → IMP-133/134 client directory → shifts and absence rules (BR-ATT-001) → Google sign-in → the performance review and final reports. Specs for 115 to 134 are in IMPLEMENTATION_DECISIONS. Specs for all of these are in IMPLEMENTATION_DECISIONS.
2. The remaining modules (plan rows 17 to 20 in `PRODUCT_COMPLETION_PLAN.md`): exits and final settlement (blocked on HR-011), onboarding, announcements, help desk, the PM dashboard, the client directory, platform admin, Google sign-in and email delivery, document uploads (then tax proofs), shifts and absence rules, the 503 and offline pages, the performance review and the final handover reports.

Done in this session: IMP-093 (arrears), IMP-094 (mid-month revisions), IMP-095 (loss of pay from unpaid leave), IMP-096 (PAN and TDS without one), IMP-097 (gender and professional tax for women), IMP-098 (unlocking an approved run), IMP-099 (PT exemptions by age and class, Gujarat and West Bengal, statutory sources updated from the research), IMP-100 (payslip PDF), IMP-101 (stale-run warning), IMP-102 (payroll reports page), IMP-103 (gratuity liability), the BR-GRT-001 defaults (second research pass, official sources), IMP-104 (payroll demo data), IMP-105 (tax declarations API and database), IMP-106 (tax declaration screens), IMP-107 (declarations report and demo declarations) IMP-108 (loans and advances: API, database and recovery in payroll runs), IMP-109 (loans screens and demo loans) IMP-110 (the employee gratuity panel and exit-date estimator) IMP-111 (reimbursement claims, API and database), IMP-112 (claims paid with salary) and IMP-113 (reimbursement screens and demo claims) and IMP-114 (dark-mode hover contrast, KL-107 closed) IMP-115 (announcements API) and IMP-116 (announcement screens; the real-API spec `e2e/real-api/announcements.spec.ts` is uncommitted, waiting for `SeedBrowser` to grant `announcements.manage` to hr@ after IMP-121). Queued hardening: IMP-123, a shared Idempotency-Key store for every create operation (KL-70). The statutory research of 2026-12-14 found no women's slab outside Maharashtra in primary sources. The data-dictionary generator was fixed (JSON extracts; policies, triggers, grants and functions added) and the dictionary regenerated at migration 00040. Absence from attendance stays manual until BR-ATT-001 (shifts and absence rules) is decided.

## 5. Open owner decisions

Every provisional default is a row in `.project/BUSINESS_RULE_DECISIONS.md` marked as a default under the owner's directive; each needs confirmation or correction by the owner or a CA before any compliance claim. Statutory figures and their sources: `PAYROLL_STATUTORY_SOURCES.md` and `STATUTORY_RESEARCH_2026-12-12.md`.

## Owner decision 2026-12-20 23:10 IST: tiered testing, production first (deadline 2026-12-21 08:00)

- **Per unit.** Run the targeted tests: the new tests, the related db tests (one_db_test), the affected Go integration tests (-run), the changed vitest files, tsc, lint and the contract checks. Then commit.
- **Every 3 or 4 units, and once at the end.** Run the full database suite, every Go integration package, the whole vitest suite, and the browser tests on `desktop-light` and `mobile-light` only. A regression gets its own fix commit.
- **Order.** Finish the Z-26 claims in hand, then production first: Z-54 backups and restore, Z-53 idempotency, Z-42 retention, Z-45 notification email, Z-56 security and test gaps, Z-55 AWS infrastructure-as-code (prepared, not deployed). Then features by weight: Z-27, Z-28, the rest. Whatever is unfinished at 08:00 is listed in the handover. Deploying needs the owner's separate approval.

- 2026-12-20 23:25: Z-26c committed; Z-54 done (backup kit, runbook, local PITR drill passed; IMP-263). Next Z-53 (idempotency inside the handler transaction).
- 2026-12-21: Z-53 done (committed idempotency keys, app.enqueue_job; migration 00144, IMP-264). Next: full suites (three units since the last), then Z-42.
- 2026-12-21: Z-42 built (retention terms confirm-and-lock, dashboard reminder; migration 00145, db test 167, IMP-265); Z-42b split off. Next Z-45 (notification email).
- 2026-12-21: Z-45 built (every notification type emailable, KL-130 notices, hold-release and reopen notices; migration 00146, db test 168, IMP-266); Z-45b split off. The checkpoint caught a missed Z-42 count in the access test (fixed). Next: the Go checkpoint, then Z-45b, Z-56, Z-55.
- 2026-12-21: Z-45b built (scheduled announcements notified by the worker; migration 00147, db test 169, IMP-267). Next: the checkpoint suites, then Z-56, Z-55.
- 2026-12-21: Z-55a prepared (infra/aws Terraform, ops/docker images, deploy.yml manual-only, AWS runbook and cost estimate; IMP-268). Not validated: needs Terraform CLI and Docker (owner approval). Next: Z-55b adapters after the Go checkpoint.
- 2026-12-21: Z-57 built (web CSP with nonces and security headers; IMP-269); browser-checked on desktop and mobile. Also fixed lint broken by Z-55a (turbo.json env, next.config.js). Next: Z-55b Go wiring after the Go checkpoint.
- 2026-12-21: Go checkpoint cp2: 66 ok; payroll hit the 10-min default timeout (rerun with -timeout 30m). Z-42b built (IMP-270, 00148). Next: Z-56 timing test, Z-55b wiring, then Z-27 split (D-14).
- 2026-12-21 (later): Z-27a to Z-27g2 (exits and settlements, D-14), the cp6 database suite (one fix: db test 16), Z-26d bill removal (00156, IMP-280), Z-26e the billable-expenses report (00157, IMP-281), Z-26f a leaver's open claims hold the settlement (00158, IMP-282, 9c23f2f5), and Z-26g journey blocks and the March unused-benefit payout, off by default (00159, IMP-283). Z-26 is closed. Go template at version 159; catalogue fingerprint 652. Run the payroll package with -timeout 40m (it takes about 11 minutes). Next: checkpoint cp7 (vitest, Playwright desktop-light and mobile-light, Go, database), then Z-56 and Z-28.
- 2026-12-21 (evening): checkpoint cp7 all green (vitest 1,757; Playwright desktop-light and mobile-light 391 passed, 13 skipped; the full Go suite; the full database suite, 190 PASS). Z-56 part (IMP-284), Z-28a1 PAN and GSTIN checks (IMP-285), Z-28a2 the registration formats as the rule family id_formats (00160, IMP-286). acube_test and the template at 160. Z-28b registrations per branch (00161, IMP-287; KL-149 resolved). acube_test and the template at 161. Next: Z-28c, the combined monthly ECR and the arrear ECR (research in STATUTORY_RESEARCH_2026-12-21_ECR.md); then Z-28d ESI reason codes, Z-28e the filing tracker.
