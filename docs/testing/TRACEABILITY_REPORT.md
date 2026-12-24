# Traceability report

Generated on 2026-12-23 from `.project/implementation/REQUIREMENTS_IMPLEMENTATION_MATRIX.csv`, the source of truth: each row there names its implementation, its tests and its open points. The requirements themselves are in `docs/product/PRD.md` and `docs/product/NON_FUNCTIONAL_REQUIREMENTS.md`. The rows were swept against the units built since 2026-12-19 (the "Sweep 2026-12-23" notes).

**166 requirements.**

| Build state | Rows |
| --- | --- |
| Built and tested | 123 |
| Partly built | 31 |
| Blocked on a decision or on data | 1 |
| Deferred | 0 |
| Out of scope by decision | 11 |

"Built and tested" includes rows built on provisional defaults: every statutory or HR value the owner has not approved is a versioned, configurable default with its source. No row claims statutory compliance.

## By domain

| Domain | Built and tested | Partly built | Blocked | Deferred or out of scope |
| --- | --- | --- | --- | --- |
| ADM | 4 | 2 | 0 | 0 |
| APR | 6 | 0 | 0 | 0 |
| AST | 7 | 0 | 0 | 0 |
| ATT | 5 | 2 | 0 | 0 |
| AUD | 2 | 0 | 0 | 0 |
| AUTH | 15 | 0 | 0 | 1 |
| CLM | 1 | 0 | 0 | 0 |
| HELP | 0 | 1 | 0 | 0 |
| HR | 8 | 8 | 0 | 0 |
| LOAN | 4 | 0 | 0 | 0 |
| LRN | 0 | 0 | 0 | 1 |
| LVE | 6 | 1 | 0 | 0 |
| MIG | 1 | 0 | 0 | 3 |
| NFR | 4 | 6 | 0 | 0 |
| NOTIF | 3 | 1 | 0 | 1 |
| ORG | 5 | 3 | 0 | 0 |
| PAY | 8 | 2 | 1 | 2 |
| PERF | 1 | 0 | 0 | 0 |
| PLAT | 4 | 1 | 0 | 1 |
| PORT | 5 | 0 | 0 | 0 |
| PRJ | 8 | 0 | 0 | 0 |
| RBAC | 6 | 0 | 0 | 0 |
| RPT | 4 | 0 | 0 | 0 |
| SCOPE | 1 | 0 | 0 | 2 |
| SEC | 4 | 4 | 0 | 0 |
| TAX | 3 | 0 | 0 | 0 |
| TIME | 8 | 0 | 0 | 0 |

## Partly built (31)

| ID | Requirement | State | Open points |
| --- | --- | --- | --- |
| PLAT-002 | Tenant lifecycle | Partly implemented, tested | Sweep 2026-12-23: IMP-129, IMP-130; Z-50a IMP-359. Remains: KL-116: second-admin and suspension requests have no contract operation or screen. |
| ORG-001 | First customer company | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: Test and journey fixtures still use 'Tenant A'; no check that the product name never replaces the legal name |
| ORG-003 | Organization settings | Partly implemented, tested | Sweep 2026-12-23: IMP-274 letterhead; Z-03 Google domains; IMP-266 company email switches. Remains: financial year, date, number and locale formats. |
| ORG-008 | Branch scope context | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No sidebar branch-scope chooser (dropped, IMP-075 #6); admin lists not filtered by a chosen scope |
| HR-006 | Onboarding pipeline | Partly implemented, tested |  |
| HR-007 | Onboarding payroll and tax items | Partly implemented, tested | Sweep 2026-12-23: IMP-244 (PF options), IMP-247 (earlier employer tax), IMP-251 (nominations). Remains: the onboarding checklist items stay ticks; no Form 11 form. |
| HR-009 | Masked sensitive identifiers | Partly implemented, tested | UAN and ESI number built (IMP-178, formats only, KL-158). Account changes built (IMP-220, KL-83 resolved). Aadhaar notice wording for the legal adviser and no import yet (KL-146). |
| HR-010 | Exits and clearance | Partly implemented, tested |  |
| HR-012 | Leave encashment | Partly implemented, tested | Sweep 2026-12-23: Z-27g2 IMP-279: OSH year-end encashed days paid. Remains: encashment on demand (KL-122). |
| HR-013 | Announcements | Partly implemented, tested |  |
| HR-014 | HR dashboard | Partly implemented, tested | Sweep 2026-12-23: Z-51e, Z-51h to Z-51j IMP-350, IMP-366 to IMP-368. Remains: KL-98: open positions, late arrivals, on duty. |
| HR-016 | Keep the legacy employee data categories | Partly implemented, tested | Sweep 2026-12-23: Z-22c IMP-251 (family, nominations); Z-41d IMP-343 (passports, visas). Remains: no education or previous-employment records; learning dropped (LRN-001). |
| ATT-004 | Attendance status rules | Partly implemented, tested | Sweep 2026-12-23: Z-32a to Z-32h IMP-303 to IMP-312; KL-126 to KL-128 resolved. Remains: KL-119: regularisation limits and the payroll attendance cut-off; BR-ATT-001 values with the adviser. |
| ATT-006 | Biometric device integration | Partly implemented, tested | Sweep 2026-12-23: Z-33b IMP-314, migration 00184 (device base with a simulator). Remains: a test with a real device (KL-181; external, D-22). |
| LVE-006 | Team calendar | Partly implemented, tested | Sweep 2026-12-23: IMP-221 week strip; IMP-349 direct reports only, per the design. Remains: employees do not see their team's week; no real-API journey. |
| PAY-010 | Payroll reports | Partly implemented, tested | Sweep 2026-12-23: Z-09b3b IMP-234; Z-22a IMP-249. Remains: proofs columns in the declarations report; no actuarial valuation. |
| PAY-012 | Employee payroll hub | Partly implemented, tested | Sweep 2026-12-23: me/payroll: declaration and proofs tabs. Remains: the tax statement tab. |
| NOTIF-002 | Email notifications | Partly implemented, tested | Sweep 2026-12-23: Z-45 IMP-266: every type emailable. Remains: delivery and bounce states need SES (Z-55, external); a joiner without a sign-in gets no welcome email (KL-108). |
| ADM-002 | First-release integrations | Partly implemented, tested | SMTP needs the operator's server and secrets; SPF/DKIM are the operator's DNS (KL-148) |
| ADM-004 | Security settings | Implemented, tested | Sweep 2026-12-23: Z-12 IMP-239: any role can require two-step. 2026-12-24: the IP allow-list for sign-in (D-52; IMP-393, IMP-394; migrations 00244 and 00245). It is off by default, a second org admin approves turning it on, the caller is warned before locking out their own address, and the platform team can turn it off for recovery. Evidence: db tests 258 and 259; `TestIPAllowlist` and `TestPlatformTurnsIPAllowlistOff`; ip-allowlist.test.tsx and platform-network.test.tsx; e2e network-access.spec and platform-pages.spec on desktop and mobile. |
| HELP-001 | Help desk | Partly implemented, tested | Sweep 2026-12-23: Z-44a and Z-44b IMP-357, IMP-358. Remains: on-call paging and inbound email replies need outside services. |
| SEC-003 | Private file storage | Partly implemented, tested | Sweep 2026-12-23: uploads (00056, files/policy.go); Z-55b IMP-271 S3 and ClamAV adapters. Remains: upload limits provisional (KL-27); the adapters run first at staging (D-35). |
| SEC-004 | Encryption of sensitive fields | Partly implemented, tested | Sweep 2026-12-23: Z-55a IMP-268: the key in Secrets Manager under KMS (infra/aws/secrets.tf). Remains: the AWS go-ahead (D-35). |
| SEC-005 | No PII in logs | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No log scan for bank, identity or salary flows (sensitive_integration_test and payroll tests check no logs) |
| SEC-007 | Personal data protection compliance | Partly implemented, tested | Sweep 2026-12-23: Z-42 IMP-265, Z-42b IMP-270, Z-91a IMP-364. Remains: KL-146 translations, KL-175, the legal adviser lock (D-19). |
| NFR-001 | Accessibility WCAG 2.2 AA | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No manual keyboard and screen-reader review recorded |
| NFR-004 | Performance targets | Partly implemented, tested | Sweep 2026-12-23: Z-40a IMP-331: headcount, movement and leave 47 to 173 ms at p95. Remains: attendance, timesheet and newer reports to measure; the owner's expected scale. |
| NFR-005 | Availability, backup and recovery | Partly implemented, tested | Sweep 2026-12-23: Z-54 IMP-263 (D-34): backup and restore scripts, runbook, local drill passed. Remains: production backups and point-in-time restore on AWS (D-35 go-ahead); quarterly drills. |
| NFR-006 | Time zones and dates | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: Branch time zone not modelled (company only); no cross-zone month-boundary tests |
| NFR-008 | Language | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: Strings hard-coded, not externalised; Tamil sorting untested |
| NFR-009 | Observability | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No correlation ID into jobs; no metrics or traces |

## Blocked on a decision or on data (1)

| ID | Requirement | State | Open points |
| --- | --- | --- | --- |
| PAY-006 | Payroll preview with verified fixtures | Blocked (business rules) |  |

## Deferred (0)

| ID | Requirement | State | Open points |
| --- | --- | --- | --- |

## Out of scope by decision (11)

| ID | Requirement | State | Open points |
| --- | --- | --- | --- |
| PLAT-005 | Platform support access | Not built, by owner decision (2026-12-16, item 22) | Platform staff never see company data, so there is no support access to build. |
| AUTH-015 | Microsoft 365 sign-in | Out of scope by owner decision (D-36) | Sweep 2026-12-23: D-36: Microsoft 365 sign-in dropped for this release. |
| PAY-001 | Payroll stays blocked | Superseded by owner decision 2026-12-12 | No compliance claimed until the owner approves the values |
| PAY-013 | Legacy payroll history | Out of scope by owner decision (D-37) | Sweep 2026-12-23: D-37: year-to-date pay and tax import built instead (Z-43e, IMP-356). |
| NOTIF-004 | Teams and Slack delivery | Out of scope by owner decision (D-36) | Sweep 2026-12-23: D-36: Teams and Slack delivery dropped for this release. |
| LRN-001 | Learning platforms | Not built, by owner decision (dropped 2026-12-16, item 23) |  |
| MIG-002 | Legacy data migration scope | Out of scope by owner decision (D-37) | Sweep 2026-12-23: D-37: general CSV imports only (Z-43, IMP-351 to IMP-356). |
| MIG-003 | Profile before migrating | Out of scope by owner decision (D-37) | Sweep 2026-12-23: D-37. |
| MIG-004 | Legacy API compatibility | Out of scope by owner decision (D-37) | Sweep 2026-12-23: D-37. |
| SCOPE-001 | No project management features | Out of scope |  |
| SCOPE-002 | No company switcher or multi-company membership | Out of scope |  |

## How each row is verified

- **Tests:** unit and integration tests named in the matrix row (Go, vitest and database tests), browser tests over the mock API and the real API, and the performance tests (`docs/testing/PERFORMANCE_REPORT.md`).
- **Evidence:** the latest results are in `.project/implementation/IMPLEMENTATION_TEST_EVIDENCE.md`.
- **Owner acceptance:** `docs/testing/OWNER_ACCEPTANCE_GUIDE.md`.
