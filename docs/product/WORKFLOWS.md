# Workflows

- **Status:** Approved by the project owner as the requirements baseline, 2026-12-05 (Gate 2). Individual items keep their own status.
- **Date:** 2026-12-05
- **Related:** [PRD](PRD.md), [role and permission matrix](ROLE_PERMISSION_MATRIX.md), [decision register](../../.project/BUSINESS_RULE_DECISIONS.md)

Each workflow lists actors, preconditions, the main path, alternate and failure paths, validation, audit and notifications. Steps are taken from the design's navigation flows (`docs/reference/design/05-interactions/navigation-flows.md`) and module specs unless marked `RECOMMENDATION`. Where a value or rule is unapproved, the step names the decision that must supply it. No workflow invents a business rule.

Rules for every workflow:

- The backend checks authentication, tenant, role, branch scope and record ownership at each step.
- Every state change writes an audit entry (actor, time, IP, action, before and after).
- Actions are idempotent: a double click or retry never creates a second record or decision.
- Submitted and approved records are read-only; changes after approval go through a new request.

## Foundation

### WF-01 Create an organization

- **Actors:** platform administrator.
- **Preconditions:** signed in with `platform_admin`.
- **Main path:** Companies → Add company → name, employee ID prefix, city, licences, first org admin email, trial → save → the organization is created with default roles and settings → the first org admin is invited (WF-02).
- **Alternate:** suspend or reactivate later. Suspension ends that tenant's sessions and blocks sign-in; data is kept.
- **Failure:** a prefix already used by another organization is refused, because prefixes are unique across the platform (`BR-AUTH-004`, approved 2026-12-05). A duplicate organization name gets a warning. Invalid email is refused.
- **Validation:** prefix letters only, length per `BR-HR-001`; licence count ≥ 0.
- **Notifications:** invitation email to the first org admin.
- **Requirements:** PLAT-001, PLAT-002, PLAT-003, PLAT-004. **Decisions:** `BR-PLAT-001` (trial and licence rules).

### WF-02 Provision a user and invite

- **Actors:** HR or org admin; the invited person.
- **Preconditions:** the inviter has provisioning permission in the tenant. The person has no account in any organization (AUTH-001).
- **Main path:** create the employee record (WF-04 issues the employee ID) → the system creates a user in the same tenant and sends a single-use, expiring invitation → the person opens the link → sets a password (policy `BR-SEC-001`) or links Google → lands on the portal.
- **Alternate:** re-send the invitation, which invalidates the earlier link. Revoke an unaccepted invitation.
- **Failure:** expired, used or revoked link → clear message and "ask HR to resend". Email already belongs to a user in another organization → refused without saying which organization.
- **Validation:** email format; work email domain where the organization requires it.
- **Audit:** provisioned, invited, re-sent, revoked, accepted.
- **Notifications:** invitation email; HR sees acceptance.
- **Requirements:** HR-005, AUTH-001, AUTH-003, AUTH-010.

### WF-03 Sign in with Google

- **Actors:** a provisioned user.
- **Main path:** Sign in → Continue with Google → Google authenticates → callback with code, state and nonce → the backend validates them, checks the email is verified, finds the linked identity or an active user with that verified email in a provisioned state → creates a new session → portal.
- **Alternate:** a Google identity is linked only through a valid invitation link or from an already signed-in session (`BR-AUTH-003`, approved 2026-12-05). A matching email alone never links or creates an account.
- **Failure:** unverified email, no provisioned account, disabled account or suspended organization → refused with a generic message, nothing created. Invalid, expired or replayed state or nonce → refused and logged.
- **Audit:** sign-in success and failure with reason category (never tokens).
- **Requirements:** AUTH-002, AUTH-003, AUTH-012.

### WF-04 Sign in with email or employee ID and password

- **Main path:** enter email or employee ID, and password → the backend resolves either identifier to the same account, without any company chosen by the client; identifiers are unique across the platform (`BR-AUTH-004`) → verifies the hash → (two-step verification if enrolled or required) → new session → portal.
- **Failure:** wrong identifier or password → one generic error. Repeated failures → lockout per `BR-SEC-001`, with retry time. Disabled account or suspended organization → refused.
- **Validation:** identifier trimmed and matched case-insensitively.
- **Audit:** success, failure, lockout.
- **Notifications:** optional new-device alert (`RECOMMENDATION`).
- **Requirements:** AUTH-004 to AUTH-008, AUTH-011, AUTH-012, AUTH-016.

### WF-05 Recover an account

- **Main path:** Forgot password → enter email or employee ID → the same response is shown whether or not the account exists → a one-time code goes to the registered email → enter the code (attempt limit per `BR-SEC-001`) → set a new password with the strength meter → all other sessions end → done.
- **Failure:** wrong or expired code → attempts left shown; after the limit, a temporary lock.
- **Audit and notifications:** reset requested, completed; a "your password was changed" email.
- **Requirements:** AUTH-009.

### WF-06 Generate an employee ID

- **Trigger:** an employee record is created (WF-02, WF-08).
- **Main path:** inside the same database transaction, take the next number from the tenant's sequence → format with the tenant prefix and approved width → save with a uniqueness guarantee per tenant.
- **Failure:** a conflict under concurrency retries safely; it never produces a duplicate. A failed transaction may leave a gap; numbers are never reused.
- **Requirements:** HR-002, HR-003. **Decisions:** `BR-HR-001` (width, start, prefix changes, legacy codes).

### WF-07 Disable sign-in or deactivate

- **Actors:** org admin or HR; the system on the last working day.
- **Main path:** Disable sign-in → all the user's sessions end → password and Google sign-in are refused → records remain for authorized roles.
- **Alternate:** re-enable restores access.
- **Requirements:** AUTH-013, HR-010.

### WF-08 Multi-role portal and navigation

- **Actors:** any user, often with several roles (for example employee, people manager and HR).
- **Main path:** sign in → land on the employee portal (`/`) → the menu shows the union of permitted sections (My workspace, My records, Support, then Team, People, Payroll, Operations, Platform as roles allow) → admin users choose a branch scope in the sidebar footer.
- **Failure:** a direct URL or API call without permission → 403 page; another tenant's record → 404 or 403.
- **Requirements:** RBAC-001 to RBAC-006, PORT-001, ORG-008.

## HR

### WF-09 Onboard a new joiner

- **Actors:** HR; the new joiner; IT.
- **Main path:** Onboarding → Add new joiner (name, email, position, joining date, branch, manager) → employee ID issued (WF-06), invitation sent (WF-02) → checklist items are completed by the joiner and HR (documents, bank and PAN, emergency contact, IT assets, buddy) → stages move: offer accepted, documents, IT setup, joined.
- **Blocked parts:** CTC with template range hint, PF Form 11, nominations rules, tax regime and previous employer salary depend on `BR-PAY-001`, `BR-PAY-002` and `BR-TAX-001`.
- **Validation:** form rules from `form-validation.md` (PAN, IFSC, bank account entered twice, Aadhaar checksum).
- **Notifications:** joiner invitation; HR reminders for overdue items (`RECOMMENDATION`).
- **Requirements:** HR-005, HR-006, HR-007.

### WF-10 Change own bank or identity details

- **Main path:** My profile → Edit → submit → the change waits for approval (route per `BR-APR-001`) → approved change takes effect, old value kept in history.
- **Failure:** invalid format → inline error; rejection → reason shown.
- **Audit:** before and after values, masked in the UI.
- **Requirements:** HR-008, HR-009.

### WF-11 Publish the holiday calendar

- **Main path:** HR → Holiday calendar → choose a year → enter holidays per branch as Draft → Publish → employees see the year and are notified.
- **Rules:** draft years are never visible to non-HR users; past years are read-only.
- **Requirements:** HR-015, PORT-003.

### WF-12 Record an exit

- **Main path:** Exits → record separation (type, last working day) → clearance by IT (asset returns), Admin, Finance and manager → exit interview → access ends on the last working day (WF-07).
- **Blocked parts:** notice rules, settlement and gratuity (`BR-EXT-001`, `BR-GRT-001`, payroll entries).
- **Requirements:** HR-010, HR-011, AST-004.

## Requests and approvals

### WF-13 Approve or reject a request

- **Actors:** the approver for the current step; the requester.
- **Main path:** a request is submitted → the engine creates its route (`BR-APR-001`) → the current approver sees it in the Approvals inbox with context → Approve, or Reject with a reason → the next step starts or the request completes → the requester is notified.
- **Alternate:** bulk approve shows the selected items and counts before confirming. A delegate acts during the delegation period, recorded "on behalf of". Overdue requests are flagged and a reminder is sent (period per `BR-APR-001`).
- **Failure:** reject without reason → refused. Two approvers act at once → one decision wins, the other sees "already decided". A requester can never approve their own request.
- **Requirements:** APR-001 to APR-006.

### WF-14 Check in and check out

- **Actors:** employee; approver for remote check-in and corrections.
- **Main path:** Today card → Check in → location compared with the branch geofence → punch recorded with source and time → later Check out.
- **Alternate:** outside the geofence → "Check in remotely", which needs WFH approval. Biometric punches arrive from devices if that integration is approved (`BR-INT-001`).
- **Failure:** double click → one punch. No location permission → the approved fallback (`BR-ATT-001`). Holiday or weekend → "No shift today".
- **Correction path:** Attendance → Request correction (date, times in 15-minute steps, reason) → approval (route conflict X-16) → the day updates and original punches stay in history.
- **Blocked parts:** shift times, grace, half day, late marks, geofence radius, WFH limits (`BR-ATT-001`); location consent and retention (`BR-DATA-001`).
- **Requirements:** ATT-001 to ATT-007.

### WF-15 Apply for leave

- **Main path:** Request leave → type, dates, half days, reason, attachment where required → live count of days used and left, excluding weekends and the branch's published holidays → submit → approval (WF-13) → the balance ledger updates → notifications.
- **Alternate:** withdraw while pending. HR adjusts a balance with a reason.
- **Failure:** overlapping dates, a request beyond the balance (rule per `BR-LVE-001`; conflict X-17), missing required attachment → refused with a message saying how to fix it.
- **Blocked parts:** leave types, entitlements, accrual, carry-forward, certificates, compensatory off (`BR-LVE-001`); statutory leave (`BR-LVE-002`).
- **Requirements:** LVE-001 to LVE-007.

## Projects and timesheets

### WF-16 Assign an employee to a project

- **Actors:** project manager or IT admin.
- **Main path:** Clients & projects → Assignments → Assign (employee, project, role, allocation %, from, to) → the project appears in the employee's My projects and timesheet list.
- **Alternate:** End assignment → entries after the end date are refused.
- **Validation:** dates valid; allocation over 100% across projects is flagged, not blocked (`RECOMMENDATION`).
- **Requirements:** PRJ-001 to PRJ-006.

### WF-17 Log and submit a timesheet

- **Daily:** Timesheets → choose a day → Add entry: client, then assigned project, optional Jira key (text only), title, estimated and actual hours → autosave as draft.
- **Weekly:** Submit week → confirmation shows per-day totals and zero-hour days → status Awaiting approval → approver reviews the week (approver conflict X-18) → Approve locks the week, or Reject with a reason returns it to draft with the reason shown.
- **Alternate:** Copy last week. Reopen an approved week (by the manager, per `BR-TIM-001`).
- **Failure:** hours not in 0.25 steps, over the daily limit (`BR-TIM-001`), project not assigned, entry after an assignment ended → refused with a clear message.
- **Requirements:** TIME-001 to TIME-008.

## Assets

### WF-18 Request, assign, acknowledge, transfer and return an asset

- **Request:** My assets → New request or repair/replacement (reason, urgency, photo) → approval route (`BR-AST-001`, `BR-APR-001`).
- **Assign:** IT → Assign → choose an in-stock asset → record condition → the employee acknowledges custody digitally.
- **Transfer:** IT → Transfer → new holder acknowledges.
- **Return:** IT → Return → record condition → status In stock or Repair.
- **Failure:** assigning an asset already held → refused. Acknowledgement not given within a period → reminder (`RECOMMENDATION`).
- **Blocked parts:** loss and damage recovery (`BR-AST-001`).
- **Requirements:** AST-001 to AST-006.

## Payroll family (blocked)

These flows are recorded so that the design is not lost. **None is built until the listed decisions are approved by a qualified CA or payroll specialist and the owner.** Prototype values must not be used.

### WF-19 Payroll preview, approval, lock and payslips

- **Actors:** payroll; finance sign-off; employees.
- **Path (design):** Payroll runs → inputs (attendance, loss of pay, variable pay, arrears, holds) → compute → statutory (EPF, ESI, PT, TDS) → review exceptions (missing bank or PAN, LOP, joiners, holds, pending proofs, claims, loans) → Approve run (locks the month) → bank advice, journal and payslips → employees notified.
- **Rules needed:** `BR-PAY-001`, `BR-PAY-002`, `BR-PAY-003`, `BR-TAX-001`, `BR-TAX-002`, `BR-APR-001` (who approves and who can unlock).
- **Failure (design):** an export that fails says nothing was exported and offers retry, never duplicating a payment file.
- **Requirements:** PAY-001 to PAY-013.

### WF-20 Tax declaration and proofs

- **Path (design):** My payroll → Tax declaration → choose regime (estimate shown) → declare sections → submit → in the proof window, upload proofs per item → payroll verifies, partially verifies or rejects with a reason → the declaration locks when the window closes.
- **Rules needed:** `BR-TAX-001`, `BR-TAX-002`.
- **Requirements:** TAX-001 to TAX-003.

### WF-21 Loan or advance

- **Path (design):** Loans → Request (type, amount, months, reason, attachment) → approval (manager, then payroll per the design) → recovery schedule feeds payroll → foreclosure possible.
- **Rules needed:** `BR-LOAN-001`, `BR-TAX-002`, `BR-APR-001`.
- **Requirements:** LOAN-001 to LOAN-003.

## Cross-cutting

### WF-22 Notifications

- **Trigger:** an event in scope (approval assigned, decision made, holiday calendar published, asset assigned and so on).
- **Main path:** the event is stored with the business change in one transaction → one in-app notification per recipient → if the user's preferences allow, an email is queued and delivered through the email provider adapter → the bell and page show it with a deep link → opening it re-checks authorization.
- **Failure:** email delivery fails → retried with backoff, then marked failed and visible to the org admin; never sent twice.
- **Requirements:** NOTIF-001 to NOTIF-005.

### WF-23 Audit

- **Main path:** every state change, sign-in event, permission change, reveal and export appends an audit entry → org admins (and HR for HR scope) filter by module, actor and date and export → the export itself is audited.
- **Rules:** entries are append-only and tenant-scoped; retention per `BR-DATA-001`.
- **Requirements:** AUD-001, AUD-002, RPT-004.
