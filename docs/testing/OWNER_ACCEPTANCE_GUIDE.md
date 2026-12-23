# Owner acceptance guide

- **Purpose:** the owner's comprehensive manual acceptance test of ACUBE HRMS, module by module.
- **Replaces:** [the manual test checklist of 2026-12-12](MANUAL_TEST_CHECKLIST.md), which predates most modules.
- **Data:** the demo. [The demo guide](../demo/DEMO_GUIDE.md) lists every account, and [LOCAL_DEMO.md](../development/LOCAL_DEMO.md) covers start-up and troubleshooting.
- **What it is not:** a compliance sign-off. Every statutory rate, ceiling, threshold and output is a **provisional default**, recorded with its source in `.project/BUSINESS_RULE_DECISIONS.md`. Approving those values is a separate owner decision.

## How to run it

1. Run `pnpm demo` at the repository root and wait for "Demo ready". Open <http://localhost:3000> in Chrome or Edge.
2. Every account's password is `Correct-Horse-Battery-9`.
3. Use a private window for a second person, so two sessions can run side by side.
4. Each account allows 10 sign-ins in 15 minutes. If one is refused as "too many attempts", wait.
5. The demo database is new at every start and dropped on Ctrl+C. To repeat a case that changes data, restart the demo.
6. Tick each case: **Pass**, or **Fail** with a short note (what you did, what you saw, the screen size and theme). A failure with a screenshot is the most useful report.

Unless a case names another person, sign in as **Asha** (`asha@tenant-a.example`).

Cross-cutting checks apply to every screen. Do them on at least a phone width (or a narrow window), a tablet width and a desktop, in light and dark themes. They are in [section 20](#20-cross-cutting-checks).

## 1. Sign-in and account security

- [ ] **AT-001** Sign in with an email, then sign out, then sign in with the employee ID `ATS-000001`. *Expect:* both work and land on the dashboard.
- [ ] **AT-002** Sign in with a wrong password. *Expect:* one generic message, which does not say whether the account exists.
- [ ] **AT-003** Forgot password: request a reset for Asha. *Expect:* the reset link appears in the demo terminal (marked `>>> [demo email]`). It sets a new password and works once.
- [ ] **AT-004** Accept an invitation: open the `chitra@tenant-a.example` link from the terminal in a private window and set a password. *Expect:* you are signed in as Chitra C. Opening the link again is refused.
- [ ] **AT-005** My profile › Security: turn on two-step verification with an authenticator app, save the recovery codes, then sign out and in. *Expect:* the code step appears, and "Trust this browser" skips it next time.
- [ ] **AT-006** My profile › Security: sign in from a private window, then sign that session out from the first. *Expect:* the private window is signed out at its next action.
- [ ] **AT-007** Change your password. *Expect:* your other sessions end, and the old password no longer works.
- [ ] **AT-008** Sign in as the company owner `owner@tenant-a.example`. *Expect:* two-step enrolment is required before anything else.
- [ ] **AT-009** "Continue with Google" opens the local **test** sign-in provider, never Google. Link it first from My profile › Security. *Expect:* an unlinked email gets the generic error, and nothing is created from an email or a domain.

## 2. Dashboard and notifications

- [ ] **AT-010** The dashboard. *Expect:* a greeting, the leave balance, this week's hours, Check in or Check out, the next holiday, recent requests and notifications. Each card loads on its own.
- [ ] **AT-011** The bell. *Expect:* the unread count, a mix of leave, payroll, asset, announcement and help desk notices, and mark-as-read.
- [ ] **AT-012** My profile › Notifications: turn an email category off. *Expect:* the change is saved, and security notices cannot be turned off.

## 3. Organisation

- [ ] **AT-020** Organisation › Structure: add, rename and deactivate a branch, a department (with a sub-department) and a designation. *Expect:* a duplicate name or code is refused on its field.
- [ ] **AT-021** Organisation › Holiday calendar, 2027 draft: add a holiday. Then **Edit** it (change its name and date) and **Remove** another after confirming. Then publish. *Expect:* a date outside 2027 or a second holiday on the same date is refused. After publishing, no Add, Edit or Remove remains.
- [ ] **AT-022** Holidays (any employee): **Add to calendar**. *Expect:* `Holidays_2026.ics` downloads and imports into Outlook or Google Calendar as all-day events.
- [ ] **AT-023** Administration › Settings › Organisation: the legal details. *Expect:* fictional values; the labour welfare fund and shops registrations show "Not set".
- [ ] **AT-024** Administration › Settings: security settings within the approved limits, notification settings, data retention (every category "Keep") and email templates.
- [ ] **AT-025** Administration › Integrations. *Expect:* each integration in its true state. Email sending is **off**: leave it off.

## 4. Users, roles and security requests

- [ ] **AT-030** Users & roles › People: search, filter by status, and open a person. *Expect:* their grants, and what those add up to by branch.
- [ ] **AT-031** Grant Project manager to someone for chosen branches. *Expect:* it is granted at once. Granting HR is refused: Asha may not assign HR's sensitive permissions.
- [ ] **AT-032** Revoke a grant, and sign a person out everywhere. *Expect:* you cannot change your own access.
- [ ] **AT-033** Disable a person's sign-in with a reason, then Enable it. *Expect:* for a protected account (an HR holder), enabling becomes a request for a second administrator.
- [ ] **AT-034** Users & roles › Signed in now. *Expect:* everyone's live sessions; "Sign out" ends one person's sessions.
- [ ] **AT-035** Users & roles › Roles: holder counts ("3 people", "nobody yet"). **Edit permissions** on Project manager: remove one permission and save. *Expect:* it applies at once and the version goes up. You cannot edit a role you hold.
- [ ] **AT-036** Edit Project manager to add `employees.records.view`. *Expect:* refused with "The role holds a permission you may not assign", because Asha's demo role may not assign it. (An administrator who may assign a sensitive permission files a request for a second administrator instead.)
- [ ] **AT-037** As **Kavitha Rao** (authenticator key in the demo guide): Security requests. Review, then approve the owner's request for HR for Meena, or reject it with a reason. *Expect:* Asha sees the request but cannot decide it. Kavitha cannot decide a request she filed or one about herself.
- [ ] **AT-039** (Do this last in a session: it signs you out too.) Users & roles › Signed in now › **Sign everyone out**. *Expect:* it asks first and says it includes you; afterwards it reports how many people were signed out and how many were skipped (people holding access you may not remove, such as the company owner), with "Sign in again". Other browsers are signed out at their next action.
- [ ] **AT-038** Audit log: filter by action, record type and dates; open an event. *Expect:* every change in this guide appears, with no personal data in the details.

## 5. Employees and self-service

- [ ] **AT-040** People › Employees: filter by status, branch and department; search by name or ID; sort. *Expect:* long and Tamil names stay readable.
- [ ] **AT-041** Add employee. *Expect:* the next employee ID is issued on save.
- [ ] **AT-042** Open a person: edit details; Change position from a later date. *Expect:* an earlier date is refused, and the position history shows both.
- [ ] **AT-043** A person's Bank & IDs: add an account (the number is typed twice), then **Make primary**, **Mark verified** and **Close** with a reason. *Expect:* only the last four digits show; the primary account cannot be closed; a closed account sorts last and cannot change. On your own record, all of these are refused.
- [ ] **AT-044** Aadhaar (People › Aadhaar): record the last four digits with consent. *Expect:* consent is required, only 4 digits are accepted, and the full number is never asked for.
- [ ] **AT-045** Send invitation. *Expect:* the link is printed in the terminal; a person without a work email is refused.
- [ ] **AT-046** As Arjun: My profile. Ask for a bank or PAN change. As **Priya**: approve it. *Expect:* the change applies only on approval, and Arjun is notified.
- [ ] **AT-047** As Arjun: My profile › Documents. Upload a document. As **Priya**: verify it, or reject it with a reason.

## 6. Leave and work from home (provisional rules)

- [ ] **AT-050** As Arjun: Leave › Apply. *Expect:* a live day count without weekly offs or holidays; half days on the first and last day.
- [ ] **AT-051** As Asha: Team › Approvals. Approve Arjun's request and reject Meena's with a reason. *Expect:* both are notified; the balance changes on approval.
- [ ] **AT-052** As **Priya**: decide Asha's pending sick leave. *Expect:* Asha cannot decide her own.
- [ ] **AT-053** Work from home: ask for more than 4 days in a month. *Expect:* it is refused (the cap is 4).
- [ ] **AT-054** As **Priya**: Team › Leave. *Expect:* "Who's away this week", with a dot per person per day, then away today, coming up, and work from home.
- [ ] **AT-055** People › Leave policy: the types, weekly offs, the work-from-home cap. Run the **2025 year close** preview, then close it. *Expect:* carry-forward and lapse per person. The close cannot be undone in this run.
- [ ] **AT-056** A person's Leave tab: Adjust balance with a reason. *Expect:* never your own.
- [ ] **AT-057** As Priya: delegation (Team › Approvals). Cancel her delegation to Asha or add one.

## 7. Attendance and shifts (provisional rules)

- [ ] **AT-060** Attendance: Check in, then Check out. *Expect:* the calendar marks weekends, holidays and leave; late check-ins are marked for shift workers.
- [ ] **AT-061** Request a correction for a past day. As the manager: approve it.
- [ ] **AT-062** People › Attendance corrections › Flags: confirm Farhan's half day as loss of pay, and dismiss Meena's "Absent?" day with a reason. *Expect:* you cannot decide your own flag.
- [ ] **AT-064** For a day confirmed as loss of pay in an open month: the person requests a correction, and the manager approves it. *Expect:* the flag goes back to HR (or disappears if the corrected day no longer qualifies), and payroll stops counting it (IMP-227).
- [ ] **AT-063** Attendance settings and shifts: the "General (9 to 6)" shift.

## 8. Timesheets and projects (provisional rules)

- [ ] **AT-070** Timesheets: add an entry (client, project, optional Jira reference, title, hours); Submit week. *Expect:* each day's total; more than 10 hours asks for a note.
- [ ] **AT-071** Copy last week into an empty week.
- [ ] **AT-072** Team › Timesheets: approve Arjun's week; reject one with a reason.
- [ ] **AT-073** Projects: open a project; add an assignment and a rate. *Expect:* billable work without a rate is flagged.
- [ ] **AT-074** Team › Resources (resource planner) and the PM dashboard.
- [ ] **AT-075** Timesheet settings: change the note threshold. *Expect:* the change applies from next Monday, as shown.

## 9. Assets and accessories

- [ ] **AT-080** As Arjun: My assets. Acknowledge his laptop; report a problem; Ask IT for something.
- [ ] **AT-081** Operations › Assets: add a device, Hand over (not to yourself), Record return. *Expect:* a lost device must be retired.
- [ ] **AT-082** Asset requests: approve Arjun's repair, then move it to the vendor, ready and closed.
- [ ] **AT-083** Accessories: the low-stock headset; issue one; record a damaged return with a note.

## 10. Onboarding

- [ ] **AT-090** People › Onboarding (as **Priya**): the joiners at each stage. Advance one, send a reminder, withdraw one with a reason.
- [ ] **AT-091** As a joiner (link in the terminal): the onboarding checklist. Complete an item; as HR, verify it.
- [ ] **AT-092** As **Suresh**: the onboarding IT items.

## 11. Exits and final settlement (provisional rules)

- [ ] **AT-100** As Meena: her pending resignation (My profile › Separation). As **Priya**: accept it.
- [ ] **AT-101** People › Exits: clearance per department; Suresh's IT clearance; the exit interview.
- [ ] **AT-102** Payroll › Settlements: a final settlement's computation, with gratuity where eligible. *Expect:* every statutory value is marked provisional.

## 12. Help desk

- [ ] **AT-110** As Arjun: Help desk. Ask a question with an attachment.
- [ ] **AT-111** As **Suresh**: the IT queue. Take the ticket, reply, resolve. As Arjun: reopen it.
- [ ] **AT-112** As **Lakshmi**: the payroll queue. *Expect:* Suresh cannot see payroll tickets, nor Lakshmi IT tickets.

## 13. Announcements and policies

- [ ] **AT-120** As **Priya**: HR › Announcements. Draft, schedule and publish one for a branch; pin one. *Expect:* only that branch's people see it.
- [ ] **AT-121** As Arjun: Announcements and Policies. Read the handbook's second edition and acknowledge it.
- [ ] **AT-122** As **Priya**: HR › Policies. The acknowledgement progress; publish a new edition; send a reminder.

## 14. Payroll (provisional statutory defaults)

- [ ] **AT-130** Payroll runs: September 2026, Asha's line. *Expect:* PF wages in two parts (EPF wages 19,667; EPS base ₹15,000) because the ceiling changed on 17 September.
- [ ] **AT-131** December: computed by Asha. As **Lakshmi**: approve it. *Expect:* Asha cannot approve her own run.
- [ ] **AT-132** A paid run: the register, variance, statutory dues and bank advice; download the ECR, ESI and PT files. *Expect:* each file is marked "VERIFY BEFORE FILING".
- [ ] **AT-133** Payroll settings: pay cycle, salary template, statutory outputs, loans and claims. Change one. *Expect:* each change is versioned.
- [ ] **AT-134** Salary structures; a person's salary. *Expect:* nobody records their own salary.
- [ ] **AT-135** As Arjun: Payslips. Open November and Download PDF. *Expect:* the fictional legal details on the payslip.
- [ ] **AT-136** Payroll reports: the salary register, cost by department, salary structure, year to date and gratuity liability.
- [ ] **AT-137** An off-cycle run (a bonus) in a month whose monthly run is approved. Compute it; change the default tax regime in Payroll settings; compute it again. *Expect:* the TDS does not change, because a closed month keeps the settings it closed under (IMP-226).

## 15. Tax declarations, loans and reimbursements (provisional)

- [ ] **AT-140** As Arjun: Payroll › Tax declaration. Choose a regime, declare, upload a proof. *Expect:* the estimate updates.
- [ ] **AT-141** Payroll › Proofs: verify a proof; reject one with a reason.
- [ ] **AT-142** As Arjun: Loans. Request an advance. *Expect:* a personal loan is not available, because Loans settings turn personal loans off. As payroll: approve the advance.
- [ ] **AT-143** As Arjun: Reimbursements. Claim conveyance with a bill. As Asha (the manager), then payroll: approve and verify it.

## 16. Appraisals

- [ ] **AT-150** As Arjun: Appraisals. Write a self-review.
- [ ] **AT-151** As **Priya**: Team reviews. Rate Asha.
- [ ] **AT-152** People › Appraisals: Asha's own appraisal is at HR review. *Expect:* she can never sign off her own.

## 17. Reports

- [ ] **AT-160** Insights › Reports: headcount, joiners and leavers, leave, attendance and timesheet hours. Change the filters; Export CSV.
- [ ] **AT-161** Saved reports: run "Headcount this month". *Expect:* its monthly schedule to Priya **waits**, because email sending is off.

## 18. Data retention and erasure

- [ ] **AT-170** People › Data erasure: Lalitha's pending request. Open the preview. *Expect:* contact details are erased and statutory records kept. Asha cannot decide it.
- [ ] **AT-171** As **Priya**: approve it. *Expect:* the data is erased at once.

## 19. Platform administration and tenant isolation

- [ ] **AT-180** At `/platform/sign-in`, as Ravi (authenticator key in LOCAL_DEMO.md): Overview, Companies, Audit log. *Expect:* counts per company, never a person's name or email.
- [ ] **AT-181** Create a company (its first admin's invitation prints in the terminal). Reactivate Banyan Retail with a reason, then suspend it again. *Expect:* a suspended company's people cannot sign in.
- [ ] **AT-182** As Nila: enrol with the one-time code.
- [ ] **AT-183** As **Bala** (`bala@tenant-b.example`): browse every menu. *Expect:* no Acubetech person, holiday, request or file appears anywhere.
- [ ] **AT-184** Paste an Acubetech record's address (for example an employee page URL) into Bala's browser. *Expect:* "not found".

## 20. Cross-cutting checks

- [ ] **AT-190** Phone width: every page fits with no sideways scrolling; tables become cards or scroll inside their frame.
- [ ] **AT-191** Dark theme: text is readable everywhere, including charts, status pills and dialogs.
- [ ] **AT-192** Keyboard only: every action can be reached with Tab and used with Enter or Space; focus is always visible; dialogs keep focus inside and return it on close.
- [ ] **AT-193** 200% zoom: no content is cut off.
- [ ] **AT-194** A screen reader (NVDA or Narrator) on three pages of your choice: headings, labels and status messages are announced.
- [ ] **AT-195** Menus: each person sees only what their permissions allow (compare Arjun, Suresh, Lakshmi and Asha).
- [ ] **AT-196** Dates show as "Monday, 26 January 2026" style, money as ₹ with Indian grouping (₹1,23,456.00), and times in India time.

## 21. Built since 19 December (the zero-open-items work)

These cases cover the owner decisions D-01 to D-39 and the units built on them (`.project/implementation/ZERO_OPEN_BACKLOG.md`). The values they use are still provisional defaults.

**Sign-in, accounts and safeguards**

- [ ] **AT-201** Ask for a password reset for Asha four times within an hour. *Expect:* the screen answers the same way every time, so it never says whether the account exists, but the demo terminal shows only the first three links (D-39).
- [ ] **AT-202** As Asha, open Admin › Integrations › Google sign-in and add a company domain. *Expect:* `gmail.com` is refused, and the domain list starts empty (D-36b).
- [ ] **AT-203** As Kavitha, use Users & roles › a user › Recover: change the sign-in email, or reset the authenticator. *Expect:* each needs a reason and is audited (D-03).
- [ ] **AT-204** Disable a person's sign-in. *Expect:* a reason from a fixed list is required and appears in the audit log (D-06).
- [ ] **AT-205** Create a custom role with a sensitive permission and grant it. *Expect:* the grant waits for a second administrator's approval (D-02b).
- [ ] **AT-206** Accept an invitation (AT-004) as an ordinary employee. *Expect:* "Get ready for day one" opens with five steps; About you, Bank and IDs and Documents can each be filled in or left for later. A privileged invitee sets up two-step first (Z-51f).

**Exports, alerts and the audit log**

- [ ] **AT-207** On Reports, export a report as CSV, Excel and PDF. *Expect:* each is made by the server under your access, and appears in the audit log (D-08, D-24).
- [ ] **AT-208** On the audit log, start an export of a date range. *Expect:* a background job makes the file, and its start and download are audited (D-08). The demo runs no worker, so it stays queued there; the Go tests cover the job.
- [ ] **AT-209** As a platform administrator, open the platform console. *Expect:* security alerts are counted and listed; a deleted file the cleanup could not remove would show as an operations alert (Z-91a).

**Policy settings dated ahead**

- [ ] **AT-210** On Reimbursements › Settings (or Leave policy, Timesheets, Payroll, Statutory outputs, Attendance shifts), choose "Apply from" a later date and save. *Expect:* the screen says it is scheduled; Policy settings › Dated ahead lists it and can cancel it; on the day, the worker applies it as the next version, or blocks it with a reason (Z-52).

**Companies, trials and seats (platform)**

- [ ] **AT-211** As a platform administrator, set a company's trial end and seat limit with a reason. *Expect:* the company's admins see the trial banner; at the seat limit, adding an employee is refused on every path; past the trial and grace, the company is read-only (D-33).

**Payroll and statutory (provisional)**

- [ ] **AT-212** Open Payroll settings › Statutory rules. *Expect:* every rate, ceiling and threshold is editable, versioned and shows its source; an adviser can confirm and lock a value (D-10).
- [ ] **AT-213** Import year-to-date pay and tax figures from CSV, with a dry run. *Expect:* errors are listed by row before anything is saved; the figures count in later runs and the Form 130 draft (D-37).
- [ ] **AT-214** Raise and approve a loan, then run payroll. *Expect:* the reducing-balance instalment is recovered, and a leaver's balance goes to the settlement (D-17).
- [ ] **AT-215** Approve a settlement. *Expect:* each line is explained, the legal due date is shown, the letters print on the letterhead, and the former employee can open their own documents read-only for 12 months (D-14).

**People, attendance, leave and claims**

- [ ] **AT-216** As Priya, open the team pages (people, attendance, leave). *Expect:* only her direct reports, with their attendance counts and open flags (D-01).
- [ ] **AT-217** Turn a branch's geofence on, then check in from the dashboard. *Expect:* the Today card names the branch and says "In geofence" or "Outside the office" (D-22, Z-51g).
- [ ] **AT-218** Submit a claim above a per-km limit. *Expect:* it is flagged; the excess needs the manager's and payroll's approval with a reason; payroll can send a claim back with a note (D-18).
- [ ] **AT-219** Import opening leave balances from CSV. *Expect:* a dry run first; balances then show on My leave (D-37, D-20).

**People overview (HR dashboard)**

- [ ] **AT-220** As Asha, open People overview. *Expect:* headcount and 12-month attrition compared with last month; branch statistics with each branch's attrition; recent employee activity from the audit log, which only audit.view holders see (Z-51h to Z-51j).

**Help desk, assets, policies and appraisals**

- [ ] **AT-221** Attach a file to a help desk ticket, add an internal note as a handler, then resolve it and rate it as the requester. *Expect:* the requester never sees the note and can rate only once (Z-44).
- [ ] **AT-222** Publish a policy to one branch's audience with a due date. *Expect:* only that audience is asked to acknowledge; reminders and overdue notices go out; a locked policy cannot be republished (D-29).
- [ ] **AT-223** Start an appraisal cycle. *Expect:* people with under 90 days' service are left out, and joiners and leavers follow the seven rules (D-31).

## Known limitations to keep in mind

Some things are deliberately not built or need an owner decision. They are listed in `.project/implementation/KNOWN_LIMITATIONS.md`. The ones you are most likely to notice:

- Email is never sent (the demo prints mail to its terminal).
- Reminders and escalations need the background worker, which the demo does not run.
- There is no production deployment.
- Holiday types and optional holidays (KL-71) and team-scoped roles (KL-80) wait for your policy.
- Statutory values are provisional until you approve them.
