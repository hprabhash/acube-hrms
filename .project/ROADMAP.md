# Roadmap

- **Date:** 2026-12-05
- **Status:** Approved by the project owner as the requirements baseline, 2026-12-05 (Gate 2). Individual items keep their own status.
- **Rules:** one vertical slice at a time, each ending at "Ready for manual testing" and waiting for the owner's approval (`prompts/16_PROGRESSIVE_MODULE_DELIVERY.md`). No dates are given, because they depend on business decisions not yet made.

## 1. Engineering phases

| Phase      | Prompt                                      | Purpose                                                                    | Status                              | Waits for                                              |
| ---------- | ------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------ |
| 01         | Repository discovery                        | Inventory of repository, design, legacy schema                             | Approved                            | —                                                      |
| —          | Gate 1: Next.js security remediation        | Patched Next.js 16.4.6                                                     | Approved with documented exceptions | —                                                      |
| —          | Engineering foundation and UI tooling       | Quality, TDD and UI standards; skills; ECC; Impeccable                     | Approved                            | —                                                      |
| 02         | Requirements and traceability               | This set of documents                                                      | Approved 2026-12-05                 | —                                                      |
| 03         | Architecture and ADRs                       | Modular monolith design, tenancy model, identity, queue, storage, versions | Approved 2026-12-05                 | —                                                      |
| 04         | Database and migrations                     | PostgreSQL schema, migration tooling, legacy mapping                       | Approved, merged 2026-12-05         | 03; uses LEGACY_MIGRATION_ASSESSMENT.md                |
| 05         | API-first OpenAPI                           | Contract for the foundation slices                                         | Approved 2026-12-06                 | 03, 04                                                 |
| 06         | Security and threat model                   | Threat model and controls                                                  | Not started                         | 03                                                     |
| 17         | Provider contracts and adapters             | Identity, email, storage, queue contracts and fakes                        | Not started                         | 03                                                     |
| 10, 18     | Testing and quality gates                   | Executable test suites and CI quality gates                                | Not started                         | 03                                                     |
| 12         | CI/CD with GitHub Actions                   | Pipeline running the quality gates                                         | Not started                         | 10                                                     |
| 07, 08, 09 | Go backend, Next.js, jobs and notifications | Implementation, delivered through the module slices below                  | Not started                         | Slices                                                 |
| 11         | Performance and database tuning             | Targets and measurements                                                   | Not started                         | First slices                                           |
| 13         | Deployment and rollback                     | Environments and release process                                           | Not started                         | Owner authorisation; no paid services without approval |
| 14         | Documentation and help                      | User and operator docs                                                     | Continuous                          | —                                                      |
| 15         | Release readiness                           | Go-live checklist                                                          | Not started                         | MVP slices approved                                    |

`RECOMMENDATION` Run 03, 06 and 17 close together, because tenancy, identity and provider contracts shape each other. Set up tests and CI (10, 12, 18) before the first feature slice, as the risk register requires (R-14).

## 2. Module slices

Order follows `prompts/16`, adjusted for the dependencies in [module-dependency-map.md](module-dependency-map.md).

| #   | Slice                                                                     | Release  | Requirements                                      | Blocked by                                          | Status      |
| --- | ------------------------------------------------------------------------- | -------- | ------------------------------------------------- | --------------------------------------------------- | ----------- |
| 1   | Platform foundation: tenants, platform admin, tenant isolation            | MVP      | PLAT, SEC-001, SEC-002                            | BR-PLAT-001 (licence rules only)                    | Not started |
| 2   | Identity: sessions, Google OIDC, password sign-in, recovery, invitations  | MVP      | AUTH, HR-005                                      | —                                                   | Not started |
| 3   | Roles and permissions, branch scope                                       | MVP      | RBAC, ORG-008                                     | —                                                   | Not started |
| 4   | App shell, employee portal landing, notification centre, audit foundation | MVP      | PORT-001, PORT-005, NOTIF-001, AUD-001            | —                                                   | Not started |
| 5   | Organization structure and settings                                       | MVP      | ORG                                               | BR-ORG-002 for documents only                       | Not started |
| 6   | Employee records, employee IDs, provisioning, directory, profile          | MVP      | HR-001 to HR-009, HR-014, HR-016, PORT-002        | BR-HR-001, BR-DATA-002                              | Not started |
| 7   | Approval engine                                                           | MVP      | APR                                               | BR-APR-001 (routes); the engine itself can be built | Not started |
| 8   | Holiday calendar                                                          | MVP      | HR-015, PORT-003                                  | —                                                   | Not started |
| 9   | Attendance                                                                | MVP      | ATT                                               | BR-ATT-001, BR-APR-001, BR-DATA-001                 | Blocked     |
| 10  | Leave                                                                     | MVP      | LVE                                               | BR-LVE-001, BR-LVE-002, BR-APR-001                  | Blocked     |
| 11  | Clients, projects and assignments                                         | MVP      | PRJ-001 to PRJ-004                                | —                                                   | Not started |
| 12  | Timesheets                                                                | MVP      | TIME                                              | BR-TIM-001, BR-APR-001                              | Blocked     |
| 13  | Assets                                                                    | MVP      | AST-001 to AST-006                                | BR-AST-001, BR-APR-001                              | Blocked     |
| 14  | Email notifications and reports                                           | MVP      | NOTIF-002 to NOTIF-005, RPT-001, RPT-003, RPT-004 | —                                                   | Not started |
| 15  | Salary structures and payroll                                             | Post-MVP | PAY                                               | BR-PAY-001 to BR-PAY-003, BR-TAX-001, BR-TAX-002    | Blocked     |
| 16  | Tax declarations                                                          | Post-MVP | TAX                                               | BR-TAX-001, BR-TAX-002                              | Blocked     |
| 17  | Loans, advances and gratuity                                              | Post-MVP | LOAN                                              | BR-LOAN-001, BR-GRT-001, BR-TAX-002                 | Blocked     |
| 18  | Reimbursements                                                            | Post-MVP | CLM                                               | BR-CLM-001, BR-APR-001                              | Blocked     |
| 19  | Exits and full and final settlement                                       | Post-MVP | HR-010, HR-011                                    | BR-EXT-001, BR-GRT-001, payroll entries             | Blocked     |
| 20  | Legacy data migration                                                     | Post-MVP | MIG                                               | BR-REF-003, BR-MIG-001, BR-DATA-002                 | Blocked     |
| 21  | Org chart, resource planner, announcements, saved reports                 | Post-MVP | ORG-007, PRJ-005, PRJ-006, HR-013, RPT-002        | BR-SCOPE-001                                        | Not started |
| 22  | Help desk, appraisals, learning                                           | Post-MVP | HELP-001, PERF-001, LRN-001                       | BR-SCOPE-001, BR-LRN-001                            | Not started |

Slices 1 to 8 and 11 can proceed once Gate 2 and the architecture are approved. Slices 9, 10, 12 and 13 complete the MVP and need HR, delivery and IT policies. The payroll family needs a qualified CA or payroll specialist.

## 3. Critical path to the MVP

1. Owner approves Gate 2 and answers Q-01 to Q-06 in [ASSUMPTIONS_AND_OPEN_QUESTIONS.md](ASSUMPTIONS_AND_OPEN_QUESTIONS.md).
2. Architecture, security and provider contracts (03, 06, 17), then database and API for the foundation (04, 05).
3. Test infrastructure and CI (10, 12, 18).
4. Slices 1 to 8 and 11, each approved by the owner after manual testing.
5. In parallel, HR supplies the approval, attendance, leave, timesheet and asset policies (BR-APR-001, BR-ATT-001, BR-LVE-001, BR-LVE-002, BR-TIM-001, BR-AST-001).
6. Slices 9, 10, 12, 13 and 14.
7. Release readiness (15).

## 4. Obligations carried into Prompt 07

Billing permissions (BR-PRJ-001, defaults approved 2026-12-06). Prompt 05 records these; Prompt 07 implements each with an automated test:

1. A new organization receives the default billing grants: `finance_viewer` has `projects.billing.view`; `org_admin` has `projects.billing.view` and `projects.billing.manage`.
2. An organization admin can grant and revoke the billing permissions through the authorized role-management workflow.
3. A finance viewer gets `403` when trying to set or change billing rates.
4. Authorization is evaluated on permission codes, never role names.
5. An organization's customized role permissions are respected, for example a role granted `projects.billing.view` can read rates and a role whose grant was revoked cannot.
6. Tenant isolation is verified for every billing operation: another company's projects, assignments and rates return `404`.

Security foundation (Prompt 06, owner decisions D1 and D2, and the role-delegation decisions of 2026-12-06 and 2026-12-07; design in `docs/security/TENANT_CONTEXT_DESIGN.md`). Prompt 06 builds the database layer. Prompt 07 builds on it, with automated tests:

1. **Tenant requests.** Every tenant request opens a read-write transaction and calls `app.bind_session` first. The data-access layer offers no other way to reach tenant data. The pgx pool resets connections with `DISCARD ALL` and clears its statement cache, or uses describe-exec mode; pool reuse is tested in Go.
2. **Identity package.** Only the identity package signs assertions. A Go test and a static analyser enforce the boundary. Go and SQL share the assertion and digest test vectors.
3. **No direct writes.** Credential, role-grant and approval changes go only through the named database functions. No handler is given a table grant.
4. **Mailer and outbox.** The mailer and the encrypted outbox deliver invitation and reset tokens. No API response contains an invitation or reset token.
5. **Missing operations.** Contract operations, permission codes and handlers are added for:
   - role-permission editing;
   - grant, role-change and account-action approvals;
   - email change, authenticator reset, unlock and Google unlinking;
   - invitation revocation;
   - listing another user's sessions;
   - the second-admin request.

   Each code is classified as sensitive or not, and given a delegation policy, in its migration. Each needs owner confirmation where the matrix does not cover it.
6. **Approval screens** show the target's recovery history (actor, action, time, outcome) and the current restricted set. `find_sign_in_account` returns the credential version, and the signer includes it as the `cv` claim. Sign-in and two-step handlers pass the credential versions through unchanged.
7. **No other paths.** All recovery handlers call `admin_request_account_action`. No alternative recovery or re-invitation path exists. The self-service email confirmation and email-change screens (clearance Step B) use `app_request_email_confirmation`, `app_confirm_email`, `app_request_email_change` and `app_confirm_email_change`, and their contract operations are confirmed with the owner. The final step collects a re-authentication (password or TOTP) and sends it as a `reauth` assertion. Disable and revoke handlers, including bulk handlers and Prompt 09 jobs, pass the initiating actor so that the restricted-actor bar applies. Contract operations are added for containment requests and approvals, company suspension requests (coded reason, internal target reference), the platform suspension-request list and its action and dismiss operations, and clearance-attempt cancellation, each confirmed with the owner.
8. **Delegation and recovery tests.** Every rule from the delegation and recovery decisions has an HTTP-level test in addition to the database tests:
   - may-assign subset;
   - no self-assignment;
   - last admin;
   - second approver;
   - dominance;
   - branch scope;
   - recovery approval;
   - recovery-actor separation;
   - bootstrap.
9. **Rate limiting (D7, architecture approved 2026-12-07).** Counters are shared across all API servers; no per-process in-memory counters. Prompt 07 defines the trusted proxy infrastructure explicitly, and derives the client IP only from forwarding headers set by that infrastructure. It never blindly trusts client-supplied forwarding headers. No numeric limit is enforced until the owner approves values. Reads, writes, uploads and exports wait for usage figures, bulk-operation sizes, D8 and D11.
10. **Approved security parameters.** An owner-run step after the migration inserts the approved values into `app.security_parameters`: `second_admin_request_seconds` 604,800, `second_admin_invitation_seconds` 259,200, and the D22 platform values. Pending keys stay absent. The second-admin invitation and expiry lifecycle (design 11.11, "Expired invitation and the pending account") gets HTTP-level tests alongside P38.
11. **R-DB10-1.** It is not accepted for production. Acceptance waits for the identity-package signing controls (item 2) to be implemented and independently verified, and for a tested incident response plan.
