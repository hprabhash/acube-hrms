# Stage D (migration 00009): audit names, notification types and refusal recording — proposal

- **Status:** Proposal for the owner's approval, 2026-12-07. Nothing here is implemented. Migration 00009 is not written until the owner approves (or corrects) sections 2 to 4.
- **Basis:** owner answers of 2026-12-07 to the Stage D dependency questions (section 1); design v16 (`docs/security/TENANT_CONTEXT_DESIGN.md`); Gate 1 decision 5 (exact contract audit names; database-written names reserved).
- **Rules every name follows:** the existing pattern `^[a-z][a-z_]*(\.[a-z][a-z_]*)+$`; written only by owner-run database functions; never in `app.application_audit_actions`; no token, hash, secret or credential in the details, notification or error; platform-log entries never name a tenant user (11.17).

## 1. Decisions already given (owner, 2026-12-07)

| Question | Owner's answer |
| --- | --- |
| Mailer public key | Owner-only table `app.mailer_keys` (armored public key, key ID, active flag). Ships empty; an owner-run step installs the key. Every token writer fails closed with `ACB02` when no active key exists. Tests use a synthetic, locally generated key. No runtime role can read or change it |
| Audit names | Contract names where the meaning matches, moved from the application allowlist to the reserved list because the database writes them. Every other name comes from an exact list approved before the migration is written (section 2) |
| Notifications | A fixed list of types with neutral fixed titles, approved before implementation (section 3). Written in the same transaction as the event |
| `grantUserRole` contract conflict | Design v16 wins. Additive contract change: a `202` response carrying the pending request ID, and scopes widened to `[branch, all]` with the D-12 resource check. Client regenerated; contract checks run |

## 2. Tenant audit names (`audit_events`)

### 2.1 Contract names that move to the reserved list

00009 database functions write these, so Gate 1 decision 5 moves them from `app.application_audit_actions` to `app.database_audit_actions` (36 allowed becomes 31; 18 reserved becomes 23 before section 2.2):

| Name | Written by |
| --- | --- |
| `user.invited` | `admin_issue_invitation` (`inviteEmployee`), `platform_create_tenant` (first admin), second-admin fulfilment |
| `user.role_granted` | An executed grant: immediate, on approval, or a bootstrap grant |
| `user.role_revoked` | `admin_revoke_user_role`; a grant deleted at acceptance or at bootstrap expiry (details give the reason) |
| `user.disabled` | `admin_set_user_status` to `disabled`; approved `contain_disable` |
| `user.enabled` | Reactivation, immediate or through an approved `reactivate` |

Already reserved and reused: `user.sessions_revoked`, `auth.invitation_accepted`.

### 2.2 New database-only names (no contract operation yet)

| Name | Event (design section) |
| --- | --- |
| `role_grant.requested` | A gated grant becomes a pending request (11.7, 11.12 A) |
| `role_grant.approved` | Approval executed the grant (written with `user.role_granted`) |
| `role_grant.rejected` | Rejected with a reason |
| `role_grant.cancelled` | Cancelled by the requester |
| `role_grant.invalidated` | Invalidated by a role change, a recovery, an entitlement loss or a failed acceptance check |
| `role_change.requested` | A role edit that needs approval (11.12 B) |
| `role_change.applied` | A role's permission set changed, immediately or on approval |
| `role_change.rejected` | Rejected with a reason |
| `role_change.cancelled` | Cancelled by the requester |
| `role_change.invalidated` | Invalidated by a version change or another approval |
| `account_action.requested` | A gated account action is pending (11.13, 11.17 containment) |
| `account_action.approved` | Approved and executed |
| `account_action.rejected` | Rejected with a reason |
| `account_action.cancelled` | Cancelled by the requester |
| `account_action.invalidated` | Invalidated by a digest change or a recovery |
| `user.email_changed` | An executed `change_email` |
| `user.authenticator_reset` | An executed `reset_authenticator` (sessions and devices revoked with it) |
| `user.identity_unlinked` | An executed `unlink_google` |
| `user.trusted_devices_revoked` | Admin or approved `contain_revoke_devices` |
| `user.protection_cleared` | An executed `clear_protection` (11.16 A) |
| `user.recovery_restricted` | A recovery added a restriction row (11.17) |
| `user.action_refused` | A refusal the design requires audited: restricted actor (11.17), delegation refusal (D-6). See section 4 |
| `user.invitation_revoked` | An open invitation revoked by a re-issue (11.10, 11.12 C) |
| `second_admin.requested` | `admin_request_second_admin` (11.11) |
| `second_admin.cancelled` | `admin_cancel_second_admin_request` |
| `second_admin.expired` | An `open` request passed `second_admin_request_seconds` |
| `second_admin.fulfilled` | Platform fulfilment (tenant side) |
| `second_admin.completed` | Acceptance passed every check |
| `second_admin.voided` | Invitation expiry or a failed acceptance check voided the request and its authorization |
| `first_admin.invitation_reissued` | `platform_reissue_first_admin_invitation` (tenant side, previous and new invitation IDs) |
| `clearance.started` | Step A created a clearance attempt (11.17) |
| `clearance.email_requested` | A confirmation or change token was sent for Step B |
| `clearance.completed` | Step B cleared every active restriction |
| `clearance.invalidated` | A check failed, a recovery, suspension or credential change ended the attempt |
| `clearance.expired` | The clearance window ended |
| `clearance.cancelled` | `app_cancel_clearance_attempt` |
| `company_suspension.requested` | `admin_request_company_suspension` (requester, target, reason code) |
| `company_suspension.cancelled` | Cancelled by a restricted-set member |
| `company_suspension.actioned` | The platform actioned it (tenant side) |
| `company_suspension.dismissed` | The platform dismissed it, or it was `no_longer_eligible` |

That gives 23 + 40 = 63 reserved names. `check-audit-actions.mjs` gains these 40 as documented database-only names, and test 16 pins both lists.

### 2.3 Platform log (`platform_audit_events`)

Contract names reused: `platform.tenant_created`, `platform.tenant_suspended`, `platform.tenant_reactivated`. New database-only names, none of which records a tenant user:

| Name | Event |
| --- | --- |
| `platform.first_admin_invitation_reissued` | Re-issue (company, previous and new invitation IDs) |
| `platform.second_admin_fulfilled` | Fulfilment (company, request ID, platform admin) |
| `platform.suspension_request_actioned` | Company, request ID, reason code, outcome |
| `platform.suspension_request_dismissed` | Company, request ID, reason code, outcome (`dismissed` or `no_longer_eligible`) |

## 3. Notification types (`notifications`)

Titles are fixed text. Bodies are empty. `link_path` is empty until Prompt 07 has screens. No row names a token or credential; suspension-request rows never go to the target (11.17).

| Type | Recipients | Title |
| --- | --- | --- |
| `security.approval_requested` | Active admin-equivalent users other than the requester | A security change needs approval |
| `security.approval_decided` | Requester; target for grants | A security request was decided |
| `security.access_removed` | Active admin-equivalent users | Access was removed from an account |
| `security.grant_removed_at_acceptance` | Active admin-equivalent users | A role was not activated when an invitation was accepted |
| `security.action_refused` | Active admin-equivalent users other than the actor | A restricted security action was refused |
| `security.second_admin_update` | Requester | Second administrator request updated |
| `security.clearance_pending` | Target; active admin-equivalent users | Recovery protection remains until the email is verified |
| `security.clearance_repeated` | Active admin-equivalent users | Recovery clearance was started again |
| `security.clearance_completed` | Target; active admin-equivalent users | Recovery protection was cleared |
| `security.clearance_restart_required` | Affected targets; active admin-equivalent users | Recovery clearance must restart |
| `security.suspension_requested` | Active admin-equivalent users **except the target** | A company suspension was requested |

Email goes only through `app.auth_email_outbox`, encrypted to the active mailer key. Outbox `kind` values: `invitation`, `first_admin_invitation`, `second_admin_invitation`, `email_confirmation`, `email_change_confirmation`, `first_admin_notice`.

## 4. Refusal recording (new question)

The design requires some refusals to be audited: every delegation refusal (D-6) and every restricted-actor refusal (11.17). In PostgreSQL an error rolls back the whole transaction, including any audit row written before it, so a function cannot both raise an error and keep the audit record. **Recommendation:** for exactly those two refusal classes, the function writes `user.action_refused` (and the 11.17 notification) and returns a refusal outcome instead of raising. Prompt 07 maps that outcome to `403`. Every other failure keeps raising, unaudited and generic as today (`ACB04` and the others), so no outcome reveals another company's data. The alternative, a separate recorder function called by the API after the error (as Gate 1 F2 did), relies on the caller and is not recommended.
