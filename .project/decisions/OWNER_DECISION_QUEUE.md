# Owner decision queue

This tracker is for the zero-open-items mandate of 2026-12-20. It was started at commit `02360db`.

- **How the queue runs:** decisions are asked one at a time, in the order below. Each answer is recorded at once, here and in `.project/BUSINESS_RULE_DECISIONS.md`, with its ID, the value chosen, the rationale, the date and the requirements it affects.
- **Resuming:** after an interruption, start from the first row whose status is not "Answered".
- **Sources reconciled on 2026-12-20:**
  - the "Waiting for an owner decision" section of `docs/testing/UNRESOLVED_ISSUES.md` (65 KL rows, recounted);
  - the 14 rows of `.project/BUSINESS_RULE_DECISIONS.md` that are not approved;
  - the blocked and deferred rows of `docs/testing/TRACEABILITY_REPORT.md`;
  - the 44 provisional-default areas of `BUSINESS_RULE_DECISIONS.md`.
- **Order:** access and security first, because later rules depend on who may see what. Then payroll, tax and other statutory rules, then legal retention, then everyday HR policies, then platform, hosting and migration.
- **Records to correct, not questions:**
  - BR-ORG-003 (the ISO chip): decided by the owner on 2026-12-12, in the approval log; its "Open" status is stale.
  - BR-LRN-001: not needed, since learning platforms were dropped on 2026-12-16.
  - BR-ORG-001, BR-AUTH-003, BR-SEC-001, BR-PRJ-001 and BR-SEC-TOTP: approved; their status text quotes the approval.

Tags: **L** legal compliance, **S** security, **F** financial correctness, **A** architecture, **P** product policy.

| # | Decision | Tags | Items it closes or unblocks | Status | Answer (date) |
| --- | --- | --- | --- | --- | --- |
| D-01 | Can managers see their direct reports' employee records, and which parts? | S A | KL-80, RBAC-006 | Answered | A: automatic limited view of current direct reports (2026-12-20) |
| D-02 | The default roles and their permissions | S A | KL-11 | Answered | The 8 roles as built; HR sets salaries, does not run payroll (2026-12-20) |
| D-02b | Whether companies may create their own roles | S A | KL-78 | Answered | Yes: org admin creates; second admin approves sensitive permissions (2026-12-20) |
| D-03 | Who may change a user's sign-in email, reset their authenticator or unlink their Google account | S | KL-18 | Answered; built (Z-05) | New "Recover user accounts" permission, org admin only, second admin for admin targets (2026-12-20) |
| D-04 | How failed re-checks of a password or code count toward locking an account | S | KL-51, KL-53 | Answered | Close both: shared lockout; password before enrolment; owner emailed (2026-12-20) |
| D-05 | Linking a new user invitation to an employee record | S A | KL-10 | Answered; built (Z-07) | Branch HR may send first invitations for their branch, work email only, Employee role only (2026-12-20) |
| D-06 | Keeping the reason when an account is disabled | S | KL-6, KL-74 | Answered; built (Z-06) | Fixed reason list in audit, optional private note (2026-12-20) |
| D-07 | Edge rules for platform administrators: second admin, clearance, grant requests and the notices sent | S | KL-7, 8, 9, 12, 13, 14, 15, 17, 22, 23 | Answered; built (Z-08) | All ten rules as recommended (2026-12-20) |
| D-08 | Limits on uploads and exports, and security alert thresholds and recipients | S | KL-27 | Answered; being built (Z-09a export job and audit export done; Z-09b to d to follow) | Export limits and alert rules as recommended (2026-12-20) |
| D-09 | Whether email is sent to suspended companies and disabled users | S P | KL-44 | Answered | Skip mail to disabled users and suspended companies; security and suspension notices still sent (2026-12-20) |
| D-10 | Approving the statutory values: PF, ESI, professional tax, LWF and TDS rates and ceilings, with their sources | L F | BR-PAY-001, KL-101 | Answered | Owner approves researched values; all configurable in UI; adviser confirms and locks at their UAT (2026-12-20) |
| D-11 | PF wage ceiling mechanics: EPS membership, split months, higher-wage contributions | L F | KL-162, 163, 170, 177, 178, 179 | Covered by D-10 | Researched rules, configurable, adviser lock; no separate question |
| D-12 | Gratuity rules | L F | KL-103 | Covered by D-10 | Researched rules, configurable, adviser lock; no separate question |
| D-13 | Income-tax deductions and proofs counted in TDS (80DD, 80DDB, 80E, 80G, 80TTA, professional tax) | L F | KL-104, 112, 156, 164 | Covered by D-10 | Researched rules, configurable, adviser lock; no separate question |
| D-14 | What the full and final settlement includes | L F | KL-111 | Answered | Six settlement rules; read-only former-employee access for 12 months (2026-12-20) |
| D-15 | Statutory file formats (ECR, ESI, Form 130), and their scope | L F | KL-153, 154, 155 | Covered by D-10 | Researched rules, configurable, adviser lock; no separate question |
| D-16 | Payroll calculation details: loss of pay in a revised month, rounding, pay date, salary template, CTC | F | KL-101, 139 | Answered | Eight correction and pay-date rules as recommended (2026-12-20) |
| D-16b | What CTC includes, and what happens to CTC salaries when a statutory rate or ceiling changes | F | KL-140, KL-143 | Answered | EDLI and admin charges outside CTC; CTC fixed after payroll confirms; disability ESI ceiling (2026-12-20) |
| D-17 | Loan and advance rules | F P | KL-105, 142, LOAN-003 | Answered | Seven rules as recommended (2026-12-20) |
| D-18 | Reimbursement rules | F P | KL-106, 144 | Answered | Nine rules as recommended (2026-12-20) |
| D-19 | Data retention and erasure periods | L S | KL-173, 175 | Answered | Owner-approved as built; legal adviser confirms and locks; reminder while unset (2026-12-20) |
| D-20 | Leave rules: accrual, carry-forward, encashment, compensatory off, statutory leave | L P | KL-91, 125 | Answered | Seven leave rules as recommended (2026-12-20) |
| D-21 | Approval steps: an HR second step, bulk approval, notices | P | KL-92 | Answered | Optional HR step per type, off by default; bulk approve or reject (2026-12-20) |
| D-22 | Geofence and biometric devices | P S | ATT-002, ATT-006 | Answered | Geofence optional, off by default; biometric base built, off by default (2026-12-20) |
| D-22b | Remaining attendance rules: early leave, missed punches, overtime, rosters, export | P L | KL-93, KL-119 | Answered | Eight rules as recommended (2026-12-20) |
| D-23 | Timesheet rules: daily limit, approver, who owns the settings | P | KL-94, 134 | Answered | Five rules as recommended (2026-12-20) |
| D-24 | Report definitions and the reports to add | P | KL-96, 180 | Answered | Nine rules; 300 ms for up to 2,000 employees and 5 years of data (2026-12-20) |
| D-25 | Holiday types, optional holidays, copying from last year | P | KL-71 | Answered | Five holiday rules; 2 optional holidays a year (2026-12-20) |
| D-26 | Project rules: assignments on closed projects or for leavers, non-billable rates, income | P F | KL-89, PRJ-008 | Answered | Nine project and income rules (2026-12-20) |
| D-27 | Asset rules: recovering lost items, manager and finance steps | P F | KL-95 | Answered | Ten features built; depreciation, purchasing, extra approval and pay recovery dropped (2026-12-20) |
| D-28 | Identity numbers: the Aadhaar notice, checking legal details, bank account length | L S | KL-85, 146, 149 | Answered | Four rules as recommended (2026-12-20) |
| D-29 | Policy acknowledgements: due dates, escalation, email | P | KL-151, 152 | Answered | Seven policy rules; 14-day due date (2026-12-20) |
| D-30 | Scheduled reports: whether the email carries the file | S P | KL-159 | Answered | Middle path: names in email; aggregate-only attachments after org admin opt-in (2026-12-20) |
| D-31 | Appraisal cycles: who is included, joiners and leavers during a cycle | P | KL-165 | Answered | Seven rules; 90 days minimum service (2026-12-20) |
| D-32 | Employee ID format: prefix changes, legacy codes, after 999999 | P A | BR-HR-001, HR-003 | Answered | Five ID rules (2026-12-20) |
| D-33 | Trial and licence limits for companies | P F | PLAT-003 | Answered | Five trial and seat rules (2026-12-20) |
| D-34 | Availability, backup and recovery targets | A | NFR-005 | Answered | 99.5%, RPO 15 min, RTO 4 h, quarterly drills (2026-12-20) |
| D-35 | Hosting provider, region and budget | A F | BR-INFRA-001 | Answered | AWS Mumbai; prepared locally; nothing created or deployed without a go-ahead (2026-12-20) |
| D-36 | Microsoft 365 sign-in, and Teams or Slack delivery: build or drop | A P | AUTH-015, NOTIF-004 | Answered | Both dropped for this release (2026-12-20) |
| D-36b | Google sign-in limited to company domains | S | AUTH-002, AUTH-003 | Answered; built (Z-03) | Per-organization allowed domains; never gmail.com (owner instruction, 2026-12-20) |
| D-37 | Legacy data migration: scope, data and role mapping | A | BR-REF-001, BR-REF-003, BR-MIG-001, MIG-002 to MIG-004, PAY-013 | Answered | General CSV import, strictly validated; no other legacy migration (2026-12-20) |
| D-38 | Onboarding payroll and tax items, and a payroll preview with verified examples | L F | HR-007, PAY-006 | Covered by D-10 | Statutory onboarding items (PF Form 11, nominations, regime choice, previous-employer salary) follow the approved research; the preview's verified examples come from the adviser lock |

**Phase 1 is complete (2026-12-20).** Every owner decision is answered or covered. Implementation follows `.project/implementation/ZERO_OPEN_BACKLOG.md`.
| D-39 | Password reset requests: stop someone blocking another person's reset | S | KL-55 (accepted residual) | Answered | Per account and address, 3 an hour; 10 an hour per account; alert (2026-12-20) |

**Accepted residuals KL-35, KL-40, KL-47, KL-50 and KL-54** need no owner decision. They are engineering fixes within the approved rules: atomic reserve-and-refund counters, protecting job tokens in the worker, equal sign-in timing.
| D-40 | Scheduled report attachments for recipients who need two-step verification | S | KL-159, D-30 (2) and (4), rule 11.5 | **Answered 2026-12-23: Option B** (link only for privileged recipients) | BUSINESS_RULE_DECISIONS D-40 |

**D-40, the question.** D-30 allows a scheduled aggregate report to carry its file, built under each recipient's own access when it is sent. Building it needs the recipient's rights at a moment when they are not signed in. Under rule 11.5, a user whose roles need two-step verification (HR, payroll and admins, the usual recipients) holds **no** permission without a sign-in session verified by two-step. A file built for them by the worker would therefore be empty.
- **Option A (recommended).** A single-use delivery binding, made only by the worker, for one saved report and one recipient. It lasts at most two minutes and grants `reports.view` alone. It counts as verified only if the recipient has two-step verification turned on. Every use is audited. A recipient without two-step turned on, or without access, gets the link only. This keeps D-30's re-check at send time, with the recipient's mailbox as the delivery channel, as for any emailed file.
- **Option B.** Privileged recipients get the link only, never the file; attachments reach only recipients who need no two-step verification.
- **Option C.** Drop scheduled attachments for this release (link only for everyone). On-demand exports stay (D-30 (5)).

Until answered, schedules send the link only (built in Z-40e1), and KL-159 stays open.

**Asked 2026-12-24, one at a time with a recommended default; all answered with the recommendation.** Details in BUSINESS_RULE_DECISIONS D-50 to D-56.

| # | Decision | Items | Status | Answer (date) |
| --- | --- | --- | --- | --- |
| D-50 | People overview: open positions and on duty (KL-98) | KL-98, HR-014 | Answered | Drop both (2026-12-24) |
| D-51 | PF Form 11 (HR-007) | HR-007 | Answered | Wait for official form (2026-12-24) |
| D-52 | IP allow-list (ADM-004) | ADM-004 | Answered | Build, optional (2026-12-24) |
| D-53 | Time zones (NFR-006) | NFR-006 | Answered | Company zone only (2026-12-24) |
| D-54 | Interface language (NFR-008) | NFR-008 | Answered | English only (2026-12-24) |
| D-55 | Company formats (ORG-003) | ORG-003 | Answered | Fixed Indian formats (2026-12-24) |
| D-56 | Editable lists in forms (KL-118) | KL-118 | Answered | Suggest in forms (2026-12-24) |
| D-57 | Company-wide in-app notification switch (KL-108) | KL-108 | Answered | Don't build it (2026-12-24) |
| D-58 | Year-range operational reports (KL-180, NFR-004) | KL-180 | Answered | Accept for now (2026-12-25) |
| D-59 | Saved report recipients (KL-160) | KL-160 | Answered | Portal people only (2026-12-25) |
| D-60 | Saved report schedules (KL-161) | KL-161 | Answered | Keep as built (2026-12-25) |
| D-61 | Project screen extras (KL-87) | KL-87 | Answered | Build all four (2026-12-25) |
| D-62 | Joiner emails before sign-in (KL-108) | KL-108 | Answered | Keep invitation only (2026-12-25) |
| D-63 | Default role set (KL-11) | KL-11 | Answered | Accept as built (2026-12-25) |
| D-64 | Retention cut-offs (KL-175) | KL-175 | Answered | Accept, provisional (2026-12-25) |
| D-65 | Demo shutdown on Ctrl+C (KL-61) | KL-61 | Answered | Yes, it stops cleanly (2026-12-25) |
| D-69 | A second TypeScript 5.9.3, for lint parsing (Q-1 against the API client compiler decision of 2026-12-06) | Q-1, API-8 | Answered 2026-12-26 | Allowed, for ESLint parsing only: `packages/eslint-config` may carry TypeScript 5.9.3 as a development dependency; the isolation check allows exactly that package and still refuses TypeScript 5 anywhere else. `openapi/scripts/check.sh` runs in full again. |
| D-70 | Count chips on tabs (UX-C-031, UX-D-014, UX-B-037) | UX refinement | Answered 2026-12-26 | Add read-only count endpoints, tenant-scoped, under the same permission as each list, with contract and isolation tests, and show the design's chips |
| D-71 | Row security rewrite, migration 00255 (25c550c6) | UX refinement | Answered 2026-12-26 | Keep: the permission check once per statement, policies unchanged in what they allow |
| D-72 | Shift days rewrite, migration 00256 (6bf3ff9e) | UX refinement | Answered 2026-12-26 | Keep |
| D-73 | Which handbook chapters count as changed (D-67) | D-67 | Answered 2026-12-26 | Keep the manual mark set by HR (new chapters start marked); the publishing drawer says readers must read every changed chapter first |
| D-74 | A help desk refusal that arrives after moving to the next ticket | UX refinement | Answered 2026-12-26 | An error toast that names the ticket, with an Open action back to it |
| D-75 | Exports that need a new permission (D-08): directory, my attendance, tax declarations, payroll reimbursements, loan recovery schedule, asset requests | UX-B-011, UX-C-023, UX-C-039, UX-D-039, UX-D-041, UX-D-043, UX-E-119 | Answered 2026-12-26; built (migration 00258) | Build all six: private audited CSV exports, each with its own permission given to no role by default. Built as seven endpoints (My projects' Export history included): employees.export, attendance.own_export, projects.own_export, payroll.declarations.export, payroll.reimbursements.export, payroll.loans.export, assets.requests.export |
| D-76 | A day lost at a midnight clock change in the shift-days reader | UX refinement | Answered 2026-12-26 | Fix it now: build the day series from dates |
| D-77 | Figures the design shows that the API does not serve (about 20 audit rows) | UX-A-033, UX-A-034, UX-A-037, UX-B-018, UX-B-031, UX-B-034, UX-C-022, UX-C-026, UX-C-030, UX-C-039, UX-D-023, UX-D-028, UX-E-104, UX-E-119 and others | Answered 2026-12-27 | Add them: read-only fields or endpoints under each screen's existing permission, tenant-scoped, test-first. Rows that need a whole new feature, a new stored field or an undefined rule (profile strength, presence, announcement icon, audit IP and before/after values, head-office flag, attendance locking) stay recorded |
| D-78 | Undecided rules behind UX rows. Recommended defaults: leave year = calendar year, as built (UX-A-024); warn on the leave overview when 25% or more of a branch is away on a day (UX-A-035); weekly timesheet target = the shift's weekly hours (UX-C-009); VPF off until payroll VPF is configured (UX-D-021); asset recovery from the final settlement as a manual deduction only (UX-E-110); payroll settings saved per section, as built (UX-D-026); ratings export under a new appraisals.export permission held by no role (UX-E-407); long leave = leave of 30 or more consecutive days (UX-A-033); asset request SLA = none shown until set in settings (UX-E-119) | UX refinement | UX-A-024, UX-A-033, UX-A-035, UX-C-009, UX-D-021, UX-D-026, UX-E-110, UX-E-119, UX-E-407 | Answered 2026-12-27 | Every recommended default: (1) leave year = calendar year, as built; (2) warn when 25% or more of a branch's active people are on approved leave on one day, editable in leave settings; (3) weekly target = scheduled hours from the shift, less holidays and approved leave; (4) VPF: the employee asks for a percentage of basic plus DA (0-100%), HR approves, payroll deducts from the next run, once a financial year (provisional, for the CA to confirm); (5) unreturned device listed on exit clearance, HR may add a recovery deduction by hand with a note, never automatic; (6) payroll settings saved per section, as built; (7) ratings export under a new appraisals.export permission held by no role, private audited CSV; (8) long leave = approved leave today within a stretch of 30+ consecutive days, editable; (9) asset request SLA 3 working days for repairs, 5 for replacements and new items, editable in asset settings, measured raised to closed |
| D-79 | New features and stored fields the design draws, recorded under D-77 and the 2026-12-26 table. Recommended default: keep them out of this refinement as a backlog, each its own feature with a requirement first: payslip email (UX-D-006), payslip templates (UX-D-027), scheduled report email (UX-D-032), compliance calendar (UX-D-038), API keys (UX-B-037), invite from Users and roles (UX-B-033), loaner requests (UX-E-114, UX-E-118), report requests and favourites (UX-E-414, UX-E-415), appraisal reminders (UX-E-406, UX-E-413), attendance policy document (UX-C-032), Remind (UX-C-030, UX-D-039), recruitment for Open roles (UX-B-026), head-office flag (UX-B-026), presence and profile strength (UX-B-016, UX-B-019), audit IP, result and before/after values (UX-B-041, UX-B-042), run reference and attendance lock (UX-D-023), announcement icon (UX-E-214), asset sort, group and card view (UX-E-104), bulk actions on employees (UX-B-013), a PDF font with the rupee sign and Indian scripts (UX-D-011), provider tile colour tokens (UX-B-038) | UX refinement | the rows named | Answered 2026-12-27 | Build them now, as part of this refinement: each a feature with its requirement, API, database changes, permissions and tests; any rule a feature needs is asked first |
| D-80 | Rules for the D-79 features | UX refinement | UX-B-013, UX-B-016, UX-B-019, UX-B-026, UX-B-037, UX-B-039, UX-B-040, UX-C-030, UX-D-006, UX-D-023, UX-D-038, UX-D-039, UX-E-008, UX-E-114, UX-E-118, UX-E-119, UX-E-406, UX-E-409, UX-E-413 | Answered 2026-12-27 | (1) Profile strength: equal-weight checklist (personal email, mobile, current address, emergency contact, bank account, PAN, Aadhaar consent, education, family, one document), shown to the person and records viewers with the missing items, list editable in records settings. (2) Presence: online if active in the last 5 minutes, shown only to those who may read the person, no last-seen. (3) Verified by HR: a records manager marks it (who and when, audited); an approved profile change, bank, PAN or address change clears it. (4) Sensitive data: audit reads by someone else of bank details, PAN, Aadhaar, salary, payslips and documents; these form the Sensitive data category and the Sensitive views count. (5) Recruitment: job openings only (title, department, branch, designation, positions, open/closed, target date) under a new recruitment.manage permission; branch cards count open positions. (6) API keys: no API key feature at all (owner, overriding an earlier answer); the tab is dropped. (7) Reminders: in-app and email, at most once a day per person per item, audited, only people the sender may act on. (8) Payslip Email to me: a sign-in link only, no attachment. (10) Compliance calendar: provisional statutory due dates with their source, editable and versioned by payroll managers, PT per state empty, .ics download. (11) Attendance lock: approving a payroll run locks that month's attendance for its people until HR unlocks (audited); runs get a reference like PR-2026-12-01. (12) Loaners: a toggle on repair requests; IT hands over an in-stock loaner device with a return-by date; Loaners out until returned, overdue flagged. (13) Bulk directory actions: all five with the design's rules (per person audited, effective-dated manager and branch, revoke only with an exit date, announce to the selected, document request; at most 200). (14) Self score: on the manager's scale at self-review submission, shown to the manager, never changes the rating |
| D-81 | Reports and payroll self-service | UX refinement | UX-E-414, UX-D-032, UX-D-014, UX-D-020 | Answered 2026-12-27 | Missing-report request opens a help desk ticket in a Reports category. Scheduled report email: weekly or monthly, link only, to the person who saved it. Salary advance: up to one month's last net pay, reason, 1-3 monthly recoveries, HR approves, paid outside payroll, recovered as a deduction like loans, one open at a time, limits editable in payroll settings. Form 16/130: an employee downloads their own certificate once payroll issues it (audited); drafts are never shown |
| D-82 | On duty, early departures and the attendance policy | UX refinement | UX-A-034, UX-C-032 | Answered 2026-12-27 | On-duty requests (day or part day, place, reason; manager approves as for WFH; approved on-duty counts as present). Early departures: last check-out today before the shift's end less its existing early-going grace. Attendance policy: HR picks a published policy as the attendance policy; the attendance page links it (HTML and PDF) |

- **D-83 PDF font (UX-D-011), 2026-12-28:** owner chose "Yes, Inter (Recommended)": download Inter (SIL OFL) from its official release (github.com/rsms/inter) and embed it in the API for PDFs, so ₹ prints and PDFs match the screens. Indian-script names are not covered by Inter and wait for a later font (not chosen now).
