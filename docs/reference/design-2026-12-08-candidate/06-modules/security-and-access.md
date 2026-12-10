# Security and access (candidate r1)

**Status:** part of the current design reference (candidate r1, approved by the owner on 2026-12-08, with limitations: `.project/design-handoff-2026-12-08/CANDIDATE_R1_APPROVAL.md`). Approval covers the design. Implementation readiness is §18: workflows marked *not ready*, *partly ready* or *blocked* may not be built beyond what their API dependency allows.

**Source of truth:**
- security design v16, `docs/security/TENANT_CONTEXT_DESIGN.md` (sections 11.1 to 11.17);
- the contract, `openapi/openapi.yaml`;
- the decisions, `.project/BUSINESS_RULE_DECISIONS.md`;
- the permission catalogue, `docs/product/ROLE_PERMISSION_MATRIX.md`.

Where this document and those disagree, they win.

**Who:**
- org admins (all-branch or branch-limited);
- users who may assign some permissions;
- the person concerned by a security change;
- platform admins;
- every user, for their own security settings.

**Screens** (all in `03-screenshots/{desktop,tablet,mobile}/{light,dark}/`, prototypes in `08-prototype-source/security/`):

| ID | Screen | File |
| --- | --- | --- |
| 04-01-c1 | Roles and permissions | `04-01_users-roles-permissions-c1.png` |
| 04-02-c1 | Person: effective permissions and grants | `04-02_user-access-and-grants-c1.png` |
| 04-03-c1 | Grant a role (delegation states) | `04-03_grant-role-delegation-c1.png` |
| 04-04-c1 | Security requests | `04-04_security-requests-c1.png` |
| 04-05-c1 | Account recovery and restricted actors | `04-05_account-recovery-restricted-actors-c1.png` |
| 04-06-c1 | Second administrator request | `04-06_second-administrator-request-c1.png` |
| 04-07-c1 | Company suspension request | `04-07_company-suspension-request-c1.png` |
| 02-07-c1 | Platform: second-admin and suspension requests | `02-07_platform-requests-c1.png` |
| 02-08-c1 | Platform: company security | `02-08_platform-company-security-c1.png` |
| 16-03-c1 | Accept invitation | `16-03_accept-invitation-c1.png` |
| 16-04-c1 | Password reset by emailed link | `16-04_password-reset-link-c1.png` |
| 01-10-c1 | Recovery clearance | `01-10_recovery-clearance-c1.png` |
| 01-11-c1 | My profile: security | `01-11_security-and-sessions-c1.png` |
| 15-03-c1 | Audit log | `15-03_audit-log-c1.png` |
| 15-06-c1 | Platform audit log | `15-06_platform-audit-log-c1.png` |
| 01-05-c1 | Notifications | `01-05_notifications-c1.png` |

Each prototype page shows the main view and then every state as a labelled frame ("State: …").

## 0. Rules every screen follows

1. **PostgreSQL decides.** Every rule here is enforced in the database (design v16). The UI only shows what the server says the viewer may do. A hidden or disabled button is a convenience, never a control.
2. **Actions never come from a role name.** Whether an action shows depends on the server's answer for this viewer and this target: the codes they may use, may assign, their branch scope, admin-equivalence, and the target's protection and restrictions. A persona label ("HR", "Org admin") is display text only.
3. **Use and may assign are different rights.** *Use* lets the holder do the action. *May assign* lets the holder give that permission to others; it never lets them use it (v16 11.5). The UI shows the two in separate columns or pills and never merges them.
4. **Branch scope belongs to the grant**, not the role. Scopes are `all` or a list of branches (contract scopes `[branch, all]`).
5. **No optimistic UI for security actions.** Show "Saving…" until the server answers, because a grant may come back as a pending request (202) instead of a grant (201).
6. **Generic refusals.** An absent or foreign target gives the generic not-found (`ACB04`). A changed version gives the stale state (`412`, `ACB06`). Delegation and restricted-actor refusals show the reason only to the actor, never another company's data (proposal §4, pending). PostgreSQL `DETAIL` text is never shown.
7. **No secrets on screen.** Tokens, codes, hashes, invitation links and email addresses of bootstrap recipients never appear in the UI, audit details or notifications. The platform never sees a tenant's recipient or token.
8. **Worst-case data (break-ui review, `zz-worst-case-04-02-04-04.html`).**
   - **Reason fields** (reject, 500 characters in the contract) are multi-line textareas, 96–200px tall, scrolling inside, with an "n / 500" counter.
   - **Dates and times** in tables never wrap.
   - **Names and emails** wrap; they are never truncated in tables. Display names allow up to 200 characters and emails up to 320.
   - **Initials** come from grapheme clusters, so Tamil names give correct initials such as "சு".
   - **Scrolling tab rows** at 390px show an edge fade.
   - **Counts** use Indian grouping (`Intl.NumberFormat('en-IN')`) and plural rules.
9. **Not invented here.** The candidate adds no permission code, approval rule, notification type, email kind, event name, lifetime value or recovery bypass. Where v16 leaves something open, the screen says so ("pending", "undecided", "from the server").

## 1. Role delegation and may assign (04-01, 04-03)

**Rule:** v16 11.5 (D-1 to D-12), approved.

- 04-01 lists each role's codes with **Use**, **May assign** and **Sensitivity** columns, the role version and who changed it last.
- Granting needs may assign for **every** code in the role (D-1). If one code is missing, the whole grant is refused, never granted in part (04-03, "Role contains a code you can't assign").
- Nobody grants to themselves (D-2) or acts on their own access (04-02, "Viewing your own access").
- **Dominance (v16 11.8):** disable, sign out and revoke appear only when the viewer can assign every right the target holds, across the target's branches (04-02, "Your rights are narrower").
- The last active org admin cannot be disabled or lose the role (04-02, "Last organization administrator").
- Role editing (Prompt 07) adds sensitive codes, or may assign for them, through a role-change request (§3). Removing a code takes effect at once.

## 2. Branch-scoped assignment (04-03)

**Rule:** v16 D-12, approved.

- The branch picker shows only the assigner's assignment scope. "All branches" is disabled with its reason when the assigner's scope is narrower. Branches outside the scope are named in a hint, never selectable.
- Admin-equivalence needs an all-branches grant (v16 11.14). Branch-limited administrators cannot approve security requests (04-04, "Branch-limited administrator").
- Organisation structure changes need an all-branches grant (Gate 1 F3).

## 3. Sensitive changes and second approval (04-03, 04-04)

**Rule:** v16 11.7 and 11.12 A, approved. Sensitive codes are the eight seeded `sensitive = true` in v16: employees bank, records and documents (view and manage), and projects billing (view and manage).

A request, not a grant, is created when:
- **Trigger A:** the grant would make the target admin-equivalent;
- **Trigger B:** the target gains may assign for a sensitive code;
- **Trigger C:** the target gains use of a sensitive code;
- a role edit adds a sensitive use code or may assign for one, even with no holders.

**The approver must be:**
- an all-branch, admin-equivalent org admin;
- signed in with two-step verification;
- not the requester and not the target;
- not in the target's restricted set;
- for a role change, holding neither the role nor an approved-but-inactive grant of it (v16 11.12 B).

**Binding.** Approval binds the role version recorded in the request. If the role changed, the request becomes **invalidated** (04-04, "Role changed after the request"), never silently re-pointed. A request someone else already decided shows "already decided"; nothing changes.

**Single-admin company.** The request stays pending with no time limit and no bypass, and the screen points to the second-administrator route (04-03, "Would create an administrator, single-admin company").

**Reject** needs a reason (v16 11.7). The requester can **cancel** their own pending request. Who is told about the outcome, and with which notification type, waits for the Stage D proposal (§3).

## 4. Grant states (04-02)

| State | Meaning | Gives access | Shown as |
| --- | --- | --- | --- |
| Active | Granted, and the person's account is active | Yes | Green pill; Revoke if the viewer dominates |
| Approved, waiting for acceptance | Approved for an invited person | Counts toward effective rights and protection; no sign-in yet | Neutral pill (from the server) |
| Pending second approval | A request (§3) | **No** | Amber pill; "View request" |
| Rejected | The request was rejected | No | Red pill, decider and date |
| Revoked | Removed at once, with no second approval. The revoker still needs may assign for every code in the role, and D-3 (an active administrator remains) and dominance apply | No | Neutral pill; history comes from the audit log |
| Invalidated | The request lost its binding (role version or account state changed) | No | Neutral pill, reason |

**Effective permissions** in 04-02 combine active and approved-but-waiting grants into rows of code, right (use, may assign), branch scope and source roles. Pending requests never appear there.

## 5. Second-administrator request (04-06)

**Rule:** v16 11.11, approved, including both clocks. A request expires after 604,800 seconds (7 days) unfulfilled; the fulfilled invitation lasts 259,200 seconds (72 hours) and is neither extended nor re-sent.

- Available only to the single active org admin of an active company with no open request (04-06, "Not available").
- The form collects the recipient's email and display name. Status shows requested → fulfilled → waiting for acceptance → completed, with the server's expiry times.
- On acceptance the checks run again. If anything changed, the administrator grant becomes an ordinary request needing approval (04-06, "Checks failed at acceptance").
- Expired request, expired invitation and cancellation are shown; a new request can follow.

## 6. Platform fulfilment of a second-admin request (02-07)

- The platform list shows the request ID, company, requested time and expiry. **It never shows the recipient's address or the token.**
- **Fulfil** grants the default org admin role and emails the invitation through the outbox. A refusal shows one generic message: expired, administrators changed, or the platform admin is not eligible.
- **Permission code:** not decided (Prompt 07). The screen shows the action; who may use it is the owner's decision.

## 7. First-administrator invitation re-issue (02-08)

**Rule:** v16 11.3 and 11.12 C, approved; `first_admin_reissue_min_seconds` is **undecided**.

- Only while no administrator of the company is active. Re-issue revokes the open invitation and emails a new one to the same address.
- "Too soon" shows the server's next-allowed time and says the interval is undecided; no value is invented.
- **Add company** collects name, employee code prefix, time zone and the first administrator's name and email. Default roles are copied from the approved set. The platform admin never sees the token.

## 8. Invitation expiry and acceptance (16-03)

**Rule:** v16 11.1 and 11.12, BR-AUTH-003, BR-SEC-001. The contract has `inspectInvitation` and `acceptInvitation` (token and new password) and Google `accept_invitation`.

- **One step:** the emailed link carries a single-use token. The page inspects it (company name, email, display name, expiry and methods come from `InvitationSummary`), then the person sets a password or continues with Google. Accepting activates the account and signs them in.
- **No 6-digit code. No Aadhaar, bank or document collection before activation** (BR-DATA-002 undecided). Those belong to the employee's profile under their own permissions, after sign-in.
- **Privileged roles** then enrol two-step verification (QR and key, 6-digit authenticator code) and see recovery codes once. This is TOTP enrolment, not an emailed code.
- **Invalid, expired, used, or suspended company:** one generic message with no detail about which.
- **Expiry:** the second-admin invitation is 72 hours (approved). The ordinary invitation lifetime (`invitation_max_seconds`) is **undecided**, so the screen shows only the server's `expiresAt`.
- Re-sending revokes the earlier invitation (v16 11.12 C). Re-issue to take an approved grant is checked again at acceptance.

## 9. Account recovery (04-05)

**Rule:** v16 11.13 and 11.17, approved. Recovery actions are exactly reactivate, change email, reset authenticator and unlink Google. Clearing protection and unlocking are not recovery actions. **Permission codes for these actions are undecided** (Prompt 07 obligation); the screens show the action, not a code.

- **Unprotected target:** the action runs at once and is audited, and the actor joins the target's restricted set.
- **Protected target** (admin-equivalent, holds a sensitive use or may-assign right, or carries the sticky `recovery_protected` flag): a request bound to the target's current account state. Approval follows §3's approver rules, and the approver who performs it also joins the restricted set.
- No-op actions (reactivating an active account, the same email) are disabled with the reason.
- **Clear protection** (`clear_protection`) is an account action that always needs a second approval. It is refused, and shown disabled with the reason, while the target is *protected now*: they hold admin-equivalent or sensitive rights (active or approved-but-inactive), or a request that would give them such rights is pending (v16 11.13). The sticky flag alone doesn't block it.

## 10. Restricted actors and containment (04-05)

**Rule:** v16 11.17, approved.

A restricted actor cannot, for that target:
- recover the target again;
- request or approve gated changes;
- clear the target's protection;
- disable the target, sign them out, or revoke their trusted devices.

A refused attempt shows a plain explanation, is audited, and notifies the other admin-equivalent users. How refusals are recorded is pending (proposal §4).

- **Containment:** a restricted actor may **request** disable, sign out and revoke trusted devices. An eligible all-branch org admin outside the restricted set approves, and approval runs the actions at once. While a clearance attempt is pending, containment cannot be filed or approved (04-05, "Clearance attempt pending").
- **No eligible approver:** the actor can still revoke roles now, use the second-administrator route, or file a suspension request (§12). There is no bypass.

## 11. Recovery clearance (01-10)

**Rule:** v16 11.17, approved. `email_verification_seconds` is **undecided**.

- **Step A:** a fresh sign-in with credentials from before the recovery (password or Google, plus authenticator) creates a clearance attempt. The person **and the company's admin-equivalent users are notified** that clearance started (v16 11.17; notification types are pending the Stage D proposal). A banner says protection stays on until the email is verified. Restrictions stay in place.
- **Step B**, only from the same session:
  - *email unchanged:* send a single-use link to the current address;
  - *email changed by a recovery:* the person must choose a new address that differs from every address set by a recovery, and the link goes there.

  Opening the link asks for re-authentication, then clears every active restriction.
- **Ended attempts:** expiry, cancellation, sign-out, a new recovery, a credential change or a company suspension all invalidate the attempt; the person starts again from Step A.
- **No original sign-in methods left:** for example after an authenticator reset. Protection cannot be cleared; there is no expiry and no override, and the screen says so plainly.
- While restricted, with an email set by a recovery, password reset sends nothing and returns the usual generic answer (v16 11.6).

## 12. Company suspension request (04-07, 02-07)

**Rule:** v16 11.17, approved. Reason codes are exactly *hostile or compromised account* and *other*. No free text is collected.

- Available only when no eligible approver exists for containment of the target and no request is open.
- **The target is never notified and never sees the request.** No notification, banner, audit entry visible to them, or badge reveals it.
- The platform sees only company, reason code, time and status. It never sees who filed it or whom it concerns, and acts by **Suspend company** or **Dismiss**. A request that is no longer eligible is dismissed automatically and shows that outcome.
- The filer, or another administrator restricted for the same target, can cancel it.

## 13. Suspension handling and reactivation (02-08)

**Rule:** D2 and v16 11.3, 11.10 and 11.17. The contract has `suspendTenant` and `reactivateTenant`.

- **Suspend:** everyone in the company is signed out and cannot sign in. Pending clearance attempts are invalidated; restrictions are kept. Invitation acceptance and reset show the generic message.
- **Reactivate** restores sign-in only. Restrictions stay; people clearing recovery start again from Step A. A second-admin request filed before the suspension may still be fulfilled; new requests cannot be filed while suspended.
- Billing states are **not** suspension (X-24, deferred).

## 14. Sessions and security activity (01-11, 15-03)

- **Self** (contract exists): my sessions (current marked, sign out others), trusted devices (forget), password change (signs out other sessions), two-step status, regenerate recovery codes, remove authenticator. "Trust this device" and "keep me signed in" are for non-privileged roles only (BR-SEC-001).
- **Another person's sessions:** "Sign out everywhere" exists (`revokeUserSessions`, subject to dominance and restrictions). **Listing** another person's sessions has no contract operation or permission code; the "Signed in now" tab is shown as pending.

## 15. Tenant audit history (15-03)

**Presentation:**
- Columns: time (database time), actor (user, system, or unauthenticated), action name, target, request ID. Detail sheet: before and after values, role version, branches.
- **Unauthenticated events:** no user and no IP address until trusted-proxy handling exists (Prompt 07). Attempts on unknown accounts belong to no company and are not shown.
- **Names:** approved contract names are shown verbatim in monospace (for example `user.role_granted`, `auth.sign_in_failed`). Stage D names are **pending** (proposal §2): the screen shows a plain description with a "name pending" tag and never invents a name.
- **Never shown:** tokens, passwords, codes, hashes or secrets. Audit rows cannot be edited or deleted.
- **Not in the tenant audit view:** a suspension request is never visible to its target. Who may see which security events is a Prompt 07 decision with the audit permission codes.
- Filters: actor, action, date. Export starts a job (`startAuditExport`). Loading, filtered-empty and error states are shown.

## 16. Platform audit history (15-06)

- Separate page and data from tenant audit. Columns: time, platform admin, action, company, outcome.
- Platform events never name a company's users. Approved names (`platform.tenant_created`, `platform.tenant_suspended`, `platform.sign_in_failed`) are shown; Stage D platform names are pending.

## 17. Notification center (01-05)

See `notifications.md` (candidate section).
- Existing notification types and preferences follow the contract.
- **No security notification type is approved**: the titles shown are illustrative and labelled.
- The contract allows mandatory types that can't be turned off (its example is "a security alert"; turning one off returns 422). Which security types exist, and which are mandatory, is pending the Stage D proposal §3, so 01-05 labels its security row as illustrative.
- The target of a suspension request receives nothing about it.

## 19. Role editor (04-08), candidate r1 refinement

**Rule:** v16 11.12 B, D-2, D-3, D-8 and D18, approved. **No contract operation exists** (`listRoles`: "Roles cannot be created or edited yet"). **No role-editing permission code exists** in the catalogue. Prompt 07 and the owner decide both. Only existing roles are edited; custom roles are a later decision (ADR-008).

- **Rows:** every catalogue code, with separate **Use** and **May assign** boxes and a **Sensitive** tag. Codes can't be typed in. A box for a code the editor may not assign is disabled, with the reason as a tooltip and as text (D-8).
- **Branch scope:** not part of a role. The "Who this affects" panel lists each holder, including approved-but-inactive grants, with the branches from their grant and what they gain or lose.
- **Effective permissions:** the panel is the server's answer for the proposed set (contract gap: effective-permissions view, `PROMPT07_DEPENDENCIES.md` §12).
- **Second approval:** a change that adds a sensitive use code, or may assign for one, becomes a request bound to `base_permission_version`. Until approval, holders keep the old set. Approver rules are in §3.
- **States:** requested (pending, the requester can cancel); approved and applied (new version; other open requests bound to the role are invalidated); removal only (applied at once with no second approval; D-8 and D-3 still apply); rejected with a reason.
- **Refusals:** stale version (412); a role the editor holds (D-2); a code the editor may not assign (D-8, refused as a whole); no active administrator would remain (D-3); nothing changed (button disabled); an approver who holds the role or an approved-but-inactive grant of it.

## 20. Ordinary invitation administration (04-09), candidate r1 refinement

**Rule:** HR-005 and v16 11.12 C/D, approved. **Contract:** `inviteEmployee` (`POST /employees/{employeeId}/invitation`, `employees.invitations.create`, branch or all scope, audit `user.invited`, 202 `Invitation {userId, email, expiresAt}`). "Re-sending revokes the earlier invitation. The employee needs a work email."

- **Create:** from the employee record. The work email comes from the record and can't be edited here. No token or link is ever shown.
- **Pending invitations:** `listUsers` with `status=invited`. The list has no expiry field (contract gap). Expiry appears only from the 202 answer.
- **Re-send:** the only re-issue path the contract allows. It revokes the earlier link, goes to the same address, and needs dominance over the target (v16 11.12 C). Bootstrap invitations use only the platform paths.
- **Revoke without re-sending:** **not available**. `admin_revoke_invitation` is a named Prompt 07 function with no contract operation or permission code. The screen says so and points to disabling sign-in.
- **Expiry:** from the server. `invitation_max_seconds` is undecided, so no lifetime is shown or chosen.
- **Acceptance:** one transaction. Every grant is checked again. A failing gated grant becomes a new pending request; another failing grant is removed and the admins are told (v16 11.12 D).
- **Invalidation:** a link stops working when it is used, expires, is re-sent, or the company is suspended. The person sees 16-03's expired-link state.
- **Refusals:** no work email; already active; outside scope or not dominant; rate limited (429).

## 21. Platform administrator sign-in (16-05, 16-06), candidate r1 refinement

**Rule:** X-14, BR-SEC-001 and D22 (approved 2026-12-07). **Contract:** `platformSignIn`, `verifyPlatformTwoStep`, `startPlatformTotpEnrolment`, `confirmPlatformTotpEnrolment`, `regeneratePlatformRecoveryCodes`, `getPlatformSession`, `platformSignOut`.

- **Separate page:** separate from tenant sign-in. Email and password only; no Google, no "keep me signed in", no trusted devices.
- **Two-step is mandatory.** An unverified session can only sign out, read the session and use the two-step operations.
- **First set-up:** needs the operator's one-time enrolment code (v16 11.6). *Contract gap:* `startPlatformTotpEnrolment` doesn't accept it yet. Recovery codes are shown once.
- **D22 values on screen:** lockout after 5 failures in 15 minutes for 15 minutes; 3 wrong codes, then a 15-minute lock; idle 30 minutes; absolute 12 hours. Failure messages never say whether an account exists.
- **Session security:** verified state, idle and absolute end times (`PlatformSession.idleExpiresAt`, `absoluteExpiresAt`), regenerate recovery codes, sign out. Self-service password change has no operation yet (v16 11.6).
- **Navigation:** Overview, Companies and Audit log only. No tenant-data access and no view-as.

## 22. Settings 15-01, security settings only, candidate r1 refinement

**Approved scope:** the 11 BR-SEC-001 settings in `OrganizationSettings`, with the approved ADR-007 defaults:
- password minimum length 12 (12–128);
- lockout 5 attempts in 15 minutes, for 15 minutes;
- 3 code attempts, then a 15-minute lock;
- idle 30 minutes for privileged roles, 480 for others;
- absolute 12 hours;
- keep signed in 30 days;
- trusted device 30 days.

`getOrganizationSettings` needs `organization.settings.view`. `updateOrganizationSettings` needs `organization.settings.manage`, is audited as `organization.settings_updated`, and uses `If-Match`.

- **Fixed rules, shown as text and not editable:** password character classes, and two-step mandatory for privileged roles.
- **Validation:** inline per field (`aria-invalid` and `aria-describedby`), plus an error summary on save. Ranges beyond the database limits are pending (platform minimums).
- **States:** saved ("applies to new sign-ins and sessions"); changed by someone else (412); view only; leaving with unsaved changes.
- **Not designed, and not approved:** the company profile, logo and seal, home dashboard, formats, payroll, attendance and notification sections of the original 15-01 spec. Also the IP allow-list, tenant branding, billing and Aadhaar storage (deferred). They stay out until rules and contract operations exist.

## 18. Readiness

"Ready" means an approved business rule **and** an existing API dependency (contract operation and database function). A screen alone never makes a workflow ready.

| # | Workflow | Business rule | API dependency | Status |
| --- | --- | --- | --- | --- |
| 1 | Role delegation, may assign | Approved (v16 11.5) | `grantUserRole` exists; its approved 202 and scopes change is not made; Stage D 00009 not implemented | **Not ready**: contract change and Stage D |
| 2 | Branch-scoped assignment | Approved (D-12) | As 1 | **Not ready** |
| 3 | Sensitive second approval | Approved (11.7, 11.12 A) | Request and decision operations missing; Stage D | **Not ready** |
| 4 | Grant states | Approved | `listUserRoles` exists; request states need Stage D operations | **Partly ready**: active and revoked only |
| 5 | Second-admin request | Approved, clocks approved | Operations missing; Stage D | **Not ready** |
| 6 | Platform fulfilment | Approved | Operations and permission code missing | **Not ready** |
| 7 | First-admin re-issue | Approved; minimum interval **undecided** | Operation missing | **Not ready** |
| 8 | Invitation acceptance | Approved; `invitation_max_seconds` **undecided** | `inspectInvitation`, `acceptInvitation` exist; outbox and mailer key table (Stage D, Prompt 07) not built | **Not ready**: lifetime decision and Stage D |
| 9 | Account recovery | Approved; permission codes **undecided** | Operations missing; Stage D | **Not ready** |
| 10 | Restricted actors, containment | Approved; refusal recording **pending** (proposal §4) | Operations missing; Stage D | **Not ready** |
| 11 | Recovery clearance | Approved; `email_verification_seconds` **undecided** | Operations missing; Stage D | **Not ready** |
| 12 | Suspension request | Approved | Operations missing; Stage D | **Not ready** |
| 13 | Suspend and reactivate | Approved (D2, v16) | `suspendTenant`, `reactivateTenant` exist; clearance invalidation is Stage D | **Partly ready**: suspend and reactivate; effects need Stage D |
| 14 | Sessions and security (self) | Approved (BR-SEC-001) | Self operations exist | **Ready for Prompt 07**; admin listing **not ready** (no operation or code) |
| 15 | Tenant audit | Approved (Gate 1 decision 5) | `listAuditEvents`, `startAuditExport` exist | **Ready** for existing names; Stage D names pending |
| 16 | Platform audit | Approved | `listPlatformAuditEvents` exists | **Ready for Prompt 07** |
| 17 | Notification center | Contract; event list NOTIF-005 **proposed** | Notification operations exist | **Partly ready**: existing types only; security types and the event list pending |

| 19 | Role editor | Approved (11.12 B, D-2, D-3, D-8) | No contract operation; no permission code; Stage D | **Blocked** pending owner approval of E8 and the contract change. Design reference only |
| 20 | Invitation administration | Approved (HR-005, 11.12 C/D) | `inviteEmployee` and `listUsers?status=invited` exist; revoke operation and code missing; `invitation_max_seconds` undecided | **Partly ready**: send and re-send only. Revocation **blocked** pending E9 |
| 21 | Platform sign-in | Approved (X-14, BR-SEC-001, D22) | Platform auth operations exist; enrolment-code parameter missing | **Partly ready**: sign-in and two-step. First enrolment **blocked** pending E10 |
| 22 | Settings 15-01 (security) | Approved (BR-SEC-001, ADR-007 defaults) | `getOrganizationSettings`, `updateOrganizationSettings` exist | **Partly ready**: contract and approved defaults exist; allowed ranges (platform minimums) pending, so the UI enforces only the database limits |

"Ready for Prompt 07" still means Prompt 07 builds the handlers; no Go API exists yet.
