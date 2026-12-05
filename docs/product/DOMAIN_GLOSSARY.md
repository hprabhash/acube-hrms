# Domain Glossary

- **Status:** Approved by the project owner as the requirements baseline, 2026-12-05 (Gate 2). Individual items keep their own status.
- **Date:** 2026-12-05
- **Rule:** use these terms in code, API, database and UI text. Source terms from the design are kept; where code needs a different name, both are listed.

Statutory terms are described, not defined legally. Their rules are unconfirmed (see [assumptions and open questions](../../.project/ASSUMPTIONS_AND_OPEN_QUESTIONS.md), section 3).

## Platform, tenancy and identity

| Term                       | Meaning                                                                                                                                                                                              | Code name            |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Platform                   | The ACUBE HRMS SaaS as a whole, operated by platform administrators                                                                                                                                  | `platform`           |
| Organization (tenant)      | One customer company. All its data is isolated from other organizations. The design calls it "company".                                                                                              | `organization`       |
| Company                    | The design's word for an organization. In requirements it means a customer company. Not the SaaS product.                                                                                            | `organization`       |
| Tenant isolation           | The backend guarantee that one organization can never read or change another's data                                                                                                                  | —                    |
| Platform administrator     | Platform operator role. Manages organizations and licences. No access to tenant HR data.                                                                                                             | `platform_admin`     |
| Organization administrator | Tenant role that manages one organization's settings, users, roles, integrations and audit. The design calls it "system admin" or "super admin".                                                     | `org_admin`          |
| User                       | A person who can sign in. Belongs to exactly one organization.                                                                                                                                       | `user`               |
| Membership                 | The link between a user and their single organization                                                                                                                                                | `membership`         |
| Invitation                 | A single-use, expiring link that lets a provisioned user complete first sign-in                                                                                                                      | `invitation`         |
| Provisioning               | HR or an organization administrator creating a user account for a person                                                                                                                             | —                    |
| Employee ID                | The organization-generated identifier, prefix, hyphen and six-digit number, for example `ATS-000001` (approved 2026-12-05). A sign-in identifier, not a secret. The design calls it "employee code". | `employee_number`    |
| Employee ID prefix         | The configurable letters before the number, for example `ATS`                                                                                                                                        | `employee_id_prefix` |
| Identity provider          | An external sign-in service. Google is the first; Microsoft 365 is deferred.                                                                                                                         | `identity_provider`  |
| Linked identity            | A user's account at an identity provider, recorded by issuer and subject                                                                                                                             | `external_identity`  |
| Session                    | A signed-in browser session, revocable on the server                                                                                                                                                 | `session`            |
| Two-step verification      | A second sign-in factor (design term). Also called MFA.                                                                                                                                              | `mfa`                |
| Licence (seat)             | A paid user slot for an organization, as shown on the Companies screen                                                                                                                               | `licence`            |

## Organization structure

| Term              | Meaning                                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| Branch            | A physical office or location of an organization, with address, geofence coordinates and state       |
| Branch scope      | The branch, or all branches, an admin user is currently viewing. Limited by their branch access.     |
| Department        | An organizational unit with a head                                                                   |
| Designation       | A job title, such as Software Engineer. HR data, not a permission.                                   |
| Grade             | A level, such as G3, linked to a CTC band. The design's G0 to G6 bands are examples.                 |
| Position          | Designation plus grade                                                                               |
| Reporting manager | The employee's direct manager, who usually approves their requests                                   |
| Master list       | A lookup list maintained by HR, such as banks or separation types. Values are hidden, never deleted. |

## Roles and permissions

| Term            | Meaning                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------- |
| Role            | A named set of permissions. A user can hold several.                                              |
| Permission      | Permission to perform an action (view, create, edit, approve, export) on a module, within a scope |
| Scope           | Whose records a permission covers: own, team, project, branch or organization                     |
| People manager  | Role for approving direct reports' requests. Code `people_manager`.                               |
| Project manager | Role for managing own projects and assignments. Code `project_manager`.                           |
| Finance viewer  | Optional read-only role for payroll reports. Code `finance_viewer`.                               |

## Employees and lifecycle

| Term                 | Meaning                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Employee             | A person employed by the organization, with an employee record. Usually also a user.                                          |
| Employee status      | Active, probation, on notice or exited (design tabs)                                                                          |
| Onboarding pipeline  | HR's stage board for new joiners: offer accepted, documents, IT setup, joined. Not project management.                        |
| New joiner           | An employee in onboarding                                                                                                     |
| Separation           | Leaving the organization. Types include resignation, termination, retirement, end of contract, absconding, medical and death. |
| Last working day     | The final day of employment. Access ends then.                                                                                |
| Clearance            | Sign-off by IT, Admin, Finance and the manager before an exit closes                                                          |
| Full and final (F&F) | The final settlement on exit. Its rules are unapproved.                                                                       |
| Nomination           | A person named to receive a benefit (EPF, gratuity, insurance), with a share percentage                                       |
| Reveal               | Showing a masked identifier in full, on request, with an audit entry                                                          |

## Time, attendance and leave

| Term                  | Meaning                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------- |
| Punch                 | A recorded check-in or check-out, with source (web or biometric) and time                            |
| Check in / check out  | The employee's start and end of work for a day                                                       |
| Geofence              | An area around a branch. Check-in outside it is remote and needs WFH approval. Radius is unapproved. |
| Shift                 | Scheduled working hours. Values are unapproved and conflicting (X-07).                               |
| Grace period          | Allowed lateness before a late mark. Unapproved.                                                     |
| Late mark             | A record that an employee arrived late. Consequences conflict (X-08).                                |
| Attendance correction | An employee's request to fix a day's punches                                                         |
| WFH                   | Work from home. Monthly limit conflicts (X-06).                                                      |
| Leave type            | A category such as earned, casual, sick or compensatory off. Entitlements are unapproved.            |
| Leave balance         | Days available per leave type, kept as a ledger of entries                                           |
| Carry-forward         | Unused leave moved to the next policy year. Limit conflicts (X-01).                                  |
| Compensatory off      | Leave earned for working on a non-working day. Rules conflict (X-05).                                |
| Leave without pay     | Leave beyond the balance that becomes loss of pay                                                    |
| Loss of pay (LOP)     | Unpaid days deducted in payroll                                                                      |
| Holiday calendar      | Per-year, per-branch list of holidays. Draft, then published. Employees see only published years.    |
| Policy year           | The leave year. The design says January to December; unapproved.                                     |

## Projects and timesheets

| Term            | Meaning                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------- |
| Client          | A customer of Acubetech Solutions that projects are delivered for                               |
| Project         | Client work with code, manager, dates, status, billable flag and estimated hours. Nothing more. |
| Assignment      | An employee's allocation to a project, with role, allocation percentage and dates               |
| Allocation      | The percentage of an employee's time assigned to a project                                      |
| Timesheet entry | One line of logged work: client, project, optional Jira key, title, estimated and actual hours  |
| Timesheet week  | Monday to Sunday entries submitted together for approval                                        |
| Jira key        | A ticket reference typed by hand, for example `KRT-1051`. No Jira integration.                  |
| Done %          | Optional legacy-parity field on an entry. Not task tracking.                                    |

## Approvals, notifications and audit

| Term           | Meaning                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------- |
| Request        | Anything that needs approval: leave, WFH, correction, timesheet, asset, loan, claim, profile change |
| Approval route | The ordered steps a request type goes through. Unapproved (BR-APR-001).                             |
| Step           | One approval stage, with an approver role or person                                                 |
| Delegate       | A person who approves on someone's behalf while they are away                                       |
| Overdue        | A request waiting longer than the approved period                                                   |
| Notification   | A message to a user about an event, in-app and optionally by email                                  |
| Audit entry    | An append-only record of who did what, when, from where, with before and after values               |

## Assets

| Term               | Meaning                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------- |
| Asset              | A tracked device or item, identified by an asset tag                                    |
| Asset tag          | The organization's unique identifier for an asset                                       |
| Custody            | Who currently holds an asset, with condition and dates                                  |
| Acknowledgement    | The employee's digital confirmation that they received an asset in the stated condition |
| Transfer           | Moving custody from one employee to another                                             |
| Software licence   | A licence with seats and a renewal date                                                 |
| Maintenance ticket | A repair record for an asset                                                            |

## Payroll, tax and statutory

All rules here are unapproved. Terms describe what the design shows.

| Term                  | Meaning                                                                                                     |
| --------------------- | ----------------------------------------------------------------------------------------------------------- |
| CTC                   | Cost to company: annual total employment cost                                                               |
| Salary structure      | How CTC divides into components                                                                             |
| Salary template       | A reusable structure for positions                                                                          |
| Component             | An earning, deduction, benefit, perquisite or reimbursement line                                            |
| Wage test             | The design's check that "wages" are at least 50% of total pay under the labour codes. Unconfirmed.          |
| Payroll run           | The monthly process: inputs, compute, statutory, review, approve, disburse                                  |
| Locked month          | A payroll month that cannot change without an approved unlock                                               |
| Payslip               | The employee's monthly pay statement                                                                        |
| Arrears               | Pay owed from backdated revisions                                                                           |
| Variable pay          | One-time earnings or deductions in a month                                                                  |
| EPF, VPF              | Employees' Provident Fund, and Voluntary Provident Fund                                                     |
| ESI                   | Employees' State Insurance                                                                                  |
| PT                    | Professional Tax, a state tax                                                                               |
| LWF                   | Labour Welfare Fund                                                                                         |
| TDS                   | Tax deducted at source from salary                                                                          |
| Tax regime            | New or old income-tax regime                                                                                |
| Tax declaration       | The employee's declared deductions for the year. The design calls it Form 124.                              |
| Proof                 | A document supporting a declared deduction                                                                  |
| Form 130, Form 16     | The salary TDS certificate. The design says Form 130 from tax year 2026–27 and Form 16 before. Unconfirmed. |
| Form 138              | The quarterly TDS return in the design (was 24Q). Unconfirmed.                                              |
| Gratuity              | A statutory benefit on leaving after qualifying service. Rules unconfirmed.                                 |
| Perquisite            | A taxable non-cash benefit, such as a concessional loan                                                     |
| Reimbursement (claim) | Repayment of an expense or tax-free benefit against bills                                                   |
| Loan, salary advance  | Money lent to an employee and recovered from salary                                                         |
| Statutory filing      | A return or file submitted to an authority (PF ECR, ESI, PT, TDS, LWF)                                      |
| Bank advice           | The bank payment file for salaries                                                                          |
