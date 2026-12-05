# ACUBE HRMS Product Requirements

- **Status:** Approved by the project owner as the requirements baseline, 2026-12-05 (Gate 2). Individual requirements keep their own status.
- **Date:** 2026-12-05
- **Prompt:** `prompts/02_REQUIREMENTS_AND_TRACEABILITY.md`, with the approved [Prompt 02 supplement](../../.project/prompt-supplements/02_REQUIREMENTS_SUPPLEMENT.md)
- **Canonical register:** [`.project/REQUIREMENTS_TRACEABILITY.csv`](../../.project/REQUIREMENTS_TRACEABILITY.csv). The tables below are generated from the same data. If they ever disagree, the CSV wins.

## 1. How to read this document

Each requirement has a stable ID (for example `AUTH-004`), a classification, a priority, a proposed release and a status. Acceptance criteria, verification method, test layers, screens, roles, data notes and data classification for every requirement are in the CSV.

| Class | Meaning                                                                                                                    |
| ----- | -------------------------------------------------------------------------------------------------------------------------- |
| ABD   | Approved business decision: approved by the owner, with the date in the decision register                                  |
| VLB   | Verified legacy behaviour: checked in the legacy schema. Schema evidence shows structure, not behaviour or approved rules. |
| DDR   | Design-derived requirement: stated in the approved design handoff. Layout and behaviour are approved; values are not.      |
| CSR   | Confirmed statutory requirement: confirmed against an official source and signed off by a qualified adviser                |
| PR    | Proposed recommendation: proposed by engineering, needs the owner's agreement                                              |
| UA    | Unverified assumption                                                                                                      |
| UBD   | Unresolved business decision: blocked until the linked decision register entry is approved                                 |

**No requirement is classified CSR yet.** Every statutory, tax and labour-law statement in the sources is unverified. See [ASSUMPTIONS_AND_OPEN_QUESTIONS.md](../../.project/ASSUMPTIONS_AND_OPEN_QUESTIONS.md), section 3.

- **Disposition** (in the CSV): retain, revise, defer, reject or needs-business-confirmation, as Prompt 02 asks.
- **Priority:** Must, Should, Could.
- **Release:** MVP, Post-MVP, Deferred, Rejected. The split is approved (`SCOPE-003`).
- **Status:** Approved, Proposed, Blocked, Deferred, Rejected.
- **Decision IDs:** decision register entries now carry a `BR-` prefix (for example `BR-AUTH-002`) so they cannot be confused with requirement IDs. Conflicts are `X-nn`, listed in [CONFLICT_REGISTER.md](../../.project/CONFLICT_REGISTER.md).

## 2. Product summary

ACUBE HRMS is a multi-tenant SaaS for human resources, attendance, leave, timesheets, assets and Indian payroll. Each customer company is a separate tenant. Acubetech Solutions (`https://acubetechnologies.in`) is the first customer.

The approved design handoff in `docs/reference/design/` defines layout and behaviour for 67 screens. The legacy SQL Server schema in `docs/reference/legacy/database/` shows how the old system stored data. No legacy API documentation and no approved HR or payroll policies have been supplied.

| Measure                         | Count |
| ------------------------------- | ----- |
| Requirements                    | 164   |
| Approved business decision      | 27    |
| Verified legacy behaviour       | 1     |
| Design-derived requirement      | 70    |
| Confirmed statutory requirement | 0     |
| Proposed recommendation         | 19    |
| Unverified assumption           | 1     |
| Unresolved business decision    | 46    |
| Status: Approved                | 24    |
| Status: Proposed                | 89    |
| Status: Blocked                 | 47    |
| Release: MVP                    | 116   |
| Release: Post-MVP               | 44    |
| Release: Deferred               | 2     |
| Release: Rejected               | 2     |

## 3. Approved decisions

The first seven were approved by the owner on 2026-12-02 and reconfirmed on 2026-12-05. The rest were approved on 2026-12-05 when the owner accepted the Gate 2 recommendations. Recorded in [BUSINESS_RULE_DECISIONS.md](../../.project/BUSINESS_RULE_DECISIONS.md).

| Decision            | Summary                                                                                                                                                                                                               | Requirements                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Company identity    | Acubetech Solutions is the first customer company, separate from the product name                                                                                                                                     | ORG-001                               |
| Tenancy             | Multi-tenant SaaS. Each customer company is a tenant. A user belongs to one company only. No company switcher. Platform and organization administration are separate.                                                 | PLAT-001, PLAT-004, AUTH-001, SEC-001 |
| Google sign-in      | OIDC, including Workspace accounts, with verified email. The company domain never grants access by itself. Access needs invitation or admin provisioning.                                                             | AUTH-002, AUTH-003, HR-005            |
| Password sign-in    | Email or employee ID with password. Both resolve to one account. Secure hashing, rate limiting, lockout and recovery. The employee ID is an identifier, not a password.                                               | AUTH-004 to AUTH-009                  |
| Employee IDs        | Generated by the organization, configurable prefix (ATS), concurrency-safe, no duplicates                                                                                                                             | HR-002                                |
| Payroll             | Blocked until rules are verified by a qualified specialist and approved                                                                                                                                               | PAY-001                               |
| Project scope       | No task management, Kanban, sprints, Gantt, milestones, collaboration or Jira integration. The Jira key is plain text.                                                                                                | SCOPE-001, TIME-002                   |
| Sign-in identifiers | Employee ID prefixes and emails are unique across the platform                                                                                                                                                        | AUTH-016                              |
| Google linking      | A Google identity is linked only from an invitation or a signed-in session                                                                                                                                            | AUTH-003                              |
| Admin roles         | The design's "Super admin" splits into platform administrator and organization administrator                                                                                                                          | PLAT-004, RBAC-002                    |
| Security settings   | Passwords of at least 12 characters with 3 of 4 classes; one-time codes 3 attempts then a 15-minute lock; two-step verification mandatory for privileged roles. Sign-in lockout and session lifetimes are still open. | AUTH-007, AUTH-008, AUTH-011          |
| Release scope       | The MVP and post-MVP split below. The project manager dashboard and resource planner are post-MVP, limited to assignment and timesheet data.                                                                          | SCOPE-003, PRJ-005, PRJ-006           |

## 4. Scope and releases

### In scope

Platform administration and tenants; identity and sessions; organization, branches and departments; employees and lifecycle; roles and permissions; approvals; attendance; leave; Indian payroll and statutory configuration; salary structures; tax declarations; loans and advances; reimbursements; assets, custody, licences and maintenance; clients, projects and assignments; timesheets; notifications; audit; reports; administration.

### Out of scope

`SCOPE-001`: project management features. `SCOPE-002`: company switching and multi-company membership.

### Proposed release split

Approved by the owner on 2026-12-05 (`SCOPE-003`, `BR-SCOPE-001`).

| Release      | Contents                                                                                                                                                                                                                                                                       | Why                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| **MVP**      | Platform and tenants, sign-in, roles, organization, employee records and provisioning, employee portal, approvals, attendance, leave, holidays, clients, projects, assignments, timesheets, assets, in-app and email notifications, audit, core reports                        | Covers daily HR operations. Mostly needs attendance, leave, timesheet, asset and approval policies, not CA sign-off. |
| **Post-MVP** | Salary structures, payroll runs, payslips, statutory filings, tax declarations, loans, gratuity, reimbursements, exits and settlement, legacy data migration, org chart, project manager dashboard and resource planner (X-22), announcements, help desk, appraisals, learning | Blocked on CA and payroll sign-off, or lower priority                                                                |
| **Deferred** | Microsoft 365 sign-in, Teams and Slack notifications                                                                                                                                                                                                                           | Not approved for the first release                                                                                   |

Several MVP modules are still blocked on policy decisions. The MVP cannot ship until those are approved: see section 7 and the [roadmap](../../.project/ROADMAP.md).

## 5. Actors

| Actor                      | Scope                       | Description                                                                                 |
| -------------------------- | --------------------------- | ------------------------------------------------------------------------------------------- |
| Platform administrator     | Platform                    | Operates the SaaS: tenants, licences, platform health. No tenant HR data.                   |
| Organization administrator | One tenant                  | The design's "system admin": settings, users and roles, integrations, audit for one company |
| HR                         | One tenant, by branch scope | People, organization, attendance and leave administration                                   |
| Payroll                    | One tenant                  | Salary, payroll, statutory, declarations, claims verification                               |
| Finance viewer             | One tenant                  | Read-only payroll reports and liability                                                     |
| IT administrator           | One tenant, by branch scope | Assets, licences, IT help desk, client and project master data                              |
| Project manager            | Own projects                | Project dashboard, assignments, resource planning                                           |
| People manager             | Direct reports              | Approvals and team views                                                                    |
| Employee                   | Self                        | Everyone. Portal, own records and requests                                                  |
| Visitor (signed out)       | None                        | Sign-in, recovery and invitation acceptance only                                            |

Roles and permissions are in [ROLE_PERMISSION_MATRIX.md](ROLE_PERMISSION_MATRIX.md). Flows are in [WORKFLOWS.md](WORKFLOWS.md). Non-functional requirements are in [NON_FUNCTIONAL_REQUIREMENTS.md](NON_FUNCTIONAL_REQUIREMENTS.md).

## 6. Requirements by domain

### 6.1 Platform and tenancy

The SaaS foundation. Must exist before any business module.

**Module acceptance:** two seeded tenants are fully isolated on every access path; a platform admin can create, suspend and reactivate a tenant and its first organization admin; platform and tenant permissions never overlap.

| ID       | Requirement                                                                                                                                                                                                                                                                | Class | Priority | Release  | Status   |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| PLAT-001 | **Multi-tenant platform.** ACUBE HRMS runs as one SaaS platform serving many independent customer companies. Each customer company is a separate tenant (organization).                                                                                                    | ABD   | Must     | MVP      | Approved |
| PLAT-002 | **Tenant lifecycle.** A platform administrator can create, view, suspend and reactivate a customer organization. Suspension blocks sign-in for that tenant's users and keeps its data.                                                                                     | DDR   | Must     | MVP      | Proposed |
| PLAT-003 | **Trial and licence limits.** Organizations can have a seat (licence) limit and a trial period, as shown in the Companies design. Commercial rules (trial length, what happens at the limit) need a decision.                                                              | UBD   | Could    | Post-MVP | Blocked  |
| PLAT-004 | **Platform and tenant privileges are separate.** Platform administrators manage tenants and platform health only. They have no access to a tenant's HR, payroll or identity data through normal screens or APIs. Organization administrators manage only their own tenant. | ABD   | Must     | MVP      | Approved |
| PLAT-005 | **Platform support access.** If platform staff ever need to see tenant data for support, access must be time-limited, approved, reason-recorded and visible to the tenant in its audit log.                                                                                | PR    | Could    | Post-MVP | Proposed |
| PLAT-006 | **Platform overview.** Platform administrators see tenant counts, status, licence use and platform health, without tenant personal data.                                                                                                                                   | DDR   | Should   | MVP      | Proposed |

### 6.2 Identity and sessions

**Module acceptance:** a provisioned user signs in with Google, with email and password, and with employee ID and password, reaching the same account; unprovisioned Google users are refused; lockout, recovery, session expiry, revocation and deactivation behave as specified; all of it is tested against a local test identity provider.

| ID       | Requirement                                                                                                                                                                                                                                                                                                                                                                                                                                               | Class | Priority | Release  | Status   |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| AUTH-001 | **One company per user.** A user account belongs to exactly one organization. There are no multi-company memberships and no company switcher.                                                                                                                                                                                                                                                                                                             | ABD   | Must     | MVP      | Approved |
| AUTH-002 | **Google sign-in.** Users can sign in with Google (OpenID Connect), including Google Workspace accounts such as name@acubetechnologies.in.                                                                                                                                                                                                                                                                                                                | ABD   | Must     | MVP      | Approved |
| AUTH-003 | **Google sign-in never grants access by domain.** Signing in with Google proves identity only. A company email domain never creates an account or grants a role. Access requires an invitation or admin provisioning.                                                                                                                                                                                                                                     | ABD   | Must     | MVP      | Approved |
| AUTH-004 | **Password sign-in with email or employee ID.** Users can sign in with a password, using either their registered email address or their employee ID (for example ATS-000001). Both identifiers resolve to the same account.                                                                                                                                                                                                                               | ABD   | Must     | MVP      | Approved |
| AUTH-005 | **Employee ID is an identifier, not a secret.** The employee ID is never treated as a password or as proof of identity on its own.                                                                                                                                                                                                                                                                                                                        | ABD   | Must     | MVP      | Approved |
| AUTH-006 | **Secure password storage.** Passwords are stored only as salted hashes using a current memory-hard algorithm. Plaintext or reversible storage is never allowed.                                                                                                                                                                                                                                                                                          | ABD   | Must     | MVP      | Approved |
| AUTH-007 | **Password policy.** Passwords have at least 12 characters, use 3 of the 4 character classes and are not the email address. A strength meter is shown.                                                                                                                                                                                                                                                                                                    | ABD   | Must     | MVP      | Approved |
| AUTH-008 | **Rate limiting and lockout.** Sign-in, recovery and one-time-code endpoints are rate-limited per account and per source, with a temporary lockout after repeated failures. Defaults: 5 failed password attempts for one account within 15 minutes lock password sign-in for 15 minutes; one-time codes allow 3 attempts, then a 15-minute lock. The values are configurable per organization.                                                            | ABD   | Must     | MVP      | Approved |
| AUTH-009 | **Account recovery.** Users can reset a forgotten password through a verified channel: forgot, one-time code, reset with strength meter, done.                                                                                                                                                                                                                                                                                                            | ABD   | Must     | MVP      | Approved |
| AUTH-010 | **First sign-in.** A newly provisioned user sets their own password on first sign-in, or signs in with Google if linked.                                                                                                                                                                                                                                                                                                                                  | DDR   | Must     | MVP      | Proposed |
| AUTH-011 | **Two-step verification.** Users can turn on two-step verification, with 'trust this device'. It is mandatory for privileged roles: platform admin, org admin, HR and payroll.                                                                                                                                                                                                                                                                            | ABD   | Must     | MVP      | Approved |
| AUTH-012 | **Session management.** Sessions use secure, HTTP-only cookies with rotation on sign-in and privilege change, an idle timeout and an absolute lifetime, and server-side revocation. Defaults: idle timeout 30 minutes for privileged roles and 8 hours for others; absolute lifetime 12 hours; 'keep me signed in' 30 days for non-privileged roles only; trusted device for two-step verification 30 days. The values are configurable per organization. | ABD   | Must     | MVP      | Approved |
| AUTH-013 | **Disable sign-in and deactivate.** An org admin can disable a user's sign-in. Data is kept and all the user's sessions end immediately. Exited employees lose access on their last working day.                                                                                                                                                                                                                                                          | DDR   | Must     | MVP      | Proposed |
| AUTH-014 | **Active sessions view.** Org admins can see signed-in sessions (IP, device, since) and sign out one person or everyone in the tenant.                                                                                                                                                                                                                                                                                                                    | DDR   | Should   | MVP      | Proposed |
| AUTH-016 | **Globally unique sign-in identifiers.** Employee ID prefixes are unique across the platform, so every employee ID is globally unique. Email addresses are also unique across the platform. Sign-in therefore finds at most one account without the user choosing a company.                                                                                                                                                                              | ABD   | Must     | MVP      | Approved |
| AUTH-015 | **Microsoft 365 sign-in.** Microsoft 365 single sign-on appears in the design. It is not part of the approved first release.                                                                                                                                                                                                                                                                                                                              | UBD   | Could    | Deferred | Deferred |

### 6.3 Organization

**Module acceptance:** HR manages branches, departments, designations, grades and master lists in their tenant only; values in use are deactivated, never deleted; branch scope restricts every admin list on the server.

| ID      | Requirement                                                                                                                                                                                                                                                                                     | Class | Priority | Release  | Status   |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| ORG-001 | **First customer company.** Acubetech Solutions (https://acubetechnologies.in) is the first customer organization. The SaaS product name (ACUBE HRMS) is separate from the company's name.                                                                                                      | ABD   | Must     | MVP      | Approved |
| ORG-002 | **Registered legal details.** Letters, payslips and statutory forms need the full registered legal name and registration identifiers. These are not yet supplied.                                                                                                                               | UBD   | Must     | Post-MVP | Blocked  |
| ORG-003 | **Organization settings.** Each organization has its own profile and settings: name, address, contacts, logo, seal and signature, formats (financial year, date, number, locale), dashboard cards and notification defaults. A setting lives in one place only.                                 | DDR   | Must     | MVP      | Proposed |
| ORG-004 | **Branches.** An organization has branches with address, coordinates for geofencing, branch head, and the state used for Professional Tax and Labour Welfare Fund.                                                                                                                              | DDR   | Must     | MVP      | Proposed |
| ORG-005 | **Departments, designations and grades.** HR maintains departments (with head), designations and grades. The design's grades G0 to G6 with CTC bands are examples, not approved values.                                                                                                         | DDR   | Must     | MVP      | Proposed |
| ORG-006 | **Master lists.** HR maintains lookup lists (employee statuses, separation types, banks, payment modes, visa types, countries, document categories, account types, relations). Values are hidden for new records, never deleted. Help desk routing maps categories to team emails and handlers. | DDR   | Should   | MVP      | Proposed |
| ORG-007 | **Org chart.** HR sees an interactive org chart (pan, zoom, minimap, collapse) built from reporting lines. Clicking a person opens the preview sheet.                                                                                                                                           | DDR   | Could    | Post-MVP | Proposed |
| ORG-008 | **Branch scope context.** Users whose roles span branches choose a branch scope (one branch or all) from the sidebar footer. The scope filters admin lists and KPIs. The employee portal always shows the user's own branch.                                                                    | DDR   | Should   | MVP      | Proposed |

### 6.4 Roles and permissions

**Module acceptance:** every standard role exists with the matrix permissions; a user with several roles gets their union; navigation shows only permitted sections; every API enforces permission, scope and object ownership.

| ID       | Requirement                                                                                                                                                                                                                                            | Class | Priority | Release | Status   |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | -------- | ------- | -------- |
| RBAC-001 | **Role-based permissions.** Permissions come from roles. A user can hold several roles, and what they can do is the union of their roles. Job titles are HR data, not permissions.                                                                     | DDR   | Must     | MVP     | Proposed |
| RBAC-002 | **Standard roles.** The standard tenant roles are employee, people_manager, project_manager, hr, payroll, it_admin, org_admin and finance_viewer (optional). Platform roles are separate (PLAT-004).                                                   | ABD   | Must     | MVP     | Approved |
| RBAC-003 | **Permission matrix by module and action.** Org admins see and adjust a permission matrix by module and action (view, create, edit, approve, export).                                                                                                  | DDR   | Should   | MVP     | Proposed |
| RBAC-004 | **Server-side authorization is authoritative.** Every API checks authentication, tenant, role permission, branch scope and object ownership. Hiding a menu item is never the only protection.                                                          | ABD   | Must     | MVP     | Approved |
| RBAC-005 | **Permission-aware navigation.** The menu is the union of the user's permissions, with sections shown only when the user has at least one item. Everyone lands on the employee portal after sign-in. The prototype's 'Viewing as' switcher is removed. | DDR   | Must     | MVP     | Proposed |
| RBAC-006 | **Team scope.** People managers see and approve only their direct reports. Project managers see only their projects.                                                                                                                                   | DDR   | Must     | MVP     | Proposed |

### 6.5 Employees and lifecycle

**Module acceptance:** HR creates an employee, the system issues a unique employee ID and invitation, and the employee completes first sign-in; profile edits respect ownership and approval; sensitive identifiers stay masked except for audited reveals.

| ID     | Requirement                                                                                                                                                                                                                                                                                                                                                                              | Class | Priority | Release  | Status   |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| HR-001 | **Employee records.** HR maintains employee records: personal and contact details, employment and position history, skills, bank accounts, identity documents, passports and visas, family and nominations, education and previous employment, documents.                                                                                                                                | DDR   | Must     | MVP      | Proposed |
| HR-002 | **Employee ID generation.** The organization generates employee IDs as a configurable prefix, a hyphen and a six-digit zero-padded number starting at 000001 (for example ATS-000001). Generation is concurrency-safe, never produces duplicates within a tenant, and never reuses an ID.                                                                                                | ABD   | Must     | MVP      | Approved |
| HR-003 | **Employee ID format details.** Format approved: prefix, hyphen, six-digit number from 000001. Not decided: whether the prefix can change after go-live, whether migrated employees keep legacy codes, and what happens after 999999.                                                                                                                                                    | UBD   | Must     | MVP      | Blocked  |
| HR-004 | **Employee directory.** HR sees a directory with status tabs (all, active, probation, on notice, exited), filters, grouping, table and card views, bulk actions and a preview sheet.                                                                                                                                                                                                     | DDR   | Must     | MVP      | Proposed |
| HR-005 | **Employee provisioning and invitation.** HR or an org admin provisions an employee, which creates the user account in the same tenant and sends an invitation. The invitation is single-use and expires.                                                                                                                                                                                | ABD   | Must     | MVP      | Approved |
| HR-006 | **Onboarding pipeline.** HR tracks new joiners through stages (offer accepted, documents, IT setup, joined) with a checklist. The new joiner sees the same checklist. This is an HR pipeline, not project management.                                                                                                                                                                    | DDR   | Should   | MVP      | Proposed |
| HR-007 | **Onboarding payroll and tax items.** The onboarding checklist includes PF Form 11, nominations, tax regime choice and previous employer salary. Their rules depend on payroll and tax decisions.                                                                                                                                                                                        | UBD   | Should   | Post-MVP | Blocked  |
| HR-008 | **Self-service profile edits.** Employees edit their own non-HR-owned profile sections. HR-owned fields show 'Ask HR to change'. Bank and identity changes need approval and are audited.                                                                                                                                                                                                | DDR   | Must     | MVP      | Proposed |
| HR-009 | **Masked sensitive identifiers.** PAN, Aadhaar, UAN, ESI, voter ID, driving licence, passport and bank account numbers are masked by default. Revealing one is a server request, permission-checked and audited.                                                                                                                                                                         | DDR   | Must     | MVP      | Proposed |
| HR-010 | **Exits and clearance.** HR records exits with separation type, last working day, clearance by IT, Admin, Finance and the manager, an exit interview and rehire eligibility.                                                                                                                                                                                                             | DDR   | Should   | Post-MVP | Proposed |
| HR-011 | **Full and final settlement.** The full and final settlement (salary for days worked, notice pay or recovery, advance recovery, gratuity, TDS, net payable) depends on unapproved exit, payroll and gratuity rules.                                                                                                                                                                      | UBD   | Must     | Post-MVP | Blocked  |
| HR-012 | **Leave encashment.** The design says leave encashment is not offered and must show as 'Not offered', never ₹0. This comes from the unapproved handbook.                                                                                                                                                                                                                                 | UBD   | Should   | Post-MVP | Blocked  |
| HR-013 | **Announcements.** HR publishes announcements to an audience (branch or department), with pinning, scheduling and read counts.                                                                                                                                                                                                                                                           | DDR   | Could    | Post-MVP | Proposed |
| HR-014 | **HR dashboard.** HR sees KPIs (headcount, joiners, attrition, open positions), attendance today, leave overview, department distribution and pending approvals, filtered by branch scope.                                                                                                                                                                                               | DDR   | Should   | MVP      | Proposed |
| HR-015 | **Holiday calendar.** HR maintains a holiday calendar per year and branch (national, festival, regional, optional) as Draft, then Publishes it. Only published years are visible to non-HR users. Past years are read-only.                                                                                                                                                              | DDR   | Must     | MVP      | Proposed |
| HR-016 | **Keep the legacy employee data categories.** The target model can hold every employee data category the legacy system stored: professional and payroll details, bank accounts, documents, education, family, nominations, passports, visas, previous employment, profile photo, learning, position history (department, designation, grade, location) and resignation and exit details. | VLB   | Should   | MVP      | Proposed |

### 6.6 Employee portal

**Module acceptance:** every user lands on the portal; every card shows only the user's own data or its empty state; key journeys work at phone width.

| ID       | Requirement                                                                                                                                                                                                                                                | Class | Priority | Release  | Status   |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| PORT-001 | **Employee portal landing.** Every signed-in user lands on the employee portal dashboard: greeting, leave balance, timesheet this week, next holiday, Today attendance card, week chart, requests, assigned projects, upcoming holidays and notifications. | DDR   | Must     | MVP      | Proposed |
| PORT-002 | **My profile.** Employees see their profile in tabs (at a glance, personal, employment, skills, bank and IDs, family, education, documents, separation).                                                                                                   | DDR   | Must     | MVP      | Proposed |
| PORT-003 | **Employee holidays view.** Employees see published holidays for their branch by month and can add them to their calendar (.ics).                                                                                                                          | DDR   | Should   | MVP      | Proposed |
| PORT-004 | **Employee handbook.** Employees can read a handbook with contents and search. The prototype text (version 4.2) is not approved and must not be published as company policy.                                                                               | UBD   | Could    | Post-MVP | Blocked  |
| PORT-005 | **Mobile web portal.** The portal works on phones: top bar with a navigation sheet below 900px, tables as cards, full-screen drawers, and the designed mobile timesheet.                                                                                   | DDR   | Must     | MVP      | Proposed |

### 6.7 Approvals

**Module acceptance:** each request type follows its approved route; decisions are recorded once, with reason when rejecting; no one approves their own request; the inbox shows only what the approver may act on.

| ID      | Requirement                                                                                                                                                                                                                                                          | Class | Priority | Release | Status   |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | ------- | -------- |
| APR-001 | **Approvals inbox.** Approvers see one inbox of requests (timesheets, leave, WFH, attendance corrections, asset requests, loans) with type filters and counts, a detail panel, approve, reject with a required reason, and bulk approve with a summary confirmation. | DDR   | Must     | MVP     | Proposed |
| APR-002 | **Approval engine.** A shared approval engine runs ordered steps per request type, records each decision with actor, time and reason, shows a step timeline, and prevents double decisions under concurrent clicks.                                                  | PR    | Must     | MVP     | Proposed |
| APR-003 | **Approval routes.** The step sequence per request type (for example leave: reporting manager, then HR in some cases) comes from the design and is not approved.                                                                                                     | UBD   | Must     | MVP     | Blocked  |
| APR-004 | **Delegation.** Approvers can set an out-of-office delegate for a period.                                                                                                                                                                                            | UBD   | Should   | MVP     | Blocked  |
| APR-005 | **Overdue requests.** Requests overdue after a period (the design says 2 working days) show an Overdue badge and send a reminder.                                                                                                                                    | UBD   | Should   | MVP     | Blocked  |
| APR-006 | **No self-approval.** Nobody can approve their own request, even if they hold an approving role.                                                                                                                                                                     | PR    | Must     | MVP     | Proposed |

### 6.8 Attendance

**Module acceptance:** punches are recorded once per action with source and time; day statuses follow the approved rules; corrections keep history. Blocked on `BR-ATT-001`.

| ID      | Requirement                                                                                                                                                                         | Class | Priority | Release  | Status   |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| ATT-001 | **Check in and check out.** Employees check in and out from the dashboard Today card or the attendance page. The system records each punch with source (web, biometric) and time.   | DDR   | Must     | MVP      | Proposed |
| ATT-002 | **Geofence.** Check-in compares the device location with branch coordinates. Outside the geofence, 'Check in remotely' needs WFH approval. Radius and rules are policy values.      | UBD   | Must     | MVP      | Blocked  |
| ATT-003 | **Attendance calendar and stats.** Employees see a month heatmap (present, late, half day, leave, holiday, weekend, absent), stats and day detail with punches.                     | DDR   | Must     | MVP      | Proposed |
| ATT-004 | **Attendance status rules.** Shifts, grace period, half-day threshold, late marks and their consequences are unresolved and conflicting.                                            | UBD   | Must     | MVP      | Blocked  |
| ATT-005 | **Attendance corrections.** Employees request corrections (date, in and out times in 15-minute steps, reason). Approvers decide in the approvals inbox or the HR corrections queue. | DDR   | Must     | MVP      | Proposed |
| ATT-006 | **Biometric device integration.** eSSL biometric devices push punches every 5 minutes, and offline devices are shown. Whether this is in the first release is undecided.            | UBD   | Could    | Post-MVP | Blocked  |
| ATT-007 | **Work from home.** WFH days are requested and approved. The monthly limit is conflicting (2 vs 8 days).                                                                            | UBD   | Must     | MVP      | Blocked  |

### 6.9 Leave and holidays

**Module acceptance:** leave day counts match the branch calendar on the server; balances are a ledger; only published holidays are visible to employees. Blocked on `BR-LVE-001`, `BR-LVE-002` and `BR-APR-001`.

| ID      | Requirement                                                                                                                                                                                                                                                        | Class | Priority | Release | Status   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | -------- | ------- | -------- |
| LVE-001 | **Apply for leave.** Employees apply for leave: type, date range with half day on the first or last day, reason, attachment where required, the approver shown read-only, and a live count of days used and left that excludes weekends and the branch's holidays. | DDR   | Must     | MVP     | Proposed |
| LVE-002 | **Leave types and entitlements.** Leave types, entitlements, accrual, carry-forward, notice, certificates and compensatory off are unresolved and conflicting in the sources.                                                                                      | UBD   | Must     | MVP     | Blocked  |
| LVE-003 | **Statutory leave.** Maternity, paternity and other statutory leave. The design states maternity leave of 26 weeks for the first two children and 12 weeks otherwise; this is unverified.                                                                          | UBD   | Must     | MVP     | Blocked  |
| LVE-004 | **No negative balances.** Leave balances cannot go negative, except leave without pay, which flows to payroll as loss of pay. Policy year January to December.                                                                                                     | UBD   | Must     | MVP     | Blocked  |
| LVE-005 | **Balance adjustments.** HR can adjust a balance with a required reason, audit-logged.                                                                                                                                                                             | DDR   | Must     | MVP     | Proposed |
| LVE-006 | **Team calendar.** Employees and managers see who is away this week, limited to their team.                                                                                                                                                                        | DDR   | Should   | MVP     | Proposed |
| LVE-007 | **Leave policy screen.** HR sees a card per leave type with days, accrual, carry-forward, notice and eligibility.                                                                                                                                                  | DDR   | Must     | MVP     | Proposed |

### 6.10 Clients, projects and assignments

**Module acceptance:** master data is tenant-scoped with unique project codes; only active assignments feed timesheets; nothing resembling task management exists.

| ID      | Requirement                                                                                                                                                                                                                                                                                                                                                                                                    | Class | Priority | Release  | Status   |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| PRJ-001 | **Clients.** Authorized users maintain clients: name, industry, address, phone, primary contact.                                                                                                                                                                                                                                                                                                               | DDR   | Must     | MVP      | Proposed |
| PRJ-002 | **Projects.** Authorized users maintain projects: code, name, client, project manager, billable flag, dates, estimated hours, status, description. Nothing else.                                                                                                                                                                                                                                               | DDR   | Must     | MVP      | Proposed |
| PRJ-003 | **Employee assignments.** Authorized users assign employees to projects with role, allocation percentage and dates, and end assignments.                                                                                                                                                                                                                                                                       | DDR   | Must     | MVP      | Proposed |
| PRJ-004 | **My projects.** Employees see current and past projects with client, project manager, dates, billable flag and hours logged.                                                                                                                                                                                                                                                                                  | DDR   | Should   | MVP      | Proposed |
| PRJ-007 | **Billable projects, billable assignments and billing rates.** Each project and each employee assignment is marked billable or not. Billable assignments carry an hourly billing rate with a currency, effective-dated so that rate changes keep history. Rates are visible and editable only to users granted projects.billing.view or projects.billing.manage; no other screen, report or export shows them. | ABD   | Must     | MVP      | Approved |
| PRJ-008 | **Project and overall income.** Users with projects.billing.view see income per project and for the whole organization: approved billable timesheet hours multiplied by the rate in force on each day, per currency.                                                                                                                                                                                           | ABD   | Must     | MVP      | Blocked  |
| PRJ-005 | **Project manager dashboard.** Project managers see timesheet compliance, hours by project, utilisation, pending timesheet approvals and budget vs logged hours for their projects.                                                                                                                                                                                                                            | DDR   | Should   | Post-MVP | Proposed |
| PRJ-006 | **Resource planner.** Project managers see allocation per person per month, with over- and under-allocation flagged, and can edit allocations.                                                                                                                                                                                                                                                                 | DDR   | Could    | Post-MVP | Proposed |

### 6.11 Timesheets

**Module acceptance:** an employee logs, autosaves and submits a week using two dependent selects; the approver approves or rejects with a reason; approved weeks lock; the Jira key never triggers a network call. Limits blocked on `BR-TIM-001`.

| ID       | Requirement                                                                                                                                                                                                                                 | Class | Priority | Release | Status   |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | ------- | -------- |
| TIME-001 | **Weekly timesheet entry.** Employees log entries per day: client, then assigned project (two dependent selects), optional Jira key, short title (up to 120 characters), estimated and actual hours in 0.25 steps. Several entries per day. | DDR   | Must     | MVP     | Proposed |
| TIME-002 | **Jira reference is plain text.** The Jira ticket key is optional free text with a format hint (for example KRT-1051). There is no Jira API lookup or integration.                                                                          | ABD   | Must     | MVP     | Approved |
| TIME-003 | **Draft autosave.** Timesheet changes autosave as a draft and show the last save time.                                                                                                                                                      | DDR   | Should   | MVP     | Proposed |
| TIME-004 | **Submit week.** Employees submit a week. A confirmation shows totals per day and days with zero hours, then the status becomes Awaiting approval.                                                                                          | DDR   | Must     | MVP     | Proposed |
| TIME-005 | **Timesheet approval.** An approver reviews the week grid, approves, or rejects with a reason. A rejected week returns to draft with the reason shown. Approved weeks lock; reopening needs the manager.                                    | DDR   | Must     | MVP     | Proposed |
| TIME-006 | **Daily hour limit and deadlines.** The daily hour limit (8 or 12), extra-hours approval, submission deadline and reopening rules are conflicting and unresolved.                                                                           | UBD   | Must     | MVP     | Blocked  |
| TIME-007 | **Done percentage.** An optional 'Done %' field exists for legacy parity and can be hidden by a setting. It is not a task-management feature.                                                                                               | DDR   | Could    | MVP     | Proposed |
| TIME-008 | **Copy last week.** Employees can copy last week's entries into the current draft.                                                                                                                                                          | DDR   | Could    | MVP     | Proposed |

### 6.12 Assets

**Module acceptance:** an asset is requested, approved, assigned with acknowledgement, transferred and returned, with complete custody history and no double assignment. Request routing blocked on `BR-AST-001` and `BR-APR-001`.

| ID      | Requirement                                                                                                                                                                         | Class | Priority | Release  | Status   |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| AST-001 | **Asset inventory.** IT admins maintain devices (tag, type, model, serial, status, branch, purchase date, value, warranty, vendor), software licences (seats, renewal) and vendors. | DDR   | Must     | MVP      | Proposed |
| AST-002 | **Asset requests.** Employees request new assets or a repair or replacement (reason, urgency, photo). Requests go through approval, then fulfilment.                                | DDR   | Must     | MVP      | Proposed |
| AST-003 | **Assignment with acknowledgement.** IT assigns an asset to an employee, recording condition at handover. The employee acknowledges custody digitally.                              | DDR   | Must     | MVP      | Proposed |
| AST-004 | **Transfer and return.** IT transfers an asset between employees or takes it back, recording condition. Returns are part of exit clearance.                                         | DDR   | Must     | MVP      | Proposed |
| AST-005 | **Loss and damage recovery.** Recovery for lost or damaged assets is not specified anywhere.                                                                                        | UBD   | Should   | Post-MVP | Blocked  |
| AST-006 | **Maintenance.** IT records maintenance tickets for assets.                                                                                                                         | DDR   | Should   | MVP      | Proposed |
| AST-007 | **Accessories, consumables and components.** The controller prompt names accessories, consumables and components. The design covers devices and licences only.                      | UA    | Could    | Post-MVP | Proposed |

### 6.13 Payroll, salary structures and statutory

**Blocked.** No calculation is built until `BR-PAY-001` to `BR-PAY-003`, `BR-TAX-001` and `BR-TAX-002` are approved by a qualified CA or payroll specialist and the owner.

**Module acceptance (when unblocked):** verified sample payslips are reproduced exactly; statutory values are effective-dated and approved; locked months cannot change without an approved, audited unlock.

| ID      | Requirement                                                                                                                                                                                                                                  | Class | Priority | Release  | Status   |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| PAY-001 | **Payroll stays blocked.** No production payroll calculation is built until the applicable rules are verified by a qualified CA or payroll specialist and approved by the owner. Prototype values are not used.                              | ABD   | Must     | Post-MVP | Approved |
| PAY-002 | **Effective-dated statutory configuration.** Statutory rates, limits and slabs (EPF, ESI, Professional Tax, Labour Welfare Fund, bonus) are configuration with effective dates and an approval record, loaded only with approved values.     | PR    | Must     | Post-MVP | Blocked  |
| PAY-003 | **Salary structure templates.** Payroll and HR maintain salary templates with component rules, a preview for any CTC, a wage test, positions they apply to, and versions from a date.                                                        | UBD   | Must     | Post-MVP | Blocked  |
| PAY-004 | **Adjust one employee's salary.** Payroll edits one employee's structure (CTC, effective date, overrides, extra components) with a required reason. Out-of-range changes need CFO approval. Overrides above CTC block saving.                | UBD   | Must     | Post-MVP | Blocked  |
| PAY-005 | **Monthly payroll run.** A payroll run moves through inputs, compute, statutory, review, approve (finance sign-off, locks the month) and disburse (bank advice, payslips), with KPIs, exceptions, variable pay, arrears, holds and variance. | UBD   | Must     | Post-MVP | Blocked  |
| PAY-006 | **Payroll preview with verified fixtures.** Before go-live, payroll results are compared with verified sample payslips supplied by the business.                                                                                             | PR    | Must     | Post-MVP | Blocked  |
| PAY-007 | **Pay schedule.** Work week, salary calculation basis (actual days or fixed days), pay date and its weekend/holiday handling are payroll policy.                                                                                             | UBD   | Must     | Post-MVP | Blocked  |
| PAY-008 | **Payslips.** Employees see and download payslips. The design protects the PDF with the PAN in capitals as the password, which needs a privacy review.                                                                                       | UBD   | Must     | Post-MVP | Blocked  |
| PAY-009 | **Statutory filings.** Payroll prepares filing files (PF ECR, ESI, PT, TDS, Form 138, LWF) in the authority's format, with challans and a compliance calendar.                                                                               | UBD   | Must     | Post-MVP | Blocked  |
| PAY-010 | **Payroll reports.** Salary register, salary structure, tax declarations summary, year to date and gratuity liability, matching the payroll run totals.                                                                                      | UBD   | Must     | Post-MVP | Blocked  |
| PAY-011 | **Bank advice and accounting journal.** After approval, payroll exports a bank advice file and an accounting journal. A failed export says nothing was exported and offers retry.                                                            | UBD   | Should   | Post-MVP | Blocked  |
| PAY-012 | **Employee payroll hub.** Employees see overview, payslips, salary and revisions, voluntary PF choice, YTD, tax declaration, proofs, tax statement, Form 130/16 and salary advance.                                                          | UBD   | Must     | Post-MVP | Blocked  |
| PAY-013 | **Legacy payroll history.** Whether past payslips and payroll history are migrated depends on the migration decision and data profiling.                                                                                                     | UBD   | Should   | Post-MVP | Blocked  |

### 6.14 Tax declarations

**Blocked** on `BR-TAX-001` and `BR-TAX-002`.

| ID      | Requirement                                                                                                                                                                               | Class | Priority | Release  | Status  |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | ------- |
| TAX-001 | **Tax declaration.** Employees choose a tax regime and declare deductions, with a side-by-side estimate, autosave and submit. Regime rules, section numbering and limits are unconfirmed. | UBD   | Must     | Post-MVP | Blocked |
| TAX-002 | **Proof submission and verification.** Employees upload proofs per item. Payroll verifies, partially verifies or rejects with a reason. TDS uses declared amounts until verified.         | UBD   | Must     | Post-MVP | Blocked |
| TAX-003 | **Declaration window and lock.** Declarations lock when the window closes. Later changes are payroll-only with a reason.                                                                  | UBD   | Must     | Post-MVP | Blocked |

### 6.15 Loans, advances and gratuity

**Blocked** on `BR-LOAN-001`, `BR-GRT-001` and `BR-TAX-002`.

| ID       | Requirement                                                                                                                                                                            | Class | Priority | Release  | Status  |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | ------- |
| LOAN-001 | **Loan and advance requests.** Employees request loans or advances (type, amount, months, reason, attachment) with an estimate, and track active loans. Loan types and rules conflict. | UBD   | Must     | Post-MVP | Blocked |
| LOAN-002 | **Recovery schedule.** Approved loans produce a recovery schedule that feeds payroll, with foreclosure.                                                                                | UBD   | Must     | Post-MVP | Blocked |
| LOAN-003 | **Loan perquisite note.** Interest-free or low-interest loans above an exempt limit may be a taxable perquisite. Values and method are unconfirmed.                                    | UBD   | Should   | Post-MVP | Blocked |
| LOAN-004 | **Gratuity calculator.** Employees see a gratuity estimate. Eligibility, formula and ceiling in the design are unverified.                                                             | UBD   | Should   | Post-MVP | Blocked |

### 6.16 Reimbursements

**Blocked** on `BR-CLM-001` and `BR-APR-001`.

| ID      | Requirement                                                                                                                                                                                                                             | Class | Priority | Release  | Status  |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | ------- |
| CLM-001 | **Reimbursement claims.** Employees claim tax-free benefits and business expenses with bills. Managers approve business expenses, payroll verifies, and approved claims are paid with salary. Limits and tax treatment are unconfirmed. | UBD   | Should   | Post-MVP | Blocked |

### 6.17 Notifications

**Module acceptance:** every in-scope event creates one notification per recipient; deep links re-check authorization; email delivery is idempotent and retried, tested with a fake provider.

| ID        | Requirement                                                                                                                                                                                                    | Class | Priority | Release  | Status   |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| NOTIF-001 | **In-app notifications.** Users get in-app notifications: bell with latest 8, a notifications page with filters and unread, mark all read, deep links to the exact record, and inline actions where safe.      | DDR   | Must     | MVP      | Proposed |
| NOTIF-002 | **Email notifications.** Events can also be sent by email through a provider-neutral email service, using simple branded templates managed by the org admin.                                                   | PR    | Must     | MVP      | Proposed |
| NOTIF-003 | **Notification preferences.** Users choose per category whether to receive in-app, email and Teams notifications. Some notifications (for example security alerts) cannot be turned off.                       | DDR   | Should   | MVP      | Proposed |
| NOTIF-004 | **Teams and Slack delivery.** Teams appears as a notification channel and Slack as an integration. Neither is approved for the first release.                                                                  | UBD   | Could    | Deferred | Deferred |
| NOTIF-005 | **Notification events.** Events include approvals assigned, request decisions, payslip ready, declaration and proof deadlines, holiday calendar published, asset assignment, ticket replies and announcements. | DDR   | Must     | MVP      | Proposed |

### 6.18 Audit

**Module acceptance:** every security and business event in scope is recorded, append-only and tenant-scoped, with before and after values.

| ID      | Requirement                                                                                                                                                                           | Class | Priority | Release | Status   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | ------- | -------- |
| AUD-001 | **Audit log.** The system records security and business events with time, actor, action, module, IP address and before/after values. Org admins filter and export their tenant's log. | DDR   | Must     | MVP     | Proposed |
| AUD-002 | **Audit retention.** How long audit entries are kept is a legal and business decision.                                                                                                | UBD   | Should   | MVP     | Blocked  |

### 6.19 Reports

**Module acceptance:** report data follows the viewer's permissions and branch scope; salary data is restricted; exports are audited and never cross tenants.

| ID      | Requirement                                                                                                                                                                              | Class | Priority | Release  | Status   |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| RPT-001 | **Reports and insights.** Reports by category (headcount, attrition, attendance, leave, timesheets and utilisation, assets) with filters, chart, table and export to Excel, CSV and PDF. | DDR   | Should   | MVP      | Proposed |
| RPT-002 | **Saved and scheduled reports.** Users save reports and schedule email delivery.                                                                                                         | DDR   | Could    | Post-MVP | Proposed |
| RPT-003 | **Salary data restriction.** Salary data is visible only to payroll, HR and finance roles.                                                                                               | DDR   | Must     | MVP      | Proposed |
| RPT-004 | **Export limits.** Exports are permission-checked, size-limited, audited and generated asynchronously when large.                                                                        | PR    | Must     | MVP      | Proposed |

### 6.20 Administration and integrations

| ID      | Requirement                                                                                                                                                                         | Class | Priority | Release  | Status   |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| ADM-001 | **Integrations page.** Org admins see available integrations and their status, and manage email templates with placeholders and 'Send test'.                                        | DDR   | Should   | MVP      | Proposed |
| ADM-002 | **First-release integrations.** eSSL biometric, HDFC bank file, TRACES, Teams, Slack, Google Workspace and Microsoft 365 appear in the design. Which are needed first is undecided. | UBD   | Should   | Post-MVP | Blocked  |
| ADM-003 | **System pages.** 403, 404, 503 maintenance, offline and empty-state pages follow the design.                                                                                       | DDR   | Must     | MVP      | Proposed |
| ADM-004 | **Security settings.** Org admins configure two-step verification, session timeout, password policy and an IP allow-list within platform limits.                                    | DDR   | Should   | MVP      | Proposed |
| ADM-005 | **Compliance claims on screens.** The sign-in design shows 'ACUBE · ISO 27001:2022 Certified'. A certification claim must not be displayed unless it is confirmed.                  | UBD   | Must     | MVP      | Blocked  |

### 6.21 Help desk, appraisals and learning

In the design but not in Prompt 02's domain list. Kept, not discarded, and proposed for post-MVP pending `BR-SCOPE-001`.

| ID       | Requirement                                                                                                                                                             | Class | Priority | Release  | Status   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| HELP-001 | **Help desk.** Employees raise tickets by topic (IT, HR, payroll, facilities) and track them. Queue roles see queues with SLA, priority, assignee, replies and routing. | DDR   | Could    | Post-MVP | Proposed |

| ID       | Requirement                                                                                      | Class | Priority | Release  | Status   |
| -------- | ------------------------------------------------------------------------------------------------ | ----- | -------- | -------- | -------- |
| PERF-001 | **Appraisals.** Self-assessment, manager review, calibration and release, with an HR cycle view. | DDR   | Could    | Post-MVP | Proposed |

| ID      | Requirement                                                                                                                                               | Class | Priority | Release  | Status   |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| LRN-001 | **Learning platforms.** Employees see learning platforms and log learning time. Shared logins are revealed only on request, fetched one time and audited. | DDR   | Could    | Post-MVP | Proposed |

### 6.22 Security

Functional security requirements. Threat modelling is Prompt 06.

| ID      | Requirement                                                                                                                                                                                                                                  | Class | Priority | Release | Status   |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | ------- | -------- |
| SEC-001 | **Tenant isolation everywhere.** Tenant isolation is enforced by the backend in every query, API, background job, report, export, file operation, cache key and audit record. Client-supplied tenant IDs are never trusted.                  | ABD   | Must     | MVP     | Approved |
| SEC-002 | **Object-level authorization.** Every request for a specific record checks that the caller may act on that record (no IDOR/BOLA).                                                                                                            | PR    | Must     | MVP     | Proposed |
| SEC-003 | **Private file storage.** Uploaded files (documents, proofs, photos) are private by default, with type and size checks, tenant-scoped keys, short-lived signed URLs and a malware scanning hook.                                             | PR    | Must     | MVP     | Proposed |
| SEC-004 | **Encryption of sensitive fields.** Identity numbers and bank account numbers are encrypted at rest at field level, in addition to storage encryption.                                                                                       | PR    | Must     | MVP     | Proposed |
| SEC-005 | **No PII in logs.** Logs, error reports and traces never contain passwords, tokens, identity numbers, bank details or salary values.                                                                                                         | PR    | Must     | MVP     | Proposed |
| SEC-006 | **Synthetic data only outside production.** Development, test and demo environments use synthetic data. Production exports are never committed or used in tests.                                                                             | PR    | Must     | MVP     | Proposed |
| SEC-007 | **Personal data protection compliance.** Personal data handling (consent, purpose, retention, access and correction requests, breach notification) must meet Indian data protection law. The applicable obligations need legal confirmation. | UBD   | Must     | MVP     | Blocked  |

### 6.23 Legacy data and API

See [LEGACY_MIGRATION_ASSESSMENT.md](../../.project/LEGACY_MIGRATION_ASSESSMENT.md).

| ID      | Requirement                                                                                                                                                        | Class | Priority | Release  | Status   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | -------- | -------- | -------- |
| MIG-001 | **No legacy password migration.** Legacy passwords are not migrated. Every migrated user sets a new password or uses Google sign-in.                               | PR    | Must     | MVP      | Proposed |
| MIG-002 | **Legacy data migration scope.** How much legacy data is migrated (all history, current records plus archive, or none) is undecided.                               | UBD   | Should   | Post-MVP | Blocked  |
| MIG-003 | **Profile before migrating.** Legacy data is profiled (dates stored as text, float amounts, duplicates, orphans, company ownership) before any import is designed. | PR    | Must     | Post-MVP | Proposed |
| MIG-004 | **Legacy API compatibility.** No legacy API documentation exists. No legacy API behaviour is assumed or reproduced.                                                | UBD   | Should   | Post-MVP | Blocked  |

### 6.24 Scope decisions

| ID        | Requirement                                                                                                                                                                                                               | Class | Priority | Release  | Status   |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- | -------- | -------- |
| SCOPE-001 | **No project management features.** There is no task management, Kanban, sprints, Gantt, milestones, collaboration or Jira integration. Projects are client/project records, manager, dates, status and assignments only. | ABD   | Must     | Rejected | Rejected |
| SCOPE-002 | **No company switcher or multi-company membership.** Organization switching and multi-organization membership from the controller and testing prompts are rejected by the owner's one-company-per-user decision.          | ABD   | Must     | Rejected | Rejected |
| SCOPE-003 | **First release scope.** The MVP and post-MVP split in PRD.md and ROADMAP.md is approved. The project manager dashboard and resource planner are post-MVP and limited to assignment and timesheet data (X-22).            | ABD   | Must     | MVP      | Approved |

### 6.25 Non-functional summary

Full detail in [NON_FUNCTIONAL_REQUIREMENTS.md](NON_FUNCTIONAL_REQUIREMENTS.md).

| ID      | Requirement                                                                                                                    | Class | Priority | Release | Status   |
| ------- | ------------------------------------------------------------------------------------------------------------------------------ | ----- | -------- | ------- | -------- |
| NFR-001 | **Accessibility WCAG 2.2 AA.** Every screen meets WCAG 2.2 AA in both themes.                                                  | DDR   | Must     | MVP     | Proposed |
| NFR-002 | **Responsive layouts.** Screens work at mobile, tablet and desktop widths as specified.                                        | DDR   | Must     | MVP     | Proposed |
| NFR-003 | **Light and dark themes.** All screens support light and dark themes using the approved tokens.                                | DDR   | Must     | MVP     | Proposed |
| NFR-004 | **Performance targets.** Interactive pages meet proposed Core Web Vitals and API latency targets.                              | PR    | Must     | MVP     | Proposed |
| NFR-005 | **Availability, backup and recovery.** Proposed availability, backup frequency, RPO and RTO need approval.                     | UBD   | Must     | MVP     | Blocked  |
| NFR-006 | **Time zones and dates.** Times are stored in UTC and shown in the branch time zone. Dates follow the approved display format. | PR    | Must     | MVP     | Proposed |
| NFR-007 | **Money precision.** Money uses exact decimal types, never floating point, with rounding rules approved per calculation.       | PR    | Must     | MVP     | Proposed |
| NFR-008 | **Language.** English UI, translation-ready, with Tamil text rendering correctly in names and content.                         | DDR   | Must     | MVP     | Proposed |
| NFR-009 | **Observability.** Structured logs, metrics and traces per request with tenant context, without PII.                           | PR    | Must     | MVP     | Proposed |
| NFR-010 | **API for a future mobile app.** The API is versioned, documented in OpenAPI and usable by a future mobile client.             | PR    | Must     | MVP     | Proposed |

## 7. What blocks delivery

| Module                              | Blocking decisions                                                                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platform, sign-in, roles, employees | The rest of `BR-SEC-001` (sign-in lockout, session lifetimes) and `BR-HR-001` (employee ID number width and start) are needed before those slices finish |
| Approvals                           | `BR-APR-001`                                                                                                                                             |
| Attendance                          | `BR-ATT-001`, `BR-APR-001`, `BR-DATA-001` (location data)                                                                                                |
| Leave                               | `BR-LVE-001`, `BR-LVE-002`, `BR-APR-001`                                                                                                                 |
| Timesheets                          | `BR-TIM-001`, `BR-APR-001`                                                                                                                               |
| Assets                              | `BR-AST-001`, `BR-APR-001`                                                                                                                               |
| Payroll and everything that uses it | `BR-PAY-001` to `BR-PAY-003`, `BR-TAX-001`, `BR-TAX-002`, `BR-GRT-001`, `BR-EXT-001`, `BR-LOAN-001`, `BR-CLM-001`                                        |

The full dependency view is in [module-dependency-map.md](../../.project/module-dependency-map.md).

## 8. Related documents

- [Domain glossary](DOMAIN_GLOSSARY.md)
- [Workflows](WORKFLOWS.md)
- [Role and permission matrix](ROLE_PERMISSION_MATRIX.md)
- [Non-functional requirements](NON_FUNCTIONAL_REQUIREMENTS.md)
- [Assumptions and open questions](../../.project/ASSUMPTIONS_AND_OPEN_QUESTIONS.md)
- [Conflict register](../../.project/CONFLICT_REGISTER.md)
- [Business-rule decision register](../../.project/BUSINESS_RULE_DECISIONS.md)
- [Roadmap](../../.project/ROADMAP.md)
- [Legacy migration assessment](../../.project/LEGACY_MIGRATION_ASSESSMENT.md)
