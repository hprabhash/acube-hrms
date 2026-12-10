# Consolidated Stage D and E8–E10 contract decision proposal — revised

- **Date:** 2026-12-08.
- **Revision:** r2. It applies the review dispositions of 2026-12-08 to r1, which is `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL.md` and is kept unchanged. The changes are listed in `.project/security/PROMPT06_STAGE_D_E8_E10_REVIEW_CHANGELOG.md`.
- **Status:** **PROPOSAL FOR FINAL OWNER REVIEW. Nothing in this document is approved for implementation.**
  - The dispositions in §G.1 are the **recommended** dispositions from the review. They take effect only when the owner completes the checklist in §G.8.
  - For every decision, **implementation authorized: NO**.
  - Migration 00009 is not started.
- **Scope:** Stage D naming (migration 00009) plus the three items blocked in `.project/design-handoff-2026-12-08/CANDIDATE_R1_APPROVAL.md` §4: E8 role editing, E9 invitation revocation and E10 first platform authenticator enrolment.
- **Builds on:** `.project/security/PROMPT06_STAGE_D_NAMING_PROPOSAL.md` (the "naming proposal"). Its lists are repeated here in full so this document can be reviewed on its own. Additions are marked **[new]**; changes since r1 are marked **[r2]**.
- **Sources** (all inspected for this revision):
  - design v16, `docs/security/TENANT_CONTEXT_DESIGN.md` (frozen), cited as "v16 §…";
  - the contract, `openapi/openapi.yaml`, cited by `operationId`;
  - the error catalogue, `docs/api/ERRORS.md`, and API conventions, `docs/api/README.md`;
  - migrations `db/migrations/00008_tenant_binding_credentials.sql` ("00008"), 00002, 00004 and 00007;
  - `.project/security/PROMPT06_DECISION_STATUS.md` (the "decision status");
  - `db/scripts/check-audit-actions.mjs` and `db/tests/16_audit_events.sql`;
  - `.project/design-handoff-2026-12-08/CANDIDATE_R1_APPROVAL.md`.
- **Unresolved questions** are listed separately in §G.9 (U-1 to U-16). They are not decisions, and none of them is treated as approved.

## 0. Confirmed inputs and what this document does not decide

**Confirmed by the owner, used as given:**

- Candidate r1 is the approved design reference, and both AGENTS.md reference updates remain.
- X-28 routes: `/me/payroll`, `/me/payroll?tab=ytd`, `/me/payroll?tab=decl`, `/me/payroll?tab=proofs`, `/me/projects`.
- Editing **existing** roles is permitted in principle, under authorization and approval controls. Creating role definitions stays deferred (v16 D18, ADR-008).
- Revoking an invitation without re-sending it is approved in principle.
- First platform authenticator setup must accept and validate a one-time enrolment code.
- Delegation refusals and restricted-actor refusals write a durable `user.action_refused` row and return a structured result (Part F).
- D22 platform values (decision status A3): lockout after 5 failures within 15 minutes; lockout 15 minutes; 3 two-step code attempts; two-step lock 15 minutes; idle timeout 30 minutes; absolute session 12 hours.

**Not decided here, and not invented:**

- No lifetime value. `invitation_max_seconds` and the other D21 lifetimes stay pending (decision status P2). No enrolment-code lifetime is introduced (C3).
- No new counter or duration value. E10 reuses D22 values only.
- No HR, attendance, leave, payroll, tax or statutory rule. Payroll stays blocked.
- No notification type or outbox kind beyond the naming proposal §3. No password-reset outbox kind.
- No audit name beyond the naming proposal plus `platform.totp_enrolment_failed`. Source-backed gaps are recorded as unresolved (U-2, U-3), not filled.
- No outbox claim or lease schema. The outbox in 00008 has none, so the protocol B7 needs is recorded as unresolved (U-1).

**Implementation authorization.** None. Every section describes a proposed design for review. "Must" and "requires" in this document describe what the design would require **if approved**.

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
| The trigger on `role_permissions` invalidates open requests for the role, and the statement-level `permission_version` trigger invalidates open approvals when a migration changes a role | v16 §11.7 transition table; §11.12 H |
| A stale version raises SQLSTATE `ACB06`, which maps to 412 | v16 (the `expected_updated_at` rule at the `app_update_employee` definition); 00008 `ACB06` |

### A.2 Permission code (decision A1) — recommended disposition: **Approve** (Option A1-a)

- **Code:** `access.roles.assign` (existing; tenant scope, `admin_assignable`, `sensitive = false`, 00008 seed).
- **`use`** of `access.roles.assign` authorizes the operation.
- **`may_assign`** is required for **every changed (code, kind) pair** (D-8). A pair is "changed" when it is in the proposed set and not the current set, or the reverse.
- **`may_assign` does not imply `use`.** A holder of `may_assign` for every code but no `use` of `access.roles.assign` cannot request an edit. `may_assign` never grants access to data (v16 §11.7).
- **`access.roles.edit` is not added.** Option A1-b is withdrawn. No catalogue change and no D-7 migration are needed for E8.

### A.3 Branch scope (decision A2) — recommended disposition: **Approve**

- A role has no branch scope. Branch scope lives on grants (`user_roles`, `user_role_branches`).
- An edit changes the rights of every holder in every branch.
- The requester must hold `use` of `access.roles.assign` through a grant covering **all branches**: the v16 D-12 assignment scope "all branches". Branch-limited holders may not request role changes.
- **Approvers** are all-branch by definition: admin-equivalence needs all-branch grants (v16 §11.5, §11.14).
- **Basis:** this applies D-12 ("a grant with `all_branches` requires an assignment scope of all branches"), because an edit affects all-branch grants.
- **Enforced in PostgreSQL** by `admin_request_role_change`, and re-checked at approval (v16 §11.9: "approval (the requester is re-checked at the time of approval)").

### A.4 Which changes need second approval (decision A3) — recommended disposition: **Approve**

No new rule. `app.approval_required` (v16 §11.12 A) decides, comparing each affected user's effective state before and after:

| Change | Approval |
| --- | --- |
| Adds `use` of a sensitive code (the 8 codes in v16 §11.7) | **Required**, even with no holders |
| Adds `may_assign` for a sensitive code | **Required**, even with no holders |
| Makes any holder, including an approved-but-inactive one, admin-equivalent | **Required** (Trigger A) |
| Adds only non-sensitive `use` or `may_assign`, and no holder becomes admin-equivalent | Applies at once |
| Removes any `use` or `may_assign` row | Applies at once (v16 §11.7, §11.13). Refused if D-3 fails |
| **Mixed: removals together with a gated addition** | **One all-or-nothing request.** The removals wait for approval together with the additions. While the request is pending, **the old role permission set stays in force** for every holder (v16 §11.7). Splitting a request into an immediate part and a gated part is not offered |

### A.5 Operations (decision A4) — recommended disposition: **Approve with amendments**

All are tenant operations with `security: session + csrfToken`, `x-acube-rate-limit: standard-write` (`standard-read` for reads) and `x-acube-sensitivity: internal`.

| operationId | Method and path | Contract permission and scope | Database function (the security boundary) | Audit (`x-acube-audit`) |
| --- | --- | --- | --- | --- |
| `requestRoleChange` | `POST /roles/{roleId}/change-requests` | `access.roles.assign`, scope `all` | `admin_request_role_change` | `role_change.applied` if applied at once; `role_change.requested` if pending |
| `listRoleChangeRequests` | `GET /role-change-requests` | `access.roles.view`, scope `all` | Read function, Prompt 07 | none |
| `getRoleChangeRequest` | `GET /role-change-requests/{requestId}` | `access.roles.view`, scope `all` | Read function, Prompt 07 | none |
| `approveRoleChangeRequest` | `POST /role-change-requests/{requestId}/approve` | `access.roles.assign`, scope `all`; `resourceCheck` states the approver rule | `admin_approve_role_change` | `role_change.applied` |
| `rejectRoleChangeRequest` | `POST /role-change-requests/{requestId}/reject` | `access.roles.assign`, scope `all`; `resourceCheck` states the approver rule | `admin_reject_role_change` | `role_change.rejected` |
| `cancelRoleChangeRequest` | `POST /role-change-requests/{requestId}/cancel` | `access.roles.assign`, scope `all`; `resourceCheck`: the requester only | `admin_cancel_role_change` | `role_change.cancelled` |

**Amendment A4-1: the database enforces every authorization rule independently.**

- The handler's permission check exists only to return a clear 403 `forbidden` early.
- **The contract's `x-acube-authorization`, including `resourceCheck`, is documentation and an early filter. It is not a security boundary.**
- Each database function re-checks, under the company lock:
  - tenant isolation: the role or request must be in the bound company, otherwise `ACB04`;
  - the `use` permission and the all-branch scope (A2);
  - D-2, D-3 and D-8;
  - triggers A–C;
  - the approver rule;
  - the §11.17 restrictions.
- A handler bug or a direct call to the function cannot bypass these checks.

**Amendment A4-2: who may reject.** Rejecting needs **the same eligibility as approving** (v16 §11.12 B). The rejecter must be:

- active and admin-equivalent (v16 §11.5, §11.14), with a verified session;
- distinct from the requester;
- a user who holds neither the role nor an approved-but-inactive grant of it.

This is stricter than the v16 §11.7 grant-request rule ("any active admin-equivalent user other than the requester"). v16 §11.12 B says only "the status (as in 11.7)", so the stricter rule is the reviewer's choice and needs explicit owner confirmation (§G.9 U-9). A rejecter who fails the rule gets a Part F refusal, reason `approver_ineligible` (F2).

**Amendment A4-3: who may cancel.** Only the requester may cancel.

- Any other caller is refused by the database with `ACB04`, which maps to 404, so a cancel attempt never reveals someone else's request.
- The handler returns 403 `forbidden` only when the caller lacks the operation's contract permission.
- A non-requester cancel is not a Part F refusal: cancelling is neither delegation nor approval.

**Amendment A4-4: serialization.** Every decision function takes these locks, in this order:

1. the company row (`FOR NO KEY UPDATE`, v16 D-5);
2. the `role_change_requests` row (`FOR UPDATE`);
3. the `roles` row, read for `permission_version`.

It then re-checks `status = 'pending'`. Read-committed isolation is required (D-5). The lock order matches invitation acceptance (v16 §11.12 D), so no deadlock cycle is introduced.

**Amendment A4-5: concurrent decisions** (exact outcomes; see also §A.8).

| First to commit | Second call | Second call's result | Audit or notification from the second call |
| --- | --- | --- | --- |
| approve | approve | 409 `already_decided` | None |
| approve | reject or cancel | 409 `already_decided` | None |
| reject | approve, reject or cancel | 409 `already_decided` | None |
| cancel | approve, reject or cancel | 409 `already_decided` | None |
| approve of another request for the same role | approve of this request | 409 `request_invalidated` (this request was invalidated when the other was approved) | None |
| any decision | `getRoleChangeRequest` | 200, current status | — |

`listRoles` keeps its path. Its description changes from "cannot be created or edited yet" to "cannot be created (ADR-008); permissions are edited through role-change requests".

**Not proposed:** a `PATCH /roles/{roleId}`. An edit is a request that may go pending, so it uses its own resource, like the additive 202 approved for `grantUserRole` (naming proposal §1).

**A9, grant-request decision operations — recommended disposition: Defer.**

- Approve, reject and cancel operations for **grant** requests (`admin_approve_role_grant`, `admin_reject_role_grant`, `admin_cancel_role_grant`, v16 §11.7) are **not** part of this proposal.
- They are recorded as a separate contract dependency that needs its own reviewed proposal (§G.6, item 6).
- **The 04-04 security-requests screen is not implementation-ready** until those operations are approved, even if every E8 decision here is approved.

### A.6 Schemas (decisions A5 and A6)

**A5 — recommended disposition: Approve with amendments.**

**A6 — recommended disposition: Approve.** `Role.permissions` is replaced by `RolePermission {code, kind}`, recorded as a **pre-release contract correction**:

- no client has shipped;
- `listRoles` reused `PermissionGrant` (`code`, `scope`, `branchIds`), but role rows have no branch scope; they have a kind (v16 §11.12 B, 00008 header: `role_permissions.grant_kind` arrives in 00009).

The changed meaning is recorded in the changelog and in `docs/api/VERSIONING.md` terms as a pre-release correction, not a compatible change.

**Conventions used below (amendment A5-1):**

- **Nullable properties** follow the contract's existing convention (`Notification.body`, `Notification.readAt`): the property is listed in `required` and typed `[<type>, "null"]`. A nullable object reference uses `oneOf: [ {$ref}, {type: "null"} ]`, as the contract already does for `PersonRef`.
- **Request bodies** have `additionalProperties: false`. Response objects do not, so new fields can be added compatibly, matching existing response schemas such as `Role`.
- **Existing references reused:** `UserRef {id, displayName}` (contract). `RoleRef {id, key, name}` is **[new]**: it extracts the role shape that `UserRole.role` already declares inline, with no field change.

**Version representation (amendment A5-2): ETag and If-Match.**

- `ETag` for a role is a **strong** entity tag whose value is the decimal `permission_version` in double quotes, for example `ETag: "7"`.
- `Role.permissionVersion` carries the same number unquoted, so a client reading `listRoles` can build `If-Match: "7"`.
- `If-Match` on `requestRoleChange` must be **exactly one strong entity tag** matching `^"[1-9][0-9]{0,18}"$`. The handler strips the quotes and parses the digits as a 64-bit integer.
- `*`, weak tags (`W/"7"`), lists (`"7", "8"`), values that overflow 64 bits and any other malformed value are treated as **not matching**: 412 `stale_version`, nothing written. The existing `IfMatch` parameter is `maxLength: 100` (contract), and that is unchanged.
- A missing `If-Match` returns 428 `if_match_required`.
- In the database, the parsed number is passed as the expected version. A difference under the company lock raises `ACB06`, which maps to 412.

**Changes to existing schemas:**

- `Role` gains `permissionVersion` (integer, minimum 1, read-only, required).
- `Role.permissions` items change from `PermissionGrant` to `RolePermission` (A6).

**New schemas:**

```yaml
RolePermission:
  type: object
  additionalProperties: false
  required: [code, kind]
  properties:
    code: { type: string, pattern: '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$' }
    kind: { type: string, enum: [use, may_assign] }

RoleRef:                      # extracted from UserRole.role; same fields
  type: object
  required: [id, key, name]
  properties:
    id:   { type: string, format: uuid }
    key:  { type: string, pattern: '^[a-z][a-z_]{1,49}$' }
    name: { type: string }

RoleChangeCreate:             # requestRoleChange body; header If-Match: "<permissionVersion>"
  type: object
  additionalProperties: false
  required: [permissions]
  properties:
    permissions:
      type: array
      description: >
        The complete new set of (code, kind) pairs. Order is ignored; the database sorts it.
        Duplicates are refused (422). Only tenant codes from app.permission_codes are accepted.
      uniqueItems: true
      minItems: 0
      maxItems: 54
      items: { $ref: '#/components/schemas/RolePermission' }

RoleChangeResult:             # 200 (applied) or 202 (pending)
  oneOf:
    - type: object
      required: [outcome, role]
      properties:
        outcome: { const: applied }
        role: { $ref: '#/components/schemas/Role' }
    - type: object
      required: [outcome, requestId]
      properties:
        outcome: { const: pending }
        requestId: { type: string, format: uuid }
  discriminator: { propertyName: outcome }

RoleChangeRequest:            # list, get, and decision responses
  type: object
  required: [id, role, basePermissionVersion, proposed, added, removed, status,
             requestedBy, requestedAt, decidedBy, decidedAt, decisionReason]
  properties:
    id: { type: string, format: uuid }
    role: { $ref: '#/components/schemas/RoleRef' }
    basePermissionVersion: { type: integer, minimum: 1 }
    proposed: { type: array, items: { $ref: '#/components/schemas/RolePermission' } }
    added:    { type: array, items: { $ref: '#/components/schemas/RolePermission' } }
    removed:  { type: array, items: { $ref: '#/components/schemas/RolePermission' } }
    status: { type: string, enum: [pending, approved, rejected, cancelled, invalidated] }
    requestedBy: { $ref: '#/components/schemas/UserRef' }
    requestedAt: { type: string, format: date-time }
    decidedBy:                # null while pending, and for cancelled and invalidated
      oneOf: [ { $ref: '#/components/schemas/UserRef' }, { type: 'null' } ]
    decidedAt: { type: [string, 'null'], format: date-time }   # null while pending
    decisionReason:           # null unless status is rejected; see §A.6 "Rejection reason"
      type: [string, 'null']

RoleChangeApprove:
  type: object
  additionalProperties: false
  required: [basePermissionVersion]
  properties:
    basePermissionVersion: { type: integer, minimum: 1 }

RoleChangeReject:             # see "Rejection reason" below (U-6)
  type: object
  additionalProperties: false
  required: [reason]
  properties:
    reason: { type: string, minLength: 1, maxLength: 500 }
```

**The `maxItems` bound (amendment A5-3).**

- The catalogue (00008 seed) has 27 tenant codes. Platform codes are `not_assignable` and cannot be in a role. With 2 kinds, a complete set has at most **54** pairs, so `maxItems: 54`. The r1 bound of 200 is withdrawn.
- `maxItems` must track the catalogue. **[new]** static check: `check-contract.mjs` asserts that `RoleChangeCreate.permissions.maxItems` equals 2 × the number of tenant codes in `app.permission_codes`. A D-7 migration that adds a code then fails the check until the contract is updated in the same change.
- No future-proof bound is set.

**`decidedBy` and `decidedAt` for `invalidated` (amendment A5-4).**

- System invalidation (the trigger) has no deciding user, so `decidedBy` is null.
- `decidedAt` is the invalidation time.
- The cause is in the audit row (§A.7). The schema gains no cause field; a client that needs it reads the audit log.

**Rejection reason (amendment A5-5; open question U-6).**

- **Fixed codes are preferred**, but there is no approved catalogue of rejection reasons, and none is invented. Until the owner chooses, r2 keeps the v16 signature `admin_reject_role_change(request_id, reason)` and the contract's existing reason convention (`DisableUserRequest.reason`, `TenantStatusChange.reason`: 1–500 characters).
- **Why free text, for now:** v16 defines `reason text` with "Reason required" (§11.7 transition table) and gives no code list, and two existing contract operations use the same free-text field.
- **Validation:**
  - 1–500 characters after trimming;
  - control characters other than line feed are refused (422);
  - the text is stored as given and never interpreted as markup;
  - clients render it as plain text.
- **Visibility:**
  - to the requester and to callers with `access.roles.view`, through `RoleChangeRequest.decisionReason`;
  - not to role holders as such;
  - it is never placed in a notification: titles are fixed and bodies are empty (Part E).
- **Prohibition:** the field description and the UI help text say that credentials, passwords, codes and personal or sensitive information must not be entered. The system cannot detect this reliably, so it is a documented rule, not a guarantee.
- **Audit:** recorded once, in `role_change.rejected` `details.reason` (§D.8), as the only free-text value allowed in any new audit event.
- **Owner choice (U-6):** keep free text as above, or approve a fixed code list (to be proposed separately), in which case `reason` becomes an enum and the audit detail becomes `reason_code`.

**Responses:**

| Operation | Success | Errors |
| --- | --- | --- |
| `requestRoleChange` | `200 RoleChangeResult{applied}` + `ETag: "<new version>"`; `202 RoleChangeResult{pending}` | 401; 403 `forbidden` (no permission or scope) or `RefusalProblem` (Part F); 404 (role absent or in another company, identical); 409 `no_change`; 412 `stale_version`; 422 `validation_failed`; 428 `if_match_required`; 429 |
| `approveRoleChangeRequest` | `200 RoleChangeRequest{status: approved}` | 401; 403 (as above); 404; 409 `already_decided`; 409 `request_invalidated`; 412 `stale_version`; 422; 429 |
| `rejectRoleChangeRequest` | `200 RoleChangeRequest{status: rejected}` | 401; 403 (as above); 404; 409 `already_decided`; 409 `request_invalidated`; 422; 429 |
| `cancelRoleChangeRequest` | `200 RoleChangeRequest{status: cancelled}` | 401; 403 `forbidden`; 404 (also any non-requester, A4-3); 409 `already_decided`; 409 `request_invalidated`; 429 |
| `listRoleChangeRequests`, `getRoleChangeRequest` | 200 | 401; 403; 404 (get); 429 |

### A.6a Problem codes (decision A7) — recommended disposition: **Approve**

These are added to `docs/api/ERRORS.md` with one definition each. The same definition is used everywhere in this document:

| Status | Code | Definition | Used by |
| --- | --- | --- | --- |
| 409 | `no_change` | The requested change equals the current state; nothing was done | `requestRoleChange` |
| 409 | `already_decided` | The request is no longer pending because it was approved, rejected or cancelled; nothing was done | Role-change decisions; and later, if approved, grant-request decisions (A9) |
| 409 | `request_invalidated` | The request was invalidated, before or during this call, because the role or the requester's entitlement changed; it can never be approved | Role-change decisions |

Notes for the owner (U-8):

- `docs/api/ERRORS.md` already lists 409 `step_not_pending` for business approval steps and 403 `self_approval` for deciding one's own request. They are kept for business approvals. Security requests use `already_decided` and the Part F refusal (`action_refused`, reason `approver_ineligible`), because security refusals must be audited (F2) and business ones are not.
- The 428 row in `ERRORS.md` says "`PATCH` without `If-Match`", and `docs/api/README.md` ties `If-Match` to `PATCH`. `requestRoleChange` is a `POST` that requires `If-Match`, so both rows need a wording change when the contract change is made.

### A.7 Audit

All names are already in the naming proposal §2.2. The actor is `user` (the bound user, §D.6), written through the protected writer. The exact `details` keys are in §D.8.

| Name | When |
| --- | --- |
| `role_change.requested` | Pending request stored |
| `role_change.applied` | Applied at once, or on approval |
| `role_change.rejected` | Rejected |
| `role_change.cancelled` | Cancelled |
| `role_change.invalidated` | Version change, approval of another request, entitlement loss, or a stale approval (A8) |
| `role_grant.invalidated` | Open grant requests bound to the role, on approval |
| `user.action_refused` | D-2, D-3, D-8, D-12, approver-rule or restricted-actor refusal (Part F) |

**Notifications** (naming proposal §3, unchanged):

- `security.approval_requested` on a pending request;
- `security.approval_decided` to the requester on approve or reject;
- `security.action_refused` for Part F refusals.

### A.8 Concurrency and stale versions (decision A8) — recommended disposition: **Approve**

| Situation | Behaviour |
| --- | --- |
| Request with a stale or malformed `If-Match` | 412 `stale_version`. Checked under the company lock against `roles.permission_version` (`ACB06`). Nothing is written |
| Request without `If-Match` | 428 `if_match_required` |
| Two open requests for the same role | Allowed. v16 states no one-open-per-role rule; approving one invalidates the others (§11.12 B) |
| Approve where the caller's `basePermissionVersion` differs from the request's stored `base_permission_version` | The caller's view is out of date. 412 `stale_version` (`ACB06`). **Nothing is written; the request stays pending** |
| Approve, reject or cancel where the request is already `invalidated` | 409 `request_invalidated`. Nothing is written. This is the usual case: the `role_permissions` trigger and the approval of another request invalidate open requests at the moment the role changes (v16 §11.7, §11.12 B, §11.12 H) |
| **Approve where the request is still `pending` but the role's current `permission_version` differs from the request's `base_permission_version`** | A safety net for a version change that did not invalidate the request. Under the company lock, the function sets the request to `invalidated` and writes `role_change.invalidated` with `cause = version_changed`. It returns the typed outcome `invalidated` (§F.3), which the transaction owner **commits** before answering 409 `request_invalidated`. The response states that the request is now invalidated; it does not imply the request is still pending. No notification is sent: none of the approved types describes it. **Committing a non-2xx typed result other than a refusal needs owner approval (U-10)** |
| Two approvers at once | Company lock, then the request row; status re-checked. The loser gets 409 `already_decided` and writes no audit row or notification |
| Approve against cancel or reject | Same serialization; whichever commits first wins (§A.5, A4-5) |
| Role edited directly by a migration (§11.12 H) | The statement-level `permission_version` trigger invalidates open requests. That is expected behaviour |
| Idempotency | `requestRoleChange` accepts `Idempotency-Key`, as `grantUserRole` does. Decisions are idempotent through the status check |

---

## Part B — E9: revoking an invitation

### B.1 What v16 and the database already fix

- `admin_revoke_invitation` is a function Prompt 07 needs (v16 §11.6 list). Its rule is **dominance and not self** (v16 §11.8 table: "revoking an invitation … Dominance. Not self").
- Dominance includes latent authority: approved grants waiting for acceptance (v16 §11.12 E).
- Acceptance locks the company row and then the invitation row, and re-reads the invitation under the lock (v16 §11.12 D; 00008 `app.auth_accept_invitation` calls `app.lock_company` and then `app.find_open_invitation` again).
- An invitation is open when `accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()` (00008 `app.find_open_invitation`). A CHECK forbids both `accepted_at` and `revoked_at` (00004 `invitations`).
- v16 §11.10: "A partial unique index allows only one open invitation per user." **This index does not exist in 00004 or 00008.** It is a 00009 dependency (§G.3).
- Re-issue is refused while the user holds a grant with `bootstrap_first_admin` or `bootstrap_second_admin` provenance (v16 §11.12 C).
- `acube_app` can read invitation metadata but not `token_hash` (00008 column grant).

The invitation-send operation is **not** reused. Revocation has its own operation, function and audit cause.

### B.2 Permission code (decision B1) — recommended disposition: **Approve** (Option B1-a)

- **Code:** `employees.invitations.create`, plus **dominance** and **not self**.
- **No new permission code.** Options B1-b (`employees.invitations.revoke`) and B1-c (`users.manage`) are withdrawn.
- **Reason:** anyone with this code can already revoke an invitation implicitly, because re-sending revokes the earlier one (`inviteEmployee` description). A separate revoke right would add no protection against such a holder.

### B.3 Operation (decision B2) — recommended disposition: **Approve with amendments**

| Field | Proposal |
| --- | --- |
| operationId | `revokeEmployeeInvitation` |
| Method and path | `DELETE /employees/{employeeId}/invitation`. Same resource as `inviteEmployee` (`POST`), with a different method, function and audit cause. It is never routed to the send handler |
| Security | `session` + `csrfToken` |
| `x-acube-authorization` | Permission `employees.invitations.create`; scopes `[branch, all]`, as `inviteEmployee`. `resourceCheck`: "The employee must be in the caller's organization and branch scope; the caller must dominate the invited user (v16 §11.8, including approved-but-inactive grants, §11.12 E) and must not be that user. Enforced by the database." |
| Rate limit | `standard-write` |
| Sensitivity | `internal` |
| `x-acube-audit` | `user.invitation_revoked` |
| Request body | None |
| Database function | `admin_revoke_invitation(user_id uuid)` (B3) |

**Amendment B2-1: the database enforces everything.**

Under the company lock, `admin_revoke_invitation` checks, in this order:

1. **Tenant isolation:** the user exists in the bound company. Otherwise `ACB04`, which maps to 404.
2. **Permission:** `use` of `employees.invitations.create`. Otherwise `ACB04`; the handler returns 403 `forbidden` earlier when it can see the missing permission.
3. **Branch scope:** the invitee's employee record must be inside the caller's branch scope for that code. Otherwise `ACB04`, so an out-of-scope employee looks the same as an absent one. This is the contract's existing 404 rule: "Missing, another company's, or out of scope: deliberately indistinguishable" (`ERRORS.md`).
4. **Not self:** typed refusal `delegation_self` (subject to F1).
5. **Dominance** over the invitee's effective and latent rights: typed refusal `not_dominant` (subject to F1).
6. **Bootstrap provenance:** conflict `bootstrap_invitation` (B5).
7. **Open invitation:** conflict `invitation_not_open`, or revoke.

The contract's `resourceCheck` is documentation, not the boundary (as A4-1).

**Responses:**

| Status | When |
| --- | --- |
| `204` | An open invitation was revoked |
| `401` | No session |
| `403` `forbidden` | Missing permission (handler). Not audited |
| `403` `RefusalProblem` | Not self, or not dominant (Part F; B4) |
| `404` | Employee absent, in another company, outside the caller's branch scope, or without a sign-in account. All answer the same way |
| `409` `invitation_not_open` **[new code]** | No open invitation: none ever, expired, accepted, already revoked, or lost a race with acceptance. One code for every case |
| `409` `bootstrap_invitation` **[new code]** | The invitee holds a grant with bootstrap provenance (B5) |
| `429` | Rate limited |

**Amendment B2-2: no enumeration of invitation state by unauthorized callers.**

- A caller without the permission gets 403 `forbidden` before any lookup.
- A caller outside the company or the branch scope gets 404, identical to "absent".
- A caller who fails not-self or dominance gets the refusal **before** any invitation state is read, so they never see `invitation_not_open` or `bootstrap_invitation`.
- Only a caller who passes every authority check can tell the states apart, and then only "open" (204) from "not open" (409). That caller could revoke the invitation anyway.
- `bootstrap_invitation` reaches only callers who dominate a bootstrap invitee. Such an invitee holds a latent `org_admin` grant, so the caller must be admin-equivalent (v16 §11.12 E). It tells such a caller to use the v16 §11.10 or §11.11 path.

### B.4 Database function (decision B3) — recommended disposition: **Approve**

- **Signature:** `admin_revoke_invitation(user_id uuid)`.
- **Not accepted as parameters:** an invitation token, an invitation ID or an actor ID. The actor is the bound user (§D.6).
- **Internals:** the function resolves and locks the invitation itself. After the company lock it selects the user's open invitations `FOR UPDATE`, using the same predicate as `app.find_open_invitation` but by `user_id`.
- **Scope of revocation:** it revokes **every** open invitation for that user. Until the v16 §11.10 partial unique index exists, there could be more than one; once it exists, there is at most one.
- **Returns:** the typed outcome (§F.3).

### B.5 Behaviour by state

| State seen by the locked re-read | Result | Audit | Notification |
| --- | --- | --- | --- |
| Open (pending, not expired) | Sets `revoked_at = now()`. The account stays `invited`. Grants recorded for the invitee stay inactive, as they always are before acceptance | `user.invitation_revoked`, `cause = admin_revoke` | None. No approved type fits, and none is invented |
| Expired, not accepted or revoked | 409 `invitation_not_open`. No change | None | None |
| Accepted | 409 `invitation_not_open`. To remove access from an active account, use `disableUser` or `revokeUserRole` | None | None |
| Already revoked | 409 `invitation_not_open`. A repeated call is safe and changes nothing | None | None |
| Bootstrap provenance (first or second admin) | 409 `bootstrap_invitation`. Those invitations are governed only by v16 §11.10 and §11.11 | None | None |

**B5 — recommended disposition: Approve.** Ordinary revocation never revokes a first-admin or second-admin bootstrap invitation. Their v16 workflows are unchanged:

- `platform_reissue_first_admin_invitation`;
- `admin_cancel_second_admin_request`;
- second-admin request expiry and void (§11.11, §11.12 G).

**B6 — recommended disposition: Approve "no change".** Revoking an ordinary invitation does **not** invalidate `pending` role-grant requests that target the invitee.

- The grants can only activate at acceptance, which needs a new invitation.
- Acceptance re-checks the current invitation and every authorization condition (v16 §11.12 C–D, D-4, D-9, D-12).

### B.6 Token invalidation and the outbox (decision B7) — recommended disposition: **Unresolved**

**Token invalidation** (no open question):

- `invitations.token_hash` is not deleted; it stays for the audit trail.
- The row stops matching because `app.find_open_invitation` requires `revoked_at IS NULL`. `app.auth_inspect_invitation` and both acceptance functions then return nothing, so the public pages show their generic "invitation not valid" result.
- No raw token is read, returned or logged at any point.

**Goal retained:** a revoked invitation's email should not be newly sent.

**What the current schema supports.** 00008 `app.auth_email_outbox` has:

- `id`, `tenant_id`, `user_id`, `kind`, `payload_ciphertext`, `created_at`, `sent_at`;
- **no claim, lease or delivery-started column**;
- **no reference to the invitation** it carries (only `user_id` and `kind`);
- no writer, no grant and no mailer function.

v16 §11.6 names only `mailer_claim_next()` and `mailer_mark_sent(id)`, and defines neither their semantics nor a claim state.

**Why `sent_at IS NULL` is not enough.** A mailer that claims a row, reads the payload and only later sets `sent_at` leaves a window. In that window the row looks unsent, but its token is already in the mailer's memory or in transit. Deleting or skipping "unsent" rows cannot stop that delivery.

**Required properties of a safe protocol:**

1. A revoked invitation is never **newly** claimed.
2. A mailer that has claimed a row re-checks, immediately before handing it to the transport, that the invitation is still open. If it is not, the mailer abandons delivery.
3. Revocation and claiming serialize on a defined lock.
4. The system never promises to recall an email already handed to an external mail transport. After hand-off, protection rests only on the token being dead (`revoked_at` set).
5. Each outbox row is in exactly one of four states:
   - unclaimed;
   - claimed or leased (not yet handed off);
   - delivery started (handed to the transport; irreversible);
   - sent.

**Protocol shape, for review only** (no schema is invented). If the owner approves the direction, 00009 would need **schema and function decisions** that do not exist today:

| Need | Why | Status |
| --- | --- | --- |
| An outbox reference to the source record (for example an invitation ID), or an equivalent link | So revocation finds exactly that invitation's rows, and the mailer can re-check the invitation's state | **Undecided.** Not in v16 or 00008 |
| A claim state with an owner and a lease expiry | To tell "claimed" from "unclaimed", and to recover rows from a crashed mailer | **Undecided.** No column, and no lease duration (a new value) |
| A delivery-started state, set by a `mailer_begin_delivery`-style call that re-checks the source under the same lock revocation takes | So the point of no return is explicit and serialized | **Undecided.** Not named in v16 |
| Lock order between revocation and the mailer | For example: company row, then invitation row, then outbox row, in both paths | **Undecided.** The mailer has no company context in v16 |
| Revocation's effect on each state | Unclaimed: removed or marked cancelled. Claimed: marked cancelled, so the begin-delivery re-check fails. Delivery started or sent: no change, and nothing is promised | Depends on the rows above |

Until these are decided (U-1), r2 does **not** propose deleting outbox rows on revocation. Under the approved parts of E9:

- revoking sets `revoked_at`, so any delivered link fails at inspection and at acceptance;
- an email may still arrive after revocation, carrying a dead link.

That residual effect is stated in §G.4.

### B.7 Race with simultaneous acceptance

- Both functions lock the company row first: revocation because it changes invitation state (v16 D-5), and acceptance through `app.lock_company` (00008). Both then re-read the invitation under the lock.
- **Acceptance commits first:** revocation's re-read finds `accepted_at` set. It returns 409 `invitation_not_open`; nothing is revoked and no audit row is written.
- **Revocation commits first:** acceptance's re-read (`app.find_open_invitation`) finds `revoked_at` set and returns NULL. The account stays `invited`, and the caller sees the generic invalid-invitation result.
- No interleaving can violate the CHECK `accepted_at IS NULL OR revoked_at IS NULL`, or commit both outcomes.

### B.8 Audit (with decision D1)

- **Name:** `user.invitation_revoked`. It is already reserved in the naming proposal §2.2, where its meaning is "revoked by a re-issue".
- **D1 — recommended disposition: Approve with amendments.** The amendments are the fixed `cause`, the compatibility rule below, the actor correction in §D.6 and the detail contract in §D.8.
- **D1:** widen the meaning to cover both causes, with a fixed `cause` value:
  - `reissue`: the original meaning, written by `admin_issue_invitation` when it revokes an earlier open invitation;
  - `admin_revoke`: written by `admin_revoke_invitation`.
- **Historical compatibility:**
  - the name, spelling, casing and entity (`user` / invited user's ID) are unchanged;
  - every row the original meaning would have produced is still produced, with `cause = reissue`;
  - no row with this name exists yet, because the name is first written in 00009, so no historical row lacks `cause`.
  - **Readers must treat a missing `cause` as `reissue`.** This is a defensive rule for any row written before the field is enforced.
- **Exact details:** §D.8.

---

## Part C — E10: first platform authenticator enrolment

### C.1 What exists

**Database (00008):**

- `app.platform_start_totp_enrolment(p_token, p_enrolment_token, p_secret_ciphertext) returns boolean` already validates the code. It returns `false` when:
  - the session is invalid (`app.platform_check(p_token, false)`, two-step pending allowed);
  - the secret ciphertext is not 16–1024 bytes;
  - the account is already confirmed;
  - no code is stored;
  - the hash does not match `app.token_hash(p_enrolment_token)`, which accepts only 64 lowercase hex characters and returns NULL otherwise.
- On success it stores the encrypted secret, resets `otp_failed_attempts` and `otp_locked_until`, and audits `platform.totp_enrolment_started`.
- `app.platform_confirm_totp_enrolment` verifies a `platform_totp_enrol` assertion bound to the SHA-256 of that secret's ciphertext. It then:
  - sets `totp_confirmed_at`;
  - consumes the code (`enrolment_token_hash = NULL`);
  - resets the OTP counters and replaces the recovery codes;
  - revokes the session and issues a new, verified one.
- `app.platform_otp_failure(admin)` is the existing D22 two-step counter:
  - it increments `otp_failed_attempts`, restarting from 0 once a previous lock has expired;
  - it sets `otp_locked_until = now() + platform_otp_lock_minutes` when the count reaches `platform_otp_max_attempts`;
  - it has no rolling window.
- `app.platform_record_two_step_failure(token)` is the separate recorder that calls it.
- `app.platform_complete_two_step` refuses while locked, and requires `totp_confirmed_at IS NOT NULL`.
- `app.platform_two_step_context` returns nothing for an unconfirmed account.
- The sign-in lockout uses **separate** columns: `failed_attempts`, `first_failed_at`, `locked_until` (`app.platform_record_sign_in_failure`).
- `app.create_platform_admin` and `app.reset_platform_admin_password` issue a new code each time. A reset clears TOTP, lockout state, recovery codes and sessions. Disabling an admin revokes their sessions.

**Gaps:**

- **Contract:** `startPlatformTotpEnrolment` (`POST /platform/auth/two-step/totp`) has **no request body**, so the API cannot pass the code.
- **Database:**
  - a wrong code returns `false` with no counter and no audit row;
  - the start function does not check `otp_locked_until`;
  - nothing binds enrolment to a session;
  - the code has no lifetime ("no lifetime is defined by the design", 00008 comment; v16 §11.6 defines none).

### C.2 Operation and schemas (decision C1) — recommended disposition: **Approve**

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
      maxLength: 64
      description: >
        One-time enrolment code issued when the platform admin was created or reset.
        Never returned, logged or audited. Any value that is missing, not a string, too long,
        malformed, wrong, consumed or otherwise unusable gets the same 422 enrolment_code_invalid.
```

- **No `pattern` [r2].** The schema deliberately has no `pattern`, so a generic validator cannot answer a malformed code with a different response (`validation_failed` with field errors) from a wrong one.
- `maxLength: 64` is the code's own length (`app.new_token`: 32 bytes in hex). It bounds the request.
- **Mapping:** the handler maps every failure to validate `enrolmentCode` to 422 `enrolment_code_invalid`, and still records the attempt through the database (§C.5). The database decides validity: `app.token_hash` rejects anything that is not 64 lowercase hex characters.

**Responses** (`TotpEnrolment {secret, otpauthUri}` is unchanged):

| Status | Meaning | Problem `code` |
| --- | --- | --- |
| `200` | Code accepted. The secret is returned **once**, to this session only. `Cache-Control: no-store` (C7) | — |
| `401` | No valid platform session | `unauthenticated` (existing) |
| `409` | Authenticator already confirmed (existing response) | existing |
| `422` | Missing, malformed, wrong, consumed or otherwise unusable code. One code and one `detail` for every case | `enrolment_code_invalid` **[new]** |
| `429` | Enrolment locked (§C.5) or rate limited | `two_step_locked` (existing in `ERRORS.md`) or `rate_limited`. On whether `Retry-After` is sent, see U-11 |

The body is a breaking change to an unreleased operation, recorded as a pre-release correction. `confirmPlatformTotpEnrolment` is unchanged in the contract.

**Database result [r2].** The start function returns a typed platform result instead of `boolean`:

- `ok`: secret stored;
- `invalid_code`: counted and audited;
- `locked`: audited;
- `confirmed`: already enrolled; nothing written;
- `no_session`: nothing written.

The transaction owner commits `ok`, `invalid_code` and `locked`, so the counter and the failure audit survive the 422 or 429. This is the second of the explicitly enumerated committed results (§F.3, U-10).

A secret ciphertext outside 16–1024 bytes is a caller bug. It raises `22023` (not counted, not committed) instead of returning `false`.

### C.3 Expiry (decision C3) — recommended disposition: **Approve** (Option C3-a)

- v16's rule is kept: **no lifetime**, with no expiry parameter and no value. Option C3-b is withdrawn.
- **Protections that remain:**
  - the code is single use: consumed at confirmation;
  - it is replaced on every operator reset;
  - it is unusable once an authenticator is confirmed;
  - it is useless without a valid platform password session, which has its own D22 lockout;
  - wrong guesses are limited (§C.5).
- **Residual risk (recorded):** an unused enrolment code stays valid indefinitely, until an operator reset or a successful confirmation. Anyone who holds both the platform admin's password and the unused code can enrol an authenticator at any time. Mitigation is operational: deliver the code out of band, and reset any admin who has not enrolled.

### C.4 Session binding and replay protection (decision C4) — recommended disposition: **Approve**

- **Binding:** a successful start records the platform session that made it, in a new column `platform_users.totp_enrolment_session_id`.
- **Confirmation** requires `platform_check(token).id = totp_enrolment_session_id`. Confirmation from any other session returns the existing generic failure, writes nothing and counts nothing (the confirm path is unchanged apart from this check and the lock check in §C.5).
- **Restart from a new session:** a successful start replaces both the pending secret and the binding. The earlier session can no longer confirm.
- **Rotation at confirmation:** confirmation revokes the bound session and issues a new one (00008), then clears `totp_enrolment_session_id`.
- **Single use:**
  - the code is consumed at confirmation, not at start;
  - a repeated start before confirmation replaces the pending secret, and the old secret can never be confirmed, because the confirm assertion is bound to the SHA-256 of the current ciphertext (00008);
  - after confirmation the hash is NULL, so any replay gets 422.

### C.5 Attempt limits and lockout (decision C5) — recommended disposition: **Approve with amendments**

The design reuses the approved D22 values `platform_otp_max_attempts` (3) and `platform_otp_lock_minutes` (15), the existing counters `otp_failed_attempts` and `otp_locked_until`, and the existing function `app.platform_otp_failure`. **No new counter, column for counting, or value is introduced.**

| Case (valid platform session, authenticator not confirmed) | Counter | Lock | Result | Audit |
| --- | --- | --- | --- | --- |
| Account currently locked (`otp_locked_until > now()`) | Not incremented | Unchanged | 429 `two_step_locked`. The code is **not** checked | `platform.totp_enrolment_failed`, `reason = locked` |
| Code missing or not a string (the handler passes an empty value) | +1 (`app.platform_otp_failure`) | Set when the count reaches 3 | 422 `enrolment_code_invalid` | `reason = invalid_code` |
| Code malformed (not 64 lowercase hex; `app.token_hash` returns NULL) | +1 | As above | 422 | `reason = invalid_code` |
| Code wrong | +1 | As above | 422 | `reason = invalid_code` |
| No stored code (`enrolment_token_hash IS NULL`) | +1 | As above | 422 | `reason = invalid_code` |
| Correct code | Reset to 0, lock cleared (existing 00008 behaviour) | Cleared | 200 | `platform.totp_enrolment_started` |

| Case outside the table | Behaviour |
| --- | --- |
| No valid session | 401. Nothing written: no actor, no counter |
| Authenticator already confirmed | 409. Nothing counted. The function returns before the code is checked |
| Secret ciphertext outside 16–1024 bytes | `22023`. Not counted; rolled back |

**Counter reset conditions:**

- a correct enrolment code;
- a successful enrolment confirmation (existing);
- a successful ordinary two-step (existing; only possible after confirmation);
- an operator `reset_platform_admin_password` (existing);
- the first failure after an expired lock restarts the count at 1 (existing `app.platform_otp_failure` semantics).

**Confirmation while locked [r2].** `platform_confirm_totp_enrolment` also refuses while `otp_locked_until > now()`, with its existing generic failure. Today it does not check the lock; without this check, a lock imposed after a start could be bypassed by confirming.

**Interaction with ordinary two-step verification:**

- The counters are shared, but the two phases never overlap for one account.
- Before confirmation, ordinary two-step cannot run: `platform_two_step_context` and `platform_complete_two_step` require `totp_confirmed_at`.
- After confirmation, the start function returns `confirmed` before counting.
- Confirmation resets the counters, so enrolment failures never carry into two-step.
- The sign-in lockout uses separate columns, so enrolment failures never lock sign-in, and sign-in failures never lock enrolment.

**Open point:** wrong codes at the enrolment **confirmation** step (a wrong TOTP during confirm). The OTP is checked outside the database (the assertion), and whether the API calls `platform_record_two_step_failure` on a failed confirm is not specified anywhere. No Go code exists yet. This is U-5.

**Session revocation at lockout [r2]: removed from the recommendation.** r1 proposed revoking the platform session when the lock is reached. It is not retained, for these reasons:

- **What it would add:** the admin must type the password again. But sign-in failures use a separate counter, and a holder of the correct password signs in again at once, so the gain against an attacker who has the password is small.
- **What it would cost:**
  - it destroys the C4 binding and any pending secret's usability, so a legitimate admin who mistyped three times must sign in again and start over;
  - it writes `platform.signed_out`-like state without a sign-out event;
  - it adds a path through which a single API call ends a session.
- **The lock alone** (15 minutes, during which both start and confirm refuse) already blocks guessing.

Whether to add revocation anyway is recorded as U-4 for the owner. If it were retained, it would need these tests: session revoked at the third failure; a fresh sign-in succeeds; the lock persists across the new session; the binding is cleared.

**Recovery from interrupted or abandoned enrolment:**

- **Interrupted request:** a start is one transaction, so either the secret, the binding and the audit row commit together, or nothing does. If the response is lost after commit, the admin starts again with the same code, which is still valid (no lifetime). That replaces the secret, so the lost QR code can never be confirmed.
- **Abandoned enrolment:** the pending secret stays stored and unconfirmed. When the bound session expires (idle 30 minutes, absolute 12 hours, D22), confirmation is impossible. The admin signs in again and starts again from the new session, which replaces the secret and the binding.
- **Locked out:** wait for `platform_otp_lock_minutes` (15), or the operator resets the admin, which issues a new code and clears the lock.
- **Lost code:** operator reset.

### C.6 Audit (decision C6) — recommended disposition: **Approve**

| Name | Status | Actor | When |
| --- | --- | --- | --- |
| `platform.totp_enrolment_started` | Existing (contract and 00008) | The platform admin (`platform_user_id`) | Correct code |
| `platform.totp_enrolment_failed` | **[new]**, platform log only, database-only | The platform admin | §C.5 failures and locked attempts |
| `platform.totp_enabled` | Existing | The platform admin | Confirmation |

- All three are written only by `app.write_platform_audit` from the enrolment functions.
- `target_tenant_id` is NULL, and no tenant user or email appears.
- The exact `details` are in §D.8.
- `platform.totp_enrolment_failed` is added to `check-audit-actions.mjs` as a documented database-only platform name.

### C.7 Secrets, logging and safe errors (decision C7) — recommended disposition: **Approve**

- **`Cache-Control: no-store`** on the 200 response of `startPlatformTotpEnrolment`, which carries the TOTP secret and the `otpauthUri`, and on `confirmPlatformTotpEnrolment`'s 200 response, which carries recovery codes. The contract has no such header component today; one is added (`components/headers/CacheControlNoStore`).
- **Never logged by the API, proxies or the database:** the request body (`enrolmentCode`) and the response body (secret, `otpauthUri`, recovery codes).
  - `x-acube-sensitivity: secret` already marks the operation.
  - **[new]** Prompt 07 test: a request through the logging middleware leaves no trace of the code, the secret or the URI in any log sink.
- **Never stored raw, returned, or placed in audit details:** the enrolment code. Only its hash exists.
- **The secret** is stored only as ciphertext, never audited, and returned once.
- **Safe errors:**
  - one Problem (`enrolment_code_invalid`) for every reason a code is not accepted;
  - `detail` never says whether a code exists, was used, or what was wrong with it;
  - the 409 "already confirmed" answers only that account's own session, so it reveals nothing new.

---

## Part D — Stage D audit catalogue (complete)

Name pattern for every name:

- the tenant table CHECK `^[a-z][a-z_]*(\.[a-z][a-z_]*)+$` (00007);
- the platform table CHECK `^[a-z_]+(\.[a-z_]+)+$` (00002).

Names are lowercase, with `snake_case` segments separated by dots. Every name below follows both, and spelling and casing are exactly as given. Audit rows are append-only: existing triggers reject `UPDATE`, `DELETE` and `TRUNCATE` (00002, 00007).

**Actor key [r2].** These are the only actor values; each name below states which it uses.

| Key | `actor_type` | `actor_user_id` | Identity comes from |
| --- | --- | --- | --- |
| **U** | `user` | The acting tenant user | The **bound session**: `app.current_user_id()`, read inside the function. Never a parameter. One documented exception, U-12: events written during invitation acceptance, where the actor is the invitee, authenticated by the function itself from the invitation token (as 00008 already does for `auth.invitation_accepted`) |
| **S** | `system` | NULL | A trigger, a lazy expiry or a re-check inside a definer function. No caller chooses it |
| **P** | `platform` | NULL | A platform function changing tenant state. The platform admin's ID, from `app.platform_check(token)`, goes in `details.platform_admin_id` |
| **N** | `unauthenticated` | NULL | `app.write_unauthenticated_audit`. Only the 4 names fixed by the 00008 table constraint `audit_events_unauthenticated_actions` |

Platform-log rows (`platform_audit_events`) carry `platform_user_id`, the platform admin from `app.platform_check`, and never a tenant actor.

### D.1 Current state (00008), unchanged until 00009

**`app.database_audit_actions`: 18 reserved names**, written only through `app.write_audit` or `app.write_unauthenticated_audit`, which are called only from owner-owned SECURITY DEFINER functions:

| # | Name | Actor |
| --- | --- | --- |
| 1 | `auth.identity_linked` | U |
| 2 | `auth.invitation_accepted` | U (the invitee; U-12) |
| 3 | `auth.password_changed` | U |
| 4 | `auth.password_reset_completed` | U |
| 5 | `auth.recovery_code_used` | U (database-only, not in the contract) |
| 6 | `auth.recovery_codes_regenerated` | U |
| 7 | `auth.totp_enabled` | U |
| 8 | `auth.totp_removed` | U |
| 9 | `branch.updated` | U |
| 10 | `employee.created` | U |
| 11 | `employee.position_changed` | U |
| 12 | `employee.updated` | U |
| 13 | `user.sessions_revoked` | U |
| 14 | `branch.created` | U |
| 15 | `auth.sign_in_failed` | **N** [r2; r1 wrongly said "system"] |
| 16 | `auth.two_step_failed` | **N** |
| 17 | `auth.oidc_sign_in_failed` | **N** |
| 18 | `auth.password_reset_requested` | **N** |

**`app.application_audit_actions`: 36 names** that `acube_app` may insert directly. Two RESTRICTIVE RLS policies apply: `audit_application_actions`, and `audit_actor`, which requires `actor_type = 'user' AND actor_user_id = app.current_user_id()`:

`approval.step_decided`, `audit.export_started`, `auth.oidc_sign_in_succeeded`, `auth.session_revoked`, `auth.sign_in_succeeded`, `auth.signed_out`, `auth.totp_enrolment_started`, `auth.trusted_device_revoked`, `auth.two_step_succeeded`, `client.created`, `client.updated`, `department.created`, `department.updated`, `designation.created`, `designation.updated`, `employee.bank_account_added`, `employee.bank_accounts_viewed`, `employee.document_attached`, `file.download_link_issued`, `file.upload_completed`, `file.upload_started`, `holiday.added`, `holiday_calendar.created`, `holiday_calendar.published`, `notification.preferences_updated`, `organization.settings_updated`, `project.assignment_created`, `project.assignment_updated`, `project.billing_rate_set`, `project.created`, `project.updated`, `user.disabled`, `user.enabled`, `user.invited`, `user.role_granted`, `user.role_revoked`.

`db/tests/16_audit_events.sql` pins both lists exactly today.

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
| `user.invited` | `admin_issue_invitation` | U |
| `user.role_granted` | `admin_grant_user_role`; approval of a grant request | U (the approver on approval) |
| `user.role_revoked` | `admin_revoke_user_role` | U |
| `user.disabled` | `admin_set_user_status` | U |
| `user.enabled` | `admin_set_user_status`; approved reactivation (§11.13) | U |

Already reserved and reused, not moved: `user.sessions_revoked`, `auth.invitation_accepted`.

**Result:** application list 36 − 5 = **31**; reserved list 18 + 5 = **23**.

### D.3 New tenant database-only names (40; none added by r2)

| # | Name | Actor | Event |
| --- | --- | --- | --- |
| 1 | `role_grant.requested` | U | A gated grant becomes a pending request |
| 2 | `role_grant.approved` | U | Approval executed the grant (written with `user.role_granted`) |
| 3 | `role_grant.rejected` | U | Rejected with a reason |
| 4 | `role_grant.cancelled` | U | Cancelled by the requester |
| 5 | `role_grant.invalidated` | U or S | Invalidated by a role change, recovery, entitlement loss or failed acceptance check (S at acceptance; U-12) |
| 6 | `role_change.requested` | U | A role edit that needs approval |
| 7 | `role_change.applied` | U | A role's set changed, immediately or on approval |
| 8 | `role_change.rejected` | U | Rejected with a reason |
| 9 | `role_change.cancelled` | U | Cancelled by the requester |
| 10 | `role_change.invalidated` | U or S | Version change, another approval, entitlement loss, or a stale approval (A8; U when written by the approving call) |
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
| 22 | `user.action_refused` | U | Part F refusal |
| 23 | `user.invitation_revoked` | U | Open invitation revoked: `cause = reissue` (original meaning) or `cause = admin_revoke` (E9; D1) |
| 24 | `second_admin.requested` | U | `admin_request_second_admin` |
| 25 | `second_admin.cancelled` | U | `admin_cancel_second_admin_request` |
| 26 | `second_admin.expired` | S | `open` request passed `second_admin_request_seconds` |
| 27 | `second_admin.fulfilled` | P | Platform fulfilment, tenant side |
| 28 | `second_admin.completed` | U (the invitee; U-12) | Acceptance passed every check |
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

E8 and E9 add **no** tenant name: they use #6–#10 and #23.

### D.4 Platform names

**Reused contract names:** `platform.tenant_created`, `platform.tenant_suspended`, `platform.tenant_reactivated`.

**New database-only names (5).** None records a tenant user ID, requester, target or email:

| # | Name | Event |
| --- | --- | --- |
| 1 | `platform.first_admin_invitation_reissued` | Re-issue |
| 2 | `platform.second_admin_fulfilled` | Fulfilment |
| 3 | `platform.suspension_request_actioned` | Actioned |
| 4 | `platform.suspension_request_dismissed` | Dismissed, or `no_longer_eligible` |
| 5 | `platform.totp_enrolment_failed` **[new, E10]** | Wrong, missing, malformed or unusable enrolment code; locked attempt |

**Source conflicts recorded, not resolved:**

- **U-2.** v16 §11.11 says second-admin request, cancellation, expiry, fulfilment and acceptance "are audited in both logs. Each entry records the company, requester, recipient, request ID, platform admin, role, times and outcome". The void step is also "audited in both logs: request ID, invitation ID, user ID …". This conflicts with the rule here, and in the naming proposal §2.3, that platform rows record no tenant user. r2 keeps the stricter rule in §D.8, and the owner must decide.
- **U-3.** The same v16 sentence implies platform-log entries for second-admin request, cancellation, expiry, acceptance and void. The naming proposal has a platform name only for fulfilment. No name is added; the gap is recorded.

### D.5 Tenant and platform separation

- Tenant names go only to `audit_events`, with `tenant_id` = the bound company (`app.current_tenant_id()`), or the company the platform function acts on, for P.
- Platform names go only to `platform_audit_events`.
- **A platform function that changes tenant state writes both rows in the same transaction:**
  - the tenant row with actor P;
  - the platform row with the platform admin.
  - Either both commit or neither does. Pairs:

    | Tenant row | Platform row |
    | --- | --- |
    | `second_admin.fulfilled` | `platform.second_admin_fulfilled` |
    | `first_admin.invitation_reissued` | `platform.first_admin_invitation_reissued` |
    | `company_suspension.actioned` | `platform.suspension_request_actioned` |
    | `company_suspension.dismissed` | `platform.suspension_request_dismissed` |
    | `clearance.invalidated` (P, at suspension) | `platform.tenant_suspended` |

- **The platform row never contains** tenant user IDs, emails, a requester, a target or display names (§D.8; subject to U-2). It may contain the company (`target_tenant_id`), tenant-side request and invitation IDs, fixed reason codes and outcomes.
- **The tenant row** may name tenant users by ID. It names the platform admin only by ID, in `details.platform_admin_id`.
- **[new]** static checks in `check-audit-actions.mjs`:
  - no `platform.*` name in either tenant list;
  - every name written through `app.write_platform_audit` starts with `platform.`;
  - every name written through `app.write_audit` does not.
- **[new]** pgTAP checks: for each P event, the paired platform row exists in the same transaction; and no `platform_audit_events.details` contains a key in the prohibited set of §D.8.

### D.6 Protected-writer requirements [r2: actor rule corrected]

1. **Internal writers only.** `app.write_audit`, `app.write_unauthenticated_audit` and `app.write_platform_audit` have **no runtime grant**: 00008 revokes `EXECUTE` on all `app` functions from `acube_app` and `acube_platform`. They are called only from owner-owned SECURITY DEFINER functions. The RESTRICTIVE policy `audit_reserved_actions` stops `acube_app` inserting a reserved name directly. The policy `audit_actor` limits its direct inserts to `actor_type = 'user'` naming the bound user.
2. **Actor per type** (corrects r1, which said every `app.write_audit` caller passes `app.current_user_id()`):
   - **U events:** the calling function passes `app.current_user_id()`, read from the bound session inside the function. The single exception is acceptance-time events (U-12).
   - **S events:** `actor_type = 'system'`, actor NULL. Written only by triggers, lazy expiry and internal re-checks, and only for the names marked S in §D.3.
   - **P events:** `actor_type = 'platform'`, actor NULL, with `details.platform_admin_id` from `app.platform_check(token)`. Only for the names marked P.
   - **N events:** only the 4 names fixed by the 00008 constraint.
3. **No runtime-callable function accepts an actor ID.** **[new]** pgTAP check: no function granted to `acube_app`, `acube_auth` or `acube_platform` has a parameter that flows into the actor argument of a writer. Concretely, every writer call passes `app.current_user_id()`, a value from the bound binding, a literal `NULL` with `'system'` or `'platform'`, or a user resolved by the function from a verified credential (U-12).
4. **Actor type per name.** **[new]** test: each reserved name is written only with the actor types listed for it in §D.1–§D.3, checked by a pgTAP table of (name, allowed actor types). Enforcing this with a table constraint, like `audit_events_unauthenticated_actions`, is an option for 00009 (U-7).
5. **Exact lists.** `check-audit-actions.mjs` gains:
   - the 40 tenant names and the 5 platform names as documented database-only names;
   - an exact platform-name list.

   `db/tests/16_audit_events.sql` is extended to pin the 63 reserved and 31 allowed names exactly. Its existing rules continue: disjoint lists, contract coverage, reserved names documented, database-written names reserved, and the only direct inserts are the writers.
6. Audit rows stay append-only (existing triggers). Details follow §D.8.

### D.7 Refusal events and transaction semantics

- A successful change and its audit row commit together, or not at all. This is unchanged.
- **A Part F refusal** commits only:
  - the `user.action_refused` row;
  - its `security.action_refused` notification rows.

  The protected change does not happen; the function returns before any write to the protected tables (§F.5). The commit is made by the API's transaction owner on receiving the typed result (§F.3).
- **Other committed non-2xx results.** Only those enumerated in §F.3 (U-10):
  - `invalidated`: A8, `role_change.invalidated`;
  - the E10 `invalid_code` and `locked` results: `platform.totp_enrolment_failed` and the counter.
- **Every other failure raises and rolls back**, with no audit row:
  - `ACB01` (binding), `ACB02` (parameter), `ACB04` (not found, other company or out of scope), `ACB05` (immutability), `ACB06` (stale);
  - `22023` (invalid parameter), lock timeout, serialization.
- **A conflict result** (`already_decided`, `no_change`, `invitation_not_open`, `bootstrap_invitation`) writes nothing and is rolled back. A losing concurrent decision therefore writes no audit row or notification.

### D.8 Audit-detail contract **[new, r2]**

**Rules for every new event and every widened one:**

1. `details` is a JSON object containing **exactly** the keys listed for its name: every listed key present, `null` only where the table allows it, and **no other key**. Free-form payloads are not permitted.
2. Types:
   - `uuid` is a canonical lowercase UUID string;
   - `pairs` is an array of `{"code": <permission code>, "kind": "use"|"may_assign"}`, sorted by code then kind;
   - `codes` is a sorted array of permission code strings;
   - `uuid[]` is a sorted array of UUIDs;
   - `int` is a JSON integer;
   - `bool` is a JSON boolean;
   - an enum is one of the listed strings.
3. **"No data values" means no business or personal data.** It is reconciled with r1's explicit use of metadata as follows.
   - **Allowed metadata:**
     - internal UUIDs;
     - permission codes and kinds;
     - role keys;
     - version numbers;
     - counts;
     - fixed enum values;
     - booleans.
   - **Prohibited personal data:**
     - names and display names;
     - email addresses;
     - phone numbers;
     - employee codes;
     - salary, bank or identity numbers;
     - any HR record value;
     - any free text except `role_change.rejected.reason` and `role_grant.rejected.reason` (U-6).
   - **Prohibited secrets:**
     - tokens and token hashes;
     - passwords and password hashes;
     - TOTP secrets, `otpauth` URIs and QR payloads;
     - recovery codes;
     - assertions;
     - ciphertext, including outbox payloads;
     - rights digests;
     - session identifiers;
     - email bodies.
   - IP addresses and request IDs have their own columns and never go in `details`.
4. **Enforcement.** pgTAP tests call each writer path and compare the key set and types with this table. Whether 00009 also adds a database-side validator, for example an owner-only `app.audit_details_valid(action, details)` called by the writers, is U-7.

**Role grant requests** (`entity_type` `user`, `entity_id` = target user):

| Name | Keys |
| --- | --- |
| `role_grant.requested` | `request_id` uuid; `role_id` uuid; `role_version` int; `use_codes` codes; `all_branches` bool; `branch_ids` uuid[] (empty when `all_branches`); `triggers` array of enum `A`, `B`, `C` |
| `role_grant.approved` | `request_id` uuid; `role_id` uuid; `role_version` int; `user_role_id` uuid; `requested_by` uuid |
| `role_grant.rejected` | `request_id` uuid; `role_id` uuid; `reason` string, 1–500 (U-6) |
| `role_grant.cancelled` | `request_id` uuid; `role_id` uuid |
| `role_grant.invalidated` | `request_id` uuid; `role_id` uuid; `cause` enum: `role_changed`, `requester_not_entitled`, `target_removed`, `branch_removed`, `recovery`, `acceptance_check_failed` (from v16 §11.7's transition table and the naming proposal) |

**Role changes** (`entity_type` `role`, `entity_id` = role):

| Name | Keys |
| --- | --- |
| `role_change.requested` | `request_id` uuid; `base_permission_version` int; `added` pairs; `removed` pairs; `triggers` array of enum `A`, `B`, `C` (non-empty); `affected_user_count` int ≥ 0 |
| `role_change.applied` | `request_id` uuid or null (null when applied at once); `approved_by` uuid or null (null when applied at once); `old_version` int; `new_version` int; `codes_before` pairs; `codes_after` pairs; `invalidated_request_ids` uuid[] |
| `role_change.rejected` | `request_id` uuid; `reason` string, 1–500 (U-6) |
| `role_change.cancelled` | `request_id` uuid |
| `role_change.invalidated` | `request_id` uuid; `cause` enum: `version_changed`, `other_request_approved`, `requester_not_entitled` |

**Account actions** (`entity_type` `user`, `entity_id` = target user). `action` is the v16 §11.13 enum: `reactivate`, `change_email`, `reset_authenticator`, `unlink_google`, `clear_protection`, `contain_disable`, `contain_revoke_sessions`, `contain_revoke_devices`. The request's `change` (for example a new email) and `target_rights_digest` are **never** copied into `details`; they stay in the immutable request row.

| Name | Keys |
| --- | --- |
| `account_action.requested` | `request_id` uuid; `action` enum |
| `account_action.approved` | `request_id` uuid; `action` enum; `requested_by` uuid |
| `account_action.rejected` | `request_id` uuid; `action` enum; `reason` — **not defined here.** v16 §11.13 gives `admin_reject_account_action(request_id, reason)`; whether it follows U-6 is part of U-6 |
| `account_action.cancelled` | `request_id` uuid; `action` enum |
| `account_action.invalidated` | `request_id` uuid; `action` enum; `cause` enum: `digest_changed`, `recovery` (from the naming proposal) |

**Executed user actions** (`entity_type` `user`, `entity_id` = target user):

| Name | Keys |
| --- | --- |
| `user.email_changed` | `request_id` uuid or null (null when immediate on an unprotected target). No email address |
| `user.authenticator_reset` | `request_id` uuid or null |
| `user.identity_unlinked` | `request_id` uuid or null |
| `user.trusted_devices_revoked` | `request_id` uuid or null; `revoked_count` int ≥ 0 |
| `user.protection_cleared` | `request_id` uuid |
| `user.recovery_restricted` | `restriction_id` uuid; `request_id` uuid or null; `action` enum (as above) |
| `user.action_refused` | `operation` enum (the database function names listed in §F.2); `reason_code` enum (§F.3); `target_user_id` uuid or null; `role_id` uuid or null; `request_id` uuid or null. At least one of `target_user_id` and `role_id` is non-null |
| `user.invitation_revoked` | `invitation_ids` uuid[] (non-empty); `cause` enum: `reissue`, `admin_revoke`; `expires_at` array of ISO timestamps, parallel to `invitation_ids` |

**Second admin and first admin** (`entity_type` `tenant`, `entity_id` = company; tenant rows only):

| Name | Keys |
| --- | --- |
| `second_admin.requested` | `request_id` uuid |
| `second_admin.cancelled` | `request_id` uuid |
| `second_admin.expired` | `request_id` uuid |
| `second_admin.fulfilled` | `request_id` uuid; `invitation_id` uuid; `recipient_user_id` uuid; `platform_admin_id` uuid |
| `second_admin.completed` | `request_id` uuid; `invitation_id` uuid; `user_role_id` uuid |
| `second_admin.voided` | `request_id` uuid; `invitation_id` uuid or null; `cause` enum: `invitation_expired`, `acceptance_check_failed` |
| `first_admin.invitation_reissued` | `previous_invitation_ids` uuid[]; `new_invitation_id` uuid; `platform_admin_id` uuid |

The v16 §11.11 list also names "recipient", "role" and "times". Here the recipient is an ID, never an email; the role is always the default `org_admin` and is not repeated; and times are the row's `occurred_at`. Whether this satisfies v16 §11.11 is part of U-2.

**Clearance** (`entity_type` `user`, `entity_id` = target user):

| Name | Keys |
| --- | --- |
| `clearance.started` | `attempt_id` uuid; `restriction_count` int ≥ 1; `email_changed_by_recovery` bool |
| `clearance.email_requested` | `attempt_id` uuid; `kind` enum: `email_confirmation`, `email_change_confirmation` |
| `clearance.completed` | `attempt_id` uuid; `cleared_restriction_ids` uuid[] |
| `clearance.invalidated` | `attempt_id` uuid; `cause` enum: `check_failed`, `recovery`, `company_suspended`, `credential_changed` (from the naming proposal); `platform_admin_id` uuid or null (non-null only for P) |
| `clearance.expired` | `attempt_id` uuid |
| `clearance.cancelled` | `attempt_id` uuid |

**Company suspension requests** (`entity_type` `user`, `entity_id` = target user; tenant rows only, v16 §11.17):

| Name | Keys |
| --- | --- |
| `company_suspension.requested` | `request_id` uuid; `reason_code` enum: `hostile_or_compromised_account`, `other` |
| `company_suspension.cancelled` | `request_id` uuid |
| `company_suspension.actioned` | `request_id` uuid; `platform_admin_id` uuid |
| `company_suspension.dismissed` | `request_id` uuid; `outcome` enum: `dismissed`, `no_longer_eligible`; `platform_admin_id` uuid or null (null for the system outcome `no_longer_eligible` found at actioning) |

**Moved names (D-6 fields, for completeness).** `user.role_granted` and `user.role_revoked` carry:

- `user_role_id` uuid;
- `role_id` uuid;
- `codes` pairs: the role's codes at that moment;
- `all_branches` bool;
- `branch_ids` uuid[];
- `request_id` uuid or null.

`user.invited`, `user.disabled` and `user.enabled` keep the contract operations' existing behaviour. `disableUser`'s `reason` is an existing free-text field outside this proposal's scope.

**Platform log** (`platform_audit_events`; `target_tenant_id` = company where stated, otherwise NULL):

| Name | `target_tenant_id` | Keys |
| --- | --- | --- |
| `platform.first_admin_invitation_reissued` | Company | `previous_invitation_ids` uuid[]; `new_invitation_id` uuid |
| `platform.second_admin_fulfilled` | Company | `request_id` uuid |
| `platform.suspension_request_actioned` | Company | `request_id` uuid; `reason_code` enum (as above); `outcome` enum: `actioned` |
| `platform.suspension_request_dismissed` | Company | `request_id` uuid; `reason_code` enum; `outcome` enum: `dismissed`, `no_longer_eligible` |
| `platform.totp_enrolment_failed` | NULL | `reason` enum: `invalid_code`, `locked`; `attempts_remaining` int 0–2, or null (null when `reason = locked`) |

---

## Part E — Notifications and email outbox

The proposed catalogue is the naming proposal §3, unchanged: 11 types and 6 outbox kinds. No type or kind is added, and there is **no password-reset outbox kind**.

### E.1 Common rules

- **Three different things [r2]:**
  1. **Creating the notification row.** The database function inserts it in the same transaction as the audit event (owner decision of 2026-12-07). The transaction guarantees only that the row exists if, and only if, the event committed. If the event rolls back, so do its rows. A losing concurrent call writes none.
  2. **Delivery.** The row is the in-app inbox entry. Any other channel (the contract's `deliveries`, email, push) is a later process. The transaction does **not** guarantee that any channel delivers.
  3. **Seeing or reading.** A user sees the row only when they open the inbox, and `read_at` records an explicit read. Nothing guarantees the user sees it at all.
- **Title** is the fixed text below. **Body** is empty. No row names a token, credential, salary, bank or identity number (00007 table comment), or any other §D.8 prohibited item.
- **Who can view:** only the recipient, through the existing self-service notification operations (permission `self`, scope `own`). No other permission can read another user's notifications.
- **Deep links:**
  - `link_path` stays empty until Prompt 07 builds the screens (naming proposal §3);
  - the destinations below are **proposals** from the candidate r1 screen mapping (`07-developer-handoff/screen-to-feature-mapping.csv`);
  - **each destination re-checks authorization**, so a link never grants access, and a recipient who has since lost a right sees the destination's normal 403 or 404.
- **Recipient sets are computed under the company lock**, at the time of the event. "Admin-equivalent" means `app.is_admin_equivalent` and `status = 'active'`.

### E.2 Notification types

| # | Type | Fixed title | Trigger | Recipients | Sensitive details | Proposed deep link |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `security.approval_requested` | A security change needs approval | A grant, role-change or account-action request becomes `pending` | Active admin-equivalent users other than the requester | None. Title only; no role, code or target in the row | `/admin/users-roles?tab=requests` (04-04; not implementation-ready, A9) |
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

**The target of a suspension request is never notified of it.**

- This covers filing, cancellation and the platform decision. The target also never sees the request in a tenant listing and cannot cancel it (v16 §11.17 "The target is excluded"; P37).
- Recipients are computed as active admin-equivalent users minus `target_user_id`, under the company lock.
- **[new]** test: the target receives no row of any type for any suspension-request transition.

**E8 and E9 notifications:**

- E8 uses #1, #2 and #5 only.
- E9 sends **no** notification: none of the 11 types describes an invitation revocation, and none is invented.

### E.3 Email outbox kinds

**Common rules:**

- The outbox is `app.auth_email_outbox` (00008).
- The payload is encrypted to the active mailer key (`ext.pgp_pub_encrypt`).
- The row is written by the issuing function in the same transaction. That guarantees the **row** exists, not that the email is sent or received.
- No runtime role can read the outbox. Only the future `acube_mailer` can, through `mailer_claim_next()` and `mailer_mark_sent(id)` (v16 §11.6), whose claim semantics are undecided (U-1).
- Writers fail closed with `ACB02` when there is no active key in `app.mailer_keys` (owner decision of 2026-12-07).
- Nobody views an outbox row in the product; the recipient receives the email.

| # | `kind` | Trigger and writer | Recipient | Payload | Link destination in the email | Outbox behaviour |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `invitation` | `admin_issue_invitation` (send and re-send) | The invited user's fixed email | Invitation token (encrypted) | Public invitation page carrying the token | Re-send revokes the old invitation (v16 §11.12 C). **[r2]** No removal of unsent rows on revocation until U-1 is decided; a revoked token is dead on arrival |
| 2 | `first_admin_invitation` | `platform_create_tenant`; `platform_reissue_first_admin_invitation` (v16 §11.10) | The first admin's email | Invitation token (encrypted) | Public invitation page | Re-issue revokes the earlier open invitation in the same transaction |
| 3 | `second_admin_invitation` | Platform fulfilment (v16 §11.11) | The recipient email named in the request | Invitation token (encrypted) | Public invitation page | Expiry `second_admin_invitation_seconds` (approved 259,200) from fulfilment |
| 4 | `email_confirmation` | `app_request_email_confirmation` (v16 §11.17 Step B) | The target's **current** email | Confirmation token (encrypted) | Email-confirmation page | Expiry `email_verification_seconds` (pending, D21). Invalidated with the attempt |
| 5 | `email_change_confirmation` | `app_request_email_change` | The **new** email | Confirmation token (encrypted) | Email-change confirmation page | As #4 |
| 6 | `first_admin_notice` | `platform_reissue_first_admin_invitation` (v16 §11.10: "writes the first-admin notification to the outbox") | The first admin's email | **No token (E1).** A fixed notice, not another invitation. Its fixed content is not defined by v16 (U-13) | None | Written with #2 on re-issue |

**E1 — recommended disposition: Approve.** `first_admin_notice` carries no invitation token.

**Password reset** (v16 §6: "Password reset requests are not in 00008") also writes to the outbox, but its `kind` is not in the approved list. It stays an **unresolved dependency** (§G.6), and no kind is proposed.

The public page paths are Prompt 07 routes and are not decided here.

---

## Part F — Refusal behaviour

### F.1 Principle (approved)

A delegation refusal or a restricted-actor refusal writes a durable `user.action_refused` audit row and the `security.action_refused` notification rows, and returns a structured refusal result instead of raising. The API's transaction owner commits that result, with no protected change, and answers 403.

Every other failure keeps the existing generic error behaviour.

### F.2 Which refusals are recorded (decisions F1 and F2) — recommended dispositions: **Approve with amendments** (scope control)

Recorded refusals are **limited to the functions and rules in this table**. No other authorization failure is recorded this way: not missing permission, scope, tenant or existence failures; not cancel-by-non-requester; not other business rules.

| Class | Rule | Source | Functions (exhaustive) | `reason_code` |
| --- | --- | --- | --- | --- |
| Delegation | D-1: missing `may_assign` for a code in the role | v16 D-1, D-6 | `admin_grant_user_role` | `delegation_missing_may_assign` |
| Delegation | D-8: role editor lacks `may_assign` for a changed pair | v16 D-8 | `admin_request_role_change`, `admin_approve_role_change` (requester re-check) | `delegation_missing_may_assign` |
| Delegation | D-2: self-assign, self-revoke, editing a role the editor holds | v16 D-2, D-8 | `admin_grant_user_role`, `admin_revoke_user_role`, `admin_request_role_change` | `delegation_self` |
| Delegation | D-3: would leave no active admin-equivalent user | v16 D-3 | `admin_revoke_user_role`, `admin_set_user_status`, `admin_request_role_change`, `admin_approve_role_change` | `delegation_last_admin` |
| Delegation | D-12: branch scope insufficient, including the A2 all-branch requirement | v16 §11.9 | `admin_grant_user_role`, `admin_request_role_change`, `admin_approve_role_change` (requester re-check) | `delegation_branch_scope` |
| **Dominance (F1)** | Actor does not dominate the target; not self | v16 §11.8 table | `admin_revoke_user_role`, `admin_set_user_status`, `admin_revoke_user_sessions`, `admin_revoke_invitation`, `admin_request_account_action` | `not_dominant`; `delegation_self` for self |
| **Approver rules (F2)** | Approver or rejecter not active admin-equivalent, without a verified session, the requester, the target (grants), or holding the role or an approved-but-inactive grant (role changes) | v16 §11.7, §11.12 B; A4-2 | `admin_approve_role_grant`, `admin_reject_role_grant`, `admin_approve_role_change`, `admin_reject_role_change`, `admin_approve_account_action`, `admin_reject_account_action` | `approver_ineligible` |
| Restricted actor | Gated change, recovery, `clear_protection`, disable, revoke sessions or devices, for a target in the actor's restricted set | v16 §11.17 | Every function named in §11.17's list, among them the role-change and grant functions above, `admin_set_user_status`, `admin_revoke_user_sessions`, `admin_request_account_action`, `admin_approve_account_action` | `restricted_actor` |

v16 §11.8 also lists Prompt 07 functions not yet designed: admin authenticator reset, unlock, email change, and listing another user's sessions. They enter this table only when their own proposals are approved.

**B4 — recommended disposition: Approve**, conditional on F1. Dominance and not-self refusals in `admin_revoke_invitation` are recorded refusals.

**Ordering rule.** Every function checks in this order:

1. tenant and existence checks: generic `ACB04`;
2. the operation's `use` permission: `ACB04`, or 403 `forbidden` from the handler;
3. recorded-refusal checks;
4. state conflicts;
5. writes.

So a refusal never confirms that another company's object exists, and is only recorded once the actor is known to hold the operation's permission.

### F.3 Typed result and transaction handling (decision F3) — recommended disposition: **Approve with amendments**

```sql
CREATE TYPE app.action_outcome AS (
  outcome     text,   -- one of: done | pending | refused | invalidated | conflict
  reason_code text,   -- see the field rules below
  result_id   uuid    -- see the field rules below
);
```

**Field rules per outcome:**

| `outcome` | `reason_code` | `result_id` | Writes | Transaction owner | HTTP |
| --- | --- | --- | --- | --- | --- |
| `done` | NULL | The created or affected row (grant, request, role) when there is one; NULL otherwise (for example a revocation) | The protected change, its audit row and notifications | **Commit** | 200, 201 or 204, per operation |
| `pending` | NULL | The new request ID (non-null) | Request row, audit row, notifications | **Commit** | 202 |
| `refused` | Non-null; one of the §F.2 codes | NULL | Only `user.action_refused` and `security.action_refused` rows | **Commit** | 403 `RefusalProblem` |
| `invalidated` | NULL | The invalidated request ID (non-null) | Request status and `role_change.invalidated` | **Commit** (U-10) | 409 `request_invalidated` |
| `conflict` | Non-null; one of `already_decided`, `no_change`, `request_invalidated` (already invalidated, nothing written), `invitation_not_open`, `bootstrap_invitation` | NULL | None | **Roll back** | 409 with that code |

**Which functions return it, and their possible outcomes:**

| Function | Outcomes |
| --- | --- |
| `admin_request_role_change` | `done`, `pending`, `refused`, `conflict` (`no_change`) |
| `admin_approve_role_change` | `done`, `refused`, `invalidated`, `conflict` (`already_decided`, `request_invalidated`) |
| `admin_reject_role_change` | `done`, `refused`, `conflict` (`already_decided`, `request_invalidated`) |
| `admin_cancel_role_change` | `done`, `conflict` (`already_decided`, `request_invalidated`) |
| `admin_revoke_invitation` | `done`, `refused`, `conflict` (`invitation_not_open`, `bootstrap_invitation`) |
| Stage D functions in §F.2 (grant, revoke, status, sessions, grant-request and account-action decisions) | `done`, `pending` (where the function can create a request), `refused`, `conflict` (`already_decided`). Their exact sets are fixed when their own operations are proposed (A9 and later) |

**The E10 platform function** returns its own result (§C.2): `ok` (commit), `invalid_code` (commit, 422), `locked` (commit, 429), `confirmed` (roll back, 409), `no_session` (roll back, 401).

**SQL exceptions stay distinct.** The typed result is a normal return value. Every other failure is a raised exception, which aborts the transaction, so the transaction owner can only roll back:

| SQLSTATE | Meaning | HTTP |
| --- | --- | --- |
| `ACB01` | Binding guard | 500 |
| `ACB02` | Missing parameter or mailer key | 500 |
| `ACB04` | Not found, other company, out of scope, or no permission at the database | 404 |
| `ACB05` | Immutability | 500 |
| `ACB06` | Stale version | 412 |
| `22023` | Invalid parameter | 422 |

Lock timeouts and serialization failures map to the generic `default` problem. A function never both writes a refusal and raises.

**What the transaction owner does.** The Go handler owns the transaction; no Go code exists yet, so this is a Prompt 07 requirement:

1. Begin a read-committed transaction, and bind the session (`bind_session` first, `ACB01`).
2. Call the function.
3. If it **raises**: roll back, and map the SQLSTATE as above.
4. If it **returns**:
   - commit for `done`, `pending`, `refused`, `invalidated` and the E10 `ok`, `invalid_code` and `locked`;
   - roll back for `conflict`, `confirmed` and `no_session`.
5. Only **after a successful commit**, write the HTTP response. If the commit fails, answer the generic `default` problem, never the 403 or 409.
6. **No generic "commit on error" policy.** The commit decision is a closed `switch` over these enumerated values. Any unknown value rolls back and answers 500. Static or unit tests enforce it.

The database function never commits by itself; PostgreSQL functions cannot. Without step 4, a 403 response would roll back the refusal's audit and notification rows.

**Closed list of committed non-2xx results (U-10):**

- `refused` (403);
- `invalidated` (409);
- E10 `invalid_code` (422);
- E10 `locked` (429).

The review approved committing only the refusal result. The other three are proposed here because A8 and C6 require their rows to survive, and they need the owner's explicit approval. If the owner declines them:

- A8's safety-net invalidation would be left to the triggers, and the approval would answer 409 `request_invalidated` without writing;
- E10 failures would need the existing separate-recorder pattern (`platform_record_two_step_failure`), whose weakness the naming proposal §4 notes.

### F.4 Authenticated actor binding

- The actor is always the bound user: `app.current_user_id()`, from the session bound by `app.bind_session`. No function in scope takes an actor ID parameter.
- If there is no bound session, the function raises the existing generic binding error and writes no audit row, because there is no authenticated actor to record.
- A refusal row is written with the bound user and the bound tenant only. A refused call cannot write an audit row into another company: the tenant is the bound one (RLS and `app.current_tenant_id()`).

### F.5 No partial protected operation

- Every check that can produce `refused` or `conflict` runs **before the first write** to a protected table: `user_roles`, `user_role_branches`, `role_permissions`, `roles`, `users`, `invitations`, the request tables and the credential tables.
- Function structure:
  1. lock;
  2. tenant and existence checks (raise);
  3. permission (raise);
  4. refusal checks (return `refused`);
  5. conflict checks (return `conflict`);
  6. writes;
  7. success audit.

  No write follows a `refused` or `conflict` return.
- **[new]** test: for each recorded refusal, every protected table's row count and content are unchanged afterwards, and `roles.permission_version` is unchanged.

### F.6 HTTP mapping (decisions F4 and F5) — recommended dispositions: **Approve**

- `refused` maps to **403** with `application/problem+json`, using `RefusalProblem`, which extends `Problem`:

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

- Example: `type: /problems/action-refused`, `title: "Action refused"`, `status: 403`, `code: action_refused`, `reason: delegation_self`. `detail` is generic.
- **F5: the fixed `reason` is shown to the authenticated caller.** It names only the rule the caller failed. The response never discloses:
  - the target's permissions or role membership;
  - which codes the caller is missing;
  - the restricted set;
  - credentials, or any sensitive data.
- **Generic 403 `forbidden`** stays for a missing operation permission or scope. It is not audited and carries no `reason`.
- `action_refused` and `RefusalProblem` are added to `docs/api/ERRORS.md`.

### F.7 Tests (pgTAP, two-connection, and Prompt 07 integration)

1. For each recorded refusal class: the function returns `('refused', <code>, NULL)`, and exactly one `user.action_refused` row exists **after commit**. The call runs in its own transaction, which commits; the check reads from a new transaction.
2. The audit row's actor, tenant and `details` match §D.8, and `details` holds no code list, token or email.
3. `security.action_refused` goes to every active admin-equivalent user except the actor, in the same transaction. A suspension-request target never receives it.
4. Every protected table is unchanged (§F.5).
5. Out-of-scope failures (`ACB04`, other company, missing permission, validation, `ACB02`) raise, leave no `user.action_refused` row, and return identical errors for an absent target and an other-company target.
6. With no bound session: the function raises, and no row is written.
7. A concurrent refusal and success: the company lock serializes them, and the refusal re-check sees the committed state (`db/tests/two-connection.sh`).
8. `check-audit-actions.mjs` lists `user.action_refused` as reserved. `acube_app` cannot insert it directly (RLS test).
9. **[new] API integration test:**
   1. invoke a refusing operation through the HTTP API, for example `requestRoleChange` on a role the caller holds;
   2. receive HTTP 403 `RefusalProblem` with `reason = delegation_self`;
   3. open a **separate** database transaction;
   4. confirm that the `user.action_refused` row and the `security.action_refused` notification rows are committed;
   5. confirm that no protected business change happened: same `permission_version`, same `role_permissions`, no request row.
10. **[new]** The transaction owner's commit switch: an unknown outcome value rolls back and answers 500; a raised exception never commits; `conflict` rolls back.
11. Prompt 07 handler: a missing permission gives 403 `forbidden` and no audit row; `pending` gives 202.
12. E10: a wrong enrolment code commits `platform.totp_enrolment_failed` and the counter increase, and answers 422. The third failure sets the lock. A locked attempt answers 429 without checking the code. A correct code resets the counters (§C.5 table, row by row).
13. A8: the stale-approval safety net commits `role_change.invalidated` and answers 409 `request_invalidated`; a separate transaction sees `status = invalidated`.

---

## Part G — Consolidated summary

### G.1 Decision register

All 29 original IDs appear exactly once. There is no C2 in either revision. Columns: recommended disposition; what is accepted; what must change; remaining conditions; implementation authorized.

| ID | Disposition | Accepted | Must change (vs r1) | Remaining conditions | Impl. |
| --- | --- | --- | --- | --- | --- |
| A1 | **Approve** | Reuse `access.roles.assign`: `use` for the operation, `may_assign` per changed pair; `may_assign` never implies `use` | Withdraw A1-b (`access.roles.edit`) | Owner sign-off | NO |
| A2 | **Approve** | All-branch assignment scope for the requester, enforced in PostgreSQL | — | Owner sign-off | NO |
| A3 | **Approve** | One all-or-nothing request; old set in force while pending | — | Owner sign-off | NO |
| A4 | **Approve with amendments** | The six operations | Database enforces everything (A4-1); reject uses approver eligibility (A4-2); cancel requester-only via `ACB04` (A4-3); lock order (A4-4); concurrent-decision table (A4-5); `resourceCheck` not a boundary | U-9 (stricter reject rule) | NO |
| A5 | **Approve with amendments** | The schemas | Nullability convention; `additionalProperties: false` on bodies; `maxItems` 54 plus a static check; ETag and If-Match format; `RoleChangeResult` as `oneOf`; invalidated decision fields; rejection-reason rules | U-6 (reason format) | NO |
| A6 | **Approve** | `Role.permissions` as `RolePermission {code, kind}` | Recorded as a pre-release contract correction | Owner sign-off | NO |
| A7 | **Approve** | `no_change`, `already_decided`, `request_invalidated` | One definition each (§A.6a) | U-8 (overlap with `step_not_pending` and `self_approval`; 428 wording) | NO |
| A8 | **Approve** | A stale approval found under the lock invalidates the request | Exact result: committed `invalidated` and 409 `request_invalidated`; caller-version mismatch is 412 with no write | U-10 (commit of a non-refusal result) | NO |
| A9 | **Defer** | — | Grant-request decision operations removed from this proposal; 04-04 not implementation-ready | Separate reviewed proposal | NO |
| B1 | **Approve** | Reuse `employees.invitations.create`, plus dominance and not self | Withdraw B1-b and B1-c | Owner sign-off | NO |
| B2 | **Approve with amendments** | `DELETE /employees/{employeeId}/invitation`, separate from sending | Database check order (B2-1); no enumeration by unauthorized callers (B2-2); out-of-scope gives 404 | Owner sign-off | NO |
| B3 | **Approve** | `admin_revoke_invitation(user_id uuid)`, which resolves and locks internally | No token, invitation ID or actor parameter; revokes every open invitation of the user | v16 §11.10 partial unique index is a 00009 dependency | NO |
| B4 | **Approve** | Dominance and not-self refusals in revocation are recorded refusals | — | Conditional on F1 | NO |
| B5 | **Approve** | Bootstrap invitations cannot be revoked here (409 `bootstrap_invitation`) | — | Owner sign-off | NO |
| B6 | **Approve** | No automatic invalidation of pending grant requests | — | Owner sign-off | NO |
| B7 | **Unresolved** | Goal: a revoked invitation's email is not newly sent | r1's deletion of `sent_at IS NULL` rows withdrawn; four-state protocol requirements stated | U-1 (schema and mailer protocol) | NO |
| C1 | **Approve** | Required write-only `enrolmentCode`; same operation and path | No `pattern`; one 422 `enrolment_code_invalid` for every unusable code; typed platform result | U-10 (commit of 422) | NO |
| C3 | **Approve** | No lifetime (v16) | Withdraw C3-b; residual risk recorded | Owner sign-off | NO |
| C4 | **Approve** | Bind to the starting session; same-session confirmation; restart replaces the binding | — | Owner sign-off | NO |
| C5 | **Approve with amendments** | D22 3 attempts and 15-minute lock on wrong codes | Full case table; confirm also checks the lock; session revocation removed; recovery paths | U-4 (session revocation), U-5 (confirm-step failures), U-10, U-11 | NO |
| C6 | **Approve** | `platform.totp_enrolment_failed`, database-only, platform log | Exact details (§D.8) | Owner sign-off | NO |
| C7 | **Approve** | `Cache-Control: no-store` on secret-bearing responses | Also on the confirm response (recovery codes); no logging of bodies; logging test | Owner sign-off | NO |
| D1 | **Approve with amendments** | Widen `user.invitation_revoked` | Fixed `cause` (`reissue`, `admin_revoke`); compatibility rule; actor-rule correction in §D.6; detail contract (§D.8) | U-2, U-3, U-7, U-12 | NO |
| E1 | **Approve** | `first_admin_notice` carries no token | — | U-13 (notice content) | NO |
| F1 | **Approve with amendments** | Dominance refusals recorded | Limited to the functions listed in §F.2 | Owner sign-off | NO |
| F2 | **Approve with amendments** | Approver-rule refusals recorded | Limited to the six decision functions in §F.2; v16 eligibility kept | U-9 | NO |
| F3 | **Approve with amendments** | `app.action_outcome` | Outcome and field rules; function list; exception mapping; transaction-owner switch; API integration test | U-10 | NO |
| F4 | **Approve** | `RefusalProblem`, 403, `action_refused` | — | Owner sign-off | NO |
| F5 | **Approve** | Fixed `reason` shown to the caller | No target or permission disclosure; `forbidden` stays generic | Owner sign-off | NO |

The tally by disposition is in §G.1a. In the "Must change (vs r1)" column, an entry under an **Approve** disposition records a clarification added in r2 that does not change the substance of what is approved.

### G.1a Disposition tally

| Disposition | IDs | Count |
| --- | --- | --- |
| Approve | A1, A2, A3, A6, A7, A8, B1, B3, B4, B5, B6, C1, C3, C4, C6, C7, E1, F4, F5 | 19 |
| Approve with amendments | A4, A5, B2, C5, D1, F1, F2, F3 | 8 |
| Defer | A9 | 1 |
| Unresolved | B7 | 1 |
| **Total** | | **29** |


### G.2 Exact identifiers proposed

**Permission codes:** none new. E8 reuses `access.roles.assign` and E9 reuses `employees.invitations.create`.

**Audit names:**

- tenant: the 5 moved and 40 new names in §D.2 and §D.3;
- platform: 4 new names, plus `platform.totp_enrolment_failed` **[new]**;
- widened: `user.invitation_revoked` (D1);
- no other name.

**Notifications and outbox:** the 11 types and 6 kinds in Part E, unchanged.

**Operations:**

- New: `requestRoleChange`, `listRoleChangeRequests`, `getRoleChangeRequest`, `approveRoleChangeRequest`, `rejectRoleChangeRequest`, `cancelRoleChangeRequest`, `revokeEmployeeInvitation`.
- Changed: `startPlatformTotpEnrolment` (request body; `no-store`), `confirmPlatformTotpEnrolment` (`no-store` header only), and `listRoles` (description; `Role.permissionVersion`; A6).

**Schemas:**

- New: `RolePermission`, `RoleRef`, `RoleChangeCreate`, `RoleChangeResult`, `RoleChangeRequest`, `RoleChangeApprove`, `RoleChangeReject`, `PlatformTotpEnrolmentStart`, `RefusalProblem`.
- New header component: `CacheControlNoStore`.
- Reused: `UserRef`.

**Problem codes, all [new], each defined once:**

| Code | Status | Definition |
| --- | --- | --- |
| `no_change` | 409 | §A.6a |
| `already_decided` | 409 | §A.6a |
| `request_invalidated` | 409 | §A.6a |
| `invitation_not_open` | 409 | No open invitation for the user: none, expired, accepted or revoked (§B.3) |
| `bootstrap_invitation` | 409 | The invitee holds a bootstrap-provenance grant; use the v16 §11.10 or §11.11 path (§B.3) |
| `enrolment_code_invalid` | 422 | The enrolment code is missing, malformed, wrong, consumed or otherwise unusable (§C.2) |
| `action_refused` | 403 | A recorded refusal; `reason` names the rule (§F.6) |

**Reused Problem codes:** `stale_version` (412), `if_match_required` (428), `forbidden` (403), `not_found` (404), `validation_failed` (422), `two_step_locked` (429), `rate_limited` (429), `unauthenticated` (401).

**Typed database results:** `app.action_outcome` (§F.3), and the E10 platform result (§C.2).

### G.3 Migration 00009 changes implied (not started; not authorized)

1. **Audit lists:**
   - move the 5 names;
   - add the 40 tenant names and the 5 platform names as documented database-only names (`check-audit-actions.mjs`, with an exact platform list);
   - pin the 63 reserved and 31 allowed names in `db/tests/16_audit_events.sql`;
   - add the actor-type-per-name test and the detail-key tests (§D.6, §D.8).
2. Create `app.action_outcome`, and make the functions listed in §F.3 return it.
3. **Role changes:**
   - `admin_request_role_change`, `admin_approve_role_change`, `admin_reject_role_change`, `admin_cancel_role_change`;
   - the `role_change_requests` table;
   - `role_permissions.grant_kind`, and `roles.permission_version` with its trigger.

   All of these are already planned for 00009 (v16; the 00008 header). **Add:**
   - the all-branch requester check (A2);
   - approver eligibility for reject (A4-2);
   - the lock order (A4-4);
   - the stale-approval safety net (A8).
4. **`admin_revoke_invitation(user_id uuid)`:** company lock, then the check order in B2-1, then `revoked_at` on every open invitation of the user, then audit. **No outbox deletion** (B7 unresolved). The v16 §11.10 partial unique index on open invitations (one per user) is also a 00009 item.
5. **Platform enrolment:**
   - `platform_start_totp_enrolment` returns the typed result, checks the lock first, counts failures through `app.platform_otp_failure`, writes `platform.totp_enrolment_failed`, and records `totp_enrolment_session_id`;
   - `platform_confirm_totp_enrolment` requires the same session and checks the lock;
   - new column `platform_users.totp_enrolment_session_id`;
   - no lifetime column or parameter.
6. Notification writers for the 11 types, with recipient sets computed under the lock.
7. Outbox writers and `acube_mailer` grants. Writers depend on `app.mailer_keys`, which are owner-only and fail closed. The claim and lease protocol is **not** in scope until U-1 is decided.
8. **No D-7 catalogue migration** is needed, because no new permission code is proposed.

**Contract changes, after approval only:**

- `openapi/src/paths/*.yaml` and `components/*.yaml`, plus the regenerated `packages/api-client`;
- `docs/api/ERRORS.md`: the 7 codes, plus the 428 wording (U-8);
- `docs/api/README.md`: the `If-Match` convention for POST requests;
- `check-contract.mjs`: the `maxItems` check, `x-acube-*` metadata on the new operations, `enrolmentCode` write-only with no `pattern`, and `RefusalProblem` used only on 403.

### G.4 Security implications

| Area | Effect |
| --- | --- |
| Role editing | Changes many users at once. Contained by D-8, the all-branch requester, D-2, D-3, triggers A–C with an independent approver (who also governs rejection), version binding and §11.17 restrictions. The database is the only boundary. Residual risk R-DEL-1 still applies (one person with two admin accounts; decision status P5) |
| Reusing `access.roles.assign` | Every all-branch assigner can propose edits. They can only change codes they may assign, and gated changes need a second admin |
| Invitation revocation | Removes a path for an attacker who controls an invitee's mailbox. Dominance stops a narrow admin cancelling a broader admin's onboarding. Bootstrap flows keep their own paths. Unauthorized callers learn nothing about invitation state (B2-2) |
| Outbox residual (B7 unresolved) | An email queued or claimed before revocation may still be delivered. Its link is dead, because the token stops matching. No recall of a handed-off email is promised |
| Revocation race | Fully serialized by the company lock; no state has both acceptance and revocation |
| Enrolment code | Stops a stolen platform password enrolling an attacker's authenticator. Lockout (D22) and audit add brute-force detection; a 256-bit code is not guessable anyway. **Residual (C3):** an unused code stays valid until an operator reset or confirmation. Session binding stops confirmation from another session |
| Committed non-2xx results | Limited to a closed list of four (§F.3). Any unknown value rolls back. This prevents an accidental "commit on any error" |
| Refusal recording | Durable evidence of attempted privilege misuse that cannot be rolled back. Generic ordering stops cross-company existence probing. Reason codes reveal only the caller's own limit |
| Audit data | Fixed key sets; no personal data or secrets (§D.8); actor never caller-supplied; platform rows carry no tenant users (subject to U-2) |
| Notifications | Titles only, no data. The suspension target is excluded. A row is not a promise of delivery or of being seen |

### G.5 Test requirements

- **pgTAP, new or extended:**
  - P21 (delegation), P23 (sensitive approval), P24 (dominance), P25 (branch scope) and P28 (§11.12) cover E8 and E9 cases:
    - self-edit, editing a held role, missing `may_assign`;
    - a branch-limited requester, the last admin;
    - a stale `If-Match`, a stale `basePermissionVersion`, the safety-net invalidation;
    - every pair in the A4-5 table;
    - an approver or rejecter holding a latent grant;
    - gated and non-gated edits, mixed removal and addition;
  - revocation in every state of §B.5, and the check order of B2-1, including out-of-scope giving 404;
  - revoke-against-accept races in both orders (`two-connection.sh`); bootstrap refusal;
  - the Part F tests in §F.7;
  - E10, every row of the §C.5 tables: confirm from another session refused; confirm while locked refused; a restart from a new session replaces the binding;
  - P37: the suspension target gets no notification of any type;
  - §D.6 actor tests and §D.8 detail-key tests.
- **Static:**
  - `check-audit-actions.mjs`: exact tenant and platform lists, separation, no platform name in tenant lists;
  - `check-permission-codes.mjs`: unchanged, since there are no new codes;
  - `check-contract.mjs`: new operations carry `x-acube-authorization`, `-audit`, `-rate-limit` and `-sensitivity`; `enrolmentCode` is write-only with no `pattern`; `RefusalProblem` appears only on 403; `maxItems` equals 2 × the tenant codes.
- **Prompt 07:**
  - the API integration test in §F.7 item 9, and the commit-switch tests (item 10);
  - idempotency; `If-Match` 412 and 428 and the parsing cases in A5-2;
  - no logging of enrolment or secret bodies; `Cache-Control: no-store`.
- **Rule:** no test is weakened to pass, and a check is only reported as passed when it has run.

### G.6 Unresolved dependencies

1. Owner approval of every decision in §G.1, through §G.8.
2. D21 lifetimes still pending (decision status P2): `invitation_max_seconds`, `email_verification_seconds`, `first_admin_reissue_min_seconds` and others. Not needed by E8–E10; needed by Stage D invitations and clearance.
3. Decision status P1 and P3–P7 still pending.
4. **The password-reset outbox kind** is not in the approved list (§E.3). No kind is proposed.
5. Mailer key provisioning (`app.mailer_keys`, owner-only) and the `acube_mailer` role. Every outbox writer fails closed until they exist. **The outbox claim protocol** is undecided (U-1).
6. **Contract operations for role-grant approve, reject and cancel (A9, deferred).** They need a separate reviewed proposal. Until then, **screen 04-04 is not implementation-ready**.
7. Public invitation and email-confirmation page routes, and the final `link_path` values (Prompt 07).
8. Read functions for the request lists (Prompt 07).
9. The v16 §11.10 partial unique index on open invitations (00009).
10. No Go code exists yet (`apps/` holds only `web`). The transaction-owner rules in §F.3 are Prompt 07 requirements and cannot be checked against code now.
11. Screens 04-08, 04-09 and 16-05 stay "design reference only" until these decisions are approved **and** implemented and verified (`CANDIDATE_R1_APPROVAL.md` §3.3). 04-04 also depends on item 6.

### G.7 References

| Topic | Reference |
| --- | --- |
| Admin-equivalence | v16 §11.5 |
| D-1 to D-7 | v16 §11.5 rules table |
| D-8 to D-11 | v16 §11.5 "Further rules (v5 review)" |
| Platform enrolment token, outbox, mailer functions | v16 §11.6 |
| Sensitive codes, `permission_version`, grant requests | v16 §11.7 |
| Dominance | v16 §11.8 |
| Branch scope (D-12) | v16 §11.9 |
| First admin; one open invitation per user | v16 §11.10 |
| Second admin, and its both-log audit wording | v16 §11.11 |
| Approval triggers; role-change requests; invitations; acceptance; latent dominance; repeat bootstrap; catalogue migrations | v16 §11.12 A, B, C, D, E, G, H |
| Recovery, immediate actions, account-action enum | v16 §11.13 |
| Branch-aware effective state | v16 §11.14 |
| Restricted actors, clearance, suspension requests | v16 §11.17 |
| Admin function signatures | v16 §6 admin function table |
| `ACB06` maps to 412 | v16 (`expected_updated_at` rule); 00008 |
| Parameters (D21 pending, D22 approved) | v16 §10; decision status A3, P2 |
| Tests P20–P38 | v16 test plan table |
| `listRoles`, `grantUserRole`, `revokeUserRole`, `inviteEmployee`, `disableUser`, `startPlatformTotpEnrolment`, `confirmPlatformTotpEnrolment` | `openapi/openapi.yaml` |
| `Problem`, `Forbidden`, `PreconditionFailed`, `PreconditionRequired`, `IfMatch`, `IdempotencyKey`, `DisableUserRequest`, `TenantStatusChange`, `UserRef`, `PersonRef`, `Notification` | `openapi/openapi.yaml` components |
| Error codes and conventions (`self_approval`, `step_not_pending`, `two_step_locked`, 404 rule, 428 wording) | `docs/api/ERRORS.md`; `docs/api/README.md` |
| Audit lists and policies, actor constraint, audit writers and grants, platform enrolment and OTP functions, outbox table, invitation acceptance | 00008 |
| `invitations` table | 00004 |
| `audit_events`, `notifications` | 00007 |
| `platform_audit_events` | 00002 |
| Audit list checks | `db/scripts/check-audit-actions.mjs`; `db/tests/16_audit_events.sql` |
| Earlier naming proposal | `.project/security/PROMPT06_STAGE_D_NAMING_PROPOSAL.md` |
| Decision status | `.project/security/PROMPT06_DECISION_STATUS.md` |
| Blocked items E8–E10; design-reference-only screens | `.project/design-handoff-2026-12-08/CANDIDATE_R1_APPROVAL.md` §3.3, §4 |
| r1 of this proposal | `.project/security/PROMPT06_STAGE_D_E8_E10_CONSOLIDATED_PROPOSAL.md` |

### G.8 Owner approval checklist

**Not pre-filled. No approval has been granted.** For each line, the owner writes Approve, Approve with amendments (with the amendment), Defer or Reject, then dates and initials it. Approving a decision **does not authorize implementation**; implementation needs a separate explicit instruction.

| ID | Recommended | Owner decision | Owner notes | Date / initials |
| --- | --- | --- | --- | --- |
| A1 | Approve | ☐ ________ | | |
| A2 | Approve | ☐ ________ | | |
| A3 | Approve | ☐ ________ | | |
| A4 | Approve with amendments | ☐ ________ | | |
| A5 | Approve with amendments | ☐ ________ | | |
| A6 | Approve | ☐ ________ | | |
| A7 | Approve | ☐ ________ | | |
| A8 | Approve | ☐ ________ | | |
| A9 | Defer | ☐ ________ | | |
| B1 | Approve | ☐ ________ | | |
| B2 | Approve with amendments | ☐ ________ | | |
| B3 | Approve | ☐ ________ | | |
| B4 | Approve (conditional on F1) | ☐ ________ | | |
| B5 | Approve | ☐ ________ | | |
| B6 | Approve | ☐ ________ | | |
| B7 | Unresolved | ☐ ________ | | |
| C1 | Approve | ☐ ________ | | |
| C3 | Approve | ☐ ________ | | |
| C4 | Approve | ☐ ________ | | |
| C5 | Approve with amendments | ☐ ________ | | |
| C6 | Approve | ☐ ________ | | |
| C7 | Approve | ☐ ________ | | |
| D1 | Approve with amendments | ☐ ________ | | |
| E1 | Approve | ☐ ________ | | |
| F1 | Approve with amendments | ☐ ________ | | |
| F2 | Approve with amendments | ☐ ________ | | |
| F3 | Approve with amendments | ☐ ________ | | |
| F4 | Approve | ☐ ________ | | |
| F5 | Approve | ☐ ________ | | |

**Unresolved questions to answer** (§G.9): U-1 ☐, U-2 ☐, U-3 ☐, U-4 ☐, U-5 ☐, U-6 ☐, U-7 ☐, U-8 ☐, U-9 ☐, U-10 ☐, U-11 ☐, U-12 ☐, U-13 ☐, U-14 ☐, U-15 ☐, U-16 ☐.

**Separate confirmations:**

- ☐ The owner confirms that approval of this proposal does **not** authorize migration 00009, contract changes or Prompt 07 work.
- ☐ The owner instructs whether a read-only Codex review of r2 is to be requested before approval (AGENTS.md).

### G.9 Unresolved questions register **[new, r2]**

These are open technical or source questions. None is an approved decision, and none adds a decision ID.

| ID | Question | Why it is open | Affects | Can it be resolved from approved sources? |
| --- | --- | --- | --- | --- |
| U-1 | Outbox claim, lease and delivery-started protocol, and an outbox-to-source reference | 00008's outbox has only `sent_at`, with no claim state and no invitation reference. v16 §11.6 names `mailer_claim_next()` and `mailer_mark_sent(id)` without semantics. A lease duration would be a new value | B7; E.3 #1; G.3 item 7 | **No.** Needs schema and protocol decisions |
| U-2 | Platform-log content for second-admin events | v16 §11.11 has both logs record requester and recipient. The naming proposal and the review rule say platform rows record no tenant user | D.4, D.8 | **No.** Source conflict between frozen v16 and the review rule |
| U-3 | Platform names for second-admin request, cancel, expiry, acceptance and void | v16 §11.11 implies both-log audit; the naming proposal has a platform name only for fulfilment | D.4 | **No.** Adding names needs a decision |
| U-4 | Revoke the platform session at enrolment lockout? | Removed from the recommendation (§C.5); trade-offs stated | C5 | Owner choice |
| U-5 | Are wrong TOTP codes at enrolment **confirmation** counted? | The OTP is verified outside the database. 00008 confirm counts nothing, and the API behaviour is unspecified; no Go code exists | C5 | **No.** Needs a decision for Prompt 07 |
| U-6 | Rejection reason: free text (1–500) or fixed codes? | No approved code catalogue; v16 has `reason text` | A5, D.8, F | Owner choice; a code list would need its own proposal |
| U-7 | Database-side enforcement of audit detail keys and actor types (a validator or constraint), or tests only? | Not specified in v16 or 00008 | D.6, D.8 | Owner choice |
| U-8 | Overlap with existing codes `step_not_pending` and `self_approval`, and the 428 and `If-Match` wording that says PATCH only | `docs/api/ERRORS.md` and `docs/api/README.md` predate POST-with-If-Match | A7, A5 | Partly: wording changes follow approval; whether to merge codes is an owner choice |
| U-9 | Reject eligibility stricter than v16 §11.7's grant rule | v16 §11.12 B says only "as in 11.7"; the review asks for approver eligibility | A4-2, F2 | Owner confirmation |
| U-10 | Commit the non-refusal results `invalidated` (409) and E10 `invalid_code` (422) and `locked` (429) | The review approved committing only refusals; A8 and C6 need their rows to persist | A8, C1, C5, F3 | Owner choice; the alternatives are stated in §F.3 |
| U-11 | Send `Retry-After` on the enrolment lock 429? | r1 said no; `ERRORS.md` says 429 lockouts "see `Retry-After`" | C2 | Recommendation: follow `ERRORS.md`, since the caller is already authenticated. Needs confirmation |
| U-12 | Actor for acceptance-time events | The review rule says U comes from the bound session. Acceptance runs without one: 00008 records `auth.invitation_accepted` with the invitee authenticated from the token | D intro, D.6 | Owner confirmation of the documented exception |
| U-13 | Fixed content of `first_admin_notice` | v16 §11.10 names the notice but not its content; E1 says it has no token | E.3 #6 | **No.** Needs a content decision |
| U-14 | Password-reset outbox kind | Not in the approved list | E.3, G.6 | **No.** Owner decision |
| U-15 | `clearance.invalidated` causes: does a direct disable count? | The naming proposal lists check failure, recovery, suspension and credential change. The v16 reviewer table (v14 row) mentions "direct disable invalidates" | D.8 | Partly; needs confirmation of the enum |
| U-16 | `account_action.rejected` reason format | v16 §11.13 has `admin_reject_account_action(request_id, reason)`; same question as U-6 | D.8 | Follows U-6 |
