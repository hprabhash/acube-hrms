# Traceability report

Generated on 2026-12-19 from `.project/implementation/REQUIREMENTS_IMPLEMENTATION_MATRIX.csv`, the source of truth: each row there names its implementation, its tests and its open points. The requirements themselves are in `docs/product/PRD.md` and `docs/product/NON_FUNCTIONAL_REQUIREMENTS.md`.

**165 requirements.**

| Build state | Rows |
| --- | --- |
| Built and tested | 97 |
| Partly built | 49 |
| Blocked on a decision or on data | 12 |
| Deferred | 2 |
| Out of scope by decision | 5 |

"Built and tested" includes rows built on provisional defaults: every statutory or HR value the owner has not approved is a versioned, configurable default with its source.

## By domain

| Domain | Built and tested | Partly built | Blocked | Deferred or out of scope |
| --- | --- | --- | --- | --- |
| ADM | 3 | 3 | 0 | 0 |
| APR | 5 | 1 | 0 | 0 |
| AST | 6 | 1 | 0 | 0 |
| ATT | 4 | 1 | 2 | 0 |
| AUD | 2 | 0 | 0 | 0 |
| AUTH | 14 | 1 | 0 | 1 |
| CLM | 0 | 1 | 0 | 0 |
| HELP | 0 | 1 | 0 | 0 |
| HR | 4 | 11 | 1 | 0 |
| LOAN | 0 | 3 | 1 | 0 |
| LRN | 0 | 0 | 0 | 1 |
| LVE | 6 | 1 | 0 | 0 |
| MIG | 1 | 0 | 3 | 0 |
| NFR | 3 | 6 | 1 | 0 |
| NOTIF | 2 | 2 | 0 | 1 |
| ORG | 4 | 4 | 0 | 0 |
| PAY | 8 | 2 | 2 | 1 |
| PERF | 1 | 0 | 0 | 0 |
| PLAT | 2 | 2 | 1 | 1 |
| PORT | 5 | 0 | 0 | 0 |
| PRJ | 7 | 0 | 1 | 0 |
| RBAC | 5 | 1 | 0 | 0 |
| RPT | 3 | 1 | 0 | 0 |
| SCOPE | 1 | 0 | 0 | 2 |
| SEC | 2 | 5 | 0 | 0 |
| TAX | 1 | 2 | 0 | 0 |
| TIME | 8 | 0 | 0 | 0 |

## Partly built (49)

| ID | Requirement | State | Open points |
| --- | --- | --- | --- |
| PLAT-002 | Tenant lifecycle | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: createTenant/suspendTenant/reactivateTenant/listTenants are Unserved stubs; no platform UI (02-04) |
| PLAT-004 | Platform and tenant privileges are separate | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: Platform API (platform.yaml) unserved, so the 403 checks for platform-to-tenant and tenant-to-platform calls cannot run |
| AUTH-013 | Disable sign-in and deactivate | Partial: disable, enable, sign out everywhere, sign everyone out | Sign-in and session refresh end after the final last working day (IMP-124). Z-27f (IMP-277, D-14 (3)): HR may then give a read-only former-employee access for the configured months; tested in db test 174, authn TestFormerAllowed, payroll TestAFormerEmployeeReadsOnlyTheirOwnRecords and the web former-access tests |
| ORG-001 | First customer company | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: Test and journey fixtures still use 'Tenant A'; no check that the product name never replaces the legal name |
| ORG-003 | Organization settings | Partial: security settings | Profile, logo, formats and notification defaults have no contract yet; the Google switch has no screen until IMP-151 |
| ORG-004 | Branches | Partial: branch records | KL-72 (coordinates, branch head with S6/attendance) |
| ORG-008 | Branch scope context | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No sidebar branch-scope chooser (dropped, IMP-075 #6); admin lists not filtered by a chosen scope |
| RBAC-006 | Team scope | Partial: branch scope | Team (manager line) scope for record reads not built (KL-80); leave, work from home and approvals already follow the reporting line |
| HR-001 | Employee records | Partly implemented, tested | Bank accounts, documents, invitations and statutory identifiers are built (KL-82 resolved). No team scope (KL-80). |
| HR-003 | Employee ID format details | Partly implemented, tested | Not decided (BR-HR-001): changing the prefix after go-live, legacy codes for migrated people, and what follows 999999. |
| HR-006 | Onboarding pipeline | Partly implemented, tested |  |
| HR-009 | Masked sensitive identifiers | Partly implemented, tested | UAN and ESI number built (IMP-178, formats only, KL-158). Account changes built (IMP-220, KL-83 resolved). Aadhaar notice wording for the legal adviser and no import yet (KL-146). |
| HR-010 | Exits and clearance | Partly implemented, tested |  |
| HR-011 | Full and final settlement | Partly implemented, tested | No compliance claimed; 17 open points in the research |
| HR-012 | Leave encashment | Partly implemented, tested | OSH year-end encashed days paid by the next monthly run or the settlement (Z-27g2, IMP-279: db test 175, payrun and settlement unit tests, TestYearEndLeaveEncashmentIsPaidOnce, TestTheSettlementPaysUnpaidYearEndEncashment); KL-122: no on-demand encashment |
| HR-013 | Announcements | Partly implemented, tested |  |
| HR-014 | HR dashboard | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No open positions; on-leave card not branch-filtered; attendance rate ignores leave/offs (KL-98) |
| HR-015 | Holiday calendar | Partial: calendars, holidays (add, correct, remove in a draft), publish, calendar file | KL-71 |
| HR-016 | Keep the legacy employee data categories | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No tables for education, family, nominations, passports, visas, previous employment, learning, exits; no approved per-table … |
| APR-003 | Approval routes | Provisional default (IMP-066) | BR-APR-001 open; HR second step not built (KL-92) |
| ATT-004 | Attendance status rules | Partly implemented, tested | Shifts, daily cap, spread-over, grace and late marks (recorded only), women's night rule, half-day and Absent? flags for HR (loss of pay only when HR confirms) on BR-ATT-001 provisional defaults; … |
| LVE-006 | Team calendar | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: Lists not a calendar; only approvers/leave managers see it, not employees; no real-API journey (KL-99) |
| AST-006 | Maintenance | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No maintenance tickets; requests never change device status, so Repair-until-closed not enforced (KL-95) |
| PAY-010 | Payroll reports | Partly implemented | Declarations report has no proofs columns until TAX-002; gratuity on provisional defaults (BR-GRT-001 open, no fixed-term flag, no actuarial valuation); CSV only, no Excel or PDF (KL-96) |
| PAY-012 | Employee payroll hub | Partly implemented | No salary advances, declarations or tax statement yet (KL-101) |
| TAX-001 | Tax declaration | Partly implemented | Proofs (TAX-002) not built; 80DD, 80DDB, 80E, 80G, 80TTA and PT stored but not applied (KL-104); limits provisional (BR-TAX-001, BR-TAX-002 open) |
| TAX-002 | Proof submission and verification | Partly implemented, tested | KL-104 (80DD, 80DDB, 80E, 80G verified but not deducted), KL-112; rules provisional, no compliance claim |
| LOAN-001 | Loan and advance requests | Partly implemented | No manager approval step (KL-105); one company-wide setting (KL-142) |
| LOAN-002 | Recovery schedule | Partly implemented | No per-loan schedule export; no recovery at exit (KL-105) |
| LOAN-004 | Gratuity calculator | Partly implemented | Estimate only, not a payout (final settlement KL-103); no nominee (Form F) |
| CLM-001 | Reimbursement claims | Partly implemented | business limits (Z-26a), send back (Z-26b), per-type thresholds (Z-26c) and removing a bill until someone acts (Z-26d, IMP-280: db test 176, TestABillIsRemovedUntilTheApproverActs, reimbursements.test.tsx) built; the billable-expenses report (Z-26e, IMP-281: db test 177, TestBillableExpenses, reports.test.tsx) built; a leaver's open claims decided before the settlement is approved (Z-26f, IMP-282: db test 178, TestASettlementWaitsForTheLeaversOpenClaims, settlements.test.tsx) built; journey blocks and the March payout of unused benefits, off by default (Z-26g, IMP-283: db test 179, TestLeaveTravelJourneyBlock, TestUnusedBenefitsArePaidWithMarchsRun, claim-type-block.test.tsx) built; no OCR (KL-144); KL-106 items remain |
| NOTIF-002 | Email notifications | Partly implemented, tested | Delivered and bounced never recorded; reminder types in-app only; the browser-test server has no SMTP (KL-108, KL-148) |
| NOTIF-005 | Notification events | Partly implemented, tested | Not wired: scheduled announcements publishing themselves, tax proof notices, released salary hold, handler reopening a ticket (KL-108) |
| RPT-004 | Export limits | Partly implemented | No server export, audit or rate limit yet (KL-96) |
| ADM-002 | First-release integrations | Partly implemented, tested | SMTP needs the operator's server and secrets; SPF/DKIM are the operator's DNS (KL-148) |
| ADM-003 | System pages | Partly implemented, tested | 503 maintenance and offline not built (no maintenance mode or offline saving); help-desk buttons wait for the help desk |
| ADM-004 | Security settings | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No IP allow-list; two-step policy not configurable |
| HELP-001 | Help desk | Partly implemented, tested |  |
| SEC-001 | Tenant isolation everywhere | Partly implemented, tested | Per-module cross-tenant read, write and list checks now cover every built module (IMP-083). Still open: file and export paths do not exist yet, so those criteria cannot be tested (KL-86, KL-96) |
| SEC-003 | Private file storage | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: Upload/download endpoints unserved; D8 limits unapproved; fake scanner only (KL-86, KL-27) |
| SEC-004 | Encryption of sensitive fields | Partly implemented, tested | Cloud KMS blocked by BR-INFRA-001 |
| SEC-005 | No PII in logs | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No log scan for bank, identity or salary flows (sensitive_integration_test and payroll tests check no logs) |
| SEC-007 | Personal data protection compliance | Partly implemented, tested | Notice wording for the legal adviser (KL-146); production storage sweeper not built (KL-171); stuck objects (KL-172); categories, periods and kept records for the legal adviser (KL-173); what an … |
| NFR-001 | Accessibility WCAG 2.2 AA | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No manual keyboard and screen-reader review recorded |
| NFR-004 | Performance targets | Partial | NFR-04d (reports as background jobs) and the owner's expected scale (NFR-04e) are open; leave report about 0.75 s (KL-180) |
| NFR-006 | Time zones and dates | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: Branch time zone not modelled (company only); no cross-zone month-boundary tests |
| NFR-007 | Money precision | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: Rounding rules are provisional, not owner-approved |
| NFR-008 | Language | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: Strings hard-coded, not externalised; Tamil sorting untested |
| NFR-009 | Observability | Partly implemented, tested | Evidence sweep 2026-12-12 (RETROSPECTIVE_BASELINE_2026-12-12.md); gaps: No correlation ID into jobs; no metrics or traces |

## Blocked on a decision or on data (12)

| ID | Requirement | State | Open points |
| --- | --- | --- | --- |
| PLAT-003 | Trial and licence limits | Blocked (business rules) |  |
| HR-007 | Onboarding payroll and tax items | Blocked (business rules) |  |
| ATT-002 | Geofence | Blocked (business rules) |  |
| ATT-006 | Biometric device integration | Blocked (business rules) |  |
| PRJ-008 | Project and overall income | Blocked (business rules) |  |
| PAY-006 | Payroll preview with verified fixtures | Blocked (business rules) |  |
| PAY-013 | Legacy payroll history | Blocked (business rules) |  |
| LOAN-003 | Loan perquisite note | Blocked (business rules) | BR-TAX-002 open (KL-105) |
| MIG-002 | Legacy data migration scope | Blocked (business rules) |  |
| MIG-003 | Profile before migrating | Blocked: no legacy data supplied (post-MVP) |  |
| MIG-004 | Legacy API compatibility | Blocked (business rules) |  |
| NFR-005 | Availability, backup and recovery | Blocked (business rules) |  |

## Deferred (2)

| ID | Requirement | State | Open points |
| --- | --- | --- | --- |
| AUTH-015 | Microsoft 365 sign-in | Deferred |  |
| NOTIF-004 | Teams and Slack delivery | Deferred |  |

## Out of scope by decision (5)

| ID | Requirement | State | Open points |
| --- | --- | --- | --- |
| PLAT-005 | Platform support access | Not built, by owner decision (2026-12-16, item 22) | Platform staff never see company data, so there is no support access to build. |
| PAY-001 | Payroll stays blocked | Superseded by owner decision 2026-12-12 | No compliance claimed until the owner approves the values |
| LRN-001 | Learning platforms | Not built, by owner decision (dropped 2026-12-16, item 23) |  |
| SCOPE-001 | No project management features | Out of scope |  |
| SCOPE-002 | No company switcher or multi-company membership | Out of scope |  |

## How each row is verified

- **Tests:** unit and integration tests named in the matrix row (Go, vitest and database tests), browser tests over the mock API and the real API, and the performance tests (`docs/testing/PERFORMANCE_REPORT.md`).
- **Evidence:** the latest results are in `.project/implementation/IMPLEMENTATION_TEST_EVIDENCE.md`.
- **Owner acceptance:** `docs/testing/OWNER_ACCEPTANCE_GUIDE.md`.
