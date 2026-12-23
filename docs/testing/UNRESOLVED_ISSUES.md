# Unresolved issues register

Generated on 2026-12-23 from `.project/implementation/KNOWN_LIMITATIONS.md`, which is the source of truth: each row there has its consequence and remedy. Categories and severities are those of the triage of 2026-12-18, kept for rows that are still open; rows closed since then are left out.

**51 open or partly resolved rows: 0 critical, 0 high, 16 medium, 35 low.** None blocks owner-led acceptance testing.

Severity:

- **Critical:** data loss, a security breach, or wrong pay with no way to correct it.
- **High:** a core flow broken, or wrong figures without a warning.
- **Medium:** a real gap with a workaround or a provisional default.
- **Low:** polish, an edge case, or a documented residual.

All statutory and HR values are provisional defaults until the owner approves them (`.project/BUSINESS_RULE_DECISIONS.md`). Open owner decisions are in `.project/decisions/OWNER_DECISION_QUEUE.md` (D-40 is open).

| Category | Rows |
| --- | --- |
| Waiting for an owner decision | 16 |
| Not built yet (scope) | 18 |
| For the operator before production | 12 |
| Test infrastructure | 5 |
| Accepted residual risks | 0 |

## Waiting for an owner decision (16)

| ID | Severity | Limitation | Status |
| --- | --- | --- | --- |
| KL-11 | medium | The default role set (`app.default_roles`, `app.default_role_permissions`) is Claude's code-level reading of the approved role matrix (IMP-017); the matrix itself gives no code-level mapping | Open (default applied) |
| KL-71 | low | Holiday calendar: no holiday types (national, festival, regional, optional), tentative dates, per-holiday branch choice or copy from last year; the contract has calendars per branch and plain holidays only (03-08 shows more) | Partly resolved: IMP-223 lets HR correct or remove a draft's holiday; since Z-35a (D-25, IMP-318), holiday types, tentative dates confirmed or moved with a leave recount, copying a calendar to the next year (festivals marked tentative) and … |
| KL-91 | medium | Leave runs on provisional defaults (IMP-066): no accrual, carry-forward, encashment, notice period, certificates or attachments, compensatory off, statutory leave (BR-LVE-002) or work from home; no team calendar or "who's away" (LVE-006); … | Partly resolved (triage 2026-12-19): accrual, carry-forward, lapse and encashment (00072, IMP-154), work from home, and who's away this week (IMP-221) are built. Still missing: compensatory off, certificates or attachments, a notice … |
| KL-93 | medium | Attendance runs on provisional defaults (IMP-067): web check-in only, with no location, geofence, devices or work from home (ATT-002, ATT-006, ATT-007); no early marks, half-day threshold or absence rules (ATT-004; shifts, grace and late … | Partly resolved (triage 2026-12-19): shifts, grace and late marks (IMP-146) and work-from-home requests are built. Location, geofence, devices, half-day and absence rules still await BR-ATT-001, and nothing is computed for payroll from … |
| KL-94 | medium | Timesheets run on provisional defaults (IMP-068): Monday weeks; a 12-hour daily limit (the design's sample value, against the handbook's 8 hours with supervisor approval, X-09); the approver is the leave approver, not the project manager … | Partly resolved: reopening an approved week, submission deadlines with the late flag, and reminders are built (IMP-160); bulk approval since Z-31 (D-21); withdrawing a submitted week, the project manager's view and query of their projects' … |
| KL-96 | medium | Reports run on provisional defaults (IMP-070): the attrition formula, leave counted by start date, people grouped by their position on the last day. Only five reports, for HR-style viewers who also hold each module's read code. Payroll … | Partly closed 2026-12-23 (Z-40a, IMP-331): the definitions are the owner's (D-24 (1) to (4)): attrition by month and over 12 months, voluntary and involuntary leavers, leave split at the period's ends. Z-40b1 (IMP-332) added utilisation, … |
| KL-101 | medium | Partly closed (sweep 2026-12-23): loan recovery (IMP-108, payroll/loans.go), reimbursements paid with salary (IMP-112, payrun/claims.go) and declarations in TDS (IMP-105, IMP-106, IMP-242, declarations_run.go) are built. Still open: … | Partly closed (sweep 2026-12-23): loan recovery (IMP-108, payroll/loans.go), reimbursements paid with salary (IMP-112, payrun/claims.go) and declarations in TDS (IMP-105, IMP-106, IMP-242, declarations_run.go) are built. Still open: … |
| KL-106 | medium | Reimbursement claims (IMP-111, BR-CLM-001 and BR-APR-001 open) run on provisional defaults taken from the design's illustrative figures and desk research. **Bill uploads** are built since IMP-166 (above the company's threshold, Rs 500 by … | Open |
| KL-111 | medium | The full-and-final settlement (IMP-125, BR-EXT-001 open) runs on provisional defaults and does not claim compliance. **Not computed:** recovery for lost or damaged assets (BR-AST-001). (Z-27c, IMP-276: retrenchment compensation, … | Open |
| KL-119 | medium | Shifts and attendance policy (IMP-146, ATT-004) run on the BR-ATT-001 provisional defaults (decisions L196). **Not built:** the half-day threshold, early leave, absent and missed-punch status, regularisation limits and the payroll … | Partly closed (sweep 2026-12-23): half-day and Absent? flag (IMP-156, IMP-157), early leave and missed check-out (IMP-303), weekly limit and overtime counted, consented and paid (IMP-309 to IMP-311), rotating rosters (IMP-312), geofence … |
| KL-144 | low | Reimbursement settings and bill uploads (IMP-166, IMP-167). A company-wide bill threshold, and since Z-26c (IMP-262) a threshold per claim type (none by grade or branch); a bill is not read (no OCR, no check that its amount or date matches … | Open |
| KL-146 | low | Aadhaar last 4 digits (IMP-170, IMP-171). The purpose notice is one company-wide English text; there is no per-branch notice and no translation. Nothing checks the 4 digits against a real Aadhaar number (there is no UIDAI verification or … | Open |
| KL-159 | low | Z-40e1 (IMP-338): the notice and email name the saved report and its period and link to it (D-30 (1)); a schedule of an aggregate report may choose CSV, Excel or PDF while the org admin's switch (notification settings, off by default) is … | Open (Z-40e2, waits for D-40) |
| KL-173 | medium | Data retention and erasure (IMP-185, IMP-186; BR-DATA-001, F7) run on the agent's provisional reading; nothing is a compliance claim. **The legal adviser must confirm:** the seven categories a company may turn on and the date each counts … | Owner-approved as built (D-19); since Z-42 (IMP-265) the terms are editable on screen and confirmed and locked by the legal adviser (privacy.retention.confirm), and the dashboard reminds while no period is set. Until confirmed: … |
| KL-175 | medium | Retention cut-offs (IMP-185). Attendance and leave are never purged in an open payroll month: the cut-off is held at the end of the month before the first month after the company's first regular run with no approved or disbursed regular … | Open |
| KL-180 | low | Performance (IMP-225): the leave report takes about 0.75 s at p95 over 3,000 leave requests, and the headcount report about 0.27 s. Reports are outside NFR-04b's 300 ms target, but would grow with a larger company. Lists over employee … | Partly closed 2026-12-23 (Z-40a, IMP-331): headcount, joiners and leavers and leave are within 300 ms at p95 at 2,000 employees and five years of leave (47 to 173 ms); the attendance, timesheet and new reports are measured in Z-40b |

## Not built yet (scope) (18)

| ID | Severity | Limitation | Status |
| --- | --- | --- | --- |
| KL-87 | low | Projects: no planned hours or per-project timesheet approver (approval stays on the reporting line, X-18). Since IMP-133 (2026-12-16): approved and submitted hours against the budget with a per-project warning, client industry, city, … | Open |
| KL-97 | low | The dashboard (IMP-071, IMP-076) shows only cards built from existing endpoints. The week chart of hours by day and by project is built (IMP-076). Not shown: the shift ring, day timeline and location (shifts and their screens exist since … | Partly resolved (IMP-348). Still open: the location, payroll items, the HR and project manager dashboards, and the leave-balance wording |
| KL-98 | low | The people overview (IMP-072) shows only what the reports serve. Not shown: open positions, work from home, on duty, late arrivals and geofence flags (no data); the HR inbox kinds of the design beyond leave, attendance corrections and … | Open. **Partly resolved (2026-12-23, IMP-350):** working from home today is shown. Still open: late arrivals and outside-office marks (need a bulk computation), on duty, open positions, activity, comparisons and attrition by branch |
| KL-100 | medium | The signed-out screens follow the 2026-12-12 export with gaps (IMP-074). Not built: the holiday cards and dialog (company data before sign-in is refused by X-25, so they need an owner decision on a public, company-neutral calendar or on … | Partly closed 2026-12-23 (Z-51f, IMP-363): after the invitation, new joiners go through the five steps (about you, bank and IDs, documents) under their own session. The holiday cards stay out by decision (X-25 kept, 2026-12-12). Still … |
| KL-108 | low | Notifications and email delivery are built (IMP-135, migration 00060): 39 catalogue types in five categories from 19 events, in-app always on, email per category with company and template switches, mandatory exit emails, the encrypted … | Z-45 (IMP-266): held-pay release and handler reopen notices built; every type emailable. Scheduled announcements notified since Z-45b (IMP-267). Remaining: bounce states (Z-55, SES), joiner welcome without a sign-in and the company-wide … |
| KL-109 | low | Help desk: attachments, notifications, on-call paging, satisfaction rating, inbound email replies and internal notes are not built (IMP-117 spec point 6). | Partly resolved: ticket notifications are built (triage 2026-12-19); internal notes and the satisfaction rating (Z-44a, IMP-357) and attachments (Z-44b, IMP-358) are built. Still missing: on-call paging and inbound email replies, which … |
| KL-117 | medium | Profile changes (IMP-142, HR-008; BR-APR-001 open) run on provisional defaults: field ownership, a one-step approver (the first holder of the bank permissions covering the employee, never the requester), and no proof required. **Update … | Open |
| KL-118 | low | Master data and grades (IMP-144, ORG-005, ORG-006) run on provisional defaults (BUSINESS_RULE_DECISIONS "Master data and grades"). **Not built:** consumers of the editable lists (no record references a value ID yet, so "Used by" reads "Not … | Open |
| KL-121 | medium | Policy settings framework (IMP-152). **Not built:** a user-chosen future date for a change (a change applies from today, or from the day after the last approved payroll month); period locks other than the payroll month (leave year, tax … | Partly closed 2026-12-23 (Z-52a and Z-52b, IMP-361 and IMP-362): a change to any of the seven settings-row areas can be dated ahead from its screen, and the worker applies it on the day. Still open: period locks other than the payroll … |
| KL-122 | medium | Leave policy, pay side (IMP-154). (Z-27g2, IMP-279: the days a closed year encashes under the OSH Code are paid by the next monthly run, or a leaver's settlement.) **Not built:** the employee's year-end encashment on demand under OSH; the … | Partly closed (sweep 2026-12-23): the maternity medical bonus is paid by payroll (IMP-293, payroll/maternitybonus.go, migration 00166). Still open: the employee's year-end encashment on demand under the OSH Code (IMP-279) |
| KL-123 | low | Maternity extras (IMP-154, F3). **Not built:** the nursing-break note and the maternity benefits notice among the onboarding documents; the creche (noted only). The 80-day check counts days with punches, approved corrections and approved … | **Partly resolved (Z-29b, IMP-294; F3):** the maternity benefits notice is on My leave for every employee (`GET /me/maternity-benefits`: the leave policy's weeks, eligibility days, the medical bonus or the free care that replaces it), with … |
| KL-127 | low | Attendance flags, after a decision (IMP-156). A decided flag is kept as decided. Leave or work from home approved later for a confirmed day stops payroll counting it (the flag still reads confirmed in HR's list); a correction approved … | Partly resolved (IMP-227, 2026-12-19): an approved correction now sends a confirmed flag back to HR (00104), so payroll stops counting it. Resolved (Z-32e, IMP-307, 2026-12-22): a dismissed flag whose day later qualifies as the other kind … |
| KL-128 | low | Attendance flags, notices (IMP-156, IMP-157). The employee gets no notification when HR confirms or dismisses a flag (their month shows it); there is no team view of flags for managers, and no reminder to HR of open flags. | Partly resolved 2026-12-18 (IMP-209): the employee is notified when HR confirms (attendance.flag_confirmed) or dismisses (attendance.flag_dismissed) a flag on their day, with the day and never the reason (migration 00094). Still open … |
| KL-136 | low | Timesheet reminders (IMP-160). Reminders go to active people with a project assignment that week whose week is not submitted or approved; since IMP-210 (2026-12-18, migration 00095) nobody is reminded for a week with no working day left … | Partly resolved 2026-12-18 (IMP-210): leave, holidays and weekly offs are respected |
| KL-137 | low | Reopening a timesheet week (IMP-160, IMP-161). A reopened week goes back to draft with no approval request; its earlier approval stays in the approvals history as approved, and reports of approved hours drop the week until it is approved … | Open |- **KL-115 (2026-12-15, real-API suite in one run).** The real-API journeys share the browser seed's accounts. Run all at once in one invocation (one API, one database), the shared administrator reaches the per-account sign-in limit … |
| KL-150 | low | Where the legal details are not yet printed (IMP-174, IMP-175). The full-and-final settlement statement prints them since IMP-211 (2026-12-19): the version its run's approval recorded, "Not set" where empty. The statutory outputs do since … | Partly resolved 2026-12-21 (IMP-211, IMP-274) |
| KL-160 | low | Saved report recipients are people of the company who can open the saved report (IMP-180); free-text email addresses (the design's "Emails, separated by commas") are not accepted. A recipient who later loses access (role removed, … | Open |
| KL-161 | low | Saved report scheduling limits (IMP-180). One schedule per saved report, weekly, monthly or quarterly only, monthly and quarterly on days 1 to 28 (no "last day of the month"), at most 50 recipients; the job runs every 15 minutes, so a … | Open |

## For the operator before production (12)

| ID | Severity | Limitation | Status |
| --- | --- | --- | --- |
| KL-4 | low | R-DB10-1 not accepted for production (decision status P6) | Open |
| KL-5 | low | No production deployment or real environment authorized | Open |
| KL-26 | medium | The security workflow and its scanners (gitleaks, OSV-Scanner, Semgrep) have not run: not locally (Docker Desktop not running), not in CI (nothing pushed). Only `pnpm audit` ran (IMP-029) | Open |
| KL-29 | low | The Go race detector has not run (`-race` needs cgo; no C compiler on this machine) | Open |
| KL-33 | low | `ci.yml` and `security.yml` have never run on GitHub: nothing has been pushed. actionlint has not run (refused by this session's permission settings). Branch protection could not be inspected (the GitHub CLI is signed in to another … | Open |
| KL-45 | low | Argon2id parameters (64 MiB, 3 passes, 4 lanes) are a provisional owner-accepted default; ADR-007's ~100 ms target is not verified (IMP-047) | Open, measured on development hardware (Z-56, 2026-12-21): `bench_test.go` gives 75 ms for one verification and 546 ms for eight at once (512 MiB) on an i5-1235U while another test suite ran, within the ~100 ms target. Production-class … |
| KL-49 | low | Field encryption uses a local development KEK; no KEK rotation job or key-management provider exists (D4) | Open (blocked) |
| KL-57 | low | The password-reset email template is held by the email provider, not in this repository; it must link to `/reset-password#token=<token>` (IMP-054 #4) | Open |
| KL-120 | low | Google sign-in (IMP-148, IMP-149; AUTH-002, AUTH-003). **Needs an operator action:** no Google client exists; until the operator creates the OAuth web client, registers each environment's redirect URI and sets … | Open |
| KL-132 | low | Approvals, the job (IMP-158). Reminders and escalations run hourly in the background worker (River, the maintenance queue), not in the API process; with no worker running nobody is reminded (the inbox's Overdue mark still shows). An … | Open |
| KL-148 | low | Email sending, what is not built (IMP-172/173). The approval and timesheet reminder types (IMP-158, IMP-160) are written straight to the inbox and stay in-app (their catalogue rows send no email). The browser-test server has no SMTP … | Z-45 (IMP-266): every type, reminders included, can be emailed. The SPF/DKIM operator runbook comes with Z-55 (SES, D-35); Partly resolved |
| KL-181 | low | Biometric devices (Z-33b, IMP-314) are built and tested only with the simulator. Still to check with a real eSSL or ZKTeco device (an external step, owner decision D-22): • whether the model's firmware accepts a path in its server address … | Open |

## Test infrastructure (5)

| ID | Severity | Limitation | Status |
| --- | --- | --- | --- |
| KL-32 | low | The shell guard (`db/scripts/test-db-guard.sh`) checks the host's text and what the server reports, but not what `localhost` resolves to on the client. The Go harness pins resolution (CX-P1018-1); goose (pgx) has no `hostaddr`, so the … | Partly resolved (Z-56, IMP-284): the guard sets PGHOSTADDR=127.0.0.1 for `localhost`, so every psql call of the test scripts connects without resolving a name (.pgpass still matches the name). goose (pgx) keeps the name: pgx has no … |
| KL-37 | low | The browser tests use a mock API for sessions (`e2e/mock-api.mjs`) until S2 serves `getSession` | Partly closed The security page journeys run against the real API too (IMP-056 #10); its layout checks use the mock lists. |
| KL-61 | low | The demo's Ctrl+C clean-up was checked through the shutdown call, not with a real Ctrl+C in a Windows console (IMP-055 #2) | Open |
| KL-79 | low | The browser journeys and the demo administer access with a non-privileged test role, not the Organization admin role, because the real role needs two-step sign-in and the seeds have no authenticator for it (IMP-060 #8) | Open |
| KL-102 | low | The web lint gate checks no TypeScript. ESLint 10's flat config lints only `.js` files unless a config names other files, and `@acube/eslint-config` never does, so `eslint .` in `apps/web` has passed without reading a `.ts` or `.tsx` file. … | The web lint gate checks no TypeScript. ESLint 10's flat config lints only `.js` files unless a config names other files, and `@acube/eslint-config` never does, so `eslint .` in `apps/web` has passed without reading a `.ts` or `.tsx` file. … |

## Accepted residual risks (0)

| ID | Severity | Limitation | Status |
| --- | --- | --- | --- |
