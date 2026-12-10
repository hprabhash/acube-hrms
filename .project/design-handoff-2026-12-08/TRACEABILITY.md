# Design-to-business-rule traceability: design handoff 2026-12-08

- **Date:** 2026-12-08.
- **Sources:**
  - design `docs/reference/design-2026-12-08/` (mapping CSV, module specs);
  - contract `openapi/openapi.yaml`;
  - decisions `.project/BUSINESS_RULE_DECISIONS.md`;
  - security design v16 `docs/security/TENANT_CONTEXT_DESIGN.md`;
  - Stage D proposal `.project/security/PROMPT06_STAGE_D_NAMING_PROPOSAL.md`.
- **Readiness** means ready for Prompt 07 or 08 implementation: an approved rule, a contract operation, and a design with no open conflict. A screenshot alone never makes a workflow ready.
- **Backend state:** migration 00008 is implemented and Gate 1 is closed, for local development and test only. It is uncommitted. **Stage D (00009) is not implemented**: anything that depends on it is *pending verification*, not an existing capability. No Go API exists yet (Prompt 07).
- **Roles:** the handoff's role names (`system_admin`, `hr`, …) are personas. Authorization uses permission codes (BR-PRJ-001 defaults, ROLE_PERMISSION_MATRIX.md). "Super admin" splits into platform admin and org admin (X-14).
- **UI states** (`05-interactions/loading-and-error-states.md`, `interaction-specifications.md` §15, §16): every list has loading, empty, filtered-empty and error states; unavailable actions are hidden or disabled with a reason; direct URLs without access show 403. The columns below add only the states specific to each workflow.

## A. Approved and ready

| Screen or workflow | Persona | Permission (scope) | Branch scope | Specific UI states | Decision | API capability | Outstanding dependency |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 16-01 Sign in (password, Google, 2-step, trusted device) | Public | — | — | Locked out; challenge; generic failure (no account-existence hint); Microsoft 365 button hidden (X-12, AUTH-015) | BR-AUTH-001, BR-AUTH-003, BR-SEC-001; design 11.2 | `signIn`, `verifyTwoStep`, `startGoogleSignIn`, `completeGoogleSignIn`, `getSession`, `signOut` | Prompt 07 handlers, signer, rate limits (D7 numbers pending); database functions in 00008 |
| 16-02 First login and 2-step parts (not reset) | Public, signed-in | `self` | — | Enrolment; recovery codes shown once; trust this device (non-privileged only) | BR-SEC-001; design 11.2, 11.6 | `startTotpEnrolment`, `confirmTotpEnrolment`, `regenerateRecoveryCodes` | Prompt 07. The reset part is in section D (X-33) |
| 02-02 Organisation · branches | HR, org admin | `organization.structure.view`; `organization.structure.manage` (all branches) | Manage needs an all-branches grant | Code taken (409); stale version (412); inactive status | Gate 1 F3, R3-F1, G1R-F6 | `listBranches`, `createBranch`, `updateBranch` | Prompt 07 handlers; 00008 functions |
| 12-01 Clients and projects (master data) | Admin, PM | `projects.master.view` / `.manage` | Per contract | Project status `active`, `on_hold`, `closed`; billable defaults false | BR-PRJ-001; project status decision | `listClients`, `createClient`, `updateClient`, `listProjects`, `createProject`, `getProject`, `updateProject` | Prompt 07 handlers. R-DB10-2 applies to these tables |
| 12-02 Employee project assignments and billing rates | Admin, PM | `projects.assignments.*`; `projects.billing.view` / `.manage` | Per contract | Rates hidden without the billing permission | BR-PRJ-001 and its defaults | `listProjectAssignments`, `createAssignment`, `updateAssignment`, billing operations | Prompt 07 handlers |
| 01-05 Notifications (existing types) | All | `self` | — | Unread count; mark read; mandatory types cannot be turned off | Contract | `listMyNotifications`, `countMyUnreadNotifications`, `markMyNotificationRead`, preferences | Security notification types wait for the Stage D proposal |
| 15-05 System pages | All | — | — | 403 with "Request access"; 404; 503; offline; empty | Design | — | None |

## B. Designed, awaiting the API contract or Stage D

| Screen or workflow | Persona | Permission (scope) | Branch scope | Specific UI states | Decision | Expected API capability | Outstanding dependency |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 04-01 Users and role grants (existing parts) | Org admin | `users.view`, `users.manage`, `access.roles.view`, `access.roles.assign` | `listUsers` limited to the caller's branches; grants within the assignment scope (D-12) | Disable and enable; sessions revoked; grant created **or pending approval**; refused (D-1, D-2, D-3, dominance); 2FA status | Design v16 11.5, 11.7, 11.8, 11.9; Stage D answer 4 | `listUsers`, `disableUser`, `enableUser`, `revokeUserSessions`, `listUserRoles`, `grantUserRole`, `revokeUserRole` | Stage D 00009 (not implemented); the approved additive change to `grantUserRole` (202 with the request ID, scopes `[branch, all]`) is not yet made; the design for pending and refusal states is missing |
| 03-02, 03-03 Employee directory and preview | HR, org admin | `employees.directory.view`, `employees.records.*` | Branch scope from the position in effect on the business date (R3-F1) | Masked values; reveal audited | G1-1, G1R-F1, R3-F1; PRD HR-009 | `listEmployees`, `getEmployee`, `updateEmployee`, positions | Reveal-and-audit operation for masked values not in the contract; HR rules on exits and joining dates deferred |
| `inviteEmployee` (from 03-03; 16-03 activation is in section D) | HR | `employees.invitations.create` (branch or all) | Employee within the caller's branch scope | Sent (202); re-send revokes the earlier invitation | Design v16 11.1, 11.12 C | `inviteEmployee`, `inspectInvitation`, `acceptInvitation` | Stage D (outbox, mailer key table approved but not built); `invitation_max_seconds` undecided; Prompt 07 mailer |
| 15-03 Audit log | Org admin | `audit.view`, `audit.export` | Per contract | Filters; export started; unauthenticated actor shown without IP | Gate 1 decision 5, F2; Stage D names pending | `listAuditEvents`, `startAuditExport` | Stage D audit names (proposal); IP until trusted-proxy handling (Prompt 07) |
| 15-03 "Signed in now" (other users' sessions) | Org admin | Not in the contract | — | Sign out one person; "everyone" must respect D-3 and dominance | Design v16 11.6 (admin listing of other users' sessions is a Prompt 07 function) | Listing operation missing; `revokeUserSessions` exists | Contract operation and permission code (owner to confirm) |
| 15-01 Settings (organization) | Org admin | `organization.settings.view` / `.manage` | Per contract (branch overrides shown) | Floating save bar; stale version | BR-SEC-001 (configurable defaults) | `getOrganizationSettings`, `updateOrganizationSettings` | Which section holds the security settings (spec gap); IP allow-list not approved |
| 02-04 Companies: list, create, suspend, reactivate | Platform admin | `platform.tenants.view`, `platform.tenants.manage` | — | Suspended; creation never returns a token | D2; design v16 11.3, 11.10, 11.17 | `listTenants`, `createTenant`, `getTenant`, `suspendTenant`, `reactivateTenant`, `listPlatformAuditEvents` | Stage D (default roles, outbox, suspension effects); licence columns wait for BR-PLAT-001 |
| 02-01, 02-03 Departments, designations, lists | HR | `organization.structure.*` | Per contract | — | Contract | `listDepartments`, `createDepartment`, `updateDepartment`, designations | R-DB10-2 open (direct table writes remain); help-desk routing has no contract operation |
| 01-06, 03-08 Holidays | All; HR | `holidays.view`; `holidays.calendar.manage` | Employee's own branch by default | Draft years never shown to employees | Non-negotiable in the handoff README; contract | `listMyHolidays`, `listHolidayCalendars`, `createHolidayCalendar`, `addHoliday`, `publishHolidayCalendar` | "Optional holidays: up to 2 a year" is an unapproved rule |
| 01-02, 01-03 My profile, bank and IDs | All (own) | `self`; others need `employees.*` | — | Masked; reveal | PRD HR-009; BR-DATA-002 pending | `getMyProfile`, `listMyBankAccounts`, sessions, devices | Aadhaar (BR-DATA-002); passport and visa fields have no contract operation |

## C. Awaiting a business decision

| Screen or workflow | Decision needed |
| --- | --- |
| 05-01, 05-02, 05-03 Approvals, team appraisals, team claims | Leave, WFH, timesheet, appraisal and reimbursement rules (contract approvals exist and are generic) |
| 05-04, 11-01 to 11-05 Assets and IT approvals | Asset and IT approval chains, budgets and policy exceptions (X-27) |
| 06-01 to 06-03, 07-01 Attendance and leave | Attendance and leave rules (X-32 sample totals) |
| 08-01 to 08-15, 09-01 to 09-04, 10-01, 14-02 Payroll, tax, loans, gratuity | Payroll stays blocked until its rules are approved (AGENTS.md); statutory values BR-PAY-001 |
| 03-01, 03-04 to 03-07, 14-01 HR dashboard, onboarding, exits, appraisal, announcements, reports | HR rules; exits deferred (final branch correction, decision 4) |
| 12-03 to 12-05, 13-01, 13-02 My projects, PM dashboard, resource planner, timesheets | Timesheet rules; 12-04 and 12-05 post-MVP (X-22) |
| 15-04 Integrations and email templates | ADM-002 (which integrations first); X-12 |
| 01-04, 01-07, 01-08, 01-09 Handbook, help desk, learning, self-appraisal | Handbook origin unverified; help-desk routing and appraisal rules |
| 02-05 Billing, 02-06 Branding | X-24, X-25 |

## D. Conflicting or incomplete

| Screen or workflow | Why |
| --- | --- |
| 16-03 Account activation | X-26: conflicts with v16 acceptance and the contract. **Candidate r1:** replaced by 16-03-c1 (one-step token acceptance); still waits for `invitation_max_seconds` and Stage D (section E) |
| 16-02 Password reset | X-33: one-time code in the design, emailed token in the contract and v16. **Candidate r1:** 16-04-c1 uses the emailed token; the PRD wording is still to be aligned |
| "View as" support view (02-04, 15-02) | X-23: conflicts with D2 and PLAT-006. **Candidate r1:** removed |
| 15-02 Platform overview (usage and health) | No contract operation; aggregates only, never tenant personal data (PLAT-006) |
| Delegation, sensitive approval, role-change requests, account-action approval, restricted actors and containment, recovery clearance, second administrator, first-admin re-issue, suspension requests, invitation re-issue and revoke | Specified in v16 and Stage D; **no screens in the handoff**; Stage D not implemented; contract operations mostly missing ([conflicts and gaps](CONFLICTS_AND_GAPS.md) section 4) |

## E. Candidate r1 security workflows (2026-12-08, not approved)

Source: `docs/reference/design-2026-12-08-candidate/06-modules/security-and-access.md` §18. "Ready" needs an approved rule **and** an existing API dependency; no workflow below is ready for implementation until the candidate is approved.

| # | Workflow | Screens | Rule | API dependency | Readiness |
| --- | --- | --- | --- | --- | --- |
| 1 | Delegation, may assign | 04-01-c1, 04-03-c1 | v16 11.5 (approved) | `grantUserRole` 202 and scopes change not made; Stage D | Not ready |
| 2 | Branch-scoped assignment | 04-03-c1 | D-12 (approved) | As 1 | Not ready |
| 3 | Sensitive second approval | 04-03-c1, 04-04-c1 | 11.7, 11.12 A (approved) | Request and decision operations missing | Not ready |
| 4 | Grant states | 04-02-c1 | Approved | `listUserRoles`; request states need Stage D | Partly ready |
| 5 | Second-admin request | 04-06-c1 | 11.11, clocks approved | Operations missing | Not ready |
| 6 | Platform fulfilment | 02-07-c1 | 11.11 (approved) | Operations and permission code missing | Not ready |
| 7 | First-admin re-issue | 02-08-c1 | 11.10; minimum interval undecided | Operation missing | Not ready |
| 8 | Invitation acceptance and expiry | 16-03-c1 | 11.1, 11.12; `invitation_max_seconds` undecided | `inspectInvitation`, `acceptInvitation` exist; outbox not built | Not ready |
| 9 | Account recovery | 04-05-c1 | 11.13, 11.17; permission codes undecided | Operations missing | Not ready |
| 10 | Restricted actors, containment | 04-05-c1 | 11.17; refusal recording pending | Operations missing | Not ready |
| 11 | Recovery clearance | 01-10-c1 | 11.17; `email_verification_seconds` undecided | Operations missing | Not ready |
| 12 | Suspension request | 04-07-c1, 02-07-c1 | 11.17 (approved) | Operations missing | Not ready |
| 13 | Suspend and reactivate | 02-08-c1 | D2, v16 (approved) | `suspendTenant`, `reactivateTenant`; effects need Stage D | Partly ready |
| 14 | Sessions and security (self) | 01-11-c1 | BR-SEC-001 | Self operations exist | Ready for Prompt 07 once the candidate is approved; admin listing not ready |
| 15 | Tenant audit | 15-03-c1 | Gate 1 decision 5 | `listAuditEvents`, `startAuditExport` | Ready for existing names; Stage D names pending |
| 16 | Platform audit | 15-06-c1 | Approved | `listPlatformAuditEvents` | Ready for Prompt 07 once the candidate is approved |
| 17 | Notification centre | 01-05-c1 | Contract; NOTIF-005 proposed | Notification operations | Partly ready: existing types only; security types pending |
| 18 | Role editor (final refinement) | 04-08-c1 | 11.12 B, D-2, D-3, D-8, D18 (approved) | No contract operation; no permission code | Not ready |
| 19 | Invitation administration (final refinement) | 04-09-c1 | HR-005, 11.12 C/D (approved) | `inviteEmployee`, `listUsers?status=invited` exist; revoke missing | Partly ready: send and re-send |
| 20 | Platform sign-in (final refinement) | 16-05-c1, 16-06-c1 | X-14, BR-SEC-001, D22 (approved) | Platform auth operations exist; enrolment-code parameter missing | Partly ready |
| 21 | Security settings (final refinement) | 15-01-c1 | BR-SEC-001, ADR-007 defaults (approved) | `getOrganizationSettings`, `updateOrganizationSettings` | Partly ready: platform minimums pending |

Accessibility refinements (control borders, avatar initials, tooltip and dark destructive button) and their verification: `docs/reference/design-2026-12-08-candidate/ACCESSIBILITY-REPORT.md`. Exact change list: candidate `CORRECTIONS.md`, "Final refinement".

## F. Readiness categories (owner decision, 2026-12-08)

Candidate r1 is the approved design reference (`CANDIDATE_R1_APPROVAL.md`). **Approval of the design does not make a screen implementation-ready.**

Categories:
- **Approved design reference:** the design may guide implementation.
- **Ready for implementation:** an approved rule and an existing API dependency. Prompt 07 still builds the handlers.
- **Awaiting Stage D:** needs migration 00009 functions, not yet implemented.
- **Awaiting API contract:** needs a contract operation or field.
- **Awaiting permission decision:** needs a permission code the owner has not decided. Nothing may be invented.
- **Deferred:** not approved for this release.
- **Not tested:** what the automated checks could not cover.

### Candidate security screens

All 21 are **approved design references**. Every one is **not tested** with screen readers, on physical devices, at 200% zoom or in High Contrast mode. Focus trapping, focus return and first-error focus are frontend requirements.

| Screen | Ready for implementation | Awaiting Stage D | Awaiting API contract | Awaiting permission decision | Deferred |
| --- | --- | --- | --- | --- | --- |
| 01-05-c1 Notifications | Partly: existing types only | Security types | — | — | — |
| 01-10-c1 Recovery clearance | No | ✓ | ✓ | — | — |
| 01-11-c1 My security and sessions | ✓ (self operations) | — | — | — | — |
| 02-07-c1 Platform requests | No | ✓ | ✓ | ✓ | — |
| 02-08-c1 Platform company security | Partly: suspend and reactivate | First-admin re-issue | Re-issue operation | Re-issue code | — |
| 04-01-c1 Roles and permissions | Partly: view (`listRoles`) | Role change | Role editing | Role editing (E8) | Custom roles (ADR-008) |
| 04-02-c1 Person and grants | Partly: list, disable, enable, sign out, revoke | Request states | Effective-permissions view | — | — |
| 04-03-c1 Grant a role | No | ✓ | `grantUserRole` 202 and scopes | — | — |
| 04-04-c1 Security requests | No | ✓ | ✓ | — | — |
| 04-05-c1 Recovery and restricted actors | No | ✓ | ✓ | ✓ | — |
| 04-06-c1 Second administrator request | No | ✓ | ✓ | ✓ | — |
| 04-07-c1 Suspension request | No | ✓ | ✓ | ✓ | — |
| 04-08-c1 Role editor | **No: blocked (E8)** | ✓ | ✓ | ✓ (E8) | Role creation |
| 04-09-c1 Invitations | Partly: send, re-send, list invited | Acceptance re-checks, outbox | Revoke, expiry in list (E9) | Revoke code (E9) | — |
| 15-01-c1 Security settings | Partly: within database limits | — | — | — | Other settings sections; IP allow-list |
| 15-03-c1 Audit log | Partly: existing event names | Stage D names | "Signed in now" listing | Listing code | — |
| 15-06-c1 Platform audit log | ✓ | — | — | — | — |
| 16-03-c1 Accept invitation | No | Outbox and mailer | — | — | — |
| 16-04-c1 Password reset by link | No | Outbox and mailer | — | — | — |
| 16-05-c1 Platform sign-in | Partly: sign-in, two-step, session | — | Enrolment-code parameter (E10) | — | — |
| 16-06-c1 Platform session and navigation | ✓ | — | — | — | — |

### Imported screens inherited from the 2026-12-08 handoff

| Group | Approved design reference | Readiness | Not tested |
| --- | --- | --- | --- |
| Payroll and tax (08-xx, 09-xx), including 08-11, 08-14, 09-01 and 09-04 at `/me/payroll` | Yes; routes fixed by X-28 | **Deferred**: payroll is blocked until its rules are approved | Automated checks not run (prototypes can't be rendered, E7) |
| 02-05 tenant billing, 02-06 tenant branding, "View as" in 02-04 and 15-02, 05-04 IT approvals, 11-05 asset requests | **No**: archive only (X-23 to X-25, X-27) | **Deferred** | — |
| 12-03 My projects at `/me/projects` | Yes | Ready for implementation where the module's rules are approved: `listMyAssignments` exists (PRJ-004) | Automated checks not run (E7) |
| Every other imported screen | Yes | Per module: needs approved rules in `BUSINESS_RULE_DECISIONS.md` and a contract operation. Not assessed screen by screen here | Automated checks not run (E7) |
