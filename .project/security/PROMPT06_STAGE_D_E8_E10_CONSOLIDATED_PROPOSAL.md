# Consolidated Stage D and E8–E10 contract decision proposal

- **Date:** 2026-12-08.
- **Status:** **PROPOSAL. Nothing in this document is approved or implemented.** Every permission code, operation, schema, audit name, notification type, parameter and HTTP mapping below needs explicit owner approval.
- **Scope:** Stage D naming (migration 00009) plus the three items blocked in `.project/design-handoff-2026-12-08/CANDIDATE_R1_APPROVAL.md` §4: E8 role editing, E9 invitation revocation and E10 first platform authenticator enrolment.
- **Builds on:** `.project/security/PROMPT06_STAGE_D_NAMING_PROPOSAL.md` (the "naming proposal"). This document repeats its lists in full so it can be approved on its own, and marks every addition with **[new]**.
- **Sources:**
  - design v16, `docs/security/TENANT_CONTEXT_DESIGN.md` (frozen), cited as "v16 §…";
  - the contract, `openapi/openapi.yaml`, cited by `operationId`;
  - migration `db/migrations/00008_tenant_binding_credentials.sql`, cited as "00008".

## 0. Confirmed inputs and what this document does not decide

**Confirmed by the owner, used as given:**

- Candidate r1 is the approved design reference, and both AGENTS.md reference updates remain.
- X-28 routes: `/me/payroll`, `/me/payroll?tab=ytd`, `/me/payroll?tab=decl`, `/me/payroll?tab=proofs`, `/me/projects`.
- Editing **existing** roles is permitted in principle, under authorization and approval controls. Creating role definitions stays deferred (v16 D18, ADR-008).
- Revoking an invitation without re-sending it is approved in principle.
- First platform authenticator setup must accept and validate a one-time enrolment code.
- Delegation refusals and restricted-actor refusals write a durable `user.action_refused` row and return a structured result (Part F).

**Not decided here, and not invented:**

- No lifetime value. `invitation_max_seconds` and the other D21 lifetimes stay pending (decision P2). Where this proposal needs a lifetime, it names a parameter and leaves the value to the owner.
- No HR, attendance, leave, payroll, tax or statutory rule. Payroll stays blocked.
- No notification type or outbox kind beyond the naming proposal §3. Part E adds none.

**How to approve.** Each decision has an ID (A1, B1, …) in the decision register in Part G §G.1. The owner can approve, reject or amend each one.

---

## Part A — E8: editing an existing role

### A.1 What v16 already fixes

| Rule | Source |
| --- | --- |
| Role permissions change only through `admin_request_role_change(role_id, proposed)` and `admin_approve_role_change(request_id, base_permission_version)`. The functions check codes against `app.permission_codes` and edit existing roles only | v16 §6 admin function table, note under it; D18 |
| Reject and cancel: `admin_reject_role_change(request_id, reason)`, `admin_cancel_role_change(request_id)` | v16 §6 admin function table |
| `proposed` is the complete new set of (code, kind) pairs, sorted. `kind` is `use` or `may_assign` | v16 §11.12 B |
| On request: D-2 (the requester does not hold the role), D-8 (`may_assign` for every changed code), D-3 (an active admin-equivalent user remains). If `app.approval_required` is false, the change applies at once; otherwise the request is pending | v16 §11.12 B |
| Approver: an active admin-equivalent user with a verified session; not the requester; holds neither the role nor an approved-but-inactive grant of it. Under the company lock, the role's version must still equal `base_permission_version`. D-3, D-8 and the requester's rights are checked again. Approval applies atomically, increases `permission_version`, and invalidates every other open request (grant or change) bound to the role | v16 §11.12 B |
| Approval triggers A (becomes admin-equivalent), B (gains `may_assign` for a sensitive code) and C (gains `use` of a sensitive code). For a role edit, the affected users are every current holder, including approved-but-inactive grants, plus the role itself. An edit that adds a sensitive `use` code, or `may_assign` for one, needs approval even with no holders | v16 §11.12 A |
| While a request is open, existing grants keep the old permission set | v16 §11.7 "After activation" |
| Removing a sensitive code takes effect immediately and needs no approval. D-3 and dominance still apply | v16 §11.7 "After activation"; §11.13 "Immediate actions" |
| A restricted actor may not request or approve a gated change, including role edits that affect the target | v16 §11.17 "What a restricted actor may not do" |
| Statuses: `pending`, `approved`, `rejected`, `cancelled`, `invalidated` ("as in 11.7"). No automatic expiry | v16 §11.12 B, §11.7 |
| Every function that changes role permissions locks the company row (`FOR NO KEY UPDATE`) and requires read-committed isolation | v16 D-5 |

### A.2 Permission code (decision A1)

v16 names no permission code for the role editor. It requires a `use` right to run the operation (§11.8 pattern) and per-code delegation rights for the content (D-8).

**Recommended: Option A1-a. Reuse `access.roles.assign`.**

| Aspect | Proposal |
| --- | --- |
| Code | `access.roles.assign` (existing; tenant scope, `admin_assignable`, `sensitive = false`, 00008 seed) |
| Use or delegation | **Both, for different things.** `use` of `access.roles.assign` authorizes the operation. Effective `may_assign` for **each changed (code, kind) pair** authorizes the content (D-8). `may_assign` never implies `use`, and never grants access to data (v16 §11.7) |
| Why | No new catalogue code, so no D-7 migration, no change to the admin-equivalence definition and no change to the role matrix. D-8 and triggers A–C already bound what an editor can do |

**Alternative: Option A1-b. A new code `access.roles.edit`** (tenant scope, `admin_assignable`, `sensitive = false`).

- It separates "grant existing roles" from "redefine roles for every holder".
- Cost: a D-7 migration. It adds `may_assign` to every role whose holders are admin-equivalent and asserts the admin count is unchanged. It also needs a role-matrix decision on who gets `use`, and updates to `check-permission-codes.mjs`, the contract catalogue and `app.default_role_permissions` (v16 §11.12 H).

Either option keeps the use / may_assign distinction intact.

### A.3 Branch scope (decision A2)

- A role has no branch scope. Branch scope lives on grants (`user_roles`, `user_role_branches`).
- An edit changes the rights of every holder in every branch.
- **Proposal:** the requester must hold `use` of the A1 code through a grant covering **all branches** (v16 D-12 assignment scope "all branches"). Branch-limited holders may not request role changes.
- **Approvers** are already all-branch by definition: admin-equivalence needs all-branch grants (v16 §11.5, §11.14).
- **Basis:** this applies D-12 ("a grant with `all_branches` requires an assignment scope of all branches"), because an edit affects all-branch grants. v16 does not state it for role editing in so many words, so it needs approval.

### A.4 Which changes need second approval

No new rule. `app.approval_required` (v16 §11.12 A) decides, comparing each affected user's effective state before and after:

| Change | Approval |
| --- | --- |
| Adds `use` of a sensitive code (the 8 codes in v16 §11.7) | **Required**, even with no holders |
| Adds `may_assign` for a sensitive code | **Required**, even with no holders |
| Makes any holder, including an approved-but-inactive one, admin-equivalent | **Required** (Trigger A) |
| Adds only non-sensitive `use` or `may_assign`, and no holder becomes admin-equivalent | Applies at once |
| Removes any `use` or `may_assign` row | Applies at once (v16 §11.7, §11.13). Refused if D-3 fails |
| Mixed: removals together with a gated addition | One request, all-or-nothing. **Decision A3:** the removals wait for approval together with the additions. The alternative is to split the request, which v16 does not describe. While it is pending, the old set stays in force (§11.7) |

### A.5 Operations (decision A4)

All are tenant operations with `security: session + csrfToken`, `x-acube-rate-limit: standard-write` (`standard-read` for reads) and `x-acube-sensitivity: internal`.

| operationId | Method and path | Permission and scope | Database function | Audit (`x-acube-audit`) |
| --- | --- | --- | --- | --- |
| `requestRoleChange` | `POST /roles/{roleId}/change-requests` | A1 code, scope `all` (A2) | `admin_request_role_change` | `role_change.applied` if applied at once; `role_change.requested` if pending |
| `listRoleChangeRequests` | `GET /role-change-requests` | `access.roles.view`, scope `all` | Read function, Prompt 07 | none |
| `getRoleChangeRequest` | `GET /role-change-requests/{requestId}` | `access.roles.view`, scope `all` | Read function, Prompt 07 | none |
| `approveRoleChangeRequest` | `POST /role-change-requests/{requestId}/approve` | Admin-equivalent (v16 §11.12 B). The contract lists `access.roles.assign`, scope `all`, plus a `resourceCheck` naming the full approver rule | `admin_approve_role_change` | `role_change.applied` |
| `rejectRoleChangeRequest` | `POST /role-change-requests/{requestId}/reject` | Any active admin-equivalent user other than the requester (as in v16 §11.7) | `admin_reject_role_change` | `role_change.rejected` |
| `cancelRoleChangeRequest` | `POST /role-change-requests/{requestId}/cancel` | The requester only | `admin_cancel_role_change` | `role_change.cancelled` |

`listRoles` keeps its path. Its description changes from "cannot be created or edited yet" to "cannot be created (ADR-008); permissions are edited through role-change requests".

**Not proposed:** a `PATCH /roles/{roleId}`. An edit is a request that may go pending, so it uses its own resource, like the additive 202 approved for `grantUserRole` (naming proposal §1).

**Dependency, not part of E8:** the 04-04 security-requests screen also lists grant requests. Their approve, reject and cancel operations (`admin_approve_role_grant` and the others, v16 §11.7) have no contract operations yet. They should be proposed in the same contract change, with the same shape (decision A9).

### A.6 Schemas (decision A5)

**Changes to existing schemas (additive):**

- `Role` gains `permissionVersion` (integer, minimum 1, read-only). `listRoles` returns it, and `requestRoleChange` sends it back as `If-Match`.
- `Role.permissions` today reuses `PermissionGrant` (`code`, `scope`, `branchIds`). A role's rows have no branch scope; they have a kind. **Decision A6:** add `RolePermission {code, kind}` and use it for `Role.permissions`. Changing the type of an existing property is a breaking contract change. Since no client ships yet, the proposal is to replace it now and record the change. The alternative is to add `Role.permissionRows` and deprecate the old field.

**New schemas:**

```yaml
RolePermission:
  type: object
  additionalProperties: false
  required: [code, kind]
  properties:
    code: { type: string, pattern: '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$' }
    kind: { type: string, enum: [use, may_assign] }

RoleChangeCreate:            # requestRoleChange body; header If-Match: "<permissionVersion>"
  type: object
  additionalProperties: false
  required: [permissions]
  properties:
    permissions:
      type: array
      description: The complete new set of (code, kind) pairs. Order is ignored; duplicates are refused (422).
      uniqueItems: true
      maxItems: 200          # bounded by the catalogue: 27 tenant codes × 2 kinds = 54 today
      items: { $ref: '#/components/schemas/RolePermission' }

RoleChangeResult:            # 200 (applied) or 202 (pending)
  type: object
  required: [outcome]
  properties:
    outcome: { type: string, enum: [applied, pending] }
    role: { $ref: '#/components/schemas/Role' }                 # present when applied
    requestId: { type: string, format: uuid }                   # present when pending

RoleChangeRequest:           # list and get
  type: object
  required: [id, role, basePermissionVersion, proposed, added, removed, status, requestedBy, requestedAt]
  properties:
    id: { type: string, format: uuid }
    role: { $ref: '#/components/schemas/RoleRef' }              # id, key, name (existing shape in UserRole)
    basePermissionVersion: { type: integer, minimum: 1 }
    proposed: { type: array, items: { $ref: '#/components/schemas/RolePermission' } }
    added:    { type: array, items: { $ref: '#/components/schemas/RolePermission' } }
    removed:  { type: array, items: { $ref: '#/components/schemas/RolePermission' } }
    status: { type: string, enum: [pending, approved, rejected, cancelled, invalidated] }
    requestedBy: { $ref: '#/components/schemas/UserRef' }
    requestedAt: { type: string, format: date-time }
    decidedBy: { oneOf: [ { $ref: '#/components/schemas/UserRef' }, { type: 'null' } ] }
    decidedAt: { type: [string, 'null'], format: date-time }
    decisionReason: { type: [string, 'null'] }

RoleChangeApprove:
  type: object
  additionalProperties: false
  required: [basePermissionVersion]
  properties:
    basePermissionVersion: { type: integer, minimum: 1 }

RoleChangeReject:            # same limits as DisableUserRequest.reason
  type: object
  additionalProperties: false
  required: [reason]
  properties:
    reason: { type: string, minLength: 1, maxLength: 500, description: Recorded in the audit log. }
```

`RoleRef` and `UserRef` are written as references here. If the contract has no reusable equivalents (the role shape inside `UserRole` is inline today), Prompt 07 extracts them without changing their fields.

**Responses:**

| Operation | Success | Errors |
| --- | --- | --- |
| `requestRoleChange` | `200 RoleChangeResult{applied}` + `ETag`; `202 RoleChangeResult{pending}` | 401; 403 (generic, or `RefusalProblem`, Part F); 404 (role absent or in another company, identical); 409 `no_change` (proposed set equals the current set); 412 `stale_version`; 422 `validation_failed` (unknown, platform or duplicate code); 428 `if_match_required`; 429 |
| `approveRoleChangeRequest` | `200 RoleChangeRequest{approved}` | 401; 403; 404; 409 `already_decided`; 409 `request_invalidated`; 412 `stale_version`; 429 |
| `rejectRoleChangeRequest` | `200 RoleChangeRequest{rejected}` | 401; 403; 404; 409 `already_decided`; 422; 429 |
| `cancelRoleChangeRequest` | `200 RoleChangeRequest{cancelled}` | 401; 403 (not the requester); 404; 409 `already_decided`; 429 |

The Problem `code` values `no_change`, `already_decided` and `request_invalidated` are **[new]** and need entries in `docs/api/ERRORS.md` (decision A7). `stale_version` and `if_match_required` exist already.

### A.7 Audit

All names are already in the naming proposal §2.2. Actor `user` (the bound user), written through the protected writer.

| Name | When | `entity_type` / `entity_id` | `details` (no secrets, no data values) |
| --- | --- | --- | --- |
| `role_change.requested` | Pending request stored | `role` / role ID | `request_id`, `base_permission_version`, `added`, `removed`, `triggers` (subset of `A`, `B`, `C`), `affected_user_count` |
| `role_change.applied` | Applied at once, or on approval | `role` / role ID | `request_id` (null if immediate), `approved_by` (null if immediate), `old_version`, `new_version`, `codes_before`, `codes_after` (D-6 fields), `invalidated_request_ids` |
| `role_change.rejected` | Rejected | `role` / role ID | `request_id`, `reason` |
| `role_change.cancelled` | Cancelled | `role` / role ID | `request_id` |
| `role_change.invalidated` | Version change, approval of another request, or entitlement loss | `role` / role ID | `request_id`, `cause` (`version_changed`, `other_request_approved`, `requester_not_entitled`) |
| `role_grant.invalidated` | Open grant requests bound to the role, on approval | `user` / target ID | `request_id`, `role_id`, `cause = role_changed` |
| `user.action_refused` | D-2, D-8, D-3 or restricted-actor refusal (Part F) | `role` / role ID | Part F §F.3 |

**Notifications** (naming proposal §3, unchanged): `security.approval_requested` on a pending request; `security.approval_decided` to the requester on approve or reject. Part F refusals send `security.action_refused`.

### A.8 Concurrency and stale versions

| Situation | Behaviour |
| --- | --- |
| Request with a stale `If-Match` | 412 `stale_version`. Checked under the company lock against `roles.permission_version`. Nothing is written |
| Request without `If-Match` | 428 `if_match_required` |
| Two open requests for the same role | Allowed. v16 states no one-open-per-role rule; approving one invalidates the others (§11.12 B) |
| Approve with a `basePermissionVersion` that no longer matches | 412 `stale_version`. Under the company lock, the request becomes `invalidated` (`role_change.invalidated`, cause `version_changed`), and the response says so. **Decision A8:** invalidate on the stale approval attempt, as here, or leave the request pending. v16 says invalidation happens "the next function that sees it" (§11.7), which supports invalidating |
| Two approvers at once | Company lock (D-5), then the request row; status re-checked. The loser gets 409 `already_decided`, and writes no second audit row or notification (as v16 §11.17 does for suspension decisions) |
| Approve against cancel | Same serialization; whichever commits first wins |
| Role edited directly by a migration (§11.12 H) | The statement-level `permission_version` trigger invalidates open requests. That is expected behaviour |
| Idempotency | `requestRoleChange` accepts `Idempotency-Key`, as `grantUserRole` does. Decisions are idempotent through the status check |

---

## Part B — E9: revoking an invitation

### B.1 What v16 already fixes

- `admin_revoke_invitation` is a function Prompt 07 needs. Its rule is **dominance and not self** (v16 §11.8 table: "revoking an invitation … Dominance. Not self").
- Dominance includes latent authority: approved grants waiting for acceptance (v16 §11.12 E).
- Acceptance locks the company row and then the invitation row, and re-reads the invitation under the lock (v16 §11.12 D; 00008 `app.auth_accept_invitation` calls `app.lock_company` and then `app.find_open_invitation` again).
- An invitation is open when `accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()` (00008 `app.find_open_invitation`). A CHECK constraint forbids both `accepted_at` and `revoked_at` (00004 `invitations`).
- Re-issue is refused while the user holds a grant with `bootstrap_first_admin` or `bootstrap_second_admin` provenance (v16 §11.12 C).

The invitation-send operation is **not** reused. Revocation is its own operation, function and audit name.

### B.2 Permission code (decision B1)

**Recommended: Option B1-a. Reuse `employees.invitations.create`**, plus dominance and not self.

- Anyone with this code can already revoke an invitation implicitly, because re-sending revokes the earlier one (`inviteEmployee` description). A separate revoke right would give no extra protection against such a holder.
- No new catalogue code, so no D-7 migration.

**Alternatives:**

- **B1-b:** a new code `employees.invitations.revoke` (tenant, `admin_assignable`, `sensitive = false`). This needs a D-7 migration and a role-matrix decision.
- **B1-c:** `users.manage`, to match `admin_set_user_status`. Not recommended: that function cannot touch `invited` users, and the people who invite are not necessarily the people who manage accounts.

### B.3 Operation (decision B2)

| Field | Proposal |
| --- | --- |
| operationId | `revokeEmployeeInvitation` |
| Method and path | `DELETE /employees/{employeeId}/invitation`. Same resource as `inviteEmployee` (`POST`), different method, function and audit name |
| Security | `session` + `csrfToken` |
| `x-acube-authorization` | Permission: the B1 code. Scopes `[branch, all]`, as `inviteEmployee`. `resourceCheck`: "The employee must be in the caller's organization and branch scope; the caller must dominate the invited user (v16 §11.8, including approved-but-inactive grants, §11.12 E) and must not be that user." |
| Rate limit | `standard-write` |
| Sensitivity | `internal` |
| `x-acube-audit` | `user.invitation_revoked` |
| Request body | None |
| Database function | `admin_revoke_invitation(user_id uuid)`. Named in v16; its signature is a **[new]** proposal (decision B3). It revokes the user's one open invitation, takes no invitation ID, and so needs no lookup by token |

**Responses:**

| Status | When |
| --- | --- |
| `204` | An open invitation was revoked |
| `401` | No session |
| `403` | Generic: no permission or no branch scope. `RefusalProblem` (Part F): dominance or not-self failure. Decision B4: does dominance count as a "delegation refusal"? See §F.2 |
| `404` | The employee does not exist, is in another company, or has no sign-in account. All three answer the same way |
| `409` `invitation_not_open` **[new code]** | No open invitation: none ever, expired, accepted, already revoked, or lost a race with acceptance. One code for every case, so the response reveals no more than `listUsers` already shows to the same caller |
| `409` `bootstrap_invitation` **[new code]** | The invitation carries a grant with bootstrap provenance (§B.4) |
| `429` | Rate limited |

### B.4 Behaviour by state

| State when the locked re-read runs | Result | Audit | Notification |
| --- | --- | --- | --- |
| Open (pending, not expired) | Sets `revoked_at = now()`. The account stays `invited`. Grants recorded for the invitee stay inactive, as they always are before acceptance | `user.invitation_revoked` | None. No approved type fits, and none is invented |
| Expired, not accepted or revoked | 409 `invitation_not_open`. No change | None | None |
| Accepted | 409 `invitation_not_open`. To remove access from an active account, use `disableUser` or `revokeUserRole` | None | None |
| Already revoked | 409 `invitation_not_open`. Repeating the call is safe and changes nothing | None | None |
| Bootstrap provenance (first or second admin) | 409 `bootstrap_invitation`. Those invitations are governed only by v16 §11.10 and §11.11 (`platform_reissue_first_admin_invitation`, `admin_cancel_second_admin_request`, expiry and void). **Decision B5:** this applies the §11.12 C re-issue refusal to revocation, by analogy | None | None |

**Pending grant requests for the invitee (decision B6).** v16 does not say whether revoking an invitation invalidates `pending` role-grant requests that target the invitee.

- Recommended: **no change**. The grants can only activate at acceptance, which needs a new invitation, and acceptance re-checks everything (§11.12 C–D).
- Alternative: invalidate them, with `role_grant.invalidated`, cause `invitation_revoked` (a new cause value).

### B.5 Token invalidation

- The token itself is not deleted. `invitations.token_hash` stays for the audit trail. The row stops matching because `app.find_open_invitation` requires `revoked_at IS NULL`. `app.auth_inspect_invitation` and both acceptance functions then return nothing, so the public pages show their generic "invitation not valid" result.
- **Outbox (decision B7).** If the invitation's outbox row has not been sent yet (`sent_at IS NULL`), it is deleted in the same transaction, so a revoked token is never emailed. If it was already sent, the mailed link simply fails. This needs a mailer-side owner function, because `app.auth_email_outbox` has no runtime grant (00008). The alternative is to leave unsent rows; the mailed token is then dead on arrival.
- No raw token is read, returned or logged at any point.

### B.6 Race with simultaneous acceptance

- Both functions lock the company row first: revoke because it changes invitation state (v16 D-5); acceptance through `app.lock_company` (00008).
- Both then re-read the invitation under the lock.
- **Acceptance commits first:** the revoke's re-read finds `accepted_at` set and returns 409 `invitation_not_open`. Nothing is revoked, and no audit row is written.
- **Revoke commits first:** acceptance's re-read (`app.find_open_invitation`) finds `revoked_at` set and returns NULL. The account stays `invited`, and the caller sees the generic invalid-invitation result.
- No interleaving can leave the CHECK `accepted_at IS NULL OR revoked_at IS NULL` violated or both outcomes committed.

### B.7 Audit

- **Name:** `user.invitation_revoked`. It is already on the reserved list in the naming proposal §2.2, defined there as "revoked by a re-issue".
- **Proposal:** widen the meaning to cover both causes, with a `cause` detail.
- Actor `user` (the bound user). `entity_type` `user`, `entity_id` = the invited user's ID.
- `details`: `invitation_id`, `cause` (`reissue` or `admin_revoke`), `expires_at` of the revoked invitation, `outbox_unsent_removed` (boolean). The email address, token and hash are never recorded.

---

## Part C — E10: first platform authenticator enrolment

### C.1 What exists

- **Database (00008):** `app.platform_start_totp_enrolment(p_token, p_enrolment_token, p_secret_ciphertext)` already validates the code. It refuses when:
  - the session is invalid (`app.platform_check(p_token, false)`, two-step pending allowed);
  - the account is already confirmed;
  - no enrolment code is stored;
  - the hash does not match `app.token_hash(p_enrolment_token)` (64 lowercase hex characters only).
- On success it stores the encrypted secret, resets `otp_failed_attempts` and `otp_locked_until`, and audits `platform.totp_enrolment_started`.
- `app.platform_confirm_totp_enrolment` verifies a `platform_totp_enrol` assertion bound to the SHA-256 of that secret's ciphertext. It then sets `totp_confirmed_at` and consumes the code (`enrolment_token_hash = NULL`). It also replaces the recovery codes, and revokes the session and issues a new one.
- `app.create_platform_admin` and `app.reset_platform_admin_password` issue a new code each time; a reset clears TOTP, lockout, recovery codes and sessions. Disabling an admin revokes their sessions (`app.set_platform_admin_status`).
- **Contract gap:** `startPlatformTotpEnrolment` (`POST /platform/auth/two-step/totp`) has **no request body**, so the API cannot pass the code.
- **Database gaps:**
  - a wrong code returns `false` with no counter and no audit row;
  - the code has no lifetime ("no lifetime is defined by the design", 00008 comment; v16 §11.6 defines none).

### C.2 Operation and schemas (decision C1)

`startPlatformTotpEnrolment` keeps its operationId, path, security (`platformSession` + `csrfToken`), `x-acube-two-step: pending-allowed`, rate limit `two-step`, sensitivity `secret` and audit `platform.totp_enrolment_started`. It **gains a required request body**:

```yaml
PlatformTotpEnrolmentStart:
  type: object
  additionalProperties: false
  required: [enrolmentCode]
  properties:
    enrolmentCode:
      type: string
      writeOnly: true
      pattern: '^[0-9a-f]{64}$'
      description: One-time enrolment code issued when the platform admin was created or reset. Never returned, logged or audited.
```

**Responses** (`TotpEnrolment {secret, otpauthUri}` is unchanged):

| Status | Meaning | Problem `code` |
| --- | --- | --- |
| `200` | Code accepted. The secret is returned **once**, to this session only | — |
| `401` | No valid platform session | `unauthenticated` (existing) |
| `409` | Authenticator already confirmed (existing response) | existing |
| `422` | Code wrong, consumed, expired (if C3-b is chosen) or malformed. One code for all of them | `enrolment_code_invalid` **[new]** |
| `429` | Attempt limit reached, or rate limited. `Retry-After` is not sent for the lockout | existing `TooManyRequests` |

The body is a breaking change to an unreleased operation. `confirmPlatformTotpEnrolment` is unchanged.

**Secrets and enrolment material:**

- The enrolment code is write-only. It is never returned, stored raw, logged or put in audit `details`; only its hash exists.
- The TOTP secret is returned once in the 200 response, which is inherent to enrolment. The response carries `Cache-Control: no-store` (decision C7; the contract defines no such header today).
- The secret is never logged or audited, and is stored only as ciphertext.
- The Go handler must not log request or response bodies for this operation (`x-acube-sensitivity: secret` already says so).

### C.3 Expiry (decision C3)

v16 defines no lifetime, and none is invented here.

- **C3-a (recommended for now): keep v16 as written.** No lifetime. The code is single use (consumed at confirm), replaced on every reset, unusable once confirmed, and useless without a valid platform password session, which has its own D22 lockout.
- **C3-b: add a parameter `platform_enrolment_code_seconds`** in `app.security_parameters`, with the value **left to the owner**. It needs a new column `platform_users.enrolment_token_issued_at`. While the value is missing, the start function fails closed with `ACB02`, which blocks all first enrolments.

### C.4 Replay protection

- **Single use:** the code is consumed when enrolment is confirmed, not when it starts. A repeated start with the same code, before confirmation, replaces the pending secret, and the old secret can never be confirmed: the confirm assertion is bound to the SHA-256 of the current ciphertext (00008). This lets an admin who lost the QR code restart without a password reset.
- **After confirmation:** the code hash is NULL, so any replay fails (422).
- **Session binding (decision C4).** The code is accepted only from an authenticated platform session of the same account (`platform_check`).
  - **Proposed addition:** record the session that started enrolment (`platform_users.totp_enrolment_session_id`). Confirmation from any other session then fails, and starting from a new session replaces it.
  - Today confirmation checks only the account. This needs a column in 00009.

### C.5 Attempt limits and lockout (decision C5)

**Proposal:** apply the approved D22 values to wrong enrolment codes, sharing the existing two-step counters. This adds no new number.

- Each wrong code, or a code supplied when no code exists, increments `platform_users.otp_failed_attempts`.
- At `platform_otp_max_attempts` (3), set `otp_locked_until = now() + platform_otp_lock_minutes` (15) and **revoke the current platform session**. The admin must sign in again, and sign-in has its own D22 lockout (5 attempts in 15 minutes, then 15 minutes).
- While `otp_locked_until > now()`, every start attempt returns 429 without checking the code.
- A correct code resets the counters (00008 already does this).
- **Alternative:** a separate enrolment counter with its own parameters. That needs new values, which are not proposed here.

### C.6 Audit

| Name | Status | Actor | When | `details` |
| --- | --- | --- | --- | --- |
| `platform.totp_enrolment_started` | Existing (contract and 00008) | The platform admin | Correct code | `{}`. No code, secret or hash |
| `platform.totp_enrolment_failed` | **[new]**, platform log only, database-only | The platform admin | Wrong, missing or consumed code; locked | `reason`: `invalid_code` or `locked`; `attempts_remaining` (0–2) when the reason is `invalid_code` |
| `platform.totp_enabled` | Existing | The platform admin | Confirmation | `{}` |

`platform.totp_enrolment_failed` needs:

- the failed attempt **not** to roll back its own audit row and counter. The start function returns a result instead of raising, the same pattern as Part F;
- addition to `check-audit-actions.mjs` as a documented database-only name.

### C.7 Safe errors

- One Problem (`enrolment_code_invalid`) for every reason a code is not accepted.
- `detail` never says whether a code exists, was used or has expired.
- The 409 "already confirmed" answers only to that account's own session, so it reveals nothing new.

---

## Part D — Stage D audit catalogue (complete)

Name pattern for every name: `^[a-z][a-z_]*(\.[a-z][a-z_]*)+$` (tenant table CHECK, 00007), and for the platform table `^[a-z_]+(\.[a-z_]+)+$` (00002). Lowercase, `snake_case` segments, dot-separated. Every name below follows both.

### D.1 Current state (00008), unchanged until 00009

**`app.database_audit_actions`: 18 reserved names.** Only owner-run SECURITY DEFINER functions write these, through `app.write_audit` or `app.write_unauthenticated_audit`.

| # | Name | Actor |
| --- | --- | --- |
| 1 | `auth.identity_linked` | user |
| 2 | `auth.invitation_accepted` | user (the invitee) |
| 3 | `auth.password_changed` | user |
| 4 | `auth.password_reset_completed` | user |
| 5 | `auth.recovery_code_used` | user (database-only, not in the contract) |
| 6 | `auth.recovery_codes_regenerated` | user |
| 7 | `auth.totp_enabled` | user |
| 8 | `auth.totp_removed` | user |
| 9 | `branch.updated` | user |
| 10 | `employee.created` | user |
| 11 | `employee.position_changed` | user |
| 12 | `employee.updated` | user |
| 13 | `user.sessions_revoked` | user |
| 14 | `branch.created` | user |
| 15 | `auth.sign_in_failed` | system (unauthenticated writer) |
| 16 | `auth.two_step_failed` | system (unauthenticated writer) |
| 17 | `auth.oidc_sign_in_failed` | system (unauthenticated writer) |
| 18 | `auth.password_reset_requested` | system (unauthenticated writer) |

**`app.application_audit_actions`: 36 names** the application role (`acube_app`) may insert directly, under the RESTRICTIVE RLS policy `audit_application_actions`:

`approval.step_decided`, `audit.export_started`, `auth.oidc_sign_in_succeeded`, `auth.session_revoked`, `auth.sign_in_succeeded`, `auth.signed_out`, `auth.totp_enrolment_started`, `auth.trusted_device_revoked`, `auth.two_step_succeeded`, `client.created`, `client.updated`, `department.created`, `department.updated`, `designation.created`, `designation.updated`, `employee.bank_account_added`, `employee.bank_accounts_viewed`, `employee.document_attached`, `file.download_link_issued`, `file.upload_completed`, `file.upload_started`, `holiday.added`, `holiday_calendar.created`, `holiday_calendar.published`, `notification.preferences_updated`, `organization.settings_updated`, `project.assignment_created`, `project.assignment_updated`, `project.billing_rate_set`, `project.created`, `project.updated`, `user.disabled`, `user.enabled`, `user.invited`, `user.role_granted`, `user.role_revoked`.

**Existing contract names, tenant:** every name in the two lists above except `auth.recovery_code_used`, which is database-only. `check-audit-actions.mjs` enforces that coverage.

**Existing contract names, platform:**

- `platform.sign_in_succeeded`, `platform.sign_in_failed`
- `platform.two_step_succeeded`, `platform.two_step_failed`
- `platform.totp_enrolment_started`, `platform.totp_enabled`
- `platform.recovery_codes_regenerated`
- `platform.signed_out`
- `platform.tenant_created`, `platform.tenant_suspended`, `platform.tenant_reactivated`

The platform writer `app.write_platform_audit` (00008) writes these names:

- `platform.sign_in_succeeded`, `platform.signed_out`;
- `platform.totp_enrolment_started`, `platform.totp_enabled`, `platform.two_step_succeeded`;
- `platform.recovery_codes_regenerated`;
- `platform.recovery_code_used`, which is database-only and not in the contract.

### D.2 Names moving from application-allowed to database-reserved (5)

These move because, after 00009, only delegation-checked database functions perform the action:

| Name | Writer after 00009 | Actor |
| --- | --- | --- |
| `user.invited` | `admin_issue_invitation` | user |
| `user.role_granted` | `admin_grant_user_role`; approval of a grant request | user (the approver on approval) |
| `user.role_revoked` | `admin_revoke_user_role` | user |
| `user.disabled` | `admin_set_user_status` | user |
| `user.enabled` | `admin_set_user_status`; approved reactivation (§11.13) | user |

Already reserved and reused, not moved: `user.sessions_revoked`, `auth.invitation_accepted`.

**Result:** application list 36 − 5 = **31**; reserved list 18 + 5 = **23**.

### D.3 New tenant database-only names (40, plus 0 from this proposal)

Actor key: **U** = user (the bound user, from `app.current_user_id()`); **S** = system (trigger, lazy expiry, or acceptance re-check; `actor_user_id` NULL); **P** = platform (a platform function writing on the tenant side; `actor_type = 'platform'`, `actor_user_id` NULL, platform admin ID in `details`).

| # | Name | Actor | Event |
| --- | --- | --- | --- |
| 1 | `role_grant.requested` | U | A gated grant becomes a pending request |
| 2 | `role_grant.approved` | U | Approval executed the grant (written with `user.role_granted`) |
| 3 | `role_grant.rejected` | U | Rejected with a reason |
| 4 | `role_grant.cancelled` | U | Cancelled by the requester |
| 5 | `role_grant.invalidated` | U or S | Invalidated by a role change, recovery, entitlement loss or failed acceptance check |
| 6 | `role_change.requested` | U | A role edit that needs approval |
| 7 | `role_change.applied` | U | A role's set changed, immediately or on approval |
| 8 | `role_change.rejected` | U | Rejected with a reason |
| 9 | `role_change.cancelled` | U | Cancelled by the requester |
| 10 | `role_change.invalidated` | U or S | Version change or another approval |
| 11 | `account_action.requested` | U | A gated account action is pending (11.13, 11.17 containment) |
| 12 | `account_action.approved` | U | Approved and executed |
| 13 | `account_action.rejected` | U | Rejected with a reason |
| 14 | `account_action.cancelled` | U | Cancelled by the requester |
| 15 | `account_action.invalidated` | U or S | Digest change or recovery |
| 16 | `user.email_changed` | U | Executed `change_email` |
| 17 | `user.authenticator_reset` | U | Executed `reset_authenticator` |
| 18 | `user.identity_unlinked` | U | Executed `unlink_google` |
| 19 | `user.trusted_devices_revoked` | U | Admin or approved `contain_revoke_devices` |
| 20 | `user.protection_cleared` | U | Executed `clear_protection` |
| 21 | `user.recovery_restricted` | U | A recovery added a restriction row |
| 22 | `user.action_refused` | U | Delegation or restricted-actor refusal (Part F) |
| 23 | `user.invitation_revoked` | U | Open invitation revoked: re-issue **or direct revocation (E9, widened meaning, §B.7)** |
| 24 | `second_admin.requested` | U | `admin_request_second_admin` |
| 25 | `second_admin.cancelled` | U | `admin_cancel_second_admin_request` |
| 26 | `second_admin.expired` | S | `open` request passed `second_admin_request_seconds` |
| 27 | `second_admin.fulfilled` | P | Platform fulfilment, tenant side |
| 28 | `second_admin.completed` | U (the invitee) | Acceptance passed every check |
| 29 | `second_admin.voided` | S | Invitation expiry or failed acceptance check |
| 30 | `first_admin.invitation_reissued` | P | `platform_reissue_first_admin_invitation`, tenant side |
| 31 | `clearance.started` | U | Step A created an attempt |
| 32 | `clearance.email_requested` | U | Step B token sent |
| 33 | `clearance.completed` | U | Step B cleared every restriction |
| 34 | `clearance.invalidated` | U, S or P | Check failure, recovery, suspension or credential change |
| 35 | `clearance.expired` | S | Clearance window ended |
| 36 | `clearance.cancelled` | U | `app_cancel_clearance_attempt` |
| 37 | `company_suspension.requested` | U | Requester, target, reason code |
| 38 | `company_suspension.cancelled` | U | Cancelled by a restricted-set member |
| 39 | `company_suspension.actioned` | P | Platform actioned it |
| 40 | `company_suspension.dismissed` | P | Platform dismissed it, or `no_longer_eligible` |

**Totals after 00009:** reserved 23 + 40 = **63**; application-allowed **31**; tenant names in total 94.

E8 and E9 add **no** tenant name: they use #6–#10 and #23. Decision D1 approves widening #23.

### D.4 Platform names

**Reused contract names:** `platform.tenant_created`, `platform.tenant_suspended`, `platform.tenant_reactivated`.

**New database-only names.** None records a tenant user, requester or target (v16 §11.17):

| # | Name | Event | `details` |
| --- | --- | --- | --- |
| 1 | `platform.first_admin_invitation_reissued` | Re-issue | Company, previous and new invitation IDs |
| 2 | `platform.second_admin_fulfilled` | Fulfilment | Company, request ID, platform admin |
| 3 | `platform.suspension_request_actioned` | Actioned | Company, request ID, reason code, outcome |
| 4 | `platform.suspension_request_dismissed` | Dismissed | Company, request ID, reason code, outcome (`dismissed` or `no_longer_eligible`) |
| 5 | `platform.totp_enrolment_failed` **[new, E10, decision C6]** | Wrong or locked enrolment code | `reason`, `attempts_remaining` |

### D.5 Tenant and platform separation

- Tenant names go only to `audit_events`, with `tenant_id` = the bound company (`app.current_tenant_id()`). Platform names go only to `platform_audit_events`.
- A platform function that changes tenant state writes **both** rows in one transaction: the tenant row with actor `platform`, and the platform row with the platform admin. For example, fulfilment writes `second_admin.fulfilled` and `platform.second_admin_fulfilled`.
- The platform row never contains tenant user IDs, emails, a requester or a target. The tenant row may name tenant users; it names the platform admin only by ID in `details`.
- `check-audit-actions.mjs` adds a rule: no `platform.*` name in either tenant list, and no tenant name in the platform writer's list.

### D.6 Protected-writer requirements

1. Every reserved name is inserted only by `app.write_audit` (or `app.write_unauthenticated_audit` for the 4 unauthenticated failures). Those are called only from owner-owned SECURITY DEFINER functions. The RESTRICTIVE policy `audit_reserved_actions` stops `acube_app` from inserting a reserved name directly.
2. `app.write_audit` takes the actor from its caller, so **every caller passes `app.current_user_id()` for actor U**. No API parameter ever supplies an actor ID. **[new]** test: no reserved-name writer takes an actor argument from a runtime-callable parameter.
3. Platform names are inserted only by `app.write_platform_audit`, whose callers take the admin from `app.platform_check(token)`.
4. `check-audit-actions.mjs` gains the 40 tenant names and the 5 platform names as documented database-only names. Its existing rules continue: the lists are disjoint, they cover the contract, reserved names are documented, database-written names are reserved, and the only direct inserts are the writers.
5. Audit rows stay append-only (existing triggers). `details` never holds a token, hash, secret, password, email body or data value.

### D.7 Refusal events and transaction semantics

- A successful change and its audit row commit together, or not at all. This is unchanged.
- A Part F refusal commits **only** the `user.action_refused` row and its `security.action_refused` notifications. The protected change does not happen; the function returns before any write to the protected tables.
- Every other failure raises: `ACB04` for not found or other company, generic validation, lock timeout and so on. The transaction rolls back, and no audit row is written, as today.
- A losing concurrent decision changes nothing and writes no audit row or notification. It returns `already_decided`.

---

## Part E — Notifications and email outbox

These are the naming proposal §3 lists, unchanged: 11 types and 6 outbox kinds. No type or kind is added.

### E.1 Common rules

- **Written by the database function, in the same transaction as the audit event** (owner decision of 2026-12-07). If the event rolls back, so do its notifications. A losing concurrent call writes none.
- **Title** is the fixed text below. **Body** is empty. No row names a token, credential, salary, bank or identity number (00007 table comment).
- **Who can view:** only the recipient, through the existing self-service notification operations (permission `self`, scope `own`). No other permission can read another user's notifications.
- **Deep links:** `link_path` stays empty until Prompt 07 builds the screens (naming proposal §3). The destinations below are **proposals** taken from the candidate r1 screen mapping (`07-developer-handoff/screen-to-feature-mapping.csv`). Each destination page enforces its own permission, so a link never grants access.
- **Recipient sets are computed under the company lock**, at the time of the event. "Admin-equivalent" means `app.is_admin_equivalent` and `status = 'active'`.

### E.2 Notification types

| # | Type | Fixed title | Trigger | Recipients | Sensitive details | Proposed deep link |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `security.approval_requested` | A security change needs approval | A grant, role-change or account-action request becomes `pending` | Active admin-equivalent users other than the requester | None. Title only; no role, code or target in the row | `/admin/users-roles?tab=requests` (04-04) |
| 2 | `security.approval_decided` | A security request was decided | Approve or reject of a pending request | The requester; for grants, also the target | None | Requester: `/admin/users-roles?tab=requests`. Target: `/notifications` (01-05) |
| 3 | `security.access_removed` | Access was removed from an account | An immediate action: disable, sessions or devices revoked, role revoked, rights removed (v16 §11.13) | Active admin-equivalent users | None | `/admin/users-roles` (04-01) |
| 4 | `security.grant_removed_at_acceptance` | A role was not activated when an invitation was accepted | A non-gated grant fails its acceptance re-check (v16 §11.12 D) | Active admin-equivalent users | None | `/admin/users-roles` |
| 5 | `security.action_refused` | A restricted security action was refused | A Part F refusal | Active admin-equivalent users other than the actor | None. Never the reason or the target's name | `/admin/users-roles?tab=requests` |
| 6 | `security.second_admin_update` | Second administrator request updated | Second-admin request cancelled, expired, fulfilled, completed or voided (v16 §11.11) | The requester | None | `/admin/users-roles/second-admin` (04-06) |
| 7 | `security.clearance_pending` | Recovery protection remains until the email is verified | Step A created a clearance attempt (v16 §11.17) | The target; active admin-equivalent users | None | Target: `/profile?tab=security` (01-11). Admins: `/admin/users-roles` |
| 8 | `security.clearance_repeated` | Recovery clearance was started again | A second or later Step A since the last clearance | Active admin-equivalent users | None | `/admin/users-roles` |
| 9 | `security.clearance_completed` | Recovery protection was cleared | Step B completed | The target; active admin-equivalent users | None | Target: `/profile?tab=security`. Admins: `/admin/users-roles` |
| 10 | `security.clearance_restart_required` | Recovery clearance must restart | Suspension invalidated pending attempts; sent on reactivation (v16 §11.17) | Affected targets; active admin-equivalent users | None | Target: `/profile?tab=security`. Admins: `/admin/users-roles` |
| 11 | `security.suspension_requested` | A company suspension was requested | `admin_request_company_suspension` filed | Active admin-equivalent users **except the target** | None in the row. v16 lets the payload name the company and reason code only; the fixed title carries neither | `/admin/users-roles/suspension-request` (04-07) |

**Confirmed explicitly: the target of a suspension request is never notified of it.** This covers filing, cancellation and the platform decision. The target also never sees the request in a tenant listing and cannot cancel it (v16 §11.17, "The target is excluded"; P37). Recipients are computed as "active admin-equivalent users minus `target_user_id`". **[new]** test: the target receives no row of any type for any suspension-request transition.

**E8 and E9 notifications:**

- E8 uses #1, #2 and #5 only.
- E9 sends **no** notification: none of the 11 types describes an invitation revocation, and none is invented.

### E.3 Email outbox kinds

Common rules for every kind:

- The outbox is `app.auth_email_outbox` (00008).
- The payload is the token, encrypted to the active mailer key (`ext.pgp_pub_encrypt`).
- The row is written by the issuing function in the same transaction.
- No runtime role can read the outbox. Only the future `acube_mailer` can, through `mailer_claim_next()` and `mailer_mark_sent(id)` (v16 §11.6). Writers fail closed with `ACB02` when there is no active key in `app.mailer_keys` (owner decision of 2026-12-07).
- Nobody "views" an outbox row in the product. The recipient receives the email.

| # | `kind` | Trigger and writer | Recipient | Sensitive content | Link destination in the email | Outbox behaviour |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `invitation` | `admin_issue_invitation` (send and re-send) | The invited user's fixed email | Invitation token (encrypted) | Public invitation page carrying the token | Re-send revokes the old invitation (v16 §11.12 C). Under §B.5, an unsent row for a revoked invitation is removed |
| 2 | `first_admin_invitation` | `platform_create_tenant`; `platform_reissue_first_admin_invitation` (v16 §11.10) | The first admin's email | Invitation token (encrypted) | Public invitation page | Re-issue revokes the earlier open invitation in the same transaction |
| 3 | `second_admin_invitation` | Platform fulfilment (v16 §11.11) | The recipient email named in the request | Invitation token (encrypted) | Public invitation page | Expiry `second_admin_invitation_seconds` (approved 259,200) from fulfilment |
| 4 | `email_confirmation` | `app_request_email_confirmation` (v16 §11.17 Step B) | The target's **current** email | Confirmation token (encrypted) | Email-confirmation page | Expiry `email_verification_seconds` (pending, D21). Invalidated with the attempt |
| 5 | `email_change_confirmation` | `app_request_email_change` | The **new** email | Confirmation token (encrypted) | Email-change confirmation page | As #4 |
| 6 | `first_admin_notice` | `platform_reissue_first_admin_invitation` (v16 §11.10: "writes the first-admin notification to the outbox") | The first admin's email | **[question, decision E1]** v16 does not say whether the notice carries a token. Proposal: no token; the payload is a fixed marker, still encrypted | None, or the public sign-in page | Written with #2 on re-issue |

Password reset (v16 §6, "Password reset requests are not in 00008") will also need an outbox kind. **It is not in the approved list, and none is proposed here.** It is an unresolved dependency (§G.6).

The public page paths are Prompt 07 routes and are not decided here.

---

## Part F — Refusal behaviour

### F.1 Principle (approved)

A delegation refusal or a restricted-actor refusal:

- writes a durable `user.action_refused` audit row and the `security.action_refused` notifications;
- returns a structured refusal result instead of raising.

The transaction then commits with no protected change. Every other failure keeps the existing generic error behaviour.

### F.2 Which refusals are in scope (decision F1)

| Class | Rule | Source | In scope |
| --- | --- | --- | --- |
| Delegation | D-1: missing `may_assign` for a code in the role | v16 D-1, D-6 | Yes |
| Delegation | D-2: self-assign, self-revoke, editing a role the editor holds | v16 D-2, D-8 | Yes |
| Delegation | D-3: would leave no active admin-equivalent user | v16 D-3 | Yes |
| Delegation | D-8: role editor lacks `may_assign` for a changed code | v16 D-8 | Yes |
| Delegation | D-12: branch scope insufficient | v16 §11.9 | Yes |
| Restricted actor | Gated change, recovery, `clear_protection`, disable, revoke sessions or devices, for a target in the actor's restricted set | v16 §11.17 | Yes |
| Dominance | Actor does not dominate the target (§11.8): revoke role, set status, revoke sessions, revoke invitation (E9) | v16 §11.8 | **Decision F1.** v16 D-6 covers "every grant, revoke and refused attempt", which includes `admin_revoke_user_role`. For the other dominance-checked functions, v16 is silent. Recommended: in scope, so every authority refusal on another user is recorded the same way |
| Approver rules | Self-approval, approver holds the role, approver not admin-equivalent | v16 §11.7, §11.12 B | **Decision F2.** Recommended: in scope. v16 §11.17 says "requests, approvals, refusals … are all audited" |
| Not in scope | Not found or other company (`ACB04`), missing permission code, validation, stale version, already decided, lock timeout, missing parameter (`ACB02`) | — | No. These keep raising, unaudited and generic |

**Ordering rule.** Tenant and existence checks run first, and stay generic (`ACB04`). A refusal result is only returned once the target is known to be in the bound company and the actor holds the operation's `use` permission. So a refusal never confirms that another company's object exists.

### F.3 Database result schema

The PostgreSQL composite type is **[new]** (decision F3). Functions in scope return it, or return a type that contains it:

```sql
CREATE TYPE app.action_outcome AS (
  outcome     text,   -- 'done' | 'pending' | 'refused'
  reason_code text,   -- NULL unless refused; one of the values below
  result_id   uuid    -- created or affected row (grant, request), NULL if refused
);
```

**Safe reason codes.** Fixed, with no free text. Each names the rule, never the target's rights:

| `reason_code` | Rule |
| --- | --- |
| `delegation_missing_may_assign` | D-1, D-8 |
| `delegation_self` | D-2 |
| `delegation_last_admin` | D-3 |
| `delegation_branch_scope` | D-12 |
| `not_dominant` | §11.8 (if F1 is approved) |
| `approver_ineligible` | §11.7, §11.12 B approver rules (if F2 is approved) |
| `restricted_actor` | §11.17 |

**`user.action_refused` `details`:**

- `operation`: the database function name, for example `admin_request_role_change`;
- `reason_code`;
- `target_user_id`, or `role_id` for role edits;
- `request_id` when a request is involved.

The row never holds codes the target holds, the actor's missing codes, a token or a credential. `actor_type = 'user'` and `actor_user_id = app.current_user_id()`.

### F.4 Authenticated actor binding

- The actor is always the bound user: `app.current_user_id()`, from the session bound by `app.bind_session`. No function in scope takes an actor ID parameter.
- If there is no bound session, the function raises the existing generic binding error. It writes no audit row, because there is no authenticated actor to record.
- A refusal row is written with the bound user and the bound tenant only. A refused call cannot write an audit row into another company, because the tenant is the bound one (RLS and `app.current_tenant_id()`).

### F.5 No partial protected operation

- Every check that can produce a refusal runs **before the first write** to a protected table (`user_roles`, `user_role_branches`, `role_permissions`, `users`, `invitations`, the request tables and the credential tables).
- Function structure: lock, tenant and existence checks (raise), permission (raise), refusal checks (return `refused`), writes, success audit. No write follows a `refused` return.
- **[new]** test: for each in-scope refusal, every protected table's row count and content are unchanged afterwards, and `roles.permission_version` is unchanged.

### F.6 HTTP mapping

- `refused` maps to **403** with `application/problem+json`, using a **[new]** `RefusalProblem` (decision F4), which extends `Problem`:

  ```yaml
  RefusalProblem:
    allOf:
      - $ref: '#/components/schemas/Problem'
      - type: object
        required: [reason]
        properties:
          code: { const: action_refused }
          reason:
            type: string
            enum: [delegation_missing_may_assign, delegation_self, delegation_last_admin,
                   delegation_branch_scope, not_dominant, approver_ineligible, restricted_actor]
  ```

- Example: `type: /problems/action-refused`, `title: "Action refused"`, `status: 403`, `code: action_refused`, `reason: delegation_self`. `detail` stays generic.
- The existing `Forbidden` response (`code: forbidden`) still covers missing permission or scope, and is not audited.
- `pending` maps to 202 and `done` to 200, 201 or 204, depending on the operation.
- **Decision F5:** whether `reason` is shown to the caller, or only recorded. Recommended: shown. The caller is the actor, and each code names the caller's own limit; `restricted_actor` names no target detail. The alternative returns only `action_refused`.

### F.7 Tests (pgTAP, plus Prompt 07 handler tests)

1. For each in-scope refusal class: the function returns `('refused', <code>, NULL)`, and exactly one `user.action_refused` row exists **after commit**. The test runs the call in its own transaction, commits, and reads from a new transaction.
2. The audit row's actor, tenant and `details` match §F.3, and `details` holds no code list, token or email.
3. `security.action_refused` goes to every active admin-equivalent user except the actor, in the same transaction. A suspension-request target never receives it.
4. Every protected table is unchanged (§F.5).
5. Out-of-scope failures (`ACB04`, other company, missing permission, validation, `ACB02`) raise, leave no `user.action_refused` row, and return identical errors for an absent target and an other-company target.
6. With no bound session: raises, and no row is written.
7. A concurrent refusal and success: the company lock serializes them, and the refusal re-check sees the committed state.
8. `check-audit-actions.mjs` lists `user.action_refused` as reserved. `acube_app` cannot insert it directly (RLS test).
9. Prompt 07 handler: `refused` maps to 403 `RefusalProblem` with the right `reason`; a missing permission gives 403 `forbidden` and no audit row; `pending` gives 202.
10. E10: a wrong enrolment code commits `platform.totp_enrolment_failed` and the counter increase, and returns false (422).

---

## Part G — Consolidated summary

### G.1 Decision register

| ID | Decision | Recommendation |
| --- | --- | --- |
| A1 | Role-editing permission code | A1-a: reuse `access.roles.assign` (`use`), plus per-code `may_assign` (D-8). Alternative A1-b: new `access.roles.edit` |
| A2 | Role-edit requester needs an all-branch assignment scope | Yes |
| A3 | Mixed removal and gated addition | One all-or-nothing request |
| A4 | The 6 role-change operations (§A.5) | Approve as listed |
| A5 | Role-change schemas (§A.6) | Approve as listed |
| A6 | `Role.permissions` becomes `RolePermission {code, kind}` | Replace now (no client shipped) |
| A7 | New Problem codes `no_change`, `already_decided`, `request_invalidated` | Approve |
| A8 | Stale approval invalidates the request | Yes |
| A9 | Contract operations for grant-request approve, reject and cancel, in the same change | Propose next, same shape |
| B1 | Revocation permission code | B1-a: reuse `employees.invitations.create`, plus dominance and not self |
| B2 | `revokeEmployeeInvitation`, `DELETE /employees/{employeeId}/invitation` | Approve |
| B3 | `admin_revoke_invitation(user_id uuid)` signature | Approve |
| B4 | Dominance refusal on revocation is a Part F refusal | Follows F1 |
| B5 | Bootstrap invitations cannot be revoked here (409 `bootstrap_invitation`) | Yes |
| B6 | Pending grant requests for the invitee on revocation | No change |
| B7 | Delete the unsent outbox row on revocation | Yes |
| C1 | `enrolmentCode` body on `startPlatformTotpEnrolment`; Problem `enrolment_code_invalid` | Approve |
| C3 | Enrolment-code lifetime | C3-a: none, as in v16 |
| C4 | Bind enrolment to the starting session | Yes (new column) |
| C5 | Apply D22 `platform_otp_max_attempts` and `platform_otp_lock_minutes` to wrong codes, and revoke the session at lockout | Yes |
| C6 | New platform audit name `platform.totp_enrolment_failed` | Approve |
| C7 | `Cache-Control: no-store` header component on secret-bearing responses | Approve |
| D1 | Widen `user.invitation_revoked` to direct revocation, with a `cause` detail | Approve |
| E1 | `first_admin_notice` carries no token | Approve |
| F1 | Dominance refusals are recorded refusals | In scope |
| F2 | Approver-rule refusals are recorded refusals | In scope |
| F3 | `app.action_outcome` type and reason codes | Approve |
| F4 | `RefusalProblem` (403, `action_refused`) | Approve |
| F5 | Show `reason` to the caller | Shown |

### G.2 Exact identifiers proposed

**Permission codes:**

- No new code under the recommended options. `access.roles.assign` (E8) and `employees.invitations.create` (E9) are reused.
- Alternatives only, if chosen: `access.roles.edit` and `employees.invitations.revoke`, both tenant scope, `admin_assignable`, `sensitive = false`.

**Audit names:**

- Tenant: the 5 moved and 40 new names in §D.2 and §D.3, with no further additions.
- Platform: 4 new names, plus `platform.totp_enrolment_failed` **[new]**.

**Notifications and outbox:** the 11 types and 6 outbox kinds in Part E, unchanged.

**Operations:**

- New: `requestRoleChange`, `listRoleChangeRequests`, `getRoleChangeRequest`, `approveRoleChangeRequest`, `rejectRoleChangeRequest`, `cancelRoleChangeRequest`, `revokeEmployeeInvitation`.
- Changed: `startPlatformTotpEnrolment` (gains a request body) and `listRoles` (description; `Role` gains `permissionVersion`; A6).

**Schemas:**

- New: `RolePermission`, `RoleChangeCreate`, `RoleChangeResult`, `RoleChangeRequest`, `RoleChangeApprove`, `RoleChangeReject`, `PlatformTotpEnrolmentStart`, `RefusalProblem`.
- Possibly extracted: `RoleRef`, `UserRef`.

**Problem codes:**

- Already proposed in the naming proposal: none.
- [new] here: `no_change`, `already_decided`, `request_invalidated`, `invitation_not_open`, `bootstrap_invitation`, `enrolment_code_invalid`, `action_refused`.

### G.3 Migration 00009 changes implied (not started)

1. Move the 5 names, and add the 40 tenant names and the 5 platform names to the database-only documentation (`check-audit-actions.mjs`). Pin both lists in test 16.
2. Create `app.action_outcome`, and make the in-scope functions return it (Part F).
3. `admin_request_role_change`, `admin_approve_role_change`, `admin_reject_role_change`, `admin_cancel_role_change`, the `role_change_requests` table, `role_permissions.grant_kind` and `roles.permission_version` with its trigger. All of these are already planned for 00009 in v16 and 00008's header. **Add:** the all-branch requester check (A2).
4. `admin_revoke_invitation(user_id uuid)`: company lock, dominance, not self, bootstrap refusal, then set `revoked_at`, delete the unsent outbox row, and audit.
5. `platform_start_totp_enrolment`: count and lock wrong codes, write `platform.totp_enrolment_failed`, revoke the session at lockout, record `totp_enrolment_session_id`. `platform_confirm_totp_enrolment`: require the same session. Add the column `platform_users.totp_enrolment_session_id`. Add `enrolment_token_issued_at` and a parameter only if C3-b is chosen.
6. Notification writers for the 11 types, with recipient sets computed under the lock.
7. The outbox writer, the mailer delete-unsent function (B7), and the `acube_mailer` grants. The outbox writers depend on `app.mailer_keys`, which are owner-only and fail closed.
8. If A1-b or B1-b is chosen: a D-7 catalogue migration, `sensitive` stated, admin count asserted unchanged, and `app.default_role_permissions` updated.

**Contract changes, after approval:** `openapi/src/paths/*.yaml` and `components/*.yaml`, `docs/api/ERRORS.md`, and the regenerated `packages/api-client`. `check-contract.mjs` and its fixtures gain the new operations' `x-acube-*` metadata.

### G.4 Security implications

| Area | Effect |
| --- | --- |
| Role editing | Changes many users at once. Contained by D-8, all-branch requester, D-2, D-3, triggers A–C with an independent approver who holds neither the role nor a latent grant, version binding, and §11.17 restrictions. Residual risk R-DEL-1 still applies (one person with two admin accounts) |
| Reusing `access.roles.assign` (A1-a) | Every all-branch assigner can propose edits. They can only change codes they may assign, and gated changes still need a second admin. A1-b narrows this, at the cost of a catalogue migration |
| Invitation revocation | Removes a path for an attacker who controls an invitee's mailbox. Dominance stops a narrow admin from cancelling a broader admin's onboarding. Bootstrap flows stay on their own paths. Revocation reveals no more than `listUsers` |
| Revocation race | Fully serialized by the company lock; no state has both acceptance and revocation |
| Enrolment code | Stops a stolen platform password from enrolling an attacker's authenticator. Lockout and audit add brute-force detection; a 256-bit code is not guessable anyway. With no lifetime (C3-a), an unused code stays valid until reset or confirmation |
| Refusal recording | Durable evidence of attempted privilege misuse that cannot be rolled back. Generic ordering stops cross-company existence probing. Reason codes reveal only the caller's own limit |
| Notifications | Titles only, no data. The suspension target is excluded |
| Outbox | Tokens only, encrypted. Writers fail closed without a mailer key |

### G.5 Test requirements

- **pgTAP, new or extended:**
  - P21 (delegation), P23 (sensitive approval), P24 (dominance), P25 (branch scope) and P28 (§11.12) cover E8 and E9 cases: self-edit, editing a held role, missing `may_assign`, branch-limited requester, last admin, stale version, concurrent approvals, approver holding a latent grant, gated and non-gated edits, mixed removal and addition;
  - revocation in every state of §B.4;
  - revoke-against-accept races in both orders (two connections);
  - bootstrap refusal; outbox row removal;
  - the Part F tests in §F.7;
  - E10: wrong code counted and audited, lockout at 3, session revoked, lock expiry, replay after confirm, confirm from another session refused, correct code resets counters;
  - P37: the suspension target gets no notification of any type.
- **Static:** `check-audit-actions.mjs` (lists, platform/tenant separation, no actor parameter), `check-permission-codes.mjs` (unchanged under A1-a and B1-a), `check-contract.mjs` (new operations carry `x-acube-authorization`, `-audit`, `-rate-limit` and `-sensitivity`; `enrolmentCode` is write-only; `RefusalProblem` is used only on 403).
- **Prompt 07:** handler mapping of outcomes to HTTP, idempotency, `If-Match` 412 and 428, no logging of enrolment or secret bodies, `Cache-Control: no-store`.
- **Rule:** no test is weakened to pass. A check is only reported as passed when it has run.

### G.6 Unresolved dependencies

1. Owner approval of every decision in §G.1.
2. D21 lifetimes still pending (decision P2): `invitation_max_seconds`, `email_verification_seconds`, `first_admin_reissue_min_seconds`. Not needed by E8–E10 under the recommended options; needed by Stage D invitations and clearance.
3. Decisions P1 and P3–P7 in `PROMPT06_DECISION_STATUS.md` are still pending.
4. The password-reset outbox kind is not in the approved list (§E.3).
5. Mailer key provisioning (`app.mailer_keys`, owner-only) and the `acube_mailer` role. Every outbox writer fails closed until they exist.
6. Contract operations for role-grant approve, reject and cancel (A9), needed by screen 04-04.
7. Public invitation and email-confirmation page routes, and the final `link_path` values (Prompt 07).
8. Read functions for the request lists (Prompt 07).
9. Screens 04-08, 04-09 and 16-05 stay "design reference only" until these decisions are approved and implemented (`CANDIDATE_R1_APPROVAL.md` §3.3).

### G.7 References

| Topic | Reference |
| --- | --- |
| Admin-equivalence | v16 §11.5 |
| D-1 to D-7 | v16 §11.5 rules table |
| D-8 to D-11 | v16 §11.5 "Further rules (v5 review)" |
| Platform enrolment token and outbox | v16 §11.6 |
| Sensitive codes, `permission_version`, grant requests | v16 §11.7 |
| Dominance | v16 §11.8 |
| Branch scope (D-12) | v16 §11.9 |
| First admin | v16 §11.10 |
| Second admin | v16 §11.11 |
| Approval triggers; role-change requests; invitations; acceptance; latent dominance; catalogue migrations | v16 §11.12 A, B, C, D, E, H |
| Recovery and immediate actions | v16 §11.13 |
| Branch-aware effective state | v16 §11.14 |
| Restricted actors, clearance, suspension requests | v16 §11.17 |
| Admin function signatures | v16 §6 admin function table |
| Parameters (D21 pending, D22 approved) | v16 §10; `PROMPT06_DECISION_STATUS.md` |
| Tests P20–P38 | v16 test plan table |
| `listRoles`, `grantUserRole`, `revokeUserRole`, `inviteEmployee`, `disableUser`, `startPlatformTotpEnrolment`, `confirmPlatformTotpEnrolment` | `openapi/openapi.yaml` |
| `Problem`, `Forbidden`, `PreconditionFailed`, `PreconditionRequired`, `IfMatch`, `IdempotencyKey`, `DisableUserRequest` | `openapi/openapi.yaml` components |
| Audit lists, platform enrolment functions, outbox table, invitation acceptance | 00008 |
| `invitations` table | 00004 |
| `audit_events`, `notifications` | 00007 |
| `platform_audit_events` | 00002 |
| Earlier naming proposal | `.project/security/PROMPT06_STAGE_D_NAMING_PROPOSAL.md` |
| Blocked items E8–E10 | `.project/design-handoff-2026-12-08/CANDIDATE_R1_APPROVAL.md` §4 |
