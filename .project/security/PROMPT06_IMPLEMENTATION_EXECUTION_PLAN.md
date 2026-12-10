# Prompt 06: implementation execution plan for migrations 00008 and 00009

- **Date:** 2026-12-07
- **Branch:** `security/threat-model` (not committed)
- **Authority:**
  - the frozen design v16, `docs/security/TENANT_CONTEXT_DESIGN.md`;
  - the owner decisions recorded after the freeze (design Status line, section 10, 11.11 "Expired invitation and the pending account", and 11.16 "No other path");
  - ADR-008 Amendments 1 to 11;
  - `.project/BUSINESS_RULE_DECISIONS.md`, the approval log of 2026-12-07.
- **Status:** **implementation has not started.** No migration, function, test or application code has been written or run. This plan waits for the owner's explicit authorization.

Labels used below:

- **[Design]:** taken from the frozen design.
- **[Repo]:** observed in the repository.
- **[Plan]:** my proposed way of carrying out the design. It adds no requirement.

## 1. Documentation review results

| Item | Result | Evidence |
| --- | --- | --- |
| Expired-invitation lifecycle, same-email reuse, grant removal, request and authorization voided, history kept, 11.12 G, P38, section 10 rows | Codex narrow review: **APPROVE, no security flaw, no findings** | Codex task `b3p4v1cnw`, 2026-12-07. The output was the verdict line only, with no supporting notes, so nothing more is recorded |
| Consistency across the three authorized documents | Same values in all three: 604,800 and 259,200 seconds, kept separate, neither pausing during a suspension | Design section 10 and 11.11; BUSINESS_RULE_DECISIONS approval log; ROADMAP section 4 items 9 to 11 |

## 2. Password-reset policy correction (owner decision, 2026-12-07)

**Rule:** password-reset requests are refused for every account that is not active.

**Smallest correction made:** one line in design 11.16, "No other path".

- **Before:** "`auth_request_password_reset` refuses accounts that are disabled."
- **After:** "refuses every account that is not in status `active` (`invited`, `disabled`, or any other non-active state), and every account whose company is not `active` (for example a suspended company). It sends nothing and returns the usual generic response. This matches 11.6."

**Consistency.**

- 11.6 already sends a reset only "if an active account in an active company matches".
- The conflict note in 11.11 is replaced by a statement that the owner resolved it.
- [Repo] `app.find_password_reset` in `db/migrations/00004_identity_access.sql` already requires `u.status = 'active'` and `t.status = 'active'`.
- Tenant users have no "suspended" status: `users.status` is `invited`, `active` or `disabled` (00004). A suspended *company* is covered by the company condition.

The rule was not added to `.project/BUSINESS_RULE_DECISIONS.md`, because only the design correction was authorized.

## 3. Codex findings and dispositions

There were none. No wording or test gaps were reported, so nothing else was changed.

## 4. Scope of migrations 00008 and 00009

### 4.1 Allocation

[Design] Section 15 splits the work into "00008 (binding and credentials) and 00009 (delegation and approval), each with its own tests". Section 12 lists every schema addition under the heading "00008", and section 11.3 says "00008 seeds `app.permission_codes`".

[Plan] The table below allocates by section 15. Where the design does not name a migration, the item goes where its first dependent lives, and is marked †.

| Area | 00008: binding and credentials | 00009: delegation and approval |
| --- | --- | --- |
| Extension | Schema `ext` with `pgcrypto` (section 12) | — |
| Privileges | Global `ALTER DEFAULT PRIVILEGES FOR ROLE acube_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`; revoke `PUBLIC` execute on every existing function; remove the per-schema grants; explicit grants (section 3, F-02); section 8 table privileges | Grants for its own functions only |
| Tenant context | `app.tenant_bindings`, `bind_session`, `current_tenant_id`, `current_user_id`, `current_binding`; the start-of-transaction guard `ACB01`; RLS policies rewritten to `(SELECT app.current_tenant_id())`; restrictive own-row policies; `app.tenant_id` no longer read (sections 4, 5, 7) | — |
| Assertions | `app.assertion_keys`, `app.consumed_assertions`, `app.verify_assertion`, `install_assertion_key` and rotation (section 9) | — |
| Parameters | `app.security_parameters`, shipped **empty** (section 10, G10) | — |
| Credentials | `two_step_challenges` (with the `sign_in_*` columns), `platform_recovery_codes`, counters on `mfa_totp_factors` and `platform_users`, `invitation_token_ciphertext`; credential epochs `users.credential_epoch`, `set_epoch`, `confirmed_epoch`, `linked_epoch`, with their triggers † (needed by the `cv` claim) | — |
| Functions | 11.1 self-service and session functions; all of 11.2 (`acube_auth`); the 11.3 platform sign-in, session, two-step and listing functions; dropping the hash-accepting lookups `find_session`, `find_invitation` and `find_password_reset` (section 6) | 11.1 admin, delegation, approval, recovery and clearance functions; the 11.3 company, bootstrap and suspension functions † |
| Catalogue | `app.permission_codes` with `sensitive` and `delegation_policy`, seeded from the contract (11.3) | `role_permissions.grant_kind` and `scope` with the foreign key; `roles.permission_version`, `roles.requires_two_step` †; `user_roles` provenance columns (11.5, 11.12) |
| Delegation and approval | — | `role_grant_requests`, `role_change_requests`, `account_action_requests`, `second_admin_requests`, `app.bootstrap_authorizations`, `app.default_roles`, `app.default_role_permissions`, `tenants.first_admin_*` (11.5 to 11.12) |
| Recovery | — | `users.recovery_protected`, `recovery_restrictions`, `authentication_events`, `clearance_attempts`, `email_verification_tokens`, `company_suspension_requests` (11.13 to 11.17) |
| Outbox | `app.auth_email_outbox` † (needed by invitations in 00008) | Used by bootstrap, re-issue and clearance |
| Settings | The D6 constraints on `organization_settings` (section 12) | — |

The design leaves `roles.requires_two_step` without an assigned migration. `auth_sign_in` rule 2 reads it, which argues for 00008. **This is to be settled when the 00008 tests are written, with no change to behaviour.** **Settled (2026-12-07, Stage C):** placed in 00008, because `auth_sign_in` rule 2 and its tests need it. There is no change to behaviour. The column defaults to false, and 00009 adds the role-change functions that set it. `app.permission_codes` and an empty `app.auth_email_outbox` (no writer and no grant) are also in 00008, as the table above allocates.

### 4.2 Files outside the migrations (design section 15)

- `db/bootstrap/roles.sql`: creates `acube_auth`, and keeps failing closed if a role has extra privileges.
- New `db/bootstrap/database.sql`: revokes `CREATE` on `public` and `TEMPORARY` on the database from `PUBLIC`.
- `db/scripts/test.sh`: the two-connection cases, and the guards in 5.1.
- sqlc changes in `db/queries/identity.sql`, `db/queries/access.sql` and `db/queries/platform.sql`.
  - [Repo] `FindSession`, `FindInvitation` and `FindPasswordReset` use the lookups that 00008 drops.
  - Direct credential writes (`SetPassword`, `CreateSession`, `RevokeUserSessions`, `CreateInvitation`, `AcceptInvitation` and the like) lose their table grants.
- New `db/scripts/check-permission-codes.mjs`. It does not exist yet.
- `db/scripts/check-queries.mjs`: the `ListUserGrants` `grant_kind = 'use'` rule.
- `db/perf/explain.sql`. [Repo] It references `app.tenant_id`.

### 4.3 Existing objects to keep

These carry over unchanged in meaning:

- business tables and their constraints (00003 to 00007);
- append-only audit, including for the superuser (DATABASE_REVIEW);
- employee ID generation;
- BR-SEC-001 defaults in `organization_settings`;
- `acube_app`'s business-table privileges (section 8);
- platform-wide email uniqueness, `users_email_key` on `lower(email)` (BR-AUTH-004);
- no user deletion (11.18).

### 4.4 Migration and rollback considerations

- [Repo] `test.sh` migrates up, down to zero, then up again, and fails if any object is left behind. Both migrations therefore need complete `Down` sections, including `ext`, `pgcrypto` and the global default-privilege change.
- [Plan] Running 00008 `Down` restores the vulnerable baseline: DB-10 and F-01 to F-05 reopen. It exists for development and tests. **Whether production rollback is forward-fix only is an operations decision for the owner** (section 10).
- [Repo] `CREATE EXTENSION pgcrypto` runs as `acube_owner`, which owns the database. `pgcrypto` is a trusted extension, so no superuser step is needed. This is to be confirmed on the local PostgreSQL 19 when 00008 is first applied.

### 4.5 Approved parameter values

[Design, section 10] Neither migration ships values. `app.security_parameters` ships empty, and functions that need a missing key refuse to run (P20). Tests insert synthetic values and remove them afterwards.

After implementation, an owner-run step inserts the approved values, each with `approved_on` and an approval reference:

- `second_admin_request_seconds` = 604,800;
- `second_admin_invitation_seconds` = 259,200;
- `platform_lockout_threshold` 5, `platform_lockout_window_minutes` 15, `platform_lockout_minutes` 15;
- `platform_otp_max_attempts` 3, `platform_otp_lock_minutes` 15;
- `platform_idle_minutes` 30, `platform_absolute_hours` 12.

Every other key stays absent until it is approved.

## 5. Test-first sequence

### 5.1 Inspect and guard

1. [Repo] Inspect the foundation: migrations 00001 to 00007, `db/tests/_helpers.sql` and `_fixtures.sql`, test files 01 to 06, `test.sh`, and `db/security/run-attack-baseline.sh`.
2. **Test-database guards.** Today `test.sh` runs `DROP DATABASE IF EXISTS $DB WITH (FORCE)`, with `DB` taken from `ACUBE_TEST_DB`. Before any change, the runner refuses unless:
   - the database name starts with `acube_test` or `acube_attack_baseline`;
   - the host is `localhost` or `127.0.0.1`;
   - the port is the local development port.

   Synthetic data only.
3. [Repo] The existing concurrency check in `test.sh` uses `PGOPTIONS="-c app.tenant_id=…"`, the DB-10 vector that 00008 removes. It is rewritten to bind through `app.bind_session` with a synthetic session token.

### 5.2 Order

| Step | Action | Evidence recorded |
| --- | --- | --- |
| 1 | Write the 00008 attack tests (P1 to P20 in `07_tenant_binding.sql`, `08_credential_protection.sql`, `09_auth_functions.sql`, `10_platform_functions.sql`, and catalogue rules in `01_schema_rules.sql`) | Test files |
| 2 | Run them against version 7. **Each attack must succeed**, which is today's state. The positive tests fail because the functions do not exist yet | A saved run log. The baseline run before 00008 is already saved (attack baseline: 15 of 15 succeed) |
| 3 | Write the smallest 00008 that the design requires | The migration |
| 4 | Re-run: attacks fail, positive cases pass, up/down/up is clean | Run log |
| 5 | Rewrite test files 02 to 06 to one transaction per company with binding | Run log |
| 6 | Write the 00009 attack tests (P21 to P38 in `11_delegation.sql`, plus further files if needed) and run them against 00008: each must fail before 00009 | Run log |
| 7 | Write 00009, then re-run P1 to P38 | Run log |
| 8 | **Two-connection tests** in `test.sh` for every concurrency case: P19; the races in P21 to P38 (acceptance, approval against clearance, suspension against clearance, decisions on suspension requests, concurrent fulfilment); the employee-code check | Run log, with each pair of connection IDs |
| 9 | Re-run all 15 attack-baseline scenarios against 00009. Each must report that the attack **fails** | A saved run compared with the pre-00008 log |
| 10 | `check-queries.mjs`, the new `check-permission-codes.mjs`, `db/scripts/check-sqlc.sh`, and the contract check `openapi/scripts/check.sh`, unchanged | Outputs |

Each control counts only when a test demonstrates it. A function existing in SQL is not evidence (SECURITY_FINDINGS "Closing rule").

## 6. Security verification matrix

| Checkpoint | Design | Tests | Evidence required |
| --- | --- | --- | --- |
| Tenant binding is authoritative; `app.tenant_id` ignored | 4, 5, 7; G1 to G5 | P1 to P10 | Setting `app.tenant_id` changes nothing; one bind per transaction; guard `ACB01`; savepoint and exception cases |
| Assertions: shape, expiry, context, MAC, single use, replay | 9.2, 9.3 | P16, P19 and assertion cases | Expired, future, wrong purpose, `sub`, `ctx` or `aud`, bad MAC, and a replayed `aid` (two connections) all refused |
| Signing key cannot be read | 9.4 | P11 and key cases | No runtime role can select `assertion_keys`; the secret is never in SQL text; rotation and retirement work |
| Function ownership and the exact catalogue | 6, 11 | P11 | Each function's name, argument types, owner `acube_owner`, `SECURITY DEFINER`, `search_path` and grantees equal the list |
| `SECURITY DEFINER` safety and a fixed `search_path` | 6 | P11, P12 | `pg_catalog, pg_temp` on every function; temporary-table shadowing fails (F-01) |
| Schema, function and default grants | 3, 8 | P11 | A newly created function or table gives no privilege to `PUBLIC` or any runtime role (F-02) |
| Credential tables | 8, G6, G7 | P14, P15, P22 | Every attack in the baseline on sessions, passwords, resets, devices, Google links, email and grants fails (F-04) |
| Platform role isolated from tenant data | 11.3, G9, D2 | P18 | `acube_platform` holds no table privilege; it cannot read hashes or tenant rows (F-03); platform two-step cannot be forged (F-05) |
| Connection-pool cleanup and context isolation | 4, G4 | P3 to P5, P10 | Commit, rollback, failure, reuse and restore leave the next transaction unbound. The Go pool reset is Prompt 07 |
| Parallel query | 5 | P13 | `debug_parallel_query` gives the same results |
| Concurrency and lock order | 11.12 D, 11.17 | P19, P21 to P38 (two connections) | Company row first, then the request or invitation row; the loser gets the generic result; no duplicate audit |
| Invitation and recovery state transitions | 11.10 to 11.17, the recorded decisions | P26 to P38 | Lifecycle triggers; expiry clocks; voiding; pending accounts cannot authenticate; same-email reuse |
| Password reset only for active accounts | 11.6, 11.16 | P17, P38 | Reset requests for `invited` or `disabled` accounts, or in a suspended company, send nothing |
| Audit integrity and no sensitive data | 8 (audit `INSERT` check), 11.17 | P14, P29 to P37 | Forged actors refused; append-only kept; no token, secret or hash in audit, notifications or errors; platform audit never names the target or requester |
| Parameters fail closed | 10, G10 | P20 | Each function refuses when its key is missing |

## 7. Closure criteria for Critical and High findings

All of these stay **open** until the evidence exists. Source: `.project/security/SECURITY_FINDINGS.md`.

| Finding | Severity | Required control | Location | Test evidence required | Independent review | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| DB-10 | Critical | Bound tenant context; `app.tenant_id` ignored | 00008 | P1 to P13; baseline "single SELECT switches to tenant B" fails | Codex and DB/security reviewer, on the implementation | Open |
| F-01 | High | `search_path = pg_catalog, pg_temp`; qualified names; `TEMPORARY` revoked | 00008, `database.sql` | P12; baseline shadowing attack fails | Both | Open |
| F-02 | High | Global default revoke; exact catalogue | 00008 | P11; the new-object test | Both | Open |
| F-03 | High | No table privileges for `acube_platform` | 00008 | P18; baseline platform attacks fail | Both | Open |
| F-04 | Critical | Credential writes only through functions | 00008 | P14, P15; the nine baseline credential attacks fail | Both | Open |
| F-05 | High | Platform functions checked by assertion | 00008 | P18; baseline forged `mfa_verified_at` fails | Both | Open |
| F-06 | High | Platform two-step in the contract (done) and in the database | 00008 | P18 | Both | Contract part fixed; database part open |
| F-07 | High | Delegation, approvals, recovery and clearance rules | 00009 | P21 to P38; baseline "grant oneself org admin" fails | Both | Open |
| F-11 | High (4), Moderate (4) | Not a migration control: dependency updates or the exception | Outside 00008 and 00009 | osv-scanner and audit after the updates | — | Open; expiry not approved |

The disposition changes only after tests pass **and** both implementation reviews have assessed the actual migration and test files. Every finding a reviewer raises is assessed and recorded.

## 8. Independent review checkpoints

1. **After 00008 and its tests pass:**
   - Codex implementation review, read-only, of the migration, test files, `test.sh`, bootstrap files and sqlc changes;
   - the DB/security reviewer's independent review of the same files.

   Both are given the run logs.
2. **After 00009:** the same two reviews, plus the two-connection logs and the re-run attack baseline.
3. **Recording:** each finding is fixed or recorded with its reason. A review that cannot run is recorded as not run (AGENTS.md "Review").
4. **Stop at the gate:** results go to the owner before any commit. Committing, pushing or merging each needs separate authorization.

## 9. Prompt 07 boundaries

These are outside the 00008 and 00009 migrations. They are recorded in `.project/ROADMAP.md` section 4:

- **Rate limiting (D7):**
  - shared, distributed counters across API servers (approved rule);
  - trusted-proxy handling of the client address, never trusting client-supplied forwarding headers blindly (approved rule);
  - enforcement, which waits for approved numbers.

  The design has no database prerequisite for these. If Prompt 07 chooses a PostgreSQL counter table, that is a later migration.
- **Go:** the identity package signer and static analyser, handlers, `bind_session`-first data access, the pgx pool reset, the mailer and outbox delivery, the missing contract operations, and HTTP-level tests (ROADMAP items 1 to 8).
- **Incident response:** `docs/security/INCIDENT_RESPONSE.md` and its exercise.
- **R-DB10-1:** **not accepted for production** until the signing controls are implemented and independently verified, and an incident response plan exists and has been tested.

## 10. Prerequisites still needing an owner decision

1. **Explicit authorization to implement** 00008 and 00009 under this plan.
2. **Production rollback policy** for 00008 and 00009: forward-fix only, or `Down` allowed (4.4).
3. **The other D21 values.** They are not needed for tests, because tests use synthetic values, but are needed before any real environment runs the functions.
4. **Commit authorization** at each gate. Nothing is committed without it.

These are not blockers for implementation, but are still pending:

- D7 numbers;
- R-DEL-1 to R-DEL-4;
- R-DB10-1, for production;
- the dev-dependency exception expiry.

The remaining Prompt 06 documents (threat-model and controls sections, `INCIDENT_RESPONSE.md`, `security.yml`, `.env.example`, ADR-007 and the risk-register updates) are separate from the migration work.

## 11. Implementation status (updated 2026-12-07)

- **Stages A to C (authorized for local development and test):**
  - the test-database guard is in `db/scripts/test-db-guard.sh`;
  - the attack tests ran first against version 7: 15 of 15 attacks succeeded;
  - migration 00008 is implemented.
- **Gate 1 (after 00008):**
  - Codex and independent database/security reviews ran.
  - Findings that fell short of the design were fixed, with tests.
  - The owner then approved the corrections G1-1 (employee records) and G1-6 (audit metadata) and the recovery-code format (design 11.19).
  - The corrections were written test-first: `db/security/attack-gate1.sql` showed 5 of 5 attacks succeeding before the correction. They were implemented in 00008, section 11b. The second review round's evidence is in `.project/security/SECURITY_FINDINGS.md`.
- **Gate 1 final corrections (owner decisions, 2026-12-07):**
  - G1R-F1: `acube_app` lost every direct write on `employees` and `employee_positions`. Edits go through `app_update_employee` and position changes through `app_change_employee_position`.
  - G1R-F6: new employees and new positions only in active branches.
  - G1R-F5: database-written audit event names are reserved. `occurred_at` stays the transaction start time (documented).
  - Written test-first: 6 of 6 new attacks succeeded before the change, and test 14 plus three new two-connection checks failed. One of those checks reproduced a real race: an employee was created in a branch being closed at the same moment.
  - Evidence and the third review round: `.project/security/SECURITY_FINDINGS.md`.
- **Final Gate 1 branch correction (owner decisions, 2026-12-07):**
  - R3-F1: `acube_app` can no longer update, delete or truncate `branches`; inserts are limited to the contract's fields. Branch changes go through `app_update_branch` (`updateBranch`, `organization.structure.manage`), audited as `branch.updated`.
  - Edit scope follows the position in effect on the company's business date (`app.company_today`, `tenants.timezone`).
  - `acube_app` may write only the contract's application event names (41, `app.application_audit_actions`); database writers use the contract's names (`user.sessions_revoked` canonical).
  - Deferred: position cancellation and correction (future contract operation); HR rules on joining dates, exited employees and inactive departments or designations.
  - R-DB10-2 stays open for departments, designations and the other business tables.
  - Written test-first: 8 of 8 new attacks succeeded and tests 12, 14, 15, 16, the two-connection races and the audit-name check failed before the change.
  - Reviews: Codex found one Low limit (time-zone validation, documented). The independent review on the real server found F1 (branch-limited grants accepted) and F4 (direct audit inserts invisible to the check); both were fixed test-first. F2 (unauthenticated failure events cannot be written) and F3 (branch creation without a permission check, now undeletable) need owner decisions.
- **Gate 1 F2 and F3 (owner decisions, 2026-12-07):**
  - F2: the four contract failure events (`auth.sign_in_failed`, `auth.two_step_failed`, `auth.oidc_sign_in_failed`, `auth.password_reset_requested`) are recorded by database functions under an explicit `unauthenticated` actor with no user. They are reserved names; the application gained no audit privilege. No IP is recorded until Prompt 07.
  - F3: `acube_app` lost its branch insert; creation goes through `app_create_branch` (`createBranch`), audited as `branch.created`.
  - Written test-first: 4 of 4 new attacks succeeded and tests 15, 16 and 17 failed before the change.
  - Reviews: Codex found request IDs stored verbatim (Medium); the independent review found the same (L1) and branch names over 200 characters after trimming (L3). Both were fixed test-first. Unknown-account timing (L2) and constraint `DETAIL` (I1) are documented for Prompt 07 and the API layer.
- **Migration strategy for the corrections:**
  - 00008 is amended in place rather than corrected by a new migration. It is uncommitted and unreleased, and the only database that held it, `acube_test`, is rebuilt from scratch on every test run, so no local schema diverges.
  - Production rollback stays fix-forward only. The Down section refuses any non-test database.
- **Gate 1 closed (owner, 2026-12-07),** in the message "Authorization: Close Gate 1 and Begin Stage D — Migration 00009". The final results, the acknowledged limitation for unknown-account failures and the obligations carried into Prompt 07 are recorded in `.project/security/SECURITY_FINDINGS.md`, "Gate 1 closure". Closing the gate does not close DB-10 or F-01 to F-07 (section 7); they wait for the 00009 reviews.
- **Stage D (00009):** authorized for local development and test only, within the v16 design. Stage E is not started and needs separate approval.
- **Unchanged:** no commit, push, merge, fetch or branch switch has been made. `master` and `develop` are untouched. Nothing has been deployed and no production migration has run.
