# Zero-open-items backlog

This is the implementation plan for the owner's mandate of 2026-12-20. Its inputs are the decisions D-01 to D-39 in `.project/BUSINESS_RULE_DECISIONS.md`, the open rows of `.project/implementation/KNOWN_LIMITATIONS.md` and the partly built rows of the requirements matrix.

**How it runs:**
- Work goes in units, in this order, each test-first: a RED test, then GREEN, then review, then a local commit.
- A unit closes its KL rows with evidence in `IMPLEMENTATION_TEST_EVIDENCE.md`.
- Status is one of `todo`, `doing` or `done (commit)`.
- **Resuming:** take the first unit that is not done.

## A. Security and access

| Unit | Scope | Closes | Status |
| --- | --- | --- | --- |
| Z-01 | Reset requests counted per account and address, with an account cap and an alert (D-39) | KL-55 | done (cb4d4b6; alert in Z-09) |
| Z-02 | Re-authentication failures count toward the lockout; password before enrolment; email on enrolment (D-04) | KL-51, KL-53 | done (878278e) |
| Z-03 | Google sign-in limited to company domains, configurable per organization (D-36b) | AUTH-002/003 amendment | done (6b04cad) |
| Z-04 | Atomic reserve-and-refund limit counters; equal sign-in timing; protected job tokens; password rehash stored | KL-35, 40, 46, 47, 50, 54 | done (f454fe8) |
| Z-05 | "Recover user accounts" permission and the three recovery actions (D-03) | KL-18, KL-24, KL-19 | done (8102594) |
| Z-06 | Reasons for disabling and enabling sign-in (D-06) | KL-6, KL-74 | done (4a0df7a) |
| Z-07 | Branch-scoped first invitations (D-05) | KL-10 | done (e1b50a6) |
| Z-08 | The ten admin safeguard edge rules (D-07), the refusal reason enum and lazy expiry | KL-7, 8, 9, 12 to 17, 20, 22, 23 | done (52a3bc6) |
| Z-09 | Export limits and server exports; security alerts (D-08); audit export. Split into four parts: | KL-27, KL-90 | done (Z-09a to Z-09d) |
| Z-09a | The export job (D-08 limits: separate permission, 100,000 rows, one running per company, 10 starts a person a day, background job audited at start and download, private file for the starter through a 5-minute link, deleted after 24 hours) and the audit-log export on it (`startAuditExport`, `getOperation`) | KL-90 (audit export) | done (04014c0) |
| Z-09b1 | The saved-report export under the export rules: its own permission `reports.export`, made in its request under the viewer's access and kept as a private export file (5-minute link, 24 hours), counted in the daily starts and held while another export runs, row limit (00113, IMP-231) | KL-27 (exports), KL-96 | done (affd4f9) |
| Z-09b2 | The payroll files (bank advice, ECR, ESI upload and register, PT register, Form 130 draft) under the export rules, each with its own export permission | KL-27 (exports) | done (f38b084) |
| Z-09b3a | The live report tabs' CSV exports (headcount, joiners and leavers, leave, attendance, timesheet hours) made by the API under the export rules with `reports.export` | KL-27 (exports) | done (14f2881) |
| Z-09b3b | The payroll register, journal and payroll reports' CSV exports made by the API under the export rules, with their own export permission | KL-27 (exports) | done (d729903) |
| Z-09c | Security alerts (D-08 thresholds as platform settings): company lockouts, platform lockouts, authorization denials, unknown-account sign-ins, export volume, tenant-binding refusals | KL-27 (alerts) | done (1727bf7) |
| Z-09d | The audit log's "Signed in now" tab | KL-90 (tab) | done (0601b87) |
| Z-10 | Mailer skips disabled users and suspended companies (D-09) | KL-44 | done (b2cb52c) |
| Z-11 | Manager team view of direct reports' records (D-01) | KL-80, RBAC-006 | done (49f6434) |
| Z-12 | Custom roles, with second-admin approval for sensitive permissions (D-02b); project scope | KL-78, KL-88 | done (2e743ff) |
| Z-13 | Privileged invitee taken straight into enrolment; QR code at enrolment | KL-68, KL-62 | done (2617b52) |

## B. Payroll and money

| Unit | Scope | Closes | Status |
| --- | --- | --- | --- |
| Z-20 | Statutory values: every value configurable in the UI, adviser confirm-and-lock, labels (D-10) | KL-153, BR-PAY-001 | done |
| Z-21 | Statutory gaps under the research: higher-wage PF flag, EPS derivation, PF ceiling across runs, ESI contribution period, 80DD/80DDB/80E/80G/80TTA research and TDS, Form 130 by the declaration in force | KL-101 (part), 104, 112, 156, 162, 163, 164, 170, 177, 178, 179 | done (Z-21a done: old-regime deductions and the HRA exemption, IMP-242; KL-104 resolved. Z-21b done: ESI contribution period, disability ceiling, low daily wage, IMP-243. Z-21c done: PF options and the EPS check, IMP-244; KL-163, KL-179 resolved. Z-21d done: closed months and the Form 130 draft, IMP-245; KL-164, 170, 177, 178 resolved, KL-156 F3 and KL-162 moved to Z-28. Z-21e done: Form 124 particulars, IMP-246. Z-21f done: per-item 80C proofs and the earlier employer's tax, IMP-247. Z-21g done: notices, reminders and Push to payroll, IMP-248; KL-112 resolved. The full Go suite passed on 2026-12-20: 67 packages ok, none failed) |
| Z-22 | Gratuity: 4 years and 240 days, fixed-term staff, coverage, forfeiture, nominations, interest | KL-103 | done 2026-12-20 (Z-22a: employment type, days worked, forfeiture, interest, the fixed-term floor, IMP-249. Z-22b: coverage, rules regime, fifth-year rule and interest settings, IMP-250. Z-22c: family members, nominations, verification and the nominees on a death settlement, IMP-251) |
| Z-23 | Payroll corrections: late unpaid leave, back-dated decreases, arrears split, revision parts, pay date on a holiday (D-16) | KL-101, KL-139 | done (Z-23a done: pay date on a holiday, rounding and one pay day as decided, IMP-252, KL-139 resolved. Z-23b done: late unpaid leave charged or refunded in the next monthly run, IMP-253. Z-23c done: back-dated decreases recovered within half the net, the rest carried forward, IMP-254. Z-23d and Z-23e done: arrears a line a month with the tax year, revision parts on the payslip, IMP-255. Z-23f done: a leaver's late leave and decrease in the settlement, IMP-256. KL-139 resolved; KL-101's D-16 parts resolved, its other parts stay with their own units) |
| Z-24 | CTC under statutory change: bulk revision proposal; disability ESI ceiling (D-16b) | KL-140, KL-143 | done (IMP-257, migration 00138, db test 160; KL-140 and KL-143 resolved) |
| Z-25 | Loans: reducing-balance schedule, recovery at exit (D-17); cheap-loan perquisite | KL-105, KL-142, LOAN-003 | done (IMP-258, migration 00139, db test 161; KL-105 and KL-142 resolved) |
| Z-25d | Loans: the perquisite exemption of a loan for medical treatment of a specified disease, and the perquisite in a settlement's part month (D-17 (7), D-10) | KL-105 | done (IMP-259, migration 00140, db test 162) |
| Z-26 | Claims: per-type limits and thresholds, send back, bill removal, billable to project, leavers (D-18); split into Z-26a to Z-26g | KL-106, KL-144 | done (Z-26a to Z-26g) |
| Z-26a | Claims: a business limit per km, night or day on a type; a claim above it flagged, the excess approved by the manager and payroll only with a reason (D-18 (1)) | KL-106 | done (IMP-260, migration 00141, db test 163) |
| Z-26b | Claims: payroll sends a claim back with a note; the employee claims again (D-18 (2)) | KL-106 | done (IMP-261, migration 00142, db test 164) |
| Z-26c | Claims: a bill threshold per claim type, falling back to the company's (D-18 (3)) | KL-144 | done (IMP-262, migration 00143, db test 165) |
| Z-26d | Claims: a bill removed from a submitted claim until the approver acts (D-18 (5)) | KL-144 | done (IMP-280, migration 00156) |
| Z-26e | Claims: billable to a client project, and the billable-expenses report; no invoicing (D-18 (6)) | KL-106 | done (IMP-281, migration 00157) |
| Z-26f | Claims: a leaver's verified claims paid in the settlement; unverified ones decided before it is approved (D-18 (4)) | KL-106 | done (IMP-282, migration 00158) |
| Z-26g | Claims: LTA blocks and unused-benefit payouts, off until the adviser configures the tax-free benefit types (D-18 (8), D-10) | KL-106 | done (IMP-283, migration 00159) |
| Z-27 | Full and final settlement: heads, deadline, letters on letterhead, former-employee access, screens (D-14) | KL-111, KL-122, KL-150 | done (split into Z-27a to Z-27g) |
| Z-27a | Settlement: the legal due date (wages within 2 working days of the LWD, Code on Wages s.17(2); adviser-lockable) on the settlement, and a warning to payroll as it approaches (D-14 (2)) | KL-111 | done (IMP-272, migration 00149) |
| Z-27b | Settlement: earned leave encashed on the LWD balance, accrual to that day plus carry-forward (D-14 (1)) | KL-111 | done (IMP-273) |
| Z-27c | Settlement: the statutory heads (retrenchment compensation, proportionate statutory bonus, Telangana service compensation), researched, versioned and adviser-lockable (D-14, D-10) | KL-111 | done (IMP-276) |
| Z-27d | Settlement: the exit date in the month's PF and ESI files, and HR's government-portal checklist (D-14 (5)) | KL-111 | done (IMP-275) |
| Z-27e | Letters on the company letterhead: logo, address, signatory with signature image, editable templates (D-14 (4)) | KL-111, KL-150 | done (IMP-274) |
| Z-27f | Former-employee access: a limited, read-only invitation for 12 months to their own payslips, tax forms, letters and settlement statement (D-14 (3)) | KL-111, AUTH-013 | done (IMP-277) |
| Z-27g | Settlement screens: each line explained; the employee's view of the statement (D-14 (6)); KL-122's OSH-encashed days paid | KL-111, KL-122 | done (IMP-278, IMP-279) |
| Z-28 | Statutory files: ECR and ESI scope, per-branch registrations, filing tracker with TDS deposits and Form 138 receipt numbers (KL-156 F3), the EPFO arrear or correction return (KL-162), check digits (D-28) | KL-149, 154, 155, 156 (F3), 157, 158, 162 | done (Z-28a1 done: PAN and GSTIN check rules, IMP-285. Z-28a2 done: the registration formats as the rule family id_formats, IMP-286. Z-28b done: registrations per branch, IMP-287. Z-28c1 done: one ECR per wage month, IMP-288. Z-28c2 done: EPFO's arrear return, IMP-289. Z-28d done: ESI reason codes, IMP-290. Z-28e done: the filing tracker and Form 130's challans and receipt numbers, IMP-291; KL-156 F3 resolved, KL-157 partly. Z-28f done: the LWF register, IMP-292; KL-157 resolved, KL-158 closed by D-28 (3), KL-162 closed by D-10) |
| Z-29 | Maternity extras: the medical bonus as a component; notices | KL-123, KL-141 | done (Z-29a KL-141, IMP-293; Z-29b KL-123 notices, IMP-294; KL-123's 80-day count approximation stays for the handover) |

## C. Time, leave and people

| Unit | Scope | Closes | Status |
| --- | --- | --- | --- |
| Z-30 | Leave: compensatory off, documents, notice, recount, advance accrual, proration (D-20) | KL-91, KL-125 | done: Z-30a1 done (notice and certificate rules, IMP-295, migration 00167); Z-30a2 done (certificate upload, IMP-296, migration 00168); Z-30b done (compensatory off, IMP-297, migration 00169); Z-30c done (recount, IMP-298, migration 00170); Z-30d done (advance accrual, proration, IMP-299, migration 00171); Z-30 done |
| Z-31 | Approvals: HR second step, bulk approve and reject, delegation end, notices, working days (D-21) | KL-92, 129 to 131, 133 | done (IMP-300 to IMP-302; migrations 00172, 00173; KL-92, 129, 131, 133 resolved) |
| Z-32 | Attendance: early leave, missed check-out, overtime, rosters, midnight corrections, team view, export, flag notices (D-22b) | KL-93, 119, 126 to 128 | done: Z-32a early leave and missed check-out done (IMP-303); Z-32b corrections across midnight and closed months done (IMP-304); Z-32c team attendance view done (IMP-305); Z-32d attendance export done (IMP-306); Z-32e flag re-raise and monthly review reminder done (IMP-307); Z-32f flags undecided at approval charged later done (IMP-308); Z-32g1 overtime counted and reported done (IMP-309); Z-32g2 overtime eligibility, consent and approval done (IMP-310); Z-32g3 overtime paid through payroll done (IMP-311); Z-32h weekly rotating rosters done (IMP-312) |
| Z-33 | Geofence and the biometric device base, off by default (D-22) | ATT-002, ATT-006 | done: Z-33a branch geofence (IMP-313, migration 00183, db test 202); Z-33b device base with a simulator (IMP-314, migration 00184, db test 203; real-device test KL-181) |
| Z-34 | Timesheets: PM view and query, withdraw, settings permission, export, hour rules (D-23) | KL-94, 134 to 137, 87 | done (IMP-315 to IMP-317; migrations 00185 to 00187; KL-134, 135 resolved; KL-94 partly, billing from hours in Z-36; KL-136 waits for SMTP, KL-137 unchanged) |
| Z-35 | Holidays: types, optional, tentative, copy, branches (D-25) | KL-71 | done (IMP-318, IMP-319; migrations 00189, 00190; KL-71 resolved) |
| Z-36 | Projects: assignment checks, income (D-26) | KL-89, PRJ-008 | done (IMP-320; migration 00191; KL-89 resolved) |
| Z-37 | Assets: the ten features (D-27); partial accessory returns | KL-95, KL-145 | done: Z-37a done (branch scope, transfer, due-back notices, team and profile views; IMP-321); Z-37b done (software licences, seats, expiry warning; IMP-322); Z-37c done (maintenance log, refresh dates, due report; IMP-323); Z-37d done (CSV import with a dry run, labels with QR codes; IMP-324); Z-37e done (partial accessory returns; IMP-325). Done: KL-95 and KL-145 closed |
| Z-38 | Policies: due dates, audiences, effective date, email, lock (D-29) | KL-151, KL-152 | done: Z-38a (IMP-326) due dates, reminders, overdue notices, team list, lock on publishing; Z-38b (IMP-327) audiences and the version in force; KL-151 and KL-152 closed |
| Z-39 | Appraisals: eligibility, joiners, manager change, nudges, closing (D-31) | KL-165, 166, 168, 169 | done 2026-12-22: Z-39a eligibility (IMP-328), Z-39b reminders (IMP-329), Z-39c drafts, sign-off after closing, the period's department and lean rows (IMP-330); KL-165, 166, 168, 169 closed |
| Z-40 | Reports: definitions, new reports, scopes, exports, drill-down, schedules, 300 ms (D-24, D-30) | KL-96, 159 to 161, 180 | done except Z-40e2, which waits for owner decision D-40 (raised 2026-12-23): Z-40a done (definitions and speed of headcount, movement, leave; IMP-331); Z-40b1 done (utilisation, assets, help desk; IMP-332); Z-40b2 done (claims and advances, access review; IMP-333); Z-40c1 done (managers' team reports; IMP-334); Z-40c2 done (project managers' utilisation; IMP-335); Z-40d1 done (CSV, Excel and PDF exports; IMP-336); Z-40d2 done (drill-down; IMP-337); Z-40d Excel, PDF and drill-down, Z-40e1 done (schedule emails name the report, file choice and switch; IMP-338); Z-40e2 (the attachment itself) moved to the end of the queue: it needs a new binding mode, so the file can be built under each recipient's access (design in KL-159) |
| Z-41 | Employee IDs (D-32); master data CTC bands; profile change rules | BR-HR-001, KL-117, KL-118 | done: Z-41a done (employee ID rules; IMP-339); Z-41b done (CTC bands by grade; IMP-340); Z-41c1 done (skills and certifications; IMP-341); Z-41c2 done (certification expiry reminders; IMP-342); Z-41d done (passport and visas; IMP-343); Z-41d2 done (IMP-344); Z-41e done (Ask HR to change with the new value; IMP-345) |
| Z-42 | Data retention: adviser lock, reminder, erasure leftovers, defence checks (D-19) | KL-173 to 176, KL-146 | done in part (IMP-265, migration 00145, db test 167); Z-42b remains |
| Z-42b | Data erasure: a server-side search of former employees beyond the latest 1,000 (KL-174) | KL-174 | done (IMP-270, migration 00148) |
| Z-43 | General CSV imports, strictly validated (D-37) | MIG-002 to MIG-004, PAY-013 | done: assets done (Z-37d); Z-43a done (employees and positions, codes kept; IMP-351, migration 00217, db test 234); Z-43b0 done (bank numbers 9 to 18 digits, D-28 (1); IMP-352; KL-85 resolved); Z-43b done (bank accounts; IMP-353, migration 00218); Z-43c done (salary revisions; IMP-354, migration 00219); Z-43d done (opening leave balances; IMP-355, migration 00220, db test 235); Z-43e done (year-to-date pay and tax figures; IMP-356, migration 00221, db test 236). Complete |
| Z-44 | Help desk: attachments, notifications, internal notes, satisfaction | KL-109 | done as far as authorized access allows: notifications done earlier (triage 2026-12-19); Z-44a done (internal notes and satisfaction rating; IMP-357, migration 00222, db test 237); Z-44b done (attachments; IMP-358, migration 00223, db test 238). Complete as far as authorized access allows: on-call paging and inbound email replies need outside services (handover) |
| Z-45 | Notifications: email for every type, mark all read | KL-108, KL-148, KL-130 | done (IMP-266, migration 00146, db test 168); Z-45b remains |
| Z-45b | Notifications: scheduled announcements notified when they come out (periodic job) | KL-108 | done (IMP-267, migration 00147, db test 169) |

## D. Platform, design and operations

| Unit | Scope | Closes | Status |
| --- | --- | --- | --- |
| Z-50 | Trial and seat limits (D-33) | PLAT-003 | complete: Z-50a (platform administrators set the trial and seats; IMP-359) and Z-50b (read-only after grace, 409 seat_limit on every path that adds a seat, admins' banners; IMP-360) |
| Z-51 | Design gaps: shell search and help, signed-out screens, branch cards, dashboard and people overview cards, team leave calendar | KL-36, 72, 97 to 100 | done as far as built: Z-51a done (Help & support; IMP-346; KL-36 resolved); Z-51b done (branch cards and head; IMP-347; KL-72 resolved); Z-51c done (shift ring and timeline; IMP-348; KL-97 partly); Z-51d done (team leave stays with direct reports, per the design; IMP-349; KL-99 resolved); Z-51e done (working from home today on the overview; IMP-350; KL-98 partly); Z-51f (Get ready for day one; IMP-363; KL-100 partly), Z-51g to Z-51j (IMP-365 to IMP-368; KL-97 closed, KL-98 partly). Left for the handover: KL-98's late arrivals, on duty and open positions; KL-100's single sign-on beyond Google and the Privacy and Acceptable use pages |
| Z-52 | Policy settings: future-dated changes | KL-121 | done: Z-52a (IMP-361: database, API, worker, Policy settings list and cancel, Reimbursements screen); Z-52b (IMP-362: the other six screens) |
| Z-53 | Idempotency store inside the handler's transaction; River insert restriction | KL-114, KL-39 | done (IMP-264, migration 00144, db test 166) |
| Z-54 | Backup and point-in-time restore scripts, runbook and first drill (D-34) | NFR-005 | done (IMP-263; ops/backup, docs/operations/BACKUP_AND_RESTORE.md; local drill passed 2026-12-20) |
| Z-55 | AWS Mumbai infrastructure-as-code, pipeline and runbooks, prepared only (D-35); vendor adapters (SES, S3, River, ClamAV) behind contracts | KL-4, 5, 28, 49, 57, 171, 172 | done in part (Z-55a, IMP-268): infrastructure, images, deploy workflow, runbook and cost estimate prepared; validation needs the owner's approval |
| Z-55b | Application adapters for AWS: S3 storage and its sweeper, ClamAV scanner, mailer key from the environment | KL-28, KL-171 | done (IMP-271); first real run at staging |
| Z-57 | Web security headers as designed (SECURITY_CONTROLS section 13): a nonce-based CSP with the storage origin in connect-src, plus the other headers, on the web app (found in Z-55b: the web sends none) | SECURITY_CONTROLS 13 | done (IMP-269); Trusted Types open |
| Z-56 | Test and tooling gaps: TypeScript lint, race tests, real sessions in browser tests, a privileged admin in journeys, security scanners | KL-26, 29, 30, 32, 33, 37, 43, 45, 61, 73, 79, 102 | in progress (IMP-284: KL-30 and KL-43 resolved, KL-32 partly; KL-45 measured; KL-73 resolved; KL-26, 29, 33 and 102 wait for the owner's approval of Docker, a C compiler, a push and typescript-eslint) |
| Z-91a | Platform alert for a stored object the sweeper gives up on (migration 00227; IMP-364) | KL-172 | done |
| Z-51g | The Today card's location (IMP-365) | KL-97 | done |
| Z-51h | Attrition by branch in the people overview (IMP-366) | KL-98 | done |
| Z-51i | Recent employee activity in the people overview (IMP-367) | KL-98 | done |
| Z-51j | Comparisons with last month in the people overview (IMP-368) | KL-98 | done |
| Z-91b | Visa end date column renamed valid_to; stale checks in db tests 14 and 95 (migration 00228; IMP-369) | cp22 | done |
| Z-91c | My projects shows own logged hours: this month per project, all time by client (PRJ-004; IMP-370) | sweep | done |
| Z-52c | Projects › Settings: dashboard and planner settings editable, lock shown before a save (KL-121; migration 00229; IMP-371) | sweep | done |
| Z-52d | Onboarding settings editable in the UI: template, agenda, thresholds, joined status (KL-121; migration 00230; IMP-373) | sweep | done |
| Z-92a | Scheduled reports: privileged recipients link only (D-40); last day of month and quarter (D-42); recipients stay company people (D-41) (KL-159, KL-160, KL-161) | owner 2026-12-23 | open |
| Z-92b | HR reopens a timesheet week with a reason (D-44); Done % on project entries and the export (D-45) (KL-137) | owner 2026-12-23 | open |
| Z-92c | Leave encashment on request in the last month of the leave year, HR approves, paid by payroll (D-43) (KL-122) | owner 2026-12-23 | open |
| Z-92d | People overview: today's late arrivals and outside-office check-ins (D-46) (KL-98) | owner 2026-12-23 | open |
| Z-92e | Resource planner capacity leaves out branch holidays and weekly offs (D-47) (KL-87) | owner 2026-12-23 | open |
| Z-92f | Privacy and Acceptable use pages, per-company text (D-48) (KL-100) | owner 2026-12-23 | open |
| Z-52e | Lock notice before a save on the organization, notifications, help desk and exits settings screens (KL-121; IMP-372) | sweep | done |
| Z-90 | Final verification, reports and handover | all | done for the in-reach scope (2cefc36c, 2026-12-25: every gate passed; TEST_REPORT checkpoint 2026-12-25; DEMO_GUIDE projects and staffing). Items needing outside access or owner authorization stay open in KNOWN_LIMITATIONS: KL-4, KL-5, KL-26, KL-29, KL-33, KL-49, KL-120, KL-181, and the adviser sign-offs |

**External steps:** none of these can be completed here. They are recorded as waiting on the named party, not claimed as done.
- The payroll adviser's confirm-and-lock (D-10).
- The legal adviser's lock (D-19).
- A real biometric device (D-22).
- An AWS account and the go-ahead (D-35).
- A Google OAuth client.
- GitHub CI runs, which need a push.
