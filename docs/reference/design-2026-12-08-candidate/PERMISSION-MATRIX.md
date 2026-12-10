# Permission matrix for security and access screens (candidate r1)

**Status:** part of the current design reference (candidate r1, approved 2026-12-08). Rows marked **Undecided** are blocked: no code may be invented or implemented until the owner decides (E3, E8, E9).

**Sources:**
- permission codes from the approved catalogue (`docs/product/ROLE_PERMISSION_MATRIX.md`, migrations 00001 to 00008);
- rights and approval triggers from design v16, sections 11.5 to 11.17.

**No code is added here.** Where no code exists, the cell says **undecided** and the decision belongs to the owner (Prompt 07).

## Legend

- **Use** means the viewer must hold the code with the *use* right. **May assign** means they must hold it with the *may assign* right, which never implies use.
- **Scope:** `b` is the viewer's branch scope; `a` is all branches. Admin-equivalence needs `a` (v16 11.14).
- **Admin-equivalent:** an all-branch holder of both `users.manage` and `access.roles.assign` (v16 11.5).
- **Extra checks:** D-1 (may assign every code), D-2 (not self), D-3 (last admin), D-12 (assignment scope), dominance (11.8), restricted set (11.17), two-step-verified session.

## Tenant screens

| Screen and action | Code and right | Scope | Extra checks | Approval | Contract |
| --- | --- | --- | --- | --- | --- |
| 04-01 View roles and their codes | `access.roles.view` use | b | — | — | Exists |
| 04-08 Edit an existing role's permissions (no custom roles: ADR-008, D18) | **Undecided** (no role-editing code in the catalogue) | a | D-2 (not a holder), D-8 (may assign every changed code), D-3; approver holds neither the role nor an approved-but-inactive grant of it | Adds a sensitive use code, or may assign for one: role-change request bound to `base_permission_version` (11.12 B). Removals: none | Missing (`listRoles`: "cannot be created or edited yet") |
| 04-08 Approve or reject a role change; cancel own request | Admin-equivalent; requester for cancel | a | Not requester; not a holder or approved-but-inactive holder; two-step session; reject needs a reason | — | Missing (Stage D) |
| 04-02 View people and their effective permissions | `users.view` use; `access.roles.view` use for grants | b | — | — | `listUsers`, `listUserRoles` exist; effective permissions view missing |
| 04-02 Disable or enable sign-in | `users.manage` use | b | D-2, D-3, dominance, restricted set | No | `disableUser`, `enableUser` exist |
| 04-02 Sign out everywhere | `users.manage` use | b | D-2, dominance, restricted set | No | `revokeUserSessions` exists |
| 04-02 Revoke a role | `access.roles.assign` use, plus may assign for every code in the role | b, within D-12 | D-2, D-3, dominance | **Never** | `revokeUserRole` exists |
| 04-03 Grant a role | `access.roles.assign` use, plus **may assign for every code** in the role | Assignment scope (D-12) | D-1, D-2, two-step session | Triggers A, B, C (11.12 A): request instead of grant | `grantUserRole` exists; approved 202 and scopes change not made |
| 04-04 Approve or reject a grant or role change | Admin-equivalent | a | Not requester, not target, not restricted for the target, not a holder of the role (role change); two-step session | — | Missing (Stage D) |
| 04-04 Cancel own request | Requester | — | — | — | Missing (Stage D) |
| 04-05 Recovery action (reactivate, change email, reset authenticator, unlink Google) | **Undecided** (Prompt 07 obligation) | a for protected targets | Not restricted for the target; no-op refused | Protected target: second approver (11.13) | Missing (Stage D) |
| 04-05 Clear protection | **Undecided** | a | Target no longer protected; not restricted | Per 11.13 | Missing |
| 04-05 Containment request (restricted actor) | **Undecided** | a | Actor in the restricted set; no pending clearance attempt | Eligible admin outside the set | Missing |
| 04-06 Second-administrator request, cancel | **Undecided** (single active org admin) | a | Active company; no open request | Platform fulfilment | Missing |
| 04-07 Company suspension request, cancel | **Undecided** (restricted all-branch admin-equivalent with no eligible approver) | a | Never the target; one open request | Platform action | Missing |
| 15-03 Audit log, export | `audit.view` use; `audit.export` use | Per contract | — | — | `listAuditEvents`, `startAuditExport` exist |
| 15-03 "Signed in now" listing for other users | **Undecided** | — | — | — | Missing |
| 04-09 Send or re-send an invitation (`inviteEmployee`, from the employee record; re-send revokes the earlier link) | `employees.invitations.create` use | b or a | Employee in scope; work email; re-send needs dominance and is refused for bootstrap grants (11.12 C) | No; approved grants are re-checked at acceptance | Exists |
| 04-09 List invited people | `users.view` use (`listUsers?status=invited`) | b | — | — | Exists; no expiry field |
| 04-09 Revoke an invitation without re-sending | **Undecided** (`admin_revoke_invitation`, Prompt 07) | b | Dominance; not self | — | Missing |
| 15-01 View security settings | `organization.settings.view` use | — | — | — | `getOrganizationSettings` exists |
| 15-01 Change security settings | `organization.settings.manage` use | — | `If-Match`; database limits; platform minimums pending | — | `updateOrganizationSettings` exists (audit `organization.settings_updated`) |
| 01-11 My sessions, devices, two-step | Self | — | — | — | Exists |
| 01-10 Recovery clearance | Self, from the qualifying session | — | Step A credentials at or before the baseline | — | Missing (Stage D) |

## Platform screens

| Screen and action | Code and right | Extra checks | Contract |
| --- | --- | --- | --- |
| 02-04, 02-08 View companies | `platform.tenants.view` | Platform session with two-step | `listTenants`, `getTenant` exist |
| 02-08 Add, suspend, reactivate a company | `platform.tenants.manage` | Suspension invalidates clearance attempts and keeps restrictions | `createTenant`, `suspendTenant`, `reactivateTenant` exist |
| 02-08 Re-issue the first-admin invitation | **Undecided** | No active admin; minimum interval undecided | Missing |
| 02-07 Fulfil a second-admin request | **Undecided** | Eligibility re-checked; recipient and token never shown | Missing |
| 02-07 Suspend from, or dismiss, a suspension request | **Undecided** | Eligibility re-checked; stale requests become dismissed | Missing |
| 15-06 Platform audit log | `platform.audit.view` | Never names tenant users | `listPlatformAuditEvents` exists |
| 16-05 Platform sign-in, two-step, enrolment, recovery codes, session, sign-out | Public sign-in; then self | Unverified session: sign-out, session read and two-step only; D22 limits; first enrolment needs the operator's enrolment code | Platform auth operations exist; enrolment-code parameter missing |

## Showing actions

Actions are shown from the server's answer for this viewer and target, never from a role name:

| Server answer | UI |
| --- | --- |
| May do it now | Button enabled |
| May do it, but it needs approval | Button labelled "Request approval", with the reason |
| Temporarily unavailable (last admin, pending clearance, already open, too soon) | Button disabled, reason shown |
| Never available to this viewer (no code, outside scope, self) | Hidden; a direct URL shows 403 |
| Restricted for this target | Disabled, with the restricted-actor explanation and the containment route |
