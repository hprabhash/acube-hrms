# Implementation progress

| Date | Phase / unit | Work | Status | Next |
| --- | --- | --- | --- | --- |
| 2026-12-09 | R0 | Baseline inspection; baseline tests run (all pass); records created; roadmap; decisions IMP-001–IMP-008 | Implemented | P06-D unit D1 |
| 2026-12-09 | P06-D / D1 | Catalogue changes for delegation (test-first); Codex review; findings fixed | Independently reviewed | D2 |
| 2026-12-09 | P06-D / D2 | Outcome type, refusal recording, revoke, status, sessions dominance, post-lock actor re-check (IMP-010, IMP-011); Codex review (no findings) | Independently reviewed | D3 |
| 2026-12-09 | P06-D / D3 | Grant with approval: `admin_grant_user_role`, trigger computation, `role_grant_requests`, approve/reject/cancel, invalidation (IMP-012); Codex review assessed | Independently reviewed | D4 |
| 2026-12-09 | P06-D / D4 | Role-change requests (E8): request/approve/reject/cancel, gating, A8 safety net, invalidation (IMP-013); mutation-tested; Codex review assessed (CX-D4-1 hardened) | Independently reviewed | D5 |
| 2026-12-09 | P06-D / D5 | Invitations (E9): D5a revocation and the open-invitation index (IMP-014); D5b issue, re-issue and the mailer key store (IMP-015); D5c acceptance re-checks (IMP-016); mutation-tested; Codex reviews assessed | Independently reviewed | D6 |
| 2026-12-09 | P06-D / D6 | Company creation and bootstrap: D6a company creation and default roles (IMP-017); D6b first-admin re-issue (IMP-018); D6c second administrator (IMP-019); mutation-tested; Codex reviews assessed | Independently reviewed | D7 |
| 2026-12-09 | P06-D / D7 | Recovery and containment: D7a recovery protection flag (IMP-020); D7b account actions, digests and restrictions (IMP-021); D7c restricted-actor bars (IMP-022); D7d containment with the U-18 decisions and the IMP-002a addendum (IMP-023); D7e clearance Step A (IMP-024); D7f clearance Step B (IMP-025); mutation-tested; Codex reviews assessed | Independently reviewed | D8 |
| 2026-12-09 | P06-D / D8 | Company suspension: D8a suspend and reactivate with clearance invalidation (IMP-026); D8b suspension requests (IMP-027); mutation-tested; Codex reviews assessed | Independently reviewed | D9 |
| 2026-12-09 | P06-D / D9 | E10 blocked on P3 (IMP-028, KL-25); D9a completes the Stage D audit catalogue; Codex: no findings | Independently reviewed; E10 Blocked | P06-E |
| 2026-12-09 | P06-D | Migration 00009 complete for every unblocked item: 35 database test files, every unit mutation-tested and reviewed by Codex | Implemented, tested, independently reviewed (E10 Blocked) | P06-E |
| 2026-12-09 | P06-E | Prompt 06 documents completed; security workflow written; test 27 coverage added and mutation-tested (IMP-029) | Implemented; independently reviewed (CX-P06E-1 and -2 fixed) | P17 |
| 2026-12-10 | P17 | Provider contracts, suites, fakes, `storagelocal`, documents (IMP-030); mutation-tested; Codex review assessed (CX-P17-1 hardened); vendor adapters deferred (KL-28) | Independently reviewed | P10/18 |
| 2026-12-10 | P10/18 | Go integration harness, Vitest (api-client, web), Playwright with axe, turbo test task, `quality.sh`, TEST_DATA, TEST_STRATEGY, QUALITY_DASHBOARD (IMP-031); mutation-tested; PR tier passed; Codex CX-P1018-1 and -2 fixed | Independently reviewed | P12 |
| 2026-12-10 | P12 | `ci.yml` (7 jobs, SHA-pinned, read-only token, race detector, native PostgreSQL 19), runner rule in both guards, CI_CD.md (IMP-032); Codex CX-P12-1 and -2 fixed | Independently reviewed; **not run on GitHub** (KL-33) | P07-F |

| 2026-12-10 | P07-F | Tenant data layer, config, httpx, session/CSRF, server and `cmd/api`, identity signer and archtest boundary, rate-limit mechanism (migration 00010), r5 §C.2a body boundary with the contract executed at runtime, generated strict-server wiring (IMP-033 to IMP-040) | Test-first with mutation rounds; Codex CX-P07F-1 (3 findings fixed) and CX-P07F-2 (none); fast, DB, integration and contract suites pass | P08-F |

**Current phase:** P08-F (Next.js foundation).

## 2026-12-10: owner answers and the first local commits

- The owner answered A10 to A23 one by one, each time choosing the recommended option (IMP-045). The values are applied and tested; P09 is approved and comes next.
- The owner authorised local commits only. Seven commits on `security/threat-model`, by area: design reference, database and security, contract, Go backend, web shell, CI and gates, and these records. **Not pushed and not merged**; CI has still never run on GitHub (KL-33).

## 2026-12-10: P09 implemented

- P09 is built test-first (IMP-046): roles `acube_worker` and `acube_mailer`, migration 00012, DB tests 39 to 42, P09 attacks J1–J15 (6 of 8 succeeded before, 0 of 15 after), the River adapter and worker command, and the outbox mailer with an end-to-end password reset. All gates pass (`IMPLEMENTATION_TEST_EVIDENCE.md`, P09). Open items: KL-39 to KL-44. Codex reviews CX-P09-1 (rejected with evidence) and CX-P09-3 (two findings fixed test-first) are assessed; CX-P09-2 was killed before it reported.

## 2026-12-10: slice 2, units W1 and W2

- The owner accepted 64 MiB / 3 passes as the provisional Argon2id default; the 100 ms target is unverified (IMP-047 addendum, KL-45).
- W2 password sign-in is served end to end (IMP-048): rate limits, timing-equal refusals, one generic 401, lockout and audit, a session or two-step challenge, and the session body under the company's binding. Codex found three issues: two were fixed test-first, one is an accepted residual (KL-47). Next: W3 (session middleware, `getSession`, sign-out).
- W3 is served (IMP-049): session middleware, `getSession` and `signOut`. Codex found a 403 for dead sessions and an uncleared empty cookie; both were fixed test-first. A timing-test flake was fixed without loosening its bounds. Next: W4 (two-step and the trusted-device cookie).
- W4a is served (IMP-050, IMP-051): two-step completion by TOTP or recovery code, field encryption (D4), the trusted-device cookie, and migration 00013. The owner approved the TOTP parameters. Codex found that parallel guesses could outrun the 3-attempt lock (fixed: per-user serialisation) and a pre-1970 step error (fixed). Next: W4b (enrolment and trusted-device management).
- W4b is served (IMP-052): enrolment, removal with re-authentication, recovery-code regeneration and trusted-browser management, with migration 00014. One owner decision is pending: the `removeTotp` request body is a breaking contract change (KL-52). Codex is unavailable until 2026-12-12; a Claude subagent review was run in its place and logged as such.
- W5 is served (IMP-053): password reset request and confirm, password change with re-authentication, and listing and revoking my sessions, with migration 00015 (BR-SEC-001 on reset). Codex unavailable; a supplementary Claude review found the missing password-rule checks, fixed test-first.
- W6 is done (IMP-054): web sign-in with two-step, password reset by link, and sign-out, forwarded same-origin to the Go API. Browser journeys run against the real API (KL-37 partly closed). Codex unavailable; a supplementary Claude review found two Medium bugs (reset token under StrictMode, lost focus), fixed test-first. S2 W1–W6 are complete pending owner decisions (KL-51, KL-52, KL-53) and the owed Codex reviews.

## 2026-12-11: slice 2, units W7 and W8

- The owner asked whether everything was ready for testing and to continue. W7 adds `pnpm demo`: the real API and the web app over temporary synthetic data, with reset links printed to the terminal (IMP-055). W8 adds My profile · Security: sessions, trusted browsers, password change and two-step settings, with browser journeys against the real API that close KL-58 (IMP-056).
- Codex is still unavailable (usage limit until 2026-12-12 13:40), so CX-S2W7/8-1 is not performed; a supplementary Claude review is logged as such.
- Still open for the owner: KL-51, KL-53 (KL-52 approved later the same day), and the Codex reviews owed for W4-3, W4b, W5, W6, W7 and W8.

## 2026-12-11: owner directive and slice 2 unit W9

- The owner approved KL-52 (IMP-057) and then issued the full autonomous product completion directive: every documented module, without phase gates (IMP-058).
- W9: an invitee opens the emailed link, sees the company and expiry, sets a first password and is signed in (IMP-058). `pnpm demo` prints an invitation link for Chitra C.

## 2026-12-11: unit 2, Organisation (S5)

- An organisation admin manages branches, departments (with sub-departments) and designations, the security settings, and holiday calendars per year (organisation-wide or per branch: draft, add holidays, publish). Employees see their published holidays at `/holidays` (IMP-059).
- Each company's records stay its own: the database refuses writes without the permission (migration 00017), and the API checks it first.
- `pnpm demo` now starts with fictional organisation data: Acubetech Solutions Pvt Ltd, four branches, departments, designations and a published 2026 calendar; Asha A is the organisation admin.
- Found and fixed while testing: a PATCH could not clear a field (null was read as "unchanged"); menu links to unbuilt pages stalled pages in Chrome (KL-69).
- Requirements-to-implementation status is now tracked per requirement in `REQUIREMENTS_IMPLEMENTATION_MATRIX.csv`.

## 2026-12-12: unit 11, timesheets (S12), on provisional rules

- Everyone with an employee record logs time by week against the projects they are assigned to: a Jira reference, a title, estimated and actual hours. Each entry is saved as it is added; last week can be copied into an empty week.
- A week is submitted to the same approver as leave, who approves or returns it with a reason in Approvals. Approved weeks are locked. HR sees everyone's weeks by status.
- The 12-hour daily limit, Monday weeks and the approver are provisional defaults; deadlines, extra-hours approval and Done % wait for the timesheet policy (IMP-068, KL-94; BR-TIM-001 and BR-APR-001 stay open).

## 2026-12-11: unit 9, attendance (S9), on provisional rules

- Everyone with an employee record checks in and out on the web (no location), and sees the month: hours for each day, weekly offs, holidays, leave and days with no record.
- People ask to correct a day's check-in and check-out; the same approver as leave decides it in Approvals, and an approved correction sets the day's hours. HR sees every correction by status, and an employee's month on their profile.
- No shifts, late marks, geofence, devices or work from home: those wait for the attendance policy (IMP-067, KL-93; BR-ATT-001 and BR-DATA-001 stay open).

## 2026-12-11: units 6 and 10, approvals and leave (S7, S10), on provisional rules

- Everyone with an employee record sees their leave balances, applies for leave with a live day count (weekly offs and holidays left out, half days allowed), and cancels pending leave or approved leave that has not started.
- Requests go to the reporting manager, or to HR when the manager can't approve; nobody approves their own. Approvers approve or reject (with a reason) in Approvals.
- HR sets leave types and days a year, weekly offs, and adjusts balances with a reason. These are provisional defaults under the owner's directive, not approved rules (IMP-066; BR-LVE-001, BR-LVE-002 and BR-APR-001 stay open; KL-91, KL-92).

## 2026-12-11: unit 5, audit log and notifications (S4)

- Administrators with audit access for all branches read the company's audit log, filtered by action, record type and date, and open any event's details. Nobody else can read it, including through the database.
- Everyone has a notification bell with an unread count, and an inbox where they mark notifications read and open them. People see only their own notifications.
- Security notifications are required and can't be turned off. Email delivery and the audit export come later (KL-90).

## 2026-12-11: unit 8, clients and projects (S11)

- Administrators add clients and projects, assign people (billable or not, by choice) and set hourly billing rates by date. Project managers with a branch-limited grant see and change only their own projects (IMP-064).
- Rates are shown only to people with billing access for all branches. Work without a rate is flagged "No rate: earns nothing".
- Everyone sees their own assignments under My projects. Hours appear once timesheets arrive.

## 2026-12-11: unit 4c, My profile (S6c)

- Everyone sees their own record (position, manager, ID, work email) and their own bank accounts, masked, under My profile. Security moved under the same tabs (IMP-063).
- Read-only: changes go through HR until the approval rules are decided (HR-008).

## 2026-12-11: unit 4b, bank accounts and invitations (S6b-1)

- HR adds a person's bank accounts: the number is typed twice, stored encrypted, and shown only as its last four digits. Every view is recorded. Accounts are visible only within the viewer's branches, which the database enforces too (IMP-062).
- HR sends a sign-in invitation from the profile. The account is created with the work email and linked to the record, and re-sending replaces the earlier link. Someone who already signs in, or has no work email, gets a clear refusal.
- `pnpm demo`: Asha can add bank accounts and send invitations; the console mailer prints the invitation link.
- Not yet: documents and uploads (S6b-2), My profile edits and my bank accounts (S6c), account changes and verification (KL-83), invitation status (KL-84).

## 2026-12-11: unit 4a, Employees (S6a)

- HR sees the company directory and can search, filter (status, branch, department), sort and page it. A records manager adds a person and gets the next employee ID (IMP-061).
- A person's profile shows who they are, their contact details, manager and dates, and their position history (Current, Scheduled, Past). Records managers edit details (with the record's version) and schedule position changes from a date.
- Records are read only within the caller's branches, and other companies' people are never visible.
- `pnpm demo`: the company has thirteen people with positions and a reporting line, and Asha manages employee records.
- Not yet: invitations from a profile, bank accounts, documents, My profile edits (S6b, S6c), team scope, and a searchable manager picker (KL-80 to KL-82).

## 2026-12-11: unit 3, Users & roles (S3)

- An administrator sees each role's permissions, with use and may assign kept apart and sensitive codes marked, finds people by name, email or status, and opens a person's access: what their grants add up to, by branch, and where each right comes from (IMP-060).
- Grant a role for all or selected branches; revoke a grant; sign a person out everywhere; disable sign-in with a reason, and enable it again. The database decides each change: granted at once, turned into a request for a second approval (sensitive or admin-making roles, re-enabling a protected person), or refused with its reason, which is recorded. Nobody changes their own access.
- `pnpm demo`: the company has its default roles, a company owner with the Organization admin role, and Asha administers users and roles too.
- Not yet: approving requests (Security requests tab), another person's sessions, role editing and a single-person page (KL-75 to KL-78).

## 2026-12-12: unit 12, assets (S13), on provisional rules

- IT keeps the company's devices: add and edit them, hand one to an employee, record its return with its condition. Each device keeps its handover history.
- Everyone sees the devices they hold in My assets, acknowledges each one, and asks IT for a new item, a repair, a replacement or a return. IT moves requests through their stages in Asset requests.
- Custody only, no recovery for loss or damage, and no approval chain are provisional defaults (IMP-069, KL-95; BR-AST-001 stays open).

## 2026-12-12: unit 13, reports (S14), on provisional rules

- HR opens Reports for headcount on a day, joiners and leavers with attrition, leave by type, attendance and timesheet hours, filtered by branch, department and period, each with a CSV export.
- Each report shows only what the viewer's own module access also shows. The formulas are provisional defaults (IMP-070, KL-96).

## 2026-12-12: unit 5, dashboard with real data

- Everyone lands on a dashboard with their own data: a greeting with the date and role, the leave balance and this week's timesheet hours, Today with Check in or Check out, the next and upcoming holidays, recent requests, leave by type, current projects and recent notifications.
- Each card works on its own, and accounts without an employee record see only what applies to them. There are no new rules (IMP-071; gaps against the design in KL-97).

## 2026-12-12: unit 18b, people overview (the HR dashboard)

- HR opens People → People overview for:
  - headcount, this month's joiners and leavers, and 12-month attrition;
  - today's attendance rate and department sizes;
  - this month's leave, and what waits in their own inbox;
  - branch statistics.

  One branch filter narrows every figure.
- Built only from the reports; no new rules (IMP-072; gaps against the design in KL-98).

## 2026-12-12: unit 18c, team leave

- Line managers open Team → Team leave. It lists which of their direct reports are away today and who has approved or pending leave in the next 60 days.
- Built from the existing team list of the leave API, with no new rules (IMP-073; gaps in KL-99).

## 2026-12-13: payroll gap 1, variance against last month (IMP-091)

- A run is compared with the approved month before, split by cause; the parts add up exactly. Migration 00034, `GET /payroll/runs/{runId}/variance` (audited), the "Variance vs <month>" view.
- The held-salary release (IMP-090) is now covered end to end against the real API: hold, approve, batch 1 without the held salary, release by the checker, batch 2 with it.
- Next payroll gaps, in order: off-cycle runs; arrears from back-dated revisions; mid-month revision proration; loss of pay from attendance and leave; PAN and s.206AA; the women's PT concession; the remaining reports. IMP-090 re-check done: an all-held first export is refused (409 `all_held`), and the batch edge cases are tested.

## 2026-12-14: payroll gap 2, off-cycle runs (IMP-092)

- Named off-cycle runs for one-time pay outside the monthly run: migration 00035 (kind, label, one monthly run a month, no loss of pay off-cycle), compute branch with marginal TDS, web dialog and run page, payslips named after the run. Real-API journey pays a festival bonus through maker-checker.
- Every gate now runs the whole Go suite, not only the payroll packages: the IMP-090 seed change had broken `TestSeedDemo` unnoticed (fixed here).
- Next payroll gaps, in order: arrears from back-dated revisions; mid-month revision proration; loss of pay from attendance and leave; PAN and s.206AA; the women's PT concession; the remaining reports.

## 2026-12-14: payroll gap 3, arrears from back-dated revisions (IMP-093)

- A revision saved after a month was approved, effective from that month or earlier, is paid as arrears by the next monthly run computed: migration 00036 (payroll_run_arrears with the arrears already paid, a trigger filling the revision's dates, an approval check), `payrun.Arrears`, the run's Arrears pill and the variance's Arrears row.
- Next payroll gaps, in order: mid-month revision proration; loss of pay from attendance and leave; PAN and s.206AA; the women's PT concession; the remaining reports.

## 2026-12-14: payroll gap 4, mid-month salary revisions (IMP-094)

- A month with a revision taking effect in it is paid in parts, one per revision, sharing the paid days by calendar days (`payrun` segments). Each monthly line records the revisions it paid and each part (migration 00037, `payroll_run_line_salaries`, existing lines backfilled), and arrears for an earlier month compare what is in force now with those recorded parts, so a back-dated revision taking effect mid-month is paid for its part.
- Next payroll gaps, in order: loss of pay from attendance and leave; PAN and s.206AA; the women's PT concession; unlocking an approved run; the payslip PDF; a stale-run warning; the remaining reports (PAY-010).

## 2026-12-14: payroll gap 5, loss of pay from unpaid leave (IMP-095)

- Computing a monthly run counts approved leave of unpaid types on its working days in the month (weekly offs and published holidays left out, half days counted half) and adds it to the days entered by hand. The leave days fall in their salary part in a month with a revision.
- Lines and parts keep the days they charged. Approval re-counts under a lock that leave decisions also take, and refuses with `leave_changed` if the count has changed.
- The Loss of pay tab lists unpaid leave beside the entered days.
- Absence from attendance stays manual until absence rules are decided (BR-ATT-001).
- Next payroll gaps, in order: PAN and s.206AA; the women's PT concession; unlocking an approved run; the payslip PDF; a stale-run warning; the remaining reports (PAY-010).

## 2026-12-14: payroll gap 6, PAN and salary TDS without one (IMP-096)

- The employee record holds the PAN, sealed, shown masked, revealed only for a reason that the audit log keeps, and marked operative or inoperative.
- Without an operative PAN, salary TDS is the higher of the tax at the rates in force and 20% of taxable income (nothing below the limit), in monthly and off-cycle runs. The line is flagged, the review lists the people as a warning (approval is not blocked: the law asks for the higher deduction, not withheld pay), and the payslip shows the PAN masked or "Not furnished".
- Next payroll gaps, in order: the women's PT concession; unlocking an approved run; the payslip PDF; a stale-run warning; the remaining reports (PAY-010).

## 2026-12-14: payroll gap 7, professional tax for women (IMP-097)

- The employee record has an optional gender (Female, Male, Other), set and edited with the record's version and audited by field name only.
- A monthly run charges professional tax by the state's women's table when the person is recorded as female and the state has one (Maharashtra: nil up to ₹25,000 a month).
- Next payroll gaps, in order: unlocking an approved run; the payslip PDF; a stale-run warning; the remaining reports (PAY-010).

## 2026-12-14: payroll gap 8, unlocking an approved run (IMP-098)

- A payroll manager asks to unlock an approved run with a reason; an approver who did not ask approves (the run returns to draft, to be computed and approved again) or declines with a note. Paid runs, runs whose bank advice was exported or held salary released, and runs with a later run approved stay locked. Runs computed before an earlier run was unlocked must be computed again.
- Also on 2026-12-14: all 44 real-API journeys run in three batches after a low-memory stop; the data-dictionary generator fixed and the dictionary regenerated; the statutory research check of PAN and professional tax (`STATUTORY_RESEARCH_2026-12-14.md`).
- Next: the statutory follow-ups from that research, then the payslip PDF and the stale-run warning.

## 2026-12-14: statutory follow-ups, PT exemptions, Gujarat and West Bengal (IMP-099)

- Specified in IMPLEMENTATION_DECISIONS (IMP-099) from `STATUTORY_RESEARCH_2026-12-14.md`; business-rule rows for the exemptions, Aadhaar in place of a PAN, and gender "other".
- RED first: `statutory/ptexempt_test.go` (5 tests, failing on the missing GJ and WB rules, exemptions and the Chennai tag), the API test (404 before the route), the UI test ("None recorded" not found). `db/tests/70` was written before the migration but not run against the old schema separately.
- GREEN: engine (`PTPerson`, `PTClass`, `AgeOn`, rule `ExemptAge` and `Exempt`), defaults, migration 00042, API, payroll reader, Statutory IDs row and dialog, settings options, mock and real-API journeys.
- Records: PAYROLL_STATUTORY_SOURCES section 4 and computation notes, KNOWN_LIMITATIONS KL-101, matrix PAY-005 and HR-009.

## 2026-12-14: payslip PDF (IMP-100)

- Specified in IMPLEMENTATION_DECISIONS (IMP-100); business-rule row for a PDF without the PAN password (NFP-06 default).
- RED first: `platform/pdf/pdf_test.go` and `payroll/payslip_pdf_test.go` (written before the writer and layout); `TestPayrollRunLifecycle` failed on 404 for the PDF route; the UI test "downloads the payslip as a PDF" failed against the committed page.
- GREEN: the PDF writer, the payslip layout, the contract path, `GetMyPayslipPdf` sharing `readMyPayslip` with the JSON payslip, the Download PDF button with `saveFile`, and a download step in the real-API payroll journey.
- Records: KNOWN_LIMITATIONS KL-101, matrix PAY-008, changelog.

## 2026-12-14: stale-run warning (IMP-101)

- Specified in IMPLEMENTATION_DECISIONS (IMP-101); business-rule row for refusing approval after inputs change.
- RED first: the UI test (warning not found), `db/tests/71` (column missing, run without 00043), and the API test (the field missing; then, against the first API-side design, a viewer's read refused with `no_settings`, which moved the fingerprints into a definer function).
- GREEN: migration 00043 (`input_marks`, `app.payroll_input_marks`), compute stores the fingerprints, the run detail's `inputsChanged`, refusal `inputs_changed`, the Review banner warning and approval block. Run-detail fixtures in eight web test files and the mock API gained the now-required `inputsChanged: []`.
- Records: KNOWN_LIMITATIONS KL-101, matrix PAY-005, changelog, catalogue fingerprint 285.

## 2026-12-14: payroll reports (IMP-102)

- Specified in IMPLEMENTATION_DECISIONS (IMP-102), with an as-built section recording the changed KPIs and the review.
- RED first:
  - `TestPayrollReports` failed: the routes were missing (500), then everyone was in "No department" until the test gave Asha her position.
  - `payroll-reports.test.tsx` failed: the module was missing.
  - The navigation tests failed: the icon was not unique, and the payroll items had changed.
  - After review, the ended-position check and the stale-selection test each failed before their fixes.
- GREEN:
  - Migration 00044: the audit actions.
  - `reports.go`: four handlers.
  - Named row schemas in the contract.
  - `/payroll/reports`, with `payroll-reports.tsx` and `report-logic.ts`.
  - The "Payroll reports" navigation item (`TrendingUp`).
  - Mock API data and a mock journey at six sizes and themes.
  - A reports step in the real-API payroll journey.
- Gratuity research saved as `STATUTORY_RESEARCH_2026-12-14_GRATUITY.md`, for IMP-103.

## 2026-12-14: gratuity liability (IMP-103)

- Specified in IMPLEMENTATION_DECISIONS (IMP-103) from the research of 2026-12-14. A business-rule row records the provisional basis and the six owner questions. PAYROLL_STATUTORY_SOURCES §6 is updated: the formula moves to P, and the ceiling is added as S.
- RED first:
  - The statutory test failed: no `Formula` or `Accrued`, and no ceiling.
  - `TestGratuityLiability` failed with 404, the endpoint missing.
  - The UI tests failed: no Gratuity liability tab.
- GREEN:
  - The engine's ceiling.
  - Migration 00045, the audit action.
  - `gratuity.go`.
  - The contract's `GratuityReport`. "gratuity" left the contract checker's reserved segments under the provisional-defaults decision.
  - The tab, with mock data and a mock journey step.
  - A real-API journey step.
- Restored the cost-by-department total-row assertion in the real-API journey, which an IMP-102 edit had dropped.

## 2026-12-15: IMP-103 review and commit, gratuity defaults, IMP-104 payroll demo data

- IMP-103: Codex review assessed (three fixed test-first, one rejected with reasons); committed as `6bf0d8b`.
- BR-GRT-001: a second, official-source research pass (`STATUTORY_RESEARCH_2026-12-14_GRATUITY_2.md`) and a provisional default for each of the six questions; what is not yet built is KL-103. Committed as `c9eec9f`.
- IMP-104: `seedDemoPayroll` gives the demo company fictional payroll through the API: settings, components, the Standard structure, thirteen salaries, sealed fictional bank accounts and PANs, October and November paid, December waiting for Lakshmi's approval. `TestSeedDemoPayroll` was written first.
- IMP-105: tax declarations, API and database (migration 00046, database test 72); the engine taxes other income; runs use the latest submitted declaration for the regime and deductions; declarations are a run input category. Screens are IMP-106.
- IMP-106: tax declaration screens: the Declaration tab on `/me/payroll` (regime cards, the six steps, save, submit, window) and `/payroll/declarations` (key figures, tabs, search, regime filter, the 480px sheet, a change with a reason, the window), with the menu entry, mock fixtures, the design check at three sizes in both themes and the real-API journey. Component tests were written first.
- IMP-107: the tax declarations report (`GET /payroll/reports/tax-declarations`, audited, migration 00047; a Tax declarations tab on `/payroll/reports` with a CSV) and fictional demo declarations in `seedDemoPayroll` (submissions before the runs, a window, a draft). Tests were written first.
- IMP-108: loans and advances, API, database and recovery in payroll runs: package `loanplan` (versioned provisional rule and arithmetic); `payrun` recovers loans after TDS, capped at net pay; migration 00048 (`employee_loans`, `payroll_run_loan_recoveries`, `app.employee_loan_recovered`, a `loans` input fingerprint); seven operations under `/me/loans` and `/payroll/loans`. Tests were written first; KL-105 records what is not built.
- IMP-109: loans and advances screens: `/loans` (employee) and `/payroll/loans` (payroll), menu items, demo loans in `seedDemoPayroll`, mock and real-API end-to-end checks. Tests were written first. The gratuity panel and exit-date estimator are IMP-110.
- IMP-110: the employee gratuity panel and exit-date estimator on `/loans`: `GET /me/gratuity` and `GET /me/gratuity/estimate` on the engine of the liability report (IMP-103), the fourth key figure, the right column. API and screen tests were written first; the spec record followed the contract and the RED API test. The nominee row is not built (document uploads).
- IMP-111: reimbursement claims, API and database: migration 00049 (`claim_types`, `reimbursement_claims` with a definer guard on every status change, the approver and the terms kept on the claim), package `claimplan` (suggested types, limits, tax year, checks), package `reimbursements` (11 operations; the manager step in the approvals inbox as `reimbursement.claim`). Tests: claimplan, db/tests/74, TestReimbursements. Codex review: four fixes, one recorded.
- IMP-112: paying verified claims with salary: `payrun` claims (taxed by treatment and regime, outside statutory wages), migration 00050 (`payroll_run_claim_payments` with its check, `payroll_run_lines.reimbursed`, `app.reimbursement_paid_period`, the `claims` fingerprint, claim-type codes up to 17 characters), `addClaims` in regular runs, `paidPeriod` on claims, variance and PT half-year adjusted. Approval refused unless each line's payments, total and items agree (Codex review). Tests: payrun, db/tests/75, TestClaimsPaidWithSalary.
- IMP-113: reimbursement screens (`/reimbursements` with team claims, `/payroll/reimbursements` with To verify, All claims and Policy), demo claims in every state, the API's empty lists fixed to `[]`. Tests: 30 new vitest tests, mock e2e with axe, the real-API journey. KL-107 recorded (dark hover contrast).
- IMP-114: dark-mode hover of primary buttons meets AA contrast through one shared kit class; KL-107 closed.
- IMP-115: announcements API and database (migration 00051, 9 operations, RLS by audience, read receipts, demo posts). Codex: publishing by edit now audited; idempotency gap (KL-70) queued as IMP-123.
- IMP-116: announcement screens, reader, dashboard card and unread badge; shared RadioGroup keyboard helper and first-error focus across modules (Codex findings). Real-API journey waits for the seed grant (after IMP-121).
- IMP-127: 503 service-unavailable page with automatic recovery, offline banner, 401 signed-out page; remaining design states recorded as having no trigger.
- IMP-121: onboarding API and database (migration 00052, joiners as employees, checklist, settings, readiness), the never-joined payroll and report rule, demo joiners. Screens: IMP-122 (in progress).
- IMP-122: onboarding screens and the joiner page. Open: KL-110 (High, item scope), fixed next in IMP-128.
- IMP-117: help desk API and database (migration 00053), the SLA and reopen settings, demo tickets, and browser-test users for help desk and onboarding. Screens: IMP-118.
- IMP-125a: settlement calculation package (pure, 93% covered). Next: IMP-124, exit cases, clearance and the end of sign-in.
- IMP-128: KL-110 closed (counts follow item visibility), sheet focus helper, seed origin fix. Next: IMP-118 commit (help desk screens), then IMP-124 exits.
- IMP-118: help desk screens. Held: three real-API journeys (announcements, onboarding, help desk), to run after IMP-124.
- IMP-124: exits API and database (migration 00055) with cancel, private fields and AUTH-013. Next: IMP-119 integration (uploads, from its worktree commit b3cf8ca), real-API journeys, IMP-125 settlement run, IMP-126 screens.
- IMP-119: uploads and employee documents API (migrations 00056, 00057; download only when attached, Codex High). Real-API journeys for announcements, onboarding and help desk committed; deep-link fix. Next: IMP-125 settlement run, IMP-126 exit screens, IMP-120 upload screens.
- IMP-120: document screens (My profile › Documents, the HR record's Documents tab with Verify and Reject), the shared upload component and the proxy route for local storage. Held: the real-API documents journey (seed grant after IMP-125).
- IMP-126: exit screens (Exits & settlement with the record sheet and HR's start form, My profile › Separation with resign and withdraw, the inbox's Resignations tab, exit settings, the HR record's Separation tab). Full & final tab waits for IMP-125's commit. Held: the real-API exits journey.
- IMP-139: Organisation › Org chart (ORG-007) from the directory: pannable and zoomable reporting structure with team toggles, keyboard control, fit, and links for records viewers.
- IMP-125: full-and-final settlement run, API and database (migration 00058): the double-payment rule, audited exit moves (settling, settled, closed), due dates with overdue flags, statement and letters PDFs, demo settlements. Next: IMP-126 exit and settlement screens.
- IMP-126b: the exit sheet's Full & final tab (settlement lines, net, receivable, due dates with overdue badges, statement and letters PDFs) and Payroll runs › Settlements (ready to settle, start, compute, approve by someone else, statement, bank advice, mark paid). Held: the real-API settlement journey (needs a seeded leaver ready to settle).
- IMP-137: tax proof submission and verification, API and database (migration 00059, TAX-002): proofs for each declared old-regime section with one to five `tax_proof` uploads, payroll's verify (amount, reason when lower), ask for information, reject and undo, never on one's own proof; verified amounts drive TDS once proofs are due; audited; demo proofs in every state. Next: IMP-138 tax proof screens.
- IMP-138: tax proof screens (TAX-002): My payroll › Proofs (the ring, a card per declared section with the amount, up to five uploads, Submit proof and payroll's notes, Other sections) and Payroll › Proof verification (KPIs, To review / Done / All, section filter, the sheet with the files and history, Verify, a lower amount with a reason, Ask for info, Reject, Undo, never one's own); the upload drop zone and file chip are now shared with Documents. Real-API journey written, run by the caller.
- IMP-135: notifications and email delivery, API and database (migration 00060, KL-108 partly resolved): one writer `app.notify` with a 39-type catalogue in five categories, 19 events wired with recipients tests, email per category with company and template switches and mandatory exit emails, the `notification` outbox kind and delivery states, `/me/notifications` category filter and read-all, email preferences, `/notification-settings`, a demo spread. Next: IMP-136 notification screens.
- IMP-136: notification screens (NOTIF-001, NOTIF-003): the bell with the real unread count (polled at most every 60 s while visible, on focus), /notifications with seven filter tabs, Today/Yesterday/Earlier in the company's time zone, mark read on open, mark all read per category and paging; the dashboard's Recent notifications (last 7 days); My profile › Notifications (email per category, mandatory locked); Settings › Notifications (company switches, outgoing email Console (demo) / Not configured) and Settings › Email templates (preview and an allow-listed editor); six texts that promised email or notifications corrected. Real-API journey written, run by the caller.
- IMP-123: idempotency store for create operations (migration 00061, KL-70 resolved, KL-114): `idempotency_keys` with row-level security by company and person; a middleware on the 40 tenant creates that declare `Idempotency-Key` stores 2xx answers sealed with the field cipher and replays them (`Idempotency-Replayed: true`), 422 `idempotency_key_reused`, 409 `idempotency_in_progress`; the shared API client reuses the key of a create with an unknown outcome on its retry; the payroll log checks no longer fail on digits in a log line's time.
- IMP-129: platform administration API (migration 00062, KL-25 resolved, KL-114 corrected, KL-116): the 13 contracted `/platform/*` operations served on their own cookie, CSRF and session zone (sign-in, two-step, sign-out, recovery codes, companies with suspend, reactivate and the first-admin re-issue, the audit log), E10 first authenticator enrolment (code in the body, wrong codes counted, audited and locked, bound to its session) and the new aggregates-only `GET /platform/overview`; U-4, U-5, U-10 and U-11 taken as provisional defaults.
- IMP-130: platform admin zone: `/platform/sign-in` (password, two-step, first authenticator set-up, recovery codes), `/platform` overview of counts only, `/platform/companies` (status filter, table and cards, add-company drawer, company sheet with suspend, reactivate and re-issue) and `/platform/audit`, in its own shell with three navigation items; each zone's API calls carry only its own session cookie; fixes to the IMP-129 page size and cursor.
- IMP-133: client directory and project setup API (migration 00063, KL-87 updated): client industry, city, primary contact (Personal) and billing address, a generated client code, project warn-at (80%) and external key, approved hours on projects and clients from definer functions scoped like the projects, `GET /assignments` across projects (filters, status against the company's today, all, project and team scope within the grant's branches) and `GET /project-hours` by week or month; Codex High (team scope across branches) and Medium (data class) fixed test-first.
- IMP-134: client directory screens (KL-87 updated): `/projects` with Projects (table and cards, timeline, hours against budget, team), Clients (contact, active projects, approved hours with a six-month trend) and Assignments tabs; a project sheet (overview, 12 weeks of hours, team); the three-step project form, the client form, assign and change drawers, and a help desk request for people who may not assign; the old panels retired; Codex High (client scope) and four Medium fixed test-first.
- IMP-131: project manager dashboard API (migration 00064, KL-87 updated): `GET /pm/dashboard?week=` for the projects the caller covers (people with logged and available hours, utilisation, flags, a six-week trend, hours against budget, the month's approved and billable hours, the caller's timesheet queue), and `GET/PUT /project-settings` (weekly hours, leave day, utilisation bands, approval wait; provisional defaults with their source, If-Match, audited). Codex: one High fixed.
- IMP-132: project manager dashboard screen (KL-87 updated): `/pm` ("Team › Project dashboard") with the header and week navigation, KPIs, weekly utilisation, flags, the six-week approval trend with a table alternative, hours against budget with the month's split, and the approval queue linking to Approvals. Codex: one Medium fixed.
- IMP-140: resource planner API (migration 00065, KL-87 updated): `GET /resource-planner?month=` (a month's planned allocation by person, weighted by working days and clipped to employment dates; project scope folds other managers' projects into one unnamed share; KPIs and over-allocation and bench flags) and `GET/PUT /resource-planner/settings` (target, over-allocated and bench thresholds on the shared project settings; provisional defaults with their source, If-Match, audited). Codex: one High and one Medium fixed test-first.
- IMP-141: resource planner screen `/team/resources` (Team › Resource planner): month picker (12 either way), planned utilisation KPIs, allocation by person with bars labelled in words and text totals ("120% · Over-allocated"), and an Adjust drawer (change allocation, end assignment, add to project; 412 and 409 explained) for `projects.assignments.manage`, read-only View for HR. Codex: two Medium fixed test-first.
- IMP-142: profile change requests API (migration 00066, KL-117): contact details on the record and `PATCH /me/profile/contact` (self-edit list, If-Match, audited by field name); `GET /me/profile` with editable, HR-owned and change-request field lists; bank account and PAN change requests (`/me/change-requests`, create with Idempotency-Key, list, cancel) routed to a covering bank details manager who is never the requester and decided in the approvals inbox, which applies them in the same transaction; approver list, detail and audited reveal (`/change-requests`); HR edits contact fields on the record. Codex: one Medium fixed test-first.
- IMP-143: profile change screens (HR-008, KL-117): `/me/profile` "Contact details" edited at once (server's editable list, If-Match) and "Held by HR" with "Ask HR to change" (a help desk ticket naming the field only); `/me/profile/bank` "Change bank account" drawer, PAN "Request a correction", a pending banner with "Cancel request" and a Requests history, all masked; approvals inbox tabs "Bank changes" and "PAN corrections" with a review sheet (masked old and new, the proof, an audited reveal for a reason, Approve, Reject with a reason); HR record contact details and edit; `/hr` "Bank detail changes" card; the API refuses ID numbers in a request's note. Codex: two High and two Medium fixed test-first.
- IMP-144: master data and grades API (migration 00067, KL-118, KL-72 updated): `GET /master-lists` (nine lists in the design's groups, five fixed to the database's value sets with their reason, and the read-only help desk routing from the queue handle permissions), `GET/POST /master-lists/{key}/values` (labels unique per list ignoring case, hidden included; Idempotency-Key), `POST /master-lists/{key}/suggested` (the design's samples as labelled suggestions), `GET/PATCH /master-values/{id}` (rename with label history, hide and show; If-Match; never deleted), `GET/POST/PATCH /grades` (code, band name, level; designations and people per grade; no CTC band while BR-PAY-002 is open) and `Designation.gradeId`; writes need all-branch `organization.structure.manage` in the API and the database. Codex: one Low fixed and two Medium assessed (one not valid, one kept and recorded), with tests added.
- IMP-145: master data and grades screens (ORG-005, ORG-006, KL-118): `/organisation/structure` gains "Designations & grades" (a Grade column and select on designations; a Grades table with designations, people and "CTC band: Not set · waits for BR-PAY-002", add and edit) and "Master data" (lists by group with counts and search; editable lists with add, rename with history, hide and show, suggestions; fixed lists read-only with their reason; help desk routing read-only with "Manage in Roles"), stacking below 720px. Codex: one High fixed test-first.
- IMP-146: shifts and attendance policy API (migration 00068, ATT-004 partly, ATT-003 marks; BR-ATT-001 provisional defaults; KL-119 new, KL-93 and KL-97 updated): `GET/POST /shifts`, `PATCH /shifts/{id}` (spread-over 12 h and the state daily cap, each refusal naming its source; General 09:00-18:00 for every company), `PUT /branches/{id}/default-shift`, `GET/POST /employees/{id}/shift-assignments` (assignment, else branch default; no overlap), `GET/PUT /attendance-settings` (15-minute grace; the state rules read-only with sources), `PUT /attendance-settings/night-safeguards` and `GET/POST /employees/{id}/night-consent` (a woman's night shift needs all eight safeguards and her consent, else 409 `night_safeguards_missing`; revoking ends eligibility); days gain `shift` and `marks` (late after start + grace, flexi core; over-daily-limit for managers and HR) and months `lateDays`; a night shift's punches stay on its start date. Late marks never touch leave or pay (payroll inputs test). Codex: one High fixed test-first, three Medium assessed.
- IMP-147: shifts and attendance policy screens (ATT-004, ATT-003; BR-ATT-001 provisional defaults; KL-119 and KL-97 updated): `/hr/attendance` becomes "Attendance" with Corrections | Shifts & rules: the shifts card with Add and Edit (refusals on their fields), the attendance rules card ("Late mark · After a 15-minute grace · recorded only", half day not applied, geofence not used, work from home not built; Change grace with If-Match), the state limits with sources, the branch shifts (with the structure view) and the night-work safeguards checklist; the employee record's Shift card (today's shift and source, history, Change shift, night-work consent); the calendar's "Late" tag, the day's marks and shift, and the "Late marks" stat; My profile's Work location and Shift; the branch drawer's state limits and Default shift (shift first, then details with its version). Real-API journey: HR adds and assigns a shift, the employee checks in late, the calendar shows Late. Codex: two Medium, both fixed test-first.
- IMP-148: Google sign-in API (AUTH-002, AUTH-003; migration 00069; KL-120 new, KL-67 closed, KL-28 narrowed): an OIDC adapter on the standard library (discovery, S256 PKCE, RS256 with key rotation, issuer, audience and `azp`, expiry, nonce, verified email; never `hd`) and a local test provider (`googlefake`) that runs the provider contract suite; `GET /auth/oidc/google/authorize` and `/callback` (state cookie, single-use sealed flow, generic redirect on every refusal; only an existing linked user signs in, with the password's two-step rule; invitation acceptance needs the invitation's email), `GET /auth/sign-in-methods`, `GET`/`DELETE /me/google-identity` and `POST /me/google-identity/link` (re-authentication; never the last method; unlink ends other sessions; mandatory security emails), `inspectInvitation` sets the sealed invitation cookie, and the company switch `googleSignInAllowed` (all-branch settings managers). Off unless the operator sets the three `ACUBE_OIDC_GOOGLE_*` values. Codex (with an OIDC threat checklist): one Low fixed with a test.
- IMP-149: Google sign-in screens (AUTH-002, AUTH-003, AUTH-010; KL-67 closed): "Continue with Google" on the sign-in page when the server offers it, with one generic error and the two-step step after a Google sign-in; "Accept with Google" on the invitation page (the Google email must be the invitation's); the Google account card on My profile › Security (linked email and date, link and unlink after re-authentication, never the last method, the return notices). Mock e2e at every size and theme with axe, and a real-API journey against the local test provider (accept with Google, sign in with Google, link from Profile, an unlinked account refused, unlink).
- IMP-150: Integrations page API (ADM-001; migration 00070): `GET /integrations`, a fixed catalogue in its true state (Google sign-in by the operator's client and the company switch, with the linked-user count; email delivery as the demo console or not set up, with the last 7 days by state; the generic bank advice, linked to payroll runs for those who may open them; Microsoft 365, Teams, Slack, eSSL, HDFC, TRACES and Jira not available, each with its reason and source), and `POST /notification-settings/templates/{type}/test` (the saved template with sample values to the caller alone through the encrypted outbox, audited with the type only, 5 an hour per user). Nothing reads "connected".
- IMP-151: Integrations page screens (ADM-001): Admin › Integrations with the card grid in the true states, the company's "Allow Google sign-in" switch, the Email templates tab moved here from Settings (old address redirects) with "Send test" to the caller's own email.
- IMP-152: Policy settings framework (ADM-006; owner directives of 2026-12-16): every settings store is an area with versions (source, who, from when), an org admin's lock with a reason (409 `setting_locked` on every settings write), changes dated after the last approved payroll month, attendance late marks read by day; Admin › Policy settings with history and lock/unlock.
- IMP-153: BR-INT-001 follow-up (ADM-001, ADM-002; owner decision 2026-12-16, item 20): eSSL, the HDFC file, Teams and Slack show as not in the first release with the decision as source; TRACES unchanged; email stays truthful until SMTP is built.
- IMP-154: Leave policy, API and database (LVE-002 to LVE-004, HR-012, ATT-007; owner decisions 2026-12-16 items 4, 5, 21, 30, F1 to F3): the leave policy area (leave law, caps, encashment rate, sick leave on discharge, special leave quantities, WFH cap) with sources and below-minimum warnings; leave types with monthly or yearly accrual, carry-forward or lapse and encash-on-exit; refused days; the year's close (preview and confirm) under either law; special leave per request with the 80-day check; work from home through the approvals inbox, counted as present; the settlement's encashment rate and sick leave on discharge.
- IMP-155: Leave policy screens: Leave policy › Policy tab (values, sources, below-minimum warnings, lock notice, the year's close), leave type accrual and carry-forward fields, Request WFH with this month's days against the cap, carried-forward days on balances, maternity facts when applying, work from home in the approvals inbox and in attendance.
- IMP-156: Attendance half day and "Absent?" flags, API and database (ATT-004; owner decision 2026-12-16 items 2, 3; BR-ATT-001): the half-day threshold (4 h 30 m) and the "Absent?" switch as versioned, lockable attendance settings; flags for past working days of the shift that are not holidays, weekly offs, leave or WFH; HR's queue and decision with a reason; only a confirmation is loss of pay, read by payroll as unpaid leave; an approved payroll month freezes its flags.
- IMP-157: Flags screens: Attendance › Flags for HR (filters, decide with a reason, frozen flags), the editable Half day and Absent? rows on Shifts & rules with their source and lock, and the day's flag in the attendance month.
- IMP-158: Approval reminders, escalation and delegation, API and database (APR-003 to APR-005; owner decision 2026-12-16 item 14; BR-APR-001): the reminder (2) and escalation (5) working days and delegation on or off as a versioned, lockable `approvals` area; an hourly worker job that reminds the approver and escalates to an all-branch HR holder once per step, in-app only; delegations for a date range to another decider (never bank or PAN changes); the inbox's delegated and escalated steps and Overdue mark.
- IMP-159: Approvals screens: Admin › Approvals (the two day counts and delegation, source, lock), the inbox's Overdue, "Escalated to you" and "For <approver>" marks, and the approver's delegations on the approvals page (create, list given and received, cancel before the start).
- IMP-160: Timesheet deadline and rules, API and database (TIME-006, TIME-007; owner decision 2026-12-16 item 15; BR-TIM-001): the deadline (Monday 12:00 for the week before), the two reminders (Friday 16:00, Monday 10:00), the daily note threshold (9 h), reopening and Done % as a versioned, lockable `timesheets` area whose changes apply to weeks starting after the current one; a week records the rules version it was submitted under and is flagged late, never refused; submission refuses a day over the threshold without a note; the approver reopens an approved week with a reason (audited, the employee notified); a worker job reminds people on a project whose week is not submitted, once each, in-app only.
- IMP-161: Timesheet rules screens: Timesheet settings (values, source, Provisional mark, lock), the employee's deadline, late and overdue marks, the entry note and the note check before submitting, Done % only when the company uses it, the reopened week's reason; Team timesheets for approvers and HR's weeks with the marks, a week dialog and reopening with a reason.
- IMP-162: Pay cycle and salary structure template, API and database (PAY-003, PAY-007; owner decisions 2026-12-16 items 7, 8, F3; BR-PAY-002, BR-PAY-003): payroll settings gain the pay date rule (last working day by the company's working week and company-wide published holidays, or a fixed day), the inputs cutoff (25th), rounding (nearest rupee), the template (Basic 50% of gross, HRA 40% of Basic or 50% for a metro, Special the balance, employer PF and gratuity 4.81% in CTC), the metro switch (on, verify) and the maternity medical bonus (Rs 3,500), all in the lockable, versioned `payroll` area; a run opened without a pay date takes the rule's; a regular run lists the inputs recorded after its month's cutoff (not moved); `POST /payroll/salary-structures/from-template` builds a structure with a gross breakdown.
- IMP-163: Pay cycle screens: Payroll › Settings (pay date rule, cutoff, rounding, the template section with the Provisional mark, source and lock), From the template on Payroll › Salary with the split and CTC, the optional pay date when opening a monthly run, and the run's Inputs after the cutoff.
- IMP-164: Loans and advances settings, API and database (LOAN-001, LOAN-002; owner decision 2026-12-16 item 12; BR-LOAN-001): advances on (up to 100% of the latest paid net pay, interest-free, 2 to 6 months) and personal loans off with the IMP-108 values kept, as a versioned, audited, lockable `loans` area; `GET/PUT /loan-settings`; products say whether they are offered; a request for one that is off is 409 `product_off`; a request records its settings version and the database checks it against that version (product, tenure, advance share of paid net pay, loan limit, rate); existing loans keep their terms.
- IMP-165: Loans and advances screens: Payroll › Settings › Loans and advances (values, source, Provisional mark, lock), and My loans showing only the products the company offers.
- IMP-189: CTC that holds the employer's costs, API and database (PAY-003; owner decision 2026-12-16 item 7; BR-PAY-002; the Codex High finding on IMP-162): a structure's CTC basis (gross, or with the employer's costs; fixed once it exists; template structures take the setting); on the second, a salary's CTC reserves the employer's PF (dated ceiling), ESI where covered (new switch `ctcIncludesEmployerEsi`, on) and gratuity, and the gross is the largest whole-rupee amount left; the salary stores the gross and the costs, so runs and payslips pay the derived gross; existing structures and salaries stay on the gross basis.
- IMP-190: CTC basis screens: the structure's basis in words, the choice on a new structure, the preview with the monthly gross and the employer's costs, the history's monthly gross, the template result's employer ESI, and the ESI-in-CTC switch on Payroll › Settings.
- IMP-166: Reimbursement settings and bill uploads, API and database (CLM-001; owner decision 2026-12-16 item 13; BR-CLM-001): the owner's six business types as the suggested set; a versioned, audited, lockable `claims` area (with the claim types) holding the bill threshold (Rs 500), manager first (on) and benefit types (off); `GET/PUT /claim-settings`; bill uploads (files purpose `claim_bill`, scanned, the claimant's own, up to five) required above the threshold; benefit types refused while off; every claim to the manager, then payroll; a claim records its settings version and the database checks it against that version; bills on every claim for its readers.
- IMP-167: Reimbursement settings screens: Payroll › Settings › Reimbursements (threshold, manager first, benefit types, source, Provisional mark, lock), the bill upload in the claim form, and the bills on a claim's record.
- IMP-168: Accessories stock, API and database (AST-007, AST-005; owner decision 2026-12-16 item 16; BR-AST-001): accessories as countable stock (items in company categories, issues to employees, returns that put usable ones back), stock never below zero under concurrent issues, loss or damage recorded with a required note and never a deduction (devices too), the employee's own list, and a versioned, audited, lockable `assets` settings area (categories, low-stock mark).
- IMP-169: Accessories screens: Assets › Accessories (stock with its low mark, add and correct), one accessory (issue, record a return, who holds it), Assets › Accessories › Settings (categories, low-stock mark, source, Provisional mark, lock), and the accessories an employee holds on My assets.
- IMP-170: Aadhaar last 4 digits, API and database (F6, F7; BR-DATA-002): `employee_aadhaar` (4 digits only, consent with the notice version, RLS; managers never), the notice as policy area `aadhaar` (versioned, lockable), the Aadhaar card as an HR-only restricted document after consent, the purge at exit + 1 year (unscheduled, KL-147); `/employees/{id}/aadhaar`, `/me/aadhaar`, `/aadhaar-settings`.
- IMP-171: Aadhaar screens: the masked digits with the consent on the HR profile Overview and My profile › Bank & IDs, the notice and consent dialog, HR › Employees › Aadhaar notice, and the Aadhaar card offered to HR only in Documents.
- IMP-172: SMTP email sender (owner decision 2026-12-16 item 20; KL-28, KL-108): a standard-library SMTP adapter (TLS required, header-injection safe, payslip email without amounts), the company's Email sending settings (off by default; area `email`, versioned, audited, lockable), the SMTP test email, the Integrations card's SMTP states; `/email-sending`, `/email-sending/test` (migration 00082).
- IMP-173: the mailer loop in the API process when the operator sets up SMTP, rate limited, retries with backoff (1, 5, 30, 120 minutes) and dead-lettering with reason codes, idempotent per outbox row; the Email sending tab in Admin › Integrations.
- IMP-174: Company legal details, API and database (owner decision 2026-12-16 item 28; BR-ORG-002): `organization_legal_details` (registered name and address, PAN, TAN, GSTIN, EPF establishment code, ESI employer code, PT, LWF and Shops Act registrations, the authorised signatory and designation; formats checked only), area `legal_details` (versioned, audited, lockable); `GET/PUT /organization/legal-details`; payslips (screen and PDF) print the details as of the run's approval and exit letters the details in force, "Not set" for each one not entered (migration 00083).
- IMP-175: Admin › Settings › Organisation: the legal details form in four groups with format hints, version and source, lock state, read-only for viewers; Employer details on the employee's payslip.
- IMP-176: Policies, API and database (owner decision 2026-12-16 item 27; PORT-004): policy documents published in versions as scanned PDFs (purpose `policy_document`), each employee's acknowledgement of each new version, who has not acknowledged and reminders once a day (in-app only), `policies.manage`, area `policies` (the acknowledgement default; versioned, audited, lockable) (migration 00084).
- IMP-177: My records › Policies (read, open the PDF, acknowledge each new version) and Organisation › Policies (add and edit documents, publish a version, who has not acknowledged, remind, the settings card).
- IMP-178: Statutory outputs, API and database (owner decision 2026-12-16 item 25, F5; PAY-009; BR-PAY-001, BR-TAX-002): the EPF ECR (NCP half days rounded up by default, a setting), the ESI and PT monthly registers and the Form 130 Part B/C draft, each from an approved or paid run only, all-branch `payroll.runs.manage`, audited, marked "Verify before filing" with provisional formats and their sources; `statutory_output_settings` (area `statutory_outputs`; the version recorded on the run at approval) and `employee_statutory_numbers` (UAN, ESI number) (migration 00085).
- IMP-179: Payroll › Statutory filings (the note, approved runs with the three files, the last file's format and warnings, the Form 130 draft), Payroll › Settings › Statutory outputs (NCP rounding, formats, lock), and the UAN and ESI number on Employee › Bank & IDs. The filing tracker is not built (KL-157).
- IMP-180: Saved reports, API and database (owner decision 2026-12-16 item 23; RPT-002): a report saved with its period and filters, shared with roles, run again under each viewer's own access (no figures saved), owner-only changes, an audited CSV export, and weekly, monthly or quarterly schedules to people who can open it that wait until the company sends email and then tell them with a link only (migration 00086; worker job every 15 minutes).
- IMP-181: Reports › Save this report, Reports › Saved reports (list, open and run, export CSV, edit, schedule, delete) and the "schedules wait for email" note. The design's Format choice and free-text recipients are not built (IMP-074 conflicts; KL-159, KL-160).
- IMP-191: Statutory corrections, API, database and engine (research 2026-12-17; PAY-009; BR-PAY-001, BR-TAX-001, BR-TAX-002): no EPS past the age limit (58) or for a member recorded outside EPS, with the run's EPS and EDLI wages stored on the line; professional tax deducted under the old regime in TDS (monthly, off-cycle, settlement) and the Form 130 draft; ECR NCP days for days before joining and after leaving, no final line end; a six-column ESI upload, the nine-column file renamed a register, whole ESI days; Form 130 from tax year 2026-27; the PT statement's due date by period; section 123; the EPS membership on the statutory numbers; four new settings in area `statutory_outputs` (migration 00087).
- IMP-192: Payroll › Statutory filings (ESI upload and ESI contribution register buttons, Form 130 tax years from 2026-27), Payroll › Settings › Statutory outputs (EPS age limit and cutoff, PT statement period and threshold), Employee › Bank & IDs (the pension scheme line and the EPS choice with the date of first joining EPF); records, KL-153 to KL-157 updated, KL-162 to KL-164 added.
- IMP-182: Simple appraisals, API and database (PERF-001; owner 2026-12-16 item 23): yearly cycles opened by HR with all branches, everyone in post appraised by their reporting manager, a self-review, a rating on the cycle's scale with comments, HR's sign-off, the rating shown to the employee only after it; confidential in the database (RLS and a rating read check); area `appraisals` (versioned, audited, lockable); permission `appraisals.manage`; in-app notices (migration 00088).
- IMP-183: Support & growth › Appraisals (my appraisal, team reviews and the rating dialog), People › Appraisals (cycles, opening, one cycle's progress, sign-off and appraiser, dates and close) and its settings page; records, KL-165 to KL-169 added.
- IMP-193: Review fixes to IMP-191/192: the PF ceiling per member per wage month across the month's approved runs (monthly, off-cycle, settlement; each charges only the headroom left), the settlement's employer share kept within 12% after an EPS membership change, the off-cycle TDS projection with the employee's gender, the month's PT while the monthly run is unpaid and the half-year's gross; tests for the EPS cutoff day, the ceiling, the age limit and pre-00087 lines; KL-164 updated, KL-170 added.
- IMP-185: Data retention and erasure, API, database and jobs (BR-DATA-001, F7; SEC-007, AUD-002): retention settings per category (area `retention`; off by default; versioned, audited, lockable; legal basis and source per category), the hourly retention job (with the Aadhaar purge at exit + 1 year) and the storage sweeper for the local adapter; maker-checker erasure of a former employee's non-statutory personal data (`employees.erasure.manage`), audited with counts only; statutory records never erased (migration 00089). KL-147 closed as far as built; KL-171 to KL-176 added.
- IMP-186: Admin › Settings › Data retention (periods per category, the kept and fixed rules, objects waiting for the sweeper) and People › Data erasure (former employees, preview of erased and kept data, requests with approve, reject and cancel); records.
- IMP-187: EPF wage ceiling ₹25,000 from 17 Sep 2026 (S.O. 5109(E); BR-PAY-001, PAY-009; provisional, CA to confirm), API, database and engine: the month in which a ceiling version starts split by calendar days (EPS and EDLI follow; EPS 8.33% rounded to the rupee), the Central Government's 1.16% EPS base kept at ₹15,000 for reconciliation only, the `eps_enrol` flag (G.S.R. 847(E)), ECR on the split wages, the ceiling and its date a versioned company setting (area `statutory_outputs`) that never changes an approved month (migration 00090). KL-177 to KL-179 added.
- IMP-188: the run line's PF wages (parts, EPF wages, the government base), Payroll › Settings › Statutory outputs › PF wage ceiling, the ECR's government base, the new flag words; records.
- IMP-184: the real-API suite in one invocation (KL-115, KL-113).
  - The older journeys and the security journey have seeded accounts of their own, which keeps every identifier under the sign-in limit and keeps the session count to the journey's own.
  - The payroll order is enforced with Playwright project dependencies.
  - The test API outlives a whole run, and long journeys have explicit budgets.
  - Three full runs gave 110, 111 and 111 of 112 passing. Each failure was a desktop timing budget; each was fixed and passed afterwards. One fully green run is still to be seen (KL-115 partly resolved; KL-113 resolved).
- IMP-194: demo data refresh for manual acceptance testing (completion plan item 19). Every module built since IMP-137 now has fictional demo data, made through the API where the API exists:
  - leave policy: a work-from-home cap of 4 a month, an approved and a pending request; 2025 left open for the year close;
  - attendance: a general shift for three people, with a half-day and an "Absent?" flag;
  - approvals: Priya's delegation to Asha;
  - timesheet rules: a note above 10 hours, from next week;
  - pay cycle: a structure made from the template (costed with employer costs);
  - payroll: a September 2026 run, the EPF ceiling's split month, paid before October; fictional UANs and an ESI number;
  - accessories: stock, issues and a damaged return;
  - Aadhaar: last four digits with consent;
  - policies: three, with acknowledgements and a second edition;
  - saved reports: three, one scheduled (it waits, as email sending is off);
  - appraisals: the 2026 cycle at self-review, HR review and signed off;
  - erasure: a pending request for a retired employee.
  - Email sending and retention stay off; legal details, loans and claims settings were already seeded or are defaults.
  - New `docs/demo/DEMO_GUIDE.md`: sign-ins, journeys per module, expectations.
- IMP-195: clean-install check (completion plan item 19, now done): a fresh clone followed the README with a frozen install, template, `pnpm demo`, sign-in, every static screen, API reads and a clean stop that dropped the database. All passed; evidence in IMPLEMENTATION_TEST_EVIDENCE. The empty root file `78_helpdesk.sql` was removed.
- Acceptance triage of the known limitations (2026-12-18): no blockers; 18 to fix before acceptance; 11 stale rows updated (KNOWN_LIMITATIONS, "Acceptance triage").
- IMP-196: My profile › Security moves focus to the error after a limit or a server error, on sessions, trusted browsers, password and two-step (`ProblemNotice`; `Notice` takes an optional focus ref). KL-66 resolved.
- IMP-197: Change position's "Reports to" is searched on the server ("Find a manager", 2+ characters, debounced 300 ms, 20 matches; today's manager and the last choice stay offered), so a manager past the first 100 can be chosen. KL-81 partly resolved (six other person pickers still list the first 100).
- IMP-198: role-grant security requests, API and database (KL-75): `app.list_role_grant_requests` (migration 00091) with the viewer facts; `GET /role-grant-requests`, `POST /role-grant-requests/{id}/approve|reject|cancel` over the existing decision functions (no new rule, code or event).
- IMP-199: Admin › Users & roles › Security requests (04-04): pending or all, the request sheet in the design's states (may approve, requested it, person concerned, can't approve, invalidated with its cause, already decided), reject with a counted reason. KL-75 partly resolved (account-action requests, role-change requests and "Signed in now" remain).
- IMP-200 (2026-12-18): security requests in the browser seed (two administrators with authenticators and a target per company), a real-API journey (request, the requester may only cancel, a second administrator approves in their own browser), and the demo (Kavitha Rao and the owner's pending HR request for Meena). Done.
- IMP-201 (2026-12-18, KL-84): the employee record's sign-in account status (additive contract field `signInStatus`); the profile shows it and offers an invitation only before acceptance. Done.
- IMP-202 (2026-12-18, KL-60): the two-step screen says the sign-in expired when a code is refused after the challenge's expiry. Done. README rewritten with the run steps and sign-in accounts, plus README.pdf.
- IMP-203 (2026-12-18, KL-65): sign out all my other sessions (contract `DELETE /me/sessions`, API, Security page). Done.
- IMP-204 (2026-12-18, KL-63): trusted browsers keep and show the browser they were trusted from (migration 00092, contract, API, Security page). Done.
- IMP-205 (2026-12-18, KL-77): the grant dialog offers only branches inside the administrator's own assignment scope. Done.
- IMP-206 (2026-12-18, KL-76): one account by id (`GET /users/{userId}`) and a bookmarkable person in Users & roles (`?tab=people&user=<id>`). Done.
- IMP-207 (2026-12-18, KL-81 part 2): a shared person picker (server-side search) for Change position, asset hand-over, the project form and project assignments. The projects directory forms and the joiner form remain. Done.
- IMP-208 (2026-12-18, KL-124 partly): work from home notifies the approver and the employee (migration 00093: wfh.approved, wfh.rejected). Done.
- IMP-209 (2026-12-18, KL-128 partly): the employee is notified of attendance flag decisions (migration 00094). Done.
- IMP-210 (2026-12-18, KL-136): timesheet reminders skip a week with no working day left (migration 00095). Done.
- IMP-211 (2026-12-19, KL-150 partly): the settlement statement PDF prints the employer's legal details its run's approval recorded. Done.
- IMP-212 (2026-12-19, KL-167): the appraiser picker searches the directory, and HR is warned when the appraiser cannot sign in. Done.
- IMP-213 (2026-12-19, KL-129 partly): delegated and escalated steps show on team reimbursements and the PM dashboard. Done.
- IMP-214 (2026-12-19, KL-124): work-from-home list for managers and HR (API, Team leave group, HR list on the leave policy page). Done.
- IMP-215 (2026-12-19, KL-81): directory search in the projects directory forms, the joiner form, onboarding buddy, starting an exit and issuing accessories. Done.
- IMP-216 (2026-12-19, KL-75): Users & roles > Signed in now: `GET /live-sessions` (users.view scope, through definer app.list_live_sessions, 00096; sessions stay own-rows for the app role), the tab with sign-out per person. Done.
- IMP-217 (2026-12-19, KL-75, KL-21): account-action requests: definer `app.list_account_action_requests` (00097, U-18 kept), `GET /account-action-requests` with approve (targetState), reject and cancel; Security requests lists them beside role grants; the real-API journey re-enables a protected account through a second administrator. Done.
- IMP-218 (2026-12-19, KL-75, RBAC-003): role editing (`PUT /roles/{roleId}/permissions`), role-change requests (definer `app.list_role_change_requests`, 00098) decided in Security requests; real-API journey. Done.
- IMP-219 (2026-12-19, KL-78): `Role.holders`, the number of accounts holding a role, not counting disabled ones; shown in the Roles list as the design's people count. Done.
- IMP-220 (2026-12-19, KL-83, HR-009): bank accounts made primary, verified and closed by HR (00099 with a guard trigger; nobody changes their own record's accounts, adding included). Done.
- IMP-221 (2026-12-19, KL-99): "Who's away this week" strip on Team leave (Leave.dc.html), approved leave and work from home per weekday. Done.
- IMP-222 (2026-12-19, PORT-003): My holidays "Add to calendar" downloads the year's published holidays as an RFC 5545 .ics file, built in the browser. Done.
- IMP-223 (2026-12-19, KL-71, HR-015): HR corrects or removes a holiday in a draft calendar (`PUT`/`DELETE /holiday-calendars/{calendarId}/holidays/{holidayId}`, audit names in 00100); Edit and Remove on each draft row. Done.
- IMP-224 (2026-12-19, KL-75): "Sign everyone out" for incident response (`POST /live-sessions/sign-out-all`, `app.admin_revoke_all_sessions`, 00101): all-branch users.manage only, per-person rules, the caller last. Done.
- Final-phase work (2026-12-19): owner acceptance guide (`docs/testing/OWNER_ACCEPTANCE_GUIDE.md`, replaces the 2026-12-12 checklist); stale matrix rows corrected; staticcheck findings fixed; dependency audit recorded.
