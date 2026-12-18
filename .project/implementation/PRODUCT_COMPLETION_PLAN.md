# Product completion plan

- **Authority:** the owner's full autonomous product completion directive of 2026-12-11 (IMP-058). There are no phase gates. Routine decisions are defaults, recorded in `IMPLEMENTATION_DECISIONS.md`. Push, merge, deploy and real data stay forbidden.
- **Purpose:** the order in which the remaining product is built, and its status. Detailed evidence stays in the existing records.
- **Measured on 2026-12-11:** the contract defines 99 operations, of which 17 are served (all identity). Attendance, leave, timesheets, assets, payroll, tax, loans and reports have no contract, tables or screens yet.

## Way of working per unit

1. Database migration with RLS tenant isolation (`app.apply_tenant_policy`). Writes that need a permission go through `app.app_*` definer functions that check it. Database tests are written first.
2. Contract additions (`openapi/src`), bundled, with every contract rule passing. Go handlers behind `db.Tenant.Do`, with integration tests first, including tenant isolation and permission refusals.
3. Web screens to the approved design (candidate r1). Component tests, axe checks and Playwright layout checks across 6 viewports and both themes. Journeys run against the real API.
4. Demo data: `pnpm demo` gains realistic fictional Indian records for the unit.
5. Records: decisions, evidence, review log (Codex, or a labelled Claude self-review), traceability, limitations, changelog.

## Business rules not yet decided (BR-*)

The directive authorises researched, configurable provisional defaults. Each one is:
- recorded as **PROVISIONAL (owner directive)** in `.project/BUSINESS_RULE_DECISIONS.md`, with its official source and the date it was checked;
- stored as configuration (versioned by effective date where it is statutory), never hard-coded;
- listed in `STATUTORY_COMPLIANCE_MATRIX.md`, when statutory.

No compliance claim is made without evidence.

## Order and status

| # | Unit | Roadmap slice | Status |
| --- | --- | --- | --- |
| 1 | Identity: password, two-step, reset, sessions, invitations | S2 W1–W9 | Implemented (Google OIDC deferred: KL-28) |
| 2 | Organization settings, branches, departments, designations | S5 | Implemented (IMP-059; partial against the design: KL-71, KL-72) |
| 3 | Roles, permissions, users and user roles | S3 | Implemented (IMP-060; security requests and role edits wait for contract operations: KL-75, KL-78) |
| 4 | Employees: records, positions, IDs, invitations, bank accounts, documents, uploads, directory, My profile | S6 | Implemented except documents: records, directory, positions (S6a, IMP-061), bank accounts, invitations (S6b-1, IMP-062), My profile (S6c, IMP-063). Documents and uploads (S6b-2) deferred: the D8 upload type and size limits await approval and only a fake malware scanner exists (KL-86) |
| 5 | Notifications centre, audit log and export, shell landing with real data | S4, S14 (part) | Implemented except export and email delivery (IMP-065, KL-90); dashboard landing with real data implemented (IMP-071; partial against the design: KL-97) |
| 6 | Approval engine: inbox, request detail, decisions | S7 | Implemented for leave, one step (IMP-066, KL-92) |
| 7 | Holiday calendars and weekly offs | S8 | Calendars done in unit 2 (IMP-059); weekly offs planned |
| 8 | Clients, projects, assignments and rates | S11 | Implemented (IMP-064; dashboard and resource planner not built: KL-87) |
| 9 | Attendance and shifts | S9 | Implemented on provisional rules: check-in, days, corrections; shifts and status rules blocked (IMP-067, KL-93) |
| 10 | Leave | S10 | Implemented on provisional rules (IMP-066, KL-91); team leave for line managers as two lists, without the month calendar (IMP-073, KL-99) |
| 11 | Timesheets (clients, Jira references, approval) | S12 | Implemented on provisional rules: weeks, entries, copy, submit, approval; deadlines, extra hours and Done % blocked (IMP-068, KL-94) |
| 12 | Assets | S13 | Implemented on provisional rules: inventory, hand-over and acknowledgement, return, requests to IT; recovery, licences and maintenance blocked (IMP-069, KL-95) |
| 13 | Statutory rules engine (PF, ESI, PT, LWF, TDS, bonus, gratuity), versioned | S15, S16 | Implemented for PF, ESI, PT, LWF and TDS as versioned provisional defaults with sources (package `statutory`, `PAYROLL_STATUTORY_SOURCES.md`); bonus and gratuity not yet; owner or CA confirmation pending |
| 14 | Salary structures, payroll runs, payslips, locking, revisions, statutory exports | S15 | Implemented on provisional rules: components, structures, revisions, monthly and off-cycle runs, maker-checker approval, holds and releases, variance, arrears, mid-month revisions, loss of pay from unpaid leave, PAN and TDS without one, professional tax for women, PT exemptions, Gujarat and West Bengal tables, unlocking approved runs, register, journal, bank advice, payslips and their PDF, a warning when inputs change after computing, and a payroll reports page with gratuity liability (IMP-078 to IMP-103). Open: loss of pay from attendance absence (BR-ATT-001), the tax declarations summary (KL-96), owner answers for BR-GRT-001 |
| 15 | Tax declarations | S16 | Implemented on provisional limits: API, database and TDS use (IMP-105, KL-104), screens (IMP-106), report tab and demo declarations (IMP-107); proofs wait for uploads (TAX-002) |
| 16 | Loans and advances | S17 | Built on provisional defaults: API, database and recovery in payroll runs (IMP-108, BR-LOAN-001 open, KL-105); screens and demo loans (IMP-109); the employee gratuity panel and exit-date estimator (IMP-110, BR-GRT-001 open). Not built: the nominee (Form F), the recovery schedule export, the manager step, the perquisite |
| 17 | Reimbursements, exits and final settlement | S18, S19 | Reimbursements built on provisional defaults: API and database (IMP-111, BR-CLM-001 open, KL-106), payment with salary (IMP-112), screens and demo claims (IMP-113). Exits blocked on HR-011 |
| 18 | Reports and dashboards | S14, S21 | S14 implemented on provisional rules: headcount, joiners and leavers, leave, attendance and timesheet hours with CSV export; payroll and other reports wait (IMP-070, KL-96); the HR people overview (03-01) built from the reports (IMP-072, KL-98) |
| 19 | Full demo data set, clean-install check, manual testing guide | — | Done: payroll demo data (IMP-104) and tax declarations (IMP-107) done; demo data for every later module and the manual testing guide `docs/demo/DEMO_GUIDE.md` (IMP-194) done; clean-install check passed (IMP-195, 2026-12-18) |
| 20 | Final audit and owner handoff | AUD | Planned |
