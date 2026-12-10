# IMP-002a addendum: refusing a containment request with no eligible approver

- **Version:** 1, 2026-12-09.
- **Status:** a **default** adopted under the owner's implementation authorization (IMP-001). It is **not** an owner decision. The owner may confirm or amend it; an amendment is a new version of this addendum.
- **Amends, without editing them:**
  - Stage D proposal r5 §F.2 (the recorded-refusal table) and §F.6 (the closed `reason` enum of `RefusalProblem`);
  - design v16 §11.17 is unchanged; this addendum only says how its rule is reported.
- **Frozen documents are not edited.** v16 (`docs/security/TENANT_CONTEXT_DESIGN.md`) and r1–r5 stay as they are. Where this addendum and r5 differ, this addendum applies to the implementation and is listed in `.project/implementation/IMPLEMENTATION_DECISIONS.md` (IMP-002, IMP-023).

## 1. The decision being implemented

U-18 Q3 (owner decision, 2026-12-09, IMP-002): "Refuse filing a containment request when no eligible approver exists." The refusal must be clear and must direct the actor to the v16 §11.17 alternatives. No event, notification or permission code may be invented without documenting and resolving the requirement. This addendum is that documentation.

## 2. The rule

When `admin_request_account_action` is called with `contain_disable`, `contain_revoke_sessions` or `contain_revoke_devices`, and `app.has_eligible_containment_approver(target, requester)` is false under the company lock, the request is **not filed**.

`app.has_eligible_containment_approver` is v16 §11.17's single predicate. It is true when some user is all of:

- in status `active`;
- all-branch admin-equivalent (§11.5, §11.14);
- neither the requester nor the target;
- not in the target's restricted set.

A verified session is needed only to approve, not to be eligible.

## 3. How the refusal is reported

| Aspect | Default |
| --- | --- |
| Classification | A **recorded refusal** (r5 §F.2), not a generic error and not a conflict. The actor asked for something the rules forbid, and §11.17 requires refusals to be audited and admins notified |
| Outcome | `refused`, `reason_code` **`no_eligible_approver`** |
| New code | `no_eligible_approver` is added to the closed reason list of r5 §F.2 and §F.6. It is a reason value, not an event, notification or permission code. No new event or notification type is added |
| HTTP (Prompt 07) | 403 `RefusalProblem`, `code: action_refused`, `reason: no_eligible_approver`. The OpenAPI enum gains the value when the account-action operations are added to the contract (Prompt 07; KL-20) |
| Directing the actor | The client maps `no_eligible_approver` to fixed text naming the §11.17 alternatives: revoke the target's roles now (subject to D-3); ask for a second administrator (§11.11); file a company suspension request. The database returns only the reason code |
| Audit | One `user.action_refused` row: actor, `operation admin_request_account_action`, `reason_code no_eligible_approver`, the target. No credential, no restricted-set membership |
| Notification | `security.action_refused` to active admin-equivalent users other than the actor and the target (U-17 default B, IMP-004) |
| Visibility (U-18 Option B) | The target must not learn of the attempt. Under Option B the target cannot see a pending containment request's `account_action.requested` row; this refusal row would disclose the same thing. So the target can never read a `user.action_refused` row with reason `no_eligible_approver` whose entity is the target (database policy, §4) |

## 4. Where Option B is enforced

- **Notification:** the target is excluded from `security.approval_requested` for every account action (D7b) and from `security.action_refused` (U-17 default B).
- **Request rows:** `account_action_requests` has no runtime read privilege. Any future listing or detail function must exclude the target of a pending containment request (KL-21).
- **Audit rows:** a restrictive `SELECT` policy on `audit_events` for `acube_app` hides from the bound user:
  - `account_action.requested` rows whose entity is that user and whose action is a containment action. Option B asks for this while the request is pending; the rows are hidden permanently instead, so the policy reads no table and cannot be used to learn whether a request is pending;
  - `user.action_refused` rows with reason `no_eligible_approver` whose entity is that user.
  Every other reader with `audit.view` still sees them.

## 5. Tests

`db/tests/31_containment.sql` covers the refusal outcome, the audit row, the notification recipients and the visibility policy.

## 6. Owner review

Points the owner may wish to confirm or change:

1. A recorded refusal rather than a conflict.
2. The reason value `no_eligible_approver`.
3. Hiding the refusal row from the target permanently (it never relates to a pending request, so there is no point at which Option B would stop applying).
4. Hiding the target's own containment `account_action.requested` rows permanently rather than only while pending (stricter than Option B; the decision rows stay visible).
