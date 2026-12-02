# Discovery Report

- **Date:** 2026-12-02
- **Scope:** `prompts/01_REPOSITORY_DISCOVERY.md` only
- **Branch:** `feature/repository-discovery`, from `develop` at `ff0c5e8`
- **Status:** Complete. Awaiting the project owner's review. Prompt 02 has not been started.

Labels (`FACT`, `SOURCE`, `ASSUMPTION`, `RECOMMENDATION`, `QUESTION`) are defined in [BUSINESS_RULE_GOVERNANCE.md](BUSINESS_RULE_GOVERNANCE.md).

## Summary

1. `FACT` The repository is a clean Turborepo starter. There is no product code, backend, database, API contract, test or CI workflow.
2. `FACT` The design handoff is complete against its own manifest: 67 screens, 386 screenshots and 15 module specs.
3. `FACT` The legacy SQL Server schema is readable: 81 tables and 17 stored procedures, with no data rows.
4. `FACT` Legacy API documentation and approved business policies are missing.
5. `FACT` The design prototype contains a long employee handbook text labelled version 4.2. It is the best policy evidence available, but its origin is unverified and it conflicts with itself and with the design.
6. `FACT` The installed Next.js 16.3.8 is affected by two critical advisories. Nothing is deployed from this repository.

## Missing references

| Gap                                                  | Register entry                            | Effect                                                        |
| ---------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------- |
| Legacy API documentation                             | REF-001                                   | Compatibility needs are unknown. No legacy behaviour assumed. |
| Approved HR and business policies                    | REF-002                                   | Affected modules are `Blocked`.                               |
| Attendance rules                                     | ATT-001                                   | Attendance is `Blocked`.                                      |
| Leave policy                                         | LVE-001, LVE-002                          | Leave is `Blocked`.                                           |
| Payroll, tax and statutory rules                     | PAY-001 to 003, TAX-001, TAX-002, GRT-001 | Payroll, tax and settlement are `Blocked`.                    |
| Legacy data volumes, data quality and reference data | REF-003                                   | Migration effort cannot be estimated.                         |

These gaps must also be carried into `.project/REQUIREMENTS_TRACEABILITY.csv`, which prompt 02 creates.

## Conflicts between sources

All values below are unapproved. "Handbook" means the text in `docs/reference/design/08-prototype-source/Handbook.dc.html`. Other prototype files are in the same folder; module specs are in `docs/reference/design/06-modules/`.

| ID   | Subject                  | Conflicting statements                                                                                                                                    | Entry    |
| ---- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| X-01 | Leave carry-forward      | Handbook 7.1: 20 days. Handbook 7.11: 40 days. `AttendanceAdmin.dc.html`: 20. `Leave.dc.html`: 30.                                                        | LVE-001  |
| X-02 | Sick leave certificate   | Handbook 7.3 and `AttendanceAdmin.dc.html`: over 3 days. `leave.md` and `Leave.dc.html`: over 2 days.                                                     | LVE-001  |
| X-03 | Casual leave entitlement | `AttendanceAdmin.dc.html`: 6 days. `Leave.dc.html`: 8 days. The handbook text has no casual leave section.                                                | LVE-001  |
| X-04 | Sick leave entitlement   | `AttendanceAdmin.dc.html`: 6 days. `Leave.dc.html`: 7 days. Handbook 7.3 gives no number.                                                                 | LVE-001  |
| X-05 | Compensatory off         | Handbook 3.2: a weekday in the following week. `Leave.dc.html`: within 60 days.                                                                           | LVE-001  |
| X-06 | Work from home           | Handbook 3.5: over 2 days a month needs approval. The prototype's own version history says the limit rose to 8 days a month.                              | ATT-001  |
| X-07 | Working hours            | Handbook 3.1 and `AttendanceAdmin.dc.html`: 09:00 to 18:00. `Attendance.dc.html`: 09:30 to 18:30.                                                         | ATT-001  |
| X-08 | Late arrival             | Handbook 3.3: repeated lateness is recorded as misconduct. `Attendance.dc.html`: the third late arrival triggers a half-day deduction.                    | ATT-001  |
| X-09 | Daily timesheet hours    | Handbook timesheet policy: 8 hours unless the supervisor approves more. `timesheets.md`: 12-hour limit.                                                   | TIM-001  |
| X-10 | Loans                    | Handbook 5.2: one month's salary advance, for listed reasons, repaid in 3 to 4 instalments. `loans.md`: salary advance, personal loan and emergency loan. | LOAN-001 |
| X-11 | Company legal name       | Handbook: ACubetech Solutions Private Limited. Elsewhere in the prototype: ACUBE Technologies Pvt Ltd.                                                    | ORG-001  |
| X-12 | Sign-in provider         | Implementation prompts: Google login is required. `settings-and-admin.md`: Microsoft 365 single sign-on, with Google Workspace listed as an integration.  | AUTH-001 |

## Other findings

- `FACT` The design has a multi-company screen (`/admin/companies`). The screen mapping has no route for invitations or organization switching, which the controller prompt requires in the foundation.
- `FACT` The legacy schema has no tables for attendance, branches, clients, reimbursements or general loans. These modules have no legacy structure to migrate from.
- `FACT` Legacy money is stored as `float`, and most dates as text. Details are in [DATABASE_INVENTORY.md](DATABASE_INVENTORY.md).
- `FACT` A comment in `usp_SalaryRegister` describes a provident fund difference caused by truncating annual salary divided by 12. The procedure now rounds to whole rupees. This is evidence for PAY-003, not an approved rounding rule.

## Unresolved questions

Answers needed before the foundation can be built:

1. `QUESTION` AUTH-001: Which sign-in methods are needed in the first release: password, Google, Microsoft 365?
2. `QUESTION` ORG-001: What is the company's legal name, and is each customer company a separate tenant?
3. `QUESTION` AUTH-002: Can one person belong to more than one company? This decides the sign-in and membership model.

Answers needed before the affected modules:

4. `QUESTION` REF-002: Is the handbook text in the prototype copied from a real, approved ACUBE handbook? If so, can you supply the original?
5. `QUESTION` REF-001: Do legacy API documents or source code exist, and does any other system depend on that API?
6. `QUESTION` REF-003: Will legacy data be migrated? If so, how much history, and who can profile it safely?
7. `QUESTION` Who will sign off payroll and statutory rules, and by when?

The full list, with owners and options, is in [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md).

## Recommended next steps

All are `RECOMMENDATION` and need approval.

1. Review this report and answer questions 1 to 3.
2. Approve a separate, small dependency update that takes Next.js to 16.4.6 and clears the other advisories where possible. Do it before anyone exposes the app to a network.
3. Supply the original handbook, or confirm it does not exist.
4. Approve prompt 02 (requirements and traceability). It can proceed with the gaps marked as blocked.
5. Write the SQL Server-to-PostgreSQL migration assessment before any target schema design.

## Proposed sequence

`RECOMMENDATION` This follows `prompts/16_PROGRESSIVE_MODULE_DELIVERY.md`, with a stop for review after each row. Modules marked `Blocked` wait for their register entries.

| Order | Slice                                                     | Position                            |
| ----- | --------------------------------------------------------- | ----------------------------------- |
| 1     | Requirements, architecture and migration assessment       | May proceed once approved           |
| 2     | Organizations, branches, memberships and tenant isolation | Needs ORG-001 and AUTH-002          |
| 3     | Sign-in and sessions                                      | Needs AUTH-001                      |
| 4     | Roles and permissions                                     | May follow 3                        |
| 5     | App shell and employee portal                             | May follow 4                        |
| 6     | Employee records                                          | May follow 5; exits are `Blocked`   |
| 7     | Approvals and audit trail                                 | Approval rules `Blocked` by APR-001 |
| 8     | Attendance, then leave                                    | `Blocked`                           |
| 9     | Clients, projects and assignments, then timesheets        | Timesheets `Blocked` by TIM-001     |
| 10    | Assets                                                    | `Blocked` by AST-001                |
| 11    | Payroll, reimbursements, tax declarations and loans       | `Blocked`                           |
| 12    | Reports and operational hardening                         | Follows the modules it reports on   |

## What was not done

- No application code, migrations, packages, configuration or reference files were changed.
- No ECC skills were imported.
- The screenshots and PDFs were checked for presence, not reviewed visually one by one.
- The legacy database itself was not accessed. Only its schema script was read.
- The prototype's payroll and tax values were not checked against current law.
