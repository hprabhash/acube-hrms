# Role and Permission Matrix

- **Status:** Approved by the project owner as the requirements baseline, 2026-12-05 (Gate 2). Individual items keep their own status.
- **Date:** 2026-12-05
- **Sources:** `docs/reference/design/05-interactions/navigation-flows.md` §2–4, the module specs and `screen-to-feature-mapping.csv`; owner decisions of 2026-12-02 (one company per user; platform and organization administration separate)
- **Requirements:** RBAC-001 to RBAC-006, PLAT-004, SEC-001, SEC-002

This is the default permission set for a new organization. Organization administrators can adjust tenant roles (RBAC-003) within platform limits. Approval **routes** (who approves which step) are not set here; they are `BR-APR-001`.

## 1. Principles

1. Permissions come from roles. A user can hold several roles; they get the union.
2. Job titles are HR data and grant nothing.
3. The backend enforces every permission, branch scope and record ownership. Menus only reflect them.
4. Platform roles and tenant roles never mix. No default role grants both.
5. A user belongs to one organization only. Every tenant permission applies inside that organization.
6. Nobody approves their own request.
7. Sensitive values (identity numbers, bank details, salary) need an explicit permission even for roles that can see the record.

## 2. Roles

### Platform

| Role             | Grants                                                                                    | Design name                                             |
| ---------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `platform_admin` | Create, suspend and reactivate organizations; licences; platform overview; platform audit | Part of "Super admin" (X-14, split approved 2026-12-05) |

`RECOMMENDATION` Platform administrators have no access to tenant HR, payroll, identity or file data. Support access, if ever needed, follows PLAT-005 (`BR-PLAT-002`).

### Tenant

| Role              | Grants (summary)                                                                    | Design name                                             |
| ----------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `employee`        | Employee portal, own records and requests. Every user has it.                       | Employee                                                |
| `people_manager`  | Team views and approvals for direct reports                                         | Manager                                                 |
| `project_manager` | Own projects: dashboard, assignments, resource planner; client and project master   | Manager (Projects)                                      |
| `hr`              | People, organization, attendance and leave administration, HR insights              | HR                                                      |
| `payroll`         | Payroll, salary data, statutory, declarations, claims verification                  | Payroll                                                 |
| `finance_viewer`  | Read-only payroll reports, journals and gratuity liability (optional)               | —                                                       |
| `it_admin`        | Assets, asset requests, IT help desk, learning platforms, client and project master | Admin                                                   |
| `org_admin`       | Organization settings, users and roles, integrations, audit, sessions               | Part of "Super admin" (X-14, split approved 2026-12-05) |

### Typical combinations (from the design)

| Job role                     | Roles                                               |
| ---------------------------- | --------------------------------------------------- |
| System administrator         | employee, org_admin (+ it_admin if they run assets) |
| Network administrator        | employee, it_admin                                  |
| Accountant / finance manager | employee, payroll (+ finance_viewer)                |
| HR manager                   | employee, hr (+ people_manager for their team)      |
| Project manager              | employee, project_manager, people_manager           |
| Engineer, analyst            | employee (+ people_manager if they lead people)     |

## 3. Legend

| Code | Action                          | Code | Scope                                             |
| ---- | ------------------------------- | ---- | ------------------------------------------------- |
| V    | View                            | o    | Own records                                       |
| C    | Create                          | t    | Team: direct reports                              |
| E    | Edit                            | p    | Own projects                                      |
| A    | Approve/decide                  | b    | Branch scope: the branches the user has access to |
| X    | Export                          | a    | All records in the organization                   |
| R    | Reveal a masked value (audited) | —    | No access                                         |

"Blocked" means the permission is planned but the module waits for business rules.

## 4. Tenant matrix

| Module / function                                  | employee                     | people_manager           | project_manager          | hr                              | payroll                     | finance_viewer  | it_admin            | org_admin          |
| -------------------------------------------------- | ---------------------------- | ------------------------ | ------------------------ | ------------------------------- | --------------------------- | --------------- | ------------------- | ------------------ |
| Employee portal dashboard                          | V o                          | V o                      | V o                      | V o                             | V o                         | V o             | V o                 | V o                |
| Own profile (non-HR fields)                        | V E o                        | V E o                    | V E o                    | V E o                           | V E o                       | V E o           | V E o               | V E o              |
| Own bank and identity details                      | V R C o (change request)     | same                     | same                     | same                            | same                        | same            | same                | same               |
| Employee records                                   | —                            | V t (limited)            | —                        | V C E X b                       | V b (payroll fields)        | —               | V b (name, assets)  | —                  |
| Sensitive identifiers of others                    | —                            | —                        | —                        | R b                             | R b (payroll need)          | —               | —                   | —                  |
| Employee IDs and invitations                       | —                            | —                        | —                        | C b                             | —                           | —               | —                   | C a                |
| Onboarding pipeline                                | V o (own checklist)          | —                        | —                        | V C E b                         | V b (payroll items)         | —               | V E b (IT items)    | —                  |
| Exits and clearance                                | V o                          | E t (manager clearance)  | —                        | V C E b                         | V E b (Blocked: settlement) | —               | E b (IT clearance)  | —                  |
| Organization: branches, departments, grades, lists | V (directory data)           | —                        | —                        | V C E a                         | V                           | —               | V                   | V                  |
| Holiday calendar                                   | V o branch (published)       | same                     | same                     | V C E A a (publish)             | V                           | V               | V                   | V                  |
| Announcements                                      | V (audience)                 | V                        | V                        | V C E a                         | V                           | V               | V                   | V                  |
| Roles and permissions                              | —                            | —                        | —                        | —                               | —                           | —               | —                   | V C E a            |
| Users: enable/disable sign-in, sessions            | —                            | —                        | —                        | E b (disable on exit)           | —                           | —               | —                   | V E a              |
| Organization settings                              | —                            | —                        | —                        | V                               | V (payroll settings)        | —               | —                   | V E a              |
| Integrations and email templates                   | —                            | —                        | —                        | —                               | —                           | —               | —                   | V E a              |
| Approvals inbox                                    | V o (own requests)           | V A t                    | V A p (timesheets, X-18) | V A b (HR steps)                | V A a (payroll steps)       | —               | V A b (asset steps) | —                  |
| Attendance: own punches and corrections            | V C o                        | V t                      | —                        | V a                             | V a (payroll input)         | —               | —                   | —                  |
| Attendance rules (Blocked)                         | —                            | —                        | —                        | V E a                           | V                           | —               | —                   | —                  |
| Leave and WFH: own requests                        | V C o                        | V t (team calendar)      | —                        | V a, E (balance adjust, reason) | V a                         | —               | —                   | —                  |
| Leave policy (Blocked)                             | V                            | V                        | V                        | V E a                           | V                           | —               | —                   | —                  |
| Clients and projects (master)                      | —                            | —                        | V C E p (own) / V a      | V                               | —                           | —               | V C E a             | —                  |
| Assignments                                        | V o                          | V t                      | V C E p                  | V a                             | —                           | —               | V C E a             | —                  |
| Project billing rates and income (BR-PRJ-001)      | —                            | —                        | —                        | —                               | —                           | V a             | —                   | V E a              |
| Resource planner                                   | —                            | —                        | V E p                    | V a                             | —                           | —               | —                   | —                  |
| Timesheets                                         | V C E o                      | V t                      | V p                      | V a                             | —                           | —               | —                   | —                  |
| Assets: own and requests                           | V C o (request, acknowledge) | V t                      | —                        | V                               | —                           | —               | V C E a             | —                  |
| Asset inventory, custody, maintenance              | —                            | —                        | —                        | —                               | —                           | —               | V C E X a           | —                  |
| Payroll runs (Blocked)                             | —                            | —                        | —                        | —                               | V C E A X a                 | V X a           | —                   | —                  |
| Salary structures (Blocked)                        | V o (own salary)             | —                        | —                        | V E a                           | V C E A a                   | V               | —                   | —                  |
| Payroll settings (Blocked)                         | —                            | —                        | —                        | —                               | V E a                       | —               | —                   | —                  |
| Statutory filings (Blocked)                        | —                            | —                        | —                        | —                               | V C X a                     | V               | —                   | —                  |
| Payslips and own payroll (Blocked)                 | V X o                        | V X o                    | V X o                    | V X o                           | V X a                       | —               | V X o               | V X o              |
| Tax declarations and proofs (Blocked)              | V C E o                      | —                        | —                        | —                               | V A X a                     | —               | —                   | —                  |
| Loans and advances (Blocked)                       | V C o                        | A t (step 1, per design) | —                        | —                               | V A a                       | V               | —                   | —                  |
| Reimbursements (Blocked)                           | V C o                        | A t (business expenses)  | —                        | —                               | V A a                       | V               | —                   | —                  |
| Notifications                                      | V E o                        | V E o                    | V E o                    | V E o                           | V E o                       | V E o           | V E o               | V E o              |
| Reports                                            | —                            | V X t                    | V X p                    | V X b                           | V X a (payroll)             | V X a (payroll) | V X b (assets)      | V X a (governance) |
| Salary data in reports                             | —                            | —                        | —                        | V a                             | V a                         | V a             | —                   | —                  |
| Audit log                                          | —                            | —                        | —                        | V X a (HR scope)                | V a (payroll scope)         | —               | —                   | V X a              |
| Help desk (Post-MVP)                               | V C o                        | —                        | —                        | V E (HR queue)                  | V E (payroll queue)         | —               | V E (IT queue)      | —                  |
| Learning platforms (Post-MVP)                      | V R o (shared login reveal)  | —                        | —                        | —                               | —                           | —               | V C E a             | —                  |

Notes:

- `people_manager` limited view of employee records means name, role, contact and team-relevant status, not sensitive fields.
- HR sees payroll-sensitive fields only if the organization grants it; the design gives HR read/write on salary structures.
- Whether a manager or HR approves a given step is `BR-APR-001`; conflicts X-16, X-17 and X-18 must be resolved first.
- Delegation (APR-004) lets a delegate use the delegator's approve permission for a period, recorded "on behalf of".

Billing rates and income are behind two permissions, `projects.billing.view` and `projects.billing.manage`, which any role can be granted. The defaults shown (finance viewer reads, org admin reads and sets) were approved by the owner on 2026-12-06 (BR-PRJ-001); no other role sees rates unless granted. Like every default in this matrix, each organization can change them (RBAC-003), so authorization checks the permission codes, never role names.

## 5a. Delegation: who may assign roles (approved 2026-12-06)

The matrix above lists **use** permissions: what each role may see and do. Assigning roles is governed separately by **may-assign** rights (ADR-008 amendment 1, `docs/security/TENANT_CONTEXT_DESIGN.md` section 11.5). Both are enforced in PostgreSQL.

- A may-assign right never lets anyone see data or perform an operation.
- An assigner may grant a role only if they hold may-assign for every permission in it. Otherwise the whole assignment is refused.
- Nobody changes their own roles.
- Each organization always keeps at least one active organization-admin-equivalent user. That means `use` of `users.manage` and `access.roles.assign` for **all branches**, plus may-assign for every tenant permission. Branch-limited holders do not count.

| Role            | May-assign rights (default)                     | Use rights                       |
| --------------- | ----------------------------------------------- | -------------------------------- |
| `org_admin`     | Every tenant permission                         | Unchanged: the matrix above only |
| All other roles | None                                            | Unchanged                        |

So a default organization admin can assign the `hr`, `payroll` and `it_admin` roles without being able to see employee records, salary, bank or identity data. Each future tenant permission is added to `org_admin`'s may-assign rights by the migration that introduces it.


### Second approver for sensitive roles (approved 2026-12-07)

These permissions are **sensitive**:

- `employees.bank.view`, `employees.bank.manage`;
- `employees.records.view`, `employees.records.manage`;
- `employees.documents.view`, `employees.documents.manage`;
- `projects.billing.view`, `projects.billing.manage`.

Granting a role whose use rights include any of them needs approval from a second organization admin, who is neither the requester nor the person receiving the role. With the defaults above, that means granting `hr`, `org_admin` or `finance_viewer`. Approval is also needed for any change that would make someone an organization admin in effect, or give them may-assign rights for a sensitive permission, whether by a grant, a role edit, combining roles or a bulk change. A company with one admin gains a second only through the platform request process below, which it may repeat whenever it is down to one admin.

A company with one admin cannot approve these grants until it has a second admin. The sole admin can request one, and a platform admin fulfils the request. The person and the role (default `org_admin`) are fixed by the request, and the platform admin cannot see the invitation or any company data.

Role holders can also act only on users whose rights their own may-assign rights cover, and never on themselves. For an admin, or anyone holding sensitive rights, reactivating the account, changing its email, resetting its authenticator or unlinking Google also needs a second admin's approval. Disabling the account and signing it out are immediate. Branch-limited assigners grant only within their own branches.

## 5. Platform matrix

| Function                                 | platform_admin                 | org_admin         | Others            |
| ---------------------------------------- | ------------------------------ | ----------------- | ----------------- |
| Create organization                      | V C                            | —                 | —                 |
| Suspend or reactivate organization       | E                              | —                 | —                 |
| Licences and trial                       | V E                            | V (own)           | —                 |
| Platform overview                        | V                              | —                 | —                 |
| Platform audit (tenant lifecycle events) | V X                            | —                 | —                 |
| Tenant HR, payroll, files                | — (PLAT-005 only, if approved) | per tenant matrix | per tenant matrix |

## 6. Tests this matrix implies

- For every role and every row: an allowed action succeeds, and a denied action returns 403 from the API, not only a hidden button (RBAC-004).
- For each scope letter: a record outside the scope (another branch, team, project or employee) is denied.
- For each tenant: the same request against another tenant's record is denied (SEC-001).
- A user with several roles gets the union and nothing more.
